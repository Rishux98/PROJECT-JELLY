"use client";

import Link from "next/link";
import { useState } from "react";
import {
  createUserWithEmailAndPassword, GithubAuthProvider, GoogleAuthProvider, signInWithEmailAndPassword,
  signInWithPopup, signOut, updateProfile, type UserCredential,
} from "firebase/auth";
import { createSession } from "@/app/auth/actions";
import { GitHubIcon, GoogleIcon } from "@/app/icons";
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
        <h1 className="text-[28px] font-bold tracking-tight">{isSignup ? "Create your account" : "Welcome back"}</h1>
        <p className="mt-1 text-neutral-500">{isSignup ? "Sketch flowcharts yourself, or describe them and let AI draw." : "Log in to continue to your boards."}</p>
      </div>

      <div className="space-y-2.5">
        <button className="btn-outline flex w-full items-center justify-center gap-2.5" disabled={pending}
          onClick={() => run((auth) => signInWithPopup(auth, new GoogleAuthProvider()))}><GoogleIcon size={18} />Continue with Google</button>
        <button className="btn-outline flex w-full items-center justify-center gap-2.5" disabled={pending}
          onClick={() => run((auth) => signInWithPopup(auth, new GithubAuthProvider()))}><GitHubIcon size={18} />Continue with GitHub</button>
      </div>

      <div className="flex items-center gap-3 text-xs text-neutral-400"><hr className="flex-1 border-tab-border" />or with email<hr className="flex-1 border-tab-border" /></div>

      <form onSubmit={onSubmit} className="space-y-3.5">
        {isSignup && <Field label="Full name" name="name" autoComplete="name" />}
        <Field label="Email" name="email" type="email" placeholder="you@example.com" autoComplete="email" />
        <Field label="Password" name="password" type="password" autoComplete={isSignup ? "new-password" : "current-password"}
          placeholder={isSignup ? "At least 8 characters" : undefined} />
        {isSignup && <Field label="Confirm password" name="confirm" type="password" autoComplete="new-password" />}
        {error && <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger-ink">{error}</p>}
        <button className="btn-primary w-full" disabled={pending}>{pending ? "Please wait…" : isSignup ? "Create account" : "Log in"}</button>
      </form>

      <p className="text-center text-sm text-neutral-500">
        {isSignup ? "Already have an account? " : "Don't have an account? "}
        <Link className="font-medium text-primary"
          href={`${isSignup ? "/login" : "/signup"}${next !== "/dashboard" ? `?next=${encodeURIComponent(next)}` : ""}`}>{isSignup ? "Log in" : "Sign up"}</Link>
      </p>
    </div>
  );
}

function Field({ label, ...input }: { label: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="block text-sm font-medium text-neutral-700">
      {label}
      <input className="input mt-1.5 font-normal" required {...input} />
    </label>
  );
}
