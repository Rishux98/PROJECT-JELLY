"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, ChevronUp, CircleAlert, Download, Eye, LoaderCircle, Minus, Plus, Redo2, Undo2, UserPlus } from "lucide-react";
import {
  labelBox, ANCHORS, anchorPoint, boardColor, bounds, boxFrom, createConnector, createLine, createShape, deltaToText, duplicate, fitText, flip, hexToArgb,
  isShape, objectBounds, PRIMARY, rotate90, snap45, textOn, textToDelta, translate, withBounds,
  type CanvasObject, type ConnectorObject, type LineObject, type Point, type Rect, type ShapeObject, type WorkspaceRow,
} from "@/lib/canvas";
import { DOWNLOADS, downloadPicture, downloadProjectFile, type PictureFormat } from "@/lib/board-export";
import { createClient } from "@/lib/supabase/client";
import { JellyIcon } from "@/app/icons";
import { Logo } from "@/app/Logo";
import { ThemeToggle, useTheme } from "@/app/ThemeToggle";
import { HelpButton, Tour, useTour, type TourStep } from "@/app/Tour";
import { Kbd } from "@/app/ui";
import { saveObjects, updateWorkspace } from "./actions";
import Copilot from "./Copilot";
import { boardBox } from "./BoardPicture";
import { Connector, Line, Shape } from "./shapes";
import { hasTextOptions, measureLabel, textShortcut, widestWord } from "./text-style";
import { BackgroundPicker, SelectionToolbox, TextToolbar, ToolPalette, TOOLS, toolById, type Tool } from "./toolbars";
import { createLive, LiveCursors, TeamBar, type Me, type TeamMember } from "./LiveCursors";
import { useOnline } from "@/lib/online";
import { pendingRequestCount } from "./share-actions";
import ShareDialog from "./ShareDialog";

type Objects = Record<string, CanvasObject>;
type Item = ShapeObject | LineObject; // things with a position of their own
type Drag =
  | { kind: "move"; id: string; start: Point; orig: Item; before: Objects; copy: boolean }
  | { kind: "resize"; id: string; corner: string; start: Point; orig: ShapeObject; before: Objects }
  | { kind: "line-end"; id: string; end: "start" | "end"; orig: LineObject; before: Objects }
  | { kind: "draw"; tool: Tool; start: Point; client: Point; id: string | null }
  | { kind: "pan"; start: Point; origin: Point }
  | { kind: "connect"; sourceId: string; anchor: Point };

const TOUR: TourStep[] = [
  { target: "tools", title: "Add shapes", body: <>Pick a shape, line or arrow, or press its key, e.g. <Kbd>R</Kbd> rectangle, <Kbd>D</Kbd> diamond, <Kbd>A</Kbd> arrow. Drag on the board to draw it, and double-click a shape to type in it. Lock the tool (<Kbd>Q</Kbd>) to draw several in a row.</> },
  { title: "Connect shapes", body: "Select a shape and drag one of its purple dots onto another shape. Click an arrow to restyle it or label it, e.g. Yes / No." },
  { target: "copilot", title: "AI copilot", body: <>Type or say a process in English or Hindi and the copilot draws it as shapes you can edit. It can also change this board, explain it, or map a GitHub repository. <Kbd>Ctrl</Kbd> + <Kbd>Z</Kbd> takes back a whole drawing or change.</> },
  { target: "zoom", title: "Move around", body: <>Drag empty space to pan, <Kbd>Ctrl</Kbd> + scroll to zoom. Edits save automatically and show up live for everyone on this board.</> },
  { target: "share", title: "Bring your team", body: <>Send the invite link or join code. The owner chooses who gets in: anyone with it, or only people they approve. Everyone&apos;s cursor shows live; press <Kbd>/</Kbd> to say something next to yours.</> },
];
const CLIP = "jellyflow/objects"; // marker for our own objects on the clipboard

// Which objects changed between two snapshots (objects are replaced, never mutated).
function diff(a: Objects, b: Objects) {
  return { upsert: Object.values(b).filter((o) => a[o.id] !== o), remove: Object.keys(a).filter((id) => !b[id]) };
}

type Status = { tone: "busy" | "ok" | "error"; text: string } | null;

const isItem = (o: CanvasObject | undefined): o is Item => !!o && o.object_type !== "connector";
const opensForText = (o: Item) => o.object_type === "text_box" || o.object_type === "sticky_note";

