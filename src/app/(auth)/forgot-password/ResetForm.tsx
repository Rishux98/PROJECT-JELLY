"use client";

import Link from "next/link";
import { useState } from "react";
import { sendPasswordResetEmail } from "firebase/auth";
import { firebaseAuth } from "@/lib/firebase/client";
import { Field } from "../AuthForm";

// Firebase sends the email and hosts the "choose a new password" page; its Continue button
// brings the person back to our login.
export default function ResetForm({ initialEmail }: { initialEmail: string }) {
  const [email, setEmail] = useState(initialEmail);
  const [sentTo, setSentTo] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const to = email.trim();
    setPending(true);
    setError("");
    try {
      const auth = await firebaseAuth();
      const login = `${location.origin}/login`;
      try {
        await sendPasswordResetEmail(auth, to, { url: login });
      } catch (err) {
        // A domain not yet listed under Firebase -> Authorized domains rejects the return link:
        // still send the email, just without the "Continue" link back to us.
        if ((err as { code?: string })?.code !== "auth/unauthorized-continue-uri") throw err;
        await sendPasswordResetEmail(auth, to);
      }
      setSentTo(to);
    } catch (err) {
      const code = (err as { code?: string })?.code;
      // Never say whether an account exists for this email: that would let anyone check.
      if (code === "auth/user-not-found") setSentTo(to);
      else setError(
        code === "auth/invalid-email" ? "That doesn't look like an email address."
        : code === "auth/too-many-requests" ? "Too many tries. Please wait a few minutes and try again."
        : code === "auth/network-request-failed" ? "No connection. Check your internet and try again."
        : "Couldn't send the email. Please try again.",
      );
    }
    setPending(false);
  }

  if (sentTo)
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-[28px] font-bold tracking-tight">Check your email</h1>
          <p className="mt-2 text-neutral-500">
            If there&apos;s a JellyFlow account for <b className="font-medium text-neutral-700 break-all">{sentTo}</b>, a link to reset the password is on its way.
            It can take a minute; check your spam folder too.
          </p>
        </div>
        <Link href="/login" className="btn-primary block w-full text-center">Back to log in</Link>
        <p className="text-center text-sm text-neutral-500">
          Didn&apos;t get it? <button className="font-medium text-primary hover:underline" onClick={() => setSentTo("")}>Try again</button>
        </p>
      </div>
    );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[28px] font-bold tracking-tight">Reset your password</h1>
        <p className="mt-1 text-neutral-500">Enter the email you log in with and we&apos;ll send you a link to choose a new password.</p>
      </div>
      <form onSubmit={onSubmit} className="space-y-3.5">
        <Field label="Email" name="email" type="email" placeholder="you@example.com" autoComplete="email" autoFocus
          value={email} onChange={(e) => setEmail(e.target.value)} />
        {error && <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger-ink">{error}</p>}
        <button className="btn-primary w-full" disabled={pending}>{pending ? "Sending…" : "Send reset link"}</button>
      </form>
      <p className="text-center text-sm text-neutral-500">
        Remembered it? <Link className="font-medium text-primary" href="/login">Back to log in</Link>
      </p>
    </div>
  );
}
