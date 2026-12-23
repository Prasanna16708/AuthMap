"use client";

import { FRAMEWORK_LABELS } from "@/lib/scanner/constants";
import type { ScanResult } from "@/lib/scanner/types";
import { InlineCodeText } from "./inline-code-text";

export function PrintReport({ scan }: { scan: ScanResult }) {
  return (
    <div className="print-only p-4 text-slate-900 space-y-6">
      <div className="border-b-2 border-slate-900 pb-4 flex items-end justify-between">
        <div>
          <div className="text-xs uppercase tracking-widest text-slate-500 font-semibold">
            AuthMap Deterministic Security Audit
          </div>
          <h1 className="text-2xl font-bold mt-1">{scan.targetName}</h1>
          <div className="text-xs font-mono text-slate-600 mt-1">
            {scan.sourceDisplay}
            {scan.branch ? ` @ ${scan.branch}` : ""} · {new Date(scan.timestamp).toLocaleString()}
          </div>
        </div>
        <div className="text-right">
          <div className="text-4xl font-bold">
            {scan.scoreBreakdown.score}
            <span className="text-lg font-medium text-slate-500">/100</span>
          </div>
          <div className="text-sm font-semibold">Grade {scan.scoreBreakdown.grade}</div>
        </div>
      </div>

      <p className="text-sm text-slate-700">{scan.scoreBreakdown.verdict}</p>

      <div className="grid grid-cols-4 gap-3 text-center">
        <div className="border border-slate-300 rounded-lg p-3">
          <div className="text-xs text-slate-500">Routes</div>
          <div className="text-xl font-bold">{scan.stats.totalRoutes}</div>
        </div>
        <div className="border border-slate-300 rounded-lg p-3">
          <div className="text-xs text-slate-500">Unprotected Sensitive</div>
          <div className="text-xl font-bold">{scan.stats.unprotectedSensitiveRoutes}</div>
        </div>
        <div className="border border-slate-300 rounded-lg p-3">
          <div className="text-xs text-slate-500">Critical / High</div>
          <div className="text-xl font-bold">
            {scan.stats.criticalCount + scan.stats.highCount}
          </div>
        </div>
        <div className="border border-slate-300 rounded-lg p-3">
          <div className="text-xs text-slate-500">Frameworks</div>
          <div className="text-xs font-semibold mt-1">
            {scan.frameworks.map((f) => FRAMEWORK_LABELS[f]).join(", ") || "None"}
          </div>
        </div>
      </div>

      <div className="text-xs font-mono text-slate-600 bg-slate-100 p-2.5 rounded">
        {scan.scoreBreakdown.formula}
      </div>

      <div className="space-y-4">
        <h2 className="text-lg font-bold border-b border-slate-300 pb-1">
          Findings &amp; Remediation ({scan.findings.length})
        </h2>
        {scan.findings.length === 0 ? (
          <p className="text-sm text-emerald-700 font-medium">
            No security findings detected across the scanned project.
          </p>
        ) : (
          scan.findings.map((f, idx) => (
            <div key={f.id} className="border border-slate-300 rounded-lg p-3 print-break-inside-avoid space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold">
                  {idx + 1}. [{f.severity}] {f.title}
                </span>
                <span className="font-mono text-slate-500">{f.owaspId}</span>
              </div>
              <div className="text-[11px] font-mono text-slate-600">
                {f.file}:{f.line}
              </div>
              <p className="text-xs text-slate-800">
                <InlineCodeText text={f.impact} />
              </p>
              <div className="text-[11px] font-semibold text-slate-700">Recommended Fix:</div>
              <pre className="text-[10px] font-mono bg-slate-50 border border-slate-200 rounded p-2 overflow-x-auto whitespace-pre-wrap">
                {f.remediation.after}
              </pre>
            </div>
          ))
        )}
      </div>

      <div className="space-y-2">
        <h2 className="text-lg font-bold border-b border-slate-300 pb-1">
          Routes Inventory ({scan.routes.length})
        </h2>
        <table className="w-full text-[10px] border-collapse">
          <thead>
            <tr className="border-b border-slate-400 text-left">
              <th className="py-1 pr-2">Method</th>
              <th className="py-1 pr-2">Path</th>
              <th className="py-1 pr-2">Auth</th>
              <th className="py-1 pr-2">Validation</th>
              <th className="py-1 pr-2">Rate Limit</th>
              <th className="py-1 pr-2">File</th>
              <th className="py-1 text-right">Issues</th>
            </tr>
          </thead>
          <tbody>
            {scan.routes.map((r) => (
              <tr key={r.id} className="border-b border-slate-200">
                <td className="py-1 pr-2 font-mono font-bold">{r.method}</td>
                <td className="py-1 pr-2 font-mono">{r.path}</td>
                <td className="py-1 pr-2">{r.authStatus}</td>
                <td className="py-1 pr-2">{r.hasValidation ? "Yes" : "No"}</td>
                <td className="py-1 pr-2">{r.hasRateLimit ? "Yes" : "No"}</td>
                <td className="py-1 pr-2 font-mono">
                  {r.file}:{r.line}
                </td>
                <td className="py-1 text-right">{r.issueCount}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
