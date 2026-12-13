"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { findJoinTarget, isUuid, roleOf, setMember } from "@/lib/sharing";
import { db } from "@/lib/supabase/server";
import { getWorkspaceAccess } from "@/lib/workspaces";

// Membership changes made by the person joining or leaving (the owner's side is in
// workspace/[workspace_id]/share-actions.ts).

/** "Anyone with the link": join straight away with the board's link role. Codes only, so a
 *  reset code also stops board URLs that are already out there from letting people in. */
export async function joinBoard(ref: string) {
  const { uid } = await requireUser();
  const ws = await findJoinTarget(ref, { allowId: false });
  if (!ws || ws.link_access !== "anyone") throw new Error("This invite link is invalid or turned off.");
  if (!roleOf(ws, uid)) {
    await setMember(ws.id, uid, ws.link_role);
    await db().from("join_request").delete().eq("workspace_id", ws.id).eq("uid", uid);
  }
  revalidatePath("/dashboard");
  redirect(`/workspace/${ws.id}`);
}

/** "Ask for approval": file a request the owner answers from the Share dialog. Works from the
 *  invite link or the board URL; either way the owner still decides. */
export async function requestAccess(ref: string) {
  const { uid } = await requireUser();
  const ws = await findJoinTarget(ref, { allowId: true });
  if (!ws || ws.link_access !== "approval") throw new Error("This board isn't taking access requests.");
  if (roleOf(ws, uid)) redirect(`/workspace/${ws.id}`);
  const { error } = await db().from("join_request").upsert({ workspace_id: ws.id, uid }, { onConflict: "workspace_id,uid", ignoreDuplicates: true });
  if (error) throw new Error(error.message);
  revalidatePath("/dashboard");
  redirect(isUuid(ref) ? `/workspace/${ws.id}` : `/join/${ref}`); // back to the page, now showing "request sent"
}

export async function cancelRequest(workspaceId: string, thenDashboard = false) {
  const { uid } = await requireUser();
  const { error } = await db().from("join_request").delete().eq("workspace_id", String(workspaceId)).eq("uid", uid);
  if (error) throw new Error(error.message);
  revalidatePath("/dashboard");
  if (thenDashboard) redirect("/dashboard");
}

export async function leaveBoard(workspaceId: string) {
  const { uid } = await requireUser();
  const access = await getWorkspaceAccess(String(workspaceId), uid);
  if (!access) return;
  if (access.ws.owner === uid) throw new Error("You own this board. Delete it instead.");
  await setMember(access.ws.id, uid, null);
  revalidatePath("/dashboard");
}
