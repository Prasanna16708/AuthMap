import { FRAMEWORK_LABELS } from "./constants";
import type { ScanResult } from "./types";

export function generateMarkdownReport(scan: ScanResult): string {
  const lines: string[] = [];
  const fwList =
    scan.frameworks.length > 0
      ? scan.frameworks.map((f) => FRAMEWORK_LABELS[f]).join(", ")
      : "None detected";

  lines.push(`# AuthMap Security Audit — ${scan.targetName}`);
  lines.push("");
  lines.push(`- **Source:** \`${scan.sourceDisplay}\`${scan.branch ? ` (branch: \`${scan.branch}\`)` : ""}`);
  lines.push(`- **Scanned:** ${new Date(scan.timestamp).toISOString()}`);
  lines.push(`- **Frameworks Detected:** ${fwList}`);
  lines.push(
    `- **Security Score:** **${scan.scoreBreakdown.score}/100 (${scan.scoreBreakdown.grade})**`
  );
  if (scan.delta) {
    const sign = scan.delta.scoreDiff >= 0 ? "+" : "";
    lines.push(
      `- **Delta vs Previous Scan:** ${scan.delta.previousScore} -> ${scan.scoreBreakdown.score} (${sign}${scan.delta.scoreDiff}) • ${scan.delta.resolvedCount} resolved, ${scan.delta.newCount} new`
    );
  }
  lines.push("");
  lines.push(`> ${scan.scoreBreakdown.verdict}`);
  lines.push("");

  lines.push("## Summary");
  lines.push("");
  lines.push("| Metric | Value |");
  lines.push("| --- | --- |");
  lines.push(`| Source files scanned | ${scan.stats.totalFilesScanned} |`);
  lines.push(`| API routes discovered | ${scan.stats.totalRoutes} |`);
  lines.push(`| Unprotected sensitive routes | ${scan.stats.unprotectedSensitiveRoutes} |`);
  lines.push(`| Critical findings | ${scan.stats.criticalCount} |`);
  lines.push(`| High findings | ${scan.stats.highCount} |`);
  lines.push(`| Medium findings | ${scan.stats.mediumCount} |`);
  lines.push(`| Low findings | ${scan.stats.lowCount} |`);
  lines.push(`| Scan duration | ${scan.stats.durationMs}ms |`);
  lines.push("");

  lines.push("## Scoring Formula");
  lines.push("");
  lines.push(scan.scoreBreakdown.formula);
  lines.push("");

  if (scan.globalMiddleware.length > 0) {
    lines.push("## Global Middleware Detected");
    lines.push("");
    lines.push("| Middleware | Framework | File | Scope | Role |");
    lines.push("| --- | --- | --- | --- | --- |");
    for (const mw of scan.globalMiddleware) {
      lines.push(
        `| \`${mw.name}\` | ${FRAMEWORK_LABELS[mw.framework]} | \`${mw.file}:${mw.line}\` | \`${mw.scope.join(", ")}\` | ${mw.details} |`
      );
    }
    lines.push("");
  }

  lines.push("## Findings & Remediation");
  lines.push("");
  if (scan.findings.length === 0) {
    lines.push("No security findings were detected across the scanned routes and config files.");
    lines.push("");
  } else {
    scan.findings.forEach((f, idx) => {
      lines.push(`### ${idx + 1}. [${f.severity}] ${f.title}`);
      lines.push("");
      lines.push(`- **OWASP:** \`${f.owaspId}\` — ${f.owaspTitle}`);
      lines.push(`- **Location:** \`${f.file}:${f.line}\``);
      lines.push(`- **Confidence:** ${f.confidence}`);
      lines.push(`- **Why It Matters:** ${f.impact}`);
      lines.push(`- **Details:** ${f.description}`);
      lines.push("");
      lines.push(`**Before (\`${f.remediation.beforeLabel}\`):**`);
      lines.push("");
      lines.push(`\`\`\`${f.remediation.language}`);
      lines.push(f.remediation.before);
      lines.push("```");
      lines.push("");
      lines.push(`**After (\`${f.remediation.afterLabel}\`):**`);
      lines.push("");
      lines.push(`\`\`\`${f.remediation.language}`);
      lines.push(f.remediation.after);
      lines.push("```");
      lines.push("");
    });
  }

  lines.push("## Routes Inventory");
  lines.push("");
  lines.push("| Method | Path | Auth | Validation | Rate Limit | File | Issues |");
  lines.push("| --- | --- | --- | --- | --- | --- | --- |");
  for (const r of scan.routes) {
    lines.push(
      `| \`${r.method}\` | \`${r.path}\` | ${r.authStatus} | ${r.hasValidation ? "yes" : "no"} | ${
        r.hasRateLimit ? "yes" : "no"
      } | \`${r.file}:${r.line}\` | ${r.issueCount} |`
    );
  }
  lines.push("");
  lines.push("---");
  lines.push("_Generated deterministically by AuthMap static analysis._");

  return lines.join("\n");
}
