import { Router } from "express";
import { prisma } from "../../lib/db";

export const usersRouter = Router();

// Vulnerable: missing auth, IDOR risk, raw user exposure (passwordHash, salt, refreshToken)
usersRouter.get("/:id", async (req, res) => {
  const user = await prisma.user.findUnique({
    where: { id: req.params.id },
  });
  if (!user) {
    return res.status(404).json({ error: "User not found" });
  }
  return res.json(user);
});

// Vulnerable: missing auth, IDOR risk, missing input validation, raw user exposure
usersRouter.patch("/:id", async (req, res) => {
  const updated = await prisma.user.update({
    where: { id: req.params.id },
    data: req.body,
  });
  return res.json(updated);
});
