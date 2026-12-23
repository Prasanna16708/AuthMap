import type {
  CodeDiff,
  ConfigSignal,
  ExposureSignal,
  FrameworkId,
  InjectionSignal,
  RawRoute,
} from "./types";

function compactSnippet(snippet: string, maxLines = 14): string {
  const lines = snippet.split("\n");
  if (lines.length <= maxLines) return snippet.trimEnd();
  return `${lines.slice(0, maxLines).join("\n")}\n// ...`;
}

function getLanguage(framework: FrameworkId | "config"): "typescript" | "python" {
  return framework === "fastapi" || framework === "flask" || framework === "django"
    ? "python"
    : "typescript";
}

export function buildMissingAuthDiff(route: RawRoute): CodeDiff {
  const language = getLanguage(route.framework);
  const reqVar = route.reqVarName || (route.framework.startsWith("nextjs") ? "request" : "req");
  const resVar = route.resVarName || "res";
  const before = compactSnippet(route.snippet);

  if (route.framework === "nextjs-app") {
    return {
      language,
      beforeLabel: `${route.file} (unprotected)`,
      afterLabel: `${route.file} (session guard added)`,
      summary: `Verify the caller's session or JWT at the top of the \`${route.method}\` handler before touching sensitive data.`,
      steps: [
        "Import your auth helper (e.g. `getServerSession`, `auth()`, or `jwtVerify`).",
        "Return HTTP 401 immediately when no verified user session exists.",
        "Scope database reads/writes to `session.user.id` rather than trusting client-supplied IDs.",
      ],
      before,
      after: `import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";

export async function ${route.method}(${reqVar}: Request) {
  const session = await getServerSession();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Authorized handler logic for ${route.path} using session.user.id
  return NextResponse.json({ ok: true });
}`,
    };
  }

  if (route.framework === "nextjs-pages") {
    return {
      language,
      beforeLabel: `${route.file} (unprotected)`,
      afterLabel: `${route.file} (session guard added)`,
      summary: `Enforce session verification inside the Pages API handler for \`${route.path}\`.`,
      steps: [
        "Call `getServerSession(req, res, authOptions)` before running handler logic.",
        "Return `401 Unauthorized` when session is missing.",
      ],
      before,
      after: `import type { NextApiRequest, NextApiResponse } from "next";
import { getServerSession } from "next-auth";

export default async function handler(${reqVar}: NextApiRequest, ${resVar}: NextApiResponse) {
  const session = await getServerSession(${reqVar}, ${resVar}, authOptions);
  if (!session?.user?.id) {
    return ${resVar}.status(401).json({ error: "Unauthorized" });
  }

  // Authorized handler logic for ${route.path}
  return ${resVar}.status(200).json({ ok: true });
}`,
    };
  }

  if (route.framework === "fastapi") {
    const paramList = route.paramNames.map((p) => `${p}: str`).join(", ");
    const sig = paramList ? `${paramList}, ` : "";
    return {
      language,
      beforeLabel: `${route.file} (unprotected)`,
      afterLabel: `${route.file} (Depends auth guard)`,
      summary: `Attach a FastAPI \`Depends(get_current_user)\` dependency to \`${route.method} ${route.path}\`.`,
      steps: [
        "Inject `current_user` using `Depends(get_current_user)` (or apply `dependencies=[Depends(...)]` on the `APIRouter`).",
        "Reject missing or invalid bearer tokens with HTTP 401.",
      ],
      before,
      after: `from fastapi import Depends, HTTPException, status

@router.${route.method.toLowerCase()}("${route.path}")
async def ${route.handlerName}(${sig}current_user = Depends(get_current_user)):
    if not current_user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Unauthorized")
    # Authorized logic scoped to current_user.id
    return {"ok": True}`,
    };
  }

  if (route.framework === "flask") {
    return {
      language,
      beforeLabel: `${route.file} (unprotected)`,
      afterLabel: `${route.file} (@login_required decorator)`,
      summary: `Protect \`${route.method} ${route.path}\` with \`@login_required\` or \`@jwt_required()\`.`,
      steps: [
        "Apply `@jwt_required()` (or `@login_required`) directly above the view function.",
        "Alternatively enforce auth globally in a `@bp.before_request` hook.",
      ],
      before,
      after: `from flask_jwt_extended import jwt_required, get_jwt_identity

@app.route("${route.path}", methods=["${route.method}"])
@jwt_required()
def ${route.handlerName}(${route.paramNames.join(", ")}):
    current_user_id = get_jwt_identity()
    # Authorized logic scoped to current_user_id
    return {"ok": True}`,
    };
  }

  if (route.framework === "django") {
    return {
      language,
      beforeLabel: `${route.file} (unprotected)`,
      afterLabel: `${route.file} (@login_required decorator)`,
      summary: `Require authentication on Django view \`${route.handlerName}\`.`,
      steps: [
        "Decorate the view with `@login_required` or DRF `@permission_classes([IsAuthenticated])`.",
      ],
      before,
      after: `from django.contrib.auth.decorators import login_required

@login_required
def ${route.handlerName}(request${route.paramNames.length ? `, ${route.paramNames.join(", ")}` : ""}):
    # Authorized logic using request.user
    return JsonResponse({"ok": True})`,
    };
  }

  if (route.framework === "fastify") {
    return {
      language,
      beforeLabel: `${route.file} (unprotected)`,
      afterLabel: `${route.file} (preHandler guard)`,
      summary: `Add a \`preHandler: [requireAuth]\` hook to \`${route.method} ${route.path}\`.`,
      steps: [
        "Attach your JWT/session verification hook in `preHandler` (or globally via `fastify.addHook('onRequest', ...)`).",
      ],
      before,
      after: `fastify.${route.method.toLowerCase()}(
  "${route.path}",
  { preHandler: [requireAuth] },
  async (${reqVar}, ${resVar}) => {
    // Verified caller available on ${reqVar}.user
    return { ok: true };
  }
);`,
    };
  }

  if (route.framework === "hono") {
    return {
      language,
      beforeLabel: `${route.file} (unprotected)`,
      afterLabel: `${route.file} (auth middleware)`,
      summary: `Attach auth middleware before handling \`${route.method} ${route.path}\`.`,
      steps: ["Apply `requireAuth` inline or via `app.use('/api/*', requireAuth)`."],
      before,
      after: `app.${route.method.toLowerCase()}("${route.path}", requireAuth, async (c) => {
  const user = c.get("user");
  return c.json({ ok: true, userId: user.id });
});`,
    };
  }

  // Express
  const methodFn = route.method.toLowerCase();
  const isAdmin = /admin/i.test(route.path);
  const mwList = isAdmin ? "requireAuth, requireAdmin" : "requireAuth";
  return {
    language,
    beforeLabel: `${route.file} (unprotected)`,
    afterLabel: `${route.file} (${mwList} added)`,
    summary: `Attach \`${mwList}\` middleware to \`${route.method} ${route.path}\` (or mount it upstream with \`app.use(...)\`).`,
    steps: [
      `Pass \`${mwList}\` before the route handler or wrap the entire router with \`app.use("${route.path.split("/").slice(0, 3).join("/") || "/api"}", ${mwList}, router)\`.`,
      "Verify token signature and expiration using an environment-supplied secret, then attach `req.user`.",
      ...(isAdmin ? ["Confirm `req.user.role === \"admin\"` before executing privileged actions."] : []),
    ],
    before,
    after: `router.${methodFn}("${route.path}", ${mwList}, async (${reqVar}, ${resVar}) => {
  if (!${reqVar}.user) {
    return ${resVar}.status(401).json({ error: "Unauthorized" });
  }
  // Authorized logic for ${route.path}
  return ${resVar}.json({ ok: true });
});`,
  };
}

