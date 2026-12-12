"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ANCHORS, anchorPoint, bounds, PRIMARY, type Rect, createConnector, createShape, hexToArgb, SECONDARY, TERTIARY, textToDelta, withBounds,
  type CanvasObject, type ConnectionType, type ConnectorObject, type Point, type ShapeObject, type ShapeType, type WorkspaceRow,
} from "@/lib/canvas";
import { createClient } from "@/lib/supabase/client";
import { Logo } from "@/app/Logo";
import { HelpButton, Tour, useTour, type TourStep } from "@/app/Tour";
import { saveObjects, updateWorkspace } from "./actions";
import Copilot from "./Copilot";
import { Connector, Shape } from "./shapes";

type Objects = Record<string, CanvasObject>;
type Mode = "pointer" | "hand" | ShapeType;
type Drag =
  | { kind: "move"; id: string; start: Point; orig: ShapeObject; before: Objects }
  | { kind: "resize"; id: string; corner: string; start: Point; orig: ShapeObject; before: Objects }
  | { kind: "pan"; start: Point; origin: Point }
  | { kind: "connect"; sourceId: string; anchor: Point };

const TOOLS: { mode: Mode; label: string; key: string }[] = [
  { mode: "pointer", label: "↖ Select", key: "v" }, { mode: "hand", label: "✋ Pan", key: "h" },
  { mode: "rectangle", label: "▭ Rectangle", key: "r" }, { mode: "square", label: "□ Square", key: "s" },
  { mode: "rounded_square", label: "▢ Rounded", key: "" }, { mode: "circle", label: "○ Circle", key: "c" },
  { mode: "diamond", label: "◇ Diamond", key: "d" }, { mode: "parallelogram", label: "▱ Parallelogram", key: "p" },
  { mode: "cylinder", label: "⛁ Cylinder", key: "" }, { mode: "triangle", label: "△ Triangle", key: "" },
  { mode: "inverted_triangle", label: "▽ Inverted", key: "" }, { mode: "text_box", label: "T Text", key: "t" },
  { mode: "sticky_note", label: "🗒 Sticky note", key: "n" },
];
const TOUR: TourStep[] = [
  { title: "This is your canvas", body: "Drag empty space to pan and Ctrl + scroll to zoom. Everything saves as you go and syncs live to anyone else with this board open." },
  { target: "tools", title: "Add shapes", body: <>Pick a shape, or press its key (R, C, D, T, N…), then click the canvas to place it. Double-click a shape to type in it.</> },
  { title: "Connect them", body: "Select a shape, then drag from one of its purple dots onto another shape to draw an arrow. Click an arrow to restyle it or give it a label like Yes / No." },
  { target: "copilot", title: "Let AI draw it", body: <>Describe a process, or press 🎙 and say it in Hindi or English, and the copilot draws the whole flowchart. It reads a short summary back to you, and a meter shows today&apos;s AI spend.</> },
  { target: "history", title: "Undo anything", body: "AI drawings too: Ctrl+Z takes a whole generated flowchart off in one step." },
  { target: "export", title: "Take it with you", body: "Export JSON to re-import later, or SVG for slides and docs." },
  { target: "help", title: "Replay any time", body: "Open this tour again from the ? button." },
];
const BACKGROUNDS = ["#FFFFFF", "#F8F8F8", "#FFF7ED", "#F0FDF4", "#EFF6FF", "#FAF5FF", "#1E1E1E"];

// Which objects changed between two snapshots (objects are replaced, never mutated).
function diff(a: Objects, b: Objects) {
  return { upsert: Object.values(b).filter((o) => a[o.id] !== o), remove: Object.keys(a).filter((id) => !b[id]) };
}

