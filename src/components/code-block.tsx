"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { cn } from "@/lib/utils";

interface Token {
  text: string;
  kind: "plain" | "comment" | "string" | "keyword" | "number" | "fn";
}

const JS_KEYWORDS = new Set([
  "import", "from", "export", "default", "const", "let", "var", "async", "await",
  "function", "return", "if", "else", "for", "while", "try", "catch", "throw",
  "new", "type", "interface", "true", "false", "null", "undefined", "class",
  "extends", "implements", "typeof", "as", "in", "of",
]);

const PY_KEYWORDS = new Set([
  "import", "from", "def", "async", "await", "return", "if", "elif", "else",
  "for", "while", "try", "except", "raise", "class", "True", "False", "None",
  "not", "and", "or", "in", "is", "with", "as", "pass",
]);

function tokenizeLine(line: string, language: "typescript" | "python"): Token[] {
  const keywords = language === "python" ? PY_KEYWORDS : JS_KEYWORDS;
  const tokens: Token[] = [];
  let i = 0;

  while (i < line.length) {
    // Comments
    if (
      (language === "python" && line[i] === "#") ||
      (language === "typescript" && line[i] === "/" && line[i + 1] === "/")
    ) {
      tokens.push({ text: line.slice(i), kind: "comment" });
      break;
    }

    // Strings
    if (line[i] === '"' || line[i] === "'" || line[i] === "`") {
      const quote = line[i];
      let j = i + 1;
      while (j < line.length) {
        if (line[j] === "\\" && j + 1 < line.length) {
          j += 2;
          continue;
        }
        if (line[j] === quote) {
          j += 1;
          break;
        }
        j += 1;
      }
      tokens.push({ text: line.slice(i, j), kind: "string" });
      i = j;
      continue;
    }

    // Numbers
    if (/[0-9]/.test(line[i]) && (i === 0 || !/[A-Za-z0-9_$]/.test(line[i - 1]))) {
      let j = i + 1;
      while (j < line.length && /[0-9._]/.test(line[j])) j += 1;
      tokens.push({ text: line.slice(i, j), kind: "number" });
      i = j;
      continue;
    }

    // Identifiers & keywords
    if (/[A-Za-z_@$]/.test(line[i])) {
      let j = i + 1;
      while (j < line.length && /[A-Za-z0-9_$]/.test(line[j])) j += 1;
      const word = line.slice(i, j);
      if (keywords.has(word) || (language === "python" && word.startsWith("@"))) {
        tokens.push({ text: word, kind: "keyword" });
      } else if (line[j] === "(") {
        tokens.push({ text: word, kind: "fn" });
      } else {
        tokens.push({ text: word, kind: "plain" });
      }
      i = j;
      continue;
    }

    tokens.push({ text: line[i], kind: "plain" });
    i += 1;
  }

  return tokens;
}

function tokenClass(kind: Token["kind"]): string {
  switch (kind) {
    case "comment":
      return "text-slate-400 italic dark:text-zinc-500";
    case "string":
      return "text-emerald-700 dark:text-emerald-400";
    case "keyword":
      return "text-violet-700 font-medium dark:text-violet-400";
    case "number":
      return "text-amber-700 dark:text-amber-400";
    case "fn":
      return "text-blue-700 dark:text-sky-300";
    default:
      return "text-slate-800 dark:text-zinc-200";
  }
}

export function CodeBlock({
  code,
  language = "typescript",
  startLine = 1,
  highlightLine,
  title,
  tone = "neutral",
  showCopy = true,
  copyLabel = "Copy",
  maxHeightClass = "max-h-[360px]",
}: {
  code: string;
  language?: "typescript" | "python";
  startLine?: number;
  highlightLine?: number;
  title?: string;
  tone?: "neutral" | "danger" | "success";
  showCopy?: boolean;
  copyLabel?: string;
  maxHeightClass?: string;
}) {
  const [copied, setCopied] = useState(false);
  const lines = code.split("\n");

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard fallback ignored gracefully
    }
  };

  return (
    <div
      className={cn(
        "rounded-xl border overflow-hidden bg-[var(--bg-code)]",
        tone === "danger" && "border-rose-200 dark:border-rose-500/30",
        tone === "success" && "border-emerald-200 dark:border-emerald-500/30",
        tone === "neutral" && "border-[var(--border-subtle)]"
      )}
    >
      {(title || showCopy) && (
        <div
          className={cn(
            "flex items-center justify-between px-3 py-2 border-b text-xs",
            tone === "danger" &&
              "bg-rose-50/70 border-rose-200 text-rose-700 dark:bg-rose-500/10 dark:border-rose-500/20 dark:text-rose-300",
            tone === "success" &&
              "bg-emerald-50/70 border-emerald-200 text-emerald-700 dark:bg-emerald-500/10 dark:border-emerald-500/20 dark:text-emerald-300",
            tone === "neutral" &&
              "bg-[var(--bg-elevated)] border-[var(--border-subtle)] text-[var(--text-muted)]"
          )}
        >
          <span className="font-mono truncate">{title || language}</span>
          {showCopy && (
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors bg-[var(--bg-surface)] text-[var(--text-secondary)] ring-1 ring-inset ring-[var(--border-subtle)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-canvas)] cursor-pointer no-print"
            >
              {copied ? (
                <>
                  <Check className="h-3 w-3 text-emerald-500" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" />
                  {copyLabel}
                </>
              )}
            </button>
          )}
        </div>
      )}
      <div className={cn("overflow-auto font-mono text-[12px] leading-6", maxHeightClass)}>
        <pre className="py-2.5 min-w-fit">
          {lines.map((line, idx) => {
            const lineNum = startLine + idx;
            const isHighlighted = highlightLine !== undefined && lineNum === highlightLine;
            const tokens = tokenizeLine(line, language);
            return (
              <div
                key={`${lineNum}-${idx}`}
                className={cn(
                  "flex px-3",
                  isHighlighted &&
                    "bg-rose-100/80 dark:bg-rose-500/15 border-l-2 border-rose-500 pl-[10px]"
                )}
              >
                <span className="select-none w-9 shrink-0 pr-3 text-right text-[11px] text-slate-400 dark:text-zinc-600 tabular-nums">
                  {lineNum}
                </span>
                <span className="whitespace-pre flex-1">
                  {tokens.length === 0 ? " " : tokens.map((tok, ti) => (
                    <span key={ti} className={tokenClass(tok.kind)}>
                      {tok.text}
                    </span>
                  ))}
                </span>
              </div>
            );
          })}
        </pre>
      </div>
    </div>
  );
}
