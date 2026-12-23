"use client";

import { useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  CheckCircle2,
  FileCode2,
  ShieldAlert,
  ShieldCheck,
  X,
} from "lucide-react";
import type { AnalyzedRoute, Finding } from "@/lib/scanner/types";
import { CodeBlock } from "./code-block";
import { InlineCodeText } from "./inline-code-text";
import {
  AuthStatusBadge,
  CategoryBadge,
  FrameworkBadge,
  MethodBadge,
  SeverityBadge,
} from "./ui-badges";

export function InspectorDrawer({
  route,
  finding,
  allFindings,
  onClose,
}: {
  route: AnalyzedRoute | null;
  finding: Finding | null;
  allFindings: Finding[];
  onClose: () => void;
}) {
  const isOpen = Boolean(route || finding);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    if (isOpen) {
      window.addEventListener("keydown", onKeyDown);
    }
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  const routeFindings = route
    ? allFindings.filter((f) => f.routeId === route.id)
    : finding
      ? [finding]
      : [];

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={onClose}
            className="fixed inset-0 z-50 bg-slate-950/35 dark:bg-black/60 backdrop-blur-[2px] no-print"
          />
          <motion.aside
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", stiffness: 360, damping: 36 }}
            className="fixed inset-y-0 right-0 z-50 w-full max-w-2xl border-l border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xl flex flex-col no-print"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-4 border-b border-[var(--border-subtle)] px-6 py-4">
              <div className="min-w-0">
                {route ? (
                  <>
                    <div className="flex flex-wrap items-center gap-2">
                      <MethodBadge method={route.method} />
                      <h2 className="font-mono text-base font-semibold text-[var(--text-primary)] truncate">
                        {route.path}
                      </h2>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <AuthStatusBadge status={route.authStatus} />
                      <FrameworkBadge framework={route.framework} />
                      <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[var(--text-muted)]">
                        <FileCode2 className="h-3 w-3" />
                        {route.file}:{route.line}
                      </span>
                    </div>
                  </>
                ) : finding ? (
                  <>
                    <div className="flex flex-wrap items-center gap-2">
                      <SeverityBadge severity={finding.severity} />
                      <CategoryBadge category={finding.category} />
                      <span className="font-mono text-[11px] text-[var(--text-muted)]">
                        {finding.owaspId}
                      </span>
                    </div>
                    <h2 className="mt-2 text-base font-semibold text-[var(--text-primary)]">
                      {finding.title}
                    </h2>
                    <div className="mt-1 flex items-center gap-2 font-mono text-[11px] text-[var(--text-muted)]">
                      <FileCode2 className="h-3 w-3" />
                      {finding.file}:{finding.line}
                    </div>
                  </>
                ) : null}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close inspector"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
              {route && (
                <div className="grid grid-cols-3 gap-3">
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
                    <div className="text-[11px] text-[var(--text-muted)]">Auth Layer</div>
                    <div className="mt-1 text-xs font-medium text-[var(--text-primary)] truncate">
                      {route.globalAuthChecks[0] || route.authChecks[0] || (route.isPublicEndpoint ? "Public" : "Missing")}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
                    <div className="text-[11px] text-[var(--text-muted)]">Input Validation</div>
                    <div className="mt-1 text-xs font-medium text-[var(--text-primary)] truncate">
                      {route.hasValidation
                        ? route.validationChecks.join(", ")
                        : route.readsInput
                          ? "Missing"
                          : "N/A"}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
                    <div className="text-[11px] text-[var(--text-muted)]">Rate Limit</div>
                    <div className="mt-1 text-xs font-medium text-[var(--text-primary)] truncate">
                      {route.hasRateLimit ? route.rateLimitChecks[0] : "None"}
                    </div>
                  </div>
                </div>
              )}

              {route && routeFindings.length === 0 && (
                <div className="space-y-4">
                  <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 dark:border-emerald-500/25 dark:bg-emerald-500/10">
                    <ShieldCheck className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                    <div>
                      <div className="text-sm font-semibold text-emerald-900 dark:text-emerald-200">
                        No vulnerabilities detected on this endpoint
                      </div>
                      <p className="mt-1 text-xs text-emerald-800/85 dark:text-emerald-300/85 leading-relaxed">
                        {route.authStatus === "public"
                          ? "Recognized as an intentionally public route with no injection, exposure, or validation flaws."
                          : "Protected by authentication middleware/checks with safe query and response handling."}
                      </p>
                    </div>
                  </div>
                  <CodeBlock
                    code={route.snippet}
                    language={
                      route.framework === "fastapi" ||
                      route.framework === "flask" ||
                      route.framework === "django"
                        ? "python"
                        : "typescript"
                    }
                    startLine={route.snippetStartLine}
                    title={`${route.file} (source)`}
                  />
                </div>
              )}

              {/* Findings & tailored fixes */}
              {routeFindings.map((f) => (
                <div key={f.id} className="space-y-4 pb-6 border-b border-[var(--border-subtle)] last:border-b-0 last:pb-0">
                  {route && (
                    <div className="flex flex-wrap items-center gap-2">
                      <SeverityBadge severity={f.severity} />
                      <CategoryBadge category={f.category} />
                      <span className="font-mono text-[11px] text-[var(--text-muted)]">
                        {f.owaspId} · {f.owaspTitle}
                      </span>
                    </div>
                  )}

                  {route && (
                    <h3 className="text-sm font-semibold text-[var(--text-primary)]">{f.title}</h3>
                  )}

                  <div className="rounded-xl border border-rose-200/80 bg-rose-50/50 p-3.5 dark:border-rose-500/20 dark:bg-rose-500/8">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-700 dark:text-rose-300">
                      <ShieldAlert className="h-3.5 w-3.5" />
                      What&apos;s Wrong &amp; Why It Matters
                    </div>
                    <p className="mt-1.5 text-xs text-[var(--text-secondary)] leading-relaxed">
                      <InlineCodeText text={f.impact} />
                    </p>
                    <p className="mt-1.5 text-[11px] text-[var(--text-muted)] leading-relaxed">
                      <InlineCodeText text={f.description} />
                    </p>
                  </div>

                  {/* Highlighted real source code */}
                  <div className="space-y-2">
                    <div className="text-xs font-medium text-[var(--text-secondary)]">
                      Exact Source Location (<span className="font-mono">{f.file}:{f.line}</span>)
                    </div>
                    <CodeBlock
                      code={f.snippet}
                      language={f.remediation.language}
                      startLine={f.snippetStartLine}
                      highlightLine={f.highlightLine}
                      title={`${f.file} (line ${f.highlightLine} highlighted)`}
                      maxHeightClass="max-h-[260px]"
                    />
                  </div>

                  {/* Remediation steps + Before/After diff */}
                  <div className="space-y-3">
                    <div className="text-xs font-semibold text-[var(--text-primary)]">
                      How to Fix It
                    </div>
                    <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                      <InlineCodeText text={f.remediation.summary} />
                    </p>
                    <ul className="space-y-1.5">
                      {f.remediation.steps.map((step, idx) => (
                        <li key={idx} className="flex items-start gap-2 text-xs text-[var(--text-secondary)]">
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 shrink-0 mt-0.5" />
                          <InlineCodeText text={step} />
                        </li>
                      ))}
                    </ul>
                    <div className="grid grid-cols-1 gap-3 pt-1">
                      <CodeBlock
                        code={f.remediation.before}
                        language={f.remediation.language}
                        title={`Before — ${f.remediation.beforeLabel}`}
                        tone="danger"
                        showCopy={false}
                        maxHeightClass="max-h-[220px]"
                      />
                      <CodeBlock
                        code={f.remediation.after}
                        language={f.remediation.language}
                        title={`After — ${f.remediation.afterLabel}`}
                        tone="success"
                        copyLabel="Copy Fix"
                        maxHeightClass="max-h-[280px]"
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
