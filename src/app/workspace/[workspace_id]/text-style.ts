// Text styling shared by the canvas labels, the text editor and the text toolbar.
import { DEFAULT_FONT_SIZE, deltaToText, labelBox, type FontFamily, type ShapeObject } from "@/lib/canvas";

// Layout of a label and of its editor: identical, so text doesn't jump when editing starts or ends.
// Size, font, weight, alignment and colour come from textCss().
export const TEXT_CLASS = "block w-full p-1.5 leading-snug break-words whitespace-pre-wrap";

export const FONT_SIZES = [10, 12, 14, 16, 18, 20, 24, 28, 32, 40, 48, 64, 80];

export const FONTS: Record<FontFamily, { label: string; css: string }> = {
  sans: { label: "Sans", css: "var(--font-brand), system-ui, sans-serif" },
  serif: { label: "Serif", css: "Georgia, 'Times New Roman', serif" },
  mono: { label: "Mono", css: "ui-monospace, Consolas, 'Courier New', monospace" },
  hand: { label: "Handwriting", css: "var(--font-hand), 'Segoe Print', 'Comic Sans MS', cursive" },
};

export function textCss(o: ShapeObject): React.CSSProperties {
  const deco = [o.underline && "underline", o.strike && "line-through"].filter(Boolean).join(" ");
  return {
    fontSize: o.font_size ?? DEFAULT_FONT_SIZE,
    fontFamily: o.font_family ? FONTS[o.font_family].css : undefined,
    fontWeight: o.bold ? 700 : undefined,
    fontStyle: o.italic ? "italic" : undefined,
    textDecoration: deco || undefined,
    textAlign: o.text_align ?? "center",
  };
}

// The next size up or down the list, from wherever the current size is.
export function stepSize(size: number, dir: 1 | -1): number {
  if (dir > 0) return FONT_SIZES.find((s) => s > size) ?? FONT_SIZES[FONT_SIZES.length - 1];
  return [...FONT_SIZES].reverse().find((s) => s < size) ?? FONT_SIZES[0];
}

// Notes and the AI copilot's flowcharts have text options; a shape drawn by hand keeps the standard look.
export const hasTextOptions = (o: ShapeObject) => o.object_type === "text_box" || o.object_type === "sticky_note" || !!o.ai;

// Ctrl+B / I / U, and Ctrl+Shift+> / < (or Ctrl+] / [) for size. null: not a text shortcut.
export function textShortcut(e: { key: string; ctrlKey: boolean; metaKey: boolean }, o: ShapeObject): Partial<ShapeObject> | null {
  if (!(e.ctrlKey || e.metaKey) || !hasTextOptions(o)) return null;
  const k = e.key.toLowerCase(), size = o.font_size ?? DEFAULT_FONT_SIZE;
  if (k === "b") return { bold: !o.bold };
  if (k === "i") return { italic: !o.italic };
  if (k === "u") return { underline: !o.underline };
  if (e.key === ">" || e.key === "]") return { font_size: stepSize(size, 1) };
  if (e.key === "<" || e.key === "[") return { font_size: stepSize(size, -1) };
  return null;
}

// Measuring a shape's text off-screen, with the same layout the editor uses, so a shape can be
// sized to its text without the editor open (after a size change from the toolbar, for example).
let probe: HTMLDivElement | null = null;
function measure(o: ShapeObject, text: string, width: string, whiteSpace?: string): HTMLDivElement {
  if (!probe) {
    probe = document.createElement("div");
    probe.setAttribute("aria-hidden", "true");
    document.body.appendChild(probe);
  }
  probe.className = TEXT_CLASS;
  probe.removeAttribute("style");
  // Only the values that are set: an unset one copied over would become the text "undefined".
  const css = Object.fromEntries(Object.entries(textCss(o)).filter(([, v]) => v !== undefined));
  Object.assign(probe.style, css, { position: "absolute", left: "-10000px", top: "0", visibility: "hidden", width });
  probe.style.fontSize = `${o.font_size ?? DEFAULT_FONT_SIZE}px`;
  if (whiteSpace) probe.style.whiteSpace = whiteSpace;
  probe.textContent = text || " ";
  return probe;
}

// Height the text needs at the shape's label width.
export const measureLabel = (o: ShapeObject) => measure(o, deltaToText(o.text_delta), `${labelBox(o).w}px`).offsetHeight;

// Width of the longest single word (padding included): narrower than this, words break in half.
export function widestWord(o: ShapeObject): number {
  const words = deltaToText(o.text_delta).split(/\s+/).filter(Boolean);
  return words.length ? measure(o, words.join("\n"), "max-content", "pre").offsetWidth : 0;
}
