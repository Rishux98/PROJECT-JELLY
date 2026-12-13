// Changing an existing board from a model's instructions. Pure (no network, no React) so it runs
// in the node self-check. The model sees the board as a compact graph with short ids (s1, s2, ...)
// and answers with operations; applyEdits checks them against the real board and returns what to
// save, so the browser can commit it as one undoable edit.
import {
  bounds, createConnector, deltaToText, isShape, textToDelta,
  type CanvasObject, type ConnectorObject, type Point, type Rect, type ShapeObject,
} from "../canvas.ts";
import { clip, COL_GAP, extractJson, ROW_GAP, shapeFor, sizeFor, toKind, type FlowKind } from "./flow.ts";

// shortcut: only the first 150 shapes (top to bottom) go to the model; send a selection instead if boards get bigger.
export const MAX_SHAPES = 150;
const MAX_OPS = 40;

const KIND_OF: Record<string, string> = {
  circle: "start/end", diamond: "decision", parallelogram: "io", cylinder: "data", sticky_note: "note", text_box: "text",
};

export type BoardGraph = { shapes: { id: string; kind: string; label: string }[]; edges: { from: string; to: string; label?: string }[] };

// The board as the model sees it, and the map from its short ids back to real object ids.
export function describeBoard(objects: CanvasObject[]): { graph: BoardGraph; ids: Map<string, string> } {
  const shapes = objects.filter(isShape)
    .sort((a, b) => bounds(a).y - bounds(b).y || bounds(a).x - bounds(b).x)
    .slice(0, MAX_SHAPES);
  const ids = new Map<string, string>(), short = new Map<string, string>();
  shapes.forEach((s, i) => { ids.set(`s${i + 1}`, s.id); short.set(s.id, `s${i + 1}`); });
  const edges = objects.filter((o): o is ConnectorObject => o.object_type === "connector" && short.has(o.source_id) && short.has(o.target_id))
    .map((c) => ({ from: short.get(c.source_id)!, to: short.get(c.target_id)!, ...(c.label ? { label: c.label } : {}) }));
  return {
    ids,
    graph: { shapes: shapes.map((s) => ({ id: short.get(s.id)!, kind: KIND_OF[s.object_type] ?? "process", label: deltaToText(s.text_delta).slice(0, 80) })), edges },
  };
}

export type EditOp =
  | { op: "add"; id: string; label: string; kind: FlowKind; near?: string }
  | { op: "relabel"; id: string; label: string }
  | { op: "remove"; id: string }
  | { op: "connect"; from: string; to: string; label?: string }
  | { op: "disconnect"; from: string; to: string };
export type EditSpec = { summary: string; language: "hi" | "en"; ops: EditOp[] };

// Validate untrusted model output; operations that don't make sense are dropped.
export function parseEditSpec(text: string): EditSpec {
  const raw = extractJson(text) as Record<string, unknown>;
  if (!raw || !Array.isArray(raw.ops)) throw new Error("The model did not return changes to the diagram.");
  const ops: EditOp[] = [];
  for (const o of raw.ops.slice(0, MAX_OPS) as Record<string, unknown>[]) {
    const op = clip(o?.op, 20).toLowerCase(), id = clip(o?.id, 40), label = clip(o?.label, 80);
    const from = clip(o?.from, 40), to = clip(o?.to, 40), near = clip(o?.near, 40);
    if (op === "add" && id && label) ops.push({ op, id, label, kind: toKind(o.kind), ...(near ? { near } : {}) });
    else if (op === "relabel" && id && label) ops.push({ op, id, label });
    else if (op === "remove" && id) ops.push({ op, id });
    else if (op === "connect" && from && to && from !== to) {
      const l = clip(o.label, 30);
      ops.push(l ? { op, from, to, label: l } : { op, from, to });
    } else if (op === "disconnect" && from && to) ops.push({ op, from, to });
  }
  const summary = clip(raw.summary, 600);
  return { summary, language: raw.language === "hi" || /[ऀ-ॿ]/.test(summary) ? "hi" : "en", ops };
}

const overlaps = (a: Rect, b: Rect, gap: number) =>
  a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;
const centre = (r: Rect): Point => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });

export type EditResult = { upsert: CanvasObject[]; remove: string[]; bounds: Rect | null };

