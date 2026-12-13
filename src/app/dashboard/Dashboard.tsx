"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore, useTransition } from "react";
import {
  ChevronRight, Copy, Download, EllipsisVertical, ExternalLink, FolderOpen, Pencil, Plus, Star, StarOff, Trash2, Upload,
} from "lucide-react";
import { signout } from "@/app/auth/actions";
import { Logo } from "@/app/Logo";
import { HelpButton, Tour, useTour, type TourStep } from "@/app/Tour";
import { argbToCss, type CanvasObject, type WorkspaceRow } from "@/lib/canvas";
import { DOWNLOADS, downloadPicture, downloadProjectFile, type PictureFormat } from "@/lib/board-export";
import { BoardPicture, boardBox } from "@/app/workspace/[workspace_id]/BoardPicture";
import {
  createWorkspace, deleteAccount, deleteWorkspace, duplicateWorkspace, importWorkspace, renameWorkspace, setStarred, updateProfile,
} from "./actions";

type Profile = { email: string; name: string; avatar: string };

const TOUR: TourStep[] = [
  {
    title: "Welcome to JellyFlow",
    body: <>A shared whiteboard for flowcharts and ideas. Draw by hand, or just describe a process, typed or spoken in Hindi or English, and the AI copilot draws it for you. Here&apos;s a quick tour.</>,
  },
  { target: "new-project", title: "Start a project", body: "Every project is an infinite canvas. Create one and you land straight in it." },
  { target: "import", title: "Bring a board in", body: "Import a JellyFlow .json file exported from any board, yours or a teammate's." },
  { target: "tabs", title: "Star what matters", body: "Star projects from their card, then jump between all of them and your favourites here." },
  { target: "search", title: "Search", body: "Filter projects by name as you type." },
  { target: "profile", title: "Your profile", body: "Change your name and picture, or log out." },
  { target: "help", title: "Replay any time", body: "Open this tour again from the help button. Each board has its own tour too." },
];

export default function Dashboard({ workspaces, contents, profile }: {
  workspaces: WorkspaceRow[]; contents: Record<string, CanvasObject[]>; profile: Profile;
}) {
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
        <button data-tour="new-project" className="btn-primary inline-flex items-center justify-center gap-1.5" disabled={pending} onClick={() => run(createWorkspace)}>
          <Plus size={17} />Start new project
        </button>
        <button data-tour="import" className="btn-outline inline-flex items-center justify-center gap-1.5" disabled={pending} onClick={() => fileInput.current?.click()}>
          <Upload size={16} />Import project
        </button>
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
            {list.map((w) => <ProjectCard key={w.id} w={w} objects={contents[w.id] ?? []} run={run} />)}
          </div>
        )}
      </main>

      {showProfile && <ProfileDialog profile={profile} onClose={() => setShowProfile(false)} run={run} />}
      <Tour steps={TOUR} open={tour.open} onClose={tour.close} />
    </div>
  );
}

const noop = () => () => {};

