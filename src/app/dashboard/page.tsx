import { createClient } from "@/lib/supabase/server";
import type { WorkspaceRow } from "@/lib/canvas";
import Dashboard from "./Dashboard";

export default async function DashboardPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data } = await supabase
    .from("workspace")
    .select("*")
    .eq("owner", user!.id)
    .order("last edited", { ascending: false, nullsFirst: false });

  const m = user!.user_metadata ?? {};
  const profile = {
    email: user!.email ?? "",
    name: m.name ?? m.full_name ?? user!.email?.split("@")[0] ?? "",
    username: m.userName ?? m.preferred_username ?? m.user_name ?? "",
    avatar: m.profile_picture_url ?? m.avatar_url ?? m.picture ?? "",
  };

  return <Dashboard workspaces={(data ?? []) as WorkspaceRow[]} profile={profile} />;
}
