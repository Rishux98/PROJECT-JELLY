import { notFound } from "next/navigation";
import type { CanvasObject } from "@/lib/canvas";
import { requireUser } from "@/lib/auth";
import { JoinGate } from "@/app/join/JoinGate";
import { findJoinTarget, people } from "@/lib/sharing";
import { db } from "@/lib/supabase/server";
import { getWorkspaceAccess } from "@/lib/workspaces";
import Canvas from "./Canvas";
import type { TeamMember } from "./LiveCursors";

const UUID = /^[0-9a-f-]{36}$/i;

export default async function WorkspacePage({ params }: PageProps<"/workspace/[workspace_id]">) {
  const { workspace_id } = await params;
  if (!UUID.test(workspace_id)) notFound();
  const { uid } = await requireUser();

  const access = await getWorkspaceAccess(workspace_id, uid);
  if (!access) {
    // Not on the board: offer to ask for access where the owner allows it, like Figma.
    const ws = await findJoinTarget(workspace_id, { allowId: true });
    if (!ws) notFound();
    return <JoinGate refId={workspace_id} ws={ws} uid={uid} />;
  }
  const { ws } = access;
  const isOwner = ws.owner === uid;
  const [{ data: rows }, person, requests] = await Promise.all([
    db().from("canvas_objects").select("object").eq("workspace_id", workspace_id),
    // The team, for the pictures in the top bar: owner first, then editors and viewers.
    people([uid, ws.owner, ...ws.editorId, ...ws.viewerId]),
    isOwner ? db().from("join_request").select("uid", { count: "exact", head: true }).eq("workspace_id", workspace_id) : null,
  ]);
  const objects = (rows ?? []).map((r) => r.object as CanvasObject);
  const { name, avatar } = person(uid);
  const roles = new Map<string, TeamMember["role"]>();
  for (const [u, role] of [[ws.owner, "owner"] as const, ...ws.editorId.map((u) => [u, "editor"] as const), ...ws.viewerId.map((u) => [u, "viewer"] as const)])
    if (!roles.has(u)) roles.set(u, role);
  const team: TeamMember[] = [...roles].map(([u, role]) => ({ uid: u, name: person(u).name, avatar: person(u).avatar, role }));
  // The join code only reaches the browser through the Share dialog.
  const workspace = { ...access.ws, share_code: null };

  return (
    <Canvas workspace={workspace} initial={objects} readOnly={!access.canEdit}
      me={{ uid, name, avatar }} team={team} isOwner={isOwner} initialRequests={requests?.count ?? 0} />
  );
}
