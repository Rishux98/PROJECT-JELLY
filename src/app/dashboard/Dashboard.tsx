"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, useTransition } from "react";
import {
  ChevronRight, Copy, Download, EllipsisVertical, ExternalLink, FolderOpen, Hourglass, LayoutGrid, LogOut, Pencil, Plus, Search, Star,
  StarOff, Trash2, Upload, Users,
} from "lucide-react";
import { signout } from "@/app/auth/actions";
import { JellyIcon } from "@/app/icons";
import { cancelRequest, leaveBoard } from "@/app/join/actions";
import { Logo } from "@/app/Logo";
import { ThemeToggle, useTheme } from "@/app/ThemeToggle";
import { HelpButton, Tour, useTour, type TourStep } from "@/app/Tour";
import { IconButton } from "@/app/ui";
import { StatusAvatar } from "@/app/Avatar";
import { useOnline } from "@/lib/online";
import { boardColor, isDarkColor, type CanvasObject, type Role, type WorkspaceRow } from "@/lib/canvas";
import { DOWNLOADS, downloadPicture, downloadProjectFile, type PictureFormat } from "@/lib/board-export";
import { BoardPicture, boardBox } from "@/app/workspace/[workspace_id]/BoardPicture";
import {
  createWorkspace, deleteAccount, deleteWorkspace, duplicateWorkspace, importWorkspace, renameWorkspace, setStarred, updateProfile,
} from "./actions";

type Profile = { uid: string; email: string; name: string; avatar: string };
export type Teammate = { uid: string; name: string; avatar: string };
type Run = (fn: () => Promise<unknown>) => void;
export type SharedRow = WorkspaceRow & { role: Role; ownerName: string };
export type PendingRequest = { workspaceId: string; name: string; ownerName: string; requestedAt: string };
type Tab = "all" | "shared" | "starred";
const TAB_LABEL: Record<Tab, string> = { all: "My projects", shared: "Shared with me", starred: "Starred" };
const TAB_ICON = { all: LayoutGrid, shared: Users, starred: Star };

