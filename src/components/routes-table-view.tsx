"use client";

import { useMemo, useState } from "react";
import {
  ArrowUpDown,
  Check,
  Minus,
  Search,
  X,
} from "lucide-react";
import type { AnalyzedRoute, ScanResult } from "@/lib/scanner/types";
import { cn } from "@/lib/utils";
import { AuthStatusBadge, FrameworkBadge, MethodBadge } from "./ui-badges";

type SortKey = "issues" | "path" | "method" | "auth" | "file";

export function RoutesTableView({
  scan,
  onSelectRoute,
}: {
  scan: ScanResult;
  onSelectRoute: (route: AnalyzedRoute) => void;
}) {
  const [search, setSearch] = useState("");
  const [authFilter, setAuthFilter] = useState<"all" | "protected" | "unprotected" | "public">("all");
  const [sortKey, setSortKey] = useState<SortKey>("issues");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir(key === "issues" ? "desc" : "asc");
    }
  };

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = scan.routes.filter((r) => {
      if (authFilter !== "all" && r.authStatus !== authFilter) return false;
      if (q) {
        return (
          r.path.toLowerCase().includes(q) ||
          r.method.toLowerCase().includes(q) ||
          r.file.toLowerCase().includes(q) ||
          r.framework.toLowerCase().includes(q)
        );
      }
      return true;
    });

    filtered.sort((a, b) => {
      let cmp = 0;
      if (sortKey === "issues") cmp = a.issueCount - b.issueCount;
      else if (sortKey === "path") cmp = a.path.localeCompare(b.path);
      else if (sortKey === "method") cmp = a.method.localeCompare(b.method);
      else if (sortKey === "auth") cmp = a.authStatus.localeCompare(b.authStatus);
      else cmp = a.file.localeCompare(b.file) || a.line - b.line;
      return sortDir === "asc" ? cmp : -cmp;
    });

    return filtered;
  }, [scan.routes, search, authFilter, sortKey, sortDir]);

  const SortHeader = ({ label, k }: { label: string; k: SortKey }) => (
    <button
      type="button"
      onClick={() => toggleSort(k)}
      className="inline-flex items-center gap-1 font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
    >
      {label}
      <ArrowUpDown className={cn("h-3 w-3", sortKey === k && "text-[var(--text-primary)]")} />
    </button>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3 shadow-xs">
        <div className="inline-flex flex-wrap rounded-lg bg-[var(--bg-elevated)] p-0.5 border border-[var(--border-subtle)]">
          {(["all", "unprotected", "protected", "public"] as const).map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setAuthFilter(status)}
              className={cn(
                "rounded-md px-2.5 py-1 text-xs font-medium capitalize transition-colors cursor-pointer",
                authFilter === status
                  ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              )}
            >
              {status}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="h-3.5 w-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter path, method, or file..."
            className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] pl-9 pr-3 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-blue-500/25 focus:border-blue-500"
          />
        </div>
      </div>

      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 text-[11px] uppercase tracking-wider">
                <th className="py-3 px-4"><SortHeader label="Method" k="method" /></th>
                <th className="py-3 px-4"><SortHeader label="Endpoint Path" k="path" /></th>
                <th className="py-3 px-4"><SortHeader label="Auth Status" k="auth" /></th>
                <th className="py-3 px-4 text-center font-medium text-[var(--text-muted)]">Validation</th>
                <th className="py-3 px-4 text-center font-medium text-[var(--text-muted)]">Rate Limit</th>
                <th className="py-3 px-4"><SortHeader label="File & Line" k="file" /></th>
                <th className="py-3 px-4 text-right"><SortHeader label="Issues" k="issues" /></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)] text-xs">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-[var(--text-muted)]">
                    No routes found matching your filter.
                  </td>
                </tr>
              ) : (
                rows.map((route) => (
                  <tr
                    key={route.id}
                    onClick={() => onSelectRoute(route)}
                    className="hover:bg-[var(--bg-elevated)]/60 transition-colors cursor-pointer"
                  >
                    <td className="py-3 px-4 whitespace-nowrap">
                      <MethodBadge method={route.method} />
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-mono font-medium text-[var(--text-primary)]">
                        {route.path}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5">
                        <FrameworkBadge framework={route.framework} />
                      </div>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <AuthStatusBadge status={route.authStatus} />
                    </td>
                    <td className="py-3 px-4 text-center">
                      {route.hasValidation ? (
                        <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
                          <Check className="h-3 w-3" />
                        </span>
                      ) : route.readsInput ? (
                        <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-amber-500/12 text-amber-600 dark:text-amber-400" title="Reads input without validation schema">
                          <X className="h-3 w-3" />
                        </span>
                      ) : (
                        <Minus className="h-3.5 w-3.5 mx-auto text-[var(--text-muted)]/50" />
                      )}
                    </td>
                    <td className="py-3 px-4 text-center">
                      {route.hasRateLimit ? (
                        <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
                          <Check className="h-3 w-3" />
                        </span>
                      ) : route.isRateLimitTarget ? (
                        <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-rose-500/12 text-rose-600 dark:text-rose-400" title="Missing rate limit on sensitive/auth route">
                          <X className="h-3 w-3" />
                        </span>
                      ) : (
                        <Minus className="h-3.5 w-3.5 mx-auto text-[var(--text-muted)]/50" />
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-[var(--text-muted)] whitespace-nowrap">
                      {route.file}:{route.line}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {route.issueCount > 0 ? (
                        <span
                          className={cn(
                            "inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums",
                            route.riskStatus === "critical"
                              ? "bg-rose-500/12 text-rose-600 dark:text-rose-300"
                              : "bg-amber-500/12 text-amber-700 dark:text-amber-300"
                          )}
                        >
                          {route.issueCount}
                        </span>
                      ) : (
                        <span className="text-emerald-600 dark:text-emerald-400 font-medium">0</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
