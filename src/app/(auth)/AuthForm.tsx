"use client";

import Link from "next/link";
import { useState } from "react";
import {
  createUserWithEmailAndPassword, GithubAuthProvider, GoogleAuthProvider, signInWithEmailAndPassword,
  signInWithPopup, signOut, updateProfile, type UserCredential,
} from "firebase/auth";
import { createSession } from "@/app/auth/actions";
import { firebaseAuth } from "@/lib/firebase/client";

// "auth/invalid-credential" -> "Invalid credential."
const message = (e: unknown) => {
  const code = (e as { code?: string })?.code;
  if (code === "auth/invalid-credential") return "Wrong email or password.";
  if (code === "auth/popup-closed-by-user") return "";
  return code ? code.replace("auth/", "").replaceAll("-", " ").replace(/^./, (c) => c.toUpperCase()) + "." : "Something went wrong.";
};

export default function AuthForm({ mode, urlError, next = "/dashboard" }: { mode: "login" | "signup"; urlError?: string; next?: string }) {
  const [error, setError] = useState(urlError ?? "");
  const [pending, setPending] = useState(false);
  const isSignup = mode === "signup";

  async function run(signIn: (auth: Awaited<ReturnType<typeof firebaseAuth>>) => Promise<UserCredential>) {
    setPending(true);
    setError("");
    try {
      const auth = await firebaseAuth();
      const cred = await signIn(auth);
      const idToken = await cred.user.getIdToken(true);
      await signOut(auth); // the server session cookie takes over from here
      const res = await createSession(idToken, next); // redirects to `next` on success
      if (res?.error) setError(res.error);
    } catch (e) {
      if (e instanceof Error && "digest" in e) throw e; // let Next handle the redirect
      setError(message(e));
    }
    setPending(false);
  }

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const email = String(f.get("email")), password = String(f.get("password"));
    if (!isSignup) return run((auth) => signInWithEmailAndPassword(auth, email, password));
    if (password.length < 8) return setError("Password must be at least 8 characters.");
    if (password !== f.get("confirm")) return setError("Passwords do not match.");
    run(async (auth) => {
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      await updateProfile(cred.user, { displayName: String(f.get("name")).trim() });
      return cred;
    });
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold">{isSignup ? "Create your account" : "Welcome back"}</h1>
        <p className="mt-1 text-neutral-500">{isSignup ? "Start mapping your ideas." : "Log in to continue to your workspace."}</p>
      </div>

      <form onSubmit={onSubmit} className="space-y-3">
        {isSignup && <input className="input" name="name" placeholder="Full name" autoComplete="name" required />}
        <input className="input" name="email" type="email" placeholder="Email" autoComplete="email" required />
        <input className="input" name="password" type="password" placeholder="Password" autoComplete={isSignup ? "new-password" : "current-password"} required />
        {isSignup && <input className="input" name="confirm" type="password" placeholder="Confirm password" autoComplete="new-password" required />}
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <button className="btn-primary w-full" disabled={pending}>{pending ? "Please wait…" : isSignup ? "Sign up" : "Log in"}</button>
      </form>

      <div className="flex items-center gap-3 text-sm text-neutral-400"><hr className="flex-1" />or<hr className="flex-1" /></div>

      <div className="grid grid-cols-2 gap-3">
        <button className="btn-outline" disabled={pending} onClick={() => run((auth) => signInWithPopup(auth, new GoogleAuthProvider()))}>Google</button>
        <button className="btn-outline" disabled={pending} onClick={() => run((auth) => signInWithPopup(auth, new GithubAuthProvider()))}>GitHub</button>
      </div>

      <p className="text-center text-sm text-neutral-500">
        {isSignup ? "Already have an account? " : "Don't have an account? "}
        <Link className="font-medium text-primary"
          href={`${isSignup ? "/login" : "/signup"}${next !== "/dashboard" ? `?next=${encodeURIComponent(next)}` : ""}`}>{isSignup ? "Log in" : "Sign up"}</Link>
      </p>
    </div>
  );
}
