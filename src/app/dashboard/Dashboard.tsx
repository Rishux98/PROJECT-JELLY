"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { signout } from "@/app/auth/actions";
import { GridIcon, JellyIcon, LogoutIcon, MoreIcon, PencilIcon, PlusIcon, SearchIcon, StarIcon, TrashIcon, UploadIcon } from "@/app/icons";
import { Logo } from "@/app/Logo";
import { ThemeToggle, useTheme } from "@/app/ThemeToggle";
import { HelpButton, Tour, useTour, type TourStep } from "@/app/Tour";
import { IconButton, Tip, useDismiss } from "@/app/ui";
import { boardColor, isDarkColor, type WorkspaceRow } from "@/lib/canvas";
import { createWorkspace, deleteAccount, deleteWorkspace, importWorkspace, renameWorkspace, setStarred, updateProfile } from "./actions";

type Profile = { email: string; name: string; avatar: string };
type Run = (fn: () => Promise<unknown>) => void;

const TOUR: TourStep[] = [
  { target: "new-project", title: "New project", body: "Opens a blank board. Draw it yourself, or describe a process to the AI copilot and it draws the flowchart." },
  { target: "import", title: "Import", body: <>Opens a <code className="rounded bg-neutral-100 px-1 text-[13px]">.json</code> file exported from any JellyFlow board, yours or a teammate&apos;s.</> },
];

// The current minute, ticking once a minute; 0 while rendering on the server. "Edited 5 minutes
// ago" is formatted in the browser only: the server's clock and timezone are not the viewer's
// (formatting dates on the server once broke hydration: "PM" vs "pm").
const everyMinute = (cb: () => void) => { const id = setInterval(cb, 60_000); return () => clearInterval(id); };
const currentMinute = () => Math.floor(Date.now() / 60_000);

function editedLabel(iso: string | null, minute: number) {
  if (!iso) return "Never edited";
  const mins = minute - Math.floor(new Date(iso).getTime() / 60_000);
  const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  if (mins < 1) return "Edited just now";
  if (mins < 60) return `Edited ${rtf.format(-mins, "minute")}`;
  if (mins < 60 * 24) return `Edited ${rtf.format(-Math.floor(mins / 60), "hour")}`;
  if (mins < 60 * 24 * 7) return `Edited ${rtf.format(-Math.floor(mins / (60 * 24)), "day")}`;
  return `Edited ${new Date(iso).toLocaleDateString("en", { day: "numeric", month: "short", year: "numeric" })}`;
}

