import "server-only";
import { db } from "@/lib/supabase/server";

// Per-user daily AI spend, so the copilot can show a meter and stop at a cap before calling a model.
// Stored in public.ai_usage (supabase/schema.sql). Until that table exists the tally lives in
// server memory, so the cap still holds but resets on restart.

export type Usage = { spentUsd: number; requests: number; capUsd: number; requestCap: number; persisted: boolean };

const limit = (name: string, fallback: number) => {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? v : fallback;
};
export const caps = () => ({ capUsd: limit("AI_DAILY_CAP_USD", 0.25), requestCap: Math.floor(limit("AI_DAILY_REQUEST_CAP", 40)) });

const today = () => new Date().toISOString().slice(0, 10); // UTC day, same reset time as Prune's Shield
const memory = new Map<string, { spent: number; requests: number }>();
let warned = false;
const missingTable = (e: { code?: string; message?: string } | null) =>
  !!e && (e.code === "PGRST205" || e.code === "42P01" || /ai_usage/.test(e.message ?? ""));
function fallback(e: { message?: string }) {
  if (!warned) console.warn(`[ai] ai_usage table not available (${e.message}); keeping usage in memory. Re-run supabase/schema.sql.`);
  warned = true;
}

export async function getUsage(uid: string): Promise<Usage> {
  const day = today();
  const { data, error } = await db().from("ai_usage").select("spent_usd, requests").eq("uid", uid).eq("day", day).maybeSingle();
  if (error && !missingTable(error)) throw new Error(error.message);
  if (error) {
    fallback(error);
    const m = memory.get(`${uid}:${day}`);
    return { spentUsd: m?.spent ?? 0, requests: m?.requests ?? 0, ...caps(), persisted: false };
  }
  return { spentUsd: Number(data?.spent_usd ?? 0), requests: data?.requests ?? 0, ...caps(), persisted: true };
}

export async function addUsage(uid: string, costUsd: number, tokens: number): Promise<Usage> {
  const day = today();
  const { data, error } = await db().rpc("add_ai_usage", { p_uid: uid, p_day: day, p_cost: costUsd, p_tokens: tokens });
  if (error && !missingTable(error) && error.code !== "PGRST202") throw new Error(error.message);
  if (error) {
    fallback(error);
    const k = `${uid}:${day}`;
    const m = memory.get(k) ?? { spent: 0, requests: 0 };
    memory.set(k, { spent: m.spent + costUsd, requests: m.requests + 1 });
    return getUsage(uid);
  }
  const row = (Array.isArray(data) ? data[0] : data) as { spent_usd: number; requests: number } | null;
  return { spentUsd: Number(row?.spent_usd ?? 0), requests: row?.requests ?? 0, ...caps(), persisted: true };
}

export const overCap = (u: Usage) => u.spentUsd >= u.capUsd || u.requests >= u.requestCap;
