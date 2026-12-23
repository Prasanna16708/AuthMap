import {
  SENSITIVE_ENTITY_NAMES,
  SENSITIVE_FIELD_NAMES,
  extractSnippet,
} from "./constants";
import {
  buildAuthMatcher,
  dedupeStrings,
  detectRoleOrOwnershipChecks,
  extractRouteParams,
  isAuthEndpointPath,
  isPublicEndpointPath,
  isRateLimitName,
  isRateLimitTargetPath,
  isSensitivePath,
  isStateMutatingMethod,
  joinRoutePaths,
  matchesRoutePrefix,
  stableId,
} from "./helpers";
import type {
  ConfigSignal,
  ExposureSignal,
  FrameworkId,
  GlobalMiddlewareInfo,
  HttpMethod,
  InjectionSignal,
  RawRoute,
  SourceFile,
} from "./types";

interface PythonAnalysisResult {
  frameworks: FrameworkId[];
  globalMiddleware: GlobalMiddlewareInfo[];
  routes: RawRoute[];
  configSignals: ConfigSignal[];
  warnings: string[];
}

interface CleanedLine {
  lineNumber: number;
  raw: string;
  code: string; // comments & triple-quoted strings stripped for safe structural checks
  indent: number;
}

interface RouterDef {
  varName: string;
  framework: "fastapi" | "flask";
  prefix: string;
  dependencies: string[];
  file: string;
  line: number;
}

function stripPythonCommentsAndDocstrings(lines: string[]): CleanedLine[] {
  const result: CleanedLine[] = [];
  let inTriple: string | null = null;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    let code = "";
    let j = 0;
    let inQuote: string | null = null;

    while (j < raw.length) {
      if (inTriple) {
        if (raw.startsWith(inTriple, j)) {
          j += 3;
          inTriple = null;
        } else {
          j += 1;
        }
        continue;
      }

      if (inQuote) {
        code += raw[j];
        if (raw[j] === "\\" && j + 1 < raw.length) {
          code += raw[j + 1];
          j += 2;
          continue;
        }
        if (raw[j] === inQuote) {
          inQuote = null;
        }
        j += 1;
        continue;
      }

      if (raw.startsWith('"""', j) || raw.startsWith("'''", j)) {
        inTriple = raw.slice(j, j + 3);
        j += 3;
        continue;
      }

      if (raw[j] === '"' || raw[j] === "'") {
        inQuote = raw[j];
        code += raw[j];
        j += 1;
        continue;
      }

      if (raw[j] === "#") {
        break;
      }

      code += raw[j];
      j += 1;
    }

    const indent = raw.search(/\S/);
    result.push({
      lineNumber: i + 1,
      raw,
      code,
      indent: indent === -1 ? raw.length : indent,
    });
  }

  return result;
}

function collectBalancedCall(cleaned: CleanedLine[], startIndex: number): { text: string; endIndex: number } {
  let depth = 0;
  let started = false;
  const parts: string[] = [];

  for (let i = startIndex; i < cleaned.length; i++) {
    const c = cleaned[i].code;
    parts.push(c.trim());
    for (let j = 0; j < c.length; j++) {
      const ch = c[j];
      if (ch === "(") {
        depth += 1;
        started = true;
      } else if (ch === ")") {
        depth -= 1;
      }
    }
    if (started && depth <= 0) {
      return { text: parts.join(" "), endIndex: i };
    }
    if (!started && i > startIndex) {
      return { text: parts.join(" "), endIndex: startIndex };
    }
  }
  return { text: parts.join(" "), endIndex: Math.min(cleaned.length - 1, startIndex) };
}

function findBlockEnd(cleaned: CleanedLine[], defLineIndex: number): number {
  const baseIndent = cleaned[defLineIndex].indent;
  let lastNonEmpty = defLineIndex;
  for (let i = defLineIndex + 1; i < cleaned.length; i++) {
    const trimmed = cleaned[i].code.trim();
    if (!trimmed) continue;
    if (cleaned[i].indent <= baseIndent) {
      return lastNonEmpty;
    }
    lastNonEmpty = i;
  }
  return lastNonEmpty;
}

