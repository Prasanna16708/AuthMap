import { Router } from "express";
import { z } from "zod";
import { pool, prisma } from "../../lib/db";
import { requireAdmin, type AuthenticatedRequest } from "../middleware/auth";

export const adminRouter = Router();

const exportQuerySchema = z.object({
  format: z.enum(["csv", "json"]).default("csv"),
});

adminRouter.get("/export", requireAdmin, async (req: AuthenticatedRequest, res) => {
  const parsed = exportQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    return res.status(400).json({ error: "Unsupported export format" });
  }
  const result = await pool.query(
    "SELECT id, user_id, total, status FROM orders WHERE format = $1",
    [parsed.data.format]
  );
  return res.json({ rows: result.rows });
});

adminRouter.delete("/users/:id", requireAdmin, async (req: AuthenticatedRequest, res) => {
  if (!req.params.id) {
    return res.status(400).json({ error: "Missing user id" });
  }
  await prisma.user.delete({
    where: { id: req.params.id },
  });
  return res.json({ deleted: true });
});
