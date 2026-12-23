import { NextResponse } from "next/server";
import { z } from "zod";
import { readSettings, writeSettings } from "@/lib/scanner/settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const settingsSchema = z.object({
  customAuthRecognizers: z.array(z.string().max(120)).max(100),
  ignoredPatterns: z.array(z.string().max(200)).max(100),
});

export async function GET() {
  const settings = await readSettings();
  return NextResponse.json(settings);
}

export async function PUT(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const parsed = settingsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid settings payload." },
      { status: 400 }
    );
  }

  const saved = await writeSettings(parsed.data);
  return NextResponse.json(saved);
}
