import {
  AUTH_ENDPOINT_KEYWORDS,
  BUILTIN_AUTH_FUNCTIONS,
  BUILTIN_AUTH_NAME_REGEX,
  BUILTIN_RATE_LIMIT_IDENTIFIERS,
  BUILTIN_ROLE_OWNERSHIP_PATTERNS,
  BUILTIN_VALIDATION_IDENTIFIERS,
  PUBLIC_ENDPOINT_PATTERNS,
  RATE_LIMIT_TARGET_PATTERNS,
  SENSITIVE_PATH_KEYWORDS,
  normalizePosix,
} from "./constants";

export function joinRoutePaths(prefix: string, subPath: string): string {
  const cleanPrefix = (prefix || "").trim().replace(/\/+$/, "");
  const cleanSub = (subPath || "").trim();
  if (!cleanPrefix || cleanPrefix === "/") {
    if (!cleanSub || cleanSub === "/") return "/";
    return cleanSub.startsWith("/") ? cleanSub.replace(/\/+$/, "") || "/" : `/${cleanSub.replace(/\/+$/, "")}`;
  }
  if (!cleanSub || cleanSub === "/") {
    return cleanPrefix.startsWith("/") ? cleanPrefix : `/${cleanPrefix}`;
  }
  const normalizedPrefix = cleanPrefix.startsWith("/") ? cleanPrefix : `/${cleanPrefix}`;
  const normalizedSub = cleanSub.startsWith("/") ? cleanSub : `/${cleanSub}`;
  const combined = `${normalizedPrefix}${normalizedSub}`.replace(/\/+/g, "/");
  return combined.length > 1 ? combined.replace(/\/+$/, "") : combined;
}

export function extractRouteParams(routePath: string): string[] {
  const params: string[] = [];
  const seen = new Set<string>();

  // Express / Fastify / Hono style :id
  for (const m of routePath.matchAll(/:([a-zA-Z_][a-zA-Z0-9_]*)\??/g)) {
    if (!seen.has(m[1])) {
      seen.add(m[1]);
      params.push(m[1]);
    }
  }
  // Next.js style [id] or [...slug]
  for (const m of routePath.matchAll(/\[\.{0,3}([a-zA-Z_][a-zA-Z0-9_]*)\]/g)) {
    if (!seen.has(m[1])) {
      seen.add(m[1]);
      params.push(m[1]);
    }
  }
  // FastAPI style {item_id} or {item_id:int}
  for (const m of routePath.matchAll(/\{([a-zA-Z_][a-zA-Z0-9_]*)(?::[^}]+)?\}/g)) {
    if (!seen.has(m[1])) {
      seen.add(m[1]);
      params.push(m[1]);
    }
  }
  // Flask style <int:id> or <id>
  for (const m of routePath.matchAll(/<(?:[a-zA-Z_]+:)?([a-zA-Z_][a-zA-Z0-9_]*)>/g)) {
    if (!seen.has(m[1])) {
      seen.add(m[1]);
      params.push(m[1]);
    }
  }
  return params;
}

export function buildAuthMatcher(customRecognizers: string[]): {
  names: Set<string>;
  lowerNames: Set<string>;
  isAuthName: (name: string) => boolean;
} {
  const names = new Set<string>([...BUILTIN_AUTH_FUNCTIONS, ...customRecognizers.filter(Boolean)]);
  const lowerNames = new Set<string>(Array.from(names).map((n) => n.toLowerCase()));

  const isAuthName = (rawName: string): boolean => {
    const name = rawName.trim();
    if (!name) return false;
    if (names.has(name) || lowerNames.has(name.toLowerCase())) return true;
    // Check last segment for chained names like auth.requireUser or middleware.verifyJwt
    const parts = name.split(".");
    const tail = parts[parts.length - 1];
    if (names.has(tail) || lowerNames.has(tail.toLowerCase())) return true;
    if (BUILTIN_AUTH_NAME_REGEX.test(tail)) return true;
    return false;
  };

  return { names, lowerNames, isAuthName };
}

export function isRateLimitName(rawName: string): boolean {
  const name = rawName.trim();
  if (!name) return false;
  const lower = name.toLowerCase();
  if (BUILTIN_RATE_LIMIT_IDENTIFIERS.some((id) => id.toLowerCase() === lower)) return true;
  if (/(?:ratelimit|rate_limit|limiter|throttle)/i.test(name)) return true;
  return false;
}