export default function Dashboard({ workspaces, profile }: { workspaces: WorkspaceRow[]; profile: Profile }) {
  const [tab, setTab] = useState<"all" | "starred">("all");
  const [query, setQuery] = useState("");
  const [showProfile, setShowProfile] = useState(false);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const fileInput = useRef<HTMLInputElement>(null);
  const tour = useTour("dashboard");
  const minute = useSyncExternalStore(everyMinute, currentMinute, () => 0);

  const list = workspaces.filter(
    (w) => (tab === "all" || w.data?.isStarred) && w.name.toLowerCase().includes(query.toLowerCase()),
  );
  const counts = { all: workspaces.length, starred: workspaces.filter((w) => w.data?.isStarred).length };

  const run: Run = (fn) =>
    start(async () => {
      setError("");
      try {
        const res = (await fn()) as { error?: string } | undefined;
        if (res?.error) setError(res.error);
      } catch (e) {
        // redirect() inside a server action surfaces as a thrown digest; let Next handle it.
        if (e instanceof Error && !("digest" in e)) setError(e.message);
        else throw e;
      }
    });
  const newProject = () => run(createWorkspace);
  const importProject = () => fileInput.current?.click();

  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 flex h-screen w-64 shrink-0 flex-col border-r border-tab-border bg-tab p-4">
        <div className="mb-6 flex items-center gap-2 px-1 text-xl font-bold text-primary"><Logo size={30} />JellyFlow
          <span className="ml-auto flex items-center gap-1"><ThemeToggle /><HelpButton onClick={tour.start} /></span>
        </div>
        <button data-tour="new-project" className="btn-primary flex items-center justify-center gap-2" disabled={pending} onClick={newProject}>
          <PlusIcon size={18} />New project
        </button>
        <button data-tour="import" className="btn-outline mt-2 flex items-center justify-center gap-2" disabled={pending} onClick={importProject}>
          <UploadIcon size={18} />Import
        </button>
        <input
          ref={fileInput} type="file" accept="application/json,.json" hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) { const text = await f.text(); run(() => importWorkspace(text)); }
          }}
        />
        <nav aria-label="Projects" className="mt-7 flex flex-col gap-0.5">
          <p className="px-3 pb-1.5 text-[11px] font-semibold tracking-wider text-neutral-400 uppercase">Projects</p>
          {(["all", "starred"] as const).map((t) => (
            <button key={t} onClick={() => setTab(t)} aria-current={tab === t ? "page" : undefined}
              className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm transition ${tab === t ? "bg-primary/10 font-semibold text-primary" : "text-neutral-700 hover:bg-neutral-100"}`}>
              {t === "all" ? <GridIcon size={18} /> : <StarIcon size={18} />}
              {t === "all" ? "All projects" : "Starred"}
              <span className="ml-auto text-xs font-medium text-neutral-400 tabular-nums">{counts[t]}</span>
            </button>
          ))}
        </nav>
        <div className="mt-auto flex items-center gap-2 border-t border-tab-border pt-4">
          <button className="flex min-w-0 flex-1 items-center gap-3 rounded-lg p-1 text-left hover:bg-neutral-50" onClick={() => setShowProfile(true)}
            aria-label="Edit profile">
            {profile.avatar ? (
              // eslint-disable-next-line @next/next/no-img-element -- avatars come from arbitrary OAuth/storage hosts
              <img src={profile.avatar} alt="" className="h-9 w-9 shrink-0 rounded-full object-cover" />
            ) : (
              <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/15 font-bold text-primary">
                {profile.name.charAt(0).toUpperCase() || "?"}
              </span>
            )}
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold">{profile.name}</span>
              <span className="block truncate text-xs text-neutral-500">{profile.email}</span>
            </span>
          </button>
          <form action={signout}><IconButton type="submit" label="Log out" tip="top-end"><LogoutIcon size={18} /></IconButton></form>
        </div>
      </aside>

      <main className="min-w-0 flex-1 px-8 py-7">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
          <h1 className="text-2xl font-bold">{tab === "all" ? "All projects" : "Starred projects"}</h1>
          <label className="relative block w-full max-w-xs">
            <SearchIcon size={18} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-neutral-400" />
            <input className="input pl-10" type="search" placeholder="Search projects" aria-label="Search projects" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
        </div>
        {error && <p role="alert" className="mb-4 rounded-lg bg-danger-soft p-3 text-sm text-danger-ink">{error}</p>}
        {list.length === 0 ? (
          <div className="flex flex-col items-center rounded-2xl border border-dashed border-tab-border px-6 py-16 text-center">
            {query ? <SearchIcon size={40} className="text-neutral-300" /> : tab === "starred" ? <StarIcon size={40} className="text-neutral-300" /> : <JellyIcon size={56} />}
            <h2 className="mt-4 text-lg font-bold">{query ? "No matching projects" : tab === "starred" ? "No starred projects" : "No projects yet"}</h2>
            <p className="mt-1 max-w-sm text-sm text-neutral-500">
              {query ? `No project name contains “${query}”.`
                : tab === "starred" ? "Star a project from its card to keep it here."
                : "Start a board and draw it yourself, or describe a process and let the AI copilot draw it."}
            </p>
            {!query && tab === "all" && (
              <div className="mt-5 flex gap-2">
                <button className="btn-primary flex items-center gap-2" disabled={pending} onClick={newProject}><PlusIcon size={18} />New project</button>
                <button className="btn-outline flex items-center gap-2" disabled={pending} onClick={importProject}><UploadIcon size={18} />Import</button>
              </div>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-5">
            {list.map((w) => <ProjectCard key={w.id} w={w} minute={minute} run={run} />)}
          </div>
        )}
      </main>

      {showProfile && <ProfileDialog profile={profile} onClose={() => setShowProfile(false)} run={run} />}
      <Tour steps={TOUR} open={tour.open} onClose={tour.close} />
    </div>
  );
}

function ProjectCard({ w, minute, run }: { w: WorkspaceRow; minute: number; run: Run }) {
  const [menu, setMenu] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const closeMenu = useCallback(() => setMenu(false), []);
  useDismiss(menuRef, menu, closeMenu);
  const starred = !!w.data?.isStarred;
  const theme = useTheme();
  // The thumbnail shows the board as it opens in this theme (see boardColor).
  const bg = boardColor(w.data?.backgroundColor ? `#${w.data.backgroundColor.slice(-6)}` : "#FFFFFF", theme);
  const dots = isDarkColor(bg) ? "rgba(255,255,255,0.14)" : "rgba(0,0,0,0.13)";
  const href = `/workspace/${w.id}`;

  return (
    <div className="relative rounded-xl border border-tab-border bg-tab transition hover:border-primary/40 hover:shadow-md">
      <Link href={href} tabIndex={-1} aria-hidden="true" className="block h-36 rounded-t-xl border-b border-tab-border"
        style={{ backgroundColor: bg, backgroundImage: `radial-gradient(${dots} 1px, transparent 1px)`, backgroundSize: "16px 16px" }} />
      <div className="flex items-center gap-0.5 py-2.5 pr-1.5 pl-3">
        <div className="min-w-0 flex-1">
          {renaming ? (
            <input autoFocus defaultValue={w.name} aria-label="Project name" maxLength={100}
              className="w-full rounded-md border border-primary bg-tab px-1.5 py-0.5 font-semibold outline-none"
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
                if (e.key === "Escape") { e.currentTarget.value = w.name; e.currentTarget.blur(); }
              }}
              onBlur={(e) => {
                setRenaming(false);
                const name = e.target.value.trim();
                if (name && name !== w.name) run(() => renameWorkspace(w.id, name));
              }} />
          ) : (
            <Link href={href} className="block truncate font-semibold hover:text-primary">{w.name}</Link>
          )}
          <div className="text-xs text-neutral-500">{minute ? editedLabel(w["last edited"], minute) : " "}</div>
        </div>
        <button aria-label={starred ? "Unstar" : "Star"} aria-pressed={starred} onClick={() => run(() => setStarred(w.id, !starred))}
          className={`group/tip relative flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition hover:bg-neutral-100 ${starred ? "text-amber-500" : "text-neutral-400 hover:text-neutral-700"}`}>
          <StarIcon size={18} filled={starred} />
          <Tip label={starred ? "Unstar" : "Star"} side="top" />
        </button>
        <div ref={menuRef} className="relative">
          <IconButton label="Project options" tip="top-end" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>
            <MoreIcon size={18} />
          </IconButton>
          {menu && (
            <div role="menu" className="absolute right-0 bottom-full z-10 mb-1 flex w-40 flex-col rounded-xl border border-tab-border bg-tab p-1 text-sm shadow-lg">
              <button role="menuitem" className="flex items-center gap-2 rounded-lg px-3 py-2 text-left hover:bg-neutral-50"
                onClick={() => { setMenu(false); setRenaming(true); }}><PencilIcon size={16} />Rename</button>
              <button role="menuitem" className="flex items-center gap-2 rounded-lg px-3 py-2 text-left text-danger hover:bg-danger-soft"
                onClick={() => { setMenu(false); setConfirming(true); }}><TrashIcon size={16} />Delete</button>
            </div>
          )}
        </div>
      </div>
      {confirming && (
        <ConfirmDialog title={`Delete “${w.name}”?`} body="The board and everything on it are deleted for good." action="Delete project"
          onCancel={() => setConfirming(false)} onConfirm={() => { setConfirming(false); run(() => deleteWorkspace(w.id)); }} />
      )}
    </div>
  );
}