export function buildIdorDiff(route: RawRoute): CodeDiff {
  const language = getLanguage(route.framework);
  const param = route.paramNames[0] || "id";
  const reqVar = route.reqVarName || (route.framework.startsWith("nextjs") ? "request" : "req");
  const resVar = route.resVarName || "res";
  const before = compactSnippet(route.snippet);
  const isAdminPath = /admin/i.test(route.path);

  if (route.framework === "nextjs-app") {
    return {
      language,
      beforeLabel: `${route.file} (no ownership check)`,
      afterLabel: `${route.file} (scoped by session.user.id)`,
      summary: `Verify the authenticated user owns the resource referenced by \`${param}\` (or has an admin role) before returning or mutating it.`,
      steps: [
        "Ensure the caller is authenticated (`session?.user?.id`).",
        "Include `userId: session.user.id` directly in the DB query `where` clause (or compare `record.userId !== session.user.id`).",
        "Return HTTP 403 Forbidden (or 404 to prevent ID enumeration) when ownership fails.",
      ],
      before,
      after: `export async function ${route.method}(
  _${reqVar}: Request,
  { params }: { params: Promise<{ ${param}: string }> }
) {
  const session = await getServerSession();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { ${param} } = await params;
  const record = await prisma.order.findUnique({ where: { id: ${param} } });
  if (!record) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (record.userId !== session.user.id && session.user.role !== "admin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  return NextResponse.json(record);
}`,
    };
  }

  if (route.framework === "fastapi" || route.framework === "flask") {
    return {
      language,
      beforeLabel: `${route.file} (no ownership check)`,
      afterLabel: `${route.file} (ownership enforced)`,
      summary: `Check that the record identified by \`${param}\` belongs to \`current_user.id\` before serving or modifying it.`,
      steps: [
        "Filter database lookups by both record ID and `owner_id == current_user.id`.",
        "Raise HTTP 403 when a different user tries to access the record.",
      ],
      before,
      after: `record = db.get_by_id(${param})
if not record:
    raise HTTPException(status_code=404, detail="Not found")
if record.owner_id != current_user.id and current_user.role != "admin":
    raise HTTPException(status_code=403, detail="Forbidden")
return record`,
    };
  }

  return {
    language,
    beforeLabel: `${route.file} (no ownership check)`,
    afterLabel: `${route.file} (${isAdminPath ? "admin role check" : "ownership check"} added)`,
    summary: isAdminPath
      ? `Restrict \`${route.method} ${route.path}\` strictly to admin users using a role guard.`
      : `Verify \`${reqVar}.user.id === ${reqVar}.params.${param}\` (or scope the DB \`where\` clause to \`userId: ${reqVar}.user.id\`).`,
    steps: [
      isAdminPath
        ? "Require `requireAdmin` middleware checking `req.user.role === 'admin'`."
        : `Compare the authenticated user ID with the target record's owner before running \`${route.dbCallHint || "the query"}\`.`,
      "Return HTTP 403 Forbidden if the check fails.",
    ],
    before,
    after: isAdminPath
      ? `router.${route.method.toLowerCase()}("${route.path}", requireAuth, requireAdmin, async (${reqVar}, ${resVar}) => {
  if (${reqVar}.user?.role !== "admin") {
    return ${resVar}.status(403).json({ error: "Forbidden" });
  }
  const targetId = ${reqVar}.params.${param};
  // Proceed with admin-scoped action on targetId
  return ${resVar}.json({ ok: true, id: targetId });
});`
      : `router.${route.method.toLowerCase()}("${route.path}", requireAuth, async (${reqVar}, ${resVar}) => {
  if (${reqVar}.user?.id !== ${reqVar}.params.${param} && ${reqVar}.user?.role !== "admin") {
    return ${resVar}.status(403).json({ error: "Forbidden" });
  }
  // Scope DB lookup/mutation by owner id as well
  return ${resVar}.json({ ok: true });
});`,
  };
}

