export type FrameworkId =
  | "nextjs-app"
  | "nextjs-pages"
  | "express"
  | "fastify"
  | "hono"
  | "fastapi"
  | "flask"
  | "django";

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "ALL" | "HEAD" | "OPTIONS";

export type Severity = "Critical" | "High" | "Medium" | "Low";

export type Confidence = "High" | "Medium" | "Low";

export type FindingCategory =
  | "auth"
  | "idor"
  | "validation"
  | "rate-limit"
  | "injection"
  | "config"
  | "exposure";

export type OwaspId =
  | "API1:2023"
  | "API2:2023"
  | "API3:2023"
  | "API4:2023"
  | "API8:2023";

export type RouteAuthStatus = "protected" | "public" | "unprotected";

export type RouteRiskStatus = "protected" | "warning" | "critical";

export type ScanSourceType = "github" | "local" | "zip" | "folder-upload" | "sample";

export interface SourceFile {
  /** Normalized POSIX path relative to the scanned project root */
  path: string;
  /** Full disk path (used internally; never leaked unnecessarily) */
  absolutePath: string;
  extension: string;
  size: number;
  content: string;
  lines: string[];
}

export interface GlobalMiddlewareInfo {
  id: string;
  name: string;
  framework: FrameworkId;
  file: string;
  line: number;
  kind: "auth" | "rate-limit" | "cors" | "security-headers" | "general";
  /** Path prefixes or Next.js matcher patterns covered */
  scope: string[];
  details: string;
  protectsAuth: boolean;
  protectsRateLimit: boolean;
}

export interface InjectionSignal {
  line: number;
  column: number;
  kind: "sql-template" | "sql-concat" | "raw-unsafe-sql" | "command-exec" | "eval";
  excerpt: string;
  variableHint?: string;
}

export interface ExposureSignal {
  line: number;
  column: number;
  objectName: string;
  excerpt: string;
  sink: string;
}

export interface ConfigSignal {
  id: string;
  file: string;
  line: number;
  endLine: number;
  framework?: FrameworkId;
  kind: "hardcoded-jwt-secret" | "weak-secret-fallback" | "hardcoded-api-key" | "insecure-cors" | "command-exec" | "eval";
  excerpt: string;
  snippet: string;
  snippetStartLine: number;
  variableName?: string;
  detail: string;
}

export interface RawRoute {
  id: string;
  method: HttpMethod;
  path: string;
  framework: FrameworkId;
  file: string;
  line: number;
  endLine: number;
  snippet: string;
  snippetStartLine: number;
  handlerName: string;
  /** Local middleware/decorator/wrapper names attached directly to this route */
  attachedMiddleware: string[];
  /** Route-level auth check names detected in AST / decorators / guards */
  authChecks: string[];
  /** Auth checks inherited from router/app.use or Next.js middleware */
  globalAuthChecks: string[];
  /** Whether an ownership or role check (e.g. userId/ownerId/isAdmin) is present */
  roleOrOwnershipChecks: string[];
  /** Schema/input validators present */
  validationChecks: string[];
  /** Rate limiting guards present (route-level or global) */
  rateLimitChecks: string[];
  /** Whether the route reads body/query/form/json input */
  readsInput: boolean;
  /** Input source names for contextual diffs (e.g. "req.body", "request.json()") */
  inputSources: string[];
  /** Whether route queries or mutates a database/sensitive resource */
  performsDbOperation: boolean;
  /** Specific sensitive operations performed */
  sensitiveOperations: string[];
  /** Dynamic parameter names from URL path (e.g. ["id"]) */
  paramNames: string[];
  /** Whether a DB call queries by URL param */
  queriesByParam: boolean;
  /** Specific DB/ORM call expression snippet if found */
  dbCallHint?: string;
  /** Detected dynamic injection sites inside this handler */
  injectionSignals: InjectionSignal[];
  /** Detected raw sensitive object responses inside this handler */
  exposureSignals: ExposureSignal[];
  /** Whether route is explicitly marked public (e.g. health/catalog/auth login) */
  isPublicEndpoint: boolean;
  /** Whether route is an auth endpoint (login/register/reset-password/otp) */
  isAuthEndpoint: boolean;
  /** Whether route is expensive/AI/export/public form endpoint */
  isRateLimitTarget: boolean;
  /** True when the route mutates state or accesses sensitive paths/ops */
  isSensitiveRoute: boolean;
  /** Optional local request/response variable names for accurate diffs */
  reqVarName?: string;
  resVarName?: string;
  /** Whether the route returns JSON using explicit safe projection */
  hasSafeProjection: boolean;
}

