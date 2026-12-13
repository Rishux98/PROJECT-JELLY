import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { adminAuth } from "./firebase/admin";

export const SESSION_COOKIE = "session";

export type SessionUser = { uid: string; email: string };

// Verifies the Firebase session cookie (including revocation). Cached per request.
export const getUser = cache(async (): Promise<SessionUser | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  try {
    const claims = await adminAuth().verifySessionCookie(token, true);
    return { uid: claims.uid, email: claims.email ?? "" };
  } catch {
    return null;
  }
});

/** Where to go after signing in: a path on this site only (never "//host" or a full URL). */
export function safeNext(next: unknown) {
  return typeof next === "string" && /^\/(?![/\\])/.test(next) ? next : "/dashboard";
}

export async function requireUser() {
  const user = await getUser();
  if (!user) redirect("/login");
  return user;
}
