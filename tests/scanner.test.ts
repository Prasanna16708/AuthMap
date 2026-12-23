import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import AdmZip from "adm-zip";
import { scanDirectory } from "../src/lib/scanner";
import { extractZipSafely, parseGitHubUrl } from "../src/lib/scanner/ingestion";
import { generateMarkdownReport } from "../src/lib/scanner/report";

const SAMPLE_VULN = path.join(process.cwd(), "sample-repos", "vulnerable-shop-api");
const SAMPLE_HARDENED = path.join(process.cwd(), "sample-repos", "hardened-shop-api");

async function withTempProject(
  files: Record<string, string>,
  fn: (dir: string) => Promise<void>
) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "authmap-test-"));
  try {
    for (const [rel, content] of Object.entries(files)) {
      const full = path.join(dir, rel);
      await fs.mkdir(path.dirname(full), { recursive: true });
      await fs.writeFile(full, content, "utf8");
    }
    await fn(dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

describe("AuthMap Real Disk Scanner", () => {
  it("detects all 7 vulnerability categories in vulnerable-shop-api", async () => {
    const res = await scanDirectory({
      rootDir: SAMPLE_VULN,
      targetName: "vulnerable-shop-api",
      targetKey: "test:vulnerable-shop-api",
      sourceType: "sample",
      sourceDisplay: "sample-repos/vulnerable-shop-api",
      persist: false,
      customAuthRecognizers: [],
      ignoredPatterns: [],
    });

    assert.ok(res.frameworks.includes("express"), "should detect express");
    assert.ok(res.frameworks.includes("nextjs-app"), "should detect nextjs-app");
    assert.ok(res.stats.totalRoutes >= 14, `expected >=14 routes, got ${res.stats.totalRoutes}`);

    // Resolved Express router prefixes
    assert.ok(
      res.routes.some((r) => r.method === "GET" && r.path === "/api/admin/export"),
      "should resolve /api/admin/export"
    );
    assert.ok(
      res.routes.some((r) => r.method === "DELETE" && r.path === "/api/orders/:id"),
      "should resolve /api/orders/:id"
    );
    assert.ok(
      res.routes.some((r) => r.method === "POST" && r.path === "/api/billing/checkout"),
      "should detect Next.js /api/billing/checkout"
    );

    // Health and catalog should NOT be flagged as missing auth
    const healthRoute = res.routes.find(
      (r) => r.path === "/api/health" && r.framework === "nextjs-app"
    );
    assert.ok(healthRoute, "should discover /api/health");
    assert.equal(healthRoute.authStatus, "public");
    assert.equal(healthRoute.issueCount, 0);

    // Every vulnerability category must be present
    const categories = new Set(res.findings.map((f) => f.category));
    for (const expected of [
      "auth",
      "idor",
      "validation",
      "rate-limit",
      "injection",
      "config",
      "exposure",
    ]) {
      assert.ok(categories.has(expected as never), `missing expected category: ${expected}`);
    }

    // Score should be low
    assert.ok(
      res.scoreBreakdown.score < 35,
      `expected vulnerable score < 35, got ${res.scoreBreakdown.score}`
    );

    // Every finding must have contextual Before/After diff
    for (const f of res.findings) {
      assert.ok(f.remediation.before.length > 0);
      assert.ok(f.remediation.after.length > 0);
      assert.ok(f.line >= 1);
    }

    // Markdown report contains key sections
    const md = generateMarkdownReport(res);
    assert.ok(md.includes("# AuthMap Security Audit — vulnerable-shop-api"));
    assert.ok(md.includes("API1:2023"));
    assert.ok(md.includes("API2:2023"));
  });

  it("passes cleanly with high score on hardened-shop-api", async () => {
    const res = await scanDirectory({
      rootDir: SAMPLE_HARDENED,
      targetName: "hardened-shop-api",
      targetKey: "test:hardened-shop-api",
      sourceType: "sample",
      sourceDisplay: "sample-repos/hardened-shop-api",
      persist: false,
      customAuthRecognizers: [],
      ignoredPatterns: [],
    });

    assert.ok(res.frameworks.includes("express"));
    assert.ok(res.frameworks.includes("nextjs-app"));

    const critHigh = res.findings.filter(
      (f) => f.severity === "Critical" || f.severity === "High"
    );
    assert.equal(
      critHigh.length,
      0,
      `expected 0 critical/high findings on hardened-shop-api, got: ${critHigh
        .map((f) => `${f.severity} ${f.ruleId} @ ${f.file}:${f.line} (${f.routePath || "cfg"})`)
        .join("; ")}`
    );

    assert.ok(
      res.scoreBreakdown.score >= 95,
      `expected hardened score >= 95, got ${res.scoreBreakdown.score}. Findings: ${res.findings
        .map((f) => f.title)
        .join(", ")}`
    );
  });

  it("respects customAuthRecognizers and ignoredPatterns", async () => {
    await withTempProject(
      {
        "server.ts": `
import express from "express";
const app = express();
app.post("/api/orders", verifyCompanyJwt, (req, res) => {
  res.json({ ok: true });
});
`,
        "legacy/old.ts": `
import express from "express";
const app = express();
app.delete("/api/legacy/:id", (req, res) => {
  res.json({ deleted: req.params.id });
});
`,
      },
      async (dir) => {
        const defaultScan = await scanDirectory({
          rootDir: dir,
          targetName: "custom-test",
          targetKey: "test:custom",
          sourceType: "local",
          sourceDisplay: dir,
          persist: false,
          customAuthRecognizers: [],
          ignoredPatterns: [],
        });

        assert.ok(
          defaultScan.findings.some((f) => f.ruleId === "MISSING_AUTH" && f.routePath === "/api/orders"),
          "verifyCompanyJwt should not be recognized before configuration"
        );
        assert.ok(
          defaultScan.routes.some((r) => r.path === "/api/legacy/:id"),
          "legacy route should appear when not ignored"
        );

        const customScan = await scanDirectory({
          rootDir: dir,
          targetName: "custom-test",
          targetKey: "test:custom",
          sourceType: "local",
          sourceDisplay: dir,
          persist: false,
          customAuthRecognizers: ["verifyCompanyJwt"],
          ignoredPatterns: ["legacy"],
        });

        assert.ok(
          !customScan.findings.some((f) => f.ruleId === "MISSING_AUTH" && f.routePath === "/api/orders"),
          "verifyCompanyJwt should guard /api/orders after adding custom recognizer"
        );
        assert.ok(
          !customScan.routes.some((r) => r.path === "/api/legacy/:id"),
          "legacy folder should be ignored"
        );
      }
    );
  });

  it("analyzes Python FastAPI, Flask, and Django routes accurately", async () => {
    await withTempProject(
      {
        "fastapi_app.py": `
from fastapi import FastAPI, Depends, Request
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

app = FastAPI()
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_credentials=True)

class OrderPayload(BaseModel):
    sku: str

class PublicUser(BaseModel):
    id: str

@app.post("/api/orders")
async def create_order(payload: dict):
    cursor.execute(f"INSERT INTO orders VALUES ('{payload}')")
    return payload

@app.get("/api/users/{user_id}")
async def get_user(user_id: str):
    user = db.find_one(user_id)
    return user

@app.post("/api/safe/orders", response_model=PublicUser)
@limiter.limit("10/minute")
async def create_safe_order(payload: OrderPayload, current_user = Depends(get_current_user)):
    return {"id": current_user.id}
`,
        "flask_app.py": `
from flask import Blueprint, request
bp = Blueprint("billing", __name__, url_prefix="/billing")

@bp.route("/refund", methods=["POST"])
def refund():
    data = request.get_json()
    cursor.execute("SELECT * FROM payments WHERE id = " + data["id"])
    return {"ok": True}
`,
        "django_demo/views.py": `
from django.http import JsonResponse

def delete_account(request, account_id):
    Account.objects.filter(id=account_id).delete()
    return JsonResponse({"deleted": True})
`,
        "django_demo/urls.py": `
from django.urls import path
from . import views

urlpatterns = [
    path("api/accounts/<int:account_id>", views.delete_account),
]
`,
      },
      async (dir) => {
        const res = await scanDirectory({
          rootDir: dir,
          targetName: "py-multi",
          targetKey: "test:py-multi",
          sourceType: "local",
          sourceDisplay: dir,
          persist: false,
          customAuthRecognizers: [],
          ignoredPatterns: [],
        });

        assert.ok(res.frameworks.includes("fastapi"));
        assert.ok(res.frameworks.includes("flask"));
        assert.ok(res.frameworks.includes("django"));

        assert.ok(res.findings.some((f) => f.category === "config" && f.file === "fastapi_app.py"));
        assert.ok(res.findings.some((f) => f.category === "injection" && f.routePath === "/api/orders"));
        assert.ok(res.findings.some((f) => f.category === "validation" && f.routePath === "/api/orders"));
        assert.ok(res.findings.some((f) => f.category === "exposure" && f.routePath === "/api/users/{user_id}"));
        assert.ok(res.findings.some((f) => f.category === "injection" && f.routePath === "/billing/refund"));
        assert.ok(res.findings.some((f) => f.category === "auth" && f.framework === "django"));

        const safeOrder = res.routes.find((r) => r.path === "/api/safe/orders");
        assert.ok(safeOrder, "should extract FastAPI safe order route");
        assert.equal(safeOrder.authStatus, "protected");
        assert.equal(safeOrder.hasValidation, true);
        assert.equal(safeOrder.issueCount, 0);
      }
    );
  });

  it("analyzes Fastify, Hono, and Next.js Pages API routes", async () => {
    await withTempProject(
      {
        "fastify_srv.ts": `
import Fastify from "fastify";
const fastify = Fastify();
fastify.post("/api/items", async (request, reply) => {
  await db.item.create({ data: request.body });
  return { ok: true };
});
`,
        "hono_srv.ts": `
import { Hono } from "hono";
const app = new Hono();
app.delete("/api/posts/:id", async (c) => {
  await db.post.delete({ where: { id: c.req.param("id") } });
  return c.json({ ok: true });
});
`,
        "pages/api/secret.ts": `
export default async function handler(req, res) {
  if (req.method === "POST") {
    await db.secret.create({ data: req.body });
    return res.status(201).json({ ok: true });
  }
  return res.status(405).end();
}
`,
      },
      async (dir) => {
        const res = await scanDirectory({
          rootDir: dir,
          targetName: "js-multi",
          targetKey: "test:js-multi",
          sourceType: "local",
          sourceDisplay: dir,
          persist: false,
          customAuthRecognizers: [],
          ignoredPatterns: [],
        });

        assert.ok(res.frameworks.includes("fastify"));
        assert.ok(res.frameworks.includes("hono"));
        assert.ok(res.frameworks.includes("nextjs-pages"));
        assert.ok(res.routes.some((r) => r.framework === "fastify" && r.path === "/api/items"));
        assert.ok(res.routes.some((r) => r.framework === "hono" && r.path === "/api/posts/:id"));
        assert.ok(res.routes.some((r) => r.framework === "nextjs-pages" && r.path === "/api/secret"));
      }
    );
  });

  it("blocks zip-slip path traversal and validates GitHub URLs", async () => {
    // Reject malicious GitHub URLs
    assert.throws(() => parseGitHubUrl("http://127.0.0.1:8080/owner/repo"));
    assert.throws(() => parseGitHubUrl("https://evil.example.com/owner/repo"));
    assert.deepEqual(parseGitHubUrl("https://github.com/vercel/next.js/tree/canary/packages/next"), {
      owner: "vercel",
      repo: "next.js",
      branch: "canary",
      subpath: "packages/next",
    });
    assert.deepEqual(parseGitHubUrl("git@github.com:expressjs/express.git"), {
      owner: "expressjs",
      repo: "express",
      branch: undefined,
      subpath: undefined,
    });
    assert.deepEqual(parseGitHubUrl("expressjs/express"), {
      owner: "expressjs",
      repo: "express",
      branch: undefined,
      subpath: undefined,
    });
    assert.deepEqual(parseGitHubUrl("https://github.com/expressjs/express/blob/master/package.json"), {
      owner: "expressjs",
      repo: "express",
      branch: "master",
      subpath: undefined,
    });

    // Reject non-ZIP HTML error response
    const htmlDir = await fs.mkdtemp(path.join(os.tmpdir(), "authmap-html-test-"));
    try {
      await assert.rejects(
        () => extractZipSafely(Buffer.from("<html><body>Rate limited</body></html>"), htmlDir),
        /not a valid ZIP/i
      );
    } finally {
      await fs.rm(htmlDir, { recursive: true, force: true }).catch(() => {});
    }

    // skipNonSource skips node_modules and binary files cleanly while extracting real source files
    const mixedZip = new AdmZip();
    mixedZip.addFile("repo-main/src/app.ts", Buffer.from("export const ok = true;\n"));
    mixedZip.addFile("repo-main/node_modules/pkg/index.js", Buffer.from("module.exports = 1;\n"));
    mixedZip.addFile("repo-main/assets/banner.png", Buffer.alloc(1024, 0));
    const mixedDir = await fs.mkdtemp(path.join(os.tmpdir(), "authmap-mixed-test-"));
    try {
      const root = await extractZipSafely(mixedZip.toBuffer(), mixedDir, {
        stripSingleTopFolder: true,
        skipNonSource: true,
      });
      const hasSrc = await fs.stat(path.join(root, "src/app.ts")).then(() => true, () => false);
      const hasNm = await fs.stat(path.join(root, "node_modules")).then(() => true, () => false);
      const hasPng = await fs.stat(path.join(root, "assets/banner.png")).then(() => true, () => false);
      assert.equal(hasSrc, true);
      assert.equal(hasNm, false);
      assert.equal(hasPng, false);
    } finally {
      await fs.rm(mixedDir, { recursive: true, force: true }).catch(() => {});
    }

    // Reject genuine zip-slip entry ("../escaped.txt") patched into raw ZIP headers
    const zip = new AdmZip();
    zip.addFile("XX_escaped.txt", Buffer.from("malicious"));
    const maliciousBuf = Buffer.from(zip.toBuffer());
    const marker = Buffer.from("XX_escaped.txt");
    const replacement = Buffer.from("../escaped.txt");
    let offset = 0;
    while ((offset = maliciousBuf.indexOf(marker, offset)) !== -1) {
      replacement.copy(maliciousBuf, offset);
      offset += replacement.length;
    }
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "authmap-zip-test-"));
    try {
      await assert.rejects(
        () => extractZipSafely(maliciousBuf, tempDir),
        /Unsafe path/i
      );
    } finally {
      await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
    }
  });
});
