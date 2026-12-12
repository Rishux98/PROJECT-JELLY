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

const RECEIPT_KEYS = [
  "cost_with_prune_usd", "cost_without_prune_usd", "cost_saved_usd", "tokens_saved", "cache_hit", "cache_type",
  "provider", "original_model", "routed_model", "optimizations_applied", "pipeline_savings_percent", "customer_id",
];

export class AiError extends Error {
  readonly code: "not_configured" | "spend_cap" | "upstream";
  constructor(message: string, code: AiError["code"] = "upstream") { super(message); this.code = code; }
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

  // OpenAI shape (choices/usage), or Gemini's own shape (candidates/usageMetadata), which Prune
  // passes through unchanged when the upstream is Gemini.
  const choice = (body?.choices as { message?: { content?: string } }[] | undefined)?.[0];
  const parts = (body?.candidates as { content?: { parts?: { text?: string; thought?: boolean }[] } }[] | undefined)?.[0]?.content?.parts;
  const text = choice?.message?.content ?? parts?.filter((x) => !x.thought).map((x) => x.text ?? "").join("") ?? "";
  const usage = (body?.usage ?? {}) as { prompt_tokens?: number; completion_tokens?: number };
  const gemini = (body?.usageMetadata ?? {}) as { promptTokenCount?: number; candidatesTokenCount?: number };
  const tokens = { input: usage.prompt_tokens ?? gemini.promptTokenCount ?? 0, output: usage.completion_tokens ?? gemini.candidatesTokenCount ?? 0 };

  let receipt: Receipt | null = null;
  const meta = body?.prune_metadata as Record<string, unknown> | undefined;
  if (p.id === "prune" && meta && typeof meta === "object") {
    receipt = {
      costUsd: num(meta.cost_with_prune_usd),
      costWithoutPruneUsd: num(meta.cost_without_prune_usd),
      cacheHit: typeof meta.cache_hit === "boolean" ? meta.cache_hit : null,
      signed: typeof (meta.receipt_signature ?? res.headers.get("x-prune-receipt-signature")) === "string",
      signingKeyId: typeof meta.receipt_signing_key_id === "string" ? meta.receipt_signing_key_id : null,
      routedModel: res.headers.get("x-prune-served-model") ?? (typeof meta.receipt_model === "string" ? meta.receipt_model : null),
      // The signed receipt fields plus the cost and optimisation summary (the full metadata has ~150 keys).
      raw: Object.fromEntries(Object.entries(meta).filter(([k]) =>
        k.startsWith("receipt_") || RECEIPT_KEYS.includes(k))),
    };
  }

  // Featherless bills a flat plan, so per-call cost is an estimate from tokens at the configured rate.
  const estimate = (tokens.input * price("AI_PRICE_INPUT_PER_MTOK", 0.15) + tokens.output * price("AI_PRICE_OUTPUT_PER_MTOK", 0.6)) / 1e6;
  const reported = receipt?.costUsd;
  return {
    text, provider: p.id, model: receipt?.routedModel || (body?.model as string) || (body?.modelVersion as string) || p.model, tokens,
    costUsd: reported ?? estimate, estimated: reported == null, receipt,
  };
}
