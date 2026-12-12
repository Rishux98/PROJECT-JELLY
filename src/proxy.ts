import { NextResponse, type NextRequest } from "next/server";

// Fast check only: no cookie means no access. Pages and actions fully verify the
// cookie with firebase-admin (see src/lib/auth.ts).
export function proxy(request: NextRequest) {
  if (!request.cookies.has("session")) return NextResponse.redirect(new URL("/login", request.url));
  return NextResponse.next();
}

export const config = {
  matcher: ["/dashboard/:path*", "/workspace/:path*"],
};
