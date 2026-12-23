"use client";

import { useEffect, useState } from "react";
import { Check, FolderX, KeyRound, Plus, Save, X } from "lucide-react";
import type { AuthMapSettings } from "@/lib/scanner/types";

export function SettingsView({
  onSettingsUpdated,
}: {
  onSettingsUpdated: (settings: AuthMapSettings) => void;
}) {
  const [recognizers, setRecognizers] = useState<string[]>([]);
  const [ignoredPatterns, setIgnoredPatterns] = useState<string[]>([]);
  const [newRecognizer, setNewRecognizer] = useState("");
  const [newIgnore, setNewIgnore] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedToast, setSavedToast] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/settings")
      .then((res) => res.json())
      .then((data: AuthMapSettings) => {
        if (!active) return;
        setRecognizers(data.customAuthRecognizers || []);
        setIgnoredPatterns(data.ignoredPatterns || []);
      })
      .catch(() => {
        if (active) setError("Could not load settings.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const persist = async (nextRecognizers: string[], nextIgnored: string[]) => {
    setSaving(true);
    setError(null);
    setSavedToast(false);
    try {
      const res = await fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customAuthRecognizers: nextRecognizers,
          ignoredPatterns: nextIgnored,
        }),
      });
      if (!res.ok) {
        const d = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(d?.error || "Failed to save settings.");
      }
      const saved = (await res.json()) as AuthMapSettings;
      setRecognizers(saved.customAuthRecognizers);
      setIgnoredPatterns(saved.ignoredPatterns);
      onSettingsUpdated(saved);
      setSavedToast(true);
      setTimeout(() => setSavedToast(false), 2000);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save settings.");
    } finally {
      setSaving(false);
    }
  };

  const addRecognizer = () => {
    const val = newRecognizer.trim();
    if (!val) return;
    if (!recognizers.includes(val)) {
      const next = [...recognizers, val];
      setRecognizers(next);
      setNewRecognizer("");
    } else {
      setNewRecognizer("");
    }
  };

  const addIgnore = () => {
    const val = newIgnore.trim();
    if (!val) return;
    if (!ignoredPatterns.includes(val)) {
      const next = [...ignoredPatterns, val];
      setIgnoredPatterns(next);
      setNewIgnore("");
    } else {
      setNewIgnore("");
    }
  };

  if (loading) {
    return (
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 text-sm text-[var(--text-muted)]">
        Loading scanner settings...
      </div>
    );
  }

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-[var(--text-primary)]">
          Scanner Settings
        </h1>
        <p className="mt-1 text-xs text-[var(--text-muted)]">
          Persisted locally in <code className="font-mono">.authmap-data/settings.json</code> and applied automatically on your next scan.
        </p>
      </div>

      {/* Custom Auth Recognizers */}
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 shadow-xs space-y-4">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400">
            <KeyRound className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Custom Auth Recognizers
            </h2>
            <p className="mt-0.5 text-xs text-[var(--text-muted)] leading-relaxed">
              Add your organization&apos;s custom middleware, HOC wrapper, or FastAPI dependency names (e.g.{" "}
              <code className="font-mono">verifyCompanyJwt</code>,{" "}
              <code className="font-mono">requireTenantSession</code>). Routes guarded by them won&apos;t be falsely flagged for missing auth.
            </p>
          </div>
        </div>

        <div className="flex gap-2">
          <input
            type="text"
            value={newRecognizer}
            onChange={(e) => setNewRecognizer(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addRecognizer();
              }
            }}
            placeholder="e.g. verifyCompanyJwt"
            className="flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2 text-xs font-mono text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-blue-500/25 focus:border-blue-500"
          />
          <button
            type="button"
            onClick={addRecognizer}
            className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--border-subtle)] transition-colors cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Add
          </button>
        </div>

        {recognizers.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)] italic">
            No custom auth recognizers configured. Built-in recognizers remain active.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {recognizers.map((item) => (
              <span
                key={item}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-mono text-xs text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/12 dark:text-emerald-300"
              >
                {item}
                <button
                  type="button"
                  onClick={() => setRecognizers((prev) => prev.filter((x) => x !== item))}
                  aria-label={`Remove ${item}`}
                  className="hover:text-rose-500 cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Custom Ignored Patterns */}
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 shadow-xs space-y-4">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400">
            <FolderX className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Ignored Paths &amp; Patterns
            </h2>
            <p className="mt-0.5 text-xs text-[var(--text-muted)] leading-relaxed">
              Exclude legacy folders, test fixtures, or generated code (e.g.{" "}
              <code className="font-mono">tests/**</code>,{" "}
              <code className="font-mono">legacy-api</code>,{" "}
              <code className="font-mono">*.stories.tsx</code>). Standard dirs like <code className="font-mono">node_modules</code> and <code className="font-mono">.git</code> are always skipped.
            </p>
          </div>
        </div>

        <div className="flex gap-2">
          <input
            type="text"
            value={newIgnore}
            onChange={(e) => setNewIgnore(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addIgnore();
              }
            }}
            placeholder="e.g. tests/** or scripts"
            className="flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2 text-xs font-mono text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-blue-500/25 focus:border-blue-500"
          />
          <button
            type="button"
            onClick={addIgnore}
            className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--border-subtle)] transition-colors cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Add
          </button>
        </div>

        {ignoredPatterns.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)] italic">
            No custom ignore patterns configured.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {ignoredPatterns.map((item) => (
              <span
                key={item}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 font-mono text-xs text-[var(--text-primary)]"
              >
                {item}
                <button
                  type="button"
                  onClick={() => setIgnoredPatterns((prev) => prev.filter((x) => x !== item))}
                  aria-label={`Remove ${item}`}
                  className="hover:text-rose-500 cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
          {error}
        </div>
      )}

      <div className="flex items-center gap-3">
        <button
          type="button"
          disabled={saving}
          onClick={() => void persist(recognizers, ignoredPatterns)}
          className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white transition-colors disabled:opacity-60 cursor-pointer"
        >
          {savedToast ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-400" />
              Saved Settings
            </>
          ) : (
            <>
              <Save className="h-3.5 w-3.5" />
              {saving ? "Saving..." : "Save Settings"}
            </>
          )}
        </button>
        {savedToast && (
          <span className="text-xs text-emerald-600 dark:text-emerald-400">
            Changes will apply on your next scan.
          </span>
        )}
      </div>
    </div>
  );
}
