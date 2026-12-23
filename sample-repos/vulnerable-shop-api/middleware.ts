import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

// Misconfigured middleware: only logs requests and only matches /dashboard/*
export function middleware(request: NextRequest) {
  const response = NextResponse.next();
  response.headers.set("x-request-path", request.nextUrl.pathname);
  return response;
}

export const config = {
  matcher: ["/dashboard/:path*"],
};
