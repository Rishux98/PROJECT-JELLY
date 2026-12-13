"use client";

import Link from "next/link";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ANCHORS, anchorPoint, boardColor, bounds, PRIMARY, type Rect, createConnector, createShape, hexToArgb, inkCss, isDarkColor, SECONDARY, TERTIARY,
  textToDelta, withBounds,
  type CanvasObject, type ConnectionType, type ConnectorObject, type Point, type ShapeObject, type ShapeType, type WorkspaceRow,
} from "@/lib/canvas";
import { createClient } from "@/lib/supabase/client";
import {
  AlertIcon, CheckIcon, ChevronDownIcon, CircleIcon, CodeIcon, CylinderIcon, DiamondIcon, DownloadIcon, FitIcon, ImageIcon,
  InvertedTriangleIcon, JellyIcon, MinusIcon, NoteIcon, PanIcon, ParallelogramIcon, PlusIcon, PointerIcon, RectIcon, RedoIcon,
  RoundedSquareIcon, SquareIcon, TextIcon, TrashIcon, TriangleIcon, UndoIcon, type IconProps,
} from "@/app/icons";
import { Logo } from "@/app/Logo";
import { ThemeToggle, useTheme } from "@/app/ThemeToggle";
import { HelpButton, Tour, useTour, type TourStep } from "@/app/Tour";
import { IconButton, Kbd, Tip, useDismiss } from "@/app/ui";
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

const TOOLS: { mode: Mode; label: string; key: string; Icon: (p: IconProps) => React.ReactNode }[] = [
  { mode: "pointer", label: "Select", key: "v", Icon: PointerIcon }, { mode: "hand", label: "Pan", key: "h", Icon: PanIcon },
  { mode: "rectangle", label: "Rectangle", key: "r", Icon: RectIcon }, { mode: "square", label: "Square", key: "s", Icon: SquareIcon },
  { mode: "rounded_square", label: "Rounded square", key: "", Icon: RoundedSquareIcon }, { mode: "circle", label: "Circle", key: "c", Icon: CircleIcon },
  { mode: "diamond", label: "Diamond", key: "d", Icon: DiamondIcon }, { mode: "parallelogram", label: "Parallelogram", key: "p", Icon: ParallelogramIcon },
  { mode: "cylinder", label: "Cylinder", key: "", Icon: CylinderIcon }, { mode: "triangle", label: "Triangle", key: "", Icon: TriangleIcon },
  { mode: "inverted_triangle", label: "Inverted triangle", key: "", Icon: InvertedTriangleIcon },
  { mode: "text_box", label: "Text", key: "t", Icon: TextIcon }, { mode: "sticky_note", label: "Sticky note", key: "n", Icon: NoteIcon },
];
const TOOL_GROUP_STARTS = new Set<Mode>(["rectangle", "text_box"]); // a divider goes above these

const TOUR: TourStep[] = [
  { target: "tools", title: "Add shapes", body: <>Pick a shape or press its key, e.g. <Kbd>R</Kbd> rectangle, <Kbd>D</Kbd> diamond, <Kbd>N</Kbd> note. Click the board to place it, double-click a shape to type in it.</> },
  { title: "Connect shapes", body: "Select a shape and drag one of its purple dots onto another shape. Click an arrow to restyle it or label it, e.g. Yes / No." },
  { target: "copilot", title: "AI copilot", body: <>Type or say a process in English or Hindi and the copilot draws it as shapes you can edit. <Kbd>Ctrl</Kbd> + <Kbd>Z</Kbd> removes the whole drawing.</> },
  { target: "zoom", title: "Move around", body: <>Drag empty space to pan, <Kbd>Ctrl</Kbd> + scroll to zoom. Edits save automatically and show up live for everyone on this board.</> },
];
const BACKGROUNDS = [
  { name: "Default", hex: "#FFFFFF" }, { name: "Paper", hex: "#F8F8F8" }, { name: "Cream", hex: "#FFF7ED" }, { name: "Mint", hex: "#F0FDF4" },
  { name: "Sky", hex: "#EFF6FF" }, { name: "Lavender", hex: "#FAF5FF" }, { name: "Charcoal", hex: "#1E1E1E" },
];

