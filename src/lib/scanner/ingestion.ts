import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import AdmZip from "adm-zip";
import {
  BINARY_EXTENSIONS,
  IGNORED_DIRS,
  MAX_EXTRACTED_SIZE_BYTES,
  MAX_FILE_SIZE_BYTES,
  MAX_ZIP_SIZE_BYTES,
  normalizePosix,
} from "./constants";
import type { ScanSourceType } from "./types";

export interface PreparedWorkspace {
  rootDir: string;
  targetName: string;
  targetKey: string;
  sourceType: ScanSourceType;
  sourceDisplay: string;
  branch?: string;
  cleanup: () => Promise<void>;
}

const SAMPLE_REPO_ALLOWLIST = new Set(["vulnerable-shop-api", "hardened-shop-api"]);

interface ParsedGitHubTarget {
  owner: string;
  repo: string;
  branch?: string;
  subpath?: string;
  refSegments?: string[];
}

function normalizeGitHubInput(rawUrl: string): string {
  let trimmed = rawUrl.trim().replace(/^["']|["']$/g, "");
  if (!trimmed) {
    throw new Error("Please enter a GitHub repository URL.");
  }

  // SSH format: git@github.com:owner/repo.git
  const sshMatch = trimmed.match(/^git@github\.com:([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/i);
  if (sshMatch) {
    return `https://github.com/${sshMatch[1]}/${sshMatch[2]}`;
  }

  // Shorthand format: owner/repo
  const shorthandMatch = trimmed.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/);
  if (shorthandMatch && !trimmed.includes("://") && !shorthandMatch[1].includes(".")) {
    return `https://github.com/${shorthandMatch[1]}/${shorthandMatch[2]}`;
  }

  // Missing scheme: github.com/owner/repo or www.github.com/owner/repo
  if (/^(?:www\.)?github\.com\//i.test(trimmed)) {
    return `https://${trimmed}`;
  }

  return trimmed;
}

function parseGitHubTarget(rawUrl: string): ParsedGitHubTarget {
  const normalized = normalizeGitHubInput(rawUrl);

  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    throw new Error(
      "Invalid GitHub URL format. Examples: https://github.com/owner/repo, owner/repo, or git@github.com:owner/repo.git"
    );
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("Only https://github.com URLs are supported.");
  }

  if (parsed.hostname.toLowerCase() !== "github.com" && parsed.hostname.toLowerCase() !== "www.github.com") {
    throw new Error("Only github.com repository URLs are supported for remote scans.");
  }

  const parts = parsed.pathname
    .split("/")
    .map((p) => p.trim())
    .filter(Boolean);

  if (parts.length < 2) {
    throw new Error("Please provide both owner and repository name (e.g. https://github.com/owner/repo).");
  }

  const owner = parts[0];
  const repo = parts[1].replace(/\.git$/i, "");

  if (!/^[A-Za-z0-9_.-]+$/.test(owner) || !/^[A-Za-z0-9_.-]+$/.test(repo)) {
    throw new Error("Repository owner or name contains unsupported characters.");
  }

  let branch: string | undefined;
  let subpath: string | undefined;
  let refSegments: string[] | undefined;

  if ((parts[2] === "tree" || parts[2] === "blob") && parts[3]) {
    const tail = parts.slice(3).map(decodeURIComponent);
    refSegments = parts[2] === "tree" ? tail : undefined;
    branch = tail[0];
    if (parts[2] === "tree" && tail.length > 1) {
      subpath = tail.slice(1).join("/");
    }
  }

  return { owner, repo, branch, subpath, refSegments };
}

export function parseGitHubUrl(rawUrl: string): {
  owner: string;
  repo: string;
  branch?: string;
  subpath?: string;
} {
  const { owner, repo, branch, subpath } = parseGitHubTarget(rawUrl);
  return { owner, repo, branch, subpath };
}

function assertSafeExtractPath(baseDir: string, entryName: string): string {
  const normalizedEntry = normalizePosix(entryName).replace(/^\/+/, "");
  if (
    !normalizedEntry ||
    normalizedEntry.includes("\0") ||
    /^[A-Za-z]:/.test(normalizedEntry) ||
    normalizedEntry.split("/").some((seg) => seg === "..")
  ) {
    throw new Error(`Unsafe path detected inside archive: "${entryName}"`);
  }

  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, normalizedEntry);
  const baseWithSep = resolvedBase.endsWith(path.sep) ? resolvedBase : `${resolvedBase}${path.sep}`;

  if (resolvedTarget !== resolvedBase && !resolvedTarget.startsWith(baseWithSep)) {
    throw new Error(`Archive entry escapes target workspace: "${entryName}"`);
  }
  return resolvedTarget;
}

function shouldSkipArchiveEntry(entryName: string, uncompressedSize: number): boolean {
  const norm = normalizePosix(entryName);
  const segments = norm.split("/").filter(Boolean);
  if (segments.length === 0) return true;

  // Skip ignored heavy directories inside archive (keep top-level wrapper folder name safe)
  const checkSegments = segments.length > 1 ? segments.slice(1) : segments;
  if (checkSegments.slice(0, -1).some((seg) => IGNORED_DIRS.has(seg))) {
    return true;
  }

  const fileName = checkSegments[checkSegments.length - 1];
  const ext = path.extname(fileName).toLowerCase();
  if (BINARY_EXTENSIONS.has(ext) || fileName.endsWith(".min.js") || fileName.endsWith(".d.ts")) {
    return true;
  }

  if (uncompressedSize > MAX_FILE_SIZE_BYTES) {
    return true;
  }

  return false;
}

function hasWindowsInvalidChars(relPosix: string): boolean {
  return /[<>:"|?*]/.test(relPosix);
}

function isZipBuffer(buffer: Buffer): boolean {
  if (buffer.length < 4) return false;
  // Standard ZIP signatures: PK\x03\x04 (local), PK\x05\x06 (empty), PK\x07\x08 (spanned)
  return (
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    ((buffer[2] === 0x03 && buffer[3] === 0x04) ||
      (buffer[2] === 0x05 && buffer[3] === 0x06) ||
      (buffer[2] === 0x07 && buffer[3] === 0x08))
  );
}

function formatFetchError(err: unknown, context: string): Error {
  if (err instanceof Error) {
    if (err.name === "TimeoutError" || err.name === "AbortError") {
      return new Error(
        `Timed out while ${context}. The repository may be very large or the network is slow — try scanning a subpath (e.g. /tree/main/src) or uploading a ZIP.`
      );
    }
    const cause = (err as Error & { cause?: { code?: string; message?: string } }).cause;
    if (cause?.code || cause?.message) {
      return new Error(
        `Network error while ${context}: ${cause.message || err.message}${cause.code ? ` (${cause.code})` : ""}.`
      );
    }
    return err;
  }
  return new Error(`Failed while ${context}: ${String(err)}`);
}

async function fetchWithSafeRedirects(
  initialUrl: string,
  headers: Record<string, string>,
  timeoutMs: number
): Promise<Response> {
  let currentUrl = initialUrl;
  const initialHost = new URL(initialUrl).hostname.toLowerCase();

  for (let hop = 0; hop < 6; hop++) {
    const currentHost = new URL(currentUrl).hostname.toLowerCase();
    const requestHeaders: Record<string, string> = { ...headers };
    // Never leak GitHub PAT to a different origin (signed redirect URLs carry their own token)
    if (currentHost !== initialHost && requestHeaders.Authorization) {
      delete requestHeaders.Authorization;
    }

    const res = await fetch(currentUrl, {
      headers: requestHeaders,
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      if (!location) {
        return res;
      }
      currentUrl = new URL(location, currentUrl).toString();
      continue;
    }

    return res;
  }

  throw new Error("Too many redirects while downloading repository archive from GitHub.");
}

export async function extractZipSafely(
  zipBuffer: Buffer,
  destDir: string,
  options?: { stripSingleTopFolder?: boolean; skipNonSource?: boolean }
): Promise<string> {
  if (zipBuffer.length > MAX_ZIP_SIZE_BYTES) {
    throw new Error(
      `Archive exceeds maximum allowed size of ${Math.round(MAX_ZIP_SIZE_BYTES / (1024 * 1024))} MB.`
    );
  }

  if (!isZipBuffer(zipBuffer)) {
    throw new Error(
      "The uploaded or downloaded file is not a valid ZIP archive (GitHub may have returned an HTML or error response)."
    );
  }

  let zip: AdmZip;
  try {
    zip = new AdmZip(zipBuffer);
  } catch {
    throw new Error("The uploaded or downloaded file is not a valid ZIP archive.");
  }

  const entries = zip.getEntries();
  if (entries.length === 0) {
    throw new Error("ZIP archive is empty.");
  }

  let totalBytes = 0;
  let writtenFiles = 0;

  for (const entry of entries) {
    if (entry.isDirectory) continue;
    // Detect Unix symlink mode bits (0120000) in external file attributes
    const unixMode = (entry.header.attr >>> 16) & 0o170000;
    if (unixMode === 0o120000) {
      continue; // Skip symlinks safely
    }

    const rawName = entry.rawEntryName ? entry.rawEntryName.toString("utf8") : entry.entryName;
    if (rawName !== entry.entryName) {
      assertSafeExtractPath(destDir, rawName);
    }
    const targetPath = assertSafeExtractPath(destDir, entry.entryName);

    if (options?.skipNonSource && shouldSkipArchiveEntry(entry.entryName, entry.header.size || 0)) {
      continue;
    }

    // Skip Windows-invalid filenames cleanly instead of aborting an entire Linux repo scan
    if (process.platform === "win32" && hasWindowsInvalidChars(entry.entryName)) {
      continue;
    }

    let data: Buffer;
    try {
      data = entry.getData();
    } catch {
      continue;
    }

    if (options?.skipNonSource && data.length > MAX_FILE_SIZE_BYTES) {
      continue;
    }

    totalBytes += data.length;
    if (totalBytes > MAX_EXTRACTED_SIZE_BYTES) {
      throw new Error(
        `Extracted archive exceeds maximum allowed size of ${Math.round(
          MAX_EXTRACTED_SIZE_BYTES / (1024 * 1024)
        )} MB.`
      );
    }

    try {
      await fs.mkdir(path.dirname(targetPath), { recursive: true });
      await fs.writeFile(targetPath, data);
      writtenFiles += 1;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === "ENAMETOOLONG" || code === "EINVAL" || code === "ENOENT") {
        continue;
      }
      throw err;
    }
  }

  if (writtenFiles === 0) {
    throw new Error(
      "No scannable source files (JS/TS/Python/config) were found in this archive."
    );
  }

  if (options?.stripSingleTopFolder) {
    const topEntries = await fs.readdir(destDir, { withFileTypes: true });
    const dirs = topEntries.filter((e) => e.isDirectory());
    const files = topEntries.filter((e) => e.isFile());
    if (dirs.length === 1 && files.length === 0) {
      return path.join(destDir, dirs[0].name);
    }
  }

  return destDir;
}

async function createTempDir(): Promise<string> {
  const dir = path.join(os.tmpdir(), `authmap-${crypto.randomBytes(8).toString("hex")}`);
  await fs.mkdir(dir, { recursive: true });
  return dir;
}

async function readResponseAsBufferLimited(res: Response): Promise<Buffer> {
  const contentLength = Number(res.headers.get("content-length") || "0");
  if (contentLength > MAX_ZIP_SIZE_BYTES) {
    throw new Error(
      `Repository archive is too large (${Math.round(contentLength / (1024 * 1024))} MB). Max supported size is ${Math.round(
        MAX_ZIP_SIZE_BYTES / (1024 * 1024)
      )} MB.`
    );
  }
  const arrayBuffer = await res.arrayBuffer();
  const buf = Buffer.from(arrayBuffer);
  if (buf.length > MAX_ZIP_SIZE_BYTES) {
    throw new Error(
      `Repository archive exceeds maximum allowed size of ${Math.round(MAX_ZIP_SIZE_BYTES / (1024 * 1024))} MB.`
    );
  }
  return buf;
}

export async function prepareGitHubWorkspace(
  repoUrl: string,
  token?: string
): Promise<PreparedWorkspace> {
  const { owner, repo, branch: requestedBranch, subpath: requestedSubpath, refSegments } =
    parseGitHubTarget(repoUrl);
  const cleanToken = token?.trim();

  const apiHeaders: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "AuthMap-Static-Analyzer/1.0",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  if (cleanToken) {
    apiHeaders.Authorization = `Bearer ${cleanToken}`;
  }

  const cdnHeaders: Record<string, string> = {
    "User-Agent": "AuthMap-Static-Analyzer/1.0",
    Accept: "application/zip, application/octet-stream, */*",
  };

  let branch = requestedBranch;
  let subpath = requestedSubpath;
  let zipBuffer: Buffer | null = null;
  let lastError: Error | null = null;

  // Strategy 1 (public repos with no token & no specific ref): use GitHub CDN archive/HEAD.zip first.
  // This avoids consuming GitHub's strict 60/hour unauthenticated REST API rate limit!
  if (!cleanToken && !branch) {
    try {
      const cdnRes = await fetchWithSafeRedirects(
        `https://github.com/${owner}/${repo}/archive/HEAD.zip`,
        cdnHeaders,
        45_000
      );
      if (cdnRes.ok) {
        const candidate = await readResponseAsBufferLimited(cdnRes);
        if (isZipBuffer(candidate)) {
          zipBuffer = candidate;
          branch = "HEAD";
        }
      } else if (cdnRes.status === 404) {
        lastError = new Error(
          `Repository "${owner}/${repo}" was not found. If it is private, add a GitHub Personal Access Token.`
        );
      }
    } catch (err) {
      lastError = formatFetchError(err, `downloading "${owner}/${repo}"`);
    }
  }

  // Strategy 2 (public /tree/branch/... URLs with no token): support slashed branch names cleanly!
  if (!zipBuffer && !cleanToken && branch) {
    const candidates: Array<{ ref: string; sub?: string }> =
      refSegments && refSegments.length > 1
        ? refSegments.map((_, idx) => ({
            ref: refSegments.slice(0, idx + 1).join("/"),
            sub: idx + 1 < refSegments.length ? refSegments.slice(idx + 1).join("/") : undefined,
          }))
        : [{ ref: branch, sub: subpath }];

    for (const cand of candidates) {
      const encodedRef = cand.ref.split("/").map(encodeURIComponent).join("/");
      try {
        const cdnRes = await fetchWithSafeRedirects(
          `https://github.com/${owner}/${repo}/archive/refs/heads/${encodedRef}.zip`,
          cdnHeaders,
          45_000
        );
        if (cdnRes.ok) {
          const candidate = await readResponseAsBufferLimited(cdnRes);
          if (isZipBuffer(candidate)) {
            zipBuffer = candidate;
            branch = cand.ref;
            subpath = cand.sub;
            break;
          }
        }
      } catch (err) {
        lastError = formatFetchError(err, `downloading branch "${cand.ref}" of "${owner}/${repo}"`);
      }
    }
  }

  // Strategy 3: Official GitHub REST API (required for private repos/tokens, tags/SHAs, or CDN fallback)
  if (!zipBuffer) {
    try {
      if (!branch) {
        const metaRes = await fetchWithSafeRedirects(
          `https://api.github.com/repos/${owner}/${repo}`,
          apiHeaders,
          20_000
        );

        if (metaRes.status === 404) {
          throw new Error(
            `Repository "${owner}/${repo}" was not found. If it is private, provide a GitHub Personal Access Token.`
          );
        }
        if (metaRes.status === 403 || metaRes.status === 429) {
          const remaining = metaRes.headers.get("x-ratelimit-remaining");
          if (remaining === "0") {
            throw new Error(
              "GitHub API rate limit reached for unauthenticated requests (60/hour). Add an optional Personal Access Token or upload the repo ZIP instead."
            );
          }
          throw new Error("GitHub rejected the request (403). Check repository permissions or token scopes.");
        }
        if (metaRes.status === 401) {
          throw new Error("Invalid GitHub Personal Access Token (401 Unauthorized).");
        }
        if (!metaRes.ok) {
          throw new Error(`GitHub API error (${metaRes.status}) while inspecting ${owner}/${repo}.`);
        }
        const meta = (await metaRes.json()) as { default_branch?: string };
        branch = meta.default_branch || "main";
      }

      const encodedBranch = branch.split("/").map(encodeURIComponent).join("/");
      const zipRes = await fetchWithSafeRedirects(
        `https://api.github.com/repos/${owner}/${repo}/zipball/${encodedBranch}`,
        apiHeaders,
        60_000
      );

      if (zipRes.status === 404) {
        throw new Error(
          `Branch or repository "${owner}/${repo}@${branch}" was not found. If it is private, provide a GitHub Personal Access Token.`
        );
      }
      if (zipRes.status === 401) {
        throw new Error("Invalid GitHub Personal Access Token (401 Unauthorized).");
      }
      if (zipRes.status === 403 || zipRes.status === 429) {
        throw new Error(
          "GitHub rate limit reached while downloading repository zipball. Provide a GitHub Personal Access Token or upload a ZIP."
        );
      }
      if (!zipRes.ok) {
        throw new Error(`Failed to download repository archive (${zipRes.status}).`);
      }

      zipBuffer = await readResponseAsBufferLimited(zipRes);
    } catch (err) {
      throw lastError && !(err instanceof Error && err.message)
        ? lastError
        : formatFetchError(err, `fetching "${owner}/${repo}" from GitHub`);
    }
  }

  const tempDir = await createTempDir();

  try {
    let rootDir = await extractZipSafely(zipBuffer, tempDir, {
      stripSingleTopFolder: true,
      skipNonSource: true,
    });
    if (subpath) {
      const safeSub = assertSafeExtractPath(rootDir, subpath);
      const stat = await fs.stat(safeSub).catch(() => null);
      if (!stat || !stat.isDirectory()) {
        throw new Error(`Subpath "${subpath}" was not found inside "${owner}/${repo}".`);
      }
      rootDir = safeSub;
    }

    const displayBranch = branch && branch !== "HEAD" ? branch : undefined;
    const display = subpath
      ? `https://github.com/${owner}/${repo}/tree/${displayBranch || "HEAD"}/${subpath}`
      : `https://github.com/${owner}/${repo}`;

    return {
      rootDir,
      targetName: subpath ? `${owner}/${repo}/${subpath}` : `${owner}/${repo}`,
      targetKey: `github:${owner.toLowerCase()}/${repo.toLowerCase()}${subpath ? `/${subpath.toLowerCase()}` : ""}`,
      sourceType: "github",
      sourceDisplay: display,
      branch: displayBranch,
      cleanup: async () => {
        await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
      },
    };
  } catch (err) {
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
    throw err;
  }
}

export async function prepareLocalWorkspace(folderPath: string): Promise<PreparedWorkspace> {
  const trimmed = folderPath.trim().replace(/^["']|["']$/g, "");
  if (!trimmed) {
    throw new Error("Please enter a local directory path.");
  }
  if (!path.isAbsolute(trimmed)) {
    throw new Error("Please provide an absolute directory path (e.g. C:\\projects\\my-api or /Users/dev/my-api).");
  }

  const resolved = path.resolve(trimmed);
  let stat: import("node:fs").Stats;
  try {
    stat = await fs.stat(resolved);
  } catch {
    throw new Error(`Directory not found or inaccessible: "${resolved}"`);
  }

  if (!stat.isDirectory()) {
    throw new Error(`Path exists but is not a directory: "${resolved}"`);
  }

  // Quick readability check
  await fs.readdir(resolved);

  const targetName = path.basename(resolved) || resolved;
  return {
    rootDir: resolved,
    targetName,
    targetKey: `local:${normalizePosix(resolved).toLowerCase()}`,
    sourceType: "local",
    sourceDisplay: resolved,
    cleanup: async () => {
      // Never remove a user's local directory
    },
  };
}

export async function prepareZipUploadWorkspace(
  zipBuffer: Buffer,
  fileName: string
): Promise<PreparedWorkspace> {
  const cleanName = path.basename(fileName || "uploaded-project.zip").replace(/\.zip$/i, "") || "uploaded-project";
  const tempDir = await createTempDir();

  try {
    const rootDir = await extractZipSafely(zipBuffer, tempDir, {
      stripSingleTopFolder: true,
      skipNonSource: true,
    });
    return {
      rootDir,
      targetName: cleanName,
      targetKey: `upload:${cleanName.toLowerCase()}`,
      sourceType: "zip",
      sourceDisplay: fileName || `${cleanName}.zip`,
      cleanup: async () => {
        await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
      },
    };
  } catch (err) {
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
    throw err;
  }
}

export async function prepareFolderUploadWorkspace(
  files: Array<{ relativePath: string; buffer: Buffer }>,
  projectLabel?: string
): Promise<PreparedWorkspace> {
  if (files.length === 0) {
    throw new Error("No source files were uploaded.");
  }

  const tempDir = await createTempDir();
  let totalBytes = 0;

  try {
    let inferredRoot = projectLabel?.trim() || "";
    for (const item of files) {
      const rel = normalizePosix(item.relativePath).replace(/^\/+/, "");
      if (!inferredRoot && rel.includes("/")) {
        inferredRoot = rel.split("/")[0];
      }
      totalBytes += item.buffer.length;
      if (totalBytes > MAX_EXTRACTED_SIZE_BYTES) {
        throw new Error(
          `Uploaded folder exceeds maximum allowed size of ${Math.round(
            MAX_EXTRACTED_SIZE_BYTES / (1024 * 1024)
          )} MB.`
        );
      }
      const targetPath = assertSafeExtractPath(tempDir, rel);
      await fs.mkdir(path.dirname(targetPath), { recursive: true });
      await fs.writeFile(targetPath, item.buffer);
    }

    // If all files live inside a single top-level folder, descend into it
    let rootDir = tempDir;
    const topEntries = await fs.readdir(tempDir, { withFileTypes: true });
    if (topEntries.filter((e) => e.isDirectory()).length === 1 && topEntries.filter((e) => e.isFile()).length === 0) {
      rootDir = path.join(tempDir, topEntries[0].name);
      if (!inferredRoot) inferredRoot = topEntries[0].name;
    }

    const label = inferredRoot || "uploaded-folder";
    return {
      rootDir,
      targetName: label,
      targetKey: `upload:${label.toLowerCase()}`,
      sourceType: "folder-upload",
      sourceDisplay: `${label} (${files.length} files uploaded)`,
      cleanup: async () => {
        await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
      },
    };
  } catch (err) {
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
    throw err;
  }
}

export async function prepareSampleWorkspace(sampleId: string): Promise<PreparedWorkspace> {
  if (!SAMPLE_REPO_ALLOWLIST.has(sampleId)) {
    throw new Error(`Unknown sample repository "${sampleId}".`);
  }
  const sampleDir = path.join(process.cwd(), "sample-repos", sampleId);
  const stat = await fs.stat(sampleDir).catch(() => null);
  if (!stat || !stat.isDirectory()) {
    throw new Error(`Sample repository directory missing on disk: "${sampleId}"`);
  }

  return {
    rootDir: sampleDir,
    targetName: sampleId,
    targetKey: `sample:${sampleId}`,
    sourceType: "sample",
    sourceDisplay: `sample-repos/${sampleId}`,
    cleanup: async () => {
      // Sample repos live on disk permanently
    },
  };
}
