"use client";

import { useEffect, useSyncExternalStore } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";

// Who has JellyFlow open right now, on the dashboard or on a board: one presence channel for the
// whole app. Only uids travel on it; names and pictures come from the server, and only for people
// who share a board with you. A tab that stays hidden for a minute counts as away.

const AWAY_AFTER_MS = 60_000;
const LEAVE_AFTER_MS = 4_000; // dashboard -> board unmounts one page before the next mounts: don't blink offline
const NOBODY = new Set<string>();

let channel: RealtimeChannel | null = null;
let myUid = "";
let users = 0;
let online: Set<string> = NOBODY;
let leaveTimer: ReturnType<typeof setTimeout> | undefined;
let awayTimer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

const emit = () => listeners.forEach((l) => l());
const track = () => { channel?.track({ uid: myUid }); };

function onVisibility() {
  clearTimeout(awayTimer);
  if (document.visibilityState === "visible") track();
  else awayTimer = setTimeout(() => { channel?.untrack(); }, AWAY_AFTER_MS);
}

function open(uid: string) {
  const supabase = createClient();
  myUid = uid;
  const ch = supabase.channel("online", { config: { presence: { key: uid } } });
  ch.on("presence", { event: "sync" }, () => {
    online = new Set(Object.keys(ch.presenceState()));
    emit();
  });
  ch.subscribe((status) => { if (status === "SUBSCRIBED" && document.visibilityState === "visible") track(); });
  document.addEventListener("visibilitychange", onVisibility);
  channel = ch;
}

function close() {
  document.removeEventListener("visibilitychange", onVisibility);
  clearTimeout(awayTimer);
  if (channel) createClient().removeChannel(channel);
  channel = null;
  online = NOBODY;
  emit();
}

function join(uid: string) {
  clearTimeout(leaveTimer);
  if (channel && myUid !== uid) close(); // signed in as someone else in this tab
  if (!channel) open(uid);
  users++;
  return () => {
    users--;
    if (users === 0) leaveTimer = setTimeout(close, LEAVE_AFTER_MS);
  };
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

/** Marks this user online while the calling page is open, and returns the uids online now. */
export function useOnline(uid: string): Set<string> {
  useEffect(() => join(uid), [uid]);
  return useSyncExternalStore(subscribe, () => online, () => NOBODY);
}