function ProjectCard({ w, objects, run }: { w: WorkspaceRow; objects: CanvasObject[]; run: (fn: () => Promise<unknown>) => void }) {
  const [menu, setMenu] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState("");
  const picture = useRef<SVGSVGElement>(null);
  const starred = !!w.data?.isStarred;
  const bg = w.data?.backgroundColor ? argbToCss(w.data.backgroundColor.replace("#", "")) : "#ffffff";
  const empty = !boardBox(objects);
  // Format in the browser only: the server's locale and timezone differ from the viewer's,
  // which made hydration fail ("PM" vs "pm") and would show server time once deployed.
  const inBrowser = useSyncExternalStore(noop, () => true, () => false);
  const edited = !w["last edited"] ? "Never" : inBrowser ? new Date(w["last edited"]).toLocaleString() : "…";

  async function download(format: PictureFormat | "json") {
    setMenu(false);
    if (format === "json") return downloadProjectFile(w, objects);
    if (!picture.current) return;
    setBusy("Preparing download…");
    try {
      await downloadPicture(picture.current, boardBox(objects)!, bg, w.name, format);
      setBusy("");
    } catch (e) {
      setBusy(`Download failed: ${e instanceof Error ? e.message : "unknown error"}`);
    }
  }

  return (
    <div className="group relative rounded-xl border border-tab-border bg-tab">
      <Link href={`/workspace/${w.id}`} aria-label={`Open ${w.name}`} style={{ background: bg }}
        className="flex h-36 items-center justify-center overflow-hidden rounded-t-xl border-b border-tab-border">
        {empty ? (
          <span className="text-xs text-neutral-400">Empty board</span>
        ) : (
          <BoardPicture ref={picture} objects={objects} background={bg} className="pointer-events-none h-full w-full p-2" />
        )}
      </Link>
      <div className="flex items-start justify-between gap-2 p-3">
        <div className="min-w-0 flex-1">
          {renaming ? (
            <RenameField name={w.name} onDone={(name) => {
              setRenaming(false);
              if (name !== null && name.trim() && name.trim() !== w.name) run(() => renameWorkspace(w.id, name));
            }} />
          ) : (
            <div className="truncate font-medium" onDoubleClick={() => setRenaming(true)} title="Double-click to rename">{w.name}</div>
          )}
          <div className="text-xs text-neutral-500">{busy || `Edited ${edited}`}</div>
        </div>
        <button aria-label={starred ? "Unstar" : "Star"} aria-pressed={starred}
          className={`flex h-7 w-7 items-center justify-center rounded hover:bg-neutral-100 ${starred ? "text-primary" : "text-neutral-300 hover:text-primary"}`}
          onClick={() => run(() => setStarred(w.id, !starred))}><Star size={16} fill={starred ? "currentColor" : "none"} /></button>
        <div className="relative">
          <button aria-label="Project options" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(!menu)}
            className={`flex h-7 w-7 items-center justify-center rounded text-neutral-500 hover:bg-neutral-100 ${menu ? "bg-neutral-100" : ""}`}><EllipsisVertical size={16} /></button>
          {menu && (
            <ProjectMenu w={w} starred={starred} empty={empty} onClose={() => setMenu(false)}
              onRename={() => { setMenu(false); setRenaming(true); }}
              onCopy={() => { setMenu(false); run(() => duplicateWorkspace(w.id)); }}
              onStar={() => { setMenu(false); run(() => setStarred(w.id, !starred)); }}
              onDownload={download}
              onDelete={() => { setMenu(false); setConfirmDelete(true); }} />
          )}
        </div>
      </div>
      {confirmDelete && (
        <Dialog title={`Delete "${w.name}"?`} onClose={() => setConfirmDelete(false)}>
          <p className="text-sm text-neutral-600">The board and everything on it will be deleted. This cannot be undone.</p>
          <p className="text-sm text-neutral-600">Tip: download it as a JellyFlow file first to keep a copy.</p>
          <div className="flex justify-end gap-2 pt-2">
            <button className="btn-outline" autoFocus onClick={() => setConfirmDelete(false)}>Cancel</button>
            <button className="rounded-lg bg-red-600 px-4 py-2 font-medium text-white hover:bg-red-700"
              onClick={() => { setConfirmDelete(false); run(() => deleteWorkspace(w.id)); }}>Delete</button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

// The project's menu, laid out like Paint's File menu: open, rename, copy, "Download as" with a
// list of formats beside it, and delete at the bottom. Esc or a click outside closes it.
function ProjectMenu({ w, starred, empty, onClose, onRename, onCopy, onStar, onDownload, onDelete }: {
  w: WorkspaceRow; starred: boolean; empty: boolean; onClose: () => void; onRename: () => void; onCopy: () => void;
  onStar: () => void; onDownload: (format: PictureFormat | "json") => void; onDelete: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [sub, setSub] = useState(false);
  const [side, setSide] = useState<"left" | "right">("right");
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  useEffect(() => {
    const el = ref.current!;
    el.querySelector<HTMLElement>("[role=menuitem]")?.focus();
    // Open the "Download as" list on whichever side has room.
    setSide(el.getBoundingClientRect().right + 260 > window.innerWidth ? "left" : "right");
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close.current(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Up and down arrows move between the items, as in a desktop menu.
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const items = [...ref.current!.querySelectorAll<HTMLElement>("[role=menuitem]:not([disabled])")];
    const i = items.indexOf(document.activeElement as HTMLElement);
    items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
  };
  const item = "flex w-full items-center gap-3 px-3 py-1.5 text-left text-sm hover:bg-neutral-50 focus:bg-neutral-100 focus:outline-none disabled:opacity-40";
  const icon = "shrink-0 text-neutral-500";
  return <>
    <div className="fixed inset-0 z-20" onClick={onClose} />
    <div ref={ref} role="menu" aria-label={`${w.name} options`} onKeyDown={onKeyDown}
      className="absolute top-full right-0 z-30 mt-1 w-52 rounded-xl border border-tab-border bg-white py-1 shadow-lg">
      <Link role="menuitem" href={`/workspace/${w.id}`} className={item}><FolderOpen size={15} className={icon} />Open</Link>
      <a role="menuitem" href={`/workspace/${w.id}`} target="_blank" rel="noopener" className={item} onClick={onClose}><ExternalLink size={15} className={icon} />Open in new tab</a>
      <div className="my-1 border-t border-tab-border" />
      <button role="menuitem" className={item} onClick={onRename}><Pencil size={15} className={icon} />Rename</button>
      <button role="menuitem" className={item} onClick={onCopy}><Copy size={15} className={icon} />Make a copy</button>
      <button role="menuitem" className={item} onClick={onStar}>
        {starred ? <StarOff size={15} className={icon} /> : <Star size={15} className={icon} />}{starred ? "Remove star" : "Add star"}
      </button>
      <div className="my-1 border-t border-tab-border" />
      <div className="relative" onMouseEnter={() => setSub(true)} onMouseLeave={() => setSub(false)}>
        <button role="menuitem" aria-haspopup="menu" aria-expanded={sub} className={item}
          onClick={() => setSub(!sub)} onKeyDown={(e) => { if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); setSub(true); } }}>
          <Download size={15} className={icon} />Download as<ChevronRight size={14} className="ml-auto text-neutral-400" />
        </button>
        {sub && (
          <div role="menu" aria-label="Download as"
            className={`absolute top-0 z-40 w-64 rounded-xl border border-tab-border bg-white py-1 shadow-lg ${side === "right" ? "left-full ml-1" : "right-full mr-1"}`}>
            {DOWNLOADS.map((d) => {
              const off = empty && d.format !== "json";
              return (
                <button key={d.format} role="menuitem" disabled={off} className={`${item} flex-col items-start gap-0`} onClick={() => onDownload(d.format)}>
                  <span>{d.label}</span>
                  <span className="text-xs text-neutral-500">{off ? "The board is empty" : d.hint}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
      <div className="my-1 border-t border-tab-border" />
      <button role="menuitem" className={`${item} text-red-600`} onClick={onDelete}><Trash2 size={15} className="shrink-0" />Delete</button>
    </div>
  </>;
}

function RenameField({ name, onDone }: { name: string; onDone: (name: string | null) => void }) {
  const done = useRef(false);
  const finish = (value: string | null) => { if (!done.current) { done.current = true; onDone(value); } };
  return (
    <input aria-label="Project name" defaultValue={name} maxLength={120} autoFocus onFocus={(e) => e.target.select()}
      className="w-full rounded border border-primary px-1 py-0.5 font-medium outline-none"
      onBlur={(e) => finish(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") finish(e.currentTarget.value);
        if (e.key === "Escape") finish(null);
      }} />
  );
}

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/30 p-4" onClick={onClose}>
      <div role="alertdialog" aria-label={title} className="w-full max-w-sm space-y-3 rounded-xl bg-white p-6" onClick={(e) => e.stopPropagation()}>
        <h2 className="text-lg font-bold break-words">{title}</h2>
        {children}
      </div>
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
