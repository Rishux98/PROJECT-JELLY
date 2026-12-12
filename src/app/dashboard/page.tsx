import type { WorkspaceRow } from "@/lib/canvas";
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

  const profile = {
    email: account.email ?? "",
    name: account.displayName ?? account.email?.split("@")[0] ?? "",
    avatar: account.photoURL ?? "",
  };

  return <Dashboard workspaces={(data ?? []) as WorkspaceRow[]} profile={profile} />;
}
