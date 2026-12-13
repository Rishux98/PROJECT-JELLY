// Model output -> canvas objects. Pure (no network, no React) so it runs in the node self-check.
// A model describes a flowchart as a small graph (FlowSpec); layoutFlow places it on the board
// as ordinary JellyFlow shapes and connectors, so the result is editable like hand-drawn work.
import { createConnector, hexToArgb, textToDelta, type CanvasObject, type Point, type Rect, type ShapeObject } from "../canvas.ts";

export const FLOW_KINDS = ["start", "end", "process", "decision", "io", "data", "note"] as const;
export type FlowKind = (typeof FLOW_KINDS)[number];
export type FlowNode = { id: string; label: string; kind: FlowKind };
export type FlowEdge = { from: string; to: string; label?: string };
export type FlowSpec = { title: string; language: "hi" | "en"; summary: string; nodes: FlowNode[]; edges: FlowEdge[] };

export const MAX_NODES = 40;

export const clip = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) : "");
const KIND_ALIASES: Record<string, FlowKind> = {
  terminal: "start", terminator: "start", begin: "start", stop: "end", finish: "end",
  step: "process", action: "process", task: "process", question: "decision", condition: "decision", branch: "decision",
  input: "io", output: "io", inputoutput: "io", database: "data", storage: "data", db: "data", comment: "note",
};
export const toKind = (v: unknown): FlowKind => {
  const k = String(v ?? "").toLowerCase().replace(/[^a-z]/g, "");
  return (FLOW_KINDS as readonly string[]).includes(k) ? (k as FlowKind) : KIND_ALIASES[k] ?? "process";
};

// Pull the first JSON object out of a model reply (models wrap JSON in prose or code fences).
export function extractJson(text: string): unknown {
  const start = text.indexOf("{"), end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("The model did not return a diagram.");
  return JSON.parse(text.slice(start, end + 1));
}

// Validate and normalise untrusted model output. Throws on anything unusable.
export function parseFlowSpec(text: string): FlowSpec {
  const raw = extractJson(text) as Record<string, unknown>;
  if (!raw || !Array.isArray(raw.nodes)) throw new Error("The model did not return a diagram.");

  const nodes: FlowNode[] = [];
  const ids = new Set<string>();
  for (const n of raw.nodes.slice(0, MAX_NODES) as Record<string, unknown>[]) {
    const id = clip(n?.id, 40), label = clip(n?.label ?? n?.text, 80);
    if (!id || !label || ids.has(id)) continue;
    ids.add(id);
    nodes.push({ id, label, kind: toKind(n.kind ?? n.type) });
  }
  if (!nodes.length) throw new Error("The model returned an empty diagram.");

  const seen = new Set<string>();
  const edges: FlowEdge[] = [];
  for (const e of (Array.isArray(raw.edges) ? raw.edges : []) as Record<string, unknown>[]) {
    const from = clip(e?.from ?? e?.source, 40), to = clip(e?.to ?? e?.target, 40);
    if (!ids.has(from) || !ids.has(to) || from === to || seen.has(`${from}>${to}`)) continue;
    seen.add(`${from}>${to}`);
    const label = clip(e.label, 30);
    edges.push(label ? { from, to, label } : { from, to });
  }

  const summary = clip(raw.summary, 600);
  const language = raw.language === "hi" || /[ऀ-ॿ]/.test(summary + nodes.map((n) => n.label).join("")) ? "hi" : "en";
  return { title: clip(raw.title, 80) || "Flowchart", language, summary, nodes, edges };
}

// --- layout -------------------------------------------------------------------------------
// Rows come from the longest path from the start, so every step sits below the ones before it.
// Columns: the longest remaining path continues straight down its parent's column (the "spine"),
// side branches open columns to the right. Loops leave from the side, run up the outside of the
// chart and come into the top of their target. Notes sit in a free column beside their step.

const SIZE: Record<FlowKind, [number, number]> = {
  start: [110, 110], end: [110, 110], process: [180, 80], decision: [170, 120], io: [190, 80], data: [140, 110], note: [170, 110],
};
const COLOR: Record<FlowKind, string> = {
  start: "#B9F5CC", end: "#FFC4BC", process: "#B3D4FC", decision: "#FAD7A0", io: "#D4B6F5", data: "#B9E8FF", note: "#FDF3B0",
};
export const COL_GAP = 80, ROW_GAP = 90;
const LOOP_GAP = 36;

export function shapeFor(n: FlowNode, r: Rect): ShapeObject {
  const base = { id: crypto.randomUUID(), color: hexToArgb(COLOR[n.kind]), text_delta: textToDelta(n.label), ai: true };
  if (n.kind === "start" || n.kind === "end")
    return { ...base, object_type: "circle", center: { x: r.x + r.w / 2, y: r.y + r.h / 2 }, radius: r.w / 2 };
  const type = n.kind === "decision" ? "diamond" : n.kind === "io" ? "parallelogram" : n.kind === "data" ? "cylinder" : n.kind === "note" ? "sticky_note" : "rectangle";
  return { ...base, object_type: type, top_left: { x: r.x, y: r.y }, bottom_right: { x: r.x + r.w, y: r.y + r.h } };
}

