import { notFound } from "next/navigation";
import type { CanvasObject } from "@/lib/canvas";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/supabase/server";
import { getWorkspaceAccess } from "@/lib/workspaces";
import Canvas from "./Canvas";

const UUID = /^[0-9a-f-]{36}$/i;

export default async function WorkspacePage({ params }: PageProps<"/workspace/[workspace_id]">) {
  const { workspace_id } = await params;
  if (!UUID.test(workspace_id)) notFound();
  const { uid } = await requireUser();

  const access = await getWorkspaceAccess(workspace_id, uid);
  if (!access) notFound();
  const { data: rows } = await db().from("canvas_objects").select("object").eq("workspace_id", workspace_id);
  const objects = (rows ?? []).map((r) => r.object as CanvasObject);

  return <Canvas workspace={access.ws} initial={objects} readOnly={!access.canEdit} />;
}
