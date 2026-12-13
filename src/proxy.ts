import { NextResponse, type NextRequest } from "next/server";

// Fast check only: no cookie means no access. Pages and actions fully verify the
// cookie with firebase-admin (see src/lib/auth.ts).
export function proxy(request: NextRequest) {
  if (!request.cookies.has("session")) {
    // Come back here after signing in (e.g. an invite link opened while signed out).
    const login = new URL("/login", request.url);
    const { pathname, search } = request.nextUrl;
    if (pathname !== "/dashboard") login.searchParams.set("next", pathname + search);
    return NextResponse.redirect(login);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/dashboard/:path*", "/workspace/:path*", "/join/:path*"],
};
