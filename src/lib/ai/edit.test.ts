// Run: node --experimental-strip-types src/lib/ai/edit.test.ts
import assert from "node:assert/strict";
import { bounds, deltaToText, isShape, type CanvasObject, type ConnectorObject, type ShapeObject } from "../canvas.ts";
import { applyEdits, describeBoard, parseEditSpec } from "./edit.ts";
import { layoutFlow, parseFlowSpec } from "./flow.ts";

// A straight flow: Start -> Login -> Dashboard -> End.
const { objects } = layoutFlow(parseFlowSpec(JSON.stringify({
  nodes: [
    { id: "a", label: "Start", kind: "start" }, { id: "b", label: "Login", kind: "process" },
    { id: "c", label: "Dashboard", kind: "io" }, { id: "d", label: "End", kind: "end" },
  ],
  edges: [{ from: "a", to: "b" }, { from: "b", to: "c" }, { from: "c", to: "d" }],
})), { x: 0, y: 0 });

const { graph, ids } = describeBoard(objects);
assert.deepEqual(graph.shapes.map((s) => s.label), ["Start", "Login", "Dashboard", "End"], "short ids follow the flow top to bottom");
assert.deepEqual(graph.edges, [{ from: "s1", to: "s2" }, { from: "s2", to: "s3" }, { from: "s3", to: "s4" }]);

// "Add an OTP step after login", in prose and a code fence, with one nonsense op and one bad reference.
const spec = parseEditSpec(`Here you go:
\`\`\`json
{"summary":"Added an OTP check after login.","language":"en","ops":[
  {"op":"add","id":"n1","label":"Verify OTP","kind":"process","near":"s2"},
  {"op":"disconnect","from":"s2","to":"s3"},
  {"op":"connect","from":"s2","to":"n1"},
  {"op":"connect","from":"n1","to":"s3"},
  {"op":"relabel","id":"s4","label":"Signed in"},
  {"op":"explode","id":"s1"},
  {"op":"connect","from":"s2","to":"ghost"}
]}
\`\`\``);
assert.equal(spec.ops.length, 6, "unknown operations are dropped");

const res = applyEdits(objects, spec, ids);
const after = new Map<string, CanvasObject>(objects.map((o) => [o.id, o]));
for (const id of res.remove) after.delete(id);
for (const o of res.upsert) after.set(o.id, o);
const shapes = [...after.values()].filter(isShape);
const lines = [...after.values()].filter((o): o is ConnectorObject => o.object_type === "connector");
const by = (t: string) => shapes.find((s) => deltaToText(s.text_delta) === t)!;
const top = (t: string) => bounds(by(t)).y;

assert.equal(res.remove.length, 1, "only the Login -> Dashboard line is removed");
assert.ok(by("Verify OTP") && by("Signed in") && !shapes.some((s) => deltaToText(s.text_delta) === "End"));
assert.ok(top("Login") < top("Verify OTP") && top("Verify OTP") < top("Dashboard") && top("Dashboard") < top("Signed in"),
  "the new step sits under Login and the rest of the flow moved down");
const link = (a: string, b: string) => lines.some((l) => l.source_id === by(a).id && l.target_id === by(b).id);
assert.ok(link("Login", "Verify OTP") && link("Verify OTP", "Dashboard") && !link("Login", "Dashboard"));
const otpIn = lines.find((l) => l.target_id === by("Verify OTP").id)!;
assert.deepEqual([otpIn.source_alignment, otpIn.target_alignment], [{ x: 0, y: 1 }, { x: 0, y: -1 }], "new lines run down");
assert.ok(res.bounds && res.bounds.h > 0);

const rs = shapes.map(bounds);
for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) {
  const a = rs[i], b = rs[j];
  assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, "shapes overlap");
}

// Removing a step takes its lines with it; a shape added and removed again is never sent.
const gone = applyEdits(objects, parseEditSpec(JSON.stringify({ ops: [
  { op: "remove", id: "s3" }, { op: "add", id: "n1", label: "Temp", kind: "note" }, { op: "remove", id: "n1" },
] })), ids);
const dashboard = (objects.filter(isShape) as ShapeObject[]).find((s) => deltaToText(s.text_delta) === "Dashboard")!;
assert.equal(gone.remove.length, 3, "Dashboard and its two lines");
assert.ok(gone.remove.includes(dashboard.id));
assert.equal(gone.upsert.length, 0);
assert.throws(() => parseEditSpec("no json"));
console.log("edit: ok");
