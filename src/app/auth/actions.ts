"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { safeNext, SESSION_COOKIE } from "@/lib/auth";
import { adminAuth } from "@/lib/firebase/admin";

const FIVE_DAYS = 5 * 24 * 60 * 60;

// Exchange a fresh Firebase ID token for an httpOnly session cookie.
export async function createSession(idToken: string, next?: string) {
  try {
    const claims = await adminAuth().verifyIdToken(idToken);
    // Only mint sessions right after a real sign-in, as Firebase recommends.
    if (Date.now() / 1000 - claims.auth_time > 5 * 60) return { error: "Please sign in again." };
    const session = await adminAuth().createSessionCookie(idToken, { expiresIn: FIVE_DAYS * 1000 });
    (await cookies()).set(SESSION_COOKIE, session, {
      httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: FIVE_DAYS,
    });
  } catch (e) {
    console.error("createSession failed:", e);
    // Show the real cause in development; keep production generic.
    const detail = process.env.NODE_ENV !== "production" && e instanceof Error ? ` (${e.message})` : "";
    return { error: `Could not sign in. Please try again.${detail}` };
  }
  redirect(safeNext(next));
}

export async function signout() {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) {
    try {
      const { sub } = await adminAuth().verifySessionCookie(token);
      await adminAuth().revokeRefreshTokens(sub);
    } catch {
      // Already invalid: clearing the cookie is enough.
    }
  }
  store.delete(SESSION_COOKIE);
  redirect("/login");
}
