import "server-only";

// OpenAI-compatible chat completions through Prune (gateway with spend caps and signed receipts)
// or Featherless (open-weight models). Both speak the same /v1/chat/completions dialect.

export type ProviderId = "prune" | "featherless";
type Provider = { id: ProviderId; label: string; baseUrl: string; key: string; model: string };

export function providers(): Provider[] {
  const list: Provider[] = [];
  if (process.env.PRUNE_API_KEY)
    list.push({ id: "prune", label: "Prune", baseUrl: "https://api.withprune.com/v1", key: process.env.PRUNE_API_KEY, model: process.env.PRUNE_MODEL || "gpt-4o-mini" });
  if (process.env.FEATHERLESS_API_KEY)
    list.push({ id: "featherless", label: "Featherless", baseUrl: "https://api.featherless.ai/v1", key: process.env.FEATHERLESS_API_KEY, model: process.env.FEATHERLESS_MODEL || "Qwen/Qwen2.5-14B-Instruct" });
  return list;
}

// What a request cost, plus Prune's signed receipt when the call went through Prune.
export type Receipt = {
  costUsd: number | null; // as reported by Prune
  costWithoutPruneUsd: number | null;
  cacheHit: boolean | null;
  signed: boolean;
  signingKeyId: string | null;
  routedModel: string | null;
  raw: Record<string, unknown>;
};
export type ChatResult = {
  text: string;
  provider: ProviderId;
  model: string;
  tokens: { input: number; output: number };
  costUsd: number; // Prune's figure when present, otherwise estimated from tokens
  estimated: boolean;
  receipt: Receipt | null;
};

export class AiError extends Error {
  constructor(message: string, readonly code: "not_configured" | "spend_cap" | "upstream" = "upstream") { super(message); }
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const price = (name: string, fallback: number) => {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v >= 0 ? v : fallback;
};

type Message = { role: "system" | "user" | "assistant"; content: string };

export async function chat(messages: Message[], opts: { provider?: ProviderId; customerId: string; maxTokens?: number }): Promise<ChatResult> {
  const all = providers();
  if (!all.length) throw new AiError("No AI provider is set up. Add PRUNE_API_KEY or FEATHERLESS_API_KEY to .env.local and restart the server.", "not_configured");
  const p = all.find((x) => x.id === opts.provider) ?? all[0];

  const res = await fetch(`${p.baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${p.key}`,
      // Prune attributes cost per end customer, which also lets a per-user budget apply in Shield.
      ...(p.id === "prune" ? { "X-Prune-Customer-Id": opts.customerId } : {}),
    },
    body: JSON.stringify({ model: p.model, messages, temperature: 0.2, max_tokens: opts.maxTokens ?? 1800 }),
    signal: AbortSignal.timeout(90_000),
  }).catch((e: unknown) => {
    throw new AiError(`${p.label} did not answer: ${e instanceof Error ? e.message : "network error"}`);
  });

  const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (!res.ok) {
    if (res.headers.get("x-prune-shield-code") === "spend_cap" || body?.code === "spend_cap")
      throw new AiError("Prune's daily spend cap for this key is used up. It resets at 00:00 UTC.", "spend_cap");
    const detail = (body?.error as { message?: string })?.message ?? (body?.message as string) ?? (typeof body?.error === "string" ? body.error : "");
    throw new AiError(`${p.label} error ${res.status}${detail ? `: ${detail}` : ""}`);
  }

  const choice = (body?.choices as { message?: { content?: string } }[] | undefined)?.[0];
  const text = choice?.message?.content ?? "";
  const usage = (body?.usage ?? {}) as { prompt_tokens?: number; completion_tokens?: number };
  const tokens = { input: usage.prompt_tokens ?? 0, output: usage.completion_tokens ?? 0 };

  let receipt: Receipt | null = null;
  const meta = body?.prune_metadata as Record<string, unknown> | undefined;
  if (p.id === "prune" && meta && typeof meta === "object") {
    receipt = {
      costUsd: num(meta.cost_with_prune_usd),
      costWithoutPruneUsd: num(meta.cost_without_prune_usd),
      cacheHit: typeof meta.cache_hit === "boolean" ? meta.cache_hit : null,
      signed: typeof (meta.receipt_signature ?? body?.receipt_signature) === "string",
      signingKeyId: String(meta.receipt_signing_key_id ?? body?.receipt_signing_key_id ?? "") || null,
      routedModel: res.headers.get("x-prune-routed-model"),
      raw: meta,
    };
  }

  // Featherless bills a flat plan, so per-call cost is an estimate from tokens at the configured rate.
  const estimate = (tokens.input * price("AI_PRICE_INPUT_PER_MTOK", 0.15) + tokens.output * price("AI_PRICE_OUTPUT_PER_MTOK", 0.6)) / 1e6;
  const reported = receipt?.costUsd;
  return {
    text, provider: p.id, model: (body?.model as string) || p.model, tokens,
    costUsd: reported ?? estimate, estimated: reported == null, receipt,
  };
}
