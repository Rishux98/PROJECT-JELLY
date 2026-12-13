"use client";

import { useEffect, useState, useTransition } from "react";
import { Check, Globe, Lock, UserCheck, X } from "lucide-react";
import type { LinkAccess, Role } from "@/lib/canvas";
import { Avatar } from "@/app/Avatar";
import { IconButton } from "@/app/ui";
import { answerRequest, getSharing, resetShareCode, setLinkAccess, setMemberRole, type Sharing } from "./share-actions";

const ACCESS: { value: LinkAccess; label: string; hint: string; Icon: typeof Lock }[] = [
  { value: "restricted", label: "Restricted", hint: "Only people added below can open this board.", Icon: Lock },
  { value: "anyone", label: "Anyone with the link", hint: "Anyone signed in with the link or code joins straight away.", Icon: Globe },
  { value: "approval", label: "Ask for approval", hint: "People with the link or code send a request; you let them in.", Icon: UserCheck },
];
const ROLE_LABEL: Record<Role | "owner", string> = { owner: "Owner", editor: "Can edit", viewer: "Can view" };

/** Figma-style sharing: invite link and code, general access, requests and members.
 *  onChanged tells the other open tabs (via the board channel) to re-check their access. */
export default function ShareDialog({ workspaceId, onClose, onChanged }: { workspaceId: string; onClose: () => void; onChanged: (requests: number) => void }) {
  const [s, setS] = useState<Sharing | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");
  const [pending, start] = useTransition();

  const run = (fn?: () => Promise<unknown>) =>
    start(async () => {
      setError("");
      try {
        if (fn) await fn();
        const next = await getSharing(workspaceId);
        setS(next);
        if (fn) onChanged(next.requests.length);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Something went wrong.");
      }
    });

  useEffect(() => { run(); }, []); // eslint-disable-line react-hooks/exhaustive-deps -- load once on open

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const link = s?.code ? `${location.origin}/join/${s.code}` : "";
  const copy = async (what: "link" | "code") => {
    await navigator.clipboard.writeText(what === "link" ? link : s!.code!);
    setCopied(what);
    setTimeout(() => setCopied(""), 1500);
  };
  const linkOff = s?.linkAccess === "restricted";
  const access = ACCESS.find((a) => a.value === s?.linkAccess) ?? ACCESS[0];
  const copiedMark = <><Check size={14} />Copied</>;

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/30 p-4 dark:bg-black/60" onClick={onClose}>
      <div role="dialog" aria-label="Share board" className="max-h-[90vh] w-full max-w-lg space-y-5 overflow-y-auto rounded-2xl border border-tab-border bg-tab p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-bold">Share board</h2>
          <IconButton label="Close" kbd="Esc" tip="bottom-end" onClick={onClose}><X size={18} /></IconButton>
        </div>
        {error && <p role="alert" className="rounded-lg bg-danger-soft p-3 text-sm text-danger-ink">{error}</p>}
        {!s ? <p className="text-sm text-neutral-500">{pending ? "Loading…" : ""}</p> : <>

          {/* invite link and code */}
          <section className="space-y-2">
            <h3 className="text-sm font-semibold">Invite link</h3>
            {s.code ? <>
              <div className={`flex gap-2 ${linkOff ? "opacity-50" : ""}`}>
                <input readOnly value={link} className="input text-sm" aria-label="Invite link" onFocus={(e) => e.target.select()} />
                <button className="btn-primary inline-flex shrink-0 items-center gap-1 px-3" disabled={linkOff} onClick={() => copy("link")}>{copied === "link" ? copiedMark : "Copy link"}</button>
              </div>
              <div className={`flex items-center gap-2 text-sm ${linkOff ? "opacity-50" : ""}`}>
                <span className="text-neutral-500">or join code</span>
                <code className="rounded bg-scaffold px-2 py-1 font-mono text-base font-semibold tracking-widest">{s.code}</code>
                <button className="inline-flex items-center gap-1 text-primary hover:underline disabled:no-underline" disabled={linkOff} onClick={() => copy("code")}>{copied === "code" ? copiedMark : "Copy"}</button>
                {s.isOwner && (
                  <button className="ml-auto text-neutral-500 hover:text-danger" disabled={pending}
                    onClick={() => confirm("Make a new link and code? The current ones stop working. People already on the board keep access.") && run(() => resetShareCode(workspaceId))}>
                    Reset link
                  </button>
                )}
              </div>
              {linkOff && <p className="text-xs text-neutral-500">The link is off while access is Restricted.</p>}
            </> : <p className="text-sm text-neutral-500">The owner has turned the invite link off.</p>}
          </section>

          {/* general access */}
          <section className="space-y-2">
            <h3 className="text-sm font-semibold">General access</h3>
            {s.isOwner ? <>
              <div className="flex items-center gap-2">
                <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-scaffold text-neutral-600"><access.Icon size={18} /></span>
                <select className="input text-sm" value={s.linkAccess} disabled={pending} aria-label="Who can join with the link"
                  onChange={(e) => run(() => setLinkAccess(workspaceId, e.target.value as LinkAccess, s.linkRole))}>
                  {ACCESS.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
                </select>
                {s.linkAccess === "anyone" && (
                  <select className="input w-36 text-sm" value={s.linkRole} disabled={pending} aria-label="Role for people who join"
                    onChange={(e) => run(() => setLinkAccess(workspaceId, s.linkAccess, e.target.value as Role))}>
                    <option value="viewer">Can view</option><option value="editor">Can edit</option>
                  </select>
                )}
              </div>
              <p className="text-xs text-neutral-500">{access.hint}</p>
            </> : <p className="flex items-center gap-2 text-sm text-neutral-600"><access.Icon size={16} className="shrink-0" />{access.label}. Only the owner can change access.</p>}
          </section>

          {/* access requests (owner only) */}
          {s.isOwner && s.requests.length > 0 && (
            <section className="space-y-2">
              <h3 className="text-sm font-semibold">Requests <span className="ml-1 rounded-full bg-primary px-2 py-0.5 text-xs text-white">{s.requests.length}</span></h3>
              {s.requests.map((r) => <RequestRow key={r.uid} r={r} defaultRole={s.linkRole} pending={pending}
                onAnswer={(role) => run(() => answerRequest(workspaceId, r.uid, role))} />)}
            </section>
          )}

          {/* members */}
          <section className="space-y-2">
            <h3 className="text-sm font-semibold">People with access</h3>
            <ul className="space-y-2">
              {s.members.map((m) => (
                <li key={m.uid} className="flex items-center gap-3">
                  <Avatar name={m.name} src={m.avatar} size={32} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{m.name}</div>
                    <div className="truncate text-xs text-neutral-500">{m.email}</div>
                  </div>
                  {s.isOwner && m.role !== "owner" ? (
                    <select className="select" value={m.role} disabled={pending} aria-label={`Access for ${m.name}`}
                      onChange={(e) => {
                        const v = e.target.value;
                        if (v === "remove" && !confirm(`Remove ${m.name} from this board?`)) return;
                        run(() => setMemberRole(workspaceId, m.uid, v === "remove" ? null : (v as Role)));
                      }}>
                      <option value="editor">Can edit</option><option value="viewer">Can view</option><option value="remove">Remove</option>
                    </select>
                  ) : <span className="text-sm text-neutral-500">{ROLE_LABEL[m.role]}</span>}
                </li>
              ))}
            </ul>
          </section>
        </>}
      </div>
    </div>
  );
}

function RequestRow({ r, defaultRole, pending, onAnswer }: {
  r: Sharing["requests"][number]; defaultRole: Role; pending: boolean; onAnswer: (role: Role | null) => void;
}) {
  const [role, setRole] = useState<Role>(defaultRole);
  return (
    <div className="flex items-center gap-3 rounded-xl bg-scaffold p-2">
      <Avatar name={r.name} src={r.avatar} size={32} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-medium">{r.name}</div>
        <div className="truncate text-xs text-neutral-500">{r.email}</div>
      </div>
      <select className="select" value={role} onChange={(e) => setRole(e.target.value as Role)} aria-label={`Role for ${r.name}`}>
        <option value="viewer">Can view</option><option value="editor">Can edit</option>
      </select>
      <button className="btn-primary px-3 py-1 text-sm" disabled={pending} onClick={() => onAnswer(role)}>Approve</button>
      <button className="px-2 text-sm text-neutral-500 hover:text-danger" disabled={pending} onClick={() => onAnswer(null)}>Deny</button>
    </div>
  );
}