export interface AnalyzedRoute extends RawRoute {
  authStatus: RouteAuthStatus;
  hasValidation: boolean;
  hasRateLimit: boolean;
  riskStatus: RouteRiskStatus;
  findingIds: string[];
  issueCount: number;
  highestSeverity: Severity | null;
  effectiveMiddleware: string[];
}

export interface CodeDiff {
  language: "typescript" | "python";
  beforeLabel: string;
  afterLabel: string;
  before: string;
  after: string;
  summary: string;
  steps: string[];
}

export interface Finding {
  id: string;
  ruleId: string;
  title: string;
  category: FindingCategory;
  owaspId: OwaspId;
  owaspTitle: string;
  severity: Severity;
  confidence: Confidence;
  framework: FrameworkId | "config";
  file: string;
  line: number;
  endLine: number;
  routeId?: string;
  routeMethod?: HttpMethod;
  routePath?: string;
  impact: string;
  description: string;
  snippet: string;
  snippetStartLine: number;
  highlightLine: number;
  remediation: CodeDiff;
}

export interface ScoreBreakdown {
  score: number;
  grade: "A+" | "A" | "A-" | "B+" | "B" | "B-" | "C" | "D" | "F";
  verdict: string;
  baseScore: number;
  severityPenalty: number;
  coveragePenalty: number;
  protectedSensitiveRatio: number;
  protectedSensitiveCount: number;
  totalSensitiveCount: number;
  countsBySeverity: Record<Severity, number>;
  formula: string;
}

export interface ScanDelta {
  previousScanId: string;
  previousScore: number;
  previousTimestamp: string;
  scoreDiff: number;
  previousFindingCount: number;
  currentFindingCount: number;
  resolvedCount: number;
  newCount: number;
}

export interface ScanStats {
  totalFilesScanned: number;
  jsTsFiles: number;
  pythonFiles: number;
  configFiles: number;
  skippedFiles: number;
  totalRoutes: number;
  sensitiveRoutes: number;
  protectedRoutes: number;
  unprotectedSensitiveRoutes: number;
  publicRoutes: number;
  totalFindings: number;
  criticalCount: number;
  highCount: number;
  mediumCount: number;
  lowCount: number;
  durationMs: number;
}

export interface ScanResult {
  id: string;
  targetName: string;
  targetKey: string;
  sourceType: ScanSourceType;
  sourceDisplay: string;
  branch?: string;
  timestamp: string;
  frameworks: FrameworkId[];
  globalMiddleware: GlobalMiddlewareInfo[];
  routes: AnalyzedRoute[];
  findings: Finding[];
  scoreBreakdown: ScoreBreakdown;
  stats: ScanStats;
  delta?: ScanDelta;
  customAuthRecognizersUsed: string[];
  ignoredPatternsUsed: string[];
  warnings: string[];
}

export interface ScanHistoryEntry {
  id: string;
  targetName: string;
  targetKey: string;
  sourceType: ScanSourceType;
  sourceDisplay: string;
  branch?: string;
  timestamp: string;
  score: number;
  grade: ScoreBreakdown["grade"];
  frameworks: FrameworkId[];
  totalRoutes: number;
  unprotectedSensitiveRoutes: number;
  totalFindings: number;
  criticalCount: number;
  highCount: number;
  mediumCount: number;
  lowCount: number;
  durationMs: number;
  scoreDiff?: number;
  resolvedCount?: number;
}

export interface AuthMapSettings {
  customAuthRecognizers: string[];
  ignoredPatterns: string[];
  updatedAt: string;
}

export type ScanProgressStage =
  | "fetching"
  | "frameworks"
  | "parsing"
  | "auditing"
  | "building"
  | "complete"
  | "error";

export interface ScanProgressEvent {
  stage: ScanProgressStage;
  message: string;
  progress: number;
  detail?: string;
  result?: ScanResult;
  error?: string;
}
