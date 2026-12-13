import type { CanvasObject, WorkspaceRow } from "@/lib/canvas";
import { requireUser } from "@/lib/auth";
import { adminAuth } from "@/lib/firebase/admin";
import { db } from "@/lib/supabase/server";
import Dashboard from "./Dashboard";

export default async function DashboardPage() {
  const { uid } = await requireUser();
  const [account, { data }] = await Promise.all([
    adminAuth().getUser(uid), // fresh profile, not the snapshot inside the session cookie
    db().from("workspace").select("*").eq("owner", uid).order("last edited", { ascending: false, nullsFirst: false }),
  ]);

  const workspaces = (data ?? []) as WorkspaceRow[];
  // Each project's contents, for the picture on its card.
  const contents: Record<string, CanvasObject[]> = {};
  if (workspaces.length) {
    const { data: rows } = await db().from("canvas_objects").select("workspace_id, object")
      .in("workspace_id", workspaces.map((w) => w.id)).limit(20000);
    for (const r of rows ?? []) (contents[r.workspace_id] ??= []).push(r.object as CanvasObject);
  }

  const profile = {
    email: account.email ?? "",
    name: account.displayName ?? account.email?.split("@")[0] ?? "",
    avatar: account.photoURL ?? "",
  };

  return <Dashboard workspaces={workspaces} contents={contents} profile={profile} />;
}
