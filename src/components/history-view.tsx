"use client";

import {
  ArrowRight,
  History,
  Trash2,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import type { ScanHistoryEntry } from "@/lib/scanner/types";
import { formatDuration, formatRelativeTime } from "@/lib/utils";
import { FrameworkBadge, GradeBadge } from "./ui-badges";

export function HistoryView({
  history,
  activeScanId,
  onOpenScan,
  onDeleteScan,
  onStartNewScan,
}: {
  history: ScanHistoryEntry[];
  activeScanId?: string;
  onOpenScan: (id: string) => void;
  onDeleteScan: (id: string) => void;
  onStartNewScan: () => void;
}) {
  if (history.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] p-12 text-center">
        <History className="h-8 w-8 mx-auto text-[var(--text-muted)] mb-3" />
        <h2 className="text-base font-semibold text-[var(--text-primary)]">No scan history yet</h2>
        <p className="mt-1 text-xs text-[var(--text-muted)] max-w-md mx-auto">
          Completed scans are saved locally in <code className="font-mono">.authmap-data/history.json</code> so you can compare score improvements after fixing vulnerabilities.
        </p>
        <button
          type="button"
          onClick={onStartNewScan}
          className="mt-5 inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 dark:bg-zinc-100 dark:text-zinc-950 cursor-pointer"
        >
          Run your first scan
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-[var(--text-primary)]">
          Scan History
        </h1>
        <p className="text-xs text-[var(--text-muted)] mt-0.5">
          Stored locally in <code className="font-mono">.authmap-data/</code>. Re-scanning the same folder automatically computes live score deltas.
        </p>
      </div>

      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                <th className="py-3 px-4 font-medium">Project</th>
                <th className="py-3 px-4 font-medium">Score &amp; Delta</th>
                <th className="py-3 px-4 font-medium">Frameworks</th>
                <th className="py-3 px-4 font-medium">Routes</th>
                <th className="py-3 px-4 font-medium">Findings</th>
                <th className="py-3 px-4 font-medium">Scanned</th>
                <th className="py-3 px-4 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)] text-xs">
              {history.map((item) => {
                const isActive = item.id === activeScanId;
                return (
                  <tr
                    key={item.id}
                    className={
                      isActive
                        ? "bg-blue-50/40 dark:bg-blue-500/8"
                        : "hover:bg-[var(--bg-elevated)]/60 transition-colors"
                    }
                  >
                    <td className="py-3.5 px-4">
                      <div className="font-semibold text-[var(--text-primary)] flex items-center gap-2">
                        {item.targetName}
                        {isActive && (
                          <span className="rounded-full bg-blue-500/12 px-1.5 py-0 text-[10px] font-medium text-blue-600 dark:text-blue-300">
                            Active
                          </span>
                        )}
                      </div>
                      <div className="font-mono text-[11px] text-[var(--text-muted)] truncate max-w-[260px]">
                        {item.sourceDisplay}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                          {item.score}
                        </span>
                        <GradeBadge grade={item.grade} size="sm" />
                        {typeof item.scoreDiff === "number" && (
                          <span
                            className={
                              item.scoreDiff >= 0
                                ? "inline-flex items-center gap-0.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400"
                                : "inline-flex items-center gap-0.5 text-[11px] font-medium text-rose-600 dark:text-rose-400"
                            }
                          >
                            {item.scoreDiff >= 0 ? (
                              <TrendingUp className="h-3 w-3" />
                            ) : (
                              <TrendingDown className="h-3 w-3" />
                            )}
                            {item.scoreDiff >= 0 ? `+${item.scoreDiff}` : item.scoreDiff}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex flex-wrap gap-1">
                        {item.frameworks.length > 0 ? (
                          item.frameworks.map((fw) => <FrameworkBadge key={fw} framework={fw} />)
                        ) : (
                          <span className="text-[var(--text-muted)]">—</span>
                        )}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 tabular-nums text-[var(--text-secondary)]">
                      {item.totalRoutes}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <span className="tabular-nums font-medium text-[var(--text-primary)]">
                        {item.totalFindings}
                      </span>
                      {item.criticalCount > 0 && (
                        <span className="ml-1.5 text-[10px] text-rose-600 dark:text-rose-400 font-medium">
                          ({item.criticalCount} crit)
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap text-[var(--text-muted)]">
                      <div>{formatRelativeTime(item.timestamp)}</div>
                      <div className="text-[10px] font-mono">{formatDuration(item.durationMs)}</div>
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onOpenScan(item.id)}
                          className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer"
                        >
                          Open
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteScan(item.id)}
                          title="Delete scan entry"
                          className="flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-rose-600 hover:border-rose-300 dark:hover:text-rose-400 transition-colors cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
