import { SEVERITY_WEIGHTS } from "./constants";
import type { AnalyzedRoute, Finding, ScoreBreakdown, Severity } from "./types";

function scoreToGrade(score: number): ScoreBreakdown["grade"] {
  if (score >= 97) return "A+";
  if (score >= 92) return "A";
  if (score >= 88) return "A-";
  if (score >= 83) return "B+";
  if (score >= 78) return "B";
  if (score >= 72) return "B-";
  if (score >= 60) return "C";
  if (score >= 45) return "D";
  return "F";
}

function buildVerdict(score: number, counts: Record<Severity, number>, unprotectedSensitive: number): string {
  if (score >= 95 && counts.Critical === 0 && counts.High === 0) {
    return "Strong security posture. Sensitive routes are guarded, validated, and free of critical risks.";
  }
  if (score >= 80 && counts.Critical === 0) {
    return `Good baseline posture with ${counts.High + counts.Medium + counts.Low} hardening opportunities remaining.`;
  }
  if (counts.Critical > 0) {
    return `Immediate action required: ${counts.Critical} critical issue${counts.Critical === 1 ? "" : "s"} and ${unprotectedSensitive} unprotected sensitive route${unprotectedSensitive === 1 ? "" : "s"} expose this API.`;
  }
  if (counts.High > 0) {
    return `Elevated risk: ${counts.High} high-severity gap${counts.High === 1 ? "" : "s"} should be addressed before shipping to production.`;
  }
  return "Moderate posture. Resolve remaining medium and low findings to strengthen defense-in-depth.";
}

export function calculateSecurityScore(
  routes: AnalyzedRoute[],
  findings: Finding[]
): ScoreBreakdown {
  const counts: Record<Severity, number> = {
    Critical: 0,
    High: 0,
    Medium: 0,
    Low: 0,
  };

  for (const f of findings) {
    counts[f.severity] += 1;
  }

  // Per-severity penalty with sensible logarithmic/diminishing curve past high volume so score stays informative
  const rawCritical = Math.min(counts.Critical, 5) * SEVERITY_WEIGHTS.Critical + Math.max(0, counts.Critical - 5) * 4;
  const rawHigh = Math.min(counts.High, 6) * SEVERITY_WEIGHTS.High + Math.max(0, counts.High - 6) * 2;
  const rawMedium = Math.min(counts.Medium, 8) * SEVERITY_WEIGHTS.Medium + Math.max(0, counts.Medium - 8) * 1;
  const rawLow = Math.min(counts.Low, 10) * SEVERITY_WEIGHTS.Low;

  const severityPenalty = Math.min(82, Math.round(rawCritical + rawHigh + rawMedium + rawLow));

  const sensitiveRoutes = routes.filter((r) => r.isSensitiveRoute);
  const protectedSensitive = sensitiveRoutes.filter((r) => r.authStatus === "protected");
  const unprotectedSensitiveCount = sensitiveRoutes.length - protectedSensitive.length;

  const protectedSensitiveRatio =
    sensitiveRoutes.length === 0 ? 1 : protectedSensitive.length / sensitiveRoutes.length;

  // Coverage penalty up to 18 points based on unprotected sensitive route ratio
  const coveragePenalty =
    sensitiveRoutes.length === 0 ? 0 : Math.round((1 - protectedSensitiveRatio) * 18);

  const score = Math.max(0, Math.min(100, 100 - severityPenalty - coveragePenalty));

  return {
    score,
    grade: scoreToGrade(score),
    verdict: buildVerdict(score, counts, unprotectedSensitiveCount),
    baseScore: 100,
    severityPenalty,
    coveragePenalty,
    protectedSensitiveRatio,
    protectedSensitiveCount: protectedSensitive.length,
    totalSensitiveCount: sensitiveRoutes.length,
    countsBySeverity: counts,
    formula:
      "Score = clamp(100 - SeverityPenalty(max 82) - CoveragePenalty(max 18), 0, 100). Weights: Critical 14 pts, High 8 pts, Medium 4 pts, Low 1.5 pts (diminishing past 5/6/8 findings). CoveragePenalty = (1 - protectedSensitiveRoutes / totalSensitiveRoutes) * 18.",
  };
}
