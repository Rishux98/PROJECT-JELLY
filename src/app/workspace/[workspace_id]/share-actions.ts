"use server";

import { revalidatePath } from "next/cache";
import type { LinkAccess, Role } from "@/lib/canvas";
import { requireUser } from "@/lib/auth";
import { formatCode, people, roleOf, setMember, writeShareCode, type Person } from "@/lib/sharing";
import { db } from "@/lib/supabase/server";
import { getWorkspaceAccess } from "@/lib/workspaces";

const ROLES: Role[] = ["viewer", "editor"];
const ACCESS: LinkAccess[] = ["restricted", "anyone", "approval"];

export type Sharing = {
  isOwner: boolean;
  code: string | null; // XXXX-XXXX; null for members while the link is off
  linkAccess: LinkAccess;
  linkRole: Role;
  members: (Person & { role: "owner" | Role })[];
  requests: (Person & { requestedAt: string })[];
};

async function member(workspaceId: string) {
  const { uid } = await requireUser();
  const access = await getWorkspaceAccess(workspaceId, uid);
  if (!access) throw new Error("Project not found.");
  return { uid, ws: access.ws };
}

async function owned(workspaceId: string) {
  const m = await member(workspaceId);
  if (m.ws.owner !== m.uid) throw new Error("Only the owner can change who has access.");
  return m;
}

const done = (workspaceId: string, error?: { message: string } | null) => {
  if (error) throw new Error(error.message);
  revalidatePath(`/workspace/${workspaceId}`);
};

/** Everything the Share dialog shows. Members see who has access; only the owner sees requests. */
export async function getSharing(workspaceId: string): Promise<Sharing> {
  const { uid, ws } = await member(workspaceId);
  const isOwner = ws.owner === uid;
  const linkAccess = ws.link_access ?? "restricted";
  let code = ws.share_code ?? null;
  if (isOwner && !code) code = await writeShareCode(ws.id, true);

  const requests = isOwner
    ? ((await db().from("join_request").select("uid, created_at").eq("workspace_id", ws.id).order("created_at")).data ?? [])
    : [];
  const person = await people([ws.owner, ...ws.editorId, ...ws.viewerId, ...requests.map((r) => r.uid as string)]);

  return {
    isOwner,
    code: code && (isOwner || linkAccess !== "restricted") ? formatCode(code) : null,
    linkAccess,
    linkRole: ws.link_role ?? "viewer",
    members: [
      { ...person(ws.owner), role: "owner" as const },
      ...ws.editorId.map((u) => ({ ...person(u), role: "editor" as const })),
      ...ws.viewerId.map((u) => ({ ...person(u), role: "viewer" as const })),
    ],
    requests: requests.map((r) => ({ ...person(r.uid as string), requestedAt: r.created_at as string })),
  };
}

export async function setLinkAccess(workspaceId: string, linkAccess: LinkAccess, linkRole: Role) {
  await owned(workspaceId);
  if (!ACCESS.includes(linkAccess) || !ROLES.includes(linkRole)) throw new Error("Bad request.");
  done(workspaceId, (await db().from("workspace").update({ link_access: linkAccess, link_role: linkRole }).eq("id", workspaceId)).error);
}

/** New join code: the old link and code stop working. People already on the board stay. */
export async function resetShareCode(workspaceId: string) {
  await owned(workspaceId);
  await writeShareCode(workspaceId, false);
  done(workspaceId);
}

/** Change a member's role, or remove them (role null). */
export async function setMemberRole(workspaceId: string, memberUid: string, role: Role | null) {
  const { ws } = await owned(workspaceId);
  if (role !== null && !ROLES.includes(role)) throw new Error("Bad request.");
  const current = roleOf(ws, String(memberUid));
  if (current === "owner") throw new Error("The owner's access can't be changed.");
  if (!current) throw new Error("That person isn't on this board.");
  await setMember(workspaceId, memberUid, role);
  done(workspaceId);
}

export async function answerRequest(workspaceId: string, requesterUid: string, role: Role | null) {
  await owned(workspaceId);
  if (role !== null && !ROLES.includes(role)) throw new Error("Bad request.");
  const { data: request } = await db().from("join_request").select("uid").eq("workspace_id", workspaceId).eq("uid", String(requesterUid)).maybeSingle();
  if (!request) throw new Error("That request was already answered or withdrawn.");
  // Add first, then clear the request, so a failed add leaves the request to retry.
  if (role) await setMember(workspaceId, requesterUid, role);
  done(workspaceId, (await db().from("join_request").delete().eq("workspace_id", workspaceId).eq("uid", String(requesterUid))).error);
  revalidatePath("/dashboard");
}

/** For the badge on the Share button. 0 for anyone but the owner. */
export async function pendingRequestCount(workspaceId: string) {
  const { uid, ws } = await member(workspaceId);
  if (ws.owner !== uid) return 0;
  const { count } = await db().from("join_request").select("uid", { count: "exact", head: true }).eq("workspace_id", workspaceId);
  return count ?? 0;
}
