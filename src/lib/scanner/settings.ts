import fs from "node:fs/promises";
import path from "node:path";
import type { AuthMapSettings } from "./types";

const DATA_DIR = path.join(process.cwd(), ".authmap-data");
const SETTINGS_FILE = path.join(DATA_DIR, "settings.json");

export function getDefaultSettings(): AuthMapSettings {
  return {
    customAuthRecognizers: [],
    ignoredPatterns: [],
    updatedAt: new Date().toISOString(),
  };
}

export async function ensureDataDir(): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
}

export async function readSettings(): Promise<AuthMapSettings> {
  try {
    const raw = await fs.readFile(SETTINGS_FILE, "utf8");
    const parsed = JSON.parse(raw) as Partial<AuthMapSettings>;
    return {
      customAuthRecognizers: Array.isArray(parsed.customAuthRecognizers)
        ? parsed.customAuthRecognizers.filter((v): v is string => typeof v === "string").map((v) => v.trim()).filter(Boolean)
        : [],
      ignoredPatterns: Array.isArray(parsed.ignoredPatterns)
        ? parsed.ignoredPatterns.filter((v): v is string => typeof v === "string").map((v) => v.trim()).filter(Boolean)
        : [],
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return getDefaultSettings();
  }
}

export async function writeSettings(input: {
  customAuthRecognizers: string[];
  ignoredPatterns: string[];
}): Promise<AuthMapSettings> {
  await ensureDataDir();
  const dedupe = (items: string[]) =>
    Array.from(new Set(items.map((item) => item.trim()).filter(Boolean))).slice(0, 100);

  const next: AuthMapSettings = {
    customAuthRecognizers: dedupe(input.customAuthRecognizers),
    ignoredPatterns: dedupe(input.ignoredPatterns),
    updatedAt: new Date().toISOString(),
  };

  const tempPath = `${SETTINGS_FILE}.tmp`;
  await fs.writeFile(tempPath, JSON.stringify(next, null, 2), "utf8");
  await fs.rename(tempPath, SETTINGS_FILE);
  return next;
}
