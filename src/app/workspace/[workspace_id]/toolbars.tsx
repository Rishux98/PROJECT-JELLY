"use client";

import { useLayoutEffect, useRef, useState } from "react";
import {
  AArrowDown, AArrowUp, ArrowLeft, ArrowRight, Bold, Check, ChevronDown, Copy, FlipHorizontal2, FlipVertical2, Hand, Italic, Lock, LockOpen, MousePointer2,
  MoveUpRight, RotateCw, Slash, StickyNote, Strikethrough, TextAlignCenter, TextAlignEnd, TextAlignStart, Trash2, Type, Underline,
  type LucideIcon,
} from "lucide-react";
import {
  boardColor, DEFAULT_FONT_SIZE, hexToArgb, isShape, PALETTE, TERTIARY,
  type CanvasObject, type ConnectionType, type FontFamily, type Rect, type ShapeObject, type ShapeType,
} from "@/lib/canvas";
import type { Theme } from "@/lib/theme";
import { ShapeIcon } from "./shapes";
import { FONT_SIZES, FONTS, hasTextOptions, stepSize } from "./text-style";

// --- tools -------------------------------------------------------------------------------------

export type Tool = { id: string; label: string; key?: string; type?: ShapeType; rotation?: number; line?: "line" | "arrow" };

const BASIC: Tool[] = [
  { id: "pointer", label: "Select", key: "v" },
  { id: "hand", label: "Pan", key: "h" },
  { id: "text_box", label: "Text", key: "t", type: "text_box" },
  { id: "sticky_note", label: "Sticky note", key: "n", type: "sticky_note" },
  { id: "line", label: "Line", key: "l", line: "line" },
  { id: "arrow", label: "Arrow", key: "a", line: "arrow" },
];

// Paint's shape gallery. The four block arrows are one shape, turned.
const SHAPES: Tool[] = [
  { id: "rectangle", label: "Rectangle", key: "r", type: "rectangle" },
  { id: "rounded_rectangle", label: "Rounded rectangle", type: "rounded_rectangle" },
  { id: "ellipse", label: "Oval (Shift for a circle)", key: "c", type: "ellipse" },
  { id: "diamond", label: "Diamond", key: "d", type: "diamond" },
  { id: "triangle", label: "Triangle", type: "triangle" },
  { id: "right_triangle", label: "Right triangle", type: "right_triangle" },
  { id: "parallelogram", label: "Parallelogram", key: "p", type: "parallelogram" },
  { id: "pentagon", label: "Pentagon", type: "pentagon" },
  { id: "hexagon", label: "Hexagon", type: "hexagon" },
  { id: "cylinder", label: "Cylinder (database)", type: "cylinder" },
  { id: "star", label: "Star", type: "star" },
  { id: "heart", label: "Heart", type: "heart" },
  { id: "arrow_right", label: "Right arrow", type: "block_arrow" },
  { id: "arrow_left", label: "Left arrow", type: "block_arrow", rotation: 180 },
  { id: "arrow_up", label: "Up arrow", type: "block_arrow", rotation: 270 },
  { id: "arrow_down", label: "Down arrow", type: "block_arrow", rotation: 90 },
  { id: "callout", label: "Speech bubble", type: "callout" },
  { id: "lightning", label: "Lightning", type: "lightning" },
];

export const TOOLS = [...BASIC, ...SHAPES];
export const toolById = (id: string) => TOOLS.find((t) => t.id === id) ?? BASIC[0];

// The basic tools use icons; the shape gallery draws each shape's own outline, so the button
// shows exactly what the tool draws (no icon set has Paint's parallelogram or block arrows).
const TOOL_ICONS: Record<string, LucideIcon> = {
  pointer: MousePointer2, hand: Hand, text_box: Type, sticky_note: StickyNote, line: Slash, arrow: MoveUpRight,
};

