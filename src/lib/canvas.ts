// Canvas object model, stored as JSON in the `canvas_objects.object` column.

export const PRIMARY = "#8B5CF6";
export const SECONDARY = ["#30C66F", "#FF6B6B", "#F59E0B", "#A259FF", "#1CC8C0", "#F53F5F", "#3B82F6", "#ED6325", "#737492"];
export const TERTIARY = ["#B9F5CC", "#FFC4BC", "#FAD7A0", "#D4B6F5", "#B9E8FF", "#F8B6BF", "#B3D4FC", "#FFB89E", "#C8C9E1", "#C9C9C9"];
// The colour picker's grid, like Paint's: greys, then the strong and the soft brand colours.
export const PALETTE = ["#000000", "#595959", "#A6A6A6", "#FFFFFF", ...SECONDARY, ...TERTIARY];

export type Point = { x: number; y: number };
export type Rect = { x: number; y: number; w: number; h: number };

export const BOX_TYPES = [
  "rectangle", "square", "diamond", "rounded_square", "parallelogram",
  "cylinder", "triangle", "inverted_triangle", "sticky_note", "text_box",
  // Paint's shape gallery. Block arrows point right; other directions are rotations.
  "rounded_rectangle", "ellipse", "right_triangle", "pentagon", "hexagon", "star", "heart", "lightning", "block_arrow", "callout",
] as const;
export type BoxType = (typeof BOX_TYPES)[number];
export type ShapeType = BoxType | "circle";
export type ConnectionType = "solid" | "dotted" | "dashed";
export type FontFamily = "sans" | "serif" | "mono" | "hand";
export const DEFAULT_FONT_SIZE = 14;

// Every style field is optional, so older boards (and the AI's drawings) keep their look.
type Base = {
  id: string;
  color: number; // fill (a text box's text colour)
  text_delta?: string | null;
  fill?: "solid" | "none";
  stroke_color?: number; // ARGB; default a soft dark outline
  stroke_width?: number; // 0 = no outline; default 1.5
  stroke_style?: ConnectionType;
  rotation?: number; // quarter turns, in degrees: 0, 90, 180 or 270
  flip_x?: boolean;
  flip_y?: boolean;
  ai?: boolean; // drawn by the AI copilot: its text gets the same options as a note's
  // Text style, for the whole label (default: 14 px, sans, centred, colour picked for contrast).
  font_size?: number;
  font_family?: FontFamily;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  text_align?: "left" | "center" | "right";
  text_color?: number; // ARGB; a text box uses `color` for its text instead
  text_bg?: number; // ARGB highlight behind a text box
};
export type BoxObject = Base & { object_type: BoxType; top_left: Point; bottom_right: Point };
export type CircleObject = Base & { object_type: "circle"; center: Point; radius: number };
export type ShapeObject = BoxObject | CircleObject;
export type ConnectorObject = {
  object_type: "connector";
  id: string;
  color: string; // ARGB hex without '#'
  source_id: string;
  target_id: string;
  source_alignment: Point; // -1..1 relative to the node's bounds
  target_alignment: Point;
  thickness: number;
  connection_type: ConnectionType;
  label?: string; // optional text on the line, e.g. "Yes" / "No" out of a decision
  route_offset?: number; // extra clearance for a line that leaves and enters on the same side (loops)
};
// A free line or arrow: not tied to shapes, for pointing at things and annotating.
export type LineObject = {
  object_type: "line";
  id: string;
  start: Point;
  end: Point;
  color: string; // ARGB hex without '#', like connectors
  thickness: number;
  connection_type: ConnectionType;
  arrow_start?: boolean;
  arrow_end?: boolean;
  label?: string;
};
export type CanvasObject = ShapeObject | ConnectorObject | LineObject;

export const isShape = (o: CanvasObject | undefined): o is ShapeObject =>
  !!o && o.object_type !== "connector" && o.object_type !== "line";