const code = "rounded bg-neutral-100 px-1 text-[13px]";
const TOUR: TourStep[] = [
  { target: "new-project", title: "New project", body: "Opens a blank board. Draw it yourself, or describe a process to the AI copilot and it draws the flowchart." },
  { target: "import", title: "Import", body: <>Opens a <code className={code}>.json</code> file exported from any JellyFlow board, yours or a teammate&apos;s.</> },
  { target: "join", title: "Join your team", body: <>Got an invite link or a code like <code className={code}>8K2Q-M7XA</code> from a teammate? Paste it here. Boards shared with you show up under Shared with me.</> },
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

export default function Dashboard({ workspaces, shared, pending: requested, requestCounts, contents, team, profile }: {
  workspaces: WorkspaceRow[]; shared: SharedRow[]; pending: PendingRequest[]; requestCounts: Record<string, number>;
  contents: Record<string, CanvasObject[]>; team: Record<string, Teammate[]>; profile: Profile;
}) {
  const online = useOnline(profile.uid);
  const [tab, setTab] = useState<Tab>("all");
  const [query, setQuery] = useState("");
  const [showProfile, setShowProfile] = useState(false);
  const [showJoin, setShowJoin] = useState(false);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const fileInput = useRef<HTMLInputElement>(null);
  const tour = useTour("dashboard");
  const minute = useSyncExternalStore(everyMinute, currentMinute, () => 0);

  const matches = (w: WorkspaceRow) => w.name.toLowerCase().includes(query.toLowerCase());
  const list: (WorkspaceRow | SharedRow)[] = (tab === "shared" ? shared : workspaces.filter((w) => tab === "all" || w.data?.isStarred)).filter(matches);
  const counts: Record<Tab, number> = {
    all: workspaces.length, shared: shared.length + requested.length, starred: workspaces.filter((w) => w.data?.isStarred).length,
  };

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
  const joinTeam = () => setShowJoin(true);

  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 flex h-screen w-64 shrink-0 flex-col border-r border-tab-border bg-tab p-4">
        <div className="mb-6 flex items-center gap-2 px-1 text-xl font-bold text-primary"><Logo size={30} />JellyFlow
          <span className="ml-auto flex items-center gap-1"><ThemeToggle /><HelpButton onClick={tour.start} /></span>
        </div>
        <button data-tour="new-project" className="btn-primary flex items-center justify-center gap-2" disabled={pending} onClick={newProject}>
          <Plus size={18} />New project
        </button>
        <button data-tour="import" className="btn-outline mt-2 flex items-center justify-center gap-2" disabled={pending} onClick={importProject}>
          <Upload size={18} />Import
        </button>
        <button data-tour="join" className="btn-outline mt-2 flex items-center justify-center gap-2 border-primary/40 text-primary" onClick={joinTeam}>
          <Users size={18} />Join team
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
          {(["all", "shared", "starred"] as const).map((t) => {
            const Icon = TAB_ICON[t];
            return (
              <button key={t} onClick={() => setTab(t)} aria-current={tab === t ? "page" : undefined}
                className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm transition ${tab === t ? "bg-primary/10 font-semibold text-primary" : "text-neutral-700 hover:bg-neutral-100"}`}>
                <Icon size={18} />
                {TAB_LABEL[t]}
                <span className="ml-auto text-xs font-medium text-neutral-400 tabular-nums">{counts[t]}</span>
              </button>
            );
          })}
        </nav>
        <div className="mt-auto flex items-center gap-2 border-t border-tab-border pt-4">
          <button className="flex min-w-0 flex-1 items-center gap-3 rounded-lg p-1 text-left hover:bg-neutral-50" onClick={() => setShowProfile(true)}
            aria-label="Edit profile">
            <StatusAvatar name={profile.name} src={profile.avatar} size={34} online where="online, your team sees you" />
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold">{profile.name}</span>
              <span className="block truncate text-xs text-neutral-500">{profile.email}</span>
            </span>
          </button>
          <form action={signout}><IconButton type="submit" label="Log out" tip="top-end"><LogOut size={18} /></IconButton></form>
        </div>
      </aside>

      <main className="min-w-0 flex-1 px-8 py-7">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
          <h1 className="text-2xl font-bold">{TAB_LABEL[tab]}</h1>
          <label className="relative block w-full max-w-xs">
            <Search size={18} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-neutral-400" />
            <input className="input pl-10" type="search" placeholder="Search projects" aria-label="Search projects" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
        </div>
        {error && <p role="alert" className="mb-4 rounded-lg bg-danger-soft p-3 text-sm text-danger-ink">{error}</p>}
        {tab === "shared" && requested.length > 0 && (
          <section className="mb-6 space-y-2">
            <h2 className="text-sm font-semibold text-neutral-500">Waiting for approval</h2>
            {requested.map((r) => (
              <div key={r.workspaceId} className="flex items-center gap-3 rounded-xl border border-dashed border-tab-border bg-tab p-3">
                <Hourglass size={18} className="shrink-0 text-neutral-400" />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{r.name}</div>
                  <div className="text-xs text-neutral-500">Asked {r.ownerName} for access</div>
                </div>
                <button className="text-sm text-neutral-500 hover:text-danger" disabled={pending} onClick={() => run(() => cancelRequest(r.workspaceId))}>Withdraw</button>
              </div>
            ))}
          </section>
        )}
        {list.length === 0 ? (
          <div className="flex flex-col items-center rounded-2xl border border-dashed border-tab-border px-6 py-16 text-center">
            {query ? <Search size={40} className="text-neutral-300" />
              : tab === "starred" ? <Star size={40} className="text-neutral-300" />
              : tab === "shared" ? <Users size={40} className="text-neutral-300" />
              : <JellyIcon size={56} />}
            <h2 className="mt-4 text-lg font-bold">
              {query ? "No matching projects" : tab === "starred" ? "No starred projects" : tab === "shared" ? "Nothing shared with you yet" : "No projects yet"}
            </h2>
            <p className="mt-1 max-w-sm text-sm text-neutral-500">
              {query ? `No project name contains “${query}”.`
                : tab === "starred" ? "Star a project from its card to keep it here."
                : tab === "shared" ? "Got an invite link or a join code from a teammate? Use it to join their board."
                : "Start a board and draw it yourself, or describe a process and let the AI copilot draw it."}
            </p>
            {!query && tab === "all" && (
              <div className="mt-5 flex gap-2">
                <button className="btn-primary flex items-center gap-2" disabled={pending} onClick={newProject}><Plus size={18} />New project</button>
                <button className="btn-outline flex items-center gap-2" disabled={pending} onClick={importProject}><Upload size={18} />Import</button>
              </div>
            )}
            {!query && tab === "shared" && (
              <button className="btn-primary mt-5 flex items-center gap-2" onClick={joinTeam}><Users size={18} />Join team</button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-5">
            {list.map((w) => (
              <ProjectCard key={w.id} w={w} objects={contents[w.id] ?? []} team={team[w.id] ?? []} online={online} minute={minute} requests={requestCounts[w.id] ?? 0} run={run} />
            ))}
          </div>
        )}
      </main>

      {showProfile && <ProfileDialog profile={profile} onClose={() => setShowProfile(false)} run={run} />}
      {showJoin && <JoinDialog onClose={() => setShowJoin(false)} />}
      <Tour steps={TOUR} open={tour.open} onClose={tour.close} />
    </div>
  );
}

// Who else is on a board, on its card: online people first, each with a green dot while they
// have JellyFlow open.
function TeamPictures({ team, online }: { team: Teammate[]; online: Set<string> }) {
  const people = [...team].sort((a, b) => Number(online.has(b.uid)) - Number(online.has(a.uid)));
  const shown = people.slice(0, 4);
  const on = people.filter((p) => online.has(p.uid)).length;
  return (
    <span role="group" aria-label={`Team: ${on} of ${people.length} online`} className="absolute bottom-2 left-2 flex items-center">
      {shown.map((p) => <StatusAvatar key={p.uid} name={p.name} src={p.avatar} size={28} online={online.has(p.uid)} className="-ml-2 first:ml-0" />)}
      {people.length > shown.length && (
        <span className="-ml-2 flex h-8 w-8 items-center justify-center rounded-full border-2 border-tab bg-neutral-200 text-xs font-medium"
          title={people.slice(shown.length).map((p) => `${p.name}: ${online.has(p.uid) ? "online" : "offline"}`).join("\n")}>
          +{people.length - shown.length}
        </span>
      )}
    </span>
  );
}

function ProjectCard({ w, objects, team, online, minute, requests, run }: {
  w: WorkspaceRow | SharedRow; objects: CanvasObject[]; team: Teammate[]; online: Set<string>; minute: number; requests: number; run: Run;
}) {
  const [menu, setMenu] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [confirm, setConfirm] = useState<"delete" | "leave" | null>(null);
  const [busy, setBusy] = useState("");
  const picture = useRef<SVGSVGElement>(null);
  const starred = !!w.data?.isStarred;
  const sharedAs = "role" in w ? w : null;
  const theme = useTheme();
  // The thumbnail, and pictures downloaded from it, show the board as it opens in this theme (see boardColor).
  const bg = boardColor(w.data?.backgroundColor ? `#${w.data.backgroundColor.slice(-6)}` : "#FFFFFF", theme);
  const dots = isDarkColor(bg) ? "rgba(255,255,255,0.14)" : "rgba(0,0,0,0.13)";
  const empty = !boardBox(objects);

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
    <div className="group relative rounded-xl border border-tab-border bg-tab transition hover:border-primary/40 hover:shadow-md">
      <Link href={`/workspace/${w.id}`} aria-label={`Open ${w.name}`}
        style={{ backgroundColor: bg, backgroundImage: `radial-gradient(${dots} 1px, transparent 1px)`, backgroundSize: "16px 16px" }}
        className="relative flex h-36 items-center justify-center overflow-hidden rounded-t-xl border-b border-tab-border">
        {empty ? (
          <span className="text-xs text-neutral-400">Empty board</span>
        ) : (
          <BoardPicture ref={picture} objects={objects} background={bg} className="pointer-events-none h-full w-full p-2" />
        )}
        {sharedAs && (
          <span className="absolute top-2 left-2 rounded-full border border-tab-border bg-tab/90 px-2 py-0.5 text-xs font-medium shadow-sm">
            {sharedAs.role === "editor" ? "Can edit" : "Can view"}
          </span>
        )}
        {requests > 0 && (
          <span className="absolute top-2 right-2 rounded-full bg-red-500 px-2 py-0.5 text-xs font-medium text-white shadow-sm">
            {requests} {requests === 1 ? "request" : "requests"}
          </span>
        )}
        {team.length > 0 && <TeamPictures team={team} online={online} />}
      </Link>
      <div className="flex items-start justify-between gap-2 p-3">
        <div className="min-w-0 flex-1">
          {renaming ? (
            <RenameField name={w.name} onDone={(name) => {
              setRenaming(false);
              if (name !== null && name.trim() && name.trim() !== w.name) run(() => renameWorkspace(w.id, name));
            }} />
          ) : (
            <div className="truncate font-medium" onDoubleClick={() => !sharedAs && setRenaming(true)} title={sharedAs ? w.name : "Double-click to rename"}>{w.name}</div>
          )}
          <div className="truncate text-xs text-neutral-500">
            {busy || (minute ? `${sharedAs ? `By ${sharedAs.ownerName} · ` : ""}${editedLabel(w["last edited"], minute)}` : "\u00a0")}
          </div>
        </div>
        {!sharedAs && (
          <button aria-label={starred ? "Unstar" : "Star"} aria-pressed={starred}
            className={`flex h-7 w-7 items-center justify-center rounded hover:bg-neutral-100 ${starred ? "text-primary" : "text-neutral-300 hover:text-primary"}`}
            onClick={() => run(() => setStarred(w.id, !starred))}><Star size={16} fill={starred ? "currentColor" : "none"} /></button>
        )}
        <div className="relative">
          <button aria-label="Project options" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(!menu)}
            className={`flex h-7 w-7 items-center justify-center rounded text-neutral-500 hover:bg-neutral-100 ${menu ? "bg-neutral-100" : ""}`}><EllipsisVertical size={16} /></button>
          {menu && (
            <ProjectMenu w={w} shared={!!sharedAs} starred={starred} empty={empty} onClose={() => setMenu(false)}
              onRename={() => { setMenu(false); setRenaming(true); }}
              onCopy={() => { setMenu(false); run(() => duplicateWorkspace(w.id)); }}
              onStar={() => { setMenu(false); run(() => setStarred(w.id, !starred)); }}
              onDownload={download}
              onDelete={() => { setMenu(false); setConfirm(sharedAs ? "leave" : "delete"); }} />
          )}
        </div>
      </div>
      {confirm === "leave" && (
        <Dialog title={`Leave "${w.name}"?`} onClose={() => setConfirm(null)}>
          <p className="text-sm text-neutral-600">It disappears from your dashboard. You&apos;ll need a new invite from the owner to get back in.</p>
          <div className="flex justify-end gap-2 pt-2">
            <button className="btn-outline" autoFocus onClick={() => setConfirm(null)}>Cancel</button>
            <button className="rounded-lg bg-red-600 px-4 py-2 font-medium text-white hover:bg-red-700"
              onClick={() => { setConfirm(null); run(() => leaveBoard(w.id)); }}>Leave</button>
          </div>
        </Dialog>
      )}
      {confirm === "delete" && (
        <Dialog title={`Delete "${w.name}"?`} onClose={() => setConfirm(null)}>
          <p className="text-sm text-neutral-600">The board and everything on it will be deleted. This cannot be undone.</p>
          <p className="text-sm text-neutral-600">Tip: download it as a JellyFlow file first to keep a copy.</p>
          <div className="flex justify-end gap-2 pt-2">
            <button className="btn-outline" autoFocus onClick={() => setConfirm(null)}>Cancel</button>
            <button className="rounded-lg bg-red-600 px-4 py-2 font-medium text-white hover:bg-red-700"
              onClick={() => { setConfirm(null); run(() => deleteWorkspace(w.id)); }}>Delete</button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

// The project's menu, laid out like Paint's File menu: open, rename, copy, "Download as" with a
// list of formats beside it, and delete at the bottom. Esc or a click outside closes it.
function ProjectMenu({ w, shared, starred, empty, onClose, onRename, onCopy, onStar, onDownload, onDelete }: {
  w: WorkspaceRow; shared: boolean; starred: boolean; empty: boolean; onClose: () => void; onRename: () => void; onCopy: () => void;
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
      className="absolute top-full right-0 z-30 mt-1 w-52 rounded-xl border border-tab-border bg-tab py-1 shadow-lg">
      <Link role="menuitem" href={`/workspace/${w.id}`} className={item}><FolderOpen size={15} className={icon} />Open</Link>
      <a role="menuitem" href={`/workspace/${w.id}`} target="_blank" rel="noopener" className={item} onClick={onClose}><ExternalLink size={15} className={icon} />Open in new tab</a>
      <div className="my-1 border-t border-tab-border" />
      {/* Rename, copy and star change the owner's project: not for boards shared with you. */}
      {!shared && <>
        <button role="menuitem" className={item} onClick={onRename}><Pencil size={15} className={icon} />Rename</button>
        <button role="menuitem" className={item} onClick={onCopy}><Copy size={15} className={icon} />Make a copy</button>
        <button role="menuitem" className={item} onClick={onStar}>
          {starred ? <StarOff size={15} className={icon} /> : <Star size={15} className={icon} />}{starred ? "Remove star" : "Add star"}
        </button>
        <div className="my-1 border-t border-tab-border" />
      </>}
      <div className="relative" onMouseEnter={() => setSub(true)} onMouseLeave={() => setSub(false)}>
        <button role="menuitem" aria-haspopup="menu" aria-expanded={sub} className={item}
          onClick={() => setSub(!sub)} onKeyDown={(e) => { if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); setSub(true); } }}>
          <Download size={15} className={icon} />Download as<ChevronRight size={14} className="ml-auto text-neutral-400" />
        </button>
        {sub && (
          <div role="menu" aria-label="Download as"
            className={`absolute top-0 z-40 w-64 rounded-xl border border-tab-border bg-tab py-1 shadow-lg ${side === "right" ? "left-full ml-1" : "right-full mr-1"}`}>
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
      <button role="menuitem" className={`${item} text-danger`} onClick={onDelete}>
        {shared ? <><LogOut size={15} className="shrink-0" />Leave board</> : <><Trash2 size={15} className="shrink-0" />Delete</>}
      </button>
    </div>
  </>;
}

function RenameField({ name, onDone }: { name: string; onDone: (name: string | null) => void }) {
  const done = useRef(false);
  const finish = (value: string | null) => { if (!done.current) { done.current = true; onDone(value); } };
  return (
    <input aria-label="Project name" defaultValue={name} maxLength={120} autoFocus onFocus={(e) => e.target.select()}
      className="w-full rounded border border-primary bg-tab px-1 py-0.5 font-medium outline-none"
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
    // Clicks stop here so they don't also reach a dialog underneath (the profile dialog).
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/30 p-4 dark:bg-black/60" onClick={(e) => { e.stopPropagation(); onClose(); }}>
      <div role="alertdialog" aria-modal="true" aria-label={title} className="w-full max-w-sm space-y-3 rounded-2xl border border-tab-border bg-tab p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}>
        <h2 className="text-lg font-bold break-words">{title}</h2>
        {children}
      </div>
    </div>
  );
}

/** Paste an invite link (…/join/CODE), a board URL (…/workspace/ID) or just the code. */
function JoinDialog({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [error, setError] = useState("");

  function go(e: React.FormEvent) {
    e.preventDefault();
    const input = value.trim();
    let path = "";
    try {
      path = new URL(input, location.origin).pathname; // full or relative URL
    } catch { /* not a URL: treat it as a code */ }
    const board = path.match(/\/workspace\/([0-9a-f-]{36})\/?$/i);
    const join = path.match(/\/join\/([^/]+)\/?$/);
    const joinCode = (join ? decodeURIComponent(join[1]) : input).toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (board) router.push(`/workspace/${board[1]}`);
    else if (joinCode.length === 8) router.push(`/join/${joinCode.slice(0, 4)}-${joinCode.slice(4)}`);
    else setError("That doesn't look like an invite link or an 8-character code.");
  }

  return (
    <div className="fixed inset-0 z-20 flex items-center justify-center bg-black/30 p-4 dark:bg-black/60" onClick={onClose}>
      <div role="dialog" aria-label="Join a team" className="w-full max-w-md space-y-4 rounded-2xl border border-tab-border bg-tab p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <h2 className="text-xl font-bold">Join a team board</h2>
        <p className="text-sm text-neutral-500">Paste the invite link a teammate sent you, or type the join code from their Share menu.</p>
        <form className="space-y-3" onSubmit={go}>
          <input autoFocus className="input" placeholder="https://…/join/8K2Q-M7XA  or  8K2Q-M7XA" value={value} aria-label="Invite link or code"
            onChange={(e) => { setValue(e.target.value); setError(""); }} />
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-outline" onClick={onClose}>Cancel</button>
            <button className="btn-primary" disabled={!value.trim()}>Join</button>
          </div>
        </form>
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
        <Dialog title="Delete your account?" onClose={() => setConfirming(false)}>
          <p className="text-sm text-neutral-600">Your account and all your projects are deleted for good.</p>
          <div className="flex justify-end gap-2 pt-2">
            <button className="btn-outline" autoFocus onClick={() => setConfirming(false)}>Cancel</button>
            <button className="rounded-lg bg-red-600 px-4 py-2 font-medium text-white hover:bg-red-700"
              onClick={() => { setConfirming(false); run(deleteAccount); }}>Delete account</button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
