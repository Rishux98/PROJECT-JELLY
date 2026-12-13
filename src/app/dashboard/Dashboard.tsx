"use client";

import Link from "next/link";
import { useRef, useState, useSyncExternalStore, useTransition } from "react";
import { signout } from "@/app/auth/actions";
import { Logo } from "@/app/Logo";
import { HelpButton, Tour, useTour, type TourStep } from "@/app/Tour";
import { argbToCss, type WorkspaceRow } from "@/lib/canvas";
import { createWorkspace, deleteAccount, deleteWorkspace, importWorkspace, renameWorkspace, setStarred, updateProfile } from "./actions";

type Profile = { email: string; name: string; avatar: string };

const TOUR: TourStep[] = [
  {
    title: "Welcome to JellyFlow 👋",
    body: <>A shared whiteboard for flowcharts and ideas. Draw by hand, or just describe a process, typed or spoken in Hindi or English, and the AI copilot draws it for you. Here&apos;s a quick tour.</>,
  },
  { target: "new-project", title: "Start a project", body: "Every project is an infinite canvas. Create one and you land straight in it." },
  { target: "import", title: "Bring a board in", body: "Import a JellyFlow .json file exported from any board, yours or a teammate's." },
  { target: "tabs", title: "Star what matters", body: "Star projects from their card, then jump between all of them and your favourites here." },
  { target: "search", title: "Search", body: "Filter projects by name as you type." },
  { target: "profile", title: "Your profile", body: "Change your name and picture, or log out." },
  { target: "help", title: "Replay any time", body: "Open this tour again from the ? button. Each board has its own tour too." },
];

export default function Dashboard({ workspaces, profile }: { workspaces: WorkspaceRow[]; profile: Profile }) {
  const [tab, setTab] = useState<"all" | "starred">("all");
  const [query, setQuery] = useState("");
  const [showProfile, setShowProfile] = useState(false);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const fileInput = useRef<HTMLInputElement>(null);
  const tour = useTour("dashboard");

  const list = workspaces.filter(
    (w) => (tab === "all" || w.data?.isStarred) && w.name.toLowerCase().includes(query.toLowerCase()),
  );

  const run = (fn: () => Promise<unknown>) =>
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

  return (
    <div className="flex min-h-screen">
      <aside className="flex w-64 shrink-0 flex-col gap-2 border-r border-tab-border bg-tab p-4">
        <div className="mb-4 flex items-center gap-2 text-2xl font-bold text-primary"><Logo />JellyFlow<HelpButton className="ml-auto" onClick={tour.start} /></div>
        <button data-tour="new-project" className="btn-primary" disabled={pending} onClick={() => run(createWorkspace)}>+ Start new project</button>
        <button data-tour="import" className="btn-outline" disabled={pending} onClick={() => fileInput.current?.click()}>Import project</button>
        <input
          ref={fileInput} type="file" accept="application/json,.json" hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) { const text = await f.text(); run(() => importWorkspace(text)); }
          }}
        />
        <nav data-tour="tabs" className="mt-4 flex flex-col gap-1">
          {(["all", "starred"] as const).map((t) => (
            <button key={t} onClick={() => setTab(t)}
              className={`rounded-lg px-3 py-2 text-left capitalize ${tab === t ? "bg-primary/10 font-medium text-primary" : "hover:bg-neutral-100"}`}>
              {t === "all" ? "All projects" : "Starred"}
            </button>
          ))}
        </nav>
        <div data-tour="profile" className="mt-auto flex items-center gap-3 border-t border-tab-border pt-4">
          {profile.avatar ? (
            // eslint-disable-next-line @next/next/no-img-element -- avatars come from arbitrary OAuth/storage hosts
            <img src={profile.avatar} alt="" className="h-9 w-9 rounded-full object-cover" />
          ) : (
            <span aria-hidden className="flex h-9 w-9 items-center justify-center rounded-full bg-primary/15 font-bold text-primary">
              {profile.name.charAt(0).toUpperCase() || "?"}
            </span>
          )}
          <button className="min-w-0 flex-1 text-left" onClick={() => setShowProfile(true)}>
            <div className="truncate font-medium">{profile.name}</div>
            <div className="truncate text-xs text-neutral-500">{profile.email}</div>
          </button>
          <form action={signout}><button className="text-sm text-neutral-500 hover:text-primary">Log out</button></form>
        </div>
      </aside>

      <main className="flex-1 p-8">
        <div className="mb-6 flex items-center justify-between gap-4">
          <h1 className="text-2xl font-bold">{tab === "all" ? "All projects" : "Starred projects"}</h1>
          <input data-tour="search" className="input max-w-xs" placeholder="Search projects" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        {error && <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        {list.length === 0 ? (
          <div className="rounded-xl border border-dashed border-tab-border p-16 text-center text-neutral-500">
            {tab === "starred" ? "No starred projects yet." : "No projects yet. Start a new one!"}
          </div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-5">
            {list.map((w) => <ProjectCard key={w.id} w={w} run={run} />)}
          </div>
        )}
      </main>

      {showProfile && <ProfileDialog profile={profile} onClose={() => setShowProfile(false)} run={run} />}
      <Tour steps={TOUR} open={tour.open} onClose={tour.close} />
    </div>
  );
}

