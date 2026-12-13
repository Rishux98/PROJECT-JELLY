"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import type { Point } from "@/lib/canvas";
import { StatusAvatar } from "@/app/Avatar";

// Live cursors, presence and cursor chat on the board's realtime channel ("canvas:<id>").
// Cursors are broadcast in world coordinates, so they line up whatever each person's zoom and
// pan. Nothing here is saved. The store lives outside React state so a moving cursor re-renders
// only the cursor layer, not the whole canvas.

export type Me = { uid: string; name: string; avatar: string };
export type Peer = Me & { key: string; color: string };
type Cursor = { x: number; y: number; chat: string };
type CursorMsg = { key: string; x: number | null; y?: number; chat?: string };
type State = { peers: Peer[]; cursors: Record<string, Cursor>; me: Point | null; chat: { text: string; open: boolean } | null };

const COLORS = ["#EF4444", "#F59E0B", "#10B981", "#3B82F6", "#EC4899", "#14B8A6", "#F97316", "#6366F1"];
const SEND_EVERY_MS = 50; // ~20 updates a second while moving, well inside Realtime's limits
const CHAT_LINGER_MS = 4000;
const CHAT_MAX = 80;

/** A stable colour per person, the same in every browser. */
export const colorFor = (uid: string) => COLORS[[...uid].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % COLORS.length];

export type Live = ReturnType<typeof createLive>;

export function createLive(me: Me) {
  const key = `${me.uid}:${Math.random().toString(36).slice(2, 8)}`; // one per tab
  let state: State = { peers: [], cursors: {}, me: null, chat: null };
  const listeners = new Set<() => void>();
  const set = (patch: Partial<State>) => {
    state = { ...state, ...patch };
    listeners.forEach((l) => l());
  };

  let channel: RealtimeChannel | null = null;
  let ready = false, lastSent = 0;
  let trailing: ReturnType<typeof setTimeout> | undefined, fade: ReturnType<typeof setTimeout> | undefined;

  const flush = () => {
    trailing = undefined;
    lastSent = Date.now();
    const msg: CursorMsg = state.me ? { key, x: state.me.x, y: state.me.y, chat: state.chat?.text ?? "" } : { key, x: null };
    if (ready) channel?.send({ type: "broadcast", event: "cursor", payload: msg });
  };
  // Throttle with a trailing send, so the last position always goes out.
  const send = () => {
    if (trailing) return;
    const wait = SEND_EVERY_MS - (Date.now() - lastSent);
    if (wait <= 0) flush();
    else trailing = setTimeout(flush, wait);
  };
  const endChat = () => { clearTimeout(fade); set({ chat: null }); send(); };

  return {
    key,
    subscribe: (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; },
    get: () => state,

    /** Register listeners on the board's channel. Call before channel.subscribe(). */
    attach(ch: RealtimeChannel) {
      channel = ch;
      ch.on("broadcast", { event: "cursor" }, ({ payload }) => {
        const m = payload as CursorMsg;
        if (typeof m?.key !== "string" || m.key === key) return;
        const rest = { ...state.cursors };
        delete rest[m.key];
        if (typeof m.x !== "number" || typeof m.y !== "number" || !isFinite(m.x) || !isFinite(m.y)) set({ cursors: rest });
        else set({ cursors: { ...rest, [m.key]: { x: m.x, y: m.y, chat: String(m.chat ?? "").slice(0, CHAT_MAX) } } });
      });
      ch.on("presence", { event: "sync" }, () => {
        // Payloads come from other browsers: keep only well-formed strings, and derive the colour here.
        const peers = Object.entries(ch.presenceState<Partial<Me>>()).flatMap(([k, metas]) => {
          const p = metas[0];
          if (typeof p?.uid !== "string") return [];
          return [{ key: k, uid: p.uid, name: String(p.name ?? "Someone").slice(0, 40), avatar: String(p.avatar ?? ""), color: colorFor(p.uid) }];
        });
        const keys = new Set(peers.map((p) => p.key));
        set({ peers, cursors: Object.fromEntries(Object.entries(state.cursors).filter(([k]) => keys.has(k))) });
      });
    },
    /** Channel joined: announce ourselves. */
    joined() {
      ready = true;
      channel?.track({ uid: me.uid, name: me.name, avatar: me.avatar });
      send();
    },
    detach() {
      ready = false;
      channel = null;
      clearTimeout(trailing);
      trailing = undefined;
      set({ peers: [], cursors: {} });
    },

    /** Our pointer in world coordinates, or null when it leaves the canvas. */
    move(p: Point | null) {
      if (!p && state.chat?.open) return; // keep the chat box where it is while typing
      set({ me: p });
      send();
    },
    openChat() {
      if (!state.me) return;
      clearTimeout(fade);
      set({ chat: { text: "", open: true } });
    },
    typeChat(text: string) {
      set({ chat: { text: text.slice(0, CHAT_MAX), open: true } });
      send();
    },
    /** Enter keeps the message up a few seconds; Escape (keep = false) clears it now. */
    closeChat(keep: boolean) {
      if (!keep || !state.chat?.text.trim()) return endChat();
      set({ chat: { ...state.chat, open: false } });
      fade = setTimeout(endChat, CHAT_LINGER_MS);
    },
  };
}