export default function Canvas({ workspace, initial, readOnly, me, team, isOwner, initialRequests }: {
  workspace: WorkspaceRow; initial: CanvasObject[]; readOnly: boolean; me: Me; team: TeamMember[]; isOwner: boolean; initialRequests: number;
}) {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();
  const [live] = useState(() => createLive(me));
  const online = useOnline(me.uid);
  const [share, setShare] = useState(false);
  const [requests, setRequests] = useState(initialRequests);
  const [objects, setObjects] = useState<Objects>(() => Object.fromEntries(initial.map((o) => [o.id, o])));
  const objectsRef = useRef(objects);
  const [mode, setMode] = useState("pointer");
  // Tool lock: the tool stays picked after each drawing, to draw several in a row (Q).
  const [locked, setLocked] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  // A text box or sticky note placed but not yet committed: it joins the history (and is saved)
  // when its first edit ends, so an empty text box can vanish without leaving an undo step.
  const placed = useRef<string | null>(null);
  // The shape as it was when editing began: text and style changes made while typing are
  // saved together, as one undo step, when editing ends.
  const editStart = useRef<ShapeObject | null>(null);
  const [view, setView] = useState({ x: 0, y: 0, scale: 1 });
  const [connect, setConnect] = useState<{ source: string; anchor: Point; to: Point } | null>(null);
  const [hist, setHist] = useState({ past: 0, future: 0 });
  const [name, setName] = useState(workspace.name);
  const [bg, setBg] = useState(workspace.data?.backgroundColor ? `#${workspace.data.backgroundColor.slice(-6)}` : "#FFFFFF");
  const theme = useTheme();
  const shown = boardColor(bg, theme); // the saved background as this viewer's theme shows it; only the display changes
  const [status, setStatus] = useState<Status>(null);
  const saving = useRef(0); // saves still on their way
  const [copilot, setCopilot] = useState(false);
  const tour = useTour("canvas");
  const history = useRef<{ past: Objects[]; future: Objects[] }>({ past: [], future: [] });
  const drag = useRef<Drag | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const channel = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const darkBoard = textOn(hexToArgb(shown)) === "#ffffff";

  const setObjs = (next: Objects) => {
    objectsRef.current = next;
    setObjects(next);
    setHist({ past: history.current.past.length, future: history.current.future.length });
  };

  // --- realtime: one broadcast channel per workspace ("canvas:<workspace id>") ---
  useEffect(() => {
    // Presence key: one entry per tab, so the same person in two tabs shows two cursors.
    const ch = supabase.channel(`canvas:${workspace.id}`, { config: { presence: { key: live.key } } });
    ch.on("broadcast", { event: "canvas" }, ({ payload }) => {
      if (payload.workspace_id !== workspace.id) return;
      const next = { ...objectsRef.current };
      for (const o of payload.upsert as CanvasObject[]) next[o.id] = o;
      for (const id of payload.remove as string[]) delete next[id];
      setObjs(next);
    });
    // The owner changed someone's access: re-check ours on the server (which may now be
    // view-only, or none).
    ch.on("broadcast", { event: "access" }, () => router.refresh());
    live.attach(ch);
    ch.subscribe((status) => { if (status === "SUBSCRIBED") live.joined(); });
    channel.current = ch;
    return () => { live.detach(); supabase.removeChannel(ch); };
  }, [supabase, workspace.id, live, router]);

  // Owner: keep the requests badge on the Share button current.
  useEffect(() => {
    if (!isOwner) return;
    const t = setInterval(() => {
      if (document.visibilityState === "visible") pendingRequestCount(workspace.id).then(setRequests, () => {});
    }, 30_000);
    return () => clearInterval(t);
  }, [isOwner, workspace.id]);

  const broadcast = (upsert: CanvasObject[], remove: string[] = []) =>
    channel.current?.send({ type: "broadcast", event: "canvas", payload: { workspace_id: workspace.id, upsert, remove } });

  async function persist(a: Objects, b: Objects) {
    const { upsert, remove } = diff(a, b);
    if (!upsert.length && !remove.length) return;
    broadcast(upsert, remove);
    saving.current += 1;
    setStatus({ tone: "busy", text: "Saving…" });
    let error = "";
    try {
      await saveObjects(workspace.id, upsert, remove);
    } catch (e) {
      error = e instanceof Error ? e.message : "unknown error";
    }
    saving.current -= 1;
    if (error) setStatus({ tone: "error", text: `Save failed: ${error}` });
    else if (!saving.current) setStatus({ tone: "ok", text: "Saved" });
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

  const replace = (o: CanvasObject) => commit(objectsRef.current, { ...objectsRef.current, [o.id]: o });
  const update = (id: string, patch: Record<string, unknown>) => {
    const o = objectsRef.current[id];
    if (o) replace({ ...o, ...patch } as CanvasObject);
  };

  function startEditing(id: string) {
    const o = objectsRef.current[id];
    if (!isShape(o)) return;
    editStart.current = o;
    setSelected(id);
    setEditing(id);
  }

  // Size a shape to its text: wide enough for its longest word (so big text doesn't break words in
  // half), then tall enough for all of it. Shapes only grow; text boxes also shrink to fit.
  const TEXT_KEYS = ["font_size", "font_family", "bold", "italic"];
  function refit(o: ShapeObject): ShapeObject {
    if (!deltaToText(o.text_delta)) return o.object_type === "text_box" ? fitText(o, measureLabel(o)) : o;
    const need = widestWord(o), inner = labelBox(o).w;
    if (need > inner + 0.5) {
      const r = bounds(o);
      o = withBounds(o, { ...r, w: Math.min(r.w * 4, (r.w * need) / inner + 1) });
    }
    return fitText(o, measureLabel(o));
  }

  // Text style (and other shape style) changes. While typing they show at once and are saved with
  // the text; otherwise they're saved straight away.
  function styleShape(id: string, patch: Record<string, unknown>) {
    const o = objectsRef.current[id];
    if (!isShape(o)) return;
    const next = { ...o, ...patch } as ShapeObject;
    if (editing === id) setObjs({ ...objectsRef.current, [id]: next });
    else replace(Object.keys(patch).some((k) => TEXT_KEYS.includes(k)) ? refit(next) : next);
  }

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
  const viewCenter = (): Point => {
    const r = svgRef.current!.getBoundingClientRect();
    return toWorld({ clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 });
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

  // --- adding things ---
  // A new shape from a tool: dropped centred on a point (a click) or filling a dragged-out box.
  const newShape = (t: Tool, at: Point | Rect): ShapeObject => createShape(t.type!, at, t.rotation);

  // Add a finished drawing. It may already be on screen as a preview, uncommitted.
  // Text boxes and sticky notes open for typing straight away.
  function add(o: Item) {
    const rest = { ...objectsRef.current };
    delete rest[o.id];
    setSelected(o.id);
    if (!locked) setMode("pointer");
    if (opensForText(o)) {
      placed.current = o.id;
      setObjs({ ...rest, [o.id]: o });
      editStart.current = o as ShapeObject;
      setEditing(o.id);
    } else commit(rest, { ...rest, [o.id]: o });
  }

  // Editing ended: save the text, grow the shape to fit it, drop a text box left empty.
  function finishText(id: string, text: string) {
    setEditing(null);
    const isNew = placed.current === id;
    if (isNew) placed.current = null;
    const o = objectsRef.current[id];
    const start = editStart.current?.id === id ? editStart.current : o;
    editStart.current = null;
    if (!isShape(o)) return;
    const rest = { ...objectsRef.current };
    delete rest[id];
    // "Before" is the shape as it was when editing began, so undo takes back text and style together.
    const before = { ...objectsRef.current, [id]: start };
    if (!text.trim() && o.object_type === "text_box") {
      setSelected(null);
      if (isNew) setObjs(rest);
      else commit(before, rest);
      return;
    }
    const next = refit({ ...o, text_delta: textToDelta(text) });
    if (isNew) commit(rest, { ...rest, [id]: next });
    else if (JSON.stringify(next) !== JSON.stringify(start)) commit(before, { ...objectsRef.current, [id]: next });
    else setObjs(before);
  }

  // Copies of objects, added as one undo step and selected (the last one, while selection is single).
  function addCopies(items: Item[], offset: number) {
    if (!items.length) return;
    const copies = items.map((o) => duplicate(o, offset));
    const before = objectsRef.current;
    commit(before, { ...before, ...Object.fromEntries(copies.map((c) => [c.id, c])) });
    setSelected(copies[copies.length - 1].id);
  }

  function rotateOrFlip(change: (o: ShapeObject) => ShapeObject) {
    const o = selected ? objectsRef.current[selected] : undefined;
    if (isShape(o)) replace(change(o));
  }

  // --- pointer interaction ---
  function onPointerDown(e: React.PointerEvent) {
    if ((e.target as Element).closest("textarea")) return; // clicks inside the text being edited
    // Clicking anywhere else finishes the edit first, then the click does what it normally does.
    if (editing) (document.activeElement as HTMLElement | null)?.blur();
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
      // Draw: nothing appears until the pointer moves; a plain click drops a default-size shape.
      // preventDefault: otherwise the mousedown that follows takes focus off a new text field.
      e.preventDefault();
      setSelected(null);
      drag.current = { kind: "draw", tool: toolById(mode), start: p, client: { x: e.clientX, y: e.clientY }, id: null };
      return;
    }

    const before = objectsRef.current;
    if (role === "shape" || role === "line" || role === "connector") {
      let id = el!.dataset.id!;
      const o = before[id];
      // Ctrl/Alt+drag drags a copy, as in Paint.
      const copy = (e.ctrlKey || e.metaKey || e.altKey) && isItem(o);
      if (copy) {
        const c = duplicate(o, 0);
        setObjs({ ...before, [c.id]: c });
        id = c.id;
      }
      setSelected(id);
      const orig = objectsRef.current[id];
      if (isItem(orig)) drag.current = { kind: "move", id, start: p, orig, before, copy };
    } else if (role === "line-end") {
      const id = (el!.parentElement!.closest("[data-role=line]") as HTMLElement).dataset.id!;
      const orig = before[id] as LineObject;
      drag.current = { kind: "line-end", id, end: el!.dataset.end as "start" | "end", orig, before };
    } else if ((role === "resize" || role === "anchor") && isShape(selected ? before[selected] : undefined)) {
      if (role === "resize") drag.current = { kind: "resize", id: selected!, corner: el!.dataset.corner!, start: p, orig: before[selected!] as ShapeObject, before };
      else drag.current = { kind: "connect", sourceId: selected!, anchor: { x: Number(el!.dataset.ax), y: Number(el!.dataset.ay) } };
    } else {
      setSelected(null);
      drag.current = { kind: "pan", start: { x: e.clientX, y: e.clientY }, origin: { x: view.x, y: view.y } };
    }
  }

  // The shape or line being drawn, from the press point to p.
  function drawn(d: Extract<Drag, { kind: "draw" }>, p: Point, shift: boolean): Item {
    const prev = d.id ? objectsRef.current[d.id] : undefined;
    if (d.tool.line) {
      const end = shift ? snap45(d.start, p) : p;
      return prev?.object_type === "line" ? { ...prev, end } : createLine(d.start, end, d.tool.line === "arrow");
    }
    const box = boxFrom(d.start, p, shift);
    return isShape(prev) ? withBounds(prev, box) : newShape(d.tool, box);
  }

  // Resize from a handle. Corners move two sides, edges one; dragging past the opposite side
  // turns the box around instead of squashing it. Shift on a corner keeps the proportions.
  function resized(d: Extract<Drag, { kind: "resize" }>, dx: number, dy: number, shift: boolean): ShapeObject {
    const r = bounds(d.orig), c = d.corner;
    let x1 = r.x, y1 = r.y, x2 = r.x + r.w, y2 = r.y + r.h;
    if (c.includes("l")) x1 += dx;
    if (c.includes("r")) x2 += dx;
    if (c.includes("t")) y1 += dy;
    if (c.includes("b")) y2 += dy;
    if (shift && c.length === 2 && r.w > 0 && r.h > 0) {
      const k = Math.max(Math.abs(x2 - x1) / r.w, Math.abs(y2 - y1) / r.h);
      const w = r.w * k * Math.sign(x2 - x1 || 1), h = r.h * k * Math.sign(y2 - y1 || 1);
      if (c.includes("l")) x1 = x2 - w; else x2 = x1 + w;
      if (c.includes("t")) y1 = y2 - h; else y2 = y1 + h;
    }
    return withBounds(d.orig, { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) });
  }

  function onPointerMove(e: React.PointerEvent) {
    live.move(toWorld(e));
    const d = drag.current;
    if (!d) return;
    if (d.kind === "pan") {
      setView((v) => ({ ...v, x: d.origin.x + e.clientX - d.start.x, y: d.origin.y + e.clientY - d.start.y }));
      return;
    }
    const p = toWorld(e);
    if (d.kind === "connect") { setConnect({ source: d.sourceId, anchor: d.anchor, to: p }); return; }
    if (d.kind === "draw") {
      // A few pixels of slack, so a slightly shaky click still counts as a click.
      if (!d.id && Math.hypot(e.clientX - d.client.x, e.clientY - d.client.y) < 4) return;
      const o = drawn(d, p, e.shiftKey);
      d.id = o.id;
      setObjs({ ...objectsRef.current, [o.id]: o });
      return;
    }
    const next: Item =
      d.kind === "move" ? translate(d.orig, p.x - d.start.x, p.y - d.start.y)
      : d.kind === "resize" ? resized(d, p.x - d.start.x, p.y - d.start.y, e.shiftKey)
      : { ...d.orig, [d.end]: e.shiftKey ? snap45(d.end === "start" ? d.orig.end : d.orig.start, p) : p };
    setObjs({ ...objectsRef.current, [d.id]: next });
    if (!(d.kind === "move" && d.copy)) broadcast([next]); // a copy isn't anyone else's until it's dropped
  }

  function onPointerUp(e: React.PointerEvent) {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.kind === "draw") {
      const p = toWorld(e);
      const o = d.id ? objectsRef.current[d.id] : undefined;
      if (isItem(o)) add(o);
      else if (d.tool.line) add(createLine(d.start, { x: d.start.x + 140, y: d.start.y }, d.tool.line === "arrow"));
      else add(newShape(d.tool, p));
    } else if (d.kind === "move" || d.kind === "resize" || d.kind === "line-end") {
      const now = objectsRef.current[d.id];
      if (d.kind === "move" && d.copy && now === d.orig) {
        // Ctrl+click without moving: no copy after all.
        const rest = { ...objectsRef.current };
        delete rest[d.id];
        setObjs(rest);
        setSelected(null);
      } else if (now !== d.orig) commit(d.before, objectsRef.current);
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
      if ((e.target as HTMLElement).closest("input, textarea, select")) return;
      const mod = e.ctrlKey || e.metaKey, key = e.key.toLowerCase();
      const sel = selected ? objectsRef.current[selected] : undefined;
      if (mod && key === "z") { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
      else if (mod && key === "y") { e.preventDefault(); redo(); }
      else if (mod && (e.key === "=" || e.key === "+")) { e.preventDefault(); zoomCenter(1.2); }
      else if (mod && e.key === "-") { e.preventDefault(); zoomCenter(0.8); }
      else if (e.key === "/" && !mod && !editing) { e.preventDefault(); live.openChat(); } // cursor chat, viewers too
      else if (readOnly) return;
      else if (mod && key === "d") { e.preventDefault(); if (isItem(sel)) addCopies([sel], 24); }
      else if (isShape(sel) && textShortcut(e, sel)) { e.preventDefault(); styleShape(sel.id, textShortcut(e, sel)!); }
      else if (mod) return; // Ctrl+C / X / V arrive as clipboard events below
      else if (e.key === "Escape") {
        // Cancel a drawing in progress; otherwise drop the selection and go back to Select.
        const d = drag.current;
        if (d?.kind === "draw") {
          drag.current = null;
          if (d.id) { const rest = { ...objectsRef.current }; delete rest[d.id]; setObjs(rest); }
        }
        setSelected(null);
        setMode("pointer");
      }
      else if (e.key === "Delete" || e.key === "Backspace") removeSelected();
      else if (e.key === "Enter" && isShape(sel)) {
        e.preventDefault(); // or this Enter also lands in the text field as a blank first line
        startEditing(sel.id);
      }
      else if (e.key.startsWith("Arrow") && isItem(sel)) {
        // Nudge: 1 unit, or 10 with Shift.
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const [dx, dy] = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key] ?? [0, 0];
        replace(translate(sel, dx, dy));
      }
      else {
        const tool = TOOLS.find((t) => t.key === key);
        if (tool) setMode(tool.id);
        else if (key === "q") setLocked(!locked);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // --- clipboard: our objects as JSON, so copy and paste also work between boards and tabs ---
  const pastes = useRef(0);
  useEffect(() => {
    const away = (e: Event) => readOnly || editing || !!(e.target as HTMLElement).closest?.("input, textarea, select");
    const onCopy = (e: ClipboardEvent) => {
      const o = selected ? objectsRef.current[selected] : undefined;
      if (away(e) || !isItem(o)) return;
      e.preventDefault();
      e.clipboardData?.setData("text/plain", JSON.stringify({ [CLIP]: [o] }));
      pastes.current = 0;
      if (e.type === "cut") removeSelected();
    };
    const onPaste = (e: ClipboardEvent) => {
      if (away(e)) return;
      const text = e.clipboardData?.getData("text/plain") ?? "";
      if (!text.trim()) return;
      e.preventDefault();
      let items: Item[] | null = null;
      try { items = (JSON.parse(text) as Record<string, Item[]>)[CLIP] ?? null; } catch { /* plain text */ }
      if (Array.isArray(items)) {
        pastes.current += 1; // each paste lands a step further along
        addCopies(items.filter((o) => isItem(o)), 24 * pastes.current);
      } else {
        // Plain text becomes a text box in the middle of the view, open for editing.
        const box = newShape(toolById("text_box"), viewCenter());
        add({ ...box, text_delta: textToDelta(text.trim().slice(0, 5000)) });
      }
    };
    window.addEventListener("copy", onCopy);
    window.addEventListener("cut", onCopy);
    window.addEventListener("paste", onPaste);
    return () => { window.removeEventListener("copy", onCopy); window.removeEventListener("cut", onCopy); window.removeEventListener("paste", onPaste); };
  });

  // --- AI copilot: generated flowcharts go right of existing work, then the view fits them ---
  function drawOrigin(): Point {
    const items = Object.values(objectsRef.current).filter(isItem);
    if (items.length) {
      const rs = items.map(objectBounds);
      return { x: Math.max(...rs.map((r) => r.x + r.w)) + 160, y: Math.min(...rs.map((r) => r.y)) };
    }
    return { x: (220 - view.x) / view.scale, y: (60 - view.y) / view.scale };
  }

  function fitTo(b: Rect, max = 1.2) {
    const r = svgRef.current!.getBoundingClientRect();
    // Leave room for the tool palette on the left and the copilot panel on the right.
    const left = readOnly ? 40 : 180, right = copilot ? 420 : 40, top = 40, bottom = 80;
    const w = Math.max(200, r.width - left - right), h = Math.max(200, r.height - top - bottom);
    const scale = Math.min(max, Math.max(0.2, Math.min(w / b.w, h / b.h)));
    setView({ scale, x: left + (w - b.w * scale) / 2 - b.x * scale, y: top + (h - b.h * scale) / 2 - b.y * scale });
  }

  function addDrawing(objs: CanvasObject[], b: Rect) {
    const before = objectsRef.current;
    commit(before, { ...before, ...Object.fromEntries(objs.map((o) => [o.id, o])) });
    setSelected(null);
    fitTo(b);
  }

  // A copilot change to the board: one commit, so a single Ctrl+Z takes it back.
  function applyEdit(upsert: CanvasObject[], remove: string[], b: Rect | null) {
    const before = objectsRef.current, after = { ...before, ...Object.fromEntries(upsert.map((o) => [o.id, o])) };
    for (const id of remove) delete after[id];
    commit(before, after);
    if (selected && !after[selected]) setSelected(null);
    if (b) fitTo(b);
  }

  // --- workspace settings ---
  async function saveWorkspace(patch: { name?: string; backgroundColor?: string }) {
    setStatus({ tone: "busy", text: "Saving…" });
    try {
      await updateWorkspace(workspace.id, patch);
      setStatus({ tone: "ok", text: "Saved" });
    } catch (e) {
      setStatus({ tone: "error", text: `Save failed: ${e instanceof Error ? e.message : "unknown error"}` });
    }
  }

  // --- downloads (pictures of the whole board, or the project file) ---
  const [downloadMenu, setDownloadMenu] = useState(false);
  async function download(format: PictureFormat | "json") {
    setDownloadMenu(false);
    const objs = Object.values(objectsRef.current);
    if (format === "json") return downloadProjectFile({ ...workspace, name }, objs);
    const box = boardBox(objs);
    if (!box) { setStatus({ tone: "error", text: "Nothing to download yet: the board is empty." }); return; }
    // The picture is taken from the board on screen: finish any typing and drop the selection first.
    (document.activeElement as HTMLElement | null)?.blur?.();
    setSelected(null);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    try {
      await downloadPicture(svgRef.current!, box, shown, name, format); // the picture looks like the screen
    } catch (e) {
      setStatus({ tone: "error", text: `Download failed: ${e instanceof Error ? e.message : "unknown error"}` });
    }
  }

  // --- zoom by typing a percentage, like Paint's zoom box ---
  const [zoomText, setZoomText] = useState<string | null>(null); // null: not being edited
  const [zoomMenu, setZoomMenu] = useState(false);
  function zoomTo(percent: number) {
    const r = svgRef.current!.getBoundingClientRect();
    const scale = Math.min(4, Math.max(0.1, percent / 100));
    setView((v) => ({ scale, x: r.width / 2 - ((r.width / 2 - v.x) * scale) / v.scale, y: r.height / 2 - ((r.height / 2 - v.y) * scale) / v.scale }));
  }
  function applyZoomText() {
    const n = parseFloat(zoomText ?? "");
    if (Number.isFinite(n) && n > 0) zoomTo(n);
    setZoomText(null);
  }
  function fitAll(max?: number) {
    const box = boardBox(Object.values(objectsRef.current), 0);
    if (box) fitTo(box, max);
    else setView({ x: 0, y: 0, scale: 1 });
  }
  // Open on the content: the whole board on screen, never zoomed in past 100%.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- once, as the board opens
  useLayoutEffect(() => { fitAll(1); }, []);

  const sel = selected ? objects[selected] : undefined;
  const all = Object.values(objects);
  const shapes = all.filter(isShape);
  const lines = all.filter((o): o is LineObject => o.object_type === "line");
  const connectors = all.filter((o): o is ConnectorObject => o.object_type === "connector");
  const connectSource = connect ? (objects[connect.source] as ShapeObject | undefined) : undefined;
  const inset = copilot ? 396 : 0; // the copilot panel, which the toolbars keep clear of on wide screens

  // Where an object is on screen (with room for its handles), so the toolbars can keep clear of it.
  function onScreen(id: string | null): Rect | null {
    const o = id ? objects[id] : undefined;
    const rs = !o ? [] : o.object_type === "connector"
      ? [objects[o.source_id], objects[o.target_id]].filter(isItem).map(objectBounds) : [objectBounds(o)];
    if (!rs.length) return null;
    const x1 = Math.min(...rs.map((r) => r.x)), y1 = Math.min(...rs.map((r) => r.y)), m = 30;
    const x2 = Math.max(...rs.map((r) => r.x + r.w)), y2 = Math.max(...rs.map((r) => r.y + r.h));
    return { x: x1 * view.scale + view.x - m, y: y1 * view.scale + view.y - m, w: (x2 - x1) * view.scale + 2 * m, h: (y2 - y1) * view.scale + 2 * m };
  }

  return (
    <div className="fixed inset-0 flex flex-col">
      {/* top bar */}
      <header className="z-10 flex items-center gap-2 border-b border-tab-border bg-tab px-3 py-2 sm:gap-3 sm:px-4">
        <Link href="/dashboard" className="flex shrink-0 items-center gap-2 font-bold text-primary" title="Back to your projects"
          aria-label="JellyFlow, back to your projects"><Logo size={22} /><span className="hidden sm:inline">JellyFlow</span></Link>
        <span className="hidden text-neutral-300 sm:inline">/</span>
        <input className="min-w-0 max-w-80 rounded-md px-2 py-1 font-medium outline-none field-sizing-content hover:bg-neutral-100 focus:bg-tab focus:ring-2 focus:ring-primary/40 read-only:hover:bg-transparent"
          value={name} readOnly={readOnly} placeholder="Untitled" aria-label="Project name" title={readOnly ? undefined : "Rename the project"}
          onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
          onBlur={() => name.trim() && name !== workspace.name && saveWorkspace({ name: name.trim() })} />
        {readOnly && <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-neutral-100 px-2 py-0.5 text-xs text-neutral-600"><Eye size={13} />View only</span>}
        <span role="status" className={`min-w-0 items-center gap-1 text-xs ${status?.tone === "error" ? "flex text-danger" : "hidden text-neutral-400 sm:flex"}`}>
          {status && <>
            {status.tone === "busy" ? <LoaderCircle size={13} className="shrink-0 motion-safe:animate-spin" />
              : status.tone === "ok" ? <Check size={13} className="shrink-0" /> : <CircleAlert size={13} className="shrink-0" />}
            <span className="truncate">{status.text}</span>
          </>}
        </span>
        <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
          <div className="hidden sm:block"><TeamBar live={live} me={me} team={team} online={online} onNewcomer={router.refresh} /></div>
          <button data-tour="share" onClick={() => setShare(true)}
            aria-label={isOwner && requests > 0 ? `Share, ${requests} access ${requests === 1 ? "request" : "requests"}` : "Share"}
            className="btn-primary relative inline-flex h-8 items-center gap-1.5 px-2.5 py-0 sm:px-3">
            <UserPlus size={16} /><span className="hidden sm:inline">Share</span>
            {isOwner && requests > 0 && (
              <span aria-hidden className="absolute -top-1.5 -right-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1 text-xs text-white">{requests}</span>
            )}
          </button>
          {!readOnly && <>
            <button data-tour="copilot" title="AI copilot" aria-label="AI copilot" aria-pressed={copilot} onClick={() => setCopilot(!copilot)}
              className={`inline-flex h-8 items-center gap-1.5 px-2.5 py-0 sm:px-3 ${copilot ? "btn-primary" : "btn-outline border-primary/40 text-primary"}`}>
              <JellyIcon size={18} mono={copilot} /><span className="hidden md:inline">AI copilot</span>
            </button>
            <span data-tour="history" className="flex gap-1">
              <button className="btn-outline flex h-8 w-8 items-center justify-center p-0" onClick={undo} disabled={!hist.past} aria-label="Undo" title="Undo (Ctrl+Z)"><Undo2 size={16} /></button>
              <button className="btn-outline flex h-8 w-8 items-center justify-center p-0" onClick={redo} disabled={!hist.future} aria-label="Redo" title="Redo (Ctrl+Y)"><Redo2 size={16} /></button>
            </span>
            <div className="hidden sm:block">
              <BackgroundPicker value={bg} theme={theme} onPick={(hex) => { setBg(hex); saveWorkspace({ backgroundColor: `#FF${hex.slice(1)}` }); }} />
            </div>
          </>}
          <div data-tour="export" className="relative">
            <button className="btn-outline inline-flex h-8 items-center gap-1.5 px-2.5 py-0 sm:px-3" title="Download" aria-label="Download"
              aria-expanded={downloadMenu} onClick={() => setDownloadMenu(!downloadMenu)}>
              <Download size={15} /><span className="hidden sm:inline">Download</span><ChevronDown size={14} className="hidden text-neutral-400 sm:block" />
            </button>
            {downloadMenu && <>
              <div className="fixed inset-0 z-20" onClick={() => setDownloadMenu(false)} />
              <div role="menu" className="absolute top-full right-0 z-30 mt-1 w-60 rounded-xl border border-tab-border bg-tab py-1 shadow-lg">
                {DOWNLOADS.map((d) => (
                  <button key={d.format} role="menuitem" className="block w-full px-3 py-1.5 text-left hover:bg-neutral-50" onClick={() => download(d.format)}>
                    <span className="block text-sm">{d.label}</span>
                    <span className="block text-xs text-neutral-500">{d.hint}</span>
                  </button>
                ))}
              </div>
            </>}
          </div>
          <ThemeToggle tip="bottom-end" />
          <HelpButton onClick={tour.start} />
        </div>
      </header>

      <div className="relative flex-1 overflow-hidden">
        {!readOnly && <ToolPalette mode={mode} onMode={setMode} locked={locked} onLock={() => setLocked(!locked)} />}

        {editing && isShape(objects[editing]) && hasTextOptions(objects[editing] as ShapeObject) && !readOnly && (
          <TextToolbar o={objects[editing] as ShapeObject} avoid={onScreen(editing)} inset={inset} onPatch={(patch) => styleShape(editing, patch)} />
        )}
        {sel && !readOnly && !editing && (
          <SelectionToolbox key={sel.id} sel={sel} avoid={onScreen(sel.id)} inset={inset}
            onPatch={(patch) => (isShape(sel) ? styleShape(sel.id, patch) : update(sel.id, patch))}
            onRotate={() => rotateOrFlip(rotate90)}
            onFlip={(horizontal) => rotateOrFlip((o) => flip(o, horizontal))}
            onDuplicate={() => isItem(sel) && addCopies([sel], 24)}
            onDelete={removeSelected} />
        )}

        {copilot && !readOnly && (
          <Copilot workspaceId={workspace.id} origin={drawOrigin} onDraw={addDrawing} onEdit={applyEdit} onClose={() => setCopilot(false)} />
        )}

        {!all.length && !copilot && (
          <div data-theme={darkBoard ? "dark" : "light"} className={`pointer-events-none absolute inset-0 z-[5] flex items-center justify-center ${readOnly ? "p-6" : "py-6 pr-6 pl-36"}`}>
            <div className="max-w-sm rounded-2xl border border-tab-border bg-tab/95 px-6 py-5 text-center shadow-sm">
              <h2 className="font-semibold">{readOnly ? "This board is empty" : "Start your board"}</h2>
              {!readOnly && <>
                <p className="mt-1.5 text-sm text-neutral-500">
                  Pick a shape on the left and drag to draw it, or double-click anywhere to type. Or describe a process and let the AI copilot draw it.
                </p>
                <button className="btn-primary pointer-events-auto mt-4 inline-flex items-center gap-1.5 px-3 py-1.5 text-sm" onClick={() => setCopilot(true)}>
                  <JellyIcon size={17} mono />Draw with AI
                </button>
              </>}
            </div>
          </div>
        )}

        {(editing || mode !== "pointer") && (
          <p role="status" className="pointer-events-none absolute bottom-4 left-1/2 z-10 -translate-x-1/2 rounded-full bg-neutral-800/85 px-3 py-1 text-xs text-neutral-50">
            {editing ? "Enter for a new line · Esc or click outside when done"
              : mode === "hand" ? "Drag to move around the board"
              : `Drag to draw ${toolById(mode).label.toLowerCase().replace(/ \(.*\)$/, "")} · Shift ${toolById(mode).line ? "for straight angles" : "keeps it even"} · click for a ready-made one · Esc to cancel`}
          </p>
        )}

        <LiveCursors live={live} view={view} me={me} />

        {/* zoom controls */}
        <div data-tour="zoom" className="absolute right-4 bottom-4 z-10 flex items-center gap-1 rounded-xl border border-tab-border bg-tab p-1 shadow-sm">
          <button className="flex h-7 w-7 items-center justify-center rounded-lg text-neutral-600 hover:bg-neutral-100" onClick={() => zoomCenter(0.8)} aria-label="Zoom out" title="Zoom out (Ctrl -)"><Minus size={16} /></button>
          <span className="relative flex items-center">
            {/* Type a size and press Enter, like Paint's zoom box. */}
            <input aria-label="Zoom, in percent" title="Type a zoom level (10 to 400) and press Enter"
              className="w-11 rounded border border-transparent bg-transparent py-0.5 pr-0.5 pl-1 text-right text-sm tabular-nums outline-none hover:border-tab-border focus:border-primary focus:bg-tab"
              value={zoomText ?? String(Math.round(view.scale * 100))} inputMode="numeric"
              onFocus={(e) => { setZoomText(String(Math.round(view.scale * 100))); requestAnimationFrame(() => e.target.select()); }}
              onChange={(e) => setZoomText(e.target.value.replace(/[^\d.]/g, ""))}
              onBlur={applyZoomText}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Enter") e.currentTarget.blur();
                if (e.key === "Escape") { setZoomText(null); requestAnimationFrame(() => (e.target as HTMLInputElement).blur()); }
              }} />
            <span className="text-sm">%</span>
            <button className="flex h-7 w-5 items-center justify-center rounded text-neutral-500 hover:bg-neutral-100" aria-label="Zoom presets" aria-expanded={zoomMenu} onClick={() => setZoomMenu(!zoomMenu)}><ChevronUp size={14} /></button>
            {zoomMenu && <>
              <div className="fixed inset-0 z-20" onClick={() => setZoomMenu(false)} />
              <div role="menu" className="absolute right-0 bottom-full z-30 mb-2 w-36 rounded-xl border border-tab-border bg-tab py-1 text-sm shadow-lg">
                {[25, 50, 75, 100, 150, 200, 400].map((z) => (
                  <button key={z} role="menuitem" onClick={() => { setZoomMenu(false); zoomTo(z); }}
                    className={`block w-full px-3 py-1 text-left tabular-nums hover:bg-neutral-50 ${Math.round(view.scale * 100) === z ? "text-primary" : ""}`}>{z}%</button>
                ))}
                <div className="my-1 border-t border-tab-border" />
                <button role="menuitem" className="block w-full px-3 py-1 text-left hover:bg-neutral-50" onClick={() => { setZoomMenu(false); fitAll(); }}>Fit to screen</button>
              </div>
            </>}
          </span>
          <button className="flex h-7 w-7 items-center justify-center rounded-lg text-neutral-600 hover:bg-neutral-100" onClick={() => zoomCenter(1.2)} aria-label="Zoom in" title="Zoom in (Ctrl +)"><Plus size={16} /></button>
        </div>

        <svg
          ref={svgRef} className="h-full w-full touch-none select-none" style={{ background: shown, cursor: mode === "hand" ? "grab" : mode === "pointer" ? "default" : "crosshair" }}
          onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerLeave={() => live.move(null)}
          onDoubleClick={(e) => {
            if (readOnly || mode !== "pointer" || (e.target as Element).closest("textarea")) return;
            // The svg holds pointer capture, so the event's target is the svg: look under the pointer.
            const el = document.elementFromPoint(e.clientX, e.clientY)?.closest("[data-role]") as HTMLElement | null;
            if (el?.dataset.role === "shape") startEditing(el.dataset.id!);
            else if (!el) add(newShape(toolById("text_box"), toWorld(e))); // empty canvas: start typing right there
          }}
        >
          <defs>
            <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0,0 L10,5 L0,10 z" fill="context-stroke" />
            </marker>
            <filter id="note-shadow"><feDropShadow dx="0" dy="2" stdDeviation="2" floodOpacity="0.2" /></filter>
            <pattern id="dots" width={24 * view.scale} height={24 * view.scale} patternUnits="userSpaceOnUse" x={view.x} y={view.y}>
              <circle cx={1} cy={1} r={1} fill={darkBoard ? "rgba(255,255,255,0.14)" : "rgba(0,0,0,0.12)"} />
            </pattern>
          </defs>
          <rect className="no-export" width="100%" height="100%" fill="url(#dots)" />
          <g id="world" transform={`translate(${view.x} ${view.y}) scale(${view.scale})`}>
            {connectors.map((c) => {
              const s = objects[c.source_id] as ShapeObject | undefined, t = objects[c.target_id] as ShapeObject | undefined;
              return s && t ? <Connector key={c.id} c={c} source={s} target={t} selected={c.id === selected} darkBoard={darkBoard} /> : null;
            })}
            {shapes.map((o) => (
              <Shape key={o.id} o={o} selected={o.id === selected} editing={o.id === editing} readOnly={readOnly} darkBoard={darkBoard}
                onTextDone={(text) => finishText(o.id, text)}
                onTextStyle={(patch) => styleShape(o.id, patch)} />
            ))}
            {/* Free lines and arrows sit on top: they point at things. */}
            {lines.map((l) => <Line key={l.id} l={l} selected={l.id === selected} readOnly={readOnly} darkBoard={darkBoard} />)}
            {connect && connectSource && (() => {
              const s = anchorPoint(connectSource, connect.anchor);
              return <line className="no-export" x1={s.x} y1={s.y} x2={connect.to.x} y2={connect.to.y} stroke={PRIMARY} strokeWidth={2} strokeDasharray="6 4" pointerEvents="none" />;
            })()}
          </g>
        </svg>
      </div>
      {share && (
        <ShareDialog workspaceId={workspace.id} onClose={() => setShare(false)} onChanged={(n) => {
          setRequests(n);
          channel.current?.send({ type: "broadcast", event: "access", payload: {} });
        }} />
      )}
      {/* Viewers can't draw, so they only get the steps about moving around and sharing. */}
      <Tour steps={readOnly ? TOUR.filter((s) => s.target === "zoom" || s.target === "share") : TOUR} open={tour.open} onClose={tour.close} />
    </div>
  );
}
