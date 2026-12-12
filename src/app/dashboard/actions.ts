"use server";

import { createClient as createAdmin } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { remapImport, type ProjectFile } from "@/lib/project-file";
import { createClient } from "@/lib/supabase/server";

// Row level security (supabase/schema.sql) enforces ownership on every query below.
async function authed() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  return { supabase, user };
}

const done = (error: { message: string } | null) => {
  if (error) throw new Error(error.message);
  revalidatePath("/dashboard");
};

export async function createWorkspace() {
  const { supabase, user } = await authed();
  const { data, error } = await supabase
    .from("workspace")
    .insert({ owner: user.id, name: "New Project", data: { isStarred: false } })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  redirect(`/workspace/${data.id}`);
}

export async function renameWorkspace(id: string, name: string) {
  const { supabase } = await authed();
  done((await supabase.from("workspace").update({ name: name.trim() || "Untitled" }).eq("id", id)).error);
}

export async function setStarred(id: string, data: Record<string, unknown>, isStarred: boolean) {
  const { supabase } = await authed();
  done((await supabase.from("workspace").update({ data: { ...data, isStarred } }).eq("id", id)).error);
}

export async function deleteWorkspace(id: string) {
  const { supabase } = await authed();
  // canvas_objects cascade on delete.
  done((await supabase.from("workspace").delete().eq("id", id)).error);
}

export async function importWorkspace(json: string) {
  const { supabase, user } = await authed();
  let parsed: ReturnType<typeof remapImport>;
  try {
    parsed = remapImport(JSON.parse(json) as ProjectFile, () => crypto.randomUUID());
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Invalid file." };
  }
  const { data, error } = await supabase
    .from("workspace")
    .insert({ owner: user.id, name: parsed.name, data: parsed.data })
    .select("id")
    .single();
  if (error) return { error: error.message };
  if (parsed.objects.length) {
    const rows = parsed.objects.map((object) => ({ id: object.id, object, workspace_id: data.id }));
    const res = await supabase.from("canvas_objects").insert(rows);
    if (res.error) return { error: res.error.message };
  }
  revalidatePath("/dashboard");
  return {};
}

export async function updateProfile(form: FormData) {
  const { supabase, user } = await authed();
  const meta: Record<string, string> = { name: String(form.get("name") ?? ""), userName: String(form.get("username") ?? "") };
  const file = form.get("avatar");
  if (file instanceof File && file.size > 0) {
    if (!file.type.startsWith("image/") || file.size > 2_000_000) throw new Error("Avatar must be an image under 2 MB.");
    const path = `${user.id}/avatar-${Date.now()}`;
    const up = await supabase.storage.from("profile").upload(path, file, { upsert: true, contentType: file.type });
    if (up.error) throw new Error(up.error.message);
    meta.profile_picture_url = supabase.storage.from("profile").getPublicUrl(path).data.publicUrl;
  }
  done((await supabase.auth.updateUser({ data: meta })).error);
}

export async function deleteAccount() {
  const { supabase, user } = await authed();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("Account deletion needs SUPABASE_SERVICE_ROLE_KEY on the server.");
  const admin = createAdmin(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, { auth: { persistSession: false } });
  // Workspaces and canvas objects cascade from auth.users.
  const { error } = await admin.auth.admin.deleteUser(user.id);
  if (error) throw new Error(error.message);
  await supabase.auth.signOut();
  redirect("/signup");
}
