import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { checkRateLimit } from "@/lib/rate-limit";

const resetPasswordSchema = z.object({
  email: z.string().email(),
});

export async function POST(request: Request) {
  const clientIp = request.headers.get("x-forwarded-for") || "unknown";
  if (!checkRateLimit(`reset:${clientIp}`, 5, 15 * 60_000)) {
    return NextResponse.json({ error: "Too many reset requests" }, { status: 429 });
  }
  const parsed = resetPasswordSchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json({ error: "Valid email is required" }, { status: 400 });
  }
  const user = await prisma.user.findUnique({
    where: { email: parsed.data.email },
    select: { id: true },
  });
  return NextResponse.json({ sent: Boolean(user) });
}
