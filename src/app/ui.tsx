"use client";

import { useEffect, type RefObject } from "react";

// Small shared UI pieces: keyboard keys, hover tooltips, icon buttons and popover dismissal.

export function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="inline-flex min-w-5 items-center justify-center rounded border border-current/25 px-1 font-sans text-[11px] leading-4 font-semibold">
      {children}
    </kbd>
  );
}

export type TipSide = "bottom" | "bottom-end" | "top" | "top-end" | "right";
const TIP_POS: Record<TipSide, string> = {
  bottom: "top-full left-1/2 mt-2 -translate-x-1/2",
  "bottom-end": "top-full right-0 mt-2",
  top: "bottom-full left-1/2 mb-2 -translate-x-1/2",
  "top-end": "bottom-full right-0 mb-2",
  right: "top-1/2 left-full ml-2 -translate-y-1/2",
};

// Tooltip for its host element, which needs the `group/tip` class. Shows on hover (after a short
// delay) and on keyboard focus.
// Hidden from screen readers; the control itself carries the label.
export function Tip({ label, kbd, side = "bottom" }: { label: string; kbd?: string; side?: TipSide }) {
  return (
    <span aria-hidden="true"
      className={`pointer-events-none absolute z-40 flex items-center gap-1.5 rounded-md bg-neutral-900 px-2 py-1 text-xs font-medium whitespace-nowrap text-neutral-50 opacity-0 shadow-md transition-opacity group-hover/tip:opacity-100 group-hover/tip:delay-300 group-focus-visible/tip:opacity-100 ${TIP_POS[side]}`}>
      {label}
      {kbd && <Kbd>{kbd}</Kbd>}
    </span>
  );
}

export function IconButton({ label, kbd, tip = "bottom", danger = false, className = "", children, ...rest }:
  React.ButtonHTMLAttributes<HTMLButtonElement> & { label: string; kbd?: string; tip?: TipSide; danger?: boolean }) {
  return (
    <button type="button" aria-label={label} {...rest}
      className={`group/tip relative flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition disabled:opacity-35 ${
        danger ? "text-danger hover:bg-danger-soft" :"text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900 disabled:hover:bg-transparent"} ${className}`}>
      {children}
      <Tip label={label} kbd={kbd} side={tip} />
    </button>
  );
}

// Closes a popover on a click outside `ref` or on Escape.
export function useDismiss(ref: RefObject<HTMLElement | null>, open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) close(); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [ref, open, close]);
}
