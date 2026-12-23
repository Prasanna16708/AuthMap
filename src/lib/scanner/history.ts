import fs from "node:fs/promises";
import path from "node:path";
import { ensureDataDir } from "./settings";
import type { ScanDelta, ScanHistoryEntry, ScanResult } from "./types";

const DATA_DIR = path.join(process.cwd(), ".authmap-data");
const HISTORY_FILE = path.join(DATA_DIR, "history.json");
const SCANS_DIR = path.join(DATA_DIR, "scans");
const MAX_HISTORY_ITEMS = 50;

function sanitizeScanId(id: string): string {
  return id.replace(/[^A-Za-z0-9_-]/g, "");
}

async function ensureScansDir(): Promise<void> {
  await ensureDataDir();
  await fs.mkdir(SCANS_DIR, { recursive: true });
}

export async function readHistory(): Promise<ScanHistoryEntry[]> {
  try {
    const raw = await fs.readFile(HISTORY_FILE, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ScanHistoryEntry[]) : [];
  } catch {
    return [];
  }
}

async function writeHistoryFile(entries: ScanHistoryEntry[]): Promise<void> {
  await ensureDataDir();
  const tempPath = `${HISTORY_FILE}.tmp`;
  await fs.writeFile(tempPath, JSON.stringify(entries, null, 2), "utf8");
  await fs.rename(tempPath, HISTORY_FILE);
}

export async function readScanResultById(id: string): Promise<ScanResult | null> {
  const safeId = sanitizeScanId(id);
  if (!safeId) return null;
  try {
    const raw = await fs.readFile(path.join(SCANS_DIR, `${safeId}.json`), "utf8");
    return JSON.parse(raw) as ScanResult;
  } catch {
    return null;
  }
}

export async function computeScanDelta(current: ScanResult): Promise<ScanDelta | undefined> {
  const history = await readHistory();
  const previousEntry = history.find((item) => item.targetKey === current.targetKey && item.id !== current.id);
  if (!previousEntry) return undefined;

  const previousFull = await readScanResultById(previousEntry.id);
  const currentIds = new Set(current.findings.map((f) => f.id));

  let resolvedCount = 0;
  let newCount = 0;

  if (previousFull) {
    const prevIds = new Set(previousFull.findings.map((f) => f.id));
    for (const id of prevIds) {
      if (!currentIds.has(id)) resolvedCount += 1;
    }
    for (const id of currentIds) {
      if (!prevIds.has(id)) newCount += 1;
    }
  } else {
    const diff = previousEntry.totalFindings - current.stats.totalFindings;
    if (diff > 0) resolvedCount = diff;
    else newCount = Math.abs(diff);
  }

  return {
    previousScanId: previousEntry.id,
    previousScore: previousEntry.score,
    previousTimestamp: previousEntry.timestamp,
    scoreDiff: current.scoreBreakdown.score - previousEntry.score,
    previousFindingCount: previousEntry.totalFindings,
    currentFindingCount: current.stats.totalFindings,
    resolvedCount,
    newCount,
  };
}

export async function persistScanResult(scan: ScanResult): Promise<ScanHistoryEntry> {
  await ensureScansDir();

  const safeId = sanitizeScanId(scan.id);
  const scanPath = path.join(SCANS_DIR, `${safeId}.json`);
  const scanTemp = `${scanPath}.tmp`;
  await fs.writeFile(scanTemp, JSON.stringify(scan, null, 2), "utf8");
  await fs.rename(scanTemp, scanPath);

  const entry: ScanHistoryEntry = {
    id: safeId,
    targetName: scan.targetName,
    targetKey: scan.targetKey,
    sourceType: scan.sourceType,
    sourceDisplay: scan.sourceDisplay,
    branch: scan.branch,
    timestamp: scan.timestamp,
    score: scan.scoreBreakdown.score,
    grade: scan.scoreBreakdown.grade,
    frameworks: scan.frameworks,
    totalRoutes: scan.stats.totalRoutes,
    unprotectedSensitiveRoutes: scan.stats.unprotectedSensitiveRoutes,
    totalFindings: scan.stats.totalFindings,
    criticalCount: scan.stats.criticalCount,
    highCount: scan.stats.highCount,
    mediumCount: scan.stats.mediumCount,
    lowCount: scan.stats.lowCount,
    durationMs: scan.stats.durationMs,
    scoreDiff: scan.delta?.scoreDiff,
    resolvedCount: scan.delta?.resolvedCount,
  };

  const existing = await readHistory();
  const next = [entry, ...existing.filter((item) => item.id !== safeId)];

  // Prune old scan payloads past limit
  if (next.length > MAX_HISTORY_ITEMS) {
    const dropped = next.splice(MAX_HISTORY_ITEMS);
    for (const old of dropped) {
      await fs.rm(path.join(SCANS_DIR, `${sanitizeScanId(old.id)}.json`), { force: true }).catch(() => {});
    }
  }

  await writeHistoryFile(next);
  return entry;
}

export async function deleteHistoryEntry(id: string): Promise<boolean> {
  const safeId = sanitizeScanId(id);
  if (!safeId) return false;
  const existing = await readHistory();
  const next = existing.filter((item) => item.id !== safeId);
  if (next.length === existing.length) return false;
  await writeHistoryFile(next);
  await fs.rm(path.join(SCANS_DIR, `${safeId}.json`), { force: true }).catch(() => {});
  return true;
}
