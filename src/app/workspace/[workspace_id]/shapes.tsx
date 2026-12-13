import { useLayoutEffect, useRef, useState } from "react";
import {
  anchorPoint, PRIMARY, ANCHORS, argbToCss, bounds, connectorPoints, deltaToText, labelBox, midpoint, orientation, textOn,
  type ConnectionType, type ConnectorObject, type LineObject, type Point, type Rect, type ShapeObject, type ShapeType,
} from "@/lib/canvas";
import { TEXT_CLASS, textCss, textShortcut } from "./text-style";

// SVG outline for each shape type, drawn inside the (unrotated) box r.
function outline(type: ShapeType, r: Rect, props: React.SVGProps<SVGElement>) {
  const { x, y, w, h } = r;
  const p = props as Record<string, unknown>;
  // Points given as fractions of the box.
  const poly = (pts: [number, number][]) => <polygon points={pts.map(([fx, fy]) => `${x + w * fx},${y + h * fy}`).join(" ")} {...p} />;
  switch (type) {
    case "circle": return <circle cx={x + w / 2} cy={y + h / 2} r={w / 2} {...p} />;
    case "ellipse": return <ellipse cx={x + w / 2} cy={y + h / 2} rx={w / 2} ry={h / 2} {...p} />;
    case "square": return <rect x={x} y={y} width={w} height={h} {...p} />;
    case "rectangle": return <rect x={x} y={y} width={w} height={h} rx={6} {...p} />;
    case "rounded_square": case "rounded_rectangle": return <rect x={x} y={y} width={w} height={h} rx={Math.min(w, h) * 0.2} {...p} />;
    case "sticky_note": return <rect x={x} y={y} width={w} height={h} rx={4} filter="url(#note-shadow)" {...p} />;
    case "text_box": return <rect x={x} y={y} width={w} height={h} {...p} fill="transparent" stroke="none" />;
    case "diamond": return poly([[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]]);
    case "parallelogram": return poly([[0.2, 0], [1, 0], [0.8, 1], [0, 1]]);
    case "triangle": return poly([[0.5, 0], [1, 1], [0, 1]]);
    case "inverted_triangle": return poly([[0, 0], [1, 0], [0.5, 1]]);
    case "right_triangle": return poly([[0, 0], [1, 1], [0, 1]]);
    case "pentagon": return poly([[0.5, 0], [1, 0.38], [0.81, 1], [0.19, 1], [0, 0.38]]);
    case "hexagon": return poly([[0.25, 0], [0.75, 0], [1, 0.5], [0.75, 1], [0.25, 1], [0, 0.5]]);
    case "lightning": return poly([[0.38, 0], [0.7, 0], [0.55, 0.36], [0.82, 0.36], [0.28, 1], [0.42, 0.52], [0.16, 0.52]]);
    case "block_arrow": return poly([[0, 0.25], [0.62, 0.25], [0.62, 0], [1, 0.5], [0.62, 1], [0.62, 0.75], [0, 0.75]]);
    case "star": {
      // Five points on the box's ellipse, alternating with an inner ring.
      const pts: [number, number][] = [];
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5, k = i % 2 ? 0.4 : 1;
        pts.push([0.5 + 0.5 * k * Math.cos(a), 0.53 + 0.5 * k * Math.sin(a)]);
      }
      return poly(pts);
    }
    case "heart": {
      const X = (f: number) => x + w * f, Y = (f: number) => y + h * f;
      return <path d={`M${X(0.5)},${Y(0.28)} C${X(0.5)},${Y(0.05)} ${X(0)},${Y(0)} ${X(0)},${Y(0.33)} C${X(0)},${Y(0.6)} ${X(0.5)},${Y(0.78)} ${X(0.5)},${Y(1)} C${X(0.5)},${Y(0.78)} ${X(1)},${Y(0.6)} ${X(1)},${Y(0.33)} C${X(1)},${Y(0)} ${X(0.5)},${Y(0.05)} ${X(0.5)},${Y(0.28)} Z`} {...p} />;
    }
    case "callout": {
      // Speech bubble: a rounded box over the top three quarters, tail bottom left.
      const b = y + h * 0.75, k = Math.min(w, h * 0.75) * 0.15;
      return <path d={`M${x + k},${y} H${x + w - k} Q${x + w},${y} ${x + w},${y + k} V${b - k} Q${x + w},${b} ${x + w - k},${b} H${x + w * 0.38} L${x + w * 0.14},${y + h} L${x + w * 0.2},${b} H${x + k} Q${x},${b} ${x},${b - k} V${y + k} Q${x},${y} ${x + k},${y} Z`} {...p} />;
    }
    case "cylinder": {
      const ry = Math.min(h * 0.15, 20);
      return (
        <g {...(p as React.SVGProps<SVGGElement>)}>
          {/* vector-effect isn't inherited, so the palette icon's thin stroke is set on each part */}
          <path d={`M${x},${y + ry} L${x},${y + h - ry} A${w / 2},${ry} 0 0 0 ${x + w},${y + h - ry} L${x + w},${y + ry}`} vectorEffect={props.vectorEffect} />
          <ellipse cx={x + w / 2} cy={y + ry} rx={w / 2} ry={ry} vectorEffect={props.vectorEffect} />
        </g>
      );
    }
  }
}

