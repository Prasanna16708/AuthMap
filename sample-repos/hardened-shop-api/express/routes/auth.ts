import { Router } from "express";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { pool, prisma } from "../../lib/db";
import { config } from "../../config";
import { authLimiter } from "../middleware/auth";

export const authRouter = Router();

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
});

const registerSchema = z.object({
  email: z.string().email(),
  name: z.string().min(2).max(80),
  password: z.string().min(10),
});

authRouter.post("/login", authLimiter, async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid login payload" });
  }
  const { email } = parsed.data;
  const result = await pool.query(
    "SELECT id, email, name, role FROM users WHERE email = $1",
    [email]
  );
  const user = result.rows[0] as { id: string; email: string; name: string; role: string } | undefined;
  if (!user) {
    return res.status(401).json({ error: "Invalid credentials" });
  }
  const token = jwt.sign({ sub: user.id, role: user.role }, config.jwtSecret, {
    expiresIn: "1h",
  });
  return res.json({
    token,
    user: { id: user.id, email: user.email, name: user.name, role: user.role },
  });
});

authRouter.post("/register", authLimiter, async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid registration payload" });
  }
  const { email, name } = parsed.data;
  const user = await prisma.user.update({
    where: { email },
    data: { name },
    select: { id: true, email: true, name: true, role: true },
  });
  return res.status(201).json(user);
});
