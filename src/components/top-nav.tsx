"use client";

import { useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useTheme } from "next-themes";
import {
  ChevronDown,
  Download,
  FileJson,
  FileText,
  History,
  LayoutDashboard,
  ListChecks,
  Moon,
  Network,
  Plus,
  Printer,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sun,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { ScanHistoryEntry, ScanResult } from "@/lib/scanner/types";
import { GradeBadge } from "./ui-badges";

export type WorkspaceTab =
  | "scan"
  | "overview"
  | "graph"
  | "findings"
  | "routes"
  | "history"
  | "settings";

const NAV_TABS: Array<{ id: WorkspaceTab; label: string; icon: React.ComponentType<{ className?: string }>; requiresScan?: boolean }> = [
  { id: "overview", label: "Overview", icon: LayoutDashboard, requiresScan: true },
  { id: "graph", label: "Visual AuthMap", icon: Network, requiresScan: true },
  { id: "findings", label: "Findings & Fixes", icon: ShieldAlert, requiresScan: true },
  { id: "routes", label: "Routes Inventory", icon: ListChecks, requiresScan: true },
  { id: "history", label: "Scan History", icon: History },
  { id: "settings", label: "Settings", icon: Settings },
];

export function TopNav({
  activeTab,
  onSelectTab,
  currentScan,
  history,
  onLoadHistoryScan,
  onNewScan,
  onExport,
}: {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  currentScan: ScanResult | null;
  history: ScanHistoryEntry[];
  onLoadHistoryScan: (id: string) => void;
  onNewScan: () => void;
  onExport: (format: "markdown" | "json" | "print") => void;
}) {
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const exportRef = useRef<HTMLDivElement>(null);
  const switcherRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (exportRef.current && !exportRef.current.contains(e.target as Node)) {
        setExportOpen(false);
      }
      if (switcherRef.current && !switcherRef.current.contains(e.target as Node)) {
        setSwitcherOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  const isDark = mounted && resolvedTheme === "dark";

  return (
    <header className="sticky top-0 z-40 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/85 backdrop-blur-xl no-print">
      <div className="mx-auto max-w-[1440px] px-4 sm:px-6">
        <div className="flex h-14 items-center justify-between gap-3">
          {/* Left: Brand + active project switcher */}
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => onSelectTab(currentScan ? "overview" : "scan")}
              className="flex items-center gap-2 shrink-0 cursor-pointer group"
            >
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-white shadow-sm dark:bg-zinc-100 dark:text-zinc-950 transition-transform group-hover:scale-105">
                <ShieldCheck className="h-4 w-4" />
              </div>
              <span className="text-[15px] font-semibold tracking-tight text-[var(--text-primary)]">
                AuthMap
              </span>
            </button>

            <span className="hidden sm:block text-[var(--border-strong)] select-none">/</span>

            {/* Active Project Switcher */}
            <div className="relative hidden sm:block min-w-0" ref={switcherRef}>
              <button
                type="button"
                onClick={() => setSwitcherOpen((o) => !o)}
                className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer max-w-[240px]"
              >
                <span className="truncate">
                  {currentScan ? currentScan.targetName : "No active scan"}
                </span>
                {currentScan && <GradeBadge grade={currentScan.scoreBreakdown.grade} size="sm" />}
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
              </button>

              <AnimatePresence>
                {switcherOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 6, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 4, scale: 0.98 }}
                    transition={{ duration: 0.14 }}
                    className="absolute left-0 mt-1.5 w-72 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5 shadow-xl z-50"
                  >
                    <div className="px-2.5 py-1.5 text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                      Recent Projects
                    </div>
                    {history.length === 0 ? (
                      <div className="px-2.5 py-4 text-center text-xs text-[var(--text-muted)]">
                        No scans saved yet. Run your first scan to populate history.
                      </div>
                    ) : (
                      <div className="max-h-64 overflow-y-auto space-y-0.5">
                        {history.slice(0, 8).map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              onLoadHistoryScan(item.id);
                              setSwitcherOpen(false);
                            }}
                            className={cn(
                              "flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors cursor-pointer",
                              currentScan?.id === item.id
                                ? "bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                                : "text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]/70 hover:text-[var(--text-primary)]"
                            )}
                          >
                            <div className="min-w-0">
                              <div className="font-medium truncate">{item.targetName}</div>
                              <div className="text-[11px] text-[var(--text-muted)] truncate">
                                {item.totalRoutes} routes · {item.totalFindings} findings
                              </div>
                            </div>
                            <GradeBadge grade={item.grade} size="sm" />
                          </button>
                        ))}
                      </div>
                    )}
                    <div className="mt-1 border-t border-[var(--border-subtle)] pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setSwitcherOpen(false);
                          onNewScan();
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-blue-600 dark:text-blue-400 hover:bg-blue-500/10 transition-colors cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Scan a new repository
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>

          {/* Right: Actions */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onNewScan}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white shadow-sm transition-all hover:bg-slate-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>New Scan</span>
            </button>

            {currentScan && (
              <div className="relative" ref={exportRef}>
                <button
                  type="button"
                  onClick={() => setExportOpen((o) => !o)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span className="hidden md:inline">Export</span>
                  <ChevronDown className="h-3 w-3 opacity-70" />
                </button>

                <AnimatePresence>
                  {exportOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: 6, scale: 0.98 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 4, scale: 0.98 }}
                      transition={{ duration: 0.14 }}
                      className="absolute right-0 mt-1.5 w-52 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5 shadow-xl z-50"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setExportOpen(false);
                          onExport("markdown");
                        }}
                        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                      >
                        <FileText className="h-3.5 w-3.5 text-blue-500" />
                        <div className="text-left">
                          <div className="font-medium">Markdown (.md)</div>
                          <div className="text-[10px] text-[var(--text-muted)]">GitHub Issue / PR ready</div>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setExportOpen(false);
                          onExport("json");
                        }}
                        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                      >
                        <FileJson className="h-3.5 w-3.5 text-emerald-500" />
                        <div className="text-left">
                          <div className="font-medium">JSON Report</div>
                          <div className="text-[10px] text-[var(--text-muted)]">Structured CI/CD output</div>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setExportOpen(false);
                          onExport("print");
                        }}
                        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                      >
                        <Printer className="h-3.5 w-3.5 text-violet-500" />
                        <div className="text-left">
                          <div className="font-medium">Print / Save PDF</div>
                          <div className="text-[10px] text-[var(--text-muted)]">Executive audit summary</div>
                        </div>
                      </button>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            )}

            {/* Theme toggle */}
            <button
              type="button"
              onClick={() => setTheme(isDark ? "light" : "dark")}
              aria-label="Toggle color theme"
              title={isDark ? "Switch to Light Mode" : "Switch to Dark Mode"}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer"
            >
              {mounted ? (
                <motion.span
                  key={isDark ? "moon" : "sun"}
                  initial={{ rotate: -30, opacity: 0, scale: 0.7 }}
                  animate={{ rotate: 0, opacity: 1, scale: 1 }}
                  transition={{ duration: 0.18 }}
                  className="flex items-center justify-center"
                >
                  {isDark ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4" />}
                </motion.span>
              ) : (
                <span className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>

        {/* Workspace Navigation Tabs */}
        <nav className="flex items-center gap-1 overflow-x-auto -mb-px no-scrollbar">
          {NAV_TABS.map((tab) => {
            const Icon = tab.icon;
            const disabled = Boolean(tab.requiresScan && !currentScan);
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                disabled={disabled}
                onClick={() => onSelectTab(tab.id)}
                className={cn(
                  "relative inline-flex items-center gap-1.5 px-3 py-2.5 text-[13px] font-medium whitespace-nowrap transition-colors",
                  disabled
                    ? "text-[var(--text-muted)]/45 cursor-not-allowed"
                    : active
                      ? "text-[var(--text-primary)] cursor-pointer"
                      : "text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                )}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
                {tab.id === "findings" && currentScan && currentScan.stats.totalFindings > 0 && (
                  <span
                    className={cn(
                      "ml-0.5 rounded-full px-1.5 py-0 text-[10px] font-semibold tabular-nums",
                      currentScan.stats.criticalCount > 0
                        ? "bg-rose-500/15 text-rose-600 dark:text-rose-300"
                        : "bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
                    )}
                  >
                    {currentScan.stats.totalFindings}
                  </span>
                )}
                {active && (
                  <motion.div
                    layoutId="authmap-active-tab"
                    transition={{ type: "spring", stiffness: 420, damping: 34 }}
                    className="absolute inset-x-1 bottom-0 h-[2px] rounded-full bg-slate-900 dark:bg-zinc-100"
                  />
                )}
              </button>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