function extractDependsNames(signatureOrExpr: string): string[] {
  const names: string[] = [];
  for (const m of signatureOrExpr.matchAll(/Depends\(\s*([a-zA-Z_][a-zA-Z0-9_.]*)/g)) {
    names.push(m[1]);
  }
  for (const m of signatureOrExpr.matchAll(/Security\(\s*([a-zA-Z_][a-zA-Z0-9_.]*)/g)) {
    names.push(m[1]);
  }
  return names;
}

function parsePythonMethods(decoratorArgs: string, fallback: HttpMethod): HttpMethod[] {
  const methodsMatch = decoratorArgs.match(/methods\s*=\s*\[([^\]]+)\]/i);
  if (!methodsMatch) return [fallback];
  const parsed: HttpMethod[] = [];
  for (const m of methodsMatch[1].matchAll(/["']([A-Za-z]+)["']/g)) {
    const upper = m[1].toUpperCase();
    if (["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"].includes(upper)) {
      parsed.push(upper as HttpMethod);
    }
  }
  return parsed.length > 0 ? parsed : [fallback];
}

function extractFirstStringArg(argsText: string): string | null {
  const m = argsText.match(/^\s*(?:path\s*=\s*)?["']([^"']*)["']/);
  return m ? m[1] : null;
}

export function analyzePythonFiles(
  files: SourceFile[],
  customAuthRecognizers: string[]
): PythonAnalysisResult {
  const frameworks = new Set<FrameworkId>();
  const globalMiddleware: GlobalMiddlewareInfo[] = [];
  const routes: RawRoute[] = [];
  const configSignals: ConfigSignal[] = [];
  const warnings: string[] = [];
  const { isAuthName } = buildAuthMatcher(customAuthRecognizers);

  const pydanticModels = new Set<string>();
  const routers = new Map<string, RouterDef>();
  const routerMounts = new Map<string, { prefix: string; dependencies: string[]; file: string }>();
  const globalAppAuth = new Map<string, string[]>();
  const globalAppRateLimit = new Map<string, string[]>();
  const fileCleaned = new Map<string, CleanedLine[]>();

  // Pass 1: detect frameworks, Pydantic BaseModel subclasses, routers, global dependencies, CORS, secrets
  for (const file of files) {
    const cleaned = stripPythonCommentsAndDocstrings(file.lines);
    fileCleaned.set(file.path, cleaned);
    const fullCode = cleaned.map((c) => c.code).join("\n");

    const isFastAPI = /\bfrom\s+fastapi\s+import\b|\bimport\s+fastapi\b|\bFastAPI\(|\bAPIRouter\(/.test(fullCode);
    const isFlask = /\bfrom\s+flask\s+import\b|\bimport\s+flask\b|\bFlask\(|\bBlueprint\(/.test(fullCode);
    const isDjango =
      /\bfrom\s+django\b|\bimport\s+django\b|\bfrom\s+rest_framework\b|\burlpatterns\s*=/.test(fullCode);

    if (isFastAPI) frameworks.add("fastapi");
    if (isFlask) frameworks.add("flask");
    if (isDjango) frameworks.add("django");

    // Collect Pydantic / Serializer class names
    for (const c of cleaned) {
      const modelMatch = c.code.match(/^\s*class\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]+)\)/);
      if (modelMatch) {
        const bases = modelMatch[2];
        if (/\b(?:BaseModel|Schema|BaseSettings|Serializer|ModelSerializer)\b/.test(bases)) {
          pydanticModels.add(modelMatch[1]);
        }
      }
    }

    // Collect routers, global deps, CORS, secrets
    for (let i = 0; i < cleaned.length; i++) {
      const line = cleaned[i];
      const trimmed = line.code.trim();
      if (!trimmed) continue;

      // FastAPI app global dependencies
      const fastApiInit = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*FastAPI\(/);
      if (fastApiInit) {
        const call = collectBalancedCall(cleaned, i);
        const appName = fastApiInit[1];
        const deps = extractDependsNames(call.text);
        const authDeps = deps.filter(isAuthName);
        if (authDeps.length > 0) {
          globalAppAuth.set(`${file.path}:${appName}`, authDeps);
          globalMiddleware.push({
            id: stableId("gmw", file.path, line.lineNumber, appName),
            name: authDeps.join(", "),
            framework: "fastapi",
            file: file.path,
            line: line.lineNumber,
            kind: "auth",
            scope: ["/"],
            details: `FastAPI global app dependencies on ${appName}`,
            protectsAuth: true,
            protectsRateLimit: false,
          });
        }
        const rlDeps = deps.filter(isRateLimitName);
        if (rlDeps.length > 0) {
          globalAppRateLimit.set(`${file.path}:${appName}`, rlDeps);
          globalMiddleware.push({
            id: stableId("gmw", file.path, line.lineNumber, appName, "rl"),
            name: rlDeps.join(", "),
            framework: "fastapi",
            file: file.path,
            line: line.lineNumber,
            kind: "rate-limit",
            scope: ["/"],
            details: `FastAPI global rate limiter on ${appName}`,
            protectsAuth: false,
            protectsRateLimit: true,
          });
        }
      }

      // FastAPI APIRouter
      const routerInit = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*APIRouter\(/);
      if (routerInit) {
        const call = collectBalancedCall(cleaned, i);
        const varName = routerInit[1];
        const prefixMatch = call.text.match(/prefix\s*=\s*["']([^"']+)["']/);
        const deps = extractDependsNames(call.text);
        routers.set(`${file.path}:${varName}`, {
          varName,
          framework: "fastapi",
          prefix: prefixMatch ? prefixMatch[1] : "",
          dependencies: deps,
          file: file.path,
          line: line.lineNumber,
        });
        const authDeps = deps.filter(isAuthName);
        if (authDeps.length > 0) {
          globalMiddleware.push({
            id: stableId("gmw", file.path, line.lineNumber, varName),
            name: authDeps.join(", "),
            framework: "fastapi",
            file: file.path,
            line: line.lineNumber,
            kind: "auth",
            scope: [prefixMatch ? prefixMatch[1] : `/${varName}`],
            details: `APIRouter(${varName}) dependency guard`,
            protectsAuth: true,
            protectsRateLimit: false,
          });
        }
      }

      // Flask Blueprint
      const bpInit = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*Blueprint\(/);
      if (bpInit) {
        const call = collectBalancedCall(cleaned, i);
        const varName = bpInit[1];
        const prefixMatch = call.text.match(/url_prefix\s*=\s*["']([^"']+)["']/);
        routers.set(`${file.path}:${varName}`, {
          varName,
          framework: "flask",
          prefix: prefixMatch ? prefixMatch[1] : "",
          dependencies: [],
          file: file.path,
          line: line.lineNumber,
        });
      }

      // FastAPI include_router
      const includeMatch = trimmed.match(/\.include_router\(\s*([A-Za-z_][A-Za-z0-9_]*)/);
      if (includeMatch) {
        const call = collectBalancedCall(cleaned, i);
        const targetVar = includeMatch[1];
        const prefixMatch = call.text.match(/prefix\s*=\s*["']([^"']+)["']/);
        const deps = extractDependsNames(call.text);
        routerMounts.set(targetVar, {
          prefix: prefixMatch ? prefixMatch[1] : "",
          dependencies: deps,
          file: file.path,
        });
        const authDeps = deps.filter(isAuthName);
        if (authDeps.length > 0) {
          globalMiddleware.push({
            id: stableId("gmw", file.path, line.lineNumber, "inc", targetVar),
            name: authDeps.join(", "),
            framework: "fastapi",
            file: file.path,
            line: line.lineNumber,
            kind: "auth",
            scope: [prefixMatch ? prefixMatch[1] : "/"],
            details: `include_router(${targetVar}) dependency guard`,
            protectsAuth: true,
            protectsRateLimit: false,
          });
        }
      }

      // Flask register_blueprint
      const regBpMatch = trimmed.match(/\.register_blueprint\(\s*([A-Za-z_][A-Za-z0-9_]*)/);
      if (regBpMatch) {
        const call = collectBalancedCall(cleaned, i);
        const targetVar = regBpMatch[1];
        const prefixMatch = call.text.match(/url_prefix\s*=\s*["']([^"']+)["']/);
        routerMounts.set(targetVar, {
          prefix: prefixMatch ? prefixMatch[1] : "",
          dependencies: [],
          file: file.path,
        });
      }

      // Flask before_request auth guard
      const beforeReqMatch = trimmed.match(/^@([A-Za-z_][A-Za-z0-9_]*)\.before_request\b/);
      if (beforeReqMatch) {
        const targetObj = beforeReqMatch[1];
        for (let k = i + 1; k < Math.min(cleaned.length, i + 4); k++) {
          if (/^\s*def\s+/.test(cleaned[k].code)) {
            const endIdx = findBlockEnd(cleaned, k);
            const blockCode = cleaned
              .slice(k, endIdx + 1)
              .map((l) => l.code)
              .join("\n");
            if (/(?:verify_jwt|jwt|auth|session|current_user|token|abort\(\s*401)/i.test(blockCode)) {
              globalAppAuth.set(`${file.path}:${targetObj}`, ["before_request"]);
              globalMiddleware.push({
                id: stableId("gmw", file.path, line.lineNumber, "before", targetObj),
                name: "before_request",
                framework: "flask",
                file: file.path,
                line: line.lineNumber,
                kind: "auth",
                scope: ["/"],
                details: `Flask @${targetObj}.before_request authentication check`,
                protectsAuth: true,
                protectsRateLimit: false,
              });
            }
            break;
          }
        }
      }

      // Insecure FastAPI CORS: allow_origins=["*"] + allow_credentials=True
      if (/CORSMiddleware\b/.test(trimmed)) {
        const call = collectBalancedCall(cleaned, i);
        if (
          /allow_origins\s*=\s*\[\s*["']\*["']\s*\]/.test(call.text) &&
          /allow_credentials\s*=\s*True/.test(call.text)
        ) {
          const { snippet, snippetStartLine } = extractSnippet(file.lines, line.lineNumber, cleaned[call.endIndex].lineNumber);
          configSignals.push({
            id: stableId("cfg", file.path, line.lineNumber, "cors"),
            file: file.path,
            line: line.lineNumber,
            endLine: cleaned[call.endIndex].lineNumber,
            framework: "fastapi",
            kind: "insecure-cors",
            excerpt: trimmed,
            snippet,
            snippetStartLine,
            detail: "FastAPI CORSMiddleware allows wildcard origins (`['*']`) with `allow_credentials=True`.",
          });
        } else {
          globalMiddleware.push({
            id: stableId("gmw", file.path, line.lineNumber, "cors"),
            name: "CORSMiddleware",
            framework: "fastapi",
            file: file.path,
            line: line.lineNumber,
            kind: "cors",
            scope: ["/"],
            details: "CORS middleware configured",
            protectsAuth: false,
            protectsRateLimit: false,
          });
        }
      }

      // Weak secret fallbacks or hardcoded secrets in Python
      const secretFallback = trimmed.match(
        /([A-Z_]*(?:JWT_SECRET|SECRET_KEY|AUTH_SECRET|TOKEN_SECRET|API_SECRET)[A-Z_]*)\s*=\s*(?:os\.getenv|os\.environ\.get)\([^)]*,\s*["']([^"']{4,})["']\s*\)/
      );
      if (secretFallback) {
        const { snippet, snippetStartLine } = extractSnippet(file.lines, line.lineNumber, line.lineNumber);
        configSignals.push({
          id: stableId("cfg", file.path, line.lineNumber, "weak-secret"),
          file: file.path,
          line: line.lineNumber,
          endLine: line.lineNumber,
          framework: isFastAPI ? "fastapi" : isFlask ? "flask" : isDjango ? "django" : undefined,
          kind: "weak-secret-fallback",
          excerpt: trimmed,
          snippet,
          snippetStartLine,
          variableName: secretFallback[1],
          detail: `Environment secret \`${secretFallback[1]}\` falls back to a hardcoded literal value.`,
        });
      } else {
        const hardSecret = trimmed.match(
          /^(?:app\.config\[["']SECRET_KEY["']\]|([A-Z_]*(?:JWT_SECRET|SECRET_KEY|AUTH_SECRET|API_KEY|STRIPE_SECRET_KEY)[A-Z_]*))\s*=\s*["']([^"']{8,})["']/
        );
        if (hardSecret && !/^(?:your-|replace|change-me-later|placeholder|example)/i.test(hardSecret[2])) {
          const isApiKey = /(?:API_KEY|STRIPE_SECRET)/i.test(hardSecret[1] || "");
          const { snippet, snippetStartLine } = extractSnippet(file.lines, line.lineNumber, line.lineNumber);
          configSignals.push({
            id: stableId("cfg", file.path, line.lineNumber, isApiKey ? "api-key" : "jwt-secret"),
            file: file.path,
            line: line.lineNumber,
            endLine: line.lineNumber,
            framework: isFastAPI ? "fastapi" : isFlask ? "flask" : isDjango ? "django" : undefined,
            kind: isApiKey ? "hardcoded-api-key" : "hardcoded-jwt-secret",
            excerpt: trimmed,
            snippet,
            snippetStartLine,
            variableName: hardSecret[1] || "SECRET_KEY",
            detail: `Hardcoded secret literal assigned to \`${hardSecret[1] || "SECRET_KEY"}\`.`,
          });
        }
      }
    }
  }

  // Pass 2: Extract FastAPI & Flask decorated routes + Django views/urls
  const djangoViews = new Map<
    string,
    { file: string; line: number; endLine: number; decorators: string[]; body: string; signature: string; cleanedSlice: CleanedLine[] }
  >();

  for (const file of files) {
    const cleaned = fileCleaned.get(file.path);
    if (!cleaned) continue;

    // Collect Django function definitions for urls.py lookup
    if (frameworks.has("django")) {
      for (let i = 0; i < cleaned.length; i++) {
        const m = cleaned[i].code.match(/^(\s*)(?:async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/);
        if (!m || m[1].length > 0) continue;
        const decorators: string[] = [];
        for (let d = i - 1; d >= 0; d--) {
          const dt = cleaned[d].code.trim();
          if (!dt) continue;
          if (dt.startsWith("@")) decorators.unshift(dt);
          else break;
        }
        const sigCall = collectBalancedCall(cleaned, i);
        const endIdx = findBlockEnd(cleaned, i);
        const body = cleaned
          .slice(i, endIdx + 1)
          .map((l) => l.code)
          .join("\n");
        djangoViews.set(m[2], {
          file: file.path,
          line: cleaned[i].lineNumber,
          endLine: cleaned[endIdx].lineNumber,
          decorators,
          body,
          signature: sigCall.text,
          cleanedSlice: cleaned.slice(i, endIdx + 1),
        });
      }
    }

    // Walk decorated functions in FastAPI / Flask
    for (let i = 0; i < cleaned.length; i++) {
      const trimmed = cleaned[i].code.trim();
      const defMatch = trimmed.match(/^(?:async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/);
      if (!defMatch) continue;

      const handlerName = defMatch[1];
      const defIndent = cleaned[i].indent;

      // Gather stacked decorators immediately above this def (supporting multi-line decorators)
      const decorators: Array<{ text: string; startIdx: number }> = [];
      let scan = i - 1;
      while (scan >= 0) {
        const sTrim = cleaned[scan].code.trim();
        if (!sTrim) {
          scan -= 1;
          continue;
        }
        if (sTrim.startsWith("@") && cleaned[scan].indent <= defIndent) {
          const call = collectBalancedCall(cleaned, scan);
          decorators.unshift({ text: call.text, startIdx: scan });
          scan -= 1;
          continue;
        }
        // Handle closing line of a multi-line decorator
        if (scan > 0 && cleaned[scan].indent >= defIndent) {
          let foundStart = -1;
          for (let back = scan; back >= Math.max(0, scan - 8); back--) {
            if (cleaned[back].code.trim().startsWith("@")) {
              foundStart = back;
              break;
            }
          }
          if (foundStart !== -1) {
            const call = collectBalancedCall(cleaned, foundStart);
            if (call.endIndex >= scan) {
              decorators.unshift({ text: call.text, startIdx: foundStart });
              scan = foundStart - 1;
              continue;
            }
          }
        }
        break;
      }

      if (decorators.length === 0) continue;

      const routeMatches: Array<{
        framework: "fastapi" | "flask";
        targetObj: string;
        methods: HttpMethod[];
        subPath: string;
        decoratorText: string;
        startLine: number;
      }> = [];

      for (const dec of decorators) {
        const fastApiMatch = dec.text.match(
          /^@([A-Za-z_][A-Za-z0-9_]*)\.(get|post|put|patch|delete|options|head|api_route)\s*\(([\s\S]*)\)$/i
        );
        if (fastApiMatch) {
          const targetObj = fastApiMatch[1];
          const verb = fastApiMatch[2].toUpperCase();
          const argsText = fastApiMatch[3];
          const subPath = extractFirstStringArg(argsText);
          if (subPath !== null) {
            const fw: "fastapi" | "flask" = routers.get(`${file.path}:${targetObj}`)?.framework === "flask"
              ? "flask"
              : frameworks.has("fastapi") || dec.text.includes("response_model") || dec.text.includes("dependencies") || /Depends\(/.test(argsText)
                ? "fastapi"
                : "flask";
            const methods: HttpMethod[] =
              verb === "API_ROUTE" ? parsePythonMethods(argsText, "GET") : [verb as HttpMethod];
            routeMatches.push({
              framework: fw,
              targetObj,
              methods,
              subPath,
              decoratorText: dec.text,
              startLine: cleaned[dec.startIdx].lineNumber,
            });
            continue;
          }
        }

        const flaskMatch = dec.text.match(/^@([A-Za-z_][A-Za-z0-9_]*)\.route\s*\(([\s\S]*)\)$/i);
        if (flaskMatch) {
          const targetObj = flaskMatch[1];
          const argsText = flaskMatch[2];
          const subPath = extractFirstStringArg(argsText);
          if (subPath !== null) {
            const methods = parsePythonMethods(argsText, "GET");
            routeMatches.push({
              framework: "flask",
              targetObj,
              methods,
              subPath,
              decoratorText: dec.text,
              startLine: cleaned[dec.startIdx].lineNumber,
            });
          }
        }
      }

      if (routeMatches.length === 0) continue;

      const sigCall = collectBalancedCall(cleaned, i);
      const endIdx = findBlockEnd(cleaned, i);
      const bodyLines = cleaned.slice(i, endIdx + 1);
      const bodyCode = bodyLines.map((l) => l.code).join("\n");
      const allDecText = decorators.map((d) => d.text).join("\n");

      const firstRoute = routeMatches[0];
      const decoratorStartLine = Math.min(...routeMatches.map((r) => r.startLine));
      const { snippet, snippetStartLine } = extractSnippet(
        file.lines,
        decoratorStartLine,
        cleaned[endIdx].lineNumber,
        1,
        42
      );

      // Auth checks from decorators, Depends/Security, router deps, global app deps
      const attachedMiddleware: string[] = [];
      const authChecks: string[] = [];
      const globalAuthChecks: string[] = [];
      const rateLimitChecks: string[] = [];
      const validationChecks: string[] = [];

      for (const dec of decorators) {
        const decNameMatch = dec.text.match(/^@([A-Za-z_][A-Za-z0-9_.]*)/);
        if (decNameMatch) {
          const decName = decNameMatch[1];
          if (
            !decName.endsWith(".get") &&
            !decName.endsWith(".post") &&
            !decName.endsWith(".put") &&
            !decName.endsWith(".patch") &&
            !decName.endsWith(".delete") &&
            !decName.endsWith(".route") &&
            !decName.endsWith(".api_route")
          ) {
            attachedMiddleware.push(decName);
            if (isAuthName(decName)) authChecks.push(decName);
            if (isRateLimitName(decName)) rateLimitChecks.push(decName);
          }
        }
        for (const dep of extractDependsNames(dec.text)) {
          attachedMiddleware.push(dep);
          if (isAuthName(dep)) authChecks.push(dep);
          if (isRateLimitName(dep)) rateLimitChecks.push(dep);
        }
      }

      for (const dep of extractDependsNames(sigCall.text)) {
        attachedMiddleware.push(dep);
        if (isAuthName(dep)) authChecks.push(dep);
        if (isRateLimitName(dep)) rateLimitChecks.push(dep);
      }

      const routerDef = routers.get(`${file.path}:${firstRoute.targetObj}`);
      const mount = routerMounts.get(firstRoute.targetObj);

      for (const dep of [...(routerDef?.dependencies || []), ...(mount?.dependencies || [])]) {
        if (isAuthName(dep)) globalAuthChecks.push(dep);
        if (isRateLimitName(dep)) rateLimitChecks.push(dep);
      }

      for (const [key, checks] of globalAppAuth.entries()) {
        if (key.startsWith(`${file.path}:`) || mount?.file === key.split(":")[0]) {
          globalAuthChecks.push(...checks);
        }
      }
      for (const [key, checks] of globalAppRateLimit.entries()) {
        if (key.startsWith(`${file.path}:`) || mount?.file === key.split(":")[0]) {
          rateLimitChecks.push(...checks);
        }
      }

      // Check in-body auth calls (Flask verify_jwt_in_request, session check)
      if (/\bverify_jwt_in_request\s*\(/.test(bodyCode)) {
        authChecks.push("verify_jwt_in_request");
      }
      if (/\bget_jwt_identity\s*\(/.test(bodyCode)) {
        authChecks.push("get_jwt_identity");
      }
      for (const custom of customAuthRecognizers) {
        if (custom && new RegExp(`\\b${custom.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(bodyCode)) {
          authChecks.push(custom);
        }
      }

      // Input reading & validation
      const inputSources: string[] = [];
      let readsInput = false;
      if (/\brequest\.get_json\s*\(|\brequest\.json\b|\bawait\s+request\.json\s*\(/.test(bodyCode)) {
        readsInput = true;
        inputSources.push(firstRoute.framework === "fastapi" ? "await request.json()" : "request.get_json()");
      }
      if (/\brequest\.form\b|\brequest\.args\b|\brequest\.values\b/.test(bodyCode)) {
        readsInput = true;
        inputSources.push("request.form/args");
      }
      if (/:\s*dict\b|:\s*Dict\b|:\s*Any\b/.test(sigCall.text)) {
        readsInput = true;
        inputSources.push("dict payload");
      }

      // Check Pydantic BaseModel parameter types in FastAPI signature
      for (const modelName of pydanticModels) {
        if (new RegExp(`:\\s*${modelName}\\b`).test(sigCall.text)) {
          validationChecks.push(modelName);
          readsInput = true;
        }
      }
      if (/\.(?:model_validate|parse_obj|validate|load)\s*\(/.test(bodyCode)) {
        validationChecks.push("schema validation");
      }
      if (/\bSchema\(\)/.test(bodyCode) || /@use_args|@validate_with/.test(allDecText)) {
        validationChecks.push("Schema");
      }

      // Check ownership / role
      const roleOrOwnershipChecks = detectRoleOrOwnershipChecks(`${allDecText}\n${bodyCode}`);

      // DB operations
      const sensitiveOperations: string[] = [];
      let performsDbOperation = false;
      if (
        /\b(?:db\.|session\.|cursor\.|conn\.|engine\.|execute\(|query\(|find_one|find\(|insert_one|update_one|delete_one|objects\.|get_object_or_404|User\.|Order\.)/.test(
          bodyCode
        )
      ) {
        performsDbOperation = true;
        sensitiveOperations.push("database query/mutation");
      }
      if (/\b(?:open\(|os\.remove|shutil\.|send_file|Path\()/.test(bodyCode)) {
        sensitiveOperations.push("file system access");
      }
      if (/\b(?:stripe\.|charge|refund|checkout|billing|invoice)/i.test(bodyCode)) {
        sensitiveOperations.push("billing/payment operation");
      }

      // Injections
      const injectionSignals: InjectionSignal[] = [];
      for (const bl of bodyLines) {
        const lineText = bl.code;
        if (/\.execute\(\s*f["']|\.executemany\(\s*f["']|text\(\s*f["']/.test(lineText)) {
          injectionSignals.push({
            line: bl.lineNumber,
            column: 1,
            kind: "sql-template",
            excerpt: bl.raw.trim(),
          });
        } else if (/\.execute\(\s*["'][^"']*["']\s*(?:\+|%\s*|\.format\()/.test(lineText)) {
          injectionSignals.push({
            line: bl.lineNumber,
            column: 1,
            kind: "sql-concat",
            excerpt: bl.raw.trim(),
          });
        } else if (/\beval\s*\(|\bexec\s*\(/.test(lineText)) {
          injectionSignals.push({
            line: bl.lineNumber,
            column: 1,
            kind: "eval",
            excerpt: bl.raw.trim(),
          });
        } else if (/subprocess\.(?:run|Popen|call|check_output)\([^)]*shell\s*=\s*True/.test(lineText)) {
          injectionSignals.push({
            line: bl.lineNumber,
            column: 1,
            kind: "command-exec",
            excerpt: bl.raw.trim(),
          });
        }
      }

      // Sensitive exposure
      const hasResponseModel = /response_model\s*=/.test(allDecText);
      const hasSafeProjection =
        hasResponseModel ||
        /\.model_dump\(\s*exclude\s*=/.test(bodyCode) ||
        /\.dict\(\s*exclude\s*=/.test(bodyCode) ||
        /exclude\s*=\s*\{[^}]*password/i.test(bodyCode);

      const exposureSignals: ExposureSignal[] = [];
      if (!hasSafeProjection) {
        for (const bl of bodyLines) {
          const retMatch = bl.code.match(
            /\b(?:return\s+(?:jsonify\(|JSONResponse\()?)\s*([A-Za-z_][A-Za-z0-9_]*)\s*\)?\s*$/
          );
          if (retMatch && SENSITIVE_ENTITY_NAMES.has(retMatch[1].toLowerCase())) {
            exposureSignals.push({
              line: bl.lineNumber,
              column: 1,
              objectName: retMatch[1],
              excerpt: bl.raw.trim(),
              sink: "return",
            });
          } else if (
            /\breturn\s+\{/.test(bl.code) &&
            SENSITIVE_FIELD_NAMES.some((f) => new RegExp(`["']${f}["']\\s*:`).test(bl.code))
          ) {
            exposureSignals.push({
              line: bl.lineNumber,
              column: 1,
              objectName: "response dict",
              excerpt: bl.raw.trim(),
              sink: "return",
            });
          }
        }
      }

      for (const rm of routeMatches) {
        const routerPrefix = routerDef?.prefix || "";
        const mountPrefix = mount?.prefix || "";
        const fullPath = joinRoutePaths(joinRoutePaths(mountPrefix, routerPrefix), rm.subPath);
        const paramNames = extractRouteParams(fullPath);
        const queriesByParam =
          performsDbOperation &&
          paramNames.some((p) => new RegExp(`\\b${p}\\b`).test(bodyCode));

        for (const method of rm.methods) {
          const isAuthEp = isAuthEndpointPath(fullPath);
          const isPublicEp = isPublicEndpointPath(fullPath, method);
          const isSensitive =
            !isPublicEp &&
            (isStateMutatingMethod(method) ||
              isSensitivePath(fullPath) ||
              sensitiveOperations.some((op) => op !== "database query/mutation" || method !== "GET"));

          routes.push({
            id: stableId("rt", rm.framework, method, fullPath, file.path, rm.startLine),
            method,
            path: fullPath,
            framework: rm.framework,
            file: file.path,
            line: rm.startLine,
            endLine: cleaned[endIdx].lineNumber,
            snippet,
            snippetStartLine,
            handlerName,
            attachedMiddleware: dedupeStrings(attachedMiddleware),
            authChecks: dedupeStrings(authChecks),
            globalAuthChecks: dedupeStrings(globalAuthChecks),
            roleOrOwnershipChecks,
            validationChecks: dedupeStrings(validationChecks),
            rateLimitChecks: dedupeStrings(rateLimitChecks),
            readsInput,
            inputSources: dedupeStrings(inputSources),
            performsDbOperation,
            sensitiveOperations: dedupeStrings(sensitiveOperations),
            paramNames,
            queriesByParam,
            injectionSignals,
            exposureSignals,
            isPublicEndpoint: isPublicEp,
            isAuthEndpoint: isAuthEp,
            isRateLimitTarget: isRateLimitTargetPath(fullPath) || isAuthEp,
            isSensitiveRoute: isSensitive,
            reqVarName: "request",
            hasSafeProjection,
          });
        }
      }
    }
  }

  // Pass 3: Django urls.py route mapping
  if (frameworks.has("django")) {
    for (const file of files) {
      if (!file.path.endsWith("urls.py")) continue;
      const cleaned = fileCleaned.get(file.path);
      if (!cleaned) continue;

      for (const line of cleaned) {
        const pathMatch = line.code.match(
          /\b(?:re_)?path\(\s*["']([^"']*)["']\s*,\s*(?:views\.)?([A-Za-z_][A-Za-z0-9_]*)/
        );
        if (!pathMatch) continue;
        const rawRoute = pathMatch[1];
        const viewName = pathMatch[2];
        if (viewName === "include") continue;

        const viewInfo = djangoViews.get(viewName);
        if (!viewInfo) continue;

        const fullPath = joinRoutePaths("/", rawRoute);
        const paramNames = extractRouteParams(fullPath);
        const methods: HttpMethod[] = [];
        const decJoined = viewInfo.decorators.join("\n");
        const apiViewMatch = decJoined.match(/@api_view\(\s*\[([^\]]+)\]/);
        if (apiViewMatch) {
          for (const m of apiViewMatch[1].matchAll(/["']([A-Za-z]+)["']/g)) {
            methods.push(m[1].toUpperCase() as HttpMethod);
          }
        }
        if (methods.length === 0) methods.push("ALL");

        const authChecks = viewInfo.decorators.filter((d) => isAuthName(d.replace(/^@|\(.*$/g, "")));
        const rateLimitChecks = viewInfo.decorators.filter((d) =>
          isRateLimitName(d.replace(/^@|\(.*$/g, ""))
        );
        const roleOrOwnershipChecks = detectRoleOrOwnershipChecks(`${decJoined}\n${viewInfo.body}`);
        const validationChecks = /\bSerializer\(|\bModelForm\(|\bForm\(/.test(viewInfo.body)
          ? ["Serializer"]
          : [];
        const performsDbOperation = /\.objects\.|connection\.cursor|raw\(/.test(viewInfo.body);
        const readsInput = /request\.(?:POST|data|body|GET)/.test(viewInfo.body);

        const viewFile = files.find((f) => f.path === viewInfo.file);
        const { snippet, snippetStartLine } = viewFile
          ? extractSnippet(viewFile.lines, viewInfo.line, viewInfo.endLine, 2, 40)
          : { snippet: viewInfo.body, snippetStartLine: viewInfo.line };

        const injectionSignals: InjectionSignal[] = [];
        for (const bl of viewInfo.cleanedSlice) {
          if (/\.execute\(\s*f["']|\.raw\(\s*f["']/.test(bl.code)) {
            injectionSignals.push({
              line: bl.lineNumber,
              column: 1,
              kind: "sql-template",
              excerpt: bl.raw.trim(),
            });
          }
        }

        for (const method of methods) {
          const isAuthEp = isAuthEndpointPath(fullPath);
          const isPublicEp = isPublicEndpointPath(fullPath, method);
          routes.push({
            id: stableId("rt", "django", method, fullPath, viewInfo.file, viewInfo.line),
            method,
            path: fullPath,
            framework: "django",
            file: viewInfo.file,
            line: viewInfo.line,
            endLine: viewInfo.endLine,
            snippet,
            snippetStartLine,
            handlerName: viewName,
            attachedMiddleware: viewInfo.decorators,
            authChecks: dedupeStrings(authChecks),
            globalAuthChecks: [],
            roleOrOwnershipChecks,
            validationChecks,
            rateLimitChecks,
            readsInput,
            inputSources: readsInput ? ["request.data / request.POST"] : [],
            performsDbOperation,
            sensitiveOperations: performsDbOperation ? ["database query/mutation"] : [],
            paramNames,
            queriesByParam: performsDbOperation && paramNames.some((p) => new RegExp(`\\b${p}\\b`).test(viewInfo.body)),
            injectionSignals,
            exposureSignals: [],
            isPublicEndpoint: isPublicEp,
            isAuthEndpoint: isAuthEp,
            isRateLimitTarget: isRateLimitTargetPath(fullPath) || isAuthEp,
            isSensitiveRoute: !isPublicEp && (isStateMutatingMethod(method) || isSensitivePath(fullPath)),
            reqVarName: "request",
            hasSafeProjection: false,
          });
        }
      }
    }
  }

  // Deduplicate routes by method + path + file + line
  const dedupedRoutes = Array.from(new Map(routes.map((r) => [r.id, r])).values());

  return {
    frameworks: Array.from(frameworks),
    globalMiddleware: globalMiddleware.filter((mw) =>
      matchesRoutePrefix("/", mw.scope[0] || "/") || mw.scope.length > 0
    ),
    routes: dedupedRoutes,
    configSignals,
    warnings,
  };
}
