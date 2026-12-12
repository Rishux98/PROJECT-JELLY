"use server";

import type { CanvasObject } from "@/lib/canvas";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/supabase/server";
import { getWorkspaceAccess } from "@/lib/workspaces";

async function editable(workspaceId: string) {
  const { uid } = await requireUser();
  const access = await getWorkspaceAccess(workspaceId, uid);
  if (!access?.canEdit) throw new Error("You can't edit this project.");
  return access;
}

export async function saveObjects(workspaceId: string, upsert: CanvasObject[], remove: string[]) {
  await editable(workspaceId);
  if (!Array.isArray(upsert) || !Array.isArray(remove)) throw new Error("Bad request.");
  const ids = upsert.map((o) => String(o.id));
  if (ids.length) {
    // Object ids come from the browser: refuse ids that belong to another workspace,
    // or an upsert would move someone else's object into this one.
    const { data: foreign } = await db().from("canvas_objects").select("id").in("id", ids).neq("workspace_id", workspaceId).limit(1);
    if (foreign?.length) throw new Error("Bad request.");
    const { error } = await db().from("canvas_objects").upsert(upsert.map((object) => ({ id: object.id, object, workspace_id: workspaceId })));
    if (error) throw new Error(error.message);
  }
  if (remove.length) {
    const { error } = await db().from("canvas_objects").delete().eq("workspace_id", workspaceId).in("id", remove);
    if (error) throw new Error(error.message);
  }
}

export async function updateWorkspace(workspaceId: string, patch: { name?: string; backgroundColor?: string }) {
  const { ws } = await editable(workspaceId);
  const update: { name?: string; data?: WorkspaceData } = {};
  if (typeof patch.name === "string") update.name = patch.name.trim().slice(0, 120) || "Untitled";
  if (typeof patch.backgroundColor === "string" && /^#[0-9A-F]{8}$/i.test(patch.backgroundColor))
    update.data = { ...ws.data, backgroundColor: patch.backgroundColor };
  const { error } = await db().from("workspace").update(update).eq("id", workspaceId);
  if (error) throw new Error(error.message);
}

type WorkspaceData = { backgroundColor?: string; isStarred?: boolean };
