// Run: node --experimental-strip-types src/lib/project-file.test.ts
import assert from "node:assert/strict";
import { remapImport, type ProjectFile } from "./project-file.ts";

let n = 0;
const file = {
  workspace: { id: "w", owner: "u", name: "Flow", editorId: [], viewerId: [], "last edited": null, data: { isStarred: true } },
  canvasObjects: [
    { object_type: "rectangle", id: "a", color: 1, top_left: { x: 0, y: 0 }, bottom_right: { x: 1, y: 1 } },
    { object_type: "circle", id: "b", color: 1, center: { x: 0, y: 0 }, radius: 5 },
    { object_type: "connector", id: "c", color: "ff000000", source_id: "a", target_id: "b", source_alignment: { x: 1, y: 0 }, target_alignment: { x: -1, y: 0 }, thickness: 2, connection_type: "solid" },
  ],
} as ProjectFile;

const out = remapImport(file, () => `n${++n}`);
assert.equal(out.name, "Flow (Imported)");
assert.deepEqual(out.objects.map((o) => o.id), ["n1", "n2", "n3"]);
const conn = out.objects[2];
assert.ok(conn.object_type === "connector" && conn.source_id === "n1" && conn.target_id === "n2");
assert.equal(file.canvasObjects[0].id, "a", "input is not mutated");
assert.throws(() => remapImport({} as ProjectFile, () => "x"));
console.log("project-file: ok");