function ToolIcon({ t }: { t: Tool }) {
  const Icon = TOOL_ICONS[t.id];
  if (Icon) return <Icon size={18} />;
  return t.type ? <ShapeIcon type={t.type} rotation={t.rotation} /> : null;
}

export function ToolPalette({ mode, onMode, locked, onLock }: {
  mode: string; onMode: (id: string) => void; locked: boolean; onLock: () => void;
}) {
  const button = (t: Tool) => (
    <button key={t.id} title={t.key ? `${t.label} (${t.key.toUpperCase()})` : t.label} aria-label={t.label} aria-pressed={mode === t.id}
      onClick={() => onMode(t.id)}
      className={`flex h-8 w-8 items-center justify-center rounded-lg text-sm ${mode === t.id ? "bg-primary text-white" : "text-neutral-700 hover:bg-neutral-100"}`}>
      <ToolIcon t={t} />
    </button>
  );
  return (
    <nav data-tour="tools" aria-label="Tools"
      className="absolute top-4 left-4 z-10 flex max-h-[calc(100%-2rem)] flex-col gap-1 overflow-y-auto rounded-xl border border-tab-border bg-tab p-1.5 shadow-sm">
      <div className="grid grid-cols-3 gap-0.5">{BASIC.map(button)}</div>
      {/* Tool lock: off, a tool draws once and goes back to Select; on, it stays picked. */}
      <button onClick={onLock} aria-pressed={locked} aria-label="Lock tool"
        title={locked ? "Tool locked: it stays picked after each drawing. Click or press Q to unlock" : "Lock the tool to draw several in a row (Q)"}
        className={`flex h-7 items-center justify-center gap-1.5 rounded-lg text-xs font-medium ${locked ? "bg-primary/15 text-primary" : "text-neutral-600 hover:bg-neutral-100"}`}>
        {locked ? <Lock size={14} /> : <LockOpen size={14} />}{locked ? "Locked" : "Lock tool"}
      </button>
      <p className="mt-1 px-1 text-[11px] font-medium text-neutral-400">Shapes</p>
      <div className="grid grid-cols-3 gap-0.5">{SHAPES.map(button)}</div>
    </nav>
  );
}

// --- colour picker -----------------------------------------------------------------------------

const toHex = (argb: number | string) =>
  `#${((typeof argb === "string" ? parseInt(argb, 16) : argb) & 0xffffff).toString(16).padStart(6, "0").toUpperCase()}`;

// A button that opens a small panel below it; a click outside closes it.
function Popover({ button, title, width = "w-52", align = "left", size = "px-2 py-1 text-xs", children }: {
  button: React.ReactNode; title: string; width?: string; align?: "left" | "right"; size?: string;
  children: (close: () => void) => React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button onClick={() => setOpen(!open)} aria-expanded={open} title={title}
        className={`flex items-center gap-1.5 rounded-lg border border-tab-border bg-tab hover:bg-neutral-50 ${size}`}>
        {button}<ChevronDown size={12} className="text-neutral-400" />
      </button>
      {open && <>
        <div className="fixed inset-0 z-20" onClick={() => setOpen(false)} />
        <div className={`absolute top-full z-30 mt-1 ${align === "right" ? "right-0" : "left-0"} ${width} rounded-xl border border-tab-border bg-tab p-2 shadow-lg`}>
          {children(() => setOpen(false))}
        </div>
      </>}
    </div>
  );
}

