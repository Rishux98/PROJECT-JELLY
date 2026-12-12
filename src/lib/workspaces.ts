import "server-only";
import type { WorkspaceRow } from "./canvas";
import { db } from "./supabase/server";

// Access check replacing RLS: owner and editors may edit, viewers may only read.
export async function getWorkspaceAccess(id: string, uid: string) {
  const { data } = await db().from("workspace").select("*").eq("id", id).maybeSingle();
  const ws = data as WorkspaceRow | null;
  if (!ws) return null;
  const canEdit = ws.owner === uid || ws.editorId.includes(uid);
  if (!canEdit && !ws.viewerId.includes(uid)) return null;
  return { ws, canEdit };
}
