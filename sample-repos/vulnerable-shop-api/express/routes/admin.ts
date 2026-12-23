import { Router } from "express";
import { exec } from "child_process";
import { prisma } from "../../lib/db";

export const adminRouter = Router();

// Vulnerable: missing auth, no admin role check, command injection and raw unsafe SQL
adminRouter.get("/export", async (req, res) => {
  const format = String(req.query.format || "csv");
  const rows = await prisma.$queryRawUnsafe(`SELECT * FROM orders WHERE format = '${format}'`);
  exec(`tar -czf /tmp/export-${format}.tar.gz /data/exports`, () => {});
  return res.json({ rows });
});

// Vulnerable: missing auth, IDOR / missing admin role check
adminRouter.delete("/users/:id", async (req, res) => {
  await prisma.user.delete({
    where: { id: req.params.id },
  });
  return res.json({ deleted: true });
});
