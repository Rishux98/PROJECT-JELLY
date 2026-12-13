"use client";

import { useEffect, useId, useState, useSyncExternalStore } from "react";
import { CheckIcon, JellyIcon, MicIcon, UsersIcon } from "@/app/icons";

// Sign-in side panel: a looping demo of JellyFlow. A process is typed (every other loop it is
// spoken in Hindi), the AI copilot draws it, then a teammate adds a note. The three steps below
// light up in step with it. With reduced motion the finished board is shown, still.

const SCRIPT = {
  en: {
    spoken: false,
    prompt: "Signup with an email code, resend it if the code is wrong",
    nodes: ["Start", "Enter email", "Send code", "Code correct?", "Account ready"],
    yes: "Yes", no: "No", note: ["Add an SMS", "option too?"],
  },
  hi: {
    spoken: true,
    prompt: "ईमेल कोड से साइनअप, कोड गलत हो तो दोबारा भेजें",
    nodes: ["शुरू", "ईमेल डालें", "कोड भेजें", "कोड सही है?", "खाता तैयार"],
    yes: "हाँ", no: "नहीं", note: ["SMS का विकल्प", "भी जोड़ें?"],
  },
};
type Script = (typeof SCRIPT)["en"];

// Timeline of one loop, in ms.
const CYCLE = 11000;
const INPUT = [500, 2600];              // typing, or speaking
const DRAW = 2900;                      // "Draw" pressed: the copilot works
const SHAPES = 3300, STAGGER = 300;     // shapes and lines pop in one after another
const DRAWN = SHAPES + 5 * STAGGER + 200;
const MATE = 5900, NOTE = 7100, OUT = 10300;
const STILL = 8500;                     // the frame shown with reduced motion

// The board, in a 400 × 250 view box: the copilot's layout (a spine, the "yes" branch to the
// right, the retry loop up the left side) in its colours.
const NODES = [
  { kind: "pill", x: 100, y: 12, w: 96, h: 30, fill: "#B9F5CC" },
  { kind: "rect", x: 88, y: 64, w: 120, h: 34, fill: "#B3D4FC" },
  { kind: "rect", x: 88, y: 120, w: 120, h: 34, fill: "#B3D4FC" },
  { kind: "diamond", x: 84, y: 176, w: 128, h: 64, fill: "#FAD7A0" },
  { kind: "pill", x: 260, y: 193, w: 116, h: 30, fill: "#FFC4BC" },
] as const;
const EDGES: { d: string; at: number; label?: "yes" | "no"; lx?: number; ly?: number }[] = [
  { d: "M148 42V64", at: 1 },
  { d: "M148 98V120", at: 2 },
  { d: "M148 154V176", at: 3 },
  { d: "M212 208H260", at: 4, label: "yes", lx: 236, ly: 208 },
  { d: "M84 208H54V137H88", at: 5, label: "no", lx: 54, ly: 172 },
];

// Media queries as external stores; false while rendering on the server.
const MOTION = "(prefers-reduced-motion: reduce)";
const WIDE = "(min-width: 1024px)"; // Tailwind's lg: the panel is hidden below it
const watch = (query: string) => (cb: () => void) => {
  const m = matchMedia(query);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
};
const onMotionChange = watch(MOTION), onWidthChange = watch(WIDE);
const useMedia = (query: string, subscribe: (cb: () => void) => () => void) =>
  useSyncExternalStore(subscribe, () => matchMedia(query).matches, () => false);

function useClock(running: boolean) {
  const [t, setT] = useState(0);
  useEffect(() => {
    if (!running) return;
    const start = performance.now();
    const id = setInterval(() => setT(performance.now() - start), 50);
    return () => clearInterval(id);
  }, [running]);
  return t;
}

export default function HowItWorks() {
  const reduced = useMedia(MOTION, onMotionChange);
  const shown = useMedia(WIDE, onWidthChange);
  const t = useClock(shown && !reduced); // no ticking while the panel is hidden
  const local = reduced ? STILL : t % CYCLE;
  const script = !reduced && Math.floor(t / CYCLE) % 2 ? SCRIPT.hi : SCRIPT.en;

  return (
    <div className="relative z-10 w-full max-w-[500px]">
      <p className="text-xs font-semibold tracking-[0.2em] text-violet-700 uppercase dark:text-violet-300">How JellyFlow works</p>
      <h2 className="mt-3 text-[32px] leading-tight font-bold text-neutral-900">Describe a process.<br />Get a flowchart you can edit.</h2>
      <Demo s={script} local={local} />
      <div className="mt-6"><Steps active={local < DRAW ? 0 : local < MATE ? 1 : 2} panel /></div>
    </div>
  );
}

