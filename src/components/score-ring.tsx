"use client";

import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Info } from "lucide-react";
import type { ScoreBreakdown } from "@/lib/scanner/types";
import { GradeBadge } from "./ui-badges";

export function ScoreRing({ breakdown }: { breakdown: ScoreBreakdown }) {
  const [showFormula, setShowFormula] = useState(false);
  const size = 148;
  const strokeWidth = 10;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const progressOffset = circumference - (breakdown.score / 100) * circumference;

  const strokeColor =
    breakdown.score >= 88
      ? "#10b981"
      : breakdown.score >= 72
        ? "#0ea5e9"
        : breakdown.score >= 55
          ? "#f59e0b"
          : "#f43f5e";

  return (
    <div className="relative flex flex-col sm:flex-row items-center gap-6">
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="-rotate-90">
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="currentColor"
            strokeWidth={strokeWidth}
            className="text-slate-200/80 dark:text-zinc-800"
          />
          <motion.circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={strokeColor}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            initial={{ strokeDashoffset: circumference }}
            animate={{ strokeDashoffset: progressOffset }}
            transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <motion.span
            initial={{ opacity: 0, scale: 0.85 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.4, delay: 0.15 }}
            className="text-4xl font-semibold tracking-tight tabular-nums text-[var(--text-primary)]"
          >
            {breakdown.score}
          </motion.span>
          <span className="text-[11px] font-medium text-[var(--text-muted)]">out of 100</span>
        </div>
      </div>

      <div className="flex-1 text-center sm:text-left min-w-0">
        <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2.5">
          <h2 className="text-lg font-semibold tracking-tight text-[var(--text-primary)]">
            Security Health Score
          </h2>
          <GradeBadge grade={breakdown.grade} size="md" />
          <button
            type="button"
            onClick={() => setShowFormula((v) => !v)}
            onMouseEnter={() => setShowFormula(true)}
            onMouseLeave={() => setShowFormula(false)}
            aria-label="Show scoring formula"
            className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer no-print"
          >
            <Info className="h-3 w-3" />
            How scored
          </button>
        </div>

        <p className="mt-2 text-sm text-[var(--text-secondary)] leading-relaxed max-w-xl">
          {breakdown.verdict}
        </p>

        <div className="mt-3 flex flex-wrap items-center justify-center sm:justify-start gap-x-4 gap-y-1 text-xs text-[var(--text-muted)]">
          <span>
            Sensitive coverage:{" "}
            <strong className="text-[var(--text-primary)] font-medium tabular-nums">
              {breakdown.protectedSensitiveCount}/{breakdown.totalSensitiveCount}
            </strong>
          </span>
          <span>
            Severity penalty:{" "}
            <strong className="text-[var(--text-primary)] font-medium tabular-nums">
              -{breakdown.severityPenalty}
            </strong>
          </span>
          <span>
            Coverage penalty:{" "}
            <strong className="text-[var(--text-primary)] font-medium tabular-nums">
              -{breakdown.coveragePenalty}
            </strong>
          </span>
        </div>

        <AnimatePresence>
          {showFormula && (
            <motion.div
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 4 }}
              transition={{ duration: 0.14 }}
              className="mt-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/95 p-3 text-left text-[11px] text-[var(--text-secondary)] font-mono leading-relaxed"
            >
              {breakdown.formula}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