export function buildValidationDiff(route: RawRoute): CodeDiff {
  const language = getLanguage(route.framework);
  const reqVar = route.reqVarName || (route.framework.startsWith("nextjs") ? "request" : "req");
  const resVar = route.resVarName || "res";
  const inputSource = route.inputSources[0] || (route.framework.startsWith("nextjs") ? `await ${reqVar}.json()` : `${reqVar}.body`);
  const before = compactSnippet(route.snippet);

  if (route.framework === "fastapi") {
    return {
      language,
      beforeLabel: `${route.file} (untyped payload)`,
      afterLabel: `${route.file} (Pydantic BaseModel)`,
      summary: "Replace untyped `dict` / raw `request.json()` access with a strict Pydantic `BaseModel` schema.",
      steps: [
        "Define a `BaseModel` with explicit field types, min/max bounds, and allowed values.",
        "FastAPI automatically validates incoming payloads and rejects unexpected/malformed input with HTTP 422.",
      ],
      before,
      after: `from pydantic import BaseModel, Field

class PayloadSchema(BaseModel):
    item_id: str = Field(min_length=1, max_length=64)
    quantity: int = Field(ge=1, le=100)

@router.${route.method.toLowerCase()}("${route.path}")
async def ${route.handlerName}(payload: PayloadSchema):
    # payload is strictly validated by Pydantic
    return {"ok": True, "item_id": payload.item_id}`,
    };
  }

  if (route.framework === "flask" || route.framework === "django") {
    return {
      language,
      beforeLabel: `${route.file} (unvalidated input)`,
      afterLabel: `${route.file} (schema validated)`,
      summary: "Validate incoming request data with Pydantic or Marshmallow before using it in queries or writes.",
      steps: [
        "Parse `request.get_json()` through a strict schema and catch validation errors to return HTTP 400.",
      ],
      before,
      after: `from pydantic import BaseModel, ValidationError

class RequestSchema(BaseModel):
    name: str
    email: str

try:
    data = RequestSchema.model_validate(request.get_json(silent=True) or {})
except ValidationError as exc:
    return {"error": exc.errors()}, 400`,
    };
  }

  if (route.framework === "nextjs-app") {
    return {
      language,
      beforeLabel: `${route.file} (unvalidated ${inputSource})`,
      afterLabel: `${route.file} (Zod validation added)`,
      summary: `Validate \`${inputSource}\` with a strict Zod schema so unexpected fields and bad types are rejected with HTTP 400.`,
      steps: [
        "Define a Zod schema listing only the allowed fields and constraints.",
        "Call `safeParse(...)` and return `400 Bad Request` on failure.",
        "Pass `parsed.data` (never the raw body) to your database call.",
      ],
      before,
      after: `import { NextResponse } from "next/server";
import { z } from "zod";

const payloadSchema = z.object({
  // Replace with your route's exact allowed fields
  name: z.string().min(1).max(120),
});

export async function ${route.method}(${reqVar}: Request) {
  const parsed = payloadSchema.safeParse(await ${reqVar}.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid request payload", details: parsed.error.flatten() },
      { status: 400 }
    );
  }
  // Use parsed.data safely instead of raw body
  return NextResponse.json({ ok: true });
}`,
    };
  }

  return {
    language,
    beforeLabel: `${route.file} (unvalidated ${inputSource})`,
    afterLabel: `${route.file} (Zod schema added)`,
    summary: `Validate \`${inputSource}\` with Zod (or Joi/express-validator) before writing to the database or passing fields downstream.`,
    steps: [
      "Create an allowlist schema using `zod` (`z.object({...})`) that strips unknown fields.",
      "Call `safeParse()` and return `400` immediately on invalid input.",
      "Never pass raw `req.body` directly into `prisma.*.create/update({ data: req.body })` (prevents mass assignment).",
    ],
    before,
    after: `import { z } from "zod";

const payloadSchema = z.object({
  // Explicitly allowlist writable fields to prevent mass assignment
  name: z.string().min(1).max(120),
});

router.${route.method.toLowerCase()}("${route.path}", async (${reqVar}, ${resVar}) => {
  const parsed = payloadSchema.safeParse(${inputSource});
  if (!parsed.success) {
    return ${resVar}.status(400).json({ error: "Invalid request payload" });
  }
  // Use parsed.data safely
  return ${resVar}.json({ ok: true });
});`,
  };
}

