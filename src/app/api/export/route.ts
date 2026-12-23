import { NextResponse } from "next/server";
import { z } from "zod";
import { readScanResultById } from "@/lib/scanner/history";
import { generateMarkdownReport } from "@/lib/scanner/report";
import type { ScanResult } from "@/lib/scanner/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const exportRequestSchema = z.object({
  format: z.enum(["markdown", "json"]),
  scanId: z.string().optional(),
  scan: z.record(z.unknown()).optional(),
});

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const parsed = exportRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid export request." }, { status: 400 });
  }

  let scan: ScanResult | null = null;
  if (parsed.data.scanId) {
    scan = await readScanResultById(parsed.data.scanId);
  }
  if (!scan && parsed.data.scan && typeof parsed.data.scan === "object") {
    scan = parsed.data.scan as unknown as ScanResult;
  }

  if (!scan || !scan.targetName || !Array.isArray(scan.routes) || !Array.isArray(scan.findings)) {
    return NextResponse.json({ error: "Scan data not found for export." }, { status: 404 });
  }

  const safeSlug = scan.targetName.replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "project";

  if (parsed.data.format === "markdown") {
    const md = generateMarkdownReport(scan);
    return new Response(md, {
      headers: {
        "Content-Type": "text/markdown; charset=utf-8",
        "Content-Disposition": `attachment; filename="AUTHMAP_REPORT-${safeSlug}.md"`,
      },
    });
  }

  return new Response(JSON.stringify(scan, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="authmap-report-${safeSlug}.json"`,
    },
  });
}
