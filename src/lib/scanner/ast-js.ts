import path from "node:path";
import * as parser from "@babel/parser";
import _traverse from "@babel/traverse";
import * as t from "@babel/types";
import {
  SENSITIVE_ENTITY_NAMES,
  SENSITIVE_FIELD_NAMES,
  extractSnippet,
  normalizePosix,
} from "./constants";
import {
  buildAuthMatcher,
  dedupeStrings,
  detectRoleOrOwnershipChecks,
  extractRouteParams,
  isAuthEndpointPath,
  isLikelyPlaceholderSecret,
  isPublicEndpointPath,
  isRateLimitName,
  isRateLimitTargetPath,
  isSensitivePath,
  isStateMutatingMethod,
  isValidationName,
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

const traverse: typeof _traverse =
  typeof _traverse === "function"
    ? _traverse
    : (_traverse as unknown as { default: typeof _traverse }).default;

interface JsAnalysisResult {
  frameworks: FrameworkId[];
  globalMiddleware: GlobalMiddlewareInfo[];
  routes: RawRoute[];
  configSignals: ConfigSignal[];
  warnings: string[];
}

interface ParsedFileInfo {
  file: SourceFile;
  ast: t.File;
  imports: Map<string, { source: string; importedName: string }>; // localName -> { source, importedName }
  routerVars: Map<string, "express" | "fastify" | "hono">;
  localAuthHelpers: Set<string>;
  localRateLimitHelpers: Set<string>;
  hasExpress: boolean;
  hasFastify: boolean;
  hasHono: boolean;
  hasNext: boolean;
}

interface RouterMount {
  targetFile: string;
  targetExport: string;
  prefix: string;
  authMiddleware: string[];
  rateLimitMiddleware: string[];
  generalMiddleware: string[];
  framework: FrameworkId;
}

interface NextMiddlewareCoverage {
  file: string;
  line: number;
  matchers: string[];
  protectsAuth: boolean;
  authName: string;
  publicBypassPaths: string[];
}

const HTTP_METHOD_MAP: Record<string, HttpMethod> = {
  get: "GET",
  post: "POST",
  put: "PUT",
  patch: "PATCH",
  delete: "DELETE",
  del: "DELETE",
  all: "ALL",
  head: "HEAD",
  options: "OPTIONS",
};

const NEXT_HTTP_METHODS = new Set<string>(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);

const API_KEY_PATTERNS: Array<{ name: string; regex: RegExp }> = [
  { name: "AWS Access Key", regex: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: "Stripe Secret Key", regex: /\bsk_(?:live|test)_[A-Za-z0-9_]{16,}\b/ },
  { name: "GitHub Token", regex: /\bgh[pousr]_[A-Za-z0-9_]{20,}\b/ },
  { name: "Slack Token", regex: /\bxox[baprs]-[A-Za-z0-9-]{16,}\b/ },
  { name: "Private Key Block", regex: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
];

function getCalleeName(node: t.Node | null | undefined): string {
  if (!node) return "";
  if (t.isIdentifier(node)) return node.name;
  if (t.isMemberExpression(node)) {
    const obj = getCalleeName(node.object);
    const prop = t.isIdentifier(node.property)
      ? node.property.name
      : t.isStringLiteral(node.property)
        ? node.property.value
        : "";
    return obj && prop ? `${obj}.${prop}` : prop || obj;
  }
  if (t.isCallExpression(node)) {
    return getCalleeName(node.callee);
  }
  return "";
}

function getStringValue(node: t.Node | null | undefined): string | null {
  if (!node) return null;
  if (t.isStringLiteral(node)) return node.value;
  if (t.isTemplateLiteral(node) && node.expressions.length === 0) {
    return node.quasis.map((q) => q.value.cooked ?? q.value.raw).join("");
  }
  return null;
}

function resolveRelativeImport(
  fromFilePosix: string,
  specifier: string,
  fileMap: Map<string, ParsedFileInfo>
): string | null {
  if (!specifier.startsWith(".") && !specifier.startsWith("@/")) return null;
  const baseDir = path.posix.dirname(fromFilePosix);
  let targetBase: string;

  if (specifier.startsWith("@/")) {
    targetBase = specifier.slice(2);
    // Try both root and src/
    const candidates = [targetBase, `src/${targetBase}`];
    for (const c of candidates) {
      const resolved = findMatchingFile(c, fileMap);
      if (resolved) return resolved;
    }
    return null;
  }

  targetBase = normalizePosix(path.posix.normalize(path.posix.join(baseDir, specifier)));
  return findMatchingFile(targetBase, fileMap);
}

function findMatchingFile(basePosix: string, fileMap: Map<string, ParsedFileInfo>): string | null {
  const clean = basePosix.replace(/^\/+/, "");
  const tryPaths = [
    clean,
    `${clean}.ts`,
    `${clean}.tsx`,
    `${clean}.js`,
    `${clean}.jsx`,
    `${clean}.mjs`,
    `${clean}.cjs`,
    `${clean}/index.ts`,
    `${clean}/index.tsx`,
    `${clean}/index.js`,
    `${clean}/index.jsx`,
  ];
  for (const candidate of tryPaths) {
    if (fileMap.has(candidate)) return candidate;
  }
  return null;
}

function nodeSlice(file: SourceFile, node: t.Node): string {
  if (typeof node.start === "number" && typeof node.end === "number") {
    return file.content.slice(node.start, node.end);
  }
  const startLine = node.loc?.start.line ?? 1;
  const endLine = node.loc?.end.line ?? startLine;
  return file.lines.slice(Math.max(0, startLine - 1), Math.min(file.lines.length, endLine)).join("\n");
}

function isDynamicStringExpr(node: t.Node | null | undefined): "template" | "concat" | null {
  if (!node) return null;
  if (t.isTemplateLiteral(node) && node.expressions.length > 0) {
    return "template";
  }
  if (t.isBinaryExpression(node) && node.operator === "+") {
    return "concat";
  }
  if (t.isCallExpression(node)) {
    const callee = getCalleeName(node.callee);
    if (callee.endsWith(".concat") && node.arguments.length > 0) {
      return "concat";
    }
  }
  return null;
}

function isFunctionLike(node: t.Node | null | undefined): node is t.Function {
  return (
    t.isFunctionDeclaration(node) ||
    t.isFunctionExpression(node) ||
    t.isArrowFunctionExpression(node)
  );
}

function unwrapNextRoutePath(filePath: string): { routePath: string; kind: "app" | "pages" } | null {
  const norm = normalizePosix(filePath);

  // Next.js App Router: app/**/route.ts or src/app/**/route.ts
  const appMatch = norm.match(/^(?:.*\/)?app\/(.*\/)?route\.(?:[jt]sx?|mjs|cjs)$/);
  if (appMatch) {
    const inner = (appMatch[1] || "")
      .split("/")
      .filter((seg) => seg && !(seg.startsWith("(") && seg.endsWith(")")) && !seg.startsWith("@"));
    return {
      routePath: `/${inner.join("/")}` || "/",
      kind: "app",
    };
  }

  // Next.js Pages API: pages/api/**/* or src/pages/api/**/*
  const pagesMatch = norm.match(/^(?:.*\/)?pages\/(api\/.+)\.(?:[jt]sx?|mjs|cjs)$/);
  if (pagesMatch) {
    const cleaned = pagesMatch[1].replace(/\/index$/, "");
    return {
      routePath: `/${cleaned}`,
      kind: "pages",
    };
  }

  return null;
}

function isNextMiddlewareFile(filePath: string): boolean {
  const norm = normalizePosix(filePath);
  return /^(?:src\/)?(?:middleware|proxy)\.(?:[jt]sx?|mjs|cjs)$/.test(norm);
}

function extractMiddlewareNamesFromNode(node: t.Node): string[] {
  const names: string[] = [];
  if (t.isIdentifier(node)) {
    names.push(node.name);
  } else if (t.isMemberExpression(node)) {
    const name = getCalleeName(node);
    if (name) names.push(name);
  } else if (t.isCallExpression(node)) {
    const name = getCalleeName(node.callee);
    if (name) names.push(name);
  } else if (t.isArrayExpression(node)) {
    for (const el of node.elements) {
      if (el && !t.isSpreadElement(el)) {
        names.push(...extractMiddlewareNamesFromNode(el));
      }
    }
  }
  return names;
}

function getObjectBooleanKeys(obj: t.ObjectExpression): { keys: string[]; hasPasswordLike: boolean } {
  const keys: string[] = [];
  let hasPasswordLike = false;
  for (const prop of obj.properties) {
    if (t.isObjectProperty(prop)) {
      const k = t.isIdentifier(prop.key)
        ? prop.key.name
        : t.isStringLiteral(prop.key)
          ? prop.key.value
          : "";
      if (k) {
        keys.push(k);
        if (
          SENSITIVE_FIELD_NAMES.some((sf) => sf.toLowerCase() === k.toLowerCase()) &&
          t.isBooleanLiteral(prop.value) &&
          prop.value.value === true
        ) {
          hasPasswordLike = true;
        }
      }
    }
  }
  return { keys, hasPasswordLike };
}

function checkNodeHasSafeSelect(bodyNode: t.Node, targetVarName: string): boolean {
  let safe = false;
  const checkCall = (call: t.CallExpression) => {
    const callee = getCalleeName(call.callee);
    // Mongoose .select("-password -salt")
    if (callee.endsWith(".select") && call.arguments.length > 0) {
      const argStr = getStringValue(call.arguments[0]);
      if (argStr && (argStr.includes("-password") || argStr.includes("-hash") || !argStr.includes("password"))) {
        safe = true;
      }
    }
    // Prisma select: { id: true, email: true }
    for (const arg of call.arguments) {
      if (t.isObjectExpression(arg)) {
        for (const prop of arg.properties) {
          if (
            t.isObjectProperty(prop) &&
            t.isIdentifier(prop.key, { name: "select" }) &&
            t.isObjectExpression(prop.value)
          ) {
            const { hasPasswordLike } = getObjectBooleanKeys(prop.value);
            if (!hasPasswordLike) {
              safe = true;
            }
          }
        }
      }
    }
  };

  traverse(
    t.isFile(bodyNode) ? bodyNode : t.file(t.program([t.isStatement(bodyNode) ? bodyNode : t.expressionStatement(bodyNode as t.Expression)])),
    {
      VariableDeclarator(p) {
        if (t.isIdentifier(p.node.id, { name: targetVarName }) && p.node.init) {
          // Check if assigned from destructuring omission or sanitize helper
          if (t.isCallExpression(p.node.init)) {
            const cn = getCalleeName(p.node.init.callee);
            if (/(?:sanitize|omit|pick|toDto|toPublic|strip)/i.test(cn)) {
              safe = true;
            }
            checkCall(p.node.init);
          } else if (t.isAwaitExpression(p.node.init) && t.isCallExpression(p.node.init.argument)) {
            checkCall(p.node.init.argument);
          }
        }
        // const { passwordHash, ...safeUser } = user
        if (t.isObjectPattern(p.node.id)) {
          const hasRestTarget = p.node.id.properties.some(
            (prop) => t.isRestElement(prop) && t.isIdentifier(prop.argument, { name: targetVarName })
          );
          const stripsSensitive = p.node.id.properties.some(
            (prop) =>
              t.isObjectProperty(prop) &&
              t.isIdentifier(prop.key) &&
              SENSITIVE_FIELD_NAMES.some((sf) => sf.toLowerCase() === (prop.key as t.Identifier).name.toLowerCase())
          );
          if (hasRestTarget && stripsSensitive) {
            safe = true;
          }
        }
      },
    }
  );
  return safe;
}

export function analyzeJsTsFiles(
  files: SourceFile[],
  customAuthRecognizers: string[]
): JsAnalysisResult {
  const frameworks = new Set<FrameworkId>();
  const globalMiddleware: GlobalMiddlewareInfo[] = [];
  const routes: RawRoute[] = [];
  const configSignals: ConfigSignal[] = [];
  const warnings: string[] = [];

  const { isAuthName } = buildAuthMatcher(customAuthRecognizers);
  const parsedFiles = new Map<string, ParsedFileInfo>();
  const nextMiddlewareCoverages: NextMiddlewareCoverage[] = [];
  const routerMounts: RouterMount[] = [];
  const globalExpressAuth: Array<{ file: string; prefix: string; name: string; line: number; orderLine: number }> = [];
  const globalExpressRateLimit: Array<{ file: string; prefix: string; name: string }> = [];

  // Sub-pass A: Parse every JS/TS file into a Babel AST once & detect frameworks + imports + local helpers
  for (const file of files) {
    let ast: t.File;
    try {
      ast = parser.parse(file.content, {
        sourceType: "unambiguous",
        errorRecovery: true,
        plugins: [
          "typescript",
          "jsx",
          "decorators-legacy",
          "classProperties",
          "classPrivateProperties",
          "classPrivateMethods",
          "dynamicImport",
          "topLevelAwait",
          "objectRestSpread",
          "optionalChaining",
          "nullishCoalescingOperator",
          "importAttributes",
        ],
      });
    } catch (err) {
      warnings.push(
        `AST parse skipped for "${file.path}": ${err instanceof Error ? err.message : String(err)}`
      );
      continue;
    }

    const imports = new Map<string, { source: string; importedName: string }>();
    const routerVars = new Map<string, "express" | "fastify" | "hono">();
    const localAuthHelpers = new Set<string>();
    const localRateLimitHelpers = new Set<string>();
    let hasExpress = false;
    let hasFastify = false;
    let hasHono = false;
    let hasNext = false;

    traverse(ast, {
      ImportDeclaration(p) {
        const src = p.node.source.value;
        if (src === "express") {
          hasExpress = true;
          frameworks.add("express");
        } else if (src === "fastify" || src.startsWith("@fastify/")) {
          hasFastify = true;
          frameworks.add("fastify");
        } else if (src === "hono" || src.startsWith("hono/")) {
          hasHono = true;
          frameworks.add("hono");
        } else if (src === "next" || src.startsWith("next/")) {
          hasNext = true;
        }

        for (const spec of p.node.specifiers) {
          if (t.isImportDefaultSpecifier(spec)) {
            imports.set(spec.local.name, { source: src, importedName: "default" });
          } else if (t.isImportSpecifier(spec)) {
            const imported = t.isIdentifier(spec.imported)
              ? spec.imported.name
              : spec.imported.value;
            imports.set(spec.local.name, { source: src, importedName: imported });
          } else if (t.isImportNamespaceSpecifier(spec)) {
            imports.set(spec.local.name, { source: src, importedName: "*" });
          }
        }
      },
      VariableDeclarator(p) {
        // CommonJS require(...)
        if (
          t.isCallExpression(p.node.init) &&
          t.isIdentifier(p.node.init.callee, { name: "require" }) &&
          p.node.init.arguments.length > 0
        ) {
          const reqSrc = getStringValue(p.node.init.arguments[0]);
          if (reqSrc) {
            if (reqSrc === "express") {
              hasExpress = true;
              frameworks.add("express");
            } else if (reqSrc === "fastify" || reqSrc.startsWith("@fastify/")) {
              hasFastify = true;
              frameworks.add("fastify");
            } else if (reqSrc === "hono" || reqSrc.startsWith("hono/")) {
              hasHono = true;
              frameworks.add("hono");
            } else if (reqSrc === "next" || reqSrc.startsWith("next/")) {
              hasNext = true;
            }

            if (t.isIdentifier(p.node.id)) {
              imports.set(p.node.id.name, { source: reqSrc, importedName: "default" });
            } else if (t.isObjectPattern(p.node.id)) {
              for (const prop of p.node.id.properties) {
                if (t.isObjectProperty(prop) && t.isIdentifier(prop.key) && t.isIdentifier(prop.value)) {
                  imports.set(prop.value.name, { source: reqSrc, importedName: prop.key.name });
                }
              }
            }
          }
        }

        // Router/app instantiations: express(), Router(), Fastify(), new Hono()
        if (t.isIdentifier(p.node.id) && p.node.init) {
          if (t.isCallExpression(p.node.init)) {
            const cn = getCalleeName(p.node.init.callee);
            if (cn === "express" || cn === "express.Router" || cn === "Router") {
              routerVars.set(p.node.id.name, "express");
              hasExpress = true;
              frameworks.add("express");
            } else if (cn === "fastify" || cn === "Fastify") {
              routerVars.set(p.node.id.name, "fastify");
              hasFastify = true;
              frameworks.add("fastify");
            }
          } else if (t.isNewExpression(p.node.init)) {
            const cn = getCalleeName(p.node.init.callee);
            if (cn === "Hono") {
              routerVars.set(p.node.id.name, "hono");
              hasHono = true;
              frameworks.add("hono");
            }
          }
        }

        // Detect rate limiter variables like const authLimiter = rateLimit({...})
        if (t.isIdentifier(p.node.id) && t.isCallExpression(p.node.init)) {
          const cn = getCalleeName(p.node.init.callee);
          if (isRateLimitName(cn) || isRateLimitName(p.node.id.name)) {
            localRateLimitHelpers.add(p.node.id.name);
          }
        }
      },
    });

    // Check Next.js route file conventions
    const nextRoute = unwrapNextRoutePath(file.path);
    if (nextRoute) {
      frameworks.add(nextRoute.kind === "app" ? "nextjs-app" : "nextjs-pages");
      hasNext = true;
    }

    // Identify local auth helper functions by name or body inspection
    traverse(ast, {
      FunctionDeclaration(p) {
        if (!p.node.id) return;
        const name = p.node.id.name;
        const bodySlice = nodeSlice(file, p.node);
        if (
          isAuthName(name) ||
          /(?:jwt\.verify|jwtVerify|verifyIdToken|getServerSession|getToken|401)/.test(bodySlice) &&
            /(?:authorization|bearer|cookie|session|token)/i.test(bodySlice) &&
            /(?:req|request|header)/i.test(bodySlice)
        ) {
          localAuthHelpers.add(name);
        }
        if (isRateLimitName(name)) {
          localRateLimitHelpers.add(name);
        }
      },
    });

    parsedFiles.set(file.path, {
      file,
      ast,
      imports,
      routerVars,
      localAuthHelpers,
      localRateLimitHelpers,
      hasExpress,
      hasFastify,
      hasHono,
      hasNext,
    });
  }

  // Helper to check if an identifier is an auth helper (built-in, custom, local, or imported from a local auth file)
  const isEffectiveAuthIdentifier = (name: string, info: ParsedFileInfo): boolean => {
    if (isAuthName(name)) return true;
    if (info.localAuthHelpers.has(name)) return true;
    const base = name.split(".")[0];
    const imp = info.imports.get(base);
    if (imp) {
      if (isAuthName(imp.importedName)) return true;
      const target = resolveRelativeImport(info.file.path, imp.source, parsedFiles);
      if (target) {
        const targetInfo = parsedFiles.get(target);
        if (targetInfo && targetInfo.localAuthHelpers.has(imp.importedName)) {
          return true;
        }
      }
    }
    return false;
  };

  const isEffectiveRateLimitIdentifier = (name: string, info: ParsedFileInfo): boolean => {
    if (isRateLimitName(name)) return true;
    if (info.localRateLimitHelpers.has(name)) return true;
    const base = name.split(".")[0];
    const imp = info.imports.get(base);
    if (imp) {
      if (isRateLimitName(imp.importedName)) return true;
      const target = resolveRelativeImport(info.file.path, imp.source, parsedFiles);
      if (target) {
        const targetInfo = parsedFiles.get(target);
        if (targetInfo && targetInfo.localRateLimitHelpers.has(imp.importedName)) {
          return true;
        }
      }
    }
    return false;
  };

  // Sub-pass B: Discover global middleware (Next.js middleware.ts + Express/Fastify/Hono .use / .route mounts)
  for (const info of parsedFiles.values()) {
    const { file, ast } = info;

    // Next.js middleware.ts / proxy.ts
    if (isNextMiddlewareFile(file.path) && (info.hasNext || frameworks.has("nextjs-app") || frameworks.has("nextjs-pages"))) {
      let matchers: string[] = ["/"];
      let mwLine = 1;
      let protectsAuth = false;
      let authName = "Next.js Middleware";
      const publicBypassPaths: string[] = [];

      traverse(ast, {
        ExportNamedDeclaration(p) {
          // export const config = { matcher: [...] }
          if (t.isVariableDeclaration(p.node.declaration)) {
            for (const decl of p.node.declaration.declarations) {
              if (t.isIdentifier(decl.id, { name: "config" }) && t.isObjectExpression(decl.init)) {
                for (const prop of decl.init.properties) {
                  if (t.isObjectProperty(prop) && t.isIdentifier(prop.key, { name: "matcher" })) {
                    if (t.isStringLiteral(prop.value)) {
                      matchers = [prop.value.value];
                    } else if (t.isArrayExpression(prop.value)) {
                      const list = prop.value.elements
                        .map((el) => (el && t.isStringLiteral(el) ? el.value : null))
                        .filter((v): v is string => v !== null);
                      if (list.length > 0) matchers = list;
                    }
                  }
                }
              }
            }
          }
          // export function middleware(...) / proxy(...)
          if (
            t.isFunctionDeclaration(p.node.declaration) &&
            p.node.declaration.id &&
            (p.node.declaration.id.name === "middleware" || p.node.declaration.id.name === "proxy")
          ) {
            mwLine = p.node.loc?.start.line ?? 1;
            const bodyText = nodeSlice(file, p.node);
            if (
              /(?:jwtVerify|jwt\.verify|getToken|getSession|getServerSession|clerkMiddleware|auth\.protect|requireAuth|401|Unauthorized)/i.test(
                bodyText
              )
            ) {
              protectsAuth = true;
              const matchAuth = bodyText.match(/(jwtVerify|jwt\.verify|getToken|getSession|getServerSession|clerkMiddleware|auth\.protect)/);
              if (matchAuth) authName = `Next.js Middleware (${matchAuth[1]})`;
            }
            for (const custom of customAuthRecognizers) {
              if (custom && bodyText.includes(custom)) {
                protectsAuth = true;
                authName = `Next.js Middleware (${custom})`;
              }
            }
          }
        },
        VariableDeclarator(p) {
          if (t.isIdentifier(p.node.id) && /PUBLIC_?PATHS/i.test(p.node.id.name) && t.isArrayExpression(p.node.init)) {
            for (const el of p.node.init.elements) {
              if (el && t.isStringLiteral(el)) publicBypassPaths.push(el.value);
            }
          }
        },
      });

      nextMiddlewareCoverages.push({
        file: file.path,
        line: mwLine,
        matchers,
        protectsAuth,
        authName,
        publicBypassPaths,
      });

      globalMiddleware.push({
        id: stableId("gmw", file.path, mwLine, "next"),
        name: protectsAuth ? authName : "Next.js Middleware (non-auth)",
        framework: "nextjs-app",
        file: file.path,
        line: mwLine,
        kind: protectsAuth ? "auth" : "general",
        scope: matchers,
        details: protectsAuth
          ? `Protects ${matchers.join(", ")} with session/token verification`
          : `Matches ${matchers.join(", ")}, but does not enforce authentication`,
        protectsAuth,
        protectsRateLimit: false,
      });
    }

    // Express / Fastify / Hono .use(...) and .route(...) mounts
    traverse(ast, {
      CallExpression(p) {
        if (!t.isMemberExpression(p.node.callee) || !t.isIdentifier(p.node.callee.property)) return;
        const methodName = p.node.callee.property.name;
        if (methodName !== "use" && methodName !== "route" && methodName !== "register" && methodName !== "addHook") {
          return;
        }
        const objName = getCalleeName(p.node.callee.object);
        const routerKind = info.routerVars.get(objName);
        if (!routerKind && methodName !== "use") return;
        if (!routerKind && !info.hasExpress && !info.hasFastify && !info.hasHono) return;

        const args = p.node.arguments;
        if (args.length === 0) return;

        const line = p.node.loc?.start.line ?? 1;
        let prefix = "/";
        let mwStartIdx = 0;

        const firstStr = getStringValue(args[0]);
        if (firstStr !== null) {
          prefix = firstStr;
          mwStartIdx = 1;
        }

        const fw: FrameworkId = routerKind || (info.hasExpress ? "express" : info.hasFastify ? "fastify" : "hono");

        const authMws: string[] = [];
        const rlMws: string[] = [];
        const generalMws: string[] = [];

        for (let idx = mwStartIdx; idx < args.length; idx++) {
          const arg = args[idx];
          if (t.isSpreadElement(arg)) continue;

          // Check CORS misconfiguration: app.use(cors({ origin: "*", credentials: true }))
          if (t.isCallExpression(arg) && getCalleeName(arg.callee) === "cors") {
            let wildcardOrigin = false;
            let allowsCredentials = false;
            const corsArg = arg.arguments[0];
            if (t.isObjectExpression(corsArg)) {
              for (const prop of corsArg.properties) {
                if (t.isObjectProperty(prop) && t.isIdentifier(prop.key)) {
                  if (prop.key.name === "origin") {
                    const str = getStringValue(prop.value);
                    if (str === "*") wildcardOrigin = true;
                    if (t.isBooleanLiteral(prop.value) && prop.value.value === true) wildcardOrigin = true;
                  }
                  if (prop.key.name === "credentials" && t.isBooleanLiteral(prop.value) && prop.value.value === true) {
                    allowsCredentials = true;
                  }
                }
              }
            }
            if (wildcardOrigin && allowsCredentials) {
              const { snippet, snippetStartLine } = extractSnippet(file.lines, line, p.node.loc?.end.line ?? line);
              configSignals.push({
                id: stableId("cfg", file.path, line, "cors"),
                file: file.path,
                line,
                endLine: p.node.loc?.end.line ?? line,
                framework: fw,
                kind: "insecure-cors",
                excerpt: file.lines[line - 1]?.trim() || "cors({ origin: '*', credentials: true })",
                snippet,
                snippetStartLine,
                detail: "CORS is configured with `origin: \"*\"` and `credentials: true`, allowing untrusted cross-origin requests with user credentials.",
              });
            } else {
              globalMiddleware.push({
                id: stableId("gmw", file.path, line, "cors"),
                name: "cors",
                framework: fw,
                file: file.path,
                line,
                kind: "cors",
                scope: [prefix],
                details: wildcardOrigin ? "Wildcard CORS origin (no credentials)" : "Origin-restricted CORS middleware",
                protectsAuth: false,
                protectsRateLimit: false,
              });
            }
            continue;
          }

          if (t.isCallExpression(arg) && getCalleeName(arg.callee) === "helmet") {
            globalMiddleware.push({
              id: stableId("gmw", file.path, line, "helmet"),
              name: "helmet",
              framework: fw,
              file: file.path,
              line,
              kind: "security-headers",
              scope: [prefix],
              details: "HTTP security headers middleware",
              protectsAuth: false,
              protectsRateLimit: false,
            });
            continue;
          }

          const mwNames = extractMiddlewareNamesFromNode(arg);
          for (const mwName of mwNames) {
            if (isEffectiveAuthIdentifier(mwName, info)) {
              authMws.push(mwName);
            } else if (isEffectiveRateLimitIdentifier(mwName, info)) {
              rlMws.push(mwName);
            } else if (t.isIdentifier(arg)) {
              // Might be a mounted sub-router imported from another file!
              const imp = info.imports.get(mwName);
              if (imp) {
                const targetFile = resolveRelativeImport(file.path, imp.source, parsedFiles);
                if (targetFile && parsedFiles.get(targetFile)?.routerVars.size) {
                  routerMounts.push({
                    targetFile,
                    targetExport: imp.importedName,
                    prefix,
                    authMiddleware: [...authMws],
                    rateLimitMiddleware: [...rlMws],
                    generalMiddleware: [...generalMws],
                    framework: fw,
                  });
                  continue;
                }
              }
              generalMws.push(mwName);
            }
          }
        }

        // Record global/router-level auth middleware on this file (ordered by line!)
        for (const a of authMws) {
          globalExpressAuth.push({ file: file.path, prefix, name: a, line, orderLine: line });
          if (args.length === mwStartIdx + authMws.length || !args.some((x) => t.isIdentifier(x) && info.imports.has(x.name))) {
            globalMiddleware.push({
              id: stableId("gmw", file.path, line, a),
              name: a,
              framework: fw,
              file: file.path,
              line,
              kind: "auth",
              scope: [prefix],
              details: `Protects ${prefix === "/" ? "all subsequent routes" : `${prefix}*`} via ${fw} middleware`,
              protectsAuth: true,
              protectsRateLimit: false,
            });
          } else {
            globalMiddleware.push({
              id: stableId("gmw", file.path, line, a, prefix),
              name: a,
              framework: fw,
              file: file.path,
              line,
              kind: "auth",
              scope: [prefix],
              details: `Mounted guard on ${prefix}`,
              protectsAuth: true,
              protectsRateLimit: false,
            });
          }
        }

        for (const r of rlMws) {
          globalExpressRateLimit.push({ file: file.path, prefix, name: r });
          globalMiddleware.push({
            id: stableId("gmw", file.path, line, "rl", r),
            name: r,
            framework: fw,
            file: file.path,
            line,
            kind: "rate-limit",
            scope: [prefix],
            details: `Rate limiter covering ${prefix === "/" ? "all routes" : `${prefix}*`}`,
            protectsAuth: false,
            protectsRateLimit: true,
          });
        }

        // Fastify addHook('onRequest' | 'preHandler', ...)
        if (methodName === "addHook" && args.length >= 2) {
          const hookName = getStringValue(args[0]);
          if (hookName === "onRequest" || hookName === "preHandler") {
            const hookBody = nodeSlice(file, args[1]);
            const hookIdent = getCalleeName(args[1]);
            if (isEffectiveAuthIdentifier(hookIdent, info) || /jwtVerify|verifyToken|requireAuth/i.test(hookBody)) {
              const name = hookIdent || `addHook(${hookName})`;
              globalExpressAuth.push({ file: file.path, prefix: "/", name, line, orderLine: line });
              globalMiddleware.push({
                id: stableId("gmw", file.path, line, "hook", name),
                name,
                framework: "fastify",
                file: file.path,
                line,
                kind: "auth",
                scope: ["/"],
                details: `Fastify ${hookName} hook enforces authentication`,
                protectsAuth: true,
                protectsRateLimit: false,
              });
            }
          }
        }
      },
    });
  }

  // Sub-pass C: Scan ALL JS/TS files for config secrets, weak fallbacks, and hardcoded API keys
  for (const info of parsedFiles.values()) {
    const { file, ast } = info;
    const seenSecretLines = new Set<number>();

    traverse(ast, {
      LogicalExpression(p) {
        if (p.node.operator !== "||" && p.node.operator !== "??") return;
        const leftText = nodeSlice(file, p.node.left);
        const rightStr = getStringValue(p.node.right);
        if (
          rightStr &&
          /(?:JWT_SECRET|AUTH_SECRET|SESSION_SECRET|TOKEN_SECRET|SIGNING_KEY|SECRET_KEY|API_SECRET|NEXTAUTH_SECRET)/i.test(
            leftText
          ) &&
          !isLikelyPlaceholderSecret(rightStr)
        ) {
          const line = p.node.loc?.start.line ?? 1;
          if (seenSecretLines.has(line)) return;
          seenSecretLines.add(line);
          const { snippet, snippetStartLine } = extractSnippet(file.lines, line, p.node.loc?.end.line ?? line);
          configSignals.push({
            id: stableId("cfg", file.path, line, "weak-secret"),
            file: file.path,
            line,
            endLine: p.node.loc?.end.line ?? line,
            kind: "weak-secret-fallback",
            excerpt: file.lines[line - 1]?.trim() || nodeSlice(file, p.node),
            snippet,
            snippetStartLine,
            variableName: leftText.replace(/^process\.env\./, ""),
            detail: `Secret \`${leftText}\` falls back to a hardcoded default string. If the env var is missing, attackers can forge tokens.`,
          });
        }
      },
      ObjectProperty(p) {
        const keyName = t.isIdentifier(p.node.key)
          ? p.node.key.name
          : t.isStringLiteral(p.node.key)
            ? p.node.key.value
            : "";
        const valStr = getStringValue(p.node.value);
        if (!keyName || !valStr) return;

        const line = p.node.loc?.start.line ?? 1;
        if (seenSecretLines.has(line)) return;

        if (API_KEY_PATTERNS.some((pat) => pat.regex.test(valStr))) {
          seenSecretLines.add(line);
          const { snippet, snippetStartLine } = extractSnippet(file.lines, line, line);
          configSignals.push({
            id: stableId("cfg", file.path, line, "api-key"),
            file: file.path,
            line,
            endLine: line,
            kind: "hardcoded-api-key",
            excerpt: file.lines[line - 1]?.trim() || `${keyName}: "[REDACTED]"`,
            snippet,
            snippetStartLine,
            variableName: keyName,
            detail: `Hardcoded API key or credential detected in \`${keyName}\`.`,
          });
          return;
        }

        if (
          /(?:^jwtSecret$|^authSecret$|^sessionSecret$|^tokenSecret$|^privateSecret$)/i.test(keyName) &&
          !isLikelyPlaceholderSecret(valStr)
        ) {
          seenSecretLines.add(line);
          const { snippet, snippetStartLine } = extractSnippet(file.lines, line, line);
          configSignals.push({
            id: stableId("cfg", file.path, line, "jwt-secret"),
            file: file.path,
            line,
            endLine: line,
            kind: "hardcoded-jwt-secret",
            excerpt: file.lines[line - 1]?.trim() || "",
            snippet,
            snippetStartLine,
            variableName: keyName,
            detail: `Hardcoded JWT/signing secret assigned directly to \`${keyName}\`.`,
          });
        }
      },
      VariableDeclarator(p) {
        if (!t.isIdentifier(p.node.id) || !p.node.init) return;
        const valStr = getStringValue(p.node.init);
        if (!valStr) return;
        const line = p.node.loc?.start.line ?? 1;
        if (seenSecretLines.has(line)) return;

        if (API_KEY_PATTERNS.some((pat) => pat.regex.test(valStr))) {
          seenSecretLines.add(line);
          const { snippet, snippetStartLine } = extractSnippet(file.lines, line, line);
          configSignals.push({
            id: stableId("cfg", file.path, line, "api-key"),
            file: file.path,
            line,
            endLine: line,
            kind: "hardcoded-api-key",
            excerpt: file.lines[line - 1]?.trim() || "",
            snippet,
            snippetStartLine,
            variableName: p.node.id.name,
            detail: `Hardcoded API key or credential assigned to \`${p.node.id.name}\`.`,
          });
        } else if (
          /(?:JWT_SECRET|AUTH_SECRET|SESSION_SECRET|TOKEN_SECRET|SIGNING_SECRET)/i.test(p.node.id.name) &&
          !isLikelyPlaceholderSecret(valStr)
        ) {
          seenSecretLines.add(line);
          const { snippet, snippetStartLine } = extractSnippet(file.lines, line, line);
          configSignals.push({
            id: stableId("cfg", file.path, line, "jwt-secret"),
            file: file.path,
            line,
            endLine: line,
            kind: "hardcoded-jwt-secret",
            excerpt: file.lines[line - 1]?.trim() || "",
            snippet,
            snippetStartLine,
            variableName: p.node.id.name,
            detail: `Hardcoded signing secret literal assigned to \`${p.node.id.name}\`.`,
          });
        }
      },
      CallExpression(p) {
        const cn = getCalleeName(p.node.callee);
        if ((cn === "jwt.sign" || cn === "jwt.verify") && p.node.arguments.length >= 2) {
          const secretLiteral = getStringValue(p.node.arguments[1]);
          if (secretLiteral && !isLikelyPlaceholderSecret(secretLiteral)) {
            const line = p.node.loc?.start.line ?? 1;
            if (seenSecretLines.has(line)) return;
            seenSecretLines.add(line);
            const { snippet, snippetStartLine } = extractSnippet(file.lines, line, line);
            configSignals.push({
              id: stableId("cfg", file.path, line, "jwt-secret"),
              file: file.path,
              line,
              endLine: line,
              kind: "hardcoded-jwt-secret",
              excerpt: file.lines[line - 1]?.trim() || "",
              snippet,
              snippetStartLine,
              variableName: cn,
              detail: `Hardcoded secret passed directly to \`${cn}()\`.`,
            });
          }
        }
      },
    });
  }

  // Sub-pass D: Deep handler inspection helper
  const inspectRouteHandler = (params: {
    info: ParsedFileInfo;
    framework: FrameworkId;
    method: HttpMethod;
    routePath: string;
    handlerNode: t.Node;
    routeNode: t.Node;
    handlerName: string;
    inlineMiddleware: string[];
    wrapperNames: string[];
    fastifySchemaHasBody?: boolean;
  }): RawRoute => {
    const {
      info,
      framework,
      method,
      routePath,
      handlerNode,
      routeNode,
      handlerName,
      inlineMiddleware,
      wrapperNames,
      fastifySchemaHasBody,
    } = params;
    const { file } = info;
    const startLine = routeNode.loc?.start.line ?? handlerNode.loc?.start.line ?? 1;
    const endLine = routeNode.loc?.end.line ?? handlerNode.loc?.end.line ?? startLine;
    const { snippet, snippetStartLine } = extractSnippet(file.lines, startLine, endLine, 1, 42);
    const handlerText = nodeSlice(file, handlerNode);

    const authChecks: string[] = [];
    const globalAuthChecks: string[] = [];
    const validationChecks: string[] = [];
    const rateLimitChecks: string[] = [];
    const inputSources: string[] = [];
    const sensitiveOperations: string[] = [];
    const injectionSignals: InjectionSignal[] = [];
    const exposureSignals: ExposureSignal[] = [];
    let readsInput = false;
    let performsDbOperation = false;
    let dbCallHint: string | undefined;
    let reqVarName: string | undefined;
    let resVarName: string | undefined;
    let hasSafeProjection = false;

    if (fastifySchemaHasBody) {
      validationChecks.push("Fastify JSON Schema");
    }

    // Check param variable names
    if (isFunctionLike(handlerNode)) {
      const p0 = handlerNode.params[0];
      const p1 = handlerNode.params[1];
      if (t.isIdentifier(p0)) reqVarName = p0.name;
      else if (t.isTSParameterProperty(p0) && t.isIdentifier(p0.parameter)) reqVarName = p0.parameter.name;
      if (t.isIdentifier(p1)) resVarName = p1.name;
    }

    // Inline middleware & HOC wrapper checks
    const allAttached = dedupeStrings([...inlineMiddleware, ...wrapperNames]);
    for (const mw of allAttached) {
      if (isEffectiveAuthIdentifier(mw, info)) authChecks.push(mw);
      if (isEffectiveRateLimitIdentifier(mw, info)) rateLimitChecks.push(mw);
      if (isValidationName(mw)) validationChecks.push(mw);
    }

    // Check mounted router auth/rate-limit inheritance
    const mounts = routerMounts.filter((m) => m.targetFile === file.path);
    for (const mount of mounts) {
      for (const a of mount.authMiddleware) globalAuthChecks.push(a);
      for (const rl of mount.rateLimitMiddleware) rateLimitChecks.push(rl);
    }

    // Check same-file app/router.use(...) middleware ordered before this route!
    for (const gm of globalExpressAuth) {
      if (gm.file === file.path && gm.orderLine <= startLine && matchesRoutePrefix(gm.prefix, routePath)) {
        globalAuthChecks.push(gm.name);
      }
    }
    for (const rl of globalExpressRateLimit) {
      if (rl.file === file.path && matchesRoutePrefix(rl.prefix, routePath)) {
        rateLimitChecks.push(rl.name);
      } else if (mounts.some((m) => m.prefix && matchesRoutePrefix(rl.prefix, routePath))) {
        rateLimitChecks.push(rl.name);
      } else if (rl.prefix === "/" && (framework === "express" || framework === "fastify" || framework === "hono")) {
        // Global app.use(apiLimiter) applies to all mounted Express/Fastify/Hono routes
        rateLimitChecks.push(rl.name);
      }
    }

    // Check Next.js middleware.ts coverage
    if (framework === "nextjs-app" || framework === "nextjs-pages") {
      for (const nmw of nextMiddlewareCoverages) {
        if (!nmw.protectsAuth) continue;
        const bypassed = nmw.publicBypassPaths.some((p) => routePath === p || routePath.startsWith(`${p}/`));
        if (!bypassed && nmw.matchers.some((m) => matchesRoutePrefix(m, routePath))) {
          globalAuthChecks.push(nmw.authName);
        }
      }
    }

    // Traverse handler body AST
    const wrappedBody = t.isBlockStatement(handlerNode)
      ? t.file(t.program(handlerNode.body))
      : isFunctionLike(handlerNode)
        ? t.file(
            t.program(
              t.isBlockStatement(handlerNode.body)
                ? handlerNode.body.body
                : [t.returnStatement(handlerNode.body)]
            )
          )
        : null;

    if (wrappedBody) {
      const safeVarNames = new Set<string>();
      const rawDbQueryVars = new Map<string, string>(); // varName -> callee

      traverse(wrappedBody, {
        VariableDeclarator(p) {
          if (t.isIdentifier(p.node.id) && p.node.init) {
            const initExpr = t.isAwaitExpression(p.node.init) ? p.node.init.argument : p.node.init;
            if (t.isCallExpression(initExpr)) {
              const cn = getCalleeName(initExpr.callee);
              if (
                /(?:prisma\.|db\.|pool\.query|sequelize|knex|mongoose|findUnique|findFirst|findById|findOne|findMany|create|update)/.test(
                  cn
                )
              ) {
                rawDbQueryVars.set(p.node.id.name, cn);
                if (checkNodeHasSafeSelect(wrappedBody, p.node.id.name)) {
                  safeVarNames.add(p.node.id.name);
                  hasSafeProjection = true;
                }
              }
            }
          }
          // Destructuring that omits sensitive fields: const { passwordHash, ...safeUser } = user
          if (t.isObjectPattern(p.node.id)) {
            const stripsSensitive = p.node.id.properties.some(
              (prop) =>
                t.isObjectProperty(prop) &&
                t.isIdentifier(prop.key) &&
                SENSITIVE_FIELD_NAMES.some((sf) => sf.toLowerCase() === (prop.key as t.Identifier).name.toLowerCase())
            );
            const restProp = p.node.id.properties.find((prop) => t.isRestElement(prop));
            if (stripsSensitive && restProp && t.isRestElement(restProp) && t.isIdentifier(restProp.argument)) {
              safeVarNames.add(restProp.argument.name);
              hasSafeProjection = true;
            }
          }
        },
        MemberExpression(p) {
          const full = getCalleeName(p.node);
          if (
            full.endsWith(".body") &&
            /^(?:req|request|c\.req)\./i.test(full)
          ) {
            readsInput = true;
            inputSources.push(full);
          } else if (full.endsWith(".query") && /^(?:req|request)\./i.test(full)) {
            readsInput = true;
            inputSources.push(full);
          } else if (full.includes(".searchParams")) {
            readsInput = true;
            inputSources.push("url.searchParams");
          }
        },
        CallExpression(p) {
          const callee = getCalleeName(p.node.callee);
          const callLine = p.node.loc?.start.line ?? startLine;
          const callCol = (p.node.loc?.start.column ?? 0) + 1;

          // Auth checks inside body
          if (isEffectiveAuthIdentifier(callee, info)) {
            authChecks.push(callee);
          }
          // Rate limit checks inside body
          if (isEffectiveRateLimitIdentifier(callee, info)) {
            rateLimitChecks.push(callee);
          }
          // Validation checks inside body
          if (
            /\.(?:safeParse|safeParseAsync|parseAsync|validate|validateAsync|validateSync|validateOrReject)$/.test(
              callee
            ) ||
            (callee.endsWith(".parse") && /schema|zod|validator|body|query|input/i.test(callee)) ||
            isValidationName(callee)
          ) {
            validationChecks.push(callee);
          }

          // Input reading methods
          if (
            /\.(?:json|formData)$/.test(callee) &&
            /^(?:req|request|c\.req)\b/i.test(callee)
          ) {
            readsInput = true;
            inputSources.push(`${callee}()`);
          }

          // DB operations
          if (
            /\b(?:prisma|db|pool|knex|sequelize|mongoose|supabase)\./i.test(callee) ||
            /\.(?:findUnique|findFirst|findMany|findById|findOne|create|update|updateMany|delete|deleteMany|upsert|insert|\$queryRaw|\$executeRaw|\$queryRawUnsafe|\$executeRawUnsafe)$/.test(
              callee
            )
          ) {
            performsDbOperation = true;
            sensitiveOperations.push("database query/mutation");
            if (!dbCallHint) {
              dbCallHint = callee;
            }
          }

          // Filesystem / payment / exec sensitive ops
          if (/\b(?:fs|fsPromises)\.(?:readFile|writeFile|unlink|rm|createReadStream|appendFile)/.test(callee)) {
            sensitiveOperations.push("file system access");
          }
          if (/\bstripe\.|checkout\.sessions|charges\.create|refunds\.create/i.test(callee)) {
            sensitiveOperations.push("billing/payment operation");
          }

          // Injection checks: raw SQL unsafe, template literal or concat in .query / .execute
          if (callee.endsWith(".$queryRawUnsafe") || callee.endsWith(".$executeRawUnsafe")) {
            injectionSignals.push({
              line: callLine,
              column: callCol,
              kind: "raw-unsafe-sql",
              excerpt: file.lines[callLine - 1]?.trim() || nodeSlice(file, p.node),
            });
          } else if (/\.(?:query|execute|raw)$/.test(callee) && p.node.arguments.length > 0) {
            const sqlArg = p.node.arguments[0];
            const dyn = isDynamicStringExpr(sqlArg);
            if (dyn) {
              injectionSignals.push({
                line: callLine,
                column: callCol,
                kind: dyn === "template" ? "sql-template" : "sql-concat",
                excerpt: file.lines[callLine - 1]?.trim() || nodeSlice(file, p.node),
              });
            }
          }

          // Command execution / eval
          if (
            callee === "exec" ||
            callee === "execSync" ||
            callee === "child_process.exec" ||
            callee === "child_process.execSync"
          ) {
            const cmdArg = p.node.arguments[0];
            if (isDynamicStringExpr(cmdArg) || (cmdArg && !t.isStringLiteral(cmdArg))) {
              injectionSignals.push({
                line: callLine,
                column: callCol,
                kind: "command-exec",
                excerpt: file.lines[callLine - 1]?.trim() || nodeSlice(file, p.node),
              });
            }
          } else if (callee === "eval") {
            injectionSignals.push({
              line: callLine,
              column: callCol,
              kind: "eval",
              excerpt: file.lines[callLine - 1]?.trim() || nodeSlice(file, p.node),
            });
          }

          // Sensitive data exposure: res.json(user), NextResponse.json(user), Response.json(user), c.json(user)
          if (/\.(?:json|send)$/.test(callee) && p.node.arguments.length > 0) {
            const firstArg = p.node.arguments[0];
            const checkIdentifierExposure = (ident: t.Identifier) => {
              const name = ident.name;
              const lower = name.toLowerCase();
              const isSensitiveVar =
                SENSITIVE_ENTITY_NAMES.has(lower) ||
                (rawDbQueryVars.has(name) && /user|account|member|profile|customer/i.test(rawDbQueryVars.get(name) || ""));
              if (isSensitiveVar && !safeVarNames.has(name) && !hasSafeProjection) {
                exposureSignals.push({
                  line: callLine,
                  column: callCol,
                  objectName: name,
                  excerpt: file.lines[callLine - 1]?.trim() || nodeSlice(file, p.node),
                  sink: callee,
                });
              }
            };

            if (t.isIdentifier(firstArg)) {
              checkIdentifierExposure(firstArg);
            } else if (t.isObjectExpression(firstArg)) {
              for (const prop of firstArg.properties) {
                if (t.isObjectProperty(prop) && t.isIdentifier(prop.value)) {
                  checkIdentifierExposure(prop.value);
                } else if (t.isObjectProperty(prop) && t.isIdentifier(prop.key)) {
                  const keyName = prop.key.name;
                  if (SENSITIVE_FIELD_NAMES.some((sf) => sf.toLowerCase() === keyName.toLowerCase())) {
                    exposureSignals.push({
                      line: callLine,
                      column: callCol,
                      objectName: keyName,
                      excerpt: file.lines[callLine - 1]?.trim() || nodeSlice(file, p.node),
                      sink: callee,
                    });
                  }
                }
              }
            }
          }
        },
        NewExpression(p) {
          if (t.isIdentifier(p.node.callee, { name: "Function" })) {
            const line = p.node.loc?.start.line ?? startLine;
            injectionSignals.push({
              line,
              column: (p.node.loc?.start.column ?? 0) + 1,
              kind: "eval",
              excerpt: file.lines[line - 1]?.trim() || nodeSlice(file, p.node),
            });
          }
        },
      });
    }

    // Check role / ownership checks across handler + attached middleware names
    const roleOrOwnershipChecks = dedupeStrings([
      ...detectRoleOrOwnershipChecks(handlerText),
      ...allAttached.filter((mw) => /admin|role|owner|permission/i.test(mw)),
      ...globalAuthChecks.filter((mw) => /admin|role|owner|permission/i.test(mw)),
    ]);

    const paramNames = extractRouteParams(routePath);
    const queriesByParam =
      performsDbOperation &&
      (paramNames.some((p) =>
        new RegExp(`(?:req\\.params\\.${p}|params\\.${p}|\\bwhere\\s*:\\s*\\{[^}]*\\b${p}\\b|\\b${p}\\b)`).test(
          handlerText
        )
      ) ||
        /req\.params\./.test(handlerText));

    const isAuthEp = isAuthEndpointPath(routePath);
    const isPublicEp = isPublicEndpointPath(routePath, method);
    const isSensitive =
      !isPublicEp &&
      (isStateMutatingMethod(method) ||
        isSensitivePath(routePath) ||
        sensitiveOperations.some((op) => op !== "database query/mutation" || method !== "GET"));

    return {
      id: stableId("rt", framework, method, routePath, file.path, startLine),
      method,
      path: routePath,
      framework,
      file: file.path,
      line: startLine,
      endLine,
      snippet,
      snippetStartLine,
      handlerName,
      attachedMiddleware: allAttached,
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
      dbCallHint,
      injectionSignals,
      exposureSignals,
      isPublicEndpoint: isPublicEp,
      isAuthEndpoint: isAuthEp,
      isRateLimitTarget: isRateLimitTargetPath(routePath) || isAuthEp,
      isSensitiveRoute: isSensitive,
      reqVarName,
      resVarName,
      hasSafeProjection,
    };
  };

  // Sub-pass E: Extract routes from every parsed file
  for (const info of parsedFiles.values()) {
    const { file, ast } = info;
    const nextInfo = unwrapNextRoutePath(file.path);

    // 1. Next.js App Router route.ts
    if (nextInfo?.kind === "app") {
      const localFuncs = new Map<string, t.Node>();
      traverse(ast, {
        FunctionDeclaration(p) {
          if (p.parentPath.isProgram() && p.node.id) {
            localFuncs.set(p.node.id.name, p.node);
          }
        },
        VariableDeclarator(p) {
          if (p.parentPath.parentPath?.isProgram() && t.isIdentifier(p.node.id) && p.node.init) {
            localFuncs.set(p.node.id.name, p.node.init);
          }
        },
      });

      traverse(ast, {
        ExportNamedDeclaration(p) {
          // export async function GET(...) {}
          if (t.isFunctionDeclaration(p.node.declaration) && p.node.declaration.id) {
            const name = p.node.declaration.id.name;
            if (NEXT_HTTP_METHODS.has(name)) {
              routes.push(
                inspectRouteHandler({
                  info,
                  framework: "nextjs-app",
                  method: name as HttpMethod,
                  routePath: nextInfo.routePath,
                  handlerNode: p.node.declaration,
                  routeNode: p.node,
                  handlerName: name,
                  inlineMiddleware: [],
                  wrapperNames: [],
                })
              );
            }
          }
          // export const POST = withAuth(async (req) => ...)
          if (t.isVariableDeclaration(p.node.declaration)) {
            for (const decl of p.node.declaration.declarations) {
              if (!t.isIdentifier(decl.id) || !NEXT_HTTP_METHODS.has(decl.id.name) || !decl.init) continue;
              const name = decl.id.name;
              let wrapperNames: string[] = [];
              let handlerNode: t.Node = decl.init;
              while (t.isCallExpression(handlerNode) && handlerNode.arguments.length > 0) {
                const wName = getCalleeName(handlerNode.callee);
                if (wName) wrapperNames.push(wName);
                const inner: t.Node | undefined = handlerNode.arguments.find((a) => isFunctionLike(a));
                if (inner) handlerNode = inner;
                else break;
              }
              routes.push(
                inspectRouteHandler({
                  info,
                  framework: "nextjs-app",
                  method: name as HttpMethod,
                  routePath: nextInfo.routePath,
                  handlerNode,
                  routeNode: p.node,
                  handlerName: name,
                  inlineMiddleware: [],
                  wrapperNames,
                })
              );
            }
          }
          // export { handler as GET, handler as POST }
          if (p.node.specifiers.length > 0) {
            for (const spec of p.node.specifiers) {
              if (t.isExportSpecifier(spec)) {
                const expName = t.isIdentifier(spec.exported) ? spec.exported.name : spec.exported.value;
                if (NEXT_HTTP_METHODS.has(expName)) {
                  const localNode = localFuncs.get(spec.local.name) || p.node;
                  routes.push(
                    inspectRouteHandler({
                      info,
                      framework: "nextjs-app",
                      method: expName as HttpMethod,
                      routePath: nextInfo.routePath,
                      handlerNode: localNode,
                      routeNode: localNode,
                      handlerName: spec.local.name,
                      inlineMiddleware: [],
                      wrapperNames: [],
                    })
                  );
                }
              }
            }
          }
        },
      });
      continue;
    }

    // 2. Next.js Pages API pages/api/*.ts
    if (nextInfo?.kind === "pages") {
      let exportedNode: t.Node | null = null;
      const wrapperNames: string[] = [];
      traverse(ast, {
        ExportDefaultDeclaration(p) {
          let node: t.Node = p.node.declaration;
          while (t.isCallExpression(node) && node.arguments.length > 0) {
            const wName = getCalleeName(node.callee);
            if (wName) wrapperNames.push(wName);
            const inner: t.Node | undefined = node.arguments.find((a) => isFunctionLike(a));
            if (inner) node = inner;
            else break;
          }
          exportedNode = node;
        },
      });
      if (exportedNode) {
        const expText = nodeSlice(file, exportedNode);
        const methodMatches = Array.from(
          new Set(
            Array.from(expText.matchAll(/(?:method\s*===?\s*|case\s+)["'](GET|POST|PUT|PATCH|DELETE)["']/gi)).map((m) =>
              m[1].toUpperCase() as HttpMethod
            )
          )
        );
        const methods: HttpMethod[] = methodMatches.length > 0 ? methodMatches : ["ALL"];
        for (const m of methods) {
          routes.push(
            inspectRouteHandler({
              info,
              framework: "nextjs-pages",
              method: m,
              routePath: nextInfo.routePath,
              handlerNode: exportedNode,
              routeNode: exportedNode,
              handlerName: "default",
              inlineMiddleware: [],
              wrapperNames,
            })
          );
        }
      }
      continue;
    }

    // 3. Express / Fastify / Hono route declarations
    const matchingMounts = routerMounts.filter((m) => m.targetFile === file.path);
    const mountPrefixes = matchingMounts.length > 0 ? matchingMounts.map((m) => m.prefix) : [""];

    traverse(ast, {
      CallExpression(p) {
        if (!t.isMemberExpression(p.node.callee) || !t.isIdentifier(p.node.callee.property)) return;
        const propName = p.node.callee.property.name.toLowerCase();

        // Fastify route({ method, url, preHandler, schema, handler })
        if (propName === "route" && p.node.arguments.length === 1 && t.isObjectExpression(p.node.arguments[0])) {
          const obj = p.node.arguments[0];
          const objName = getCalleeName(p.node.callee.object);
          if (!info.routerVars.has(objName) && !info.hasFastify) return;
          let url = "/";
          let methodList: HttpMethod[] = ["GET"];
          let handlerNode: t.Node | null = null;
          let inlineMw: string[] = [];
          let schemaHasBody = false;

          for (const prop of obj.properties) {
            if (!t.isObjectProperty(prop) || !t.isIdentifier(prop.key)) continue;
            if (prop.key.name === "url") url = getStringValue(prop.value) || "/";
            if (prop.key.name === "method") {
              const ms = getStringValue(prop.value);
              if (ms) methodList = [ms.toUpperCase() as HttpMethod];
            }
            if (prop.key.name === "preHandler" || prop.key.name === "onRequest") {
              inlineMw = extractMiddlewareNamesFromNode(prop.value);
            }
            if (prop.key.name === "schema" && t.isObjectExpression(prop.value)) {
              schemaHasBody = prop.value.properties.some(
                (sp) => t.isObjectProperty(sp) && t.isIdentifier(sp.key, { name: "body" })
              );
            }
            if (prop.key.name === "handler") handlerNode = prop.value;
          }

          if (handlerNode) {
            for (const m of methodList) {
              for (const prefix of mountPrefixes) {
                routes.push(
                  inspectRouteHandler({
                    info,
                    framework: "fastify",
                    method: m,
                    routePath: joinRoutePaths(prefix, url),
                    handlerNode,
                    routeNode: p.node,
                    handlerName: "handler",
                    inlineMiddleware: inlineMw,
                    wrapperNames: [],
                    fastifySchemaHasBody: schemaHasBody,
                  })
                );
              }
            }
          }
          return;
        }

        const method = HTTP_METHOD_MAP[propName];
        if (!method) return;

        // Avoid treating non-route calls like map.get("key") or searchParams.get("q") or headers.get("auth") as HTTP routes!
        let targetObj = p.node.callee.object;
        let chainedRoutePath: string | null = null;

        // Handle router.route("/items").get(...).post(...)
        while (t.isCallExpression(targetObj) && t.isMemberExpression(targetObj.callee)) {
          const innerProp = t.isIdentifier(targetObj.callee.property) ? targetObj.callee.property.name : "";
          if (innerProp === "route" && targetObj.arguments.length > 0) {
            chainedRoutePath = getStringValue(targetObj.arguments[0]);
            targetObj = targetObj.callee.object;
            break;
          }
          targetObj = targetObj.callee.object;
        }

        const objName = getCalleeName(targetObj);
        const routerKind = info.routerVars.get(objName);
        if (!routerKind) {
          // Only accept common router names if the file explicitly imports express/fastify/hono
          if (
            !(
              (info.hasExpress || info.hasFastify || info.hasHono) &&
              /^(?:app|router|server|api|fastify|hono)$/i.test(objName)
            )
          ) {
            return;
          }
        }

        const subPath = chainedRoutePath ?? getStringValue(p.node.arguments[0]);
        if (subPath === null || (!subPath.startsWith("/") && subPath !== "*" && chainedRoutePath === null)) {
          return;
        }

        const argStart = chainedRoutePath !== null ? 0 : 1;
        const routeArgs = p.node.arguments.slice(argStart);
        if (routeArgs.length === 0) return;

        const fw: FrameworkId =
          routerKind || (info.hasExpress ? "express" : info.hasFastify ? "fastify" : "hono");

        // Fastify shorthand: fastify.post("/path", { preHandler, schema }, handler)
        let fastifySchemaHasBody = false;
        const inlineMiddleware: string[] = [];
        let handlerNode: t.Node = routeArgs[routeArgs.length - 1];
        let handlerName = t.isIdentifier(handlerNode) ? handlerNode.name : "handler";

        for (let idx = 0; idx < routeArgs.length - 1; idx++) {
          const arg = routeArgs[idx];
          if (t.isObjectExpression(arg) && fw === "fastify") {
            for (const prop of arg.properties) {
              if (t.isObjectProperty(prop) && t.isIdentifier(prop.key)) {
                if (prop.key.name === "preHandler" || prop.key.name === "onRequest") {
                  inlineMiddleware.push(...extractMiddlewareNamesFromNode(prop.value));
                }
                if (prop.key.name === "schema" && t.isObjectExpression(prop.value)) {
                  fastifySchemaHasBody = prop.value.properties.some(
                    (sp) => t.isObjectProperty(sp) && t.isIdentifier(sp.key, { name: "body" })
                  );
                }
              }
            }
          } else {
            inlineMiddleware.push(...extractMiddlewareNamesFromNode(arg));
          }
        }

        // If handler is an inline wrapper call like requireAuth(async (req, res) => ...), unwrap it
        const wrapperNames: string[] = [];
        while (t.isCallExpression(handlerNode) && handlerNode.arguments.length > 0) {
          const wName = getCalleeName(handlerNode.callee);
          if (wName) wrapperNames.push(wName);
          const inner: t.Node | undefined = handlerNode.arguments.find((a) => isFunctionLike(a));
          if (inner) handlerNode = inner;
          else break;
        }

        for (const prefix of mountPrefixes) {
          const fullPath = joinRoutePaths(prefix, subPath);
          routes.push(
            inspectRouteHandler({
              info,
              framework: fw,
              method,
              routePath: fullPath,
              handlerNode,
              routeNode: p.node,
              handlerName,
              inlineMiddleware,
              wrapperNames,
              fastifySchemaHasBody,
            })
          );
        }
      },
    });
  }

  // Deduplicate routes cleanly
  const dedupedRoutes = Array.from(new Map(routes.map((r) => [r.id, r])).values());

  return {
    frameworks: Array.from(frameworks),
    globalMiddleware,
    routes: dedupedRoutes,
    configSignals,
    warnings,
  };
}