export function buildRateLimitDiff(route: RawRoute): CodeDiff {
  const language = getLanguage(route.framework);
  const reqVar = route.reqVarName || (route.framework.startsWith("nextjs") ? "request" : "req");
  const resVar = route.resVarName || "res";
  const before = compactSnippet(route.snippet);

  if (route.framework === "fastapi" || route.framework === "flask") {
    return {
      language,
      beforeLabel: `${route.file} (no rate limit)`,
      afterLabel: `${route.file} (slowapi limiter added)`,
      summary: `Add strict per-IP/per-account rate limiting to \`${route.method} ${route.path}\` to block brute-force and abuse.`,
      steps: [
        "Configure `slowapi` (FastAPI) or `flask-limiter` (Flask) with a tight limit such as `5/minute` on auth endpoints.",
        "Return HTTP 429 Too Many Requests when exceeded.",
      ],
      before,
      after: `from slowapi import Limiter
from slowapi.util import get_remote_address

limiter = Limiter(key_func=get_remote_address)

@router.${route.method.toLowerCase()}("${route.path}")
@limiter.limit("5/minute")
async def ${route.handlerName}(request: Request):
    return {"ok": True}`,
    };
  }

  if (route.framework === "nextjs-app") {
    return {
      language,
      beforeLabel: `${route.file} (no rate limit)`,
      afterLabel: `${route.file} (rate limit guard added)`,
      summary: `Throttle requests to \`${route.method} ${route.path}\` (e.g., 5–10 requests per minute per IP or user).`,
      steps: [
        "Use a Redis-backed limiter (e.g. `@upstash/ratelimit`) in multi-instance production, or a local token bucket helper for single-node apps.",
        "Return HTTP 429 Too Many Requests with a `Retry-After` header when exceeded.",
      ],
      before,
      after: `import { NextResponse } from "next/server";
import { checkRateLimit } from "@/lib/rate-limit";

export async function ${route.method}(${reqVar}: Request) {
  const clientIp = ${reqVar}.headers.get("x-forwarded-for") || "unknown";
  if (!checkRateLimit(\`${route.path}:\${clientIp}\`, 5, 60_000)) {
    return NextResponse.json(
      { error: "Too many requests. Please try again later." },
      { status: 429 }
    );
  }
  return NextResponse.json({ ok: true });
}`,
    };
  }

  return {
    language,
    beforeLabel: `${route.file} (no rate limit)`,
    afterLabel: `${route.file} (express-rate-limit added)`,
    summary: `Attach \`express-rate-limit\` to \`${route.method} ${route.path}\` to prevent credential stuffing, OTP brute-force, or cost exhaustion.`,
    steps: [
      "Install `express-rate-limit` and configure a tight window (e.g., 10 requests per 15 minutes for auth routes).",
      "Attach the limiter middleware directly before the handler.",
    ],
    before,
    after: `import rateLimit from "express-rate-limit";

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many attempts. Try again later." },
});

router.${route.method.toLowerCase()}("${route.path}", authLimiter, async (${reqVar}, ${resVar}) => {
  return ${resVar}.json({ ok: true });
});`,
  };
}

