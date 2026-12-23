import { NextResponse } from "next/server";
import { z } from "zod";
import { scanDirectory } from "@/lib/scanner";
import {
  prepareFolderUploadWorkspace,
  prepareGitHubWorkspace,
  prepareLocalWorkspace,
  prepareSampleWorkspace,
  prepareZipUploadWorkspace,
  type PreparedWorkspace,
} from "@/lib/scanner/ingestion";
import type { ScanProgressEvent } from "@/lib/scanner/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const jsonScanSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("github"),
    url: z.string().min(1, "Please enter a GitHub repository URL."),
    token: z.string().optional(),
    stream: z.boolean().optional(),
  }),
  z.object({
    mode: z.literal("local"),
    path: z.string().min(1, "Please enter an absolute local directory path."),
    stream: z.boolean().optional(),
  }),
  z.object({
    mode: z.literal("sample"),
    sampleId: z.enum(["vulnerable-shop-api", "hardened-shop-api"]),
    stream: z.boolean().optional(),
  }),
]);

async function resolveWorkspaceFromRequest(
  req: Request
): Promise<{
  prepare: () => Promise<PreparedWorkspace>;
  wantsStream: boolean;
}> {
  const contentType = req.headers.get("content-type") || "";
  const acceptHeader = req.headers.get("accept") || "";
  const url = new URL(req.url);
  const queryStream = url.searchParams.get("stream");

  if (contentType.includes("multipart/form-data")) {
    const formData = await req.formData();
    const mode = String(formData.get("mode") || "zip");
    const streamFlag = formData.get("stream");
    const wantsStream =
      queryStream === "0"
        ? false
        : queryStream === "1" || streamFlag === "true" || acceptHeader.includes("application/x-ndjson");

    if (mode === "zip") {
      const zipEntry = formData.get("file");
      if (!(zipEntry instanceof File) || zipEntry.size === 0) {
        throw new Error("Please select a valid non-empty .zip archive to upload.");
      }
      if (!zipEntry.name.toLowerCase().endsWith(".zip")) {
        throw new Error("Only .zip archives are supported in ZIP upload mode.");
      }
      const buffer = Buffer.from(await zipEntry.arrayBuffer());
      const fileName = zipEntry.name;
      return {
        prepare: () => prepareZipUploadWorkspace(buffer, fileName),
        wantsStream,
      };
    }

    if (mode === "folder-upload") {
      const uploadedFiles = formData.getAll("files");
      const relativePaths = formData.getAll("relativePaths").map(String);
      const projectLabel = formData.get("projectName") ? String(formData.get("projectName")) : undefined;

      const items: Array<{ relativePath: string; buffer: Buffer }> = [];
      for (let i = 0; i < uploadedFiles.length; i++) {
        const entry = uploadedFiles[i];
        if (!(entry instanceof File)) continue;
        const rel = relativePaths[i] || entry.name;
        const buf = Buffer.from(await entry.arrayBuffer());
        items.push({ relativePath: rel, buffer: buf });
      }
      if (items.length === 0) {
        throw new Error("No files were received from the selected folder.");
      }
      return {
        prepare: () => prepareFolderUploadWorkspace(items, projectLabel),
        wantsStream,
      };
    }

    throw new Error(`Unsupported upload mode "${mode}".`);
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    throw new Error("Invalid JSON request body.");
  }

  const parsed = jsonScanSchema.safeParse(body);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    throw new Error(firstIssue?.message || "Invalid scan request parameters.");
  }

  const data = parsed.data;
  const wantsStream =
    queryStream === "0"
      ? false
      : queryStream === "1" || data.stream === true || acceptHeader.includes("application/x-ndjson");

  if (data.mode === "github") {
    return {
      prepare: () => prepareGitHubWorkspace(data.url, data.token),
      wantsStream,
    };
  }
  if (data.mode === "local") {
    return {
      prepare: () => prepareLocalWorkspace(data.path),
      wantsStream,
    };
  }
  return {
    prepare: () => prepareSampleWorkspace(data.sampleId),
    wantsStream,
  };
}

export async function POST(req: Request) {
  let prepared: { prepare: () => Promise<PreparedWorkspace>; wantsStream: boolean };
  try {
    prepared = await resolveWorkspaceFromRequest(req);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Invalid scan request." },
      { status: 400 }
    );
  }

  if (prepared.wantsStream) {
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        const send = (event: ScanProgressEvent) => {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        };

        let workspace: PreparedWorkspace | null = null;
        try {
          send({
            stage: "fetching",
            message: "Fetching and preparing codebase...",
            progress: 8,
          });
          workspace = await prepared.prepare();

          const result = await scanDirectory({
            rootDir: workspace.rootDir,
            targetName: workspace.targetName,
            targetKey: workspace.targetKey,
            sourceType: workspace.sourceType,
            sourceDisplay: workspace.sourceDisplay,
            branch: workspace.branch,
            onProgress: send,
          });

          send({
            stage: "complete",
            message: "Scan complete",
            progress: 100,
            result,
          });
        } catch (err) {
          send({
            stage: "error",
            message: "Scan failed",
            progress: 0,
            error: err instanceof Error ? err.message : "An unexpected error occurred during scanning.",
          });
        } finally {
          if (workspace) {
            await workspace.cleanup();
          }
          controller.close();
        }
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
  }

  let workspace: PreparedWorkspace | null = null;
  try {
    workspace = await prepared.prepare();
    const result = await scanDirectory({
      rootDir: workspace.rootDir,
      targetName: workspace.targetName,
      targetKey: workspace.targetKey,
      sourceType: workspace.sourceType,
      sourceDisplay: workspace.sourceDisplay,
      branch: workspace.branch,
    });
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Scan failed." },
      { status: 400 }
    );
  } finally {
    if (workspace) {
      await workspace.cleanup();
    }
  }
}
