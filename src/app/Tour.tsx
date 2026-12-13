"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { CircleHelp } from "lucide-react";
import { Tip } from "./ui";

// Spotlight walkthrough. Each step points at an element marked data-tour="<target>" (or sits in
// the middle of the screen when it has no target). Steps whose element isn't on the page, such
// as editing tools in a view-only board, are skipped. Shown once per browser, replayable.

export type TourStep = { target?: string; title: string; body: React.ReactNode };

const seenKey = (id: string) => `jellyflow:tour:${id}`;

export function useTour(id: string) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    try {
      // Wait a beat so the page has laid out the elements the tour points at.
      if (!localStorage.getItem(seenKey(id))) { const t = setTimeout(() => setOpen(true), 400); return () => clearTimeout(t); }
    } catch { /* storage blocked: just don't auto-open */ }
  }, [id]);
  const close = useCallback(() => {
    setOpen(false);
    try { localStorage.setItem(seenKey(id), "1"); } catch { /* ignore */ }
  }, [id]);
  return { open, start: useCallback(() => setOpen(true), []), close };
}

type Box = { x: number; y: number; w: number; h: number };
const PAD = 8, CARD_W = 340, GAP = 14;

const find = (s?: TourStep) => (s?.target ? document.querySelector<HTMLElement>(`[data-tour="${s.target}"]`) : null);

export function Tour({ steps, open, onClose }: { steps: TourStep[]; open: boolean; onClose: () => void }) {
  // Mounted fresh on every open, so it starts at step 1 with the steps that are on screen now.
  return open ? <Steps steps={steps} onClose={onClose} /> : null;
}

function Steps({ steps, onClose }: { steps: TourStep[]; onClose: () => void }) {
  const [active] = useState(() => steps.filter((s) => !s.target || find(s)));
  const [i, setI] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const [card, setCard] = useState<{ left: number; top: number } | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  const step = active[i];

  // Track the target's position (it can move on resize or scroll) and place the card beside it.
  useLayoutEffect(() => {
    if (!step) return;
    let frame = 0;
    const measure = () => {
      const r = find(step)?.getBoundingClientRect();
      const b = r ? { x: r.left - PAD, y: r.top - PAD, w: r.width + PAD * 2, h: r.height + PAD * 2 } : null;
      setBox((prev) => (prev && b && prev.x === b.x && prev.y === b.y && prev.w === b.w && prev.h === b.h ? prev : b));
      const ch = cardRef.current?.offsetHeight ?? 180;
      const vw = window.innerWidth, vh = window.innerHeight;
      let left: number, top: number;
      if (!b) { left = (vw - CARD_W) / 2; top = (vh - ch) / 2; }
      else if (b.y + b.h + GAP + ch < vh) { left = b.x; top = b.y + b.h + GAP; }            // below
      else if (b.x + b.w + GAP + CARD_W < vw) { left = b.x + b.w + GAP; top = b.y; }        // right
      else if (b.y - GAP - ch > 0) { left = b.x; top = b.y - GAP - ch; }                    // above
      else { left = b.x - GAP - CARD_W; top = b.y; }                                          // left
      left = Math.max(12, Math.min(left, vw - CARD_W - 12));
      top = Math.max(12, Math.min(top, vh - ch - 12));
      setCard((prev) => (prev && prev.left === left && prev.top === top ? prev : { left, top }));
      frame = requestAnimationFrame(measure);
    };
    measure();
    return () => cancelAnimationFrame(frame);
  }, [step]);

  useEffect(() => { cardRef.current?.focus(); }, [step]);

  // The card glides between steps, but its first placement is instant: it starts off-screen, and
  // animating from there would fly it in from the corner.
  const [glide, setGlide] = useState(false);
  useEffect(() => {
    if (!card || glide) return;
    const id = requestAnimationFrame(() => setGlide(true));
    return () => cancelAnimationFrame(id);
  }, [card, glide]);

  if (!step) return null;
  const last = i === active.length - 1;
  const next = () => (last ? onClose() : setI(i + 1));

  return (
    <div className="fixed inset-0 z-50" onKeyDown={(e) => {
      e.stopPropagation();
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight" || e.key === "Enter") next();
      else if (e.key === "ArrowLeft" && i > 0) setI(i - 1);
    }}>
      {/* Click shield: the page underneath stays inert while the tour is open. */}
      <div className="absolute inset-0" onClick={onClose} style={{ background: box ? "transparent" : "rgba(20,12,45,0.55)" }} />
      {box && (
        <div aria-hidden className="pointer-events-none absolute rounded-xl ring-2 ring-primary transition-all duration-300 ease-out"
          style={{ left: box.x, top: box.y, width: box.w, height: box.h, boxShadow: "0 0 0 9999px rgba(20,12,45,0.55)" }} />
      )}
      <div ref={cardRef} role="dialog" aria-modal="true" aria-label={step.title} tabIndex={-1}
        className={`absolute rounded-2xl border border-tab-border bg-tab p-5 shadow-2xl outline-none ${glide ? "transition-[left,top] duration-300 ease-out" : ""}`}
        style={{ width: CARD_W, left: card?.left ?? -9999, top: card?.top ?? -9999 }}>
        <div className="mb-1 text-xs font-medium text-primary">{i + 1} of {active.length}</div>
        <h2 className="mb-2 text-lg font-bold">{step.title}</h2>
        <div className="text-sm text-neutral-600">{step.body}</div>
        <div className="mt-4 flex items-center gap-2">
          <div className="flex gap-1" aria-hidden>
            {active.map((_, n) => <span key={n} className={`h-1.5 rounded-full transition-all ${n === i ? "w-4 bg-primary" : "w-1.5 bg-neutral-200"}`} />)}
          </div>
          {!last && <button className="ml-auto text-sm text-neutral-500 hover:text-neutral-800" onClick={onClose}>Skip</button>}
          {i > 0 && <button className={`btn-outline px-3 py-1.5 text-sm ${last ? "ml-auto" : ""}`} onClick={() => setI(i - 1)}>Back</button>}
          <button className={`btn-primary px-3 py-1.5 text-sm ${last && i === 0 ? "ml-auto" : ""}`} onClick={next}>{last ? "Done" : "Next"}</button>
        </div>
      </div>
    </div>
  );
}

export function HelpButton({ onClick, className = "" }: { onClick: () => void; className?: string }) {
  return (
    <button data-tour="help" onClick={onClick} aria-label="Take the tour"
      className={`group/tip relative flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-neutral-500 hover:bg-neutral-100 hover:text-primary ${className}`}>
      <CircleHelp size={18} />
      <Tip label="Take the tour" side="bottom-end" />
    </button>
  );
}
