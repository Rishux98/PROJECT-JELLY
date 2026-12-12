"use client";

import Link from "next/link";
import { useActionState } from "react";
import { login, oauth, signup } from "@/app/auth/actions";

export default function AuthForm({ mode, urlError }: { mode: "login" | "signup"; urlError?: string }) {
  const [state, action, pending] = useActionState(mode === "login" ? login : signup, undefined);
  const isSignup = mode === "signup";

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold">{isSignup ? "Create your account" : "Welcome back"}</h1>
        <p className="mt-1 text-neutral-500">{isSignup ? "Start mapping your ideas." : "Log in to continue to your workspace."}</p>
      </div>

      <form action={action} className="space-y-3">
        {isSignup && (
          <>
            <input className="input" name="name" placeholder="Full name" required />
            <input className="input" name="username" placeholder="Username" required />
          </>
        )}
        <input className="input" name="email" type="email" placeholder="Email" autoComplete="email" required />
        <input className="input" name="password" type="password" placeholder="Password" autoComplete={isSignup ? "new-password" : "current-password"} required />
        {isSignup && <input className="input" name="confirm" type="password" placeholder="Confirm password" autoComplete="new-password" required />}
        {(state?.error || urlError) && <p role="alert" className="text-sm text-red-600">{state?.error ?? urlError}</p>}
        {state?.message && <p className="text-sm text-green-700">{state.message}</p>}
        <button className="btn-primary w-full" disabled={pending}>{pending ? "Please wait…" : isSignup ? "Sign up" : "Log in"}</button>
      </form>

      <div className="flex items-center gap-3 text-sm text-neutral-400"><hr className="flex-1" />or<hr className="flex-1" /></div>

      <form action={oauth} className="grid grid-cols-2 gap-3">
        <button className="btn-outline" name="provider" value="google">Google</button>
        <button className="btn-outline" name="provider" value="github">GitHub</button>
      </form>

      <p className="text-center text-sm text-neutral-500">
        {isSignup ? "Already have an account? " : "Don't have an account? "}
        <Link className="font-medium text-primary" href={isSignup ? "/login" : "/signup"}>{isSignup ? "Log in" : "Sign up"}</Link>
      </p>
    </div>
  );
}
