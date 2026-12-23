import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { checkRateLimit } from "@/lib/rate-limit";

const checkoutSchema = z.object({
  productId: z.string().min(1),
  quantity: z.number().int().min(1).max(10),
});

export async function POST(request: Request) {
  const session = await getServerSession();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!checkRateLimit(`checkout:${session.user.id}`, 10, 60_000)) {
    return NextResponse.json({ error: "Too many checkout requests" }, { status: 429 });
  }
  const parsed = checkoutSchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid checkout request" }, { status: 400 });
  }
  const order = await prisma.order.create({
    data: {
      userId: session.user.id,
      productId: parsed.data.productId,
      quantity: parsed.data.quantity,
      status: "pending",
    },
  });
  return NextResponse.json({ checkoutUrl: `/checkout/${order.id}`, order });
}
