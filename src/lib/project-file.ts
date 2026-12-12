import type { CanvasObject, WorkspaceRow } from "./canvas";

// Export/import file format, JellyFlow project file: { workspace, canvasObjects }.
export type ProjectFile = { workspace: WorkspaceRow; canvasObjects: CanvasObject[] };

// Give every object a fresh id and repoint connectors, so an import never collides with existing rows.
export function remapImport(file: ProjectFile, newId: () => string) {
  if (!file?.workspace || !Array.isArray(file.canvasObjects)) throw new Error("Not a JellyFlow project file.");
  const ids = new Map<string, string>();
  const objects = file.canvasObjects.map((o) => {
    const id = newId();
    ids.set(o.id, id);
    return { ...o, id };
  });
  for (const o of objects) {
    if (o.object_type === "connector") {
      o.source_id = ids.get(o.source_id) ?? o.source_id;
      o.target_id = ids.get(o.target_id) ?? o.target_id;
    }
  }
  return { name: `${file.workspace.name} (Imported)`, data: file.workspace.data ?? {}, objects };
}