// A swatch button that opens Paint's colour grid, a custom colour and, optionally, a "none" choice.
// custom: false while text is being edited, since the system colour dialog would end the edit.
function ColorPicker({ label, value, colors = PALETTE, none, custom = true, onPick }: {
  label: string; value: string | null; colors?: string[]; none?: string; custom?: boolean; onPick: (hex: string | null) => void;
}) {
  return (
    <Popover title={label} button={<>
      <span className="h-4 w-4 rounded border border-black/20 dark:border-white/25"
        style={{ background: value ?? "repeating-linear-gradient(45deg,#fff 0 3px,#f87171 3px 4px)" }} />
      {label}
    </>}>
      {(close) => {
        const pick = (hex: string | null) => { close(); onPick(hex); };
        return <>
          <div className="grid grid-cols-8 gap-1">
            {colors.map((c) => (
              <button key={c} aria-label={`${label} ${c}`} onClick={() => pick(c)} style={{ background: c }}
                className={`h-5 w-5 rounded border ${value?.toUpperCase() === c.toUpperCase() ? "border-primary ring-2 ring-primary/40" : "border-black/15 dark:border-white/20"}`} />
            ))}
          </div>
          <div className="mt-2 flex items-center justify-between gap-2 text-xs">
            {custom ? (
              <label className="flex cursor-pointer items-center gap-1 text-neutral-600">
                <input type="color" className="h-5 w-6 cursor-pointer" value={value ?? "#000000"} onChange={(e) => onPick(e.target.value.toUpperCase())} />
                Custom…
              </label>
            ) : <span />}
            {none && <button className="rounded px-1.5 py-0.5 text-neutral-600 hover:bg-neutral-100" onClick={() => pick(null)}>{none}</button>}
          </div>
        </>;
      }}
    </Popover>
  );
}

// Board colours, by name: people pick "Mint", not "#F0FDF4". The names hold in both themes: the
// dark theme shows each light colour as a dark counterpart (boardColor), while the saved value stays.
const BACKGROUNDS = [
  ["#FFFFFF", "Default"], ["#F8F8F8", "Paper"], ["#FFF7ED", "Cream"], ["#F0FDF4", "Mint"],
  ["#EFF6FF", "Sky"], ["#FAF5FF", "Lavender"], ["#1E1E1E", "Charcoal"],
] as const;

export function BackgroundPicker({ value, theme, onPick }: { value: string; theme: Theme; onPick: (hex: string) => void }) {
  return (
    <Popover title="Board background" align="right" width="w-44" size="h-8 px-2.5 text-sm" button={<>
      <span className="h-4 w-4 rounded border border-black/20 dark:border-white/25" style={{ background: boardColor(value, theme) }} />
      <span className="hidden lg:inline">Background</span>
    </>}>
      {(close) => BACKGROUNDS.map(([hex, label]) => {
        const on = hex === value.toUpperCase();
        return (
          <button key={hex} aria-pressed={on} onClick={() => { close(); if (!on) onPick(hex); }}
            className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-neutral-100">
            <span className="h-4 w-4 rounded border border-black/20 dark:border-white/25" style={{ background: boardColor(hex, theme) }} />{label}
            {on && <Check size={14} className="ml-auto text-primary" />}
          </button>
        );
      })}
    </Popover>
  );
}

// --- selection toolbox -------------------------------------------------------------------------

// The toolbars sit at the top of the board, or at the bottom while what they act on is under them.
// avoid: the selection on screen; inset: room the copilot panel takes on the right (wide screens).
function Dock({ avoid, inset = 0, children, ...rest }: { avoid: Rect | null; inset?: number } & React.HTMLAttributes<HTMLDivElement>) {
  const ref = useRef<HTMLDivElement>(null);
  const [low, setLow] = useState(false);
  const { x, y, w, h } = avoid ?? { x: NaN, y: NaN, w: NaN, h: NaN }; // NaN: nothing to keep clear of
  useLayoutEffect(() => {
    const el = ref.current, board = el?.parentElement;
    if (!el || !board) return;
    const r = el.getBoundingClientRect(), b = board.getBoundingClientRect(), left = r.left - b.left;
    // Would the toolbar, with its top edge at `top`, cover the selection?
    const covers = (top: number) => x < left + r.width && x + w > left && y < top + r.height && y + h > top;
    setLow(covers(16) && !covers(b.height - 64 - r.height));
  }, [x, y, w, h]);
  return (
    <div ref={ref} {...rest} style={{ "--inset": `${inset}px` } as React.CSSProperties}
      className={`absolute left-1/2 z-10 max-w-[calc(100%-2rem)] -translate-x-1/2 rounded-xl border border-tab-border bg-tab p-2 shadow-sm lg:left-[calc(50%_-_var(--inset)/2)] lg:max-w-[calc(100%_-_2rem_-_var(--inset))] ${low ? "bottom-16" : "top-4"}`}>
      {children}
    </div>
  );
}

