"use client";

import { motion } from "framer-motion";
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Cpu,
  Layers,
  Lock,
  Network,
  Route as RouteIcon,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { FRAMEWORK_LABELS } from "@/lib/scanner/constants";
import type { Finding, ScanResult } from "@/lib/scanner/types";
import { formatDuration } from "@/lib/utils";
import { ScoreRing } from "./score-ring";
import { InlineCodeText } from "./inline-code-text";
import { CategoryBadge, MethodBadge, SeverityBadge } from "./ui-badges";

export function OverviewView({
  scan,
  onOpenFinding,
  onNavigate,
}: {
  scan: ScanResult;
  onOpenFinding: (finding: Finding) => void;
  onNavigate: (tab: "graph" | "findings" | "routes") => void;
}) {
  const { stats, scoreBreakdown, findings, frameworks, globalMiddleware, delta } = scan;
  const topFixes = findings.slice(0, 3);
  const totalForBar = Math.max(1, stats.totalFindings);

  const severitySegments = [
    { label: "Critical", count: stats.criticalCount, bar: "bg-rose-500", dot: "bg-rose-500" },
    { label: "High", count: stats.highCount, bar: "bg-orange-500", dot: "bg-orange-500" },
    { label: "Medium", count: stats.mediumCount, bar: "bg-amber-400", dot: "bg-amber-400" },
    { label: "Low", count: stats.lowCount, bar: "bg-sky-400", dot: "bg-sky-400" },
  ];

  const metricCards = [
    {
      label: "Total Routes Discovered",
      value: stats.totalRoutes,
      sub: `${stats.protectedRoutes} protected · ${stats.publicRoutes} public`,
      icon: RouteIcon,
      tone: "text-blue-600 dark:text-blue-400 bg-blue-500/10",
    },
    {
      label: "Unprotected Sensitive",
      value: stats.unprotectedSensitiveRoutes,
      sub:
        stats.unprotectedSensitiveRoutes === 0
          ? "All sensitive endpoints guarded"
          : `out of ${stats.sensitiveRoutes} sensitive routes`,
      icon: ShieldAlert,
      tone:
        stats.unprotectedSensitiveRoutes > 0
          ? "text-rose-600 dark:text-rose-400 bg-rose-500/10"
          : "text-emerald-600 dark:text-emerald-400 bg-emerald-500/10",
    },
    {
      label: "Critical / High Issues",
      value: stats.criticalCount + stats.highCount,
      sub: `${stats.criticalCount} critical · ${stats.highCount} high`,
      icon: AlertTriangle,
      tone:
        stats.criticalCount + stats.highCount > 0
          ? "text-orange-600 dark:text-orange-400 bg-orange-500/10"
          : "text-emerald-600 dark:text-emerald-400 bg-emerald-500/10",
    },
    {
      label: "Frameworks Detected",
      value: frameworks.length || 0,
      sub:
        frameworks.length > 0
          ? frameworks.map((f) => FRAMEWORK_LABELS[f]).join(", ")
          : "No web framework matched",
      icon: Cpu,
      tone: "text-violet-600 dark:text-violet-400 bg-violet-500/10",
    },
  ];

  return (
    <div className="space-y-6">
      {/* Meta header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold tracking-tight text-[var(--text-primary)]">
              {scan.targetName}
            </h1>
            {delta && (
              <span
                className={
                  delta.scoreDiff >= 0
                    ? "inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700 ring-1 ring-inset ring-emerald-600/20 dark:bg-emerald-500/12 dark:text-emerald-300"
                    : "inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 text-[11px] font-medium text-rose-700 ring-1 ring-inset ring-rose-600/20 dark:bg-rose-500/12 dark:text-rose-300"
                }
              >
                {delta.scoreDiff >= 0 ? (
                  <TrendingUp className="h-3 w-3" />
                ) : (
                  <TrendingDown className="h-3 w-3" />
                )}
                Score {delta.previousScore} → {scoreBreakdown.score} (
                {delta.scoreDiff >= 0 ? `+${delta.scoreDiff}` : delta.scoreDiff}) ·{" "}
                {delta.resolvedCount} resolved
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-[var(--text-muted)] font-mono">
            {scan.sourceDisplay}
            {scan.branch ? ` @ ${scan.branch}` : ""} · {stats.totalFilesScanned} files scanned in{" "}
            {formatDuration(stats.durationMs)}
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigate("graph")}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors shadow-xs cursor-pointer no-print shrink-0"
        >
          <Network className="h-3.5 w-3.5 text-blue-500" />
          Open Visual AuthMap
          <ArrowRight className="h-3.5 w-3.5 text-[var(--text-muted)]" />
        </button>
      </div>

      {/* Hero Score Card */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28 }}
        className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 shadow-xs"
      >
        <ScoreRing breakdown={scoreBreakdown} />
      </motion.div>

      {/* 4 Clean Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {metricCards.map((card, i) => {
          const Icon = card.icon;
          return (
            <motion.div
              key={card.label}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25, delay: i * 0.04 }}
              className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-xs hover:border-[var(--border-strong)] transition-colors"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[var(--text-muted)]">{card.label}</span>
                <div className={`flex h-8 w-8 items-center justify-center rounded-lg ${card.tone}`}>
                  <Icon className="h-4 w-4" />
                </div>
              </div>
              <div className="mt-3 text-3xl font-semibold tracking-tight tabular-nums text-[var(--text-primary)]">
                {card.value}
              </div>
              <p className="mt-1 text-xs text-[var(--text-muted)] truncate" title={card.sub}>
                {card.sub}
              </p>
            </motion.div>
          );
        })}
      </div>

      {/* Severity Breakdown + Global Middleware */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-xs">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Severity Breakdown
              </h3>
              <p className="text-xs text-[var(--text-muted)]">
                {stats.totalFindings} total deterministic finding
                {stats.totalFindings === 1 ? "" : "s"} mapped to OWASP API Top 10:2023
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate("findings")}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer no-print"
            >
              View all →
            </button>
          </div>

          {stats.totalFindings === 0 ? (
            <div className="flex items-center gap-3 rounded-xl bg-emerald-50/80 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/20 p-4 text-sm text-emerald-800 dark:text-emerald-300">
              <CheckCircle2 className="h-5 w-5 shrink-0" />
              <div>
                <div className="font-medium">No security findings detected</div>
                <div className="text-xs opacity-85">
                  All parsed endpoints passed AuthMap&apos;s authentication, IDOR, validation, rate-limit, injection, config, and exposure checks.
                </div>
              </div>
            </div>
          ) : (
            <>
              <div className="flex h-3 w-full rounded-full overflow-hidden bg-[var(--bg-elevated)] gap-0.5">
                {severitySegments.map((seg) => {
                  if (seg.count === 0) return null;
                  const pct = (seg.count / totalForBar) * 100;
                  return (
                    <motion.div
                      key={seg.label}
                      initial={{ width: 0 }}
                      animate={{ width: `${pct}%` }}
                      transition={{ duration: 0.55, ease: "easeOut" }}
                      className={`${seg.bar} h-full`}
                      title={`${seg.label}: ${seg.count}`}
                    />
                  );
                })}
              </div>
              <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
                {severitySegments.map((seg) => (
                  <div
                    key={seg.label}
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2.5"
                  >
                    <div className="flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                      <span className={`h-2 w-2 rounded-full ${seg.dot}`} />
                      {seg.label}
                    </div>
                    <div className="mt-1 text-xl font-semibold tabular-nums text-[var(--text-primary)]">
                      {seg.count}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        {/* Detected Middleware Layers */}
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-xs flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-[var(--text-muted)]" />
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Global Middleware
              </h3>
            </div>
            <span className="text-[11px] font-mono text-[var(--text-muted)]">
              {globalMiddleware.length} detected
            </span>
          </div>

          {globalMiddleware.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border-subtle)] p-4 text-center">
              <Lock className="h-4 w-4 text-[var(--text-muted)] mb-1.5" />
              <p className="text-xs text-[var(--text-muted)]">
                No global auth middleware discovered. Endpoints rely on route-level guards.
              </p>
            </div>
          ) : (
            <div className="space-y-2 max-h-[160px] overflow-y-auto pr-1">
              {globalMiddleware.map((mw) => (
                <div
                  key={mw.id}
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-mono font-medium text-[var(--text-primary)] truncate">
                      {mw.name}
                    </span>
                    <span
                      className={
                        mw.protectsAuth
                          ? "text-[10px] font-medium px-1.5 py-0.5 rounded bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 shrink-0"
                          : mw.protectsRateLimit
                            ? "text-[10px] font-medium px-1.5 py-0.5 rounded bg-blue-500/12 text-blue-700 dark:text-blue-300 shrink-0"
                            : "text-[10px] font-medium px-1.5 py-0.5 rounded bg-[var(--bg-elevated)] text-[var(--text-muted)] shrink-0"
                      }
                    >
                      {mw.protectsAuth ? "Auth Guard" : mw.protectsRateLimit ? "Rate Limit" : mw.kind}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-[var(--text-muted)] truncate">
                    {mw.file}:{mw.line} · scope: {mw.scope.join(", ")}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Top Priority Fixes */}
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-xs">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">Top Priority Fixes</h3>
            <p className="text-xs text-[var(--text-muted)]">
              Highest-impact vulnerabilities to remediate first — click any card for the exact code diff.
            </p>
          </div>
          {findings.length > 3 && (
            <button
              type="button"
              onClick={() => onNavigate("findings")}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer no-print"
            >
              See all {findings.length} →
            </button>
          )}
        </div>

        {topFixes.length === 0 ? (
          <p className="text-sm text-[var(--text-muted)] py-4 text-center">
            Zero priority fixes required. Great security hygiene!
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {topFixes.map((finding) => (
              <button
                key={finding.id}
                type="button"
                onClick={() => onOpenFinding(finding)}
                className="group text-left rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]/60 transition-all cursor-pointer flex flex-col justify-between gap-3"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <SeverityBadge severity={finding.severity} />
                    <span className="font-mono text-[10px] text-[var(--text-muted)]">
                      {finding.owaspId}
                    </span>
                  </div>
                  <div className="text-[13px] font-semibold text-[var(--text-primary)] leading-snug group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                    {finding.title}
                  </div>
                  <p className="text-xs text-[var(--text-muted)] line-clamp-2 leading-relaxed">
                    <InlineCodeText text={finding.impact} />
                  </p>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border-subtle)]">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {finding.routeMethod && <MethodBadge method={finding.routeMethod} />}
                    <span className="font-mono text-[10px] text-[var(--text-muted)] truncate">
                      {finding.file}:{finding.line}
                    </span>
                  </div>
                  <ArrowUpRight className="h-3.5 w-3.5 text-[var(--text-muted)] group-hover:text-[var(--text-primary)] shrink-0 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Warnings strip if any files skipped/unparseable */}
      {scan.warnings.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-800 dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-300">
          <div className="font-medium mb-1">Scanner Notes ({scan.warnings.length})</div>
          <ul className="list-disc pl-4 space-y-0.5 opacity-90">
            {scan.warnings.slice(0, 5).map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