export function buildInjectionDiff(route: RawRoute, signal: InjectionSignal): CodeDiff {
  const language = getLanguage(route.framework);
  const before = signal.excerpt;

  if (signal.kind === "command-exec") {
    return {
      language,
      beforeLabel: `Line ${signal.line} (shell command interpolation)`,
      afterLabel: "Parameterized execFile (no shell)",
      summary: "Never interpolate user input into shell commands. Use `execFile` / `spawn` with an argument array and allowlist values.",
      steps: [
        "Validate the input against a strict allowlist (e.g. `z.enum(['csv', 'json'])`).",
        "Replace `exec(cmdString)` with `execFile(binary, [args], { shell: false })`.",
      ],
      before,
      after:
        language === "python"
          ? `import subprocess

ALLOWED_FORMATS = {"csv", "json"}
if fmt not in ALLOWED_FORMATS:
    raise HTTPException(status_code=400, detail="Unsupported format")
subprocess.run(["tar", "-czf", f"/tmp/export-{fmt}.tar.gz", "/data/exports"], check=True, shell=False)`
          : `import { execFile } from "node:child_process";

const ALLOWED_FORMATS = new Set(["csv", "json"]);
if (!ALLOWED_FORMATS.has(format)) {
  return res.status(400).json({ error: "Unsupported export format" });
}
execFile("tar", ["-czf", \`/tmp/export-\${format}.tar.gz\`, "/data/exports"], () => {});`,
    };
  }

  if (signal.kind === "eval") {
    return {
      language,
      beforeLabel: `Line ${signal.line} (dynamic code execution)`,
      afterLabel: "Safe lookup / JSON parser",
      summary: "Remove `eval()` / `new Function()` completely and replace with safe data parsing or an explicit lookup map.",
      steps: ["Replace dynamic evaluation with `JSON.parse()` or a controlled `switch`/Map of allowed operations."],
      before,
      after:
        language === "python"
          ? `import json
data = json.loads(raw_input)  # Never use eval() on untrusted input`
          : `const data = JSON.parse(rawInput); // Never use eval() or new Function() on untrusted input`,
    };
  }

  // SQL template / concat / $queryRawUnsafe
  return {
    language,
    beforeLabel: `Line ${signal.line} (dynamic SQL string)`,
    afterLabel: "Parameterized query",
    summary: "Bind untrusted values as query parameters instead of interpolating them into the SQL string.",
    steps: [
      "Replace template literal / string concatenation with positional placeholders (`$1`, `$2` or `?`).",
      "For Prisma, use `prisma.$queryRaw` (tagged template) or typed ORM methods instead of `$queryRawUnsafe`.",
    ],
    before,
    after:
      language === "python"
        ? `cursor.execute("SELECT id, email, name FROM users WHERE email = %s", (email,))`
        : signal.kind === "raw-unsafe-sql"
          ? `const rows = await prisma.$queryRaw\`
  SELECT id, user_id, total, status FROM orders WHERE format = \${format}
\`;`
          : `const result = await pool.query(
  "SELECT id, email, name, role FROM users WHERE email = $1",
  [email]
);`,
  };
}

