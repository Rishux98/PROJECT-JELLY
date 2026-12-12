import { notFound } from "next/navigation";
import type { CanvasObject, WorkspaceRow } from "@/lib/canvas";
import { createClient } from "@/lib/supabase/server";
import Canvas from "./Canvas";

export default async function WorkspacePage({ params }: PageProps<"/workspace/[workspace_id]">) {
  const { workspace_id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  // RLS returns nothing if the user may not view this workspace.
  const [{ data: workspace }, { data: rows }] = await Promise.all([
    supabase.from("workspace").select("*").eq("id", workspace_id).maybeSingle(),
    supabase.from("canvas_objects").select("object").eq("workspace_id", workspace_id),
  ]);
  if (!workspace) notFound();

  const ws = workspace as WorkspaceRow;
  const readOnly = ws.owner !== user!.id && !ws.editorId.includes(user!.id);
  const objects = (rows ?? []).map((r) => r.object as CanvasObject);

  return <Canvas workspace={ws} initial={objects} readOnly={readOnly} />;
}