// Dash pattern for an outline or line of this width.
export const dash = (style: ConnectionType | undefined, width: number) =>
  style === "dashed" ? `${width * 3 + 4} ${width * 2 + 3}` : style === "dotted" ? `0.1 ${width * 2 + 2}` : undefined;

// Black-ish ink (the default for lines, connectors and text) would vanish on a dark board, so it's drawn light there.
function inkCss(argb: number | string, darkBoard: boolean) {
  const n = typeof argb === "string" ? parseInt(argb, 16) : argb;
  const blackish = ((n >> 16) & 255) < 64 && ((n >> 8) & 255) < 64 && (n & 255) < 64;
  return darkBoard && blackish ? argbToCss((n >>> 24) * 0x1000000 + 0xe5e5e5) : argbToCss(argb);
}

export function Shape({ o, selected, editing, readOnly, darkBoard, onTextDone, onTextStyle }: {
  o: ShapeObject; selected: boolean; editing: boolean; readOnly: boolean; darkBoard: boolean;
  onTextDone: (text: string, height: number) => void;
  onTextStyle: (patch: Partial<ShapeObject>) => void;
}) {
  const r = bounds(o);
  const isText = o.object_type === "text_box", top = o.object_type === "sticky_note", hollow = o.fill === "none";
  const text = deltaToText(o.text_delta);
  // A chosen text colour, else one that reads against the fill (or the board, with no fill).
  // Text straight on the board (a text box without highlight, a shape without fill) follows the board.
  const onBoard = isText ? o.text_bg == null : hollow;
  const chosen = isText ? o.color : o.text_color;
  const color = chosen != null ? (onBoard ? inkCss(chosen, darkBoard) : argbToCss(chosen))
    : hollow ? (darkBoard ? "#f5f5f5" : "#1a1a1a") : textOn(o.color);
  const style = { ...textCss(o), color };
  const { base, transform } = orientation(o);
  const inner = labelBox(o);
  const sw = o.stroke_width ?? 1.5;
  // Text is centred on the label box (sticky notes: from the top), as wide as the label box and
  // as tall as the shape. While editing it grows with the text instead of being cut off.
  const [height, setHeight] = useState(0);
  const h = editing ? Math.max(r.h, height) : r.h;
  const y = top ? inner.y : inner.y + inner.h / 2 - h / 2;

  return (
    <g data-role="shape" data-id={o.id} style={{ cursor: readOnly ? "default" : "move" }}>
      <g transform={transform}>
        {outline(o.object_type, base, {
          fill: hollow ? "transparent" : argbToCss(o.color),
          stroke: sw <= 0 ? "none" : o.stroke_color != null ? (hollow ? inkCss(o.stroke_color, darkBoard) : argbToCss(o.stroke_color))
            : darkBoard ? "rgba(255,255,255,0.3)" : "rgba(0,0,0,0.25)",
          strokeWidth: sw, strokeDasharray: dash(o.stroke_style, sw), strokeLinecap: "round", strokeLinejoin: "round",
        })}
      </g>
      {isText && o.text_bg != null && <rect x={r.x} y={r.y} width={r.w} height={r.h} rx={4} fill={argbToCss(o.text_bg)} />}
      <foreignObject x={inner.x} y={y} width={inner.w} height={h} pointerEvents={editing ? "auto" : "none"}>
        <div className="flex h-full w-full justify-center" style={{ alignItems: top ? "flex-start" : "center" }}>
          {editing ? (
            <TextEditor text={text} style={style} onHeight={setHeight}
              fill={isText ? (o.text_bg != null ? argbToCss(o.text_bg) : "transparent") : hollow ? "transparent" : argbToCss(o.color)}
              onShortcut={(e) => { const patch = textShortcut(e, o); if (patch) onTextStyle(patch); return !!patch; }}
              onDone={(value, textHeight) => { setHeight(0); onTextDone(value, textHeight); }} />
          ) : (
            <div className={`${TEXT_CLASS} max-h-full overflow-hidden`} style={style}>
              {text || (isText && !readOnly ? <span className="opacity-40">Double-click to type</span> : null)}
            </div>
          )}
        </div>
      </foreignObject>
      {selected && !readOnly && !editing && <Handles o={o} r={r} />}
    </g>
  );
}