export function buildExposureDiff(route: RawRoute, signal: ExposureSignal): CodeDiff {
  const language = getLanguage(route.framework);
  const obj = signal.objectName;
  const before = signal.excerpt;

  if (language === "python") {
    return {
      language,
      beforeLabel: `Line ${signal.line} (raw ${obj} returned)`,
      afterLabel: "Explicit Pydantic response_model",
      summary: `Restrict the response fields for \`${obj}\` using a public Pydantic \`response_model\` that omits password hashes, salts, and tokens.`,
      steps: [
        "Define a `PublicUser` schema containing only non-sensitive fields (`id`, `email`, `name`, `role`).",
        "Attach `response_model=PublicUser` to the route decorator (or call `.model_dump(exclude={'password_hash', 'salt'})`).",
      ],
      before,
      after: `class PublicUser(BaseModel):
    id: str
    email: str
    name: str
    role: str

@router.${route.method.toLowerCase()}("${route.path}", response_model=PublicUser)
async def ${route.handlerName}():
    return ${obj}  # FastAPI automatically strips fields not in PublicUser`,
    };
  }

  return {
    language,
    beforeLabel: `Line ${signal.line} (raw ${obj} returned)`,
    afterLabel: "Explicit safe projection",
    summary: `Never serialize raw \`${obj}\` database records directly to API clients. Select only public fields or strip secrets first.`,
    steps: [
      "Add an explicit Prisma `select: { id: true, email: true, name: true, role: true }` (or Mongoose `.select('-passwordHash -salt -refreshToken')`).",
      "Alternatively destructure out sensitive fields: `const { passwordHash, salt, refreshToken, ...safeUser } = user`.",
    ],
    before,
    after:
      route.framework === "nextjs-app"
        ? `const ${obj} = await prisma.user.findUnique({
  where: { id: session.user.id },
  select: { id: true, email: true, name: true, role: true },
});
return NextResponse.json(${obj});`
        : `const ${obj} = await prisma.user.findUnique({
  where: { id: req.params.id },
  select: { id: true, email: true, name: true, role: true },
});
return res.json(${obj});`,
  };
}

