"use client";

import { useLayoutEffect, useSyncExternalStore } from "react";
import { MoonIcon, SunIcon } from "@/app/icons";
import { IconButton, type TipSide } from "@/app/ui";
import { DARK_QUERY, THEME_KEY, type Theme } from "@/lib/theme";

// The theme is the data-theme attribute on <html>, which the root layout's inline script sets
// before the first paint. This module changes it and lets components follow it.

const listeners = new Set<() => void>();

function saved(): Theme | null {
  try {
    const t = localStorage.getItem(THEME_KEY);
    return t === "light" || t === "dark" ? t : null;
  } catch {
    return null; // storage blocked
  }
}
const preferred = (): Theme => saved() ?? (matchMedia(DARK_QUERY).matches ? "dark" : "light");
const current = (): Theme => (document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light");

function apply(theme: Theme) {
  document.documentElement.setAttribute("data-theme", theme);
  listeners.forEach((l) => l());
}

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  // Follow the system setting while nothing is saved, and a choice made in another tab.
  const follow = () => apply(preferred());
  const system = matchMedia(DARK_QUERY);
  system.addEventListener("change", follow);
  window.addEventListener("storage", follow);
  return () => {
    listeners.delete(onChange);
    system.removeEventListener("change", follow);
    window.removeEventListener("storage", follow);
  };
}

export function setTheme(theme: Theme) {
  try { localStorage.setItem(THEME_KEY, theme); } catch { /* storage blocked: this page only */ }
  apply(theme);
}

// "light" while rendering on the server and during hydration, then the page's real theme.
export const useTheme = () => useSyncExternalStore(subscribe, current, () => "light" as const);

// In development, React's Strict Mode remount resets <html> to its JSX attributes, dropping the
// theme the inline script set. Put it back before paint. Does nothing in production.
export function ThemeSync() {
  useLayoutEffect(() => {
    const theme = preferred();
    if (current() !== theme) apply(theme);
  }, []);
  return null;
}

export function ThemeToggle({ tip = "bottom", className = "" }: { tip?: TipSide; className?: string }) {
  const theme = useTheme();
  const next = theme === "dark" ? "light" : "dark";
  return (
    <IconButton label={`Switch to ${next} theme`} tip={tip} className={className} onClick={() => setTheme(next)}>
      {theme === "dark" ? <SunIcon size={18} /> : <MoonIcon size={18} />}
    </IconButton>
  );
}
