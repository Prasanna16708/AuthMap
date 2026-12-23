import { Router } from "express";
import { pool, prisma } from "../../lib/db";

export const ordersRouter = Router();

// Vulnerable: missing auth, missing input validation
ordersRouter.post("/", async (req, res) => {
  const order = await prisma.order.create({
    data: req.body,
  });
  return res.status(201).json(order);
});

// Vulnerable: missing auth, IDOR, SQL template literal injection
ordersRouter.delete("/:id", async (req, res) => {
  const orderId = req.params.id;
  await pool.query(`DELETE FROM orders WHERE id = '${orderId}'`);
  return res.json({ deleted: orderId });
});