function ConfirmDialog({ title, body, action, onCancel, onConfirm }: {
  title: string; body: string; action: string; onCancel: () => void; onConfirm: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onCancel(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);
  return (
    // Clicks stop here so they don't also reach a dialog underneath (the profile dialog).
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/30 p-4 dark:bg-black/60" onClick={(e) => { e.stopPropagation(); onCancel(); }}>
      <div role="alertdialog" aria-modal="true" aria-label={title} className="w-full max-w-sm rounded-2xl border border-tab-border bg-tab p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <h2 className="text-lg font-bold">{title}</h2>
        <p className="mt-1 text-sm text-neutral-500">{body}</p>
        <div className="mt-6 flex justify-end gap-2">
          <button className="btn-outline" onClick={onCancel} autoFocus>Cancel</button>
          <button className="btn bg-red-600 text-white hover:bg-red-700" onClick={onConfirm}>{action}</button>
        </div>
      </div>
    </div>
  );
}

function ProfileDialog({ profile, onClose, run }: { profile: Profile; onClose: () => void; run: Run }) {
  const [confirming, setConfirming] = useState(false);
  return (
    <div className="fixed inset-0 z-20 flex items-center justify-center bg-black/30 p-4 dark:bg-black/60" onClick={onClose}>
      <div role="dialog" aria-label="Edit profile" className="w-full max-w-md space-y-4 rounded-2xl border border-tab-border bg-tab p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <h2 className="text-xl font-bold">Edit profile</h2>
        <form className="space-y-3" action={(f) => { run(() => updateProfile(f)); onClose(); }}>
          <label className="block text-sm font-medium text-neutral-700">Name<input className="input mt-1.5 font-normal" name="name" defaultValue={profile.name} /></label>
          <label className="block text-sm font-medium text-neutral-700">Profile picture<input className="mt-1.5 block text-sm font-normal" name="avatar" type="file" accept="image/*" /></label>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-outline" onClick={onClose}>Cancel</button>
            <button className="btn-primary">Save</button>
          </div>
        </form>
        <div className="border-t border-tab-border pt-4">
          <button className="text-sm font-medium text-danger hover:text-danger-ink" onClick={() => setConfirming(true)}>Delete account</button>
        </div>
      </div>
      {confirming && (
        <ConfirmDialog title="Delete your account?" body="Your account and all your projects are deleted for good." action="Delete account"
          onCancel={() => setConfirming(false)} onConfirm={() => { setConfirming(false); run(deleteAccount); }} />
      )}
    </div>
  );
}