// --- colors: shapes store ARGB ints like Flutter's Color.value ---
export const hexToArgb = (hex: string) => (0xff000000 | parseInt(hex.replace("#", "").slice(-6), 16)) >>> 0;
export const argbToCss = (argb: number | string) => {
  const n = typeof argb === "string" ? parseInt(argb, 16) : argb;
  const a = ((n >>> 24) & 0xff) / 255;
  return `rgba(${(n >> 16) & 0xff},${(n >> 8) & 0xff},${n & 0xff},${a.toFixed(3)})`;
};
export const randomColor = () => hexToArgb(SECONDARY[Math.floor(Math.random() * SECONDARY.length)]);

// Perceived brightness, 0-255, of #RRGGBB or of an ARGB value.
const brightness = (c: string | number) => {
  const n = typeof c === "number" ? c : parseInt(c.replace("#", "").slice(-6), 16);
  return (((n >> 16) & 255) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000;
};
export const isDarkColor = (hex: string) => brightness(hex) < 128;

// --- the board in the light and dark themes ---
// A board stores one background, shared by everyone on it. The dark theme shows each light
// background as a dark counterpart (the default one is --board in globals.css); dark ones stay.
// Only the display changes, never what is saved.
const DARK_BOARDS: Record<string, string> = {
  "#FFFFFF": "#13111A", "#F8F8F8": "#1B1B1D", "#FFF7ED": "#221C15",
  "#F0FDF4": "#121F18", "#EFF6FF": "#111A26", "#FAF5FF": "#1C1527",
};
export function boardColor(hex: string, theme: "light" | "dark") {
  const h = hex.toUpperCase();
  if (theme === "light" || isDarkColor(h)) return h;
  if (DARK_BOARDS[h]) return DARK_BOARDS[h];
  // Any other light colour: a 10% tint of it over the default dark board.
  const n = parseInt(h.slice(1, 7), 16), base = 0x13111a;
  const mix = (shift: number) => Math.round(((base >> shift) & 255) * 0.9 + ((n >> shift) & 255) * 0.1);
  return `#${((mix(16) << 16) | (mix(8) << 8) | mix(0)).toString(16).padStart(6, "0").toUpperCase()}`;
}

// Lines and loose text drawn straight on the board: near-black shows light on a dark board, and
// near-white shows dark on a light one, so the default black arrows stay visible either way.
export function inkCss(argb: number | string, boardDark: boolean) {
  const n = typeof argb === "string" ? parseInt(argb, 16) : argb;
  const alpha = (((n >>> 24) & 255) / 255).toFixed(3);
  const b = brightness(n);
  if (boardDark && b < 60) return `rgba(236,233,243,${alpha})`;
  if (!boardDark && b > 230) return `rgba(26,26,26,${alpha})`;
  return argbToCss(n);
}

// --- geometry ---
export function bounds(o: ShapeObject): Rect {
  if (o.object_type === "circle") return { x: o.center.x - o.radius, y: o.center.y - o.radius, w: o.radius * 2, h: o.radius * 2 };
  return { x: o.top_left.x, y: o.top_left.y, w: o.bottom_right.x - o.top_left.x, h: o.bottom_right.y - o.top_left.y };
}

export function withBounds<T extends ShapeObject>(o: T, r: Rect): T {
  const w = Math.max(20, r.w), h = Math.max(20, r.h);
  if (o.object_type === "circle") {
    const radius = Math.min(w, h) / 2;
    return { ...o, center: { x: r.x + radius, y: r.y + radius }, radius };
  }
  // Square-ish types keep a 1:1 aspect ratio.
  const keepSquare = o.object_type === "square" || o.object_type === "rounded_square";
  const s = Math.max(w, h);
  return { ...o, top_left: { x: r.x, y: r.y }, bottom_right: { x: r.x + (keepSquare ? s : w), y: r.y + (keepSquare ? s : h) } };
}

// Bounds of anything that has a position of its own (connectors follow their shapes).
export function objectBounds(o: ShapeObject | LineObject): Rect {
  if (o.object_type !== "line") return bounds(o);
  return { x: Math.min(o.start.x, o.end.x), y: Math.min(o.start.y, o.end.y), w: Math.abs(o.end.x - o.start.x), h: Math.abs(o.end.y - o.start.y) };
}

export function translate<T extends ShapeObject | LineObject>(o: T, dx: number, dy: number): T {
  if (o.object_type === "line") return { ...o, start: { x: o.start.x + dx, y: o.start.y + dy }, end: { x: o.end.x + dx, y: o.end.y + dy } };
  const r = bounds(o as ShapeObject);
  return withBounds(o as ShapeObject, { ...r, x: r.x + dx, y: r.y + dy }) as T;
}

// The box dragged out from a to b. square: equal sides, as when holding Shift in Paint.
export function boxFrom(a: Point, b: Point, square = false): Rect {
  let w = b.x - a.x, h = b.y - a.y;
  if (square) { const s = Math.max(Math.abs(w), Math.abs(h)); w = Math.sign(w || 1) * s; h = Math.sign(h || 1) * s; }
  return { x: Math.min(a.x, a.x + w), y: Math.min(a.y, a.y + h), w: Math.abs(w), h: Math.abs(h) };
}

// b moved onto the nearest 45-degree line from a (Shift while drawing a line).
export function snap45(a: Point, b: Point): Point {
  const len = Math.hypot(b.x - a.x, b.y - a.y), ang = Math.round(Math.atan2(b.y - a.y, b.x - a.x) / (Math.PI / 4)) * (Math.PI / 4);
  return { x: a.x + Math.cos(ang) * len, y: a.y + Math.sin(ang) * len };
}

// Rotation and flips. A shape is drawn unrotated in `base`, then `transform` turns it into its
// box. `map` says where a point of `base` lands, so text boxes can follow without rotating text.
export function orientation(o: ShapeObject) {
  const r = bounds(o), rot = o.object_type === "circle" ? 0 : (((o.rotation ?? 0) % 360) + 360) % 360;
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2, swap = rot % 180 !== 0;
  const base = swap ? { x: cx - r.h / 2, y: cy - r.w / 2, w: r.h, h: r.w } : r;
  const fx = o.flip_x ? -1 : 1, fy = o.flip_y ? -1 : 1;
  const transform = rot || fx < 0 || fy < 0
    ? `rotate(${rot} ${cx} ${cy}) translate(${cx} ${cy}) scale(${fx} ${fy}) translate(${-cx} ${-cy})` : undefined;
  const map = (p: Point): Point => {
    let x = (p.x - cx) * fx, y = (p.y - cy) * fy;
    for (let i = 0; i < rot / 90; i++) [x, y] = [-y, x];
    return { x: cx + x, y: cy + y };
  };
  return { base, transform, map };
}

// A quarter turn clockwise: the box turns with the shape, around its centre.
export function rotate90<T extends ShapeObject>(o: T): T {
  const r = bounds(o), cx = r.x + r.w / 2, cy = r.y + r.h / 2;
  const turned = { ...o, rotation: ((o.rotation ?? 0) + 90) % 360 };
  return withBounds(turned, { x: cx - r.h / 2, y: cy - r.w / 2, w: r.h, h: r.w });
}

// Flip as seen on screen: on a shape turned 90 degrees, a horizontal flip is a vertical one in its own frame.
export function flip<T extends ShapeObject>(o: T, horizontal: boolean): T {
  const sideways = ((o.rotation ?? 0) / 90) % 2 === 1;
  return horizontal !== sideways ? { ...o, flip_x: !o.flip_x } : { ...o, flip_y: !o.flip_y };
}

export const contains = (r: Rect, p: Point) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;

export const anchorPoint = (o: ShapeObject, a: Point): Point => {
  const r = bounds(o);
  return { x: r.x + r.w / 2 + (a.x * r.w) / 2, y: r.y + r.h / 2 + (a.y * r.h) / 2 };
};

export const ANCHORS: Point[] = [{ x: 0, y: -1 }, { x: 0, y: 1 }, { x: -1, y: 0 }, { x: 1, y: 0 }];

// Orthogonal elbow route between two anchors (stepped connectors), as a list of corner points.
export function connectorPoints(s: Point, sa: Point, t: Point, ta: Point, offset = 0): Point[] {
  const gap = 24;
  const s2 = { x: s.x + sa.x * gap, y: s.y + sa.y * gap };
  const t2 = { x: t.x + ta.x * gap, y: t.y + ta.y * gap };
  const horizontal = sa.x !== 0;
  // Both ends on the same side (a loop back up the chart): run along the outside edge, plus any
  // extra clearance, instead of cutting between the two nodes.
  if (horizontal && sa.x === ta.x) {
    const x = sa.x > 0 ? Math.max(s2.x, t2.x) + offset : Math.min(s2.x, t2.x) - offset;
    return [s, s2, { x, y: s2.y }, { x, y: t2.y }, t2, t];
  }
  if (!horizontal && sa.y === ta.y && ta.x === 0) {
    const y = sa.y > 0 ? Math.max(s2.y, t2.y) + offset : Math.min(s2.y, t2.y) - offset;
    return [s, s2, { x: s2.x, y }, { x: t2.x, y }, t2, t];
  }
  // Bottom out, top in (or the reverse) with the target further along: turn just before the
  // target, so a line that skips rows runs down its own column instead of across a row.
  if (!horizontal && ta.x === 0 && ta.y === -sa.y && (t2.y - s2.y) * sa.y > 0)
    return s2.x === t2.x ? [s, t] : [s, s2, { x: s2.x, y: t2.y }, t2, t];
  // Side out, into the top of a box higher up (a loop back): keep going outward, climb, and
  // come in over the target through the gap above it.
  if (horizontal && ta.x === 0 && ta.y === -1 && t2.y < s2.y) {
    const x = s2.x + sa.x * offset;
    return [s, s2, { x, y: s2.y }, { x, y: t2.y }, t2, t];
  }
  // Side out, top/bottom in (or the reverse): one clean corner when the target lies that way.
  if (horizontal && ta.x === 0 && Math.sign(t2.x - s2.x) === sa.x && (ta.y < 0 ? s2.y <= t2.y : s2.y >= t2.y))
    return [s, s2, { x: t2.x, y: s2.y }, t2, t];
  if (!horizontal && ta.x !== 0 && Math.sign(t2.y - s2.y) === sa.y && (ta.x < 0 ? s2.x <= t2.x : s2.x >= t2.x))
    return [s, s2, { x: s2.x, y: t2.y }, t2, t];
  const mid = horizontal ? { x: (s2.x + t2.x) / 2, y: s2.y } : { x: s2.x, y: (s2.y + t2.y) / 2 };
  const mid2 = horizontal ? { x: mid.x, y: t2.y } : { x: t2.x, y: mid.y };
  return [s, s2, mid, mid2, t2, t];
}

// Halfway along a polyline, by length: where a connector's label sits.
export function midpoint(points: Point[]): Point {
  const lens = points.slice(1).map((p, i) => Math.hypot(p.x - points[i].x, p.y - points[i].y));
  let half = lens.reduce((a, b) => a + b, 0) / 2;
  for (let i = 0; i < lens.length; i++) {
    if (half <= lens[i] && lens[i] > 0) {
      const f = half / lens[i], a = points[i], b = points[i + 1];
      return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
    }
    half -= lens[i];
  }
  return points[points.length - 1];
}

// --- text: stored as Quill-style deltas in JSON strings ---
export function deltaToText(delta?: string | null): string {
  if (!delta) return "";
  try {
    const ops = JSON.parse(delta) as { insert?: unknown }[];
    return ops.map((op) => (typeof op.insert === "string" ? op.insert : "")).join("").replace(/\n$/, "");
  } catch {
    return delta;
  }
}
export const textToDelta = (text: string) => (text ? JSON.stringify([{ insert: text + "\n" }]) : null);

// Where a shape's label goes: a box inside the outline, so text doesn't run over a diamond's or
// triangle's slanted edges. Only the width is binding; a taller label may spill above and below.
// Worked out on the unrotated shape, then turned with it; the text itself stays upright.
export function labelBox(o: ShapeObject): Rect {
  const { base, map } = orientation(o);
  const r = innerBox(o.object_type, base);
  const a = map({ x: r.x, y: r.y }), b = map({ x: r.x + r.w, y: r.y + r.h });
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
}

function innerBox(type: ShapeType, r: Rect): Rect {
  const { x, y, w, h } = r;
  const at = (fx: number, fy: number, fw: number, fh: number) => ({ x: x + w * fx, y: y + h * fy, w: w * fw, h: h * fh });
  switch (type) {
    case "circle": case "ellipse": return at(0.146, 0.146, 0.708, 0.708);
    case "diamond": return at(0.18, 0.32, 0.64, 0.36);
    case "triangle": return at(0.225, 0.55, 0.55, 0.45);
    case "inverted_triangle": return at(0.225, 0, 0.55, 0.45);
    case "right_triangle": return at(0.04, 0.5, 0.5, 0.5);
    case "parallelogram": return at(0.2, 0, 0.6, 1);
    case "pentagon": return at(0.2, 0.3, 0.6, 0.62);
    case "hexagon": return at(0.15, 0.2, 0.7, 0.6);
    case "star": return at(0.3, 0.38, 0.4, 0.36);
    case "heart": return at(0.2, 0.22, 0.6, 0.42);
    case "lightning": return at(0.3, 0.35, 0.4, 0.3);
    case "block_arrow": return at(0, 0.25, 0.66, 0.5);
    case "callout": return at(0, 0, 1, 0.75);
    case "cylinder": { const ry = Math.min(h * 0.15, 20); return { x, y: y + ry * 2, w, h: h - ry * 2 }; }
    default: return r;
  }
}

// Shapes that grow evenly to fit text, keeping their proportions; the rest just get taller.
const ROUND = new Set<ShapeType>(["circle", "ellipse", "diamond", "triangle", "inverted_triangle", "right_triangle", "pentagon", "hexagon", "star", "heart", "lightning"]);

// After editing: grow the shape until text of this height fits its label box. Text boxes also
// shrink to fit, since they have no outline of their own.
export function fitText<T extends ShapeObject>(o: T, textHeight: number): T {
  const r = bounds(o), inner = labelBox(o), need = Math.ceil(textHeight);
  if (o.object_type === "text_box") return withBounds(o, { ...r, h: Math.max(32, need) });
  if (need <= inner.h) return o;
  // Growing wider also rewraps the text onto fewer lines, so the square root of the shortfall is enough.
  if (ROUND.has(o.object_type)) {
    const f = Math.min(2.5, Math.sqrt(need / inner.h));
    return withBounds(o, { ...r, w: r.w * f, h: r.h * f });
  }
  // The label box is a share of the height (all of it for a rectangle): grow by enough to fit.
  return withBounds(o, { ...r, h: r.h + ((need - inner.h) * r.h) / inner.h });
}

// Dark or light text, whichever reads better on this fill.
export function textOn(argb: number): string {
  const r = (argb >>> 16) & 0xff, g = (argb >>> 8) & 0xff, b = argb & 0xff;
  return 0.299 * r + 0.587 * g + 0.114 * b < 140 ? "#ffffff" : "#1a1a1a";
}

// --- factories ---
// Size of a shape placed with a single click instead of dragged out.
const DEFAULT_SIZE: Record<BoxType, [number, number]> = {
  rectangle: [160, 100], square: [100, 100], rounded_square: [100, 100], diamond: [120, 120],
  parallelogram: [160, 100], cylinder: [120, 140], triangle: [120, 110], inverted_triangle: [120, 110],
  sticky_note: [180, 180], text_box: [200, 38],
  rounded_rectangle: [160, 100], ellipse: [150, 100], right_triangle: [120, 110], pentagon: [120, 115], hexagon: [140, 110],
  star: [130, 125], heart: [120, 110], lightning: [90, 130], block_arrow: [160, 90], callout: [170, 110],
};

// at: the centre (a click), or the box itself (a drag). rotation: e.g. 270 for an upward block arrow.
export function createShape(type: ShapeType, at: Point | Rect, rotation = 0): ShapeObject {
  const id = crypto.randomUUID();
  if (type === "circle") {
    const c = "w" in at ? { x: at.x + at.w / 2, y: at.y + at.h / 2 } : at, radius = "w" in at ? Math.max(10, Math.min(at.w, at.h) / 2) : 50;
    return { object_type: "circle", id, color: randomColor(), center: c, radius, text_delta: null };
  }
  // A rotated default box is turned too, so an upward arrow is tall rather than wide.
  const [dw, dh] = rotation % 180 ? [DEFAULT_SIZE[type][1], DEFAULT_SIZE[type][0]] : DEFAULT_SIZE[type];
  const r = "w" in at ? at : { x: at.x - dw / 2, y: at.y - dh / 2, w: dw, h: dh };
  const [w, h] = [Math.max(20, r.w), Math.max(type === "text_box" ? 32 : 20, r.h)];
  const color =
    type === "sticky_note" ? hexToArgb(TERTIARY[Math.floor(Math.random() * TERTIARY.length)])
    : type === "text_box" ? hexToArgb("#000000")
    : randomColor();
  const shape: BoxObject = { object_type: type, id, color, text_delta: null, top_left: { x: r.x, y: r.y }, bottom_right: { x: r.x + w, y: r.y + h } };
  if (rotation) shape.rotation = rotation;
  // Notes are for reading: their text starts larger than a diagram label's.
  if (type === "text_box") shape.font_size = 18;
  if (type === "sticky_note") shape.font_size = 16;
  return shape;
}

export const createLine = (start: Point, end: Point, arrow: boolean): LineObject => ({
  object_type: "line", id: crypto.randomUUID(), start, end, color: "ff1a1a1a", thickness: 2, connection_type: "solid",
  ...(arrow ? { arrow_end: true } : {}),
});

// A copy with a new id, nudged so it doesn't sit exactly on top of the original.
export function duplicate(o: ShapeObject | LineObject, offset = 24): ShapeObject | LineObject {
  return { ...translate(o, offset, offset), id: crypto.randomUUID() };
}

export const createConnector = (source_id: string, source_alignment: Point, target_id: string, target_alignment: Point): ConnectorObject => ({
  object_type: "connector", id: crypto.randomUUID(), color: "dd000000",
  source_id, target_id, source_alignment, target_alignment, thickness: 2, connection_type: "solid",
});

// --- workspace row (note the "last edited" column name has a space) ---
export type WorkspaceRow = {
  id: string;
  owner: string;
  name: string;
  editorId: string[];
  viewerId: string[];
  "last edited": string | null;
  data: { backgroundColor?: string; isStarred?: boolean };
  // Sharing (see supabase/schema.sql). Optional: rows from before the sharing columns, and exports.
  share_code?: string | null;
  link_access?: LinkAccess;
  link_role?: Role;
};

export type Role = "viewer" | "editor";
export type LinkAccess = "restricted" | "anyone" | "approval";
