// Saving a board as a file: a picture (PNG, JPEG, SVG) or a JellyFlow project file.
// Browser only.
import type { CanvasObject, Rect, WorkspaceRow } from "./canvas";

export type PictureFormat = "png" | "jpeg" | "svg";

export function downloadBlob(filename: string, blob: Blob) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// A name that works as a file name on every system.
export const fileName = (name: string) => name.replace(/[\\/:*?"<>|]+/g, "-").trim() || "JellyFlow board";

export function downloadProjectFile(workspace: WorkspaceRow, objects: CanvasObject[]) {
  // Who has access stays out of the file: it may be passed around. (undefined drops the key.)
  const ws = { ...workspace, editorId: [], viewerId: [], share_code: undefined, link_access: undefined, link_role: undefined };
  const json = JSON.stringify({ workspace: ws, canvasObjects: objects }, null, 2);
  downloadBlob(`${fileName(workspace.name)}.json`, new Blob([json], { type: "application/json" }));
}

// Text sits in HTML inside the SVG and is styled by the page's stylesheet, which a saved file
// doesn't have: copy the styles that matter onto the elements themselves.
const TEXT_STYLES = [
  "display", "box-sizing", "flex-direction", "align-items", "justify-content", "width", "height", "max-height", "overflow",
  "padding", "margin", "font-family", "font-size", "font-weight", "font-style", "line-height", "color", "text-align",
  "text-decoration-line", "white-space", "overflow-wrap", "word-break", "background-color", "border-radius", "opacity",
];
function inlineHtmlStyles(source: Element, copy: Element) {
  const from = source.querySelectorAll("foreignObject *"), to = copy.querySelectorAll("foreignObject *");
  from.forEach((el, i) => {
    const cs = getComputedStyle(el), target = to[i] as HTMLElement;
    // Only the frame directly inside the foreignObject keeps a fixed size; the text inside it sizes
    // itself, so a line that wraps differently still shows instead of being cut off.
    const frame = el.parentElement?.localName === "foreignObject";
    target.removeAttribute("class");
    target.setAttribute("style", TEXT_STYLES.filter((p) => frame || (p !== "width" && p !== "height"))
      .map((p) => `${p}:${cs.getPropertyValue(p)}`).join(";"));
  });
}

// The page's own fonts (Nunito, the handwriting font) as @font-face rules with the font files
// inside, so a saved picture uses the same letters as the screen instead of a fallback.
const fontCache = new Map<string, Promise<string>>();
function inlineFont(url: string): Promise<string> {
  if (!fontCache.has(url)) {
    fontCache.set(url, fetch(url).then((r) => r.blob()).then((blob) => new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    })));
  }
  return fontCache.get(url)!;
}
async function fontFaces(svg: Element): Promise<string> {
  const used = new Set<string>();
  svg.querySelectorAll("foreignObject *").forEach((el) => {
    used.add(getComputedStyle(el).fontFamily.split(",")[0].trim().replace(/^["']|["']$/g, ""));
  });
  const rules: CSSFontFaceRule[] = [];
  for (const sheet of document.styleSheets) {
    let list: CSSRuleList;
    try { list = sheet.cssRules; } catch { continue; } // another site's stylesheet
    for (const rule of list) {
      if (!(rule instanceof CSSFontFaceRule)) continue;
      // Fonts come split by alphabet; the Latin part covers board text (others fall back).
      const range = rule.style.getPropertyValue("unicode-range");
      if (used.has(rule.style.getPropertyValue("font-family").replace(/^["']|["']$/g, "")) && (!range || /U\+0+-0*FF\b/i.test(range))) rules.push(rule);
    }
  }
  const css = await Promise.all(rules.map(async (rule) => {
    const match = rule.style.getPropertyValue("src").match(/url\(["']?([^"')]+)["']?\)/);
    if (!match) return "";
    try {
      const data = await inlineFont(new URL(match[1], rule.parentStyleSheet?.href ?? location.href).href);
      return rule.cssText.replace(match[0], `url("${data}")`);
    } catch {
      return ""; // without this font the picture falls back to a system one
    }
  }));
  return css.join("\n");
}

// The SVG file for the part `box` of a board drawn in `svg`. Parts marked .no-export (the dot
// grid, selection handles) are left out and the board's pan and zoom are undone.
export async function pictureSvg(svg: SVGSVGElement, box: Rect, background: string): Promise<string> {
  const copy = svg.cloneNode(true) as SVGSVGElement;
  inlineHtmlStyles(svg, copy);
  const fonts = await fontFaces(svg);
  if (fonts) {
    const style = document.createElementNS("http://www.w3.org/2000/svg", "style");
    style.textContent = fonts;
    copy.insertBefore(style, copy.firstChild);
  }
  copy.querySelectorAll(".no-export").forEach((n) => n.remove());
  copy.querySelector("#world")?.removeAttribute("transform");
  copy.removeAttribute("class");
  copy.removeAttribute("style");
  copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  copy.setAttribute("viewBox", `${box.x} ${box.y} ${box.w} ${box.h}`);
  copy.setAttribute("width", String(Math.round(box.w)));
  copy.setAttribute("height", String(Math.round(box.h)));
  // A real background, so the picture looks the same in any viewer (and JPEG has no transparency).
  const bgRect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
  for (const [k, v] of Object.entries({ x: box.x, y: box.y, width: box.w, height: box.h, fill: background })) bgRect.setAttribute(k, String(v));
  copy.insertBefore(bgRect, copy.querySelector(":scope > style")?.nextSibling ?? copy.firstChild);
  return new XMLSerializer().serializeToString(copy);
}

// Draws the SVG onto a canvas at twice its size, for a sharp picture.
// The SVG goes in as a data: URL: from a blob: URL, Chrome marks the canvas "tainted" because
// of the HTML text inside, and then refuses to save it.
async function rasterize(markup: string, box: Rect, type: "image/png" | "image/jpeg"): Promise<Blob> {
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
  await img.decode();
  // Very large boards are scaled down so the image stays within browser limits.
  const scale = Math.min(2, 8000 / Math.max(box.w, box.h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(box.w * scale));
  canvas.height = Math.max(1, Math.round(box.h * scale));
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  return await new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not create the picture."))), type, 0.92));
}

export async function downloadPicture(svg: SVGSVGElement, box: Rect, background: string, name: string, format: PictureFormat) {
  const markup = await pictureSvg(svg, box, background);
  const file = fileName(name);
  if (format === "svg") return downloadBlob(`${file}.svg`, new Blob([markup], { type: "image/svg+xml" }));
  const blob = await rasterize(markup, box, format === "png" ? "image/png" : "image/jpeg");
  downloadBlob(`${file}.${format === "png" ? "png" : "jpg"}`, blob);
}

// The choices offered wherever a board can be downloaded, like Paint's "Save as" list.
export const DOWNLOADS: { format: PictureFormat | "json"; label: string; hint: string }[] = [
  { format: "png", label: "PNG picture", hint: "Best quality, for sharing" },
  { format: "jpeg", label: "JPEG picture", hint: "Smaller file" },
  { format: "svg", label: "SVG vector", hint: "Sharp at any size, for slides" },
  { format: "json", label: "JellyFlow file", hint: "Open again with Import" },
];
