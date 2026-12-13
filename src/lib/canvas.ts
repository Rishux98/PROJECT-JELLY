// Canvas object model, stored as JSON in the `canvas_objects.object` column.

export const PRIMARY = "#8B5CF6";
export const SECONDARY = ["#30C66F", "#FF6B6B", "#F59E0B", "#A259FF", "#1CC8C0", "#F53F5F", "#3B82F6", "#ED6325", "#737492"];
export const TERTIARY = ["#B9F5CC", "#FFC4BC", "#FAD7A0", "#D4B6F5", "#B9E8FF", "#F8B6BF", "#B3D4FC", "#FFB89E", "#C8C9E1", "#C9C9C9"];

export type Point = { x: number; y: number };
export type Rect = { x: number; y: number; w: number; h: number };

export const BOX_TYPES = [
  "rectangle", "square", "diamond", "rounded_square", "parallelogram",
  "cylinder", "triangle", "inverted_triangle", "sticky_note", "text_box",
] as const;
export type BoxType = (typeof BOX_TYPES)[number];
export type ShapeType = BoxType | "circle";
export type ConnectionType = "solid" | "dotted" | "dashed";

type Base = { id: string; color: number; text_delta?: string | null };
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
export type CanvasObject = ShapeObject | ConnectorObject;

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

// --- factories ---
export function createShape(type: ShapeType, at: Point): ShapeObject {
  const id = crypto.randomUUID();
  if (type === "circle") return { object_type: "circle", id, color: randomColor(), center: at, radius: 50, text_delta: null };
  const size: Record<BoxType, [number, number]> = {
    rectangle: [160, 100], square: [100, 100], rounded_square: [100, 100], diamond: [120, 120],
    parallelogram: [160, 100], cylinder: [120, 140], triangle: [120, 110], inverted_triangle: [120, 110],
    sticky_note: [180, 180], text_box: [180, 50],
  };
  const [w, h] = size[type];
  const color =
    type === "sticky_note" ? hexToArgb(TERTIARY[Math.floor(Math.random() * TERTIARY.length)])
    : type === "text_box" ? hexToArgb("#000000")
    : randomColor();
  return { object_type: type, id, color, text_delta: null, top_left: { x: at.x - w / 2, y: at.y - h / 2 }, bottom_right: { x: at.x + w / 2, y: at.y + h / 2 } };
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
};
