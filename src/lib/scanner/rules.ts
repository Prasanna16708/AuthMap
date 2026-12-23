import { OWASP_METADATA, SEVERITY_RANK } from "./constants";
import { stableId } from "./helpers";
import {
  buildConfigDiff,
  buildExposureDiff,
  buildIdorDiff,
  buildInjectionDiff,
  buildMissingAuthDiff,
  buildRateLimitDiff,
  buildValidationDiff,
} from "./remediation";
import type {
  AnalyzedRoute,
  ConfigSignal,
  Finding,
  OwaspId,
  RawRoute,
  RouteAuthStatus,
  RouteRiskStatus,
  Severity,
} from "./types";

function owasp(id: OwaspId) {
  return { owaspId: id, owaspTitle: OWASP_METADATA[id].title };
}

export function evaluateSecurityRules(
  rawRoutes: RawRoute[],
  configSignals: ConfigSignal[]
): { routes: AnalyzedRoute[]; findings: Finding[] } {
  const findings: Finding[] = [];
  const analyzedRoutes: AnalyzedRoute[] = [];

  for (const route of rawRoutes) {
    const routeFindings: Finding[] = [];
    const hasRouteAuth = route.authChecks.length > 0;
    const hasGlobalAuth = route.globalAuthChecks.length > 0;
    const isAuthenticated = hasRouteAuth || hasGlobalAuth;
    const hasValidation = route.validationChecks.length > 0;
    const hasRateLimit = route.rateLimitChecks.length > 0;

    const authStatus: RouteAuthStatus = isAuthenticated
      ? "protected"
      : route.isPublicEndpoint
        ? "public"
        : "unprotected";

    // Rule 1: Missing Authentication (API2:2023)
    if (!isAuthenticated && !route.isPublicEndpoint && route.isSensitiveRoute) {
      const isAdminOrBilling = /(?:admin|billing|payment|checkout|refund|secret|delete|export|role|permission)/i.test(
        route.path
      );
      const severity: Severity =
        isAdminOrBilling || route.method === "DELETE" ? "Critical" : route.method === "GET" ? "High" : "Critical";

      routeFindings.push({
        id: stableId("fnd", "MISSING_AUTH", route.file, route.line, route.method, route.path),
        ruleId: "MISSING_AUTH",
        title: `Missing authentication on ${route.method} ${route.path}`,
        category: "auth",
        ...owasp("API2:2023"),
        severity,
        confidence: "High",
        framework: route.framework,
        file: route.file,
        line: route.line,
        endLine: route.endLine,
        routeId: route.id,
        routeMethod: route.method,
        routePath: route.path,
        impact: `Any unauthenticated visitor on the internet can call \`${route.method} ${route.path}\` directly and access or modify sensitive ${
          isAdminOrBilling ? "privileged/billing" : "application"
        } data.`,
        description: `No route-level auth middleware, session verification call, or covering global middleware was detected for this sensitive endpoint.`,
        snippet: route.snippet,
        snippetStartLine: route.snippetStartLine,
        highlightLine: route.line,
        remediation: buildMissingAuthDiff(route),
      });
    }

    // Rule 2: Broken Object-Level Authorization / IDOR Risk (API1:2023)
    if (
      route.paramNames.length > 0 &&
      !route.isPublicEndpoint &&
      (route.queriesByParam || route.performsDbOperation) &&
      route.roleOrOwnershipChecks.length === 0
    ) {
      const isMutating = route.method === "PUT" || route.method === "PATCH" || route.method === "DELETE";
      const isAdminRoute = /admin/i.test(route.path);
      const severity: Severity = isMutating || isAdminRoute ? "Critical" : "High";

      routeFindings.push({
        id: stableId("fnd", "IDOR_RISK", route.file, route.line, route.method, route.path),
        ruleId: "IDOR_RISK",
        title: isAdminRoute
          ? `Missing admin role enforcement on ${route.method} ${route.path}`
          : `Possible IDOR / missing ownership check on ${route.method} ${route.path}`,
        category: "idor",
        ...owasp("API1:2023"),
        severity,
        confidence: isAuthenticated ? "High" : "Medium",
        framework: route.framework,
        file: route.file,
        line: route.line,
        endLine: route.endLine,
        routeId: route.id,
        routeMethod: route.method,
        routePath: route.path,
        impact: isAdminRoute
          ? `A logged-in non-admin user could invoke this admin route by guessing or targeting \`${route.paramNames[0]}\`.`
          : `An attacker can swap the \`${route.paramNames[0]}\` value in the URL to ${
              isMutating ? "modify or delete" : "read"
            } another user's record.`,
        description: `Route accepts URL parameter \`${route.paramNames.join(
          ", "
        )}\` and performs a database operation without verifying resource ownership (\`userId\`, \`ownerId\`, \`tenantId\`) or role permissions.`,
        snippet: route.snippet,
        snippetStartLine: route.snippetStartLine,
        highlightLine: route.line,
        remediation: buildIdorDiff(route),
      });
    }

    // Rule 3: Missing Input Validation (API3:2023)
    if (route.readsInput && !hasValidation && (route.method !== "GET" || /export|search|admin/i.test(route.path))) {
      const mutatesDb = route.performsDbOperation && route.method !== "GET";
      routeFindings.push({
        id: stableId("fnd", "MISSING_VALIDATION", route.file, route.line, route.method, route.path),
        ruleId: "MISSING_VALIDATION",
        title: `Missing input validation on ${route.method} ${route.path}`,
        category: "validation",
        ...owasp("API3:2023"),
        severity: mutatesDb ? "High" : "Medium",
        confidence: "High",
        framework: route.framework,
        file: route.file,
        line: route.line,
        endLine: route.endLine,
        routeId: route.id,
        routeMethod: route.method,
        routePath: route.path,
        impact: `Attackers can send unexpected fields, wrong types, or oversized payloads to tamper with database records (mass assignment) or trigger server crashes.`,
        description: `Handler reads untrusted input (${route.inputSources.join(
          ", "
        )}) without validating it through a schema library (Zod, Joi, Yup, Valibot, Pydantic, or express-validator).`,
        snippet: route.snippet,
        snippetStartLine: route.snippetStartLine,
        highlightLine: route.line,
        remediation: buildValidationDiff(route),
      });
    }

    // Rule 4: Missing Rate Limiting (API4:2023)
    if (route.isRateLimitTarget && !hasRateLimit && (route.method === "POST" || route.method === "PUT" || route.method === "GET" && /export|search/i.test(route.path))) {
      const severity: Severity = route.isAuthEndpoint ? "High" : "Medium";
      routeFindings.push({
        id: stableId("fnd", "MISSING_RATE_LIMIT", route.file, route.line, route.method, route.path),
        ruleId: "MISSING_RATE_LIMIT",
        title: `Missing rate limiting on ${route.method} ${route.path}`,
        category: "rate-limit",
        ...owasp("API4:2023"),
        severity,
        confidence: "High",
        framework: route.framework,
        file: route.file,
        line: route.line,
        endLine: route.endLine,
        routeId: route.id,
        routeMethod: route.method,
        routePath: route.path,
        impact: route.isAuthEndpoint
          ? `Without throttling, attackers can run automated brute-force, password spraying, or OTP guessing attacks against \`${route.path}\`.`
          : `Automated scripts can spam \`${route.path}\`, causing runaway costs, database overload, or account abuse.`,
        description: `No route-level or global rate-limiting middleware (e.g. \`express-rate-limit\`, \`slowapi\`, \`@upstash/ratelimit\`, \`checkRateLimit\`) protects this high-abuse endpoint.`,
        snippet: route.snippet,
        snippetStartLine: route.snippetStartLine,
        highlightLine: route.line,
        remediation: buildRateLimitDiff(route),
      });
    }

    // Rule 5: Injection & Unsafe Dynamic Queries (API8:2023)
    for (const inj of route.injectionSignals) {
      const isCmdOrEval = inj.kind === "command-exec" || inj.kind === "eval";
      routeFindings.push({
        id: stableId("fnd", "INJECTION", route.file, inj.line, inj.kind, inj.excerpt.slice(0, 24)),
        ruleId: isCmdOrEval ? "CODE_COMMAND_INJECTION" : "SQL_INJECTION",
        title: isCmdOrEval
          ? `Command / code injection risk on ${route.method} ${route.path}`
          : `SQL injection risk on ${route.method} ${route.path}`,
        category: "injection",
        ...owasp("API8:2023"),
        severity: "Critical",
        confidence: "High",
        framework: route.framework,
        file: route.file,
        line: inj.line,
        endLine: inj.line,
        routeId: route.id,
        routeMethod: route.method,
        routePath: route.path,
        impact: isCmdOrEval
          ? `An attacker can inject shell commands or arbitrary code through request input and take full control of the server.`
          : `Crafted input can alter the SQL query to bypass login, dump the entire database, or delete records.`,
        description: `Dynamic input is interpolated directly into ${
          inj.kind === "raw-unsafe-sql"
            ? "`$queryRawUnsafe` / `$executeRawUnsafe`"
            : inj.kind === "command-exec"
              ? "a shell execution call"
              : inj.kind === "eval"
                ? "`eval` / `Function`"
                : "a raw SQL string"
        } instead of using parameterized bindings.`,
        snippet: route.snippet,
        snippetStartLine: route.snippetStartLine,
        highlightLine: inj.line,
        remediation: buildInjectionDiff(route, inj),
      });
    }

    // Rule 7: Sensitive Data Over-Exposure (API3:2023)
    for (const exp of route.exposureSignals) {
      routeFindings.push({
        id: stableId("fnd", "DATA_EXPOSURE", route.file, exp.line, exp.objectName),
        ruleId: "SENSITIVE_EXPOSURE",
        title: `Sensitive data over-exposure on ${route.method} ${route.path}`,
        category: "exposure",
        ...owasp("API3:2023"),
        severity: "High",
        confidence: "Medium",
        framework: route.framework,
        file: route.file,
        line: exp.line,
        endLine: exp.line,
        routeId: route.id,
        routeMethod: route.method,
        routePath: route.path,
        impact: `Returning the raw \`${exp.objectName}\` record risks leaking internal fields like password hashes, salts, refresh tokens, or private flags directly to the browser.`,
        description: `Response call \`${exp.sink}(...)\` returns \`${exp.objectName}\` without an explicit safe projection (\`select:\`), serializer, or field-stripping helper.`,
        snippet: route.snippet,
        snippetStartLine: route.snippetStartLine,
        highlightLine: exp.line,
        remediation: buildExposureDiff(route, exp),
      });
    }

    findings.push(...routeFindings);

    const highestSeverity: Severity | null =
      routeFindings.length === 0
        ? null
        : routeFindings.reduce<Severity>(
            (best, curr) => (SEVERITY_RANK[curr.severity] > SEVERITY_RANK[best] ? curr.severity : best),
            routeFindings[0].severity
          );

    const riskStatus: RouteRiskStatus =
      highestSeverity === "Critical" || highestSeverity === "High"
        ? "critical"
        : highestSeverity === "Medium" || highestSeverity === "Low"
          ? "warning"
          : "protected";

    analyzedRoutes.push({
      ...route,
      authStatus,
      hasValidation,
      hasRateLimit,
      riskStatus,
      findingIds: routeFindings.map((f) => f.id),
      issueCount: routeFindings.length,
      highestSeverity,
      effectiveMiddleware: Array.from(
        new Set([...route.globalAuthChecks, ...route.authChecks, ...route.rateLimitChecks, ...route.attachedMiddleware])
      ),
    });
  }

  // Rule 6: Insecure Auth & CORS Configuration (API8:2023)
  const seenConfigIds = new Set<string>();
  for (const sig of configSignals) {
    if (seenConfigIds.has(sig.id)) continue;
    seenConfigIds.add(sig.id);

    const isCors = sig.kind === "insecure-cors";
    const severity: Severity = sig.kind === "hardcoded-api-key" || sig.kind === "hardcoded-jwt-secret" ? "Critical" : "High";

    findings.push({
      id: stableId("fnd", sig.kind.toUpperCase(), sig.file, sig.line),
      ruleId: sig.kind.toUpperCase().replace(/-/g, "_"),
      title: isCors
        ? "Insecure CORS policy (wildcard origin with credentials)"
        : sig.kind === "weak-secret-fallback"
          ? `Weak fallback signing secret (${sig.variableName || "JWT_SECRET"})`
          : sig.kind === "hardcoded-api-key"
            ? `Hardcoded API key detected (${sig.variableName || "secret"})`
            : `Hardcoded JWT signing secret (${sig.variableName || "JWT_SECRET"})`,
      category: "config",
      ...owasp("API8:2023"),
      severity,
      confidence: "High",
      framework: sig.framework || "config",
      file: sig.file,
      line: sig.line,
      endLine: sig.endLine,
      impact: isCors
        ? "Any malicious website can make authenticated cross-origin requests on behalf of logged-in users and read private responses."
        : sig.kind === "hardcoded-api-key"
          ? "Anyone with repository access can steal this credential and impersonate your app with external services."
          : "Attackers who know the default/hardcoded secret can forge valid admin JWT tokens for any user account.",
      description: sig.detail,
      snippet: sig.snippet,
      snippetStartLine: sig.snippetStartLine,
      highlightLine: sig.line,
      remediation: buildConfigDiff(sig),
    });
  }

  // Sort findings by severity descending, then file & line
  findings.sort((a, b) => {
    const rankDiff = SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity];
    if (rankDiff !== 0) return rankDiff;
    const fileDiff = a.file.localeCompare(b.file);
    if (fileDiff !== 0) return fileDiff;
    return a.line - b.line;
  });

  // Sort routes by risk descending, then path & method
  analyzedRoutes.sort((a, b) => {
    const riskScore = (r: AnalyzedRoute) =>
      r.riskStatus === "critical" ? 3 : r.riskStatus === "warning" ? 2 : 1;
    const rd = riskScore(b) - riskScore(a);
    if (rd !== 0) return rd;
    const pd = a.path.localeCompare(b.path);
    if (pd !== 0) return pd;
    return a.method.localeCompare(b.method);
  });

  return { routes: analyzedRoutes, findings };
}
