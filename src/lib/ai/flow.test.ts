// Run: node --experimental-strip-types src/lib/ai/flow.test.ts
import assert from "node:assert/strict";
import { bounds, type ConnectorObject, type ShapeObject } from "../canvas.ts";
import { layoutFlow, parseFlowSpec } from "./flow.ts";

// A reply wrapped in prose and a code fence, with an alias kind, a bad edge and a duplicate id.
const reply = `Sure! Here is your flowchart:
\`\`\`json
{"title":"Signup","language":"en","summary":"User signs up and verifies email.",
 "nodes":[
  {"id":"s","label":"Start","kind":"start"},
  {"id":"f","label":"Fill signup form","kind":"input"},
  {"id":"v","label":"Email valid?","kind":"decision"},
  {"id":"d","label":"Save user","kind":"database"},
  {"id":"e","label":"Done","kind":"end"},
  {"id":"e","label":"duplicate","kind":"end"}
 ],
 "edges":[
  {"from":"s","to":"f"},{"from":"f","to":"v"},
  {"from":"v","to":"d","label":"Yes"},{"from":"v","to":"f","label":"No"},
  {"from":"d","to":"e"},{"from":"d","to":"ghost"},{"from":"e","to":"e"}
 ]}
\`\`\``;

const spec = parseFlowSpec(reply);
assert.equal(spec.title, "Signup");
assert.deepEqual(spec.nodes.map((n) => n.kind), ["start", "io", "decision", "data", "end"], "aliases map to kinds, duplicate id dropped");
assert.equal(spec.edges.length, 5, "unknown targets and self-loops are dropped");
assert.throws(() => parseFlowSpec("no json here"));
assert.throws(() => parseFlowSpec('{"nodes":[]}'));
assert.equal(parseFlowSpec('{"nodes":[{"id":"a","label":"शुरू"}]}').language, "hi", "Devanagari means Hindi");

const { objects, bounds: box } = layoutFlow(spec, { x: 100, y: 50 });
const shapes = objects.filter((o): o is ShapeObject => o.object_type !== "connector");
const lines = objects.filter((o): o is ConnectorObject => o.object_type === "connector");
assert.equal(shapes.length, 5);
assert.equal(lines.length, 5);
assert.deepEqual([box.x >= 100, box.y], [true, 50], "layout starts at the origin");

// Each forward step sits lower than the one before; the "No" loop goes out the side and back in over the top.
const byText = (t: string) => shapes.find((s) => s.text_delta?.includes(t))!;
const top = (t: string) => bounds(byText(t)).y;
assert.ok(top("Start") < top("Fill") && top("Fill") < top("Email") && top("Email") < top("Save") && top("Save") < top("Done"));
const no = lines.find((l) => l.label === "No")!;
assert.equal(no.source_alignment.y, 0, "loops leave from the side");
assert.deepEqual(no.target_alignment, { x: 0, y: -1 }, "and come into the top");
assert.ok((no.route_offset ?? 0) >= 0);
assert.equal(byText("Email").object_type, "diamond");
assert.equal(byText("Start").object_type, "circle");

// No two shapes overlap.
const rs = shapes.map(bounds);
for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) {
  const a = rs[i], b = rs[j];
  assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, "shapes overlap");
}
// Ids are fresh and connectors point at shapes in the output.
const ids = new Set(shapes.map((s) => s.id));
assert.ok(lines.every((l) => ids.has(l.source_id) && ids.has(l.target_id)));
console.log("flow: ok");