export function buildConfigDiff(signal: ConfigSignal): CodeDiff {
  const language = getLanguage(signal.framework || "config");
  const varName = signal.variableName || "JWT_SECRET";

  if (signal.kind === "insecure-cors") {
    return {
      language,
      beforeLabel: `${signal.file}:${signal.line} (wildcard + credentials)`,
      afterLabel: "Explicit origin allowlist",
      summary: "Replace `origin: \"*\"` with an explicit allowlist of trusted frontend origins when `credentials: true` is enabled.",
      steps: [
        "Load allowed origins from an environment variable (`ALLOWED_ORIGINS`).",
        "Never combine wildcard origins (`*`) with credentialed cookies or auth headers.",
      ],
      before: signal.excerpt,
      after:
        language === "python"
          ? `app.add_middleware(
    CORSMiddleware,
    allow_origins=os.environ.get("ALLOWED_ORIGINS", "https://app.example.com").split(","),
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
)`
          : `const allowedOrigins = (process.env.ALLOWED_ORIGINS || "https://app.example.com")
  .split(",")
  .map((o) => o.trim());

app.use(cors({ origin: allowedOrigins, credentials: true }));`,
    };
  }

  if (signal.kind === "hardcoded-api-key") {
    return {
      language,
      beforeLabel: `${signal.file}:${signal.line} (hardcoded credential)`,
      afterLabel: "Environment variable lookup",
      summary: `Move the credential assigned to \`${varName}\` into an environment variable and rotate the exposed key immediately.`,
      steps: [
        "Revoke and rotate the committed key with its provider.",
        "Read the credential from `process.env` / `os.environ` at runtime.",
        "Keep `.env` out of Git and commit only `.env.example` with empty keys.",
      ],
      before: signal.excerpt,
      after:
        language === "python"
          ? `import os
${varName} = os.environ["${varName.toUpperCase()}"]`
          : `const ${varName} = process.env.${varName.replace(/([A-Z])/g, "_$1").toUpperCase().replace(/^_/, "")};
if (!${varName}) {
  throw new Error("Missing required API key environment variable");
}`,
    };
  }

  // hardcoded-jwt-secret or weak-secret-fallback
  return {
    language,
    beforeLabel: `${signal.file}:${signal.line} (weak/hardcoded secret)`,
    afterLabel: "Fail-fast required secret",
    summary: `Remove the hardcoded signing secret fallback for \`${varName}\` and fail fast at startup if the environment variable is unset.`,
    steps: [
      "Generate a cryptographically random 256-bit secret (`openssl rand -hex 32`).",
      "Store it only in your environment/secret manager—never in source code.",
      "Throw an error on boot if the variable is missing.",
    ],
    before: signal.excerpt,
    after:
      language === "python"
        ? `import os
${varName} = os.environ.get("${varName}")
if not ${varName}:
    raise RuntimeError("Missing required environment variable: ${varName}")`
        : `function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(\`Missing required environment variable: \${name}\`);
  return value;
}

export const jwtSecret = requiredEnv("JWT_SECRET");`,
  };
}
