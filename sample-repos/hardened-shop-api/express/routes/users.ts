import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../lib/db";
import type { AuthenticatedRequest } from "../middleware/auth";

export const usersRouter = Router();

const updateUserSchema = z.object({
  name: z.string().min(2).max(80),
});

usersRouter.get("/:id", async (req: AuthenticatedRequest, res) => {
  if (req.user?.id !== req.params.id && req.user?.role !== "admin") {
    return res.status(403).json({ error: "Forbidden" });
  }
  const user = await prisma.user.findUnique({
    where: { id: req.params.id },
    select: { id: true, email: true, name: true, role: true },
  });
  if (!user) {
    return res.status(404).json({ error: "User not found" });
  }
  return res.json(user);
});

usersRouter.patch("/:id", async (req: AuthenticatedRequest, res) => {
  if (req.user?.id !== req.params.id && req.user?.role !== "admin") {
    return res.status(403).json({ error: "Forbidden" });
  }
  const parsed = updateUserSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid profile update" });
  }
  const updated = await prisma.user.update({
    where: { id: req.params.id },
    data: { name: parsed.data.name },
    select: { id: true, email: true, name: true, role: true },
  });
  return res.json(updated);
});
