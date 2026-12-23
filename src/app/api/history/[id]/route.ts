import { NextResponse } from "next/server";
import { deleteHistoryEntry, readScanResultById } from "@/lib/scanner/history";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const scan = await readScanResultById(id);
  if (!scan) {
    return NextResponse.json({ error: "Scan record not found." }, { status: 404 });
  }
  return NextResponse.json(scan);
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const deleted = await deleteHistoryEntry(id);
  if (!deleted) {
    return NextResponse.json({ error: "Scan record not found." }, { status: 404 });
  }
  return NextResponse.json({ deleted: true, id });
}
