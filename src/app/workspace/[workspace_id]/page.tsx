import { notFound } from "next/navigation";
import type { CanvasObject } from "@/lib/canvas";
import { requireUser } from "@/lib/auth";
import { JoinGate } from "@/app/join/JoinGate";
import { findJoinTarget, people } from "@/lib/sharing";
import { db } from "@/lib/supabase/server";
import { getWorkspaceAccess } from "@/lib/workspaces";
import Canvas from "./Canvas";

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
  const isOwner = access.ws.owner === uid;
  const [{ data: rows }, person, requests] = await Promise.all([
    db().from("canvas_objects").select("object").eq("workspace_id", workspace_id),
    people([uid]),
    isOwner ? db().from("join_request").select("uid", { count: "exact", head: true }).eq("workspace_id", workspace_id) : null,
  ]);
  const objects = (rows ?? []).map((r) => r.object as CanvasObject);
  const { name, avatar } = person(uid);
  // The join code only reaches the browser through the Share dialog.
  const workspace = { ...access.ws, share_code: null };

  return (
    <Canvas workspace={workspace} initial={objects} readOnly={!access.canEdit}
      me={{ uid, name, avatar }} isOwner={isOwner} initialRequests={requests?.count ?? 0} />
  );
}
