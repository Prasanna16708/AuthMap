import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

// Vulnerable: auth endpoint with no rate limit and no input validation
export async function POST(request: Request) {
  const { email } = await request.json();
  const user = await prisma.user.findUnique({ where: { email } });
  return NextResponse.json({ sent: Boolean(user) });
}
