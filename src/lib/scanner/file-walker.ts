import fs from "node:fs/promises";
import path from "node:path";
import {
  BINARY_EXTENSIONS,
  CONFIG_FILENAMES,
  IGNORED_DIRS,
  JS_TS_EXTENSIONS,
  MAX_FILE_SIZE_BYTES,
  MAX_FILES_SCANNED,
  PYTHON_EXTENSIONS,
  normalizePosix,
} from "./constants";
import type { SourceFile } from "./types";

export interface WalkResult {
  files: SourceFile[];
  skippedFiles: number;
  warnings: string[];
}

function compilePattern(pattern: string): RegExp | null {
  const trimmed = pattern.trim();
  if (!trimmed) return null;
  const normalized = normalizePosix(trimmed).replace(/^\/+/, "");
  const escaped = normalized
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*\*/g, "___DOUBLE_STAR___")
    .replace(/\*/g, "[^/]*")
    .replace(/\?/g, "[^/]")
    .replace(/___DOUBLE_STAR___/g, ".*");
  try {
    return new RegExp(`(?:^|/)${escaped}(?:$|/)`, "i");
  } catch {
    return null;
  }
}

function isBinaryBuffer(buffer: Buffer): boolean {
  const sampleLen = Math.min(buffer.length, 4096);
  for (let i = 0; i < sampleLen; i++) {
    if (buffer[i] === 0) return true;
  }
  return false;
}

function shouldInspectFile(relPath: string, fileName: string, ext: string): boolean {
  if (JS_TS_EXTENSIONS.has(ext) || PYTHON_EXTENSIONS.has(ext)) {
    return true;
  }
  if (CONFIG_FILENAMES.has(fileName.toLowerCase())) {
    return true;
  }
  if (fileName.toLowerCase().endsWith(".env") || fileName.toLowerCase().endsWith(".env.local")) {
    return true;
  }
  // Ignore obvious lock/min/dts files
  if (relPath.endsWith(".min.js") || relPath.endsWith(".d.ts")) {
    return false;
  }
  return false;
}

export async function walkProjectFiles(
  rootDir: string,
  customIgnoredPatterns: string[] = []
): Promise<WalkResult> {
  const resolvedRoot = path.resolve(rootDir);
  const compiledIgnore = customIgnoredPatterns
    .map(compilePattern)
    .filter((re): re is RegExp => re !== null);

  const files: SourceFile[] = [];
  let skippedFiles = 0;
  const warnings: string[] = [];
  let hitLimit = false;

  const isIgnored = (relPosix: string, rawName: string): boolean => {
    if (IGNORED_DIRS.has(rawName)) return true;
    for (const pattern of compiledIgnore) {
      if (pattern.test(relPosix) || pattern.test(rawName)) {
        return true;
      }
    }
    return false;
  };

  async function recurse(currentDir: string): Promise<void> {
    if (hitLimit) return;
    let entries: import("node:fs").Dirent[];
    try {
      entries = await fs.readdir(currentDir, { withFileTypes: true });
    } catch (err) {
      warnings.push(
        `Could not read directory "${normalizePosix(path.relative(resolvedRoot, currentDir) || ".")}": ${
          err instanceof Error ? err.message : String(err)
        }`
      );
      return;
    }

    entries.sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      if (hitLimit) return;
      const fullPath = path.join(currentDir, entry.name);
      const relPosix = normalizePosix(path.relative(resolvedRoot, fullPath));

      if (entry.isSymbolicLink()) {
        skippedFiles += 1;
        continue;
      }

      if (entry.isDirectory()) {
        if (isIgnored(relPosix, entry.name)) {
          continue;
        }
        await recurse(fullPath);
        continue;
      }

      if (!entry.isFile()) {
        continue;
      }

      if (isIgnored(relPosix, entry.name)) {
        skippedFiles += 1;
        continue;
      }

      const ext = path.extname(entry.name).toLowerCase();
      if (BINARY_EXTENSIONS.has(ext) || relPosix.endsWith(".min.js") || relPosix.endsWith(".d.ts")) {
        skippedFiles += 1;
        continue;
      }

      if (!shouldInspectFile(relPosix, entry.name, ext)) {
        skippedFiles += 1;
        continue;
      }

      try {
        const stat = await fs.stat(fullPath);
        if (stat.size > MAX_FILE_SIZE_BYTES) {
          skippedFiles += 1;
          continue;
        }
        const buffer = await fs.readFile(fullPath);
        if (isBinaryBuffer(buffer)) {
          skippedFiles += 1;
          continue;
        }
        const content = buffer.toString("utf8");
        files.push({
          path: relPosix,
          absolutePath: fullPath,
          extension: ext,
          size: stat.size,
          content,
          lines: content.split(/\r?\n/),
        });

        if (files.length >= MAX_FILES_SCANNED) {
          hitLimit = true;
          warnings.push(
            `Reached maximum scan limit of ${MAX_FILES_SCANNED} source files; remaining files were skipped.`
          );
          return;
        }
      } catch {
        skippedFiles += 1;
      }
    }
  }

  await recurse(resolvedRoot);
  return { files, skippedFiles, warnings };
}