export function isValidationName(rawName: string): boolean {
  const name = rawName.trim();
  if (!name) return false;
  const lower = name.toLowerCase();
  if (BUILTIN_VALIDATION_IDENTIFIERS.some((id) => id.toLowerCase() === lower)) return true;
  if (/(?:schema\.(?:safe)?parse|validate(?:body|query|params|request|input|schema))/i.test(name)) {
    return true;
  }
  return false;
}

export function detectRoleOrOwnershipChecks(code: string): string[] {
  const matches = new Set<string>();
  for (const pattern of BUILTIN_ROLE_OWNERSHIP_PATTERNS) {
    const m = code.match(pattern);
    if (m) {
      matches.add(m[0].trim());
    }
  }
  return Array.from(matches);
}

export function isAuthEndpointPath(routePath: string): boolean {
  const lower = routePath.toLowerCase();
  return AUTH_ENDPOINT_KEYWORDS.some((kw) => lower === kw || lower.endsWith(kw) || lower.includes(`${kw}/`));
}

export function isPublicEndpointPath(routePath: string, method: string): boolean {
  if (isAuthEndpointPath(routePath)) return true;
  if (PUBLIC_ENDPOINT_PATTERNS.some((re) => re.test(routePath))) {
    // Webhooks and health checks can be POST/GET; catalog/products only public on read methods
    if (/catalog|products?/i.test(routePath)) {
      return method === "GET" || method === "HEAD" || method === "OPTIONS";
    }
    return true;
  }
  return false;
}

export function isRateLimitTargetPath(routePath: string): boolean {
  return RATE_LIMIT_TARGET_PATTERNS.some((re) => re.test(routePath));
}

export function isSensitivePath(routePath: string): boolean {
  const segments = routePath
    .toLowerCase()
    .split("/")
    .map((s) => s.replace(/[:[\]{}<>?.]/g, ""))
    .filter(Boolean);
  return segments.some((seg) => SENSITIVE_PATH_KEYWORDS.includes(seg));
}

export function isStateMutatingMethod(method: string): boolean {
  return method === "POST" || method === "PUT" || method === "PATCH" || method === "DELETE" || method === "ALL";
}

export function matchesRoutePrefix(pattern: string, routePath: string): boolean {
  const normPattern = normalizePosix(pattern).trim() || "/";
  const normRoute = normalizePosix(routePath).trim() || "/";

  if (normPattern === "/" || normPattern === "/*" || normPattern === "/:path*" || normPattern === "/api/:path*") {
    if (normPattern === "/api/:path*") {
      return normRoute === "/api" || normRoute.startsWith("/api/");
    }
    return true;
  }

  // Handle Next.js matcher syntax like /api/:path* or /dashboard/:path*
  if (normPattern.includes(":path*") || normPattern.includes(":path+") || normPattern.includes("*")) {
    const escaped = normPattern
      .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
      .replace(/:path\*/g, ".*")
      .replace(/:path\+/g, ".+")
      .replace(/\*/g, ".*");
    try {
      const re = new RegExp(`^${escaped}$`);
      return re.test(normRoute);
    } catch {
      return false;
    }
  }

  if (normRoute === normPattern) return true;
  return normRoute.startsWith(normPattern.endsWith("/") ? normPattern : `${normPattern}/`);
}

export function stableId(prefix: string, ...parts: Array<string | number>): string {
  const raw = parts.join("|");
  let hash = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `${prefix}_${(hash >>> 0).toString(36)}`;
}

export function dedupeStrings(items: string[]): string[] {
  return Array.from(new Set(items.map((i) => i.trim()).filter(Boolean)));
}

export function isLikelyPlaceholderSecret(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length < 4) return true;
  const lower = trimmed.toLowerCase();
  if (
    lower === "your-secret-here" ||
    lower === "replace_me" ||
    lower === "changeme_in_env" ||
    lower === "example" ||
    lower.startsWith("<") && lower.endsWith(">") ||
    lower.startsWith("${") && lower.endsWith("}")
  ) {
    return true;
  }
  return false;
}
