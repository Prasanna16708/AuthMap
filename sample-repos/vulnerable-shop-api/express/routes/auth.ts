import { Router } from "express";
import jwt from "jsonwebtoken";
import { pool, prisma } from "../../lib/db";
import { config } from "../../config";

export const authRouter = Router();

// Vulnerable: no rate limit, no input validation, SQL injection, weak secret, raw user exposure
authRouter.post("/login", async (req, res) => {
  const { email, password } = req.body;
  const result = await pool.query(
    `SELECT * FROM users WHERE email = '${email}' AND password = '${password}'`
  );
  const user = result.rows[0];
  if (!user) {
    return res.status(401).json({ error: "Invalid credentials" });
  }
  const token = jwt.sign({ sub: user.id }, config.jwtSecret, { expiresIn: "7d" });
  return res.json({ token, user });
});

// Vulnerable: no rate limit, no input validation, returns raw user record
authRouter.post("/register", async (req, res) => {
  const { email, name, password } = req.body;
  const user = await prisma.user.update({
    where: { email },
    data: { name, passwordHash: password },
  });
  return res.status(201).json(user);
});