const SIZES = [0.75, 1.5, 3, 5, 8];
const Divider = () => <span className="h-6 w-px bg-tab-border" />;

function StyleSelect({ value, onChange }: { value: ConnectionType; onChange: (v: ConnectionType) => void }) {
  return (
    <select className="select" value={value} aria-label="Line style" onChange={(e) => onChange(e.target.value as ConnectionType)}>
      <option value="solid">Solid</option><option value="dashed">Dashed</option><option value="dotted">Dotted</option>
    </select>
  );
}

export function SelectionToolbox({ sel, avoid, inset, onPatch, onRotate, onFlip, onDuplicate, onDelete }: {
  sel: CanvasObject;
  avoid: Rect | null;
  inset: number;
  onPatch: (patch: Record<string, unknown>) => void;
  onRotate: () => void;
  onFlip: (horizontal: boolean) => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const icon = "flex h-7 w-7 items-center justify-center rounded hover:bg-neutral-100";
  return (
    <Dock avoid={avoid} inset={inset}>
    <div className="flex flex-col items-center gap-2">
    <div className="flex flex-wrap items-center justify-center gap-2">
      {sel.object_type === "connector" || sel.object_type === "line" ? <>
        <ColorPicker label="Colour" value={toHex(sel.color)} onPick={(c) => c && onPatch({ color: `ff${c.slice(1)}` })} />
        <StyleSelect value={sel.connection_type} onChange={(v) => onPatch({ connection_type: v })} />
        <label className="flex items-center gap-1 text-xs text-neutral-600">Size
          <input type="range" min={1} max={10} value={sel.thickness} aria-label="Thickness" className="w-20 accent-primary"
            onChange={(e) => onPatch({ thickness: Number(e.target.value) })} />
        </label>
        {sel.object_type === "line" && (
          <span className="flex overflow-hidden rounded border border-tab-border text-xs" role="group" aria-label="Arrowheads">
            <button className={`px-2 py-1 ${sel.arrow_start ? "bg-primary/15 text-primary" : ""}`} aria-pressed={!!sel.arrow_start}
              title="Arrowhead at the start" aria-label="Arrowhead at the start" onClick={() => onPatch({ arrow_start: !sel.arrow_start })}><ArrowLeft size={14} /></button>
            <button className={`border-l border-tab-border px-2 py-1 ${sel.arrow_end ? "bg-primary/15 text-primary" : ""}`} aria-pressed={!!sel.arrow_end}
              title="Arrowhead at the end" aria-label="Arrowhead at the end" onClick={() => onPatch({ arrow_end: !sel.arrow_end })}><ArrowRight size={14} /></button>
          </span>
        )}
        <input key={sel.id} className="h-[26px] w-24 rounded-lg border border-tab-border px-2 text-xs outline-none focus:border-primary" placeholder="Label" aria-label="Line label"
          defaultValue={sel.label ?? ""} maxLength={30}
          onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
          onBlur={(e) => { const label = e.target.value.trim(); if (label !== (sel.label ?? "")) onPatch({ label: label || undefined }); }} />
      </> : <ShapeControls o={sel} onPatch={onPatch} onRotate={onRotate} onFlip={onFlip} />}
      <Divider />
      {sel.object_type !== "connector" && <button className={icon} onClick={onDuplicate} title="Duplicate (Ctrl+D)" aria-label="Duplicate"><Copy size={16} /></button>}
      <button className="inline-flex items-center gap-1.5 rounded px-2 py-1 text-sm text-danger hover:bg-danger-soft" onClick={onDelete}><Trash2 size={15} />Delete</button>
    </div>
    {isShape(sel) && hasTextOptions(sel) && <TextControls o={sel} onPatch={onPatch} />}
    </div>
    </Dock>
  );
}

// Shown on its own while text is being typed. Its buttons don't take focus (mousedown is cancelled),
// so the cursor stays in the text and the edit carries on.
export function TextToolbar({ o, avoid, inset, onPatch }: {
  o: ShapeObject; avoid: Rect | null; inset: number; onPatch: (patch: Record<string, unknown>) => void;
}) {
  return (
    <Dock avoid={avoid} inset={inset} onMouseDown={(e) => { if (!(e.target as HTMLElement).closest("input, select")) e.preventDefault(); }}>
      <TextControls o={o} onPatch={onPatch} editing />
    </Dock>
  );
}

const ALIGN_ICONS = { left: TextAlignStart, center: TextAlignCenter, right: TextAlignEnd };

function TextControls({ o, onPatch, editing = false }: { o: ShapeObject; onPatch: (patch: Record<string, unknown>) => void; editing?: boolean }) {
  const size = o.font_size ?? DEFAULT_FONT_SIZE, family = o.font_family ?? "sans", align = o.text_align ?? "center";
  const isText = o.object_type === "text_box";
  const toggle = (on: boolean) => `inline-flex h-7 min-w-7 items-center justify-center rounded px-1.5 ${on ? "bg-primary/15 text-primary" : "hover:bg-neutral-100"}`;
  const btn = "inline-flex h-7 items-center rounded px-1.5 hover:bg-neutral-100 disabled:opacity-40";
  return (
    <div className="flex flex-wrap items-center justify-center gap-1.5" role="group" aria-label="Text">
      <Popover title="Font" width="w-40" button={<span style={{ fontFamily: FONTS[family].css }}>{FONTS[family].label}</span>}>
        {(close) => (Object.keys(FONTS) as FontFamily[]).map((f) => (
          <button key={f} onClick={() => { close(); onPatch({ font_family: f === "sans" ? undefined : f }); }}
            className={`block w-full rounded px-2 py-1 text-left text-sm hover:bg-neutral-100 ${f === family ? "text-primary" : ""}`}
            style={{ fontFamily: FONTS[f].css }}>{FONTS[f].label}</button>
        ))}
      </Popover>
      <span className="flex items-center rounded-lg border border-tab-border">
        <button className={btn} title="Smaller text (Ctrl+Shift+<)" aria-label="Smaller text" disabled={size <= FONT_SIZES[0]}
          onClick={() => onPatch({ font_size: stepSize(size, -1) })}><AArrowDown size={16} /></button>
        <Popover title="Text size" width="w-20" button={<span className="tabular-nums">{size}</span>}>
          {(close) => (
            <div className="max-h-64 overflow-y-auto">
              {FONT_SIZES.map((s) => (
                <button key={s} onClick={() => { close(); onPatch({ font_size: s }); }}
                  className={`block w-full rounded px-2 py-0.5 text-left text-sm tabular-nums hover:bg-neutral-100 ${s === size ? "text-primary" : ""}`}>{s}</button>
              ))}
            </div>
          )}
        </Popover>
        <button className={btn} title="Bigger text (Ctrl+Shift+>)" aria-label="Bigger text" disabled={size >= FONT_SIZES[FONT_SIZES.length - 1]}
          onClick={() => onPatch({ font_size: stepSize(size, 1) })}><AArrowUp size={16} /></button>
      </span>
      <span className="flex items-center gap-0.5">
        <button className={toggle(!!o.bold)} aria-pressed={!!o.bold} title="Bold (Ctrl+B)" aria-label="Bold" onClick={() => onPatch({ bold: !o.bold })}><Bold size={15} /></button>
        <button className={toggle(!!o.italic)} aria-pressed={!!o.italic} title="Italic (Ctrl+I)" aria-label="Italic" onClick={() => onPatch({ italic: !o.italic })}><Italic size={15} /></button>
        <button className={toggle(!!o.underline)} aria-pressed={!!o.underline} title="Underline (Ctrl+U)" aria-label="Underline" onClick={() => onPatch({ underline: !o.underline })}><Underline size={15} /></button>
        <button className={toggle(!!o.strike)} aria-pressed={!!o.strike} title="Strikethrough" aria-label="Strikethrough" onClick={() => onPatch({ strike: !o.strike })}><Strikethrough size={15} /></button>
      </span>
      <span className="flex items-center gap-0.5">
        {(["left", "center", "right"] as const).map((a) => {
          const Icon = ALIGN_ICONS[a];
          return (
            <button key={a} className={toggle(align === a)} aria-pressed={align === a} title={`Align ${a}`} aria-label={`Align ${a}`}
              onClick={() => onPatch({ text_align: a === "center" ? undefined : a })}><Icon size={15} /></button>
          );
        })}
      </span>
      {isText ? <>
        <ColorPicker label="Text" value={toHex(o.color)} custom={!editing} onPick={(c) => c && onPatch({ color: hexToArgb(c) })} />
        <ColorPicker label="Highlight" value={o.text_bg != null ? toHex(o.text_bg) : null} none="None" custom={!editing}
          onPick={(c) => onPatch({ text_bg: c ? hexToArgb(c) : undefined })} />
      </> : (
        <ColorPicker label="Text" value={o.text_color != null ? toHex(o.text_color) : null} none="Auto" custom={!editing}
          onPick={(c) => onPatch({ text_color: c ? hexToArgb(c) : undefined })} />
      )}
    </div>
  );
}

function ShapeControls({ o, onPatch, onRotate, onFlip }: {
  o: ShapeObject; onPatch: (patch: Record<string, unknown>) => void; onRotate: () => void; onFlip: (horizontal: boolean) => void;
}) {
  const icon = "flex h-7 w-7 items-center justify-center rounded hover:bg-neutral-100";
  if (o.object_type === "text_box") return null; // its colours are with the text controls
  if (o.object_type === "sticky_note")
    return <ColorPicker label="Colour" value={toHex(o.color)} colors={[...TERTIARY, "#FDF3B0", "#FFFFFF"]} onPick={(c) => c && onPatch({ color: hexToArgb(c) })} />;
  const width = o.stroke_width ?? 1.5;
  return <>
    <ColorPicker label="Fill" value={o.fill === "none" ? null : toHex(o.color)} none="No fill"
      onPick={(c) => onPatch(c ? { color: hexToArgb(c), fill: "solid" } : { fill: "none" })} />
    <ColorPicker label="Outline" value={width > 0 ? (o.stroke_color != null ? toHex(o.stroke_color) : "#404040") : null} none="No outline"
      onPick={(c) => onPatch(c ? { stroke_color: hexToArgb(c), stroke_width: width > 0 ? width : 2 } : { stroke_width: 0 })} />
    <select className="select" aria-label="Outline size" value={SIZES.includes(width) ? width : 1.5}
      onChange={(e) => onPatch({ stroke_width: Number(e.target.value) })}>
      {SIZES.map((s) => <option key={s} value={s}>{s < 1 ? "Thin" : `${s} px`}</option>)}
    </select>
    <StyleSelect value={o.stroke_style ?? "solid"} onChange={(v) => onPatch({ stroke_style: v })} />
    {o.object_type !== "circle" && <>
      <Divider />
      <button className={icon} onClick={onRotate} title="Rotate 90° right" aria-label="Rotate 90 degrees right"><RotateCw size={16} /></button>
      <button className={icon} onClick={() => onFlip(true)} title="Flip horizontal" aria-label="Flip horizontal"><FlipHorizontal2 size={16} /></button>
      <button className={icon} onClick={() => onFlip(false)} title="Flip vertical" aria-label="Flip vertical"><FlipVertical2 size={16} /></button>
    </>}
  </>;
}