const useLive = (live: Live) => useSyncExternalStore(live.subscribe, live.get, live.get);

function Pointer({ color }: { color: string }) {
  return (
    <svg width="18" height="20" viewBox="0 0 18 20" className="drop-shadow" aria-hidden>
      <path d="M1 1 L1 16 L5.5 12 L8.5 19 L11 18 L8 11 L14 11 Z" fill={color} stroke="white" strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}

function Bubble({ color, children }: { color: string; children: React.ReactNode }) {
  return <div className="mt-0.5 ml-4 w-max max-w-64 rounded-2xl rounded-tl-sm px-3 py-1.5 text-sm break-words text-white shadow" style={{ background: color }}>{children}</div>;
}

/** Everyone else's cursor with a name label and chat bubble, plus our own chat box. */
export function LiveCursors({ live, view, me }: { live: Live; view: { x: number; y: number; scale: number }; me: Me }) {
  const s = useLive(live);
  const peers = new Map(s.peers.map((p) => [p.key, p]));
  const at = (p: Point) => `translate(${p.x * view.scale + view.x}px, ${p.y * view.scale + view.y}px)`;
  const myColor = colorFor(me.uid);

  return (
    <div className="pointer-events-none absolute inset-0 z-[5] overflow-hidden">
      {Object.entries(s.cursors).map(([k, c]) => {
        const p = peers.get(k);
        if (!p) return null;
        return (
          <div key={k} className="absolute top-0 left-0 transition-transform duration-75 ease-linear" style={{ transform: at(c) }}>
            <Pointer color={p.color} />
            {c.chat
              ? <Bubble color={p.color}><span className="block text-[10px] font-semibold opacity-80">{p.name}</span>{c.chat}</Bubble>
              : <div className="mt-0.5 ml-4 w-max rounded-full px-2 py-0.5 text-xs font-medium text-white shadow" style={{ background: p.color }}>{p.name}</div>}
          </div>
        );
      })}

      {s.chat && s.me && (
        <div className="absolute top-0 left-0" style={{ transform: at(s.me) }}>
          <div className="h-5" />
          <Bubble color={myColor}>
            {s.chat.open ? (
              <input autoFocus className="pointer-events-auto w-52 bg-transparent text-white outline-none placeholder:text-white/70"
                placeholder="Say something…" maxLength={CHAT_MAX} value={s.chat.text} aria-label="Cursor chat"
                onChange={(e) => live.typeChat(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") live.closeChat(true);
                  else if (e.key === "Escape") live.closeChat(false);
                  e.stopPropagation();
                }}
                onBlur={() => live.closeChat(true)} />
            ) : s.chat.text}
          </Bubble>
        </div>
      )}
    </div>
  );
}

export type TeamMember = { uid: string; name: string; avatar: string; role: "owner" | "editor" | "viewer" };

/**
 * The board's team in the top bar: everyone it's shared with, a green dot on whoever has JellyFlow
 * open (dashboard or a board), and a cursor-coloured ring on those on this board now. One avatar
 * per person, even with several tabs open. Someone on the board who isn't in the list yet has just
 * joined by link or code: onNewcomer reloads the list from the server.
 */
export function TeamBar({ live, me, team, online, onNewcomer }: {
  live: Live; me: Me; team: TeamMember[]; online: Set<string>; onNewcomer: () => void;
}) {
  const s = useLive(live);
  const here = new Map(s.peers.filter((p) => p.uid !== me.uid).map((p) => [p.uid, p]));
  const known = new Set(team.map((t) => t.uid));
  const newcomer = [...here.keys()].find((uid) => !known.has(uid));
  const asked = useRef(new Set<string>());
  useEffect(() => {
    if (newcomer && !asked.current.has(newcomer)) { asked.current.add(newcomer); onNewcomer(); }
  }, [newcomer, onNewcomer]);

  const people = [
    ...team.filter((t) => t.uid !== me.uid),
    ...[...here.values()].filter((p) => !known.has(p.uid)).map((p) => ({ uid: p.uid, name: p.name, avatar: p.avatar, role: "viewer" as const })),
  ].map((t) => ({ ...t, here: here.get(t.uid), on: here.has(t.uid) || online.has(t.uid) }))
    .sort((a, b) => Number(!!b.here) - Number(!!a.here) || Number(b.on) - Number(a.on));
  if (!people.length) return null;
  const shown = people.slice(0, 5);
  const onCount = people.filter((p) => p.on).length;
  return (
    <div className="flex items-center" role="group" aria-label={`Team: ${onCount} of ${people.length} online`}>
      {shown.map((p) => (
        <StatusAvatar key={p.uid} name={p.name} src={p.here?.avatar || p.avatar} size={26} color={p.here?.color} online={p.on}
          where={p.here ? "on this board" : "online"} className="-ml-1.5 first:ml-0" />
      ))}
      {people.length > shown.length && (
        <span title={people.slice(shown.length).map((p) => `${p.name}: ${p.on ? "online" : "offline"}`).join("\n")}
          className="-ml-1.5 flex h-[30px] w-[30px] items-center justify-center rounded-full border-2 border-tab bg-neutral-200 text-xs font-medium">
          +{people.length - shown.length}
        </span>
      )}
    </div>
  );
}