export function applyEdits(objects: CanvasObject[], spec: EditSpec, ids: Map<string, string>): EditResult {
  const board = new Map(objects.map((o) => [o.id, o]));
  const changed = new Set<string>(), removed = new Set<string>();
  const added = new Map<string, string>(); // the model's new id -> real id
  const pending = new Set<string>(); // new shapes not placed yet
  const fresh = new Set<string>(); // connectors to aim once everything is placed
  const real = (id?: string) => (id ? ids.get(id) ?? added.get(id) : undefined);
  const shape = (id?: string) => { const o = id ? board.get(id) : undefined; return isShape(o) ? o : undefined; };
  const put = (o: CanvasObject) => { board.set(o.id, o); changed.add(o.id); };
  const drop = (id: string) => { board.delete(id); changed.delete(id); removed.add(id); };
  const lines = () => [...board.values()].filter((o): o is ConnectorObject => o.object_type === "connector");

  // 1. New shapes first, so later operations can refer to them whatever order the model used.
  const adds: Extract<EditOp, { op: "add" }>[] = [];
  for (const a of spec.ops) {
    if (a.op !== "add" || ids.has(a.id) || added.has(a.id)) continue;
    adds.push(a);
    const s = shapeFor({ id: a.id, label: a.label, kind: a.kind }, { x: 0, y: 0, w: sizeFor(a)[0], h: sizeFor(a)[1] });
    added.set(a.id, s.id);
    pending.add(s.id);
    put(s);
  }

  // 2. Everything else, in the model's order.
  for (const op of spec.ops) {
    if (op.op === "relabel") {
      const s = shape(real(op.id));
      if (s) put({ ...s, text_delta: textToDelta(op.label) });
    } else if (op.op === "remove") {
      const id = real(op.id);
      if (!shape(id)) continue;
      for (const c of lines()) if (c.source_id === id || c.target_id === id) drop(c.id);
      drop(id!);
      pending.delete(id!);
    } else if (op.op === "connect") {
      const from = real(op.from), to = real(op.to);
      if (!shape(from) || !shape(to)) continue;
      const existing = lines().find((c) => c.source_id === from && c.target_id === to);
      if (existing) { if (op.label && op.label !== existing.label) put({ ...existing, label: op.label }); continue; }
      const c = createConnector(from!, { x: 0, y: 1 }, to!, { x: 0, y: -1 });
      put(op.label ? { ...c, label: op.label } : c);
      fresh.add(c.id);
    } else if (op.op === "disconnect") {
      const from = real(op.from), to = real(op.to);
      const hit = lines().filter((c) => c.source_id === from && c.target_id === to);
      for (const c of hit.length ? hit : lines().filter((c) => c.source_id === to && c.target_id === from)) drop(c.id);
    }
  }

  // 3. Place the new shapes. A step inserted into a flow goes under the step before it, and the
  // rest of that flow moves down to make room; anything else goes in free space beside its neighbour.
  const placedShapes = () => [...board.values()].filter((o): o is ShapeObject => isShape(o) && !pending.has(o.id));
  const free = (r: Rect, skip: string) => !placedShapes().some((o) => o.id !== skip && overlaps(bounds(o), r, 24));
  const downstream = (from: string) => {
    const seen = new Set<string>([from]), queue = [from];
    for (let i = 0; i < queue.length; i++)
      for (const c of lines()) if (c.source_id === queue[i] && !seen.has(c.target_id)) { seen.add(c.target_id); queue.push(c.target_id); }
    return seen;
  };
  for (const a of adds) {
    const id = added.get(a.id)!;
    const s = shape(id);
    if (!s) continue; // removed again
    const { w, h } = bounds(s);
    const placed = (x?: string) => (x && !pending.has(x) ? shape(x) : undefined);
    const pred = lines().map((c) => (c.target_id === id ? placed(c.source_id) : undefined)).find(Boolean);
    const succ = lines().map((c) => (c.source_id === id ? placed(c.target_id) : undefined)).find(Boolean);
    const anchor = placed(real(a.near)) ?? pred ?? succ;
    let r: Rect;
    if (anchor) {
      const ab = bounds(anchor), above = !placed(real(a.near)) && !pred;
      r = { x: ab.x + ab.w / 2 - w / 2, y: above ? ab.y - ROW_GAP - h : ab.y + ab.h + ROW_GAP, w, h };
      if (!above && succ && !free(r, id)) {
        const below = ab.y + ab.h, move = h + ROW_GAP;
        for (const sid of downstream(anchor.id)) {
          const o = placed(sid);
          if (o && o.id !== anchor.id && bounds(o).y >= below) put(shift(o, move));
        }
      }
    } else {
      const all = placedShapes().map(bounds);
      r = all.length
        ? { x: Math.max(...all.map((b) => b.x + b.w)) + COL_GAP * 2, y: Math.min(...all.map((b) => b.y)), w, h }
        : { x: 0, y: 0, w, h };
    }
    for (let i = 0; i < 40 && !free(r, id); i++) r = { ...r, x: r.x + w + COL_GAP / 2 };
    pending.delete(id);
    put(moveTo(s, r));
  }

  // 4. Aim the new lines: out of the side facing the other shape, into the side facing back.
  for (const cid of fresh) {
    const c = board.get(cid) as ConnectorObject | undefined;
    const s = shape(c?.source_id), t = shape(c?.target_id);
    if (!c || !s || !t) continue;
    const a = centre(bounds(s)), b = centre(bounds(t)), dx = b.x - a.x, dy = b.y - a.y;
    const vertical = Math.abs(dy) >= Math.abs(dx) / 2;
    const v = vertical ? Math.sign(dy) || 1 : Math.sign(dx) || 1;
    put({ ...c, source_alignment: vertical ? { x: 0, y: v } : { x: v, y: 0 }, target_alignment: vertical ? { x: 0, y: -v } : { x: -v, y: 0 } });
  }

  const upsert = [...changed].map((id) => board.get(id)!);
  const rs = upsert.filter(isShape).map(bounds);
  const box = rs.length ? {
    x: Math.min(...rs.map((r) => r.x)), y: Math.min(...rs.map((r) => r.y)),
    w: Math.max(...rs.map((r) => r.x + r.w)) - Math.min(...rs.map((r) => r.x)),
    h: Math.max(...rs.map((r) => r.y + r.h)) - Math.min(...rs.map((r) => r.y)),
  } : null;
  const original = new Set(objects.map((o) => o.id)); // a shape added and removed again never reached the database
  return { upsert, remove: [...removed].filter((id) => original.has(id)), bounds: box };
}

function moveTo(s: ShapeObject, r: Rect): ShapeObject {
  if (s.object_type === "circle") return { ...s, center: centre(r), radius: r.w / 2 };
  return { ...s, top_left: { x: r.x, y: r.y }, bottom_right: { x: r.x + r.w, y: r.y + r.h } };
}
const shift = (s: ShapeObject, dy: number) => moveTo(s, { ...bounds(s), y: bounds(s).y + dy });
