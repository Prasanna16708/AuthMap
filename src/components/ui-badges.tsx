"use client";

import { cn } from "@/lib/utils";
import type {
  FindingCategory,
  FrameworkId,
  HttpMethod,
  RouteAuthStatus,
  Severity,
} from "@/lib/scanner/types";
import { FRAMEWORK_LABELS } from "@/lib/scanner/constants";

export function SeverityBadge({ severity, className }: { severity: Severity; className?: string }) {
  const styles: Record<Severity, string> = {
    Critical:
      "bg-rose-50 text-rose-700 ring-rose-600/20 dark:bg-rose-500/12 dark:text-rose-300 dark:ring-rose-500/25",
    High: "bg-orange-50 text-orange-700 ring-orange-600/20 dark:bg-orange-500/12 dark:text-orange-300 dark:ring-orange-500/25",
    Medium:
      "bg-amber-50 text-amber-700 ring-amber-600/20 dark:bg-amber-500/12 dark:text-amber-300 dark:ring-amber-500/25",
    Low: "bg-sky-50 text-sky-700 ring-sky-600/20 dark:bg-sky-500/12 dark:text-sky-300 dark:ring-sky-500/25",
  };
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset whitespace-nowrap",
        styles[severity],
        className
      )}
    >
      <span
        className={cn(
          "h-1.5 w-1.5 rounded-full",
          severity === "Critical" && "bg-rose-500",
          severity === "High" && "bg-orange-500",
          severity === "Medium" && "bg-amber-500",
          severity === "Low" && "bg-sky-500"
        )}
      />
      {severity}
    </span>
  );
}

export function MethodBadge({ method, className }: { method: HttpMethod; className?: string }) {
  const styles: Record<HttpMethod, string> = {
    GET: "bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/12 dark:text-emerald-300 dark:ring-emerald-500/25",
    POST: "bg-blue-50 text-blue-700 ring-blue-600/20 dark:bg-blue-500/12 dark:text-blue-300 dark:ring-blue-500/25",
    PUT: "bg-violet-50 text-violet-700 ring-violet-600/20 dark:bg-violet-500/12 dark:text-violet-300 dark:ring-violet-500/25",
    PATCH:
      "bg-amber-50 text-amber-700 ring-amber-600/20 dark:bg-amber-500/12 dark:text-amber-300 dark:ring-amber-500/25",
    DELETE:
      "bg-rose-50 text-rose-700 ring-rose-600/20 dark:bg-rose-500/12 dark:text-rose-300 dark:ring-rose-500/25",
    ALL: "bg-slate-100 text-slate-700 ring-slate-600/20 dark:bg-zinc-800 dark:text-zinc-300 dark:ring-zinc-600/40",
    HEAD: "bg-slate-100 text-slate-700 ring-slate-600/20 dark:bg-zinc-800 dark:text-zinc-300 dark:ring-zinc-600/40",
    OPTIONS:
      "bg-slate-100 text-slate-700 ring-slate-600/20 dark:bg-zinc-800 dark:text-zinc-300 dark:ring-zinc-600/40",
  };

  return (
    <span
      className={cn(
        "inline-flex items-center justify-center rounded-md px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-wider ring-1 ring-inset min-w-[46px]",
        styles[method],
        className
      )}
    >
      {method}
    </span>
  );
}

export function AuthStatusBadge({ status }: { status: RouteAuthStatus }) {
  if (status === "protected") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 ring-1 ring-inset ring-emerald-600/20 dark:bg-emerald-500/12 dark:text-emerald-300 dark:ring-emerald-500/25">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
        Protected
      </span>
    );
  }
  if (status === "public") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 ring-1 ring-inset ring-slate-500/20 dark:bg-zinc-800/80 dark:text-zinc-300 dark:ring-zinc-600/40">
        <span className="h-1.5 w-1.5 rounded-full bg-slate-400 dark:bg-zinc-400" />
        Public
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-700 ring-1 ring-inset ring-rose-600/20 dark:bg-rose-500/12 dark:text-rose-300 dark:ring-rose-500/25">
      <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
      Unprotected
    </span>
  );
}

export function CategoryBadge({ category }: { category: FindingCategory }) {
  const labels: Record<FindingCategory, string> = {
    auth: "Authentication",
    idor: "IDOR / Access Control",
    validation: "Input Validation",
    "rate-limit": "Rate Limit",
    injection: "Injection",
    config: "Config / Secret",
    exposure: "Data Exposure",
  };
  return (
    <span className="inline-flex items-center rounded-md bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] ring-1 ring-inset ring-[var(--border-subtle)]">
      {labels[category]}
    </span>
  );
}

export function FrameworkBadge({ framework }: { framework: FrameworkId | "config" }) {
  return (
    <span className="inline-flex items-center rounded-md bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] ring-1 ring-inset ring-[var(--border-subtle)]">
      {FRAMEWORK_LABELS[framework]}
    </span>
  );
}

export function GradeBadge({
  grade,
  size = "md",
}: {
  grade: string;
  size?: "sm" | "md" | "lg";
}) {
  const color = grade.startsWith("A")
    ? "bg-emerald-50 text-emerald-700 ring-emerald-600/25 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-500/30"
    : grade.startsWith("B")
      ? "bg-sky-50 text-sky-700 ring-sky-600/25 dark:bg-sky-500/15 dark:text-sky-300 dark:ring-sky-500/30"
      : grade === "C"
        ? "bg-amber-50 text-amber-700 ring-amber-600/25 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-500/30"
        : "bg-rose-50 text-rose-700 ring-rose-600/25 dark:bg-rose-500/15 dark:text-rose-300 dark:ring-rose-500/30";

  return (
    <span
      className={cn(
        "inline-flex items-center justify-center font-semibold ring-1 ring-inset rounded-lg",
        size === "sm" && "px-2 py-0.5 text-xs",
        size === "md" && "px-2.5 py-1 text-sm",
        size === "lg" && "px-3.5 py-1.5 text-lg",
        color
      )}
    >
      {grade}
    </span>
  );
}
