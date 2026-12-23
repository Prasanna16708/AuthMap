import crypto from "node:crypto";
import { analyzeJsTsFiles } from "./ast-js";
import { JS_TS_EXTENSIONS, PYTHON_EXTENSIONS } from "./constants";
import { walkProjectFiles } from "./file-walker";
import { computeScanDelta, persistScanResult } from "./history";
import { analyzePythonFiles } from "./parser-python";
import { evaluateSecurityRules } from "./rules";
import { calculateSecurityScore } from "./scoring";
import { readSettings } from "./settings";
import type {
  FrameworkId,
  ScanProgressEvent,
  ScanResult,
  ScanSourceType,
} from "./types";

export interface ScanDirectoryOptions {
  rootDir: string;
  targetName: string;
  targetKey: string;
  sourceType: ScanSourceType;
  sourceDisplay: string;
  branch?: string;
  customAuthRecognizers?: string[];
  ignoredPatterns?: string[];
  persist?: boolean;
  onProgress?: (event: ScanProgressEvent) => void;
}

export async function scanDirectory(options: ScanDirectoryOptions): Promise<ScanResult> {
  const startedAt = performance.now();
  const emit = options.onProgress ?? (() => {});

  const settings = await readSettings();
  const customAuthRecognizers =
    options.customAuthRecognizers ?? settings.customAuthRecognizers;
  const ignoredPatterns = options.ignoredPatterns ?? settings.ignoredPatterns;

  emit({
    stage: "fetching",
    message: "Collecting source files...",
    progress: 18,
    detail: options.targetName,
  });

  const walk = await walkProjectFiles(options.rootDir, ignoredPatterns);
  const jsTsFiles = walk.files.filter((f) => JS_TS_EXTENSIONS.has(f.extension));
  const pythonFiles = walk.files.filter((f) => PYTHON_EXTENSIONS.has(f.extension));
  const configFiles = walk.files.filter(
    (f) => !JS_TS_EXTENSIONS.has(f.extension) && !PYTHON_EXTENSIONS.has(f.extension)
  );

  emit({
    stage: "frameworks",
    message: "Detecting frameworks & global middleware...",
    progress: 38,
    detail: `${walk.files.length} source files indexed`,
  });

  emit({
    stage: "parsing",
    message: `Parsing AST for ${jsTsFiles.length + pythonFiles.length} code files...`,
    progress: 60,
    detail: `${jsTsFiles.length} JS/TS · ${pythonFiles.length} Python`,
  });

  const jsResult = analyzeJsTsFiles(jsTsFiles, customAuthRecognizers);
  const pyResult = analyzePythonFiles(pythonFiles, customAuthRecognizers);

  const frameworks = Array.from(
    new Set<FrameworkId>([...jsResult.frameworks, ...pyResult.frameworks])
  );
  const globalMiddleware = [...jsResult.globalMiddleware, ...pyResult.globalMiddleware];
  const rawRoutes = [...jsResult.routes, ...pyResult.routes];
  const configSignals = [...jsResult.configSignals, ...pyResult.configSignals];

  emit({
    stage: "auditing",
    message: `Auditing ${rawRoutes.length} route${rawRoutes.length === 1 ? "" : "s"} against 7 security rules...`,
    progress: 80,
    detail: `${frameworks.length} framework${frameworks.length === 1 ? "" : "s"} · ${globalMiddleware.length} middleware layers`,
  });

  const { routes, findings } = evaluateSecurityRules(rawRoutes, configSignals);
  const scoreBreakdown = calculateSecurityScore(routes, findings);

  emit({
    stage: "building",
    message: "Building Visual AuthMap & tailored code fixes...",
    progress: 94,
    detail: `${findings.length} finding${findings.length === 1 ? "" : "s"} mapped`,
  });

  const durationMs = Math.max(1, Math.round(performance.now() - startedAt));
  const sensitiveRoutes = routes.filter((r) => r.isSensitiveRoute);
  const protectedRoutes = routes.filter((r) => r.authStatus === "protected");
  const unprotectedSensitiveRoutes = sensitiveRoutes.filter((r) => r.authStatus !== "protected");
  const publicRoutes = routes.filter((r) => r.authStatus === "public");

  const scanId = `scan_${Date.now().toString(36)}_${crypto.randomBytes(4).toString("hex")}`;

  const result: ScanResult = {
    id: scanId,
    targetName: options.targetName,
    targetKey: options.targetKey,
    sourceType: options.sourceType,
    sourceDisplay: options.sourceDisplay,
    branch: options.branch,
    timestamp: new Date().toISOString(),
    frameworks,
    globalMiddleware,
    routes,
    findings,
    scoreBreakdown,
    stats: {
      totalFilesScanned: walk.files.length,
      jsTsFiles: jsTsFiles.length,
      pythonFiles: pythonFiles.length,
      configFiles: configFiles.length,
      skippedFiles: walk.skippedFiles,
      totalRoutes: routes.length,
      sensitiveRoutes: sensitiveRoutes.length,
      protectedRoutes: protectedRoutes.length,
      unprotectedSensitiveRoutes: unprotectedSensitiveRoutes.length,
      publicRoutes: publicRoutes.length,
      totalFindings: findings.length,
      criticalCount: scoreBreakdown.countsBySeverity.Critical,
      highCount: scoreBreakdown.countsBySeverity.High,
      mediumCount: scoreBreakdown.countsBySeverity.Medium,
      lowCount: scoreBreakdown.countsBySeverity.Low,
      durationMs,
    },
    customAuthRecognizersUsed: customAuthRecognizers,
    ignoredPatternsUsed: ignoredPatterns,
    warnings: [...walk.warnings, ...jsResult.warnings, ...pyResult.warnings],
  };

  if (options.persist !== false) {
    result.delta = await computeScanDelta(result);
    await persistScanResult(result);
  }

  return result;
}