// Long labels get wider boxes so the text still fits on two or three lines.
export function sizeFor(n: FlowNode): [number, number] {
  const [w, h] = SIZE[n.kind];
  if (n.kind === "start" || n.kind === "end") { const d = Math.min(160, Math.max(w, 60 + n.label.length * 4)); return [d, d]; }
  return [Math.min(280, Math.max(w, n.label.length * 6.5 + (n.kind === "decision" ? 60 : 0))), h];
}

export function layoutFlow(spec: FlowSpec, origin: Point): { objects: CanvasObject[]; bounds: Rect } {
  const ids = spec.nodes.map((n) => n.id);
  const node = new Map(spec.nodes.map((n) => [n.id, n]));
  const order = new Map(ids.map((id, i) => [id, i]));
  const out = new Map<string, FlowEdge[]>(ids.map((id) => [id, []]));
  for (const e of spec.edges) out.get(e.from)!.push(e);

  // 1. Back edges (loops), found by a DFS from the start nodes, so the rest is a DAG.
  const back = new Set<FlowEdge>();
  const state = new Map<string, 1 | 2>(); // 1 = on the DFS stack, 2 = done
  const visit = (id: string) => {
    state.set(id, 1);
    for (const e of out.get(id)!) {
      const st = state.get(e.to);
      if (st === 1) back.add(e);
      else if (!st) visit(e.to);
    }
    state.set(id, 2);
  };
  const hasIncoming = new Set(spec.edges.map((e) => e.to));
  const roots = [...ids].sort((a, b) =>
    Number(node.get(b)!.kind === "start") - Number(node.get(a)!.kind === "start") ||
    Number(hasIncoming.has(a)) - Number(hasIncoming.has(b)) || order.get(a)! - order.get(b)!);
  for (const id of roots) if (!state.has(id)) visit(id);
  const forward = spec.edges.filter((e) => !back.has(e));
  const kids = new Map<string, string[]>(ids.map((id) => [id, []]));
  const parents = new Map<string, string[]>(ids.map((id) => [id, []]));
  for (const e of forward) { kids.get(e.from)!.push(e.to); parents.get(e.to)!.push(e.from); }

  // 2. Rows: longest path over forward edges (relaxation; the graph is a DAG so it settles).
  const rank = new Map(ids.map((id) => [id, 0]));
  for (let changed = true, guard = 0; changed && guard <= ids.length; guard++) {
    changed = false;
    for (const e of forward) if (rank.get(e.to)! < rank.get(e.from)! + 1) { rank.set(e.to, rank.get(e.from)! + 1); changed = true; }
  }
  // A note hanging off one step shares that step's row.
  const aside = (id: string) => node.get(id)!.kind === "note" && !kids.get(id)!.length && parents.get(id)!.length === 1;
  for (const id of ids) if (aside(id)) rank.set(id, rank.get(parents.get(id)![0])!);

  // 3. Columns. height = longest path to an end, so the main flow wins the parent's column.
  const height = new Map<string, number>();
  const h = (id: string): number => {
    if (!height.has(id)) height.set(id, kids.get(id)!.reduce((m, k) => Math.max(m, 1 + h(k)), 0));
    return height.get(id)!;
  };
  const col = new Map<string, number>();
  const taken = new Set<string>();
  let maxCol = 0;
  const free = (c: number, id: string) => !taken.has(`${c}:${rank.get(id)}`);
  const assign = (id: string, want: number) => {
    let c = want;
    while (!free(c, id)) c++;
    col.set(id, c);
    taken.add(`${c}:${rank.get(id)}`);
    maxCol = Math.max(maxCol, c);
  };
  const walk = (id: string) => {
    const next = kids.get(id)!.filter((k) => !col.has(k))
      .sort((a, b) => Number(aside(a)) - Number(aside(b)) || h(b) - h(a) || order.get(a)! - order.get(b)!);
    const c = col.get(id)!;
    next.forEach((k, i) => {
      // A note goes right beside its step: right if free, else left (columns may go negative).
      if (aside(k)) assign(k, free(c + 1, k) || !free(c - 1, k) ? c + 1 : c - 1);
      else assign(k, i === 0 ? c : c + 1);
    });
    next.forEach(walk);
  };
  for (const id of roots) if (!col.has(id)) { assign(id, col.size ? maxCol + 1 : 0); walk(id); }

  // 4. Coordinates: columns as wide as their widest box, rows as tall as their tallest.
  const size = new Map(ids.map((id) => [id, sizeFor(node.get(id)!)]));
  const colW = new Map<number, number>(), rowH: number[] = [];
  for (const id of ids) {
    const c = col.get(id)!, r = rank.get(id)!, [w, hh] = size.get(id)!;
    colW.set(c, Math.max(colW.get(c) ?? 0, w));
    rowH[r] = Math.max(rowH[r] ?? 0, hh);
  }
  const colX = new Map<number, number>(), rowY: number[] = [];
  let cx = origin.x;
  for (const c of [...colW.keys()].sort((a, b) => a - b)) { colX.set(c, cx); cx += colW.get(c)! + COL_GAP; }
  for (let r = 0, y = origin.y; r < rowH.length; r++) { rowY[r] = y; y += (rowH[r] ?? 0) + (rowH[r] ? ROW_GAP : 0); }
  const rects = new Map<string, Rect>();
  for (const id of ids) {
    const c = col.get(id)!, r = rank.get(id)!, [w, hh] = size.get(id)!;
    rects.set(id, { x: colX.get(c)! + (colW.get(c)! - w) / 2, y: rowY[r] + (rowH[r] - hh) / 2, w, h: hh });
  }
  const shapes = new Map(spec.nodes.map((n) => [n.id, shapeFor(n, rects.get(n.id)!)]));

  // 5. Connectors.
  const inRow = (r: number) => ids.filter((id) => rank.get(id) === r);
  // Anything in row r from just past column `from` up to and including column `to`?
  const blocks = (r: number, from: number, to: number) =>
    inRow(r).some((id) => { const c = col.get(id)!; return to > from ? c > from && c <= to : c < from && c >= to; });
  const loops = { left: 0, right: 0 };
  let minX = Infinity, maxX = -Infinity;
  const connectors: CanvasObject[] = [];
  for (const e of spec.edges) {
    const rs = rects.get(e.from)!, rt = rects.get(e.to)!;
    const cs = col.get(e.from)!, ct = col.get(e.to)!;
    let sa: Point, ta: Point, offset = 0;
    if (back.has(e)) {
      // Out of the side with fewer boxes in the way, up past everything in between, into the top.
      const lo = Math.min(rank.get(e.from)!, rank.get(e.to)!), hi = Math.max(rank.get(e.from)!, rank.get(e.to)!);
      const span = ids.filter((id) => rank.get(id)! >= lo && rank.get(id)! <= hi).map((id) => rects.get(id)!);
      const crowd = (side: 1 | -1) => inRow(rank.get(e.from)!).filter((id) => Math.sign(col.get(id)! - cs) === side).length;
      const route = (side: 1 | -1) => {
        const key = side > 0 ? "right" : "left";
        const edge = side > 0
          ? Math.max(...span.map((r) => r.x + r.w)) + LOOP_GAP * (1 + loops[key])
          : Math.min(...span.map((r) => r.x)) - LOOP_GAP * (1 + loops[key]);
        const s2 = side > 0 ? rs.x + rs.w + 24 : rs.x - 24;
        return { key, edge, offset: Math.max(0, (edge - s2) * side) };
      };
      // Fewer boxes to cross on the way out wins; on a tie, the shorter detour.
      const side: 1 | -1 = (crowd(-1) - crowd(1) || route(-1).offset - route(1).offset) < 0 ? -1 : 1;
      const r = route(side);
      loops[r.key as "left" | "right"]++;
      sa = { x: side, y: 0 }; ta = { x: 0, y: -1 };
      offset = r.offset;
      const edge = r.edge;
      minX = Math.min(minX, edge); maxX = Math.max(maxX, edge);
    } else if (rank.get(e.from) === rank.get(e.to)) {
      // Side by side (a note next to its step).
      const dir = Math.sign(rt.x - rs.x) || 1;
      sa = { x: dir, y: 0 }; ta = { x: -dir, y: 0 };
    } else if (cs !== ct && !blocks(rank.get(e.from)!, cs, ct)) {
      // Branch to another column: straight out of the side, then down into the target.
      sa = { x: Math.sign(ct - cs), y: 0 }; ta = { x: 0, y: -1 };
    } else {
      sa = { x: 0, y: 1 }; ta = { x: 0, y: -1 };
    }
    const c = createConnector(shapes.get(e.from)!.id, sa, shapes.get(e.to)!.id, ta);
    connectors.push({
      ...c,
      ...(e.label ? { label: e.label } : {}),
      ...(offset ? { route_offset: Math.round(offset) } : {}),
      ...(aside(e.to) ? { connection_type: "dotted" as const } : {}),
    });
  }

  const all = [...rects.values()];
  minX = Math.min(minX, ...all.map((r) => r.x));
  maxX = Math.max(maxX, ...all.map((r) => r.x + r.w));
  const minY = Math.min(...all.map((r) => r.y));
  const bounds = { x: minX, y: minY, w: maxX - minX, h: Math.max(...all.map((r) => r.y + r.h)) - minY };
  return { objects: [...shapes.values(), ...connectors], bounds };
}