// Which objects changed between two snapshots (objects are replaced, never mutated).
function diff(a: Objects, b: Objects) {
  return { upsert: Object.values(b).filter((o) => a[o.id] !== o), remove: Object.keys(a).filter((id) => !b[id]) };
}

// Smallest box around every shape, padded, or null on an empty board.
function contentBounds(objects: Objects, pad: number): Rect | null {
  const rs = Object.values(objects).filter((o): o is ShapeObject => o.object_type !== "connector").map(bounds);
  if (!rs.length) return null;
  const x = Math.min(...rs.map((r) => r.x)) - pad, y = Math.min(...rs.map((r) => r.y)) - pad;
  return { x, y, w: Math.max(...rs.map((r) => r.x + r.w)) + pad - x, h: Math.max(...rs.map((r) => r.y + r.h)) + pad - y };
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
  const theme = useTheme();
  const shown = boardColor(bg, theme); // the saved background as this viewer's theme shows it
  const dark = isDarkColor(shown);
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
    setStatus("Saving…");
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
    const left = readOnly ? 40 : 90, right = copilot ? 420 : 40, top = 40, bottom = 80;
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

  function fitAll() {
    const b = contentBounds(objectsRef.current, 20);
    if (b) fitTo(b);
  }

  function exportSvg() {
    const box = contentBounds(objectsRef.current, 40);
    if (!box) return;
    const { x, y, w, h } = box;
    const svg = svgRef.current!.cloneNode(true) as SVGSVGElement;
    svg.querySelectorAll(".no-export").forEach((n) => n.remove());
    svg.querySelector("#world")!.removeAttribute("transform");
    svg.setAttribute("viewBox", `${x} ${y} ${w} ${h}`);
    svg.setAttribute("width", String(w));
    svg.setAttribute("height", String(h));
    svg.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    svg.style.background = shown; // the export looks like the screen
    download(`${name}.svg`, new XMLSerializer().serializeToString(svg), "image/svg+xml");
  }

  const sel = selected ? objects[selected] : undefined;
  const shapes = Object.values(objects).filter((o): o is ShapeObject => o.object_type !== "connector");
  const connectors = Object.values(objects).filter((o): o is ConnectorObject => o.object_type === "connector");
  const connectSource = connect ? (objects[connect.source] as ShapeObject | undefined) : undefined;

  return (
    <div className="fixed inset-0 flex flex-col">
      {/* top bar */}
      <header className="z-20 flex h-14 shrink-0 items-center gap-2 border-b border-tab-border bg-tab px-3">
        <Link href="/dashboard" title="All projects" className="flex items-center gap-2 rounded-lg px-1.5 py-1 font-bold text-primary hover:bg-primary/5">
          <Logo size={24} />JellyFlow
        </Link>
        <span className="text-neutral-300" aria-hidden="true">/</span>
        <input className="w-56 min-w-0 rounded-md border border-transparent bg-transparent px-2 py-1 font-semibold outline-none hover:border-tab-border focus:border-primary"
          value={name} readOnly={readOnly} aria-label="Project name" onChange={(e) => setName(e.target.value)}
          onBlur={() => name.trim() && name !== workspace.name && saveWorkspace({ name: name.trim() })} />
        {readOnly && <span className="shrink-0 rounded-full bg-neutral-100 px-2.5 py-0.5 text-xs font-medium text-neutral-600">View only</span>}
        <SaveStatus status={status} />
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {!readOnly && <>
            <IconButton label="Undo" kbd="Ctrl Z" onClick={undo} disabled={!hist.past}><UndoIcon size={18} /></IconButton>
            <IconButton label="Redo" kbd="Ctrl Y" onClick={redo} disabled={!hist.future}><RedoIcon size={18} /></IconButton>
            <BackgroundPicker value={bg} theme={theme} onChange={(c) => { setBg(c); saveWorkspace({ backgroundColor: `#FF${c.slice(1).toUpperCase()}` }); }} />
            <span className="mx-1.5 h-6 w-px bg-tab-border" aria-hidden="true" />
            <button data-tour="copilot" onClick={() => setCopilot(!copilot)} aria-pressed={copilot}
              className={`flex items-center gap-1.5 rounded-lg py-1.5 pr-3 pl-2 text-sm font-semibold transition ${copilot ? "bg-primary text-white shadow-sm" : "bg-primary/10 text-primary hover:bg-primary/15"}`}>
              <JellyIcon size={20} mono={copilot} />AI copilot
            </button>
          </>}
          <ExportMenu onSvg={exportSvg} onJson={exportJson} canSvg={shapes.length > 0} />
          <ThemeToggle tip="bottom-end" />
          <HelpButton onClick={tour.start} />
        </div>
      </header>

      <div className="relative flex-1 overflow-hidden">
        {/* tool palette */}
        {!readOnly && (
          <nav data-tour="tools" aria-label="Tools" className="absolute top-4 left-4 z-10 flex flex-col gap-0.5 rounded-xl border border-tab-border bg-tab p-1 shadow-sm">
            {TOOLS.map(({ mode: m, label, key, Icon }) => (
              <Fragment key={m}>
                {TOOL_GROUP_STARTS.has(m) && <hr className="mx-1.5 my-1 border-tab-border" />}
                <button aria-label={label} aria-pressed={mode === m} onClick={() => setMode(m)}
                  className={`group/tip relative flex h-8 w-8 items-center justify-center rounded-lg transition ${mode === m ? "bg-primary text-white shadow-sm" : "text-neutral-600 hover:bg-primary/10 hover:text-primary"}`}>
                  <Icon size={18} />
                  <Tip label={label} kbd={key ? key.toUpperCase() : undefined} side="right" />
                </button>
              </Fragment>
            ))}
          </nav>
        )}

        {/* selection toolbox */}
        {sel && !readOnly && (
          <div className="absolute top-4 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1.5 rounded-xl border border-tab-border bg-tab p-1.5 pl-2.5 shadow-sm">
            {(sel.object_type === "sticky_note" ? TERTIARY : SECONDARY).concat(sel.object_type === "text_box" ? ["#000000"] : []).map((c) => {
              const current = sel.object_type === "connector" ? sel.color.toLowerCase() === `ff${c.slice(1)}`.toLowerCase() : sel.color === hexToArgb(c);
              // Lines and loose text are drawn as ink, so their swatches show it the way the board does.
              const ink = sel.object_type === "connector" || sel.object_type === "text_box";
              return (
                <button key={c} aria-label={`Color ${c}`} aria-pressed={current} style={{ background: ink ? inkCss(hexToArgb(c), dark) : c }}
                  className={`h-6 w-6 shrink-0 rounded-full border border-black/10 transition hover:scale-110 dark:border-white/20 ${current ? "ring-2 ring-primary ring-offset-1 ring-offset-tab" : ""}`}
                  onClick={() => update(sel.id, sel.object_type === "connector" ? { color: `ff${c.slice(1)}` } : { color: hexToArgb(c) })} />
              );
            })}
            {sel.object_type === "connector" && <>
              <span className="mx-1 h-6 w-px bg-tab-border" aria-hidden="true" />
              <select className="rounded-lg border border-tab-border bg-tab px-1.5 py-1 text-sm" value={sel.connection_type} aria-label="Line style"
                onChange={(e) => update(sel.id, { connection_type: e.target.value as ConnectionType })}>
                <option value="solid">Solid</option><option value="dashed">Dashed</option><option value="dotted">Dotted</option>
              </select>
              <input type="range" min={1} max={8} value={sel.thickness} aria-label="Thickness" className="w-20 accent-primary"
                onChange={(e) => update(sel.id, { thickness: Number(e.target.value) })} />
              <input key={sel.id} className="w-24 rounded-lg border border-tab-border bg-tab px-2 py-1 text-sm" placeholder="Label" aria-label="Line label"
                defaultValue={sel.label ?? ""} maxLength={30}
                onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                onBlur={(e) => { const label = e.target.value.trim(); if (label !== (sel.label ?? "")) update(sel.id, { label: label || undefined }); }} />
            </>}
            <span className="mx-1 h-6 w-px bg-tab-border" aria-hidden="true" />
            <IconButton label="Delete" kbd="Del" danger onClick={removeSelected}><TrashIcon size={18} /></IconButton>
          </div>
        )}

        {copilot && !readOnly && (
          <Copilot workspaceId={workspace.id} origin={drawOrigin} onDraw={addDrawing} onClose={() => setCopilot(false)} />
        )}

        {/* empty board: point at the two ways to start. It sits on the board, so it takes the
            board's light or dark, not the page theme. */}
        {!shapes.length && !copilot && (
          <div data-theme={dark ? "dark" : "light"} className="pointer-events-none absolute inset-0 z-5 flex items-center justify-center p-6">
            <div className="max-w-xs text-center">
              <JellyIcon size={56} className="mx-auto" />
              <h2 className="mt-3 text-lg font-bold text-neutral-800">{readOnly ? "This board is empty" : "Start with a shape, or let AI draw"}</h2>
              {!readOnly && <>
                <p className="mt-1 text-sm text-neutral-500">
                  Pick a shape from the toolbar, or describe a process and the copilot draws the flowchart.
                </p>
                <button className="btn-primary pointer-events-auto mt-4 inline-flex items-center gap-2" onClick={() => setCopilot(true)}>
                  <JellyIcon size={18} mono />Draw with AI
                </button>
              </>}
            </div>
          </div>
        )}

        {/* zoom controls */}
        <div data-tour="zoom" className="absolute right-4 bottom-4 z-10 flex items-center gap-0.5 rounded-xl border border-tab-border bg-tab p-1 shadow-sm">
          <IconButton label="Zoom out" kbd="Ctrl -" tip="top" onClick={() => zoomCenter(0.8)}><MinusIcon size={16} /></IconButton>
          <button className="group/tip relative h-8 w-14 rounded-lg text-xs font-semibold text-neutral-700 tabular-nums hover:bg-neutral-100"
            onClick={() => setView({ x: 0, y: 0, scale: 1 })} aria-label={`Zoom ${Math.round(view.scale * 100)}%. Reset view`}>
            {Math.round(view.scale * 100)}%<Tip label="Reset view" side="top" />
          </button>
          <IconButton label="Zoom in" kbd="Ctrl +" tip="top" onClick={() => zoomCenter(1.2)}><PlusIcon size={16} /></IconButton>
          <span className="mx-0.5 h-5 w-px bg-tab-border" aria-hidden="true" />
          <IconButton label="Zoom to fit" tip="top-end" onClick={fitAll} disabled={!shapes.length}><FitIcon size={16} /></IconButton>
        </div>

        <svg
          ref={svgRef} className="h-full w-full touch-none select-none" style={{ background: shown, cursor: mode === "hand" ? "grab" : mode === "pointer" ? "default" : "crosshair" }}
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
              <circle cx={1} cy={1} r={1} fill={dark ? "rgba(255,255,255,0.14)" : "rgba(0,0,0,0.12)"} />
            </pattern>
          </defs>
          <rect className="no-export" width="100%" height="100%" fill="url(#dots)" />
          <g id="world" transform={`translate(${view.x} ${view.y}) scale(${view.scale})`}>
            {connectors.map((c) => {
              const s = objects[c.source_id] as ShapeObject | undefined, t = objects[c.target_id] as ShapeObject | undefined;
              return s && t ? <Connector key={c.id} c={c} source={s} target={t} selected={c.id === selected} boardDark={dark} /> : null;
            })}
            {shapes.map((o) => (
              <Shape key={o.id} o={o} selected={o.id === selected} editing={o.id === editing} readOnly={readOnly} boardDark={dark}
                onTextDone={(text) => { setEditing(null); update(o.id, { text_delta: textToDelta(text) }); }} />
            ))}
            {connect && connectSource && (() => {
              const s = anchorPoint(connectSource, connect.anchor);
              return <line className="no-export" x1={s.x} y1={s.y} x2={connect.to.x} y2={connect.to.y} stroke={PRIMARY} strokeWidth={2} strokeDasharray="6 4" pointerEvents="none" />;
            })()}
          </g>
        </svg>
      </div>
      {/* Viewers can't draw, so they only get the step about moving around. */}
      <Tour steps={readOnly ? TOUR.filter((s) => s.target === "zoom") : TOUR} open={tour.open} onClose={tour.close} />
    </div>
  );
}

