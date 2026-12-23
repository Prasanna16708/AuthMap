import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

// Vulnerable: missing auth check
export async function GET() {
  const orders = await prisma.order.findMany();
  return NextResponse.json({ orders });
}

// Vulnerable: missing auth check, missing input validation
export async function POST(request: Request) {
  const body = await request.json();
  const order = await prisma.order.create({
    data: body,
  });
  return NextResponse.json(order, { status: 201 });
}
