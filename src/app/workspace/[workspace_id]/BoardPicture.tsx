"use client";

// A still picture of a board: its shapes, lines and connectors, fitted to the frame.
// Used for the project cards on the dashboard and as the source of their downloads.
import { forwardRef } from "react";
import {
  hexToArgb, isShape, objectBounds, textOn,
  type CanvasObject, type ConnectorObject, type LineObject, type Rect, type ShapeObject,
} from "@/lib/canvas";
import { Connector, Line, Shape } from "./shapes";

const noop = () => {};

// The area the board's content covers, with a margin; null for an empty board.
export function boardBox(objects: CanvasObject[], pad = 40): Rect | null {
  const rs = objects.filter((o): o is ShapeObject | LineObject => o.object_type !== "connector").map(objectBounds);
  if (!rs.length) return null;
  const x = Math.min(...rs.map((r) => r.x)) - pad, y = Math.min(...rs.map((r) => r.y)) - pad;
  return { x, y, w: Math.max(...rs.map((r) => r.x + r.w)) - x + pad, h: Math.max(...rs.map((r) => r.y + r.h)) - y + pad };
}

// The markers and filters the shapes refer to (the board itself defines the same ones).
export function BoardDefs() {
  return (
    <defs>
      <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
        <path d="M0,0 L10,5 L0,10 z" fill="context-stroke" />
      </marker>
      <filter id="note-shadow"><feDropShadow dx="0" dy="2" stdDeviation="2" floodOpacity="0.2" /></filter>
    </defs>
  );
}

export const BoardPicture = forwardRef<SVGSVGElement, { objects: CanvasObject[]; background: string; className?: string }>(
  function BoardPicture({ objects, background, className }, ref) {
    const box = boardBox(objects);
    if (!box) return null;
    const byId = Object.fromEntries(objects.map((o) => [o.id, o]));
    const darkBoard = textOn(hexToArgb(background)) === "#ffffff";
    return (
      <svg ref={ref} className={className} viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`} preserveAspectRatio="xMidYMid meet"
        aria-hidden="true" style={{ background }}>
        <BoardDefs />
        {objects.filter((o): o is ConnectorObject => o.object_type === "connector").map((c) => {
          const s = byId[c.source_id], t = byId[c.target_id];
          return isShape(s) && isShape(t) ? <Connector key={c.id} c={c} source={s} target={t} selected={false} darkBoard={darkBoard} /> : null;
        })}
        {objects.filter(isShape).map((o) => (
          <Shape key={o.id} o={o} selected={false} editing={false} readOnly darkBoard={darkBoard} onTextDone={noop} onTextStyle={noop} />
        ))}
        {objects.filter((o): o is LineObject => o.object_type === "line").map((l) => <Line key={l.id} l={l} selected={false} readOnly darkBoard={darkBoard} />)}
      </svg>
    );
  },
);
