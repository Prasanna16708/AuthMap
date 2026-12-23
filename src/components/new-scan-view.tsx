"use client";

import { useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  FolderOpen,
  FolderUp,
  GitBranch,
  KeyRound,
  Loader2,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Upload,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { ScanProgressEvent, ScanProgressStage, ScanResult } from "@/lib/scanner/types";

type SourceTab = "github" | "local" | "upload";

const PIPELINE_STEPS: Array<{ id: ScanProgressStage; label: string }> = [
  { id: "fetching", label: "Fetching files" },
  { id: "frameworks", label: "Detecting frameworks" },
  { id: "parsing", label: "Parsing AST" },
  { id: "auditing", label: "Auditing routes" },
  { id: "building", label: "Building AuthMap" },
];

export function NewScanView({
  onScanComplete,
}: {
  onScanComplete: (result: ScanResult) => void;
}) {
  const [sourceTab, setSourceTab] = useState<SourceTab>("github");
  const [githubUrl, setGithubUrl] = useState("");
  const [githubToken, setGithubToken] = useState("");
  const [showTokenField, setShowTokenField] = useState(false);
  const [localPath, setLocalPath] = useState("");
  const [selectedZip, setSelectedZip] = useState<File | null>(null);
  const [selectedFolderFiles, setSelectedFolderFiles] = useState<File[]>([]);
  const [isDragging, setIsDragging] = useState(false);

  const [scanning, setScanning] = useState(false);
  const [progressEvent, setProgressEvent] = useState<ScanProgressEvent | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const zipInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  const consumeNdjsonStream = async (response: Response) => {
    if (!response.ok) {
      const errData = (await response.json().catch(() => null)) as { error?: string } | null;
      throw new Error(errData?.error || `Scan request failed (${response.status}).`);
    }

    const contentType = response.headers.get("content-type") || "";
    if (!contentType.includes("application/x-ndjson") || !response.body) {
      const data = (await response.json()) as ScanResult;
      onScanComplete(data);
      return;
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let finished = false;

    const processLine = (line: string) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      const event = JSON.parse(trimmed) as ScanProgressEvent;
      setProgressEvent(event);

      if (event.stage === "error") {
        throw new Error(event.error || "Scan failed.");
      }
      if (event.stage === "complete" && event.result) {
        finished = true;
        onScanComplete(event.result);
      }
    };

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";

      for (const line of lines) {
        processLine(line);
        if (finished) return;
      }
    }

    if (buffer.trim() && !finished) {
      processLine(buffer);
    }
    if (!finished) {
      throw new Error("Scan stream ended unexpectedly before completing. Please try again.");
    }
  };

  const runJsonScan = async (payload: Record<string, unknown>) => {
    setErrorMsg(null);
    setScanning(true);
    setProgressEvent({
      stage: "fetching",
      message: "Connecting to AuthMap analysis engine...",
      progress: 6,
    });

    try {
      const response = await fetch("/api/scan?stream=1", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/x-ndjson",
        },
        body: JSON.stringify({ ...payload, stream: true }),
      });
      await consumeNdjsonStream(response);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Unable to complete scan.");
      setProgressEvent(null);
    } finally {
      setScanning(false);
    }
  };

  const runUploadScan = async () => {
    setErrorMsg(null);
    if (!selectedZip && selectedFolderFiles.length === 0) {
      setErrorMsg("Select a .zip archive or choose a project folder first.");
      return;
    }

    setScanning(true);
    setProgressEvent({
      stage: "fetching",
      message: selectedZip ? "Uploading ZIP archive..." : `Uploading ${selectedFolderFiles.length} project files...`,
      progress: 8,
    });

    try {
      const formData = new FormData();
      formData.append("stream", "true");

      if (selectedZip) {
        formData.append("mode", "zip");
        formData.append("file", selectedZip);
      } else {
        formData.append("mode", "folder-upload");
        const firstRel = (selectedFolderFiles[0] as File & { webkitRelativePath?: string }).webkitRelativePath || "";
        const projectName = firstRel.includes("/") ? firstRel.split("/")[0] : "uploaded-folder";
        formData.append("projectName", projectName);

        // Filter obvious heavy dirs client-side to keep browser upload snappy
        const filtered = selectedFolderFiles.filter((f) => {
          const rel = ((f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name).replace(/\\/g, "/");
          return !/(?:^|\/)(?:node_modules|\.git|\.next|dist|build|coverage|venv|\.venv|__pycache__)(?:\/|$)/.test(rel);
        });
        if (filtered.length === 0) {
          throw new Error("No scannable source files found in the selected folder.");
        }
        for (const f of filtered) {
          const rel = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
          formData.append("files", f);
          formData.append("relativePaths", rel);
        }
      }

      const response = await fetch("/api/scan?stream=1", {
        method: "POST",
        headers: { Accept: "application/x-ndjson" },
        body: formData,
      });
      await consumeNdjsonStream(response);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Upload scan failed.");
      setProgressEvent(null);
    } finally {
      setScanning(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (scanning) return;

    if (sourceTab === "github") {
      if (!githubUrl.trim()) {
        setErrorMsg("Enter a GitHub URL such as https://github.com/owner/repo");
        return;
      }
      void runJsonScan({
        mode: "github",
        url: githubUrl.trim(),
        token: githubToken.trim() || undefined,
      });
      return;
    }

    if (sourceTab === "local") {
      if (!localPath.trim()) {
        setErrorMsg("Enter an absolute local directory path on this computer.");
        return;
      }
      void runJsonScan({
        mode: "local",
        path: localPath.trim(),
      });
      return;
    }

    void runUploadScan();
  };

  const activeStageIndex = progressEvent
    ? PIPELINE_STEPS.findIndex((s) => s.id === progressEvent.stage)
    : -1;

  return (
    <div className="relative min-h-[calc(100vh-112px)] flex flex-col items-center justify-center px-4 py-12 surface-grid">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, ease: "easeOut" }}
        className="w-full max-w-2xl"
      >
        {/* Hero copy */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1 text-[11px] font-medium text-[var(--text-secondary)] shadow-xs mb-4">
            <Lock className="h-3 w-3 text-emerald-500" />
            100% local · Deterministic AST analysis · Zero API keys
          </div>
          <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-[var(--text-primary)]">
            Map every route. Find every gap.
          </h1>
          <p className="mt-2.5 text-sm sm:text-[15px] text-[var(--text-muted)] max-w-lg mx-auto">
            Scan any GitHub repository, local folder, or project archive to visualize authentication layers and get exact, framework-aware code fixes.
          </p>
        </div>

        {/* Main Command Card */}
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[0_12px_40px_-12px_rgba(0,0,0,0.08)] dark:shadow-[0_12px_40px_-12px_rgba(0,0,0,0.5)] overflow-hidden">
          {/* Mode Tabs */}
          <div className="grid grid-cols-3 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 p-1.5 gap-1">
            {(
              [
                { id: "github", label: "GitHub Repo", icon: GitBranch },
                { id: "local", label: "Local Folder", icon: FolderOpen },
                { id: "upload", label: "Upload ZIP / Folder", icon: Upload },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = sourceTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  disabled={scanning}
                  onClick={() => {
                    setSourceTab(tab.id);
                    setErrorMsg(null);
                  }}
                  className={cn(
                    "relative flex items-center justify-center gap-2 rounded-lg py-2 px-2 text-xs sm:text-[13px] font-medium transition-colors cursor-pointer",
                    active
                      ? "text-[var(--text-primary)]"
                      : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  )}
                >
                  {active && (
                    <motion.div
                      layoutId="scan-source-pill"
                      transition={{ type: "spring", stiffness: 450, damping: 34 }}
                      className="absolute inset-0 rounded-lg bg-[var(--bg-surface)] shadow-xs ring-1 ring-[var(--border-subtle)]"
                    />
                  )}
                  <Icon className="relative z-10 h-3.5 w-3.5 shrink-0" />
                  <span className="relative z-10 truncate">{tab.label}</span>
                </button>
              );
            })}
          </div>

          <form onSubmit={handleSubmit} className="p-6">
            <AnimatePresence mode="wait">
              {sourceTab === "github" && (
                <motion.div
                  key="github"
                  initial={{ opacity: 0, x: -6 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 6 }}
                  transition={{ duration: 0.16 }}
                  className="space-y-4"
                >
                  <div>
                    <label
                      htmlFor="github-url"
                      className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5"
                    >
                      GitHub repository URL
                    </label>
                    <input
                      id="github-url"
                      type="text"
                      value={githubUrl}
                      onChange={(e) => setGithubUrl(e.target.value)}
                      disabled={scanning}
                      placeholder="https://github.com/owner/repo, owner/repo, or git@github.com:owner/repo.git"
                      className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)]/70 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 transition-all"
                    />
                    <p className="mt-1.5 text-[11px] text-[var(--text-muted)]">
                      Uses GitHub archive CDN first (no 60/hr REST rate limit) with API fallback — no <code className="font-mono">git</code> CLI required. Supports URLs, <code className="font-mono">owner/repo</code>, SSH, branches, and monorepo subpaths.
                    </p>
                  </div>

                  <div>
                    <button
                      type="button"
                      onClick={() => setShowTokenField((v) => !v)}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      {showTokenField ? "Hide" : "Add"} optional GitHub token (private repos / higher rate limit)
                    </button>
                    <AnimatePresence>
                      {showTokenField && (
                        <motion.div
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: "auto" }}
                          exit={{ opacity: 0, height: 0 }}
                          className="overflow-hidden"
                        >
                          <input
                            type="password"
                            value={githubToken}
                            onChange={(e) => setGithubToken(e.target.value)}
                            disabled={scanning}
                            placeholder="ghp_... (sent only for this request, never stored)"
                            className="mt-2 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2 text-xs font-mono text-[var(--text-primary)] placeholder:text-[var(--text-muted)]/70 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                          />
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                </motion.div>
              )}

              {sourceTab === "local" && (
                <motion.div
                  key="local"
                  initial={{ opacity: 0, x: -6 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 6 }}
                  transition={{ duration: 0.16 }}
                  className="space-y-2"
                >
                  <label
                    htmlFor="local-path"
                    className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5"
                  >
                    Absolute local folder path
                  </label>
                  <input
                    id="local-path"
                    type="text"
                    value={localPath}
                    onChange={(e) => setLocalPath(e.target.value)}
                    disabled={scanning}
                    placeholder="C:\projects\my-api  or  /Users/dev/my-api"
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm font-mono text-[var(--text-primary)] placeholder:text-[var(--text-muted)]/70 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 transition-all"
                  />
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Automatically skips <code className="font-mono">node_modules</code>, <code className="font-mono">.git</code>, <code className="font-mono">.next</code>, <code className="font-mono">dist</code>, <code className="font-mono">venv</code>, <code className="font-mono">__pycache__</code>, and binary files. Your folder is never modified.
                  </p>
                </motion.div>
              )}

              {sourceTab === "upload" && (
                <motion.div
                  key="upload"
                  initial={{ opacity: 0, x: -6 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 6 }}
                  transition={{ duration: 0.16 }}
                  className="space-y-3"
                >
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDragging(true);
                    }}
                    onDragLeave={() => setIsDragging(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setIsDragging(false);
                      const file = e.dataTransfer.files?.[0];
                      if (file) {
                        if (!file.name.toLowerCase().endsWith(".zip")) {
                          setErrorMsg("Please drop a .zip archive or use the folder picker button below.");
                          return;
                        }
                        setSelectedFolderFiles([]);
                        setSelectedZip(file);
                        setErrorMsg(null);
                      }
                    }}
                    className={cn(
                      "rounded-xl border-2 border-dashed p-6 text-center transition-all",
                      isDragging
                        ? "border-blue-500 bg-blue-500/5"
                        : "border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60 hover:border-[var(--border-strong)]"
                    )}
                  >
                    <Upload className="h-6 w-6 mx-auto text-[var(--text-muted)] mb-2" />
                    <div className="text-sm font-medium text-[var(--text-primary)]">
                      {selectedZip
                        ? selectedZip.name
                        : selectedFolderFiles.length > 0
                          ? `${selectedFolderFiles.length} files selected from folder`
                          : "Drop a project .zip here"}
                    </div>
                    <p className="mt-1 text-xs text-[var(--text-muted)]">
                      {selectedZip
                        ? `${(selectedZip.size / 1024 / 1024).toFixed(2)} MB archive ready to scan`
                        : "or choose a ZIP archive or local folder from your browser"}
                    </p>
                    <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        disabled={scanning}
                        onClick={() => zipInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        Select .zip file
                      </button>
                      <button
                        type="button"
                        disabled={scanning}
                        onClick={() => folderInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer"
                      >
                        <FolderUp className="h-3.5 w-3.5" />
                        Select folder
                      </button>
                    </div>
                    <input
                      ref={zipInputRef}
                      type="file"
                      accept=".zip,application/zip"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          setSelectedFolderFiles([]);
                          setSelectedZip(file);
                          setErrorMsg(null);
                        }
                      }}
                    />
                    <input
                      ref={folderInputRef}
                      type="file"
                      multiple
                      webkitdirectory=""
                      className="hidden"
                      onChange={(e) => {
                        const list = Array.from(e.target.files || []);
                        if (list.length > 0) {
                          setSelectedZip(null);
                          setSelectedFolderFiles(list);
                          setErrorMsg(null);
                        }
                      }}
                    />
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Inline error banner */}
            <AnimatePresence>
              {errorMsg && (
                <motion.div
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  className="mt-4 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300"
                >
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Live Progress Stepper */}
            <AnimatePresence>
              {scanning && progressEvent && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  className="overflow-hidden"
                >
                  <div className="mt-5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4">
                    <div className="flex items-center justify-between text-xs mb-2">
                      <span className="font-medium text-[var(--text-primary)] flex items-center gap-2">
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-500" />
                        {progressEvent.message}
                      </span>
                      <span className="font-mono text-[var(--text-muted)] tabular-nums">
                        {progressEvent.progress}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-[var(--bg-elevated)] overflow-hidden">
                      <motion.div
                        className="h-full rounded-full bg-blue-600 dark:bg-blue-500"
                        initial={{ width: "4%" }}
                        animate={{ width: `${progressEvent.progress}%` }}
                        transition={{ duration: 0.25 }}
                      />
                    </div>
                    <div className="mt-3 grid grid-cols-5 gap-1.5">
                      {PIPELINE_STEPS.map((step, idx) => {
                        const done = activeStageIndex > idx || progressEvent.stage === "complete";
                        const current = activeStageIndex === idx;
                        return (
                          <div key={step.id} className="flex items-center gap-1 text-[10px]">
                            {done ? (
                              <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-500" />
                            ) : (
                              <span
                                className={cn(
                                  "h-2 w-2 rounded-full shrink-0",
                                  current ? "bg-blue-500 animate-pulse" : "bg-[var(--border-strong)]"
                                )}
                              />
                            )}
                            <span
                              className={cn(
                                "truncate",
                                done || current
                                  ? "text-[var(--text-primary)] font-medium"
                                  : "text-[var(--text-muted)]"
                              )}
                            >
                              {step.label}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <button
              type="submit"
              disabled={scanning}
              className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition-all hover:bg-slate-800 disabled:opacity-60 disabled:cursor-not-allowed dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white cursor-pointer"
            >
              {scanning ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Analyzing codebase...
                </>
              ) : (
                <>
                  Start Security Scan
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </form>
        </div>

        {/* Real Sample Repos Verification Strip */}
        <div className="mt-5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/80 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
            <Sparkles className="h-3.5 w-3.5 text-blue-500 shrink-0" />
            <span>
              <strong className="font-medium text-[var(--text-secondary)]">Try on real disk repos:</strong>{" "}
              Runs the exact AST scanner on <code className="font-mono text-[11px]">/sample-repos/</code>
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={scanning}
              onClick={() => void runJsonScan({ mode: "sample", sampleId: "vulnerable-shop-api" })}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100 transition-colors dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300 dark:hover:bg-rose-500/20 disabled:opacity-50 cursor-pointer"
            >
              <ShieldAlert className="h-3.5 w-3.5" />
              Scan Vulnerable Shop API
            </button>
            <button
              type="button"
              disabled={scanning}
              onClick={() => void runJsonScan({ mode: "sample", sampleId: "hardened-shop-api" })}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-100 transition-colors dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300 dark:hover:bg-emerald-500/20 disabled:opacity-50 cursor-pointer"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              Scan Hardened Shop API
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
