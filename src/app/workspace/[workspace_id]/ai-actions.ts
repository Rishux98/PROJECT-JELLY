"use server";

import type { CanvasObject, Point, Rect } from "@/lib/canvas";
import { requireUser } from "@/lib/auth";
import { layoutFlow, MAX_NODES, parseFlowSpec } from "@/lib/ai/flow";
import { AiError, chat, providers, type ProviderId, type Receipt } from "@/lib/ai/llm";
import { addUsage, getUsage, overCap, type Usage } from "@/lib/ai/usage";
import { getWorkspaceAccess } from "@/lib/workspaces";

const SYSTEM = `You turn a description of a process into a flowchart for a whiteboard.
Reply with ONE JSON object and nothing else, in exactly this shape:
{"title": string, "language": "en" | "hi", "summary": string,
 "nodes": [{"id": "n1", "label": string, "kind": "start" | "end" | "process" | "decision" | "io" | "data" | "note"}],
 "edges": [{"from": "n1", "to": "n2", "label": string (optional)}]}
Rules:
- Exactly one "start" node first, and at least one "end" node.
- "process" = an action. "decision" = a yes/no question; give it two outgoing edges labelled e.g. "Yes" and "No".
- "io" = user input or output (forms, screens, messages). "data" = a database, file or store. "note" = a side remark.
- Labels are short: at most 6 words. Use 4 to ${Math.min(25, MAX_NODES)} nodes. Every node is connected.
- Loops are allowed (e.g. "No" goes back to an earlier step).
- Write the labels, title and summary in the language the user wrote in. Hindi or Hinglish -> language "hi", labels in Devanagari.
- "summary": 2 or 3 plain sentences describing the flow, written to be read aloud.`;

export type AiStatus = {
  providers: { id: ProviderId; label: string; model: string }[];
  voice: boolean;
  usage: Usage;
};

export async function getAiStatus(): Promise<AiStatus> {
  const { uid } = await requireUser();
  return {
    providers: providers().map(({ id, label, model }) => ({ id, label, model })),
    voice: !!process.env.GNANI_API_KEY,
    usage: await getUsage(uid),
  };
}

export type DrawResult =
  | { ok: true; objects: CanvasObject[]; bounds: Rect; title: string; summary: string; language: "hi" | "en";
      provider: ProviderId; model: string; costUsd: number; estimated: boolean; receipt: Receipt | null; usage: Usage }
  | { ok: false; error: string; usage?: Usage };

export async function drawFlow(workspaceId: string, prompt: string, origin: Point, provider?: ProviderId): Promise<DrawResult> {
  const { uid } = await requireUser();
  const access = await getWorkspaceAccess(String(workspaceId), uid);
  if (!access?.canEdit) return { ok: false, error: "You can't edit this project." };

  const text = String(prompt ?? "").trim().slice(0, 2000);
  if (text.length < 3) return { ok: false, error: "Describe the process you want drawn." };
  const at = { x: Number(origin?.x) || 0, y: Number(origin?.y) || 0 };

  let usage = await getUsage(uid);
  if (overCap(usage)) return { ok: false, usage, error: `Today's AI limit is used up ($${usage.capUsd.toFixed(2)} or ${usage.requestCap} drawings). It resets at 00:00 UTC.` };

  const messages = [{ role: "system" as const, content: SYSTEM }, { role: "user" as const, content: text }];
  try {
    let res = await chat(messages, { provider, customerId: uid });
    let cost = res.costUsd, tokens = res.tokens.input + res.tokens.output;
    let spec;
    try {
      spec = parseFlowSpec(res.text);
    } catch {
      // One repair attempt: show the model its reply and ask for the JSON alone.
      const retry = await chat([...messages, { role: "assistant", content: res.text.slice(0, 4000) },
        { role: "user", content: "That was not valid JSON in the required shape. Reply with the JSON object only." }], { provider, customerId: uid });
      cost += retry.costUsd;
      tokens += retry.tokens.input + retry.tokens.output;
      res = { ...retry, costUsd: cost };
      spec = parseFlowSpec(retry.text);
    } finally {
      usage = await addUsage(uid, cost, tokens);
    }
    const { objects, bounds } = layoutFlow(spec, at);
    return {
      ok: true, objects, bounds, title: spec.title, summary: spec.summary, language: spec.language,
      provider: res.provider, model: res.model, costUsd: cost, estimated: res.estimated, receipt: res.receipt, usage,
    };
  } catch (e) {
    console.error("[ai] drawFlow failed:", e instanceof Error ? e.message : e);
    // Only our own errors are safe to show as-is; anything else may carry internals.
    const error = e instanceof AiError ? e.message
      : e instanceof SyntaxError || (e instanceof Error && /diagram/.test(e.message)) ? "The model's reply was not a usable diagram. Try again or rephrase."
      : "Something went wrong while drawing. Try again.";
    return { ok: false, usage, error };
  }
}
