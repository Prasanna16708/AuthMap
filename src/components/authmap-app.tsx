"use client";

import { useCallback, useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import type {
  AnalyzedRoute,
  AuthMapSettings,
  Finding,
  ScanHistoryEntry,
  ScanResult,
} from "@/lib/scanner/types";
import { AuthMapGraph } from "./authmap-graph";
import { FindingsView } from "./findings-view";
import { HistoryView } from "./history-view";
import { InspectorDrawer } from "./inspector-drawer";
import { NewScanView } from "./new-scan-view";
import { OverviewView } from "./overview-view";
import { PrintReport } from "./print-report";
import { RoutesTableView } from "./routes-table-view";
import { SettingsView } from "./settings-view";
import { TopNav, type WorkspaceTab } from "./top-nav";

export function AuthMapApp({
  initialHistory,
}: {
  initialHistory: ScanHistoryEntry[];
}) {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("scan");
  const [currentScan, setCurrentScan] = useState<ScanResult | null>(null);
  const [history, setHistory] = useState<ScanHistoryEntry[]>(initialHistory);
  const [inspectorRoute, setInspectorRoute] = useState<AnalyzedRoute | null>(null);
  const [inspectorFinding, setInspectorFinding] = useState<Finding | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    setTimeout(() => setToast((prev) => (prev === message ? null : prev)), 2600);
  }, []);

  const refreshHistory = useCallback(async () => {
    try {
      const res = await fetch("/api/history", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { history: ScanHistoryEntry[] };
      setHistory(data.history || []);
    } catch {
      // Ignore transient refresh error
    }
  }, []);

  useEffect(() => {
    void refreshHistory();
  }, [refreshHistory]);

  const handleScanComplete = useCallback(
    (result: ScanResult) => {
      setCurrentScan(result);
      setInspectorRoute(null);
      setInspectorFinding(null);
      setActiveTab("overview");
      void refreshHistory();
      showToast(`Scanned ${result.targetName} — ${result.stats.totalRoutes} routes analyzed`);
    },
    [refreshHistory, showToast]
  );

  const handleLoadHistoryScan = useCallback(
    async (id: string) => {
      try {
        const res = await fetch(`/api/history/${encodeURIComponent(id)}`, {
          cache: "no-store",
        });
        if (!res.ok) {
          showToast("Could not load saved scan.");
          return;
        }
        const scan = (await res.json()) as ScanResult;
        setCurrentScan(scan);
        setInspectorRoute(null);
        setInspectorFinding(null);
        setActiveTab("overview");
      } catch {
        showToast("Failed to load scan from history.");
      }
    },
    [showToast]
  );

  const handleDeleteHistoryScan = useCallback(
    async (id: string) => {
      try {
        const res = await fetch(`/api/history/${encodeURIComponent(id)}`, {
          method: "DELETE",
        });
        if (!res.ok) return;
        setHistory((prev) => prev.filter((item) => item.id !== id));
        if (currentScan?.id === id) {
          setCurrentScan(null);
          setActiveTab("history");
        }
        showToast("Deleted scan record.");
      } catch {
        showToast("Failed to delete scan record.");
      }
    },
    [currentScan?.id, showToast]
  );

  const handleExport = useCallback(
    async (format: "markdown" | "json" | "print") => {
      if (!currentScan) return;
      if (format === "print") {
        window.print();
        return;
      }
      try {
        const res = await fetch("/api/export", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            format,
            scanId: currentScan.id,
            scan: currentScan,
          }),
        });
        if (!res.ok) {
          showToast("Export failed.");
          return;
        }
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        const slug =
          currentScan.targetName
            .replace(/[^A-Za-z0-9_-]+/g, "-")
            .replace(/^-|-$/g, "")
            .toLowerCase() || "project";
        a.href = url;
        a.download =
          format === "markdown"
            ? `AUTHMAP_REPORT-${slug}.md`
            : `authmap-report-${slug}.json`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        showToast(
          format === "markdown" ? "Exported Markdown report." : "Exported JSON report."
        );
      } catch {
        showToast("Export failed.");
      }
    },
    [currentScan, showToast]
  );

  const handleSettingsUpdated = useCallback(
    (_settings: AuthMapSettings) => {
      showToast("Scanner settings saved.");
    },
    [showToast]
  );

  return (
    <div className="min-h-screen flex flex-col">
      <TopNav
        activeTab={activeTab}
        onSelectTab={(tab) => {
          setActiveTab(tab);
          setInspectorRoute(null);
          setInspectorFinding(null);
        }}
        currentScan={currentScan}
        history={history}
        onLoadHistoryScan={(id) => void handleLoadHistoryScan(id)}
        onNewScan={() => {
          setActiveTab("scan");
          setInspectorRoute(null);
          setInspectorFinding(null);
        }}
        onExport={(fmt) => void handleExport(fmt)}
      />

      <main className="flex-1 no-print">
        <AnimatePresence mode="wait">
          {activeTab === "scan" && (
            <motion.div
              key="view-scan"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
            >
              <NewScanView onScanComplete={handleScanComplete} />
            </motion.div>
          )}

          {activeTab !== "scan" && (
            <motion.div
              key={`view-${activeTab}`}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18 }}
              className="mx-auto max-w-[1440px] px-4 sm:px-6 py-6"
            >
              {activeTab === "overview" && currentScan && (
                <OverviewView
                  scan={currentScan}
                  onOpenFinding={(f) => {
                    setInspectorRoute(null);
                    setInspectorFinding(f);
                  }}
                  onNavigate={(tab) => setActiveTab(tab)}
                />
              )}

              {activeTab === "graph" && currentScan && (
                <AuthMapGraph
                  scan={currentScan}
                  onSelectRoute={(r) => {
                    setInspectorFinding(null);
                    setInspectorRoute(r);
                  }}
                />
              )}

              {activeTab === "findings" && currentScan && (
                <FindingsView scan={currentScan} />
              )}

              {activeTab === "routes" && currentScan && (
                <RoutesTableView
                  scan={currentScan}
                  onSelectRoute={(r) => {
                    setInspectorFinding(null);
                    setInspectorRoute(r);
                  }}
                />
              )}

              {activeTab === "history" && (
                <HistoryView
                  history={history}
                  activeScanId={currentScan?.id}
                  onOpenScan={(id) => void handleLoadHistoryScan(id)}
                  onDeleteScan={(id) => void handleDeleteHistoryScan(id)}
                  onStartNewScan={() => setActiveTab("scan")}
                />
              )}

              {activeTab === "settings" && (
                <SettingsView onSettingsUpdated={handleSettingsUpdated} />
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {/* Slide-over Route / Finding Fix Inspector */}
      <InspectorDrawer
        route={inspectorRoute}
        finding={inspectorFinding}
        allFindings={currentScan?.findings || []}
        onClose={() => {
          setInspectorRoute(null);
          setInspectorFinding(null);
        }}
      />

      {/* Dedicated Printable Report */}
      {currentScan && <PrintReport scan={currentScan} />}

      {/* Subtle Floating Toast */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16 }}
            className="fixed bottom-5 right-5 z-50 rounded-xl border border-[var(--border-subtle)] bg-slate-900 px-4 py-2.5 text-xs font-medium text-white shadow-xl dark:bg-zinc-100 dark:text-zinc-950 no-print"
          >
            {toast}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