const STEPS = [
  { icon: <MicIcon size={18} />, title: "Type it or say it", body: "Describe any process in English or Hindi, with the keyboard or the mic." },
  { icon: <JellyIcon size={22} />, title: "The AI draws the flowchart", body: "Steps, decisions and loops, laid out as shapes you can edit." },
  { icon: <UsersIcon size={18} />, title: "Build on it together", body: "Edits sync live for everyone on the board. Export as SVG or JSON." },
];

// `panel`: the version on the sign-in side panel, where the step the demo is on lights up.
export function Steps({ active, panel = false }: { active?: number; panel?: boolean }) {
  return (
    <ol className={panel ? "space-y-1" : "space-y-4"}>
      {STEPS.map((s, i) => (
        <li key={s.title} className={`flex items-start gap-3 rounded-xl transition duration-500 ${
          panel ? `p-2.5 ${active === i ? "bg-white/70 shadow-sm dark:bg-white/10 dark:shadow-none" : "opacity-60"}` : ""}`}>
          <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary ${panel ? "dark:bg-white/10 dark:text-white" : ""}`}>{s.icon}</span>
          <span>
            <span className="block text-sm font-semibold text-neutral-800">{s.title}</span>
            <span className={`block text-sm ${panel ? "text-neutral-600 dark:text-violet-200/80" : "text-neutral-500"}`}>{s.body}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

const pop = (on: boolean, origin = "center", base = "") => ({
  opacity: on ? 1 : 0,
  transform: `${base} scale(${on ? 1 : 0.8})`,
  transformBox: "fill-box" as const,
  transformOrigin: origin,
  transition: "opacity .3s ease, transform .45s cubic-bezier(.34,1.56,.64,1)",
});

function Demo({ s, local }: { s: Script; local: number }) {
  const id = useId();
  const live = (at: number) => local >= at && local < OUT;
  const shapeAt = (i: number) => SHAPES + i * STAGGER;

  // The prompt: typed a character at a time, or spoken (a moment of "Listening…", then words).
  const progress = Math.min(1, Math.max(0, (local - INPUT[0]) / (INPUT[1] - INPUT[0])));
  const words = s.prompt.split(" ");
  const text = s.spoken
    ? words.slice(0, Math.ceil((Math.max(0, progress - 0.25) / 0.75) * words.length)).join(" ")
    : s.prompt.slice(0, Math.round(progress * s.prompt.length));
  const listening = s.spoken && local >= INPUT[0] && local < INPUT[1];
  const drawing = local >= DRAW && local < DRAWN;
  const done = live(DRAWN);
  const pressed = local >= DRAW - 150 && local < DRAW + 100;

  const cursor = local < MATE ? { x: 400, y: 250, o: 0 } : local < MATE + 120 ? { x: 392, y: 244, o: 1 } : { x: 348, y: 112, o: live(MATE) ? 1 : 0 };

  return (
    // A picture of the app in the current theme: the copilot bar and the board follow it.
    <div aria-hidden="true" className="mt-7 overflow-hidden rounded-2xl bg-tab shadow-2xl ring-1 shadow-violet-950/15 ring-black/5 dark:shadow-black/40 dark:ring-white/10">
      <div className="flex items-center gap-2.5 border-b border-tab-border px-3 py-2.5">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10"><JellyIcon size={24} animated={drawing} /></span>
        <div className="flex h-11 min-w-0 flex-1 items-center rounded-lg border border-tab-border bg-scaffold px-3 text-[13px] leading-snug text-neutral-800">
          <span className="line-clamp-2 transition-opacity duration-300" style={{ opacity: local >= OUT ? 0 : 1 }}>
            {text || <span className={listening ? "text-red-500" : "text-neutral-400"}>{listening ? "Listening…" : "Describe a process…"}</span>}
            {!s.spoken && text && local < DRAW && <span className="caret font-light text-primary">|</span>}
          </span>
        </div>
        <span className={`relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition ${listening ? "border-red-500 bg-red-500 text-white" : "border-tab-border text-neutral-500"}`}>
          {listening && <span className="absolute inset-0 animate-ping rounded-full bg-red-400/50" />}
          <MicIcon size={16} className="relative" />
        </span>
        <span className={`flex h-9 shrink-0 items-center gap-1 rounded-lg px-3 text-xs font-semibold text-white transition duration-150 ${
          done ? "bg-emerald-500" : drawing || progress === 1 ? "bg-primary" : "bg-primary/50"} ${pressed ? "scale-90" : ""}`}>
          {done ? <><CheckIcon size={14} />Drawn</> : drawing ? "Drawing…" : "Draw"}
        </span>
      </div>

      <svg viewBox="0 0 400 250" className="block h-auto w-full bg-board">
        <defs>
          <pattern id={`${id}-dots`} width="16" height="16" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" style={{ fill: "var(--board-dots)" }} /></pattern>
          <marker id={`${id}-arrow`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" style={{ fill: "var(--board-ink)" }} />
          </marker>
          <filter id={`${id}-shadow`} x="-10%" y="-10%" width="130%" height="140%"><feDropShadow dx="0" dy="2" stdDeviation="2" floodOpacity="0.2" /></filter>
        </defs>
        <rect width="400" height="250" fill={`url(#${id}-dots)`} />

        {EDGES.map((e) => {
          const on = live(shapeAt(e.at)), tip = live(shapeAt(e.at) + 250);
          return (
            <g key={e.d} style={{ opacity: on ? 1 : 0, transition: "opacity .3s" }}>
              <path d={e.d} fill="none" strokeWidth="2" strokeLinejoin="round" pathLength={1} strokeDasharray="1"
                strokeDashoffset={on ? 0 : 1} markerEnd={tip ? `url(#${id}-arrow)` : undefined}
                style={{ stroke: "var(--board-ink)", transition: "stroke-dashoffset .35s ease-out" }} />
              {e.label && <Label x={e.lx!} y={e.ly!} text={e.label === "yes" ? s.yes : s.no} on={tip} />}
            </g>
          );
        })}

        {NODES.map((n, i) => (
          <g key={i} style={pop(live(shapeAt(i)))}>
            <g fill={n.fill} stroke="rgba(0,0,0,0.25)" strokeWidth="1.5">
              {n.kind === "diamond"
                ? <polygon points={`${n.x + n.w / 2},${n.y} ${n.x + n.w},${n.y + n.h / 2} ${n.x + n.w / 2},${n.y + n.h} ${n.x},${n.y + n.h / 2}`} />
                : <rect x={n.x} y={n.y} width={n.w} height={n.h} rx={n.kind === "pill" ? n.h / 2 : 6} />}
            </g>
            <text x={n.x + n.w / 2} y={n.y + n.h / 2} textAnchor="middle" dominantBaseline="central" fontSize="12" fontWeight="600" fill="#1a1a1a">
              {s.nodes[i]}
            </text>
          </g>
        ))}

        {/* A teammate's sticky note and cursor: edits from others show up live. */}
        <g style={pop(live(NOTE), "100% 100%", "rotate(-2deg)")}>
          <rect x="252" y="36" width="118" height="80" rx="4" fill="#FDE68A" filter={`url(#${id}-shadow)`} />
          <text x="264" y="62" fontSize="12.5" fontWeight="600" fill="#3f3a1e">{s.note[0]}<tspan x="264" dy="18">{s.note[1]}</tspan></text>
        </g>
        <g style={{ transform: `translate(${cursor.x}px, ${cursor.y}px)`, opacity: cursor.o, transition: "transform 1.1s cubic-bezier(.3,.7,.3,1), opacity .3s" }}>
          <path d="M0 0v16l4.5-4 3 6.5 2.6-1.2-3-6.3H13z" fill="#D946EF" stroke="#fff" strokeWidth="1.2" strokeLinejoin="round" />
          <rect x="11" y="17" width="34" height="17" rx="8.5" fill="#D946EF" />
          <text x="28" y="25.5" textAnchor="middle" dominantBaseline="central" fontSize="10.5" fontWeight="700" fill="#fff">Riya</text>
        </g>
      </svg>
    </div>
  );
}

function Label({ x, y, text, on }: { x: number; y: number; text: string; on: boolean }) {
  const w = Math.max(28, text.length * 6.5 + 14);
  return (
    <g style={{ opacity: on ? 1 : 0, transition: "opacity .3s" }}>
      <rect x={x - w / 2} y={y - 10} width={w} height={20} rx={10} fill="#fff" stroke="rgba(0,0,0,0.15)" />
      <text x={x} y={y} textAnchor="middle" dominantBaseline="central" fontSize="11" fill="#1a1a1a">{text}</text>
    </g>
  );
}
