import {
  anchorPoint, PRIMARY, ANCHORS, argbToCss, bounds, connectorPoints, deltaToText, inkCss, midpoint, type ConnectorObject, type Rect, type ShapeObject,
} from "@/lib/canvas";

// SVG outline for each node type, drawn inside its bounding box.
function outline(o: ShapeObject, r: Rect, props: React.SVGProps<SVGElement>) {
  const { x, y, w, h } = r;
  const p = props as Record<string, unknown>;
  switch (o.object_type) {
    case "circle": return <circle cx={x + w / 2} cy={y + h / 2} r={w / 2} {...p} />;
    case "square": return <rect x={x} y={y} width={w} height={h} {...p} />;
    case "rectangle": return <rect x={x} y={y} width={w} height={h} rx={6} {...p} />;
    case "rounded_square": return <rect x={x} y={y} width={w} height={h} rx={Math.min(w, h) * 0.2} {...p} />;
    case "sticky_note": return <rect x={x} y={y} width={w} height={h} rx={4} filter="url(#note-shadow)" {...p} />;
    case "text_box": return <rect x={x} y={y} width={w} height={h} {...p} fill="transparent" stroke="none" />;
    case "diamond": return <polygon points={`${x + w / 2},${y} ${x + w},${y + h / 2} ${x + w / 2},${y + h} ${x},${y + h / 2}`} {...p} />;
    case "parallelogram": { const s = w * 0.2; return <polygon points={`${x + s},${y} ${x + w},${y} ${x + w - s},${y + h} ${x},${y + h}`} {...p} />; }
    case "triangle": return <polygon points={`${x + w / 2},${y} ${x + w},${y + h} ${x},${y + h}`} {...p} />;
    case "inverted_triangle": return <polygon points={`${x},${y} ${x + w},${y} ${x + w / 2},${y + h}`} {...p} />;
    case "cylinder": {
      const ry = Math.min(h * 0.15, 20);
      return (
        <g {...(p as React.SVGProps<SVGGElement>)}>
          <path d={`M${x},${y + ry} L${x},${y + h - ry} A${w / 2},${ry} 0 0 0 ${x + w},${y + h - ry} L${x + w},${y + ry}`} />
          <ellipse cx={x + w / 2} cy={y + ry} rx={w / 2} ry={ry} />
        </g>
      );
    }
  }
}

// `boardDark`: the board shows dark (its colour or the dark theme), so text drawn straight on it turns light.
export function Shape({ o, selected, editing, readOnly, boardDark, onTextDone }: {
  o: ShapeObject; selected: boolean; editing: boolean; readOnly: boolean; boardDark: boolean; onTextDone: (text: string) => void;
}) {
  const r = bounds(o);
  const isText = o.object_type === "text_box";
  const text = deltaToText(o.text_delta);
  const textColor = isText ? inkCss(o.color, boardDark) : "#1a1a1a";

  return (
    <g data-role="shape" data-id={o.id} style={{ cursor: readOnly ? "default" : "move" }}>
      {outline(o, r, { fill: argbToCss(o.color), stroke: "rgba(0,0,0,0.25)", strokeWidth: 1.5 })}
      <foreignObject x={r.x} y={r.y} width={r.w} height={r.h} pointerEvents={editing ? "auto" : "none"}>
        {editing ? (
          <textarea
            autoFocus defaultValue={text} aria-label="Node text"
            onBlur={(e) => onTextDone(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Escape") e.currentTarget.blur(); e.stopPropagation(); }}
            className={`h-full w-full resize-none p-2 text-center text-sm outline-none ${isText && boardDark ? "bg-black/40 text-[#ece9f3]" : "bg-white/60 text-[#1a1a1a]"}`}
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center overflow-hidden p-2 text-center text-sm break-words whitespace-pre-wrap"
            style={{ color: textColor, alignItems: o.object_type === "sticky_note" ? "flex-start" : "center" }}>
            {text || (isText ? <span className="opacity-40">Double-click to type</span> : null)}
          </div>
        )}
      </foreignObject>
      {selected && !readOnly && <Handles o={o} r={r} />}
    </g>
  );
}

function Handles({ o, r }: { o: ShapeObject; r: Rect }) {
  const corners = { tl: [r.x, r.y], tr: [r.x + r.w, r.y], bl: [r.x, r.y + r.h], br: [r.x + r.w, r.y + r.h] } as const;
  return (
    <g className="no-export">
      <rect x={r.x} y={r.y} width={r.w} height={r.h} fill="none" stroke={PRIMARY} strokeDasharray="4 3" pointerEvents="none" />
      {Object.entries(corners).map(([c, [cx, cy]]) => (
        <rect key={c} data-role="resize" data-corner={c} x={cx - 5} y={cy - 5} width={10} height={10} fill="#fff" stroke={PRIMARY}
          style={{ cursor: c === "tl" || c === "br" ? "nwse-resize" : "nesw-resize" }} />
      ))}
      {ANCHORS.map((a) => {
        const p = anchorPoint(o, a);
        const off = 16;
        return (
          <circle key={`${a.x},${a.y}`} data-role="anchor" data-ax={a.x} data-ay={a.y}
            cx={p.x + a.x * off} cy={p.y + a.y * off} r={6} fill={PRIMARY} stroke="#fff" strokeWidth={2} style={{ cursor: "crosshair" }} />
        );
      })}
    </g>
  );
}

const DASH = { solid: undefined, dashed: "10 6", dotted: "2 5" };

export function Connector({ c, source, target, selected, boardDark }: {
  c: ConnectorObject; source: ShapeObject; target: ShapeObject; selected: boolean; boardDark: boolean;
}) {
  const points = connectorPoints(anchorPoint(source, c.source_alignment), c.source_alignment, anchorPoint(target, c.target_alignment), c.target_alignment, c.route_offset ?? 0);
  const d = points.map((p, i) => `${i ? "L" : "M"}${p.x},${p.y}`).join(" ");
  const label = c.label?.trim();
  const at = label ? midpoint(points) : null;
  const w = label ? Math.max(28, label.length * 7 + 14) : 0;
  return (
    <g data-role="connector" data-id={c.id} style={{ cursor: "pointer" }}>
      <path d={d} fill="none" stroke="transparent" strokeWidth={14} />
      <path d={d} fill="none" stroke={selected ? PRIMARY : inkCss(c.color, boardDark)} strokeWidth={c.thickness}
        strokeDasharray={DASH[c.connection_type]} strokeLinecap="round" strokeLinejoin="round" markerEnd="url(#arrow)" />
      {at && (
        <g>
          <rect x={at.x - w / 2} y={at.y - 11} width={w} height={22} rx={11} fill="#fff" stroke={selected ? PRIMARY : "rgba(0,0,0,0.15)"} />
          <text x={at.x} y={at.y} textAnchor="middle" dominantBaseline="central" fontSize={12} fill="#1a1a1a">{label}</text>
        </g>
      )}
    </g>
  );
}