function SaveStatus({ status }: { status: string }) {
  const failed = status.startsWith("Save failed");
  return (
    <span role="status" title={status} className={`flex min-w-0 items-center gap-1 truncate text-xs ${failed ? "text-danger" : "text-neutral-400"}`}>
      {failed ? <AlertIcon size={14} /> : status === "Saved" && <CheckIcon size={14} />}
      {status}
    </span>
  );
}

// Swatches show each background as it looks in the current theme; the saved value is the light one.
function BackgroundPicker({ value, theme, onChange }: { value: string; theme: "light" | "dark"; onChange: (hex: string) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(ref, open, close);
  return (
    <div ref={ref} className="relative">
      <button aria-label="Board background" aria-expanded={open} onClick={() => setOpen(!open)}
        className="group/tip relative flex h-8 items-center gap-2 rounded-lg px-2 text-sm text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900">
        <span className="h-4.5 w-4.5 shrink-0 rounded-full border border-black/20 shadow-inner dark:border-white/30" style={{ background: boardColor(value, theme) }} />
        <span className="hidden lg:inline">Background</span>
        <ChevronDownIcon size={14} className="hidden text-neutral-400 lg:block" />
        {!open && <Tip label="Board background" />}
      </button>
      {open && (
        <div className="absolute top-full right-0 z-30 mt-2 rounded-xl border border-tab-border bg-tab p-3 shadow-lg">
          <p className="mb-2 text-xs font-semibold text-neutral-500">Background</p>
          <div className="flex gap-2">
            {BACKGROUNDS.map((b) => {
              const on = value.toUpperCase() === b.hex;
              return (
                <button key={b.hex} aria-label={b.name} title={b.name} aria-pressed={on} style={{ background: boardColor(b.hex, theme) }}
                  className={`h-7 w-7 rounded-full border border-black/15 transition hover:scale-110 dark:border-white/20 ${on ? "ring-2 ring-primary ring-offset-2 ring-offset-tab" : ""}`}
                  onClick={() => { onChange(b.hex); close(); }} />
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function ExportMenu({ onSvg, onJson, canSvg }: { onSvg: () => void; onJson: () => void; canSvg: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(ref, open, close);
  const item = "flex w-full items-start gap-3 rounded-lg px-3 py-2 text-left hover:bg-neutral-50 disabled:opacity-40 disabled:hover:bg-transparent";
  return (
    <div ref={ref} className="relative">
      <button className="btn-outline flex items-center gap-1.5 px-3 py-1.5 text-sm" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <DownloadIcon size={16} />Export<ChevronDownIcon size={14} className="text-neutral-400" />
      </button>
      {open && (
        <div role="menu" className="absolute top-full right-0 z-30 mt-2 w-60 rounded-xl border border-tab-border bg-tab p-1.5 shadow-lg">
          <button role="menuitem" className={item} disabled={!canSvg} onClick={() => { close(); onSvg(); }}>
            <ImageIcon size={18} className="mt-0.5 shrink-0 text-primary" />
            <span>
              <span className="block text-sm font-medium">SVG image</span>
              <span className="block text-xs text-neutral-500">{canSvg ? "For slides and documents" : "Add a shape first"}</span>
            </span>
          </button>
          <button role="menuitem" className={item} onClick={() => { close(); onJson(); }}>
            <CodeIcon size={18} className="mt-0.5 shrink-0 text-primary" />
            <span>
              <span className="block text-sm font-medium">JSON file</span>
              <span className="block text-xs text-neutral-500">Import it into JellyFlow later</span>
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