// Esc, Ctrl/Cmd+Enter or clicking elsewhere finishes; Enter is a new line.
// fill: the shape's colour behind the text, so a label that outgrows the shape while being typed
// stays readable until the shape grows to fit it.
// onShortcut: true if the key was a text-style shortcut (Ctrl+B and so on) and has been applied.
function TextEditor({ text, style, fill, onHeight, onShortcut, onDone }: {
  text: string; style: React.CSSProperties; fill: string; onHeight: (h: number) => void;
  onShortcut: (e: React.KeyboardEvent) => boolean; onDone: (text: string, height: number) => void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  // Height of the text itself: collapse the field, read what it would scroll to, grow back.
  const fit = () => {
    const el = ref.current!;
    el.style.height = "0px";
    const h = el.scrollHeight;
    el.style.height = `${h}px`;
    onHeight(h);
    return h;
  };
  useLayoutEffect(() => {
    const el = ref.current!;
    fit();
    el.focus({ preventScroll: true });
    el.setSelectionRange(el.value.length, el.value.length); // caret at the end, not the start
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when editing starts
  }, []);
  // A new size or font while typing changes how tall the text is.
  const styleKey = JSON.stringify(style);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- fit() reads the field itself
  useLayoutEffect(() => { fit(); }, [styleKey]);
  return (
    <textarea ref={ref} defaultValue={text} aria-label="Node text" rows={1} placeholder="Type here" spellCheck
      className={`${TEXT_CLASS} resize-none overflow-hidden rounded caret-current outline-none placeholder:opacity-40`} style={{ ...style, background: fill }}
      onInput={fit}
      onBlur={(e) => onDone(e.target.value.replace(/\s+$/, ""), fit())}
      onKeyDown={(e) => {
        e.stopPropagation(); // keep canvas shortcuts out of the text
        if (onShortcut(e)) { e.preventDefault(); return; }
        if (e.key === "Escape" || (e.key === "Enter" && (e.ctrlKey || e.metaKey))) { e.preventDefault(); e.currentTarget.blur(); }
      }} />
  );
}

// Eight handles, as in Paint: corners resize both ways, edges one way. Plus the connector dots.
const HANDLES = [
  ["tl", 0, 0, "nwse"], ["t", 0.5, 0, "ns"], ["tr", 1, 0, "nesw"], ["r", 1, 0.5, "ew"],
  ["br", 1, 1, "nwse"], ["b", 0.5, 1, "ns"], ["bl", 0, 1, "nesw"], ["l", 0, 0.5, "ew"],
] as const;

function Handles({ o, r }: { o: ShapeObject; r: Rect }) {
  return (
    <g className="no-export">
      <rect x={r.x} y={r.y} width={r.w} height={r.h} fill="none" stroke={PRIMARY} strokeDasharray="4 3" pointerEvents="none" />
      {HANDLES.map(([c, fx, fy, cursor]) => (
        <rect key={c} data-role="resize" data-corner={c} x={r.x + r.w * fx - 5} y={r.y + r.h * fy - 5} width={10} height={10} rx={c.length === 1 ? 5 : 1}
          fill="#fff" stroke={PRIMARY} style={{ cursor: `${cursor}-resize` }} />
      ))}
      {ANCHORS.map((a) => {
        const p = anchorPoint(o, a);
        const off = 22;
        return (
          <circle key={`${a.x},${a.y}`} data-role="anchor" data-ax={a.x} data-ay={a.y}
            cx={p.x + a.x * off} cy={p.y + a.y * off} r={6} fill={PRIMARY} stroke="#fff" strokeWidth={2} style={{ cursor: "crosshair" }} />
        );
      })}
    </g>
  );
}

const DASH = { solid: undefined, dashed: "10 6", dotted: "2 5" };

export function Connector({ c, source, target, selected, darkBoard }: {
  c: ConnectorObject; source: ShapeObject; target: ShapeObject; selected: boolean; darkBoard: boolean;
}) {
  const points = connectorPoints(anchorPoint(source, c.source_alignment), c.source_alignment, anchorPoint(target, c.target_alignment), c.target_alignment, c.route_offset ?? 0);
  const d = points.map((p, i) => `${i ? "L" : "M"}${p.x},${p.y}`).join(" ");
  const label = c.label?.trim();
  const at = label ? midpoint(points) : null;
  return (
    <g data-role="connector" data-id={c.id} style={{ cursor: "pointer" }}>
      <path d={d} fill="none" stroke="transparent" strokeWidth={14} />
      <path d={d} fill="none" stroke={selected ? PRIMARY : inkCss(c.color, darkBoard)} strokeWidth={c.thickness}
        strokeDasharray={DASH[c.connection_type]} strokeLinecap="round" strokeLinejoin="round" markerEnd="url(#arrow)" />
      {at && <Label at={at} text={label!} selected={selected} />}
    </g>
  );
}

function Label({ at, text, selected }: { at: Point; text: string; selected: boolean }) {
  const w = Math.max(28, text.length * 7 + 14);
  return (
    <g>
      <rect x={at.x - w / 2} y={at.y - 11} width={w} height={22} rx={11} fill="#fff" stroke={selected ? PRIMARY : "rgba(0,0,0,0.15)"} />
      <text x={at.x} y={at.y} textAnchor="middle" dominantBaseline="central" fontSize={12} fill="#1a1a1a">{text}</text>
    </g>
  );
}

// Free line or arrow. Arrowheads are plain triangles in the line's colour, so they look the same
// in every browser and in exported SVG.
export function Line({ l, selected, readOnly, darkBoard }: { l: LineObject; selected: boolean; readOnly: boolean; darkBoard: boolean }) {
  const t = l.thickness, color = inkCss(l.color, darkBoard);
  const len = Math.hypot(l.end.x - l.start.x, l.end.y - l.start.y) || 1;
  const ux = (l.end.x - l.start.x) / len, uy = (l.end.y - l.start.y) / len;
  const head = Math.min(len * 0.45, 9 + t * 2.5), half = 4.5 + t * 1.5;
  const tip = (p: Point, dir: 1 | -1) => {
    const bx = p.x - ux * head * dir, by = p.y - uy * head * dir;
    return `${p.x},${p.y} ${bx - uy * half},${by + ux * half} ${bx + uy * half},${by - ux * half}`;
  };
  // Stop the shaft inside the arrowhead, so a thick line doesn't poke out past the tip.
  const s = l.arrow_start ? { x: l.start.x + ux * head * 0.7, y: l.start.y + uy * head * 0.7 } : l.start;
  const e = l.arrow_end ? { x: l.end.x - ux * head * 0.7, y: l.end.y - uy * head * 0.7 } : l.end;
  const d = `M${l.start.x},${l.start.y} L${l.end.x},${l.end.y}`;
  const label = l.label?.trim();
  return (
    <g data-role="line" data-id={l.id} style={{ cursor: readOnly ? "default" : "move" }}>
      {selected && <path className="no-export" d={d} stroke={PRIMARY} strokeOpacity={0.25} strokeWidth={t + 8} strokeLinecap="round" fill="none" />}
      <path d={d} stroke="transparent" strokeWidth={Math.max(14, t + 10)} fill="none" />
      <path d={`M${s.x},${s.y} L${e.x},${e.y}`} stroke={color} strokeWidth={t} strokeDasharray={dash(l.connection_type, t)}
        strokeLinecap="round" fill="none" />
      {l.arrow_start && <polygon points={tip(l.start, -1)} fill={color} stroke={color} strokeWidth={1} strokeLinejoin="round" />}
      {l.arrow_end && <polygon points={tip(l.end, 1)} fill={color} stroke={color} strokeWidth={1} strokeLinejoin="round" />}
      {label && <Label at={{ x: (l.start.x + l.end.x) / 2, y: (l.start.y + l.end.y) / 2 }} text={label} selected={selected} />}
      {selected && !readOnly && (["start", "end"] as const).map((end) => (
        <circle key={end} className="no-export" data-role="line-end" data-end={end} cx={l[end].x} cy={l[end].y} r={6}
          fill="#fff" stroke={PRIMARY} strokeWidth={2} style={{ cursor: "crosshair" }} />
      ))}
    </g>
  );
}

// Small picture of a shape for the tool palette, drawn with the same outlines as the canvas. Drawn
// on a 100-unit grid so details like corner radii come out in proportion; the stroke stays thin.
export function ShapeIcon({ type, rotation = 0 }: { type: ShapeType; rotation?: number }) {
  const r = type === "circle" ? { x: 18, y: 18, w: 64, h: 64 } : { x: 8, y: 20, w: 84, h: 60 };
  return (
    <svg viewBox="0 0 100 100" className="h-5 w-5" aria-hidden="true">
      <g transform={rotation ? `rotate(${rotation} 50 50)` : undefined}>
        {outline(type, r, { fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinejoin: "round", vectorEffect: "non-scaling-stroke" })}
      </g>
    </svg>
  );
}
