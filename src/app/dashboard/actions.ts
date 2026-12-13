"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser, SESSION_COOKIE } from "@/lib/auth";
import { adminAuth } from "@/lib/firebase/admin";
import { remapImport, type ProjectFile } from "@/lib/project-file";
import { db } from "@/lib/supabase/server";

// db() bypasses RLS, so every query below is scoped to the signed-in owner.

const done = (error: { message: string } | null) => {
  if (error) throw new Error(error.message);
  revalidatePath("/dashboard");
};

export async function createWorkspace() {
  const { uid } = await requireUser();
  const { data, error } = await db()
    .from("workspace")
    .insert({ owner: uid, name: "New Project", data: { isStarred: false } })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  redirect(`/workspace/${data.id}`);
}

export async function renameWorkspace(id: string, name: string) {
  const { uid } = await requireUser();
  done((await db().from("workspace").update({ name: name.trim().slice(0, 120) || "Untitled" }).eq("id", id).eq("owner", uid)).error);
}

export async function setStarred(id: string, isStarred: boolean) {
  const { uid } = await requireUser();
  const { data: ws } = await db().from("workspace").select("data").eq("id", id).eq("owner", uid).maybeSingle();
  if (!ws) throw new Error("Project not found.");
  done((await db().from("workspace").update({ data: { ...ws.data, isStarred } }).eq("id", id).eq("owner", uid)).error);
}

// A new project with the same board: every object gets a new id, connectors follow.
export async function duplicateWorkspace(id: string) {
  const { uid } = await requireUser();
  const { data: ws } = await db().from("workspace").select("*").eq("id", id).eq("owner", uid).maybeSingle();
  if (!ws) return { error: "Project not found." };
  const { data: rows } = await db().from("canvas_objects").select("object").eq("workspace_id", id);
  const copy = remapImport({ workspace: ws, canvasObjects: (rows ?? []).map((r) => r.object) }, () => crypto.randomUUID());
  const { data, error } = await db()
    .from("workspace")
    .insert({ owner: uid, name: `${ws.name} (Copy)`.slice(0, 120), data: { ...copy.data, isStarred: false } })
    .select("id")
    .single();
  if (error) return { error: error.message };
  if (copy.objects.length) {
    const res = await db().from("canvas_objects").insert(copy.objects.map((object) => ({ id: object.id, object, workspace_id: data.id })));
    if (res.error) {
      await db().from("workspace").delete().eq("id", data.id).eq("owner", uid); // no half-copied project
      return { error: res.error.message };
    }
  }
  revalidatePath("/dashboard");
  return {};
}

export async function deleteWorkspace(id: string) {
  const { uid } = await requireUser();
  // canvas_objects cascade on delete.
  done((await db().from("workspace").delete().eq("id", id).eq("owner", uid)).error);
}

export async function importWorkspace(json: string) {
  const { uid } = await requireUser();
  let parsed: ReturnType<typeof remapImport>;
  try {
    parsed = remapImport(JSON.parse(json) as ProjectFile, () => crypto.randomUUID());
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Invalid file." };
  }
  const { data, error } = await db()
    .from("workspace")
    .insert({ owner: uid, name: parsed.name.slice(0, 120), data: parsed.data })
    .select("id")
    .single();
  if (error) return { error: error.message };
  if (parsed.objects.length) {
    const rows = parsed.objects.map((object) => ({ id: object.id, object, workspace_id: data.id }));
    const res = await db().from("canvas_objects").insert(rows);
    if (res.error) return { error: res.error.message };
  }
  revalidatePath("/dashboard");
  return {};
}

export async function updateProfile(form: FormData) {
  const { uid } = await requireUser();
  const update: { displayName: string; photoURL?: string } = { displayName: String(form.get("name") ?? "").trim().slice(0, 80) };
  const file = form.get("avatar");
  if (file instanceof File && file.size > 0) {
    if (!file.type.startsWith("image/") || file.size > 2_000_000) throw new Error("Avatar must be an image under 2 MB.");
    const path = `${uid}/avatar-${Date.now()}`;
    const storage = db().storage.from("profile");
    const up = await storage.upload(path, file, { upsert: true, contentType: file.type });
    if (up.error) throw new Error(up.error.message);
    update.photoURL = storage.getPublicUrl(path).data.publicUrl;
  }
  await adminAuth().updateUser(uid, update);
  revalidatePath("/dashboard");
}

export async function deleteAccount() {
  const { uid } = await requireUser();
  done((await db().from("workspace").delete().eq("owner", uid)).error);
  const storage = db().storage.from("profile");
  const { data: files } = await storage.list(uid);
  if (files?.length) await storage.remove(files.map((f) => `${uid}/${f.name}`));
  await adminAuth().deleteUser(uid);
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/signup");
}