const noop = () => () => {};

function ProjectCard({ w, run }: { w: WorkspaceRow; run: (fn: () => Promise<unknown>) => void }) {
  const [menu, setMenu] = useState(false);
  const starred = !!w.data?.isStarred;
  const bg = w.data?.backgroundColor ? argbToCss(w.data.backgroundColor.replace("#", "")) : "#ffffff";
  // Format in the browser only: the server's locale and timezone differ from the viewer's,
  // which made hydration fail ("PM" vs "pm") and would show server time once deployed.
  const inBrowser = useSyncExternalStore(noop, () => true, () => false);
  const edited = !w["last edited"] ? "Never" : inBrowser ? new Date(w["last edited"]).toLocaleString() : "…";

  return (
    <div className="group relative overflow-hidden rounded-xl border border-tab-border bg-tab">
      <Link href={`/workspace/${w.id}`} className="block h-36 border-b border-tab-border" style={{ background: bg }} aria-label={`Open ${w.name}`} />
      <div className="flex items-start justify-between gap-2 p-3">
        <div className="min-w-0">
          <div className="truncate font-medium">{w.name}</div>
          <div className="text-xs text-neutral-500">Edited {edited}</div>
        </div>
        <button aria-label={starred ? "Unstar" : "Star"} className={starred ? "text-primary" : "text-neutral-300 hover:text-primary"}
          onClick={() => run(() => setStarred(w.id, !starred))}>★</button>
        <button aria-label="Project options" className="px-1 text-neutral-500" onClick={() => setMenu(!menu)}>⋮</button>
      </div>
      {menu && (
        <div className="absolute right-3 bottom-14 z-10 flex w-36 flex-col rounded-lg border border-tab-border bg-white py-1 text-sm shadow-lg">
          <button className="px-3 py-2 text-left hover:bg-neutral-50" onClick={() => {
            setMenu(false);
            const name = prompt("Rename project", w.name);
            if (name !== null) run(() => renameWorkspace(w.id, name));
          }}>Rename</button>
          <button className="px-3 py-2 text-left text-red-600 hover:bg-neutral-50" onClick={() => {
            setMenu(false);
            if (confirm(`Delete "${w.name}"? This cannot be undone.`)) run(() => deleteWorkspace(w.id));
          }}>Delete</button>
        </div>
      )}
    </div>
  );
}

function ProfileDialog({ profile, onClose, run }: { profile: Profile; onClose: () => void; run: (fn: () => Promise<unknown>) => void }) {
  return (
    <div className="fixed inset-0 z-20 flex items-center justify-center bg-black/30 p-4" onClick={onClose}>
      <div role="dialog" aria-label="Edit profile" className="w-full max-w-md space-y-4 rounded-xl bg-white p-6" onClick={(e) => e.stopPropagation()}>
        <h2 className="text-xl font-bold">Edit profile</h2>
        <form className="space-y-3" action={(f) => { run(() => updateProfile(f)); onClose(); }}>
          <label className="block text-sm">Name<input className="input mt-1" name="name" defaultValue={profile.name} /></label>
          <label className="block text-sm">Profile picture<input className="mt-1 block text-sm" name="avatar" type="file" accept="image/*" /></label>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-outline" onClick={onClose}>Cancel</button>
            <button className="btn-primary">Save</button>
          </div>
        </form>
        <div className="border-t border-tab-border pt-4">
          <button className="text-sm text-red-600" onClick={() => {
            if (confirm("Delete your account and all projects? This cannot be undone.")) run(deleteAccount);
          }}>Delete account</button>
        </div>
      </div>
    </div>
  );
}
