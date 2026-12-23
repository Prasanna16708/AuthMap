import { Router } from "express";
import { z } from "zod";
import { pool, prisma } from "../../lib/db";
import type { AuthenticatedRequest } from "../middleware/auth";

export const ordersRouter = Router();

const createOrderSchema = z.object({
  productId: z.string().min(1),
  quantity: z.number().int().min(1).max(20),
});

ordersRouter.post("/", async (req: AuthenticatedRequest, res) => {
  const parsed = createOrderSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid order request" });
  }
  const order = await prisma.order.create({
    data: {
      userId: req.user?.id,
      productId: parsed.data.productId,
      quantity: parsed.data.quantity,
      status: "pending",
    },
  });
  return res.status(201).json(order);
});

ordersRouter.delete("/:id", async (req: AuthenticatedRequest, res) => {
  const orderId = req.params.id;
  await pool.query("DELETE FROM orders WHERE id = $1 AND user_id = $2", [
    orderId,
    req.user?.id,
  ]);
  return res.json({ deleted: orderId });
});