export default function Canvas({ workspace, initial, readOnly }: { workspace: WorkspaceRow; initial: CanvasObject[]; readOnly: boolean }) {
  const supabase = useMemo(() => createClient(), []);
  const [objects, setObjects] = useState<Objects>(() => Object.fromEntries(initial.map((o) => [o.id, o])));
  const objectsRef = useRef(objects);
  const [mode, setMode] = useState<Mode>("pointer");
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [view, setView] = useState({ x: 0, y: 0, scale: 1 });
  const [connect, setConnect] = useState<{ source: string; anchor: Point; to: Point } | null>(null);
  const [hist, setHist] = useState({ past: 0, future: 0 });
  const [name, setName] = useState(workspace.name);
  const [bg, setBg] = useState(workspace.data?.backgroundColor ? `#${workspace.data.backgroundColor.slice(-6)}` : "#FFFFFF");
  const [status, setStatus] = useState("");
  const [copilot, setCopilot] = useState(false);
  const tour = useTour("canvas");
  const history = useRef<{ past: Objects[]; future: Objects[] }>({ past: [], future: [] });
  const drag = useRef<Drag | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const channel = useRef<ReturnType<typeof supabase.channel> | null>(null);

  const setObjs = (next: Objects) => {
    objectsRef.current = next;
    setObjects(next);
    setHist({ past: history.current.past.length, future: history.current.future.length });
  };

  // --- realtime: one broadcast channel per workspace ("canvas:<workspace id>") ---
  useEffect(() => {
    const ch = supabase.channel(`canvas:${workspace.id}`);
    ch.on("broadcast", { event: "canvas" }, ({ payload }) => {
      if (payload.workspace_id !== workspace.id) return;
      const next = { ...objectsRef.current };
      for (const o of payload.upsert as CanvasObject[]) next[o.id] = o;
      for (const id of payload.remove as string[]) delete next[id];
      setObjs(next);
    }).subscribe();
    channel.current = ch;
    return () => { supabase.removeChannel(ch); };
  }, [supabase, workspace.id]);

  const broadcast = (upsert: CanvasObject[], remove: string[] = []) =>
    channel.current?.send({ type: "broadcast", event: "canvas", payload: { workspace_id: workspace.id, upsert, remove } });

  async function persist(a: Objects, b: Objects) {
    const { upsert, remove } = diff(a, b);
    if (!upsert.length && !remove.length) return;
    broadcast(upsert, remove);
    try {
      await saveObjects(workspace.id, upsert, remove);
      setStatus("Saved");
    } catch (e) {
      setStatus(`Save failed: ${e instanceof Error ? e.message : "unknown error"}`);
    }
  }

  function commit(before: Objects, after: Objects) {
    if (before === after) return;
    history.current = { past: [...history.current.past.slice(-99), before], future: [] };
    setObjs(after);
    persist(before, after);
  }

  function undo() {
    const prev = history.current.past.pop();
    if (!prev) return;
    history.current.future.push(objectsRef.current);
    persist(objectsRef.current, prev);
    setObjs(prev);
  }
  function redo() {
    const next = history.current.future.pop();
    if (!next) return;
    history.current.past.push(objectsRef.current);
    persist(objectsRef.current, next);
    setObjs(next);
  }

  const update = (id: string, patch: Partial<ShapeObject> | Partial<ConnectorObject>) => {
    const before = objectsRef.current;
    commit(before, { ...before, [id]: { ...before[id], ...patch } as CanvasObject });
  };

  function removeSelected() {
    if (!selected) return;
    const before = objectsRef.current;
    const after = Object.fromEntries(Object.entries(before).filter(([id, o]) =>
      id !== selected && !(o.object_type === "connector" && (o.source_id === selected || o.target_id === selected))));
    setSelected(null);
    commit(before, after);
  }

  // --- coordinates ---
  const toWorld = (e: { clientX: number; clientY: number }): Point => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left - view.x) / view.scale, y: (e.clientY - r.top - view.y) / view.scale };
  };
  const zoomAt = (factor: number, cx: number, cy: number) =>
    setView((v) => {
      const scale = Math.min(4, Math.max(0.1, v.scale * factor));
      return { scale, x: cx - ((cx - v.x) * scale) / v.scale, y: cy - ((cy - v.y) * scale) / v.scale };
    });
  const zoomCenter = (factor: number) => {
    const r = svgRef.current!.getBoundingClientRect();
    zoomAt(factor, r.width / 2, r.height / 2);
  };

  // Wheel: ctrl/cmd zooms, otherwise pans. Non-passive so we can stop page zoom.
  useEffect(() => {
    const svg = svgRef.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) {
        const r = svg.getBoundingClientRect();
        zoomAt(Math.exp(-e.deltaY * 0.01), e.clientX - r.left, e.clientY - r.top);
      } else setView((v) => ({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }));
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  }, []);

  // --- pointer interaction ---
  function onPointerDown(e: React.PointerEvent) {
    if (editing) return;
    const el = (e.target as Element).closest("[data-role]") as HTMLElement | null;
    const role = el?.dataset.role;
    const p = toWorld(e);
    svgRef.current!.setPointerCapture(e.pointerId);

    if (mode === "hand" || e.button === 1 || (!role && readOnly)) {
      drag.current = { kind: "pan", start: { x: e.clientX, y: e.clientY }, origin: { x: view.x, y: view.y } };
      return;
    }
    if (readOnly) return;

    if (mode !== "pointer") {
      const shape = createShape(mode, p);
      commit(objectsRef.current, { ...objectsRef.current, [shape.id]: shape });
      setSelected(shape.id);
      setMode("pointer");
      if (shape.object_type === "text_box" || shape.object_type === "sticky_note") setEditing(shape.id);
      return;
    }

    const before = objectsRef.current;
    if (role === "shape" || role === "connector") {
      const id = el!.dataset.id!;
      setSelected(id);
      if (role === "shape") drag.current = { kind: "move", id, start: p, orig: before[id] as ShapeObject, before };
    } else if ((role === "resize" || role === "anchor") && selected) {
      if (role === "resize") drag.current = { kind: "resize", id: selected, corner: el!.dataset.corner!, start: p, orig: before[selected] as ShapeObject, before };
      else drag.current = { kind: "connect", sourceId: selected, anchor: { x: Number(el!.dataset.ax), y: Number(el!.dataset.ay) } };
    } else {
      setSelected(null);
      drag.current = { kind: "pan", start: { x: e.clientX, y: e.clientY }, origin: { x: view.x, y: view.y } };
    }
  }

  function onPointerMove(e: React.PointerEvent) {
    const d = drag.current;
    if (!d) return;
    if (d.kind === "pan") {
      setView((v) => ({ ...v, x: d.origin.x + e.clientX - d.start.x, y: d.origin.y + e.clientY - d.start.y }));
      return;
    }
    const p = toWorld(e);
    if (d.kind === "connect") { setConnect({ source: d.sourceId, anchor: d.anchor, to: p }); return; }

    const dx = p.x - d.start.x, dy = p.y - d.start.y;
    const r = bounds(d.orig);
    const next =
      d.kind === "move" ? withBounds(d.orig, { ...r, x: r.x + dx, y: r.y + dy })
      : withBounds(d.orig, {
          x: d.corner.includes("l") ? r.x + dx : r.x,
          y: d.corner.includes("t") ? r.y + dy : r.y,
          w: d.corner.includes("l") ? r.w - dx : r.w + dx,
          h: d.corner.includes("t") ? r.h - dy : r.h + dy,
        });
    setObjs({ ...objectsRef.current, [d.id]: next });
    broadcast([next]);
  }

  function onPointerUp(e: React.PointerEvent) {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.kind === "move" || d.kind === "resize") {
      if (objectsRef.current[d.id] !== d.orig) commit(d.before, objectsRef.current);
    } else if (d.kind === "connect") {
      setConnect(null);
      // Drop target: the shape under the pointer, joined at its nearest anchor.
      const hit = document.elementsFromPoint(e.clientX, e.clientY)
        .map((n) => n.closest("[data-role=shape]") as HTMLElement | null)
        .find((n) => n && n.dataset.id !== d.sourceId);
      const target = hit && (objectsRef.current[hit.dataset.id!] as ShapeObject);
      if (target) {
        const p = toWorld(e);
        const anchor = ANCHORS.reduce((best, a) => {
          const q = anchorPoint(target, a), b = anchorPoint(target, best);
          return Math.hypot(q.x - p.x, q.y - p.y) < Math.hypot(b.x - p.x, b.y - p.y) ? a : best;
        });
        const c = createConnector(d.sourceId, d.anchor, target.id, anchor);
        commit(objectsRef.current, { ...objectsRef.current, [c.id]: c });
        setSelected(c.id);
      }
    }
  }

  // --- keyboard shortcuts ---
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea")) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "z") { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
      else if (mod && e.key.toLowerCase() === "y") { e.preventDefault(); redo(); }
      else if (mod && (e.key === "=" || e.key === "+")) { e.preventDefault(); zoomCenter(1.2); }
      else if (mod && e.key === "-") { e.preventDefault(); zoomCenter(0.8); }
      else if (readOnly || mod) return;
      else if (e.key === "Delete" || e.key === "Backspace") removeSelected();
      else if (e.key === "Escape") { setSelected(null); setMode("pointer"); }
      else if (e.key === "Enter" && selected && objectsRef.current[selected]?.object_type !== "connector") setEditing(selected);
      else {
        const tool = TOOLS.find((t) => t.key && t.key === e.key.toLowerCase());
        if (tool) setMode(tool.mode);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // --- AI copilot: generated flowcharts go right of existing work, then the view fits them ---
  function drawOrigin(): Point {
    const shapes = Object.values(objectsRef.current).filter((o): o is ShapeObject => o.object_type !== "connector");
    if (shapes.length) {
      const rs = shapes.map(bounds);
      return { x: Math.max(...rs.map((r) => r.x + r.w)) + 160, y: Math.min(...rs.map((r) => r.y)) };
    }
    return { x: (220 - view.x) / view.scale, y: (60 - view.y) / view.scale };
  }

  function fitTo(b: Rect) {
    const r = svgRef.current!.getBoundingClientRect();
    // Leave room for the tool palette on the left and the copilot panel on the right.
    const left = readOnly ? 40 : 200, right = copilot ? 420 : 40, top = 40, bottom = 80;
    const w = Math.max(200, r.width - left - right), h = Math.max(200, r.height - top - bottom);
    const scale = Math.min(1.2, Math.max(0.2, Math.min(w / b.w, h / b.h)));
    setView({ scale, x: left + (w - b.w * scale) / 2 - b.x * scale, y: top + (h - b.h * scale) / 2 - b.y * scale });
  }

  function addDrawing(objs: CanvasObject[], b: Rect) {
    const before = objectsRef.current;
    commit(before, { ...before, ...Object.fromEntries(objs.map((o) => [o.id, o])) });
    setSelected(null);
    fitTo(b);
  }

  // --- workspace settings ---
  async function saveWorkspace(patch: { name?: string; backgroundColor?: string }) {
    try {
      await updateWorkspace(workspace.id, patch);
      setStatus("Saved");
    } catch (e) {
      setStatus(`Save failed: ${e instanceof Error ? e.message : "unknown error"}`);
    }
  }

  function download(filename: string, content: string, type: string) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([content], { type }));
    a.download = filename;
    a.click();
    URL.revokeObjectURL(a.href);
  }
  const exportJson = () =>
    download(`${name}.json`, JSON.stringify({ workspace: { ...workspace, name }, canvasObjects: Object.values(objectsRef.current) }, null, 2), "application/json");

  function exportSvg() {
    const shapes = Object.values(objectsRef.current).filter((o): o is ShapeObject => o.object_type !== "connector");
    if (!shapes.length) return;
    const rs = shapes.map(bounds);
    const pad = 40;
    const x = Math.min(...rs.map((r) => r.x)) - pad, y = Math.min(...rs.map((r) => r.y)) - pad;
    const w = Math.max(...rs.map((r) => r.x + r.w)) - x + pad, h = Math.max(...rs.map((r) => r.y + r.h)) - y + pad;
    const svg = svgRef.current!.cloneNode(true) as SVGSVGElement;
    svg.querySelectorAll(".no-export").forEach((n) => n.remove());
    svg.querySelector("#world")!.removeAttribute("transform");
    svg.setAttribute("viewBox", `${x} ${y} ${w} ${h}`);
    svg.setAttribute("width", String(w));
    svg.setAttribute("height", String(h));
    svg.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    svg.style.background = bg;
    download(`${name}.svg`, new XMLSerializer().serializeToString(svg), "image/svg+xml");
  }

  const sel = selected ? objects[selected] : undefined;
  const shapes = Object.values(objects).filter((o): o is ShapeObject => o.object_type !== "connector");
  const connectors = Object.values(objects).filter((o): o is ConnectorObject => o.object_type === "connector");
  const connectSource = connect ? (objects[connect.source] as ShapeObject | undefined) : undefined;

  return (
    <div className="fixed inset-0 flex flex-col">
      {/* top bar */}
      <header className="z-10 flex items-center gap-3 border-b border-tab-border bg-tab px-4 py-2">
        <Link href="/dashboard" className="flex items-center gap-2 font-bold text-primary"><Logo size={22} />JellyFlow</Link>
        <span className="text-neutral-300">/</span>
        <input className="w-56 rounded px-2 py-1 font-medium outline-none focus:ring-1 focus:ring-primary" value={name} readOnly={readOnly}
          aria-label="Project name" onChange={(e) => setName(e.target.value)}
          onBlur={() => name.trim() && name !== workspace.name && saveWorkspace({ name: name.trim() })} />
        {readOnly && <span className="rounded bg-neutral-100 px-2 py-0.5 text-xs">View only</span>}
        <span className="text-xs text-neutral-400">{status}</span>
        <div className="ml-auto flex items-center gap-2">
          {!readOnly && <>
            <button data-tour="copilot" className={`px-3 py-1 ${copilot ? "btn-primary" : "btn-outline border-primary/40 text-primary"}`}
              onClick={() => setCopilot(!copilot)} aria-pressed={copilot}>✨ AI copilot</button>
            <span data-tour="history" className="flex gap-2">
              <button className="btn-outline px-3 py-1" onClick={undo} disabled={!hist.past} aria-label="Undo">↶</button>
              <button className="btn-outline px-3 py-1" onClick={redo} disabled={!hist.future} aria-label="Redo">↷</button>
            </span>
            <label className="flex items-center gap-1 text-sm">Background
              <select className="rounded border border-tab-border px-1 py-1" value={bg} onChange={(e) => {
                setBg(e.target.value);
                saveWorkspace({ backgroundColor: `#FF${e.target.value.slice(1).toUpperCase()}` });
              }}>
                {BACKGROUNDS.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
          </>}
          <span data-tour="export" className="flex gap-2">
            <button className="btn-outline px-3 py-1" onClick={exportJson}>Export JSON</button>
            <button className="btn-primary px-3 py-1" onClick={exportSvg}>Export SVG</button>
          </span>
          <HelpButton onClick={tour.start} />
        </div>
      </header>

      <div className="relative flex-1 overflow-hidden">
        {/* tool palette */}
        {!readOnly && (
          <nav data-tour="tools" className="absolute top-4 left-4 z-10 flex flex-col gap-1 rounded-xl border border-tab-border bg-tab p-1 shadow-sm" aria-label="Tools">
            {TOOLS.map((t) => (
              <button key={t.mode} title={t.key ? `${t.label} (${t.key.toUpperCase()})` : t.label} aria-pressed={mode === t.mode}
                onClick={() => setMode(t.mode)}
                className={`rounded-lg px-3 py-1.5 text-left text-sm ${mode === t.mode ? "bg-primary text-white" : "hover:bg-neutral-100"}`}>
                {t.label}
              </button>
            ))}
          </nav>
        )}

        {/* selection toolbox */}
        {sel && !readOnly && (
          <div className="absolute top-4 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2 rounded-xl border border-tab-border bg-tab p-2 shadow-sm">
            {(sel.object_type === "sticky_note" ? TERTIARY : SECONDARY).concat(sel.object_type === "text_box" ? ["#000000"] : []).map((c) => (
              <button key={c} aria-label={`Color ${c}`} className="h-6 w-6 rounded-full border border-black/10" style={{ background: c }}
                onClick={() => update(sel.id, sel.object_type === "connector" ? { color: `ff${c.slice(1)}` } : { color: hexToArgb(c) })} />
            ))}
            {sel.object_type === "connector" && <>
              <select className="rounded border border-tab-border px-1 py-1 text-sm" value={sel.connection_type} aria-label="Line style"
                onChange={(e) => update(sel.id, { connection_type: e.target.value as ConnectionType })}>
                <option value="solid">Solid</option><option value="dashed">Dashed</option><option value="dotted">Dotted</option>
              </select>
              <input type="range" min={1} max={8} value={sel.thickness} aria-label="Thickness"
                onChange={(e) => update(sel.id, { thickness: Number(e.target.value) })} />
              <input key={sel.id} className="w-24 rounded border border-tab-border px-2 py-1 text-sm" placeholder="Label" aria-label="Line label"
                defaultValue={sel.label ?? ""} maxLength={30}
                onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                onBlur={(e) => { const label = e.target.value.trim(); if (label !== (sel.label ?? "")) update(sel.id, { label: label || undefined }); }} />
            </>}
            <button className="rounded px-2 text-red-600 hover:bg-red-50" onClick={removeSelected}>Delete</button>
          </div>
        )}

        {copilot && !readOnly && (
          <Copilot workspaceId={workspace.id} origin={drawOrigin} onDraw={addDrawing} onClose={() => setCopilot(false)} />
        )}

        {/* zoom controls */}
        <div className="absolute right-4 bottom-4 z-10 flex items-center gap-1 rounded-xl border border-tab-border bg-tab p-1 shadow-sm">
          <button className="px-2" onClick={() => zoomCenter(0.8)} aria-label="Zoom out">−</button>
          <button className="w-14 text-sm" onClick={() => setView({ x: 0, y: 0, scale: 1 })} title="Reset view">{Math.round(view.scale * 100)}%</button>
          <button className="px-2" onClick={() => zoomCenter(1.2)} aria-label="Zoom in">+</button>
        </div>

        <svg
          ref={svgRef} className="h-full w-full touch-none select-none" style={{ background: bg, cursor: mode === "hand" ? "grab" : mode === "pointer" ? "default" : "crosshair" }}
          onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
          onDoubleClick={(e) => {
            const el = (e.target as Element).closest("[data-role=shape]") as HTMLElement | null;
            if (el && !readOnly) setEditing(el.dataset.id!);
          }}
        >
          <defs>
            <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0,0 L10,5 L0,10 z" fill="context-stroke" />
            </marker>
            <filter id="note-shadow"><feDropShadow dx="0" dy="2" stdDeviation="2" floodOpacity="0.2" /></filter>
            <pattern id="dots" width={24 * view.scale} height={24 * view.scale} patternUnits="userSpaceOnUse" x={view.x} y={view.y}>
              <circle cx={1} cy={1} r={1} fill="rgba(0,0,0,0.12)" />
            </pattern>
          </defs>
          <rect className="no-export" width="100%" height="100%" fill="url(#dots)" />
          <g id="world" transform={`translate(${view.x} ${view.y}) scale(${view.scale})`}>
            {connectors.map((c) => {
              const s = objects[c.source_id] as ShapeObject | undefined, t = objects[c.target_id] as ShapeObject | undefined;
              return s && t ? <Connector key={c.id} c={c} source={s} target={t} selected={c.id === selected} /> : null;
            })}
            {shapes.map((o) => (
              <Shape key={o.id} o={o} selected={o.id === selected} editing={o.id === editing} readOnly={readOnly}
                onTextDone={(text) => { setEditing(null); update(o.id, { text_delta: textToDelta(text) }); }} />
            ))}
            {connect && connectSource && (() => {
              const s = anchorPoint(connectSource, connect.anchor);
              return <line className="no-export" x1={s.x} y1={s.y} x2={connect.to.x} y2={connect.to.y} stroke={PRIMARY} strokeWidth={2} strokeDasharray="6 4" pointerEvents="none" />;
            })()}
          </g>
        </svg>
      </div>
      <Tour steps={TOUR} open={tour.open} onClose={tour.close} />
    </div>
  );
}
