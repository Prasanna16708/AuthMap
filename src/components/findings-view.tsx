"use client";

import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import {
  CheckCircle2,
  FileCode2,
  Search,
  ShieldAlert,
} from "lucide-react";
import type { Finding, FindingCategory, ScanResult, Severity } from "@/lib/scanner/types";
import { cn } from "@/lib/utils";
import { CodeBlock } from "./code-block";
import { InlineCodeText } from "./inline-code-text";
import {
  CategoryBadge,
  FrameworkBadge,
  MethodBadge,
  SeverityBadge,
} from "./ui-badges";

const SEVERITY_FILTERS: Array<Severity | "All"> = ["All", "Critical", "High", "Medium", "Low"];
const CATEGORY_FILTERS: Array<{ id: FindingCategory | "all"; label: string }> = [
  { id: "all", label: "All Categories" },
  { id: "auth", label: "Auth" },
  { id: "idor", label: "IDOR" },
  { id: "validation", label: "Validation" },
  { id: "rate-limit", label: "Rate Limit" },
  { id: "injection", label: "Injection" },
  { id: "config", label: "Secrets / CORS" },
  { id: "exposure", label: "Data Exposure" },
];

export function FindingsView({ scan }: { scan: ScanResult }) {
  const [severityFilter, setSeverityFilter] = useState<Severity | "All">("All");
  const [categoryFilter, setCategoryFilter] = useState<FindingCategory | "all">("all");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(scan.findings[0]?.id ?? null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scan.findings.filter((f) => {
      if (severityFilter !== "All" && f.severity !== severityFilter) return false;
      if (categoryFilter !== "all" && f.category !== categoryFilter) return false;
      if (q) {
        return (
          f.title.toLowerCase().includes(q) ||
          f.file.toLowerCase().includes(q) ||
          (f.routePath || "").toLowerCase().includes(q) ||
          f.owaspId.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [scan.findings, severityFilter, categoryFilter, search]);

  const activeFinding: Finding | null = useMemo(() => {
    if (filtered.length === 0) return null;
    return filtered.find((f) => f.id === selectedId) ?? filtered[0];
  }, [filtered, selectedId]);

  if (scan.findings.length === 0) {
    return (
      <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-10 text-center dark:border-emerald-500/25 dark:bg-emerald-500/10">
        <CheckCircle2 className="h-9 w-9 text-emerald-500 mx-auto mb-3" />
        <h2 className="text-lg font-semibold text-[var(--text-primary)]">
          Zero findings detected
        </h2>
        <p className="mt-1.5 text-sm text-[var(--text-muted)] max-w-md mx-auto">
          AuthMap scanned {scan.stats.totalFilesScanned} files and {scan.stats.totalRoutes} routes with no authentication, authorization, validation, injection, secret, or data exposure flaws.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Filter Toolbar */}
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-xs space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {SEVERITY_FILTERS.map((sev) => {
              const count =
                sev === "All"
                  ? scan.findings.length
                  : scan.findings.filter((f) => f.severity === sev).length;
              const active = severityFilter === sev;
              return (
                <button
                  key={sev}
                  type="button"
                  onClick={() => setSeverityFilter(sev)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer",
                    active
                      ? "bg-slate-900 text-white dark:bg-zinc-100 dark:text-zinc-950"
                      : "bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  )}
                >
                  <span>{sev}</span>
                  <span
                    className={cn(
                      "rounded-full px-1.5 text-[10px] tabular-nums",
                      active
                        ? "bg-white/20 text-white dark:bg-zinc-950/15 dark:text-zinc-950"
                        : "bg-[var(--bg-surface)] text-[var(--text-muted)]"
                    )}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="relative w-full lg:w-72">
            <Search className="h-3.5 w-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search route, file, OWASP..."
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] pl-9 pr-3 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-blue-500/25 focus:border-blue-500"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[var(--border-subtle)]">
          {CATEGORY_FILTERS.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setCategoryFilter(cat.id)}
              className={cn(
                "rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ring-1 ring-inset",
                categoryFilter === cat.id
                  ? "bg-blue-500/12 text-blue-700 ring-blue-500/30 dark:text-blue-300"
                  : "bg-transparent text-[var(--text-muted)] ring-[var(--border-subtle)] hover:text-[var(--text-primary)]"
              )}
            >
              {cat.label}
            </button>
          ))}
        </div>
      </div>

      {/* Split Pane */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left List */}
        <div className="lg:col-span-5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden shadow-xs">
          <div className="px-4 py-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/50 text-[11px] font-medium text-[var(--text-muted)]">
            Showing {filtered.length} of {scan.findings.length} findings
          </div>
          {filtered.length === 0 ? (
            <div className="p-8 text-center text-xs text-[var(--text-muted)]">
              No findings match your active filters.
            </div>
          ) : (
            <div className="max-h-[calc(100vh-300px)] min-h-[380px] overflow-y-auto divide-y divide-[var(--border-subtle)]">
              {filtered.map((f) => {
                const isSelected = activeFinding?.id === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setSelectedId(f.id)}
                    className={cn(
                      "w-full text-left px-4 py-3.5 transition-colors cursor-pointer",
                      isSelected
                        ? "bg-blue-50/70 dark:bg-blue-500/10 border-l-2 border-blue-600 dark:border-blue-400"
                        : "hover:bg-[var(--bg-elevated)]/60 border-l-2 border-transparent"
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <SeverityBadge severity={f.severity} />
                      <span className="font-mono text-[10px] text-[var(--text-muted)]">
                        {f.owaspId} · {f.confidence} conf.
                      </span>
                    </div>
                    <div className="mt-1.5 text-[13px] font-semibold text-[var(--text-primary)] leading-snug">
                      {f.title}
                    </div>
                    <div className="mt-1.5 flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
                      {f.routeMethod && <MethodBadge method={f.routeMethod} />}
                      <span className="font-mono truncate">
                        {f.file}:{f.line}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Detail Inspector */}
        <div className="lg:col-span-7 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-xs min-h-[420px]">
          {!activeFinding ? (
            <div className="h-full flex items-center justify-center py-20 text-sm text-[var(--text-muted)]">
              Select a finding on the left to inspect source code and fix guidance.
            </div>
          ) : (
            <motion.div
              key={activeFinding.id}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18 }}
              className="space-y-5"
            >
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <SeverityBadge severity={activeFinding.severity} />
                  <CategoryBadge category={activeFinding.category} />
                  <FrameworkBadge framework={activeFinding.framework} />
                  <span className="font-mono text-[11px] text-[var(--text-muted)]">
                    {activeFinding.owaspId} — {activeFinding.owaspTitle}
                  </span>
                </div>
                <h2 className="mt-2.5 text-lg font-semibold text-[var(--text-primary)]">
                  {activeFinding.title}
                </h2>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)] font-mono">
                  <FileCode2 className="h-3.5 w-3.5" />
                  <span>
                    {activeFinding.file}:{activeFinding.line}
                  </span>
                </div>
              </div>

              {/* Plain-English explanation */}
              <div className="rounded-xl border border-rose-200/80 bg-rose-50/50 p-4 dark:border-rose-500/25 dark:bg-rose-500/8">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-700 dark:text-rose-300">
                  <ShieldAlert className="h-4 w-4" />
                  What&apos;s Wrong &amp; Why It Matters
                </div>
                <p className="mt-1.5 text-[13px] text-[var(--text-primary)] leading-relaxed">
                  <InlineCodeText text={activeFinding.impact} />
                </p>
                <p className="mt-1.5 text-xs text-[var(--text-muted)] leading-relaxed">
                  <InlineCodeText text={activeFinding.description} />
                </p>
              </div>

              {/* Highlighted actual source */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-[var(--text-secondary)]">
                  Vulnerable Source Code
                </div>
                <CodeBlock
                  code={activeFinding.snippet}
                  language={activeFinding.remediation.language}
                  startLine={activeFinding.snippetStartLine}
                  highlightLine={activeFinding.highlightLine}
                  title={`${activeFinding.file} · Line ${activeFinding.highlightLine}`}
                  maxHeightClass="max-h-[260px]"
                />
              </div>

              {/* Remediation Diff */}
              <div className="space-y-3 pt-2 border-t border-[var(--border-subtle)]">
                <div>
                  <div className="text-sm font-semibold text-[var(--text-primary)]">
                    What Needs to Change
                  </div>
                  <p className="mt-1 text-xs text-[var(--text-secondary)] leading-relaxed">
                    <InlineCodeText text={activeFinding.remediation.summary} />
                  </p>
                </div>

                <ul className="space-y-1.5">
                  {activeFinding.remediation.steps.map((step, idx) => (
                    <li key={idx} className="flex items-start gap-2 text-xs text-[var(--text-secondary)]">
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 shrink-0 mt-0.5" />
                      <InlineCodeText text={step} />
                    </li>
                  ))}
                </ul>

                <div className="grid grid-cols-1 gap-3 pt-1">
                  <CodeBlock
                    code={activeFinding.remediation.before}
                    language={activeFinding.remediation.language}
                    title={`Before — ${activeFinding.remediation.beforeLabel}`}
                    tone="danger"
                    showCopy={false}
                    maxHeightClass="max-h-[220px]"
                  />
                  <CodeBlock
                    code={activeFinding.remediation.after}
                    language={activeFinding.remediation.language}
                    title={`After — ${activeFinding.remediation.afterLabel}`}
                    tone="success"
                    copyLabel="Copy Fix"
                    maxHeightClass="max-h-[300px]"
                  />
                </div>
              </div>
            </motion.div>
          )}
        </div>
      </div>
    </div>
  );
}
