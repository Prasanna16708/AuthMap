import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export async function GET() {
  const products = await prisma.product.findMany({
    select: { id: true, name: true, priceCents: true },
  });
  return NextResponse.json({ products });
}
