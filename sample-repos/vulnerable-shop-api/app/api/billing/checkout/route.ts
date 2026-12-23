import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

// Vulnerable: billing endpoint with missing auth and missing input validation
export async function POST(request: Request) {
  const payload = await request.json();
  const order = await prisma.order.create({
    data: { total: payload.amount, status: "charged" },
  });
  return NextResponse.json({ checkoutUrl: `/checkout/${order.id}`, order });
}
