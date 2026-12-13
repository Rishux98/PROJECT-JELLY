import type { CanvasObject, Role, WorkspaceRow } from "@/lib/canvas";
import { requireUser } from "@/lib/auth";
import { adminAuth } from "@/lib/firebase/admin";
import { people } from "@/lib/sharing";
import { db } from "@/lib/supabase/server";
import Dashboard, { type PendingRequest, type SharedRow, type Teammate } from "./Dashboard";

const newestFirst = { ascending: false, nullsFirst: false };

export default async function DashboardPage() {
  const { uid } = await requireUser();
  const [account, { data: own }, { data: editing }, { data: viewing }, { data: mine }] = await Promise.all([
    adminAuth().getUser(uid), // fresh profile, not the snapshot inside the session cookie
    db().from("workspace").select("*").eq("owner", uid).order("last edited", newestFirst),
    db().from("workspace").select("*").contains("editorId", [uid]).order("last edited", newestFirst),
    db().from("workspace").select("*").contains("viewerId", [uid]).order("last edited", newestFirst),
    db().from("join_request").select("workspace_id, created_at, workspace(name, owner)").eq("uid", uid).order("created_at", { ascending: false }),
  ]);
  const owned = (own ?? []) as WorkspaceRow[];

  type Board = { name: string; owner: string };
  const asked = (mine ?? []).map((r) => ({ ...r, workspace: (Array.isArray(r.workspace) ? r.workspace[0] : r.workspace) as Board | null }));
  const sharedRows = [
    ...((editing ?? []) as WorkspaceRow[]).map((w) => ({ w, role: "editor" as Role })),
    ...((viewing ?? []) as WorkspaceRow[]).map((w) => ({ w, role: "viewer" as Role })),
  ];
  const boardIds = [...owned, ...sharedRows.map((s) => s.w)].map((w) => w.id);

  const [person, { data: incoming }, { data: rows }] = await Promise.all([
    // Owners and members of every board, for the team pictures on the cards.
    people([...[...owned, ...sharedRows.map((s) => s.w)].flatMap((w) => [w.owner, ...w.editorId, ...w.viewerId]),
      ...asked.flatMap((r) => (r.workspace ? [r.workspace.owner] : []))]),
    // Requests waiting on boards I own, for a badge on each card.
    owned.length ? db().from("join_request").select("workspace_id").in("workspace_id", owned.map((w) => w.id)) : { data: [] },
    // Each project's contents, for the picture on its card (shared boards too).
    boardIds.length ? db().from("canvas_objects").select("workspace_id, object").in("workspace_id", boardIds).limit(20000) : { data: [] },
  ]);

  const requestCounts: Record<string, number> = {};
  for (const r of incoming ?? []) requestCounts[r.workspace_id] = (requestCounts[r.workspace_id] ?? 0) + 1;
  const contents: Record<string, CanvasObject[]> = {};
  for (const r of rows ?? []) (contents[r.workspace_id] ??= []).push(r.object as CanvasObject);

  // Members never receive a board's join code.
  const shared: SharedRow[] = sharedRows.map(({ w, role }) => ({ ...w, share_code: null, role, ownerName: person(w.owner).name }));
  const pending: PendingRequest[] = asked.flatMap((r) => r.workspace
    ? [{ workspaceId: r.workspace_id as string, name: r.workspace.name, ownerName: person(r.workspace.owner).name, requestedAt: r.created_at as string }]
    : []);

  // Everyone else on each board, owner first.
  const team: Record<string, Teammate[]> = {};
  for (const w of [...owned, ...sharedRows.map((s) => s.w)])
    team[w.id] = [...new Set([w.owner, ...w.editorId, ...w.viewerId])].filter((u) => u !== uid)
      .map((u) => { const p = person(u); return { uid: u, name: p.name, avatar: p.avatar }; });

  const profile = {
    uid,
    email: account.email ?? "",
    name: account.displayName ?? account.email?.split("@")[0] ?? "",
    avatar: account.photoURL ?? "",
  };

  return (
    <Dashboard workspaces={owned} shared={shared} pending={pending} requestCounts={requestCounts}
      contents={contents} team={team} profile={profile} />
  );
}
