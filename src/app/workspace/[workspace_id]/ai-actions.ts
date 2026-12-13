"use server";

import type { CanvasObject, Point, Rect } from "@/lib/canvas";
import { requireUser } from "@/lib/auth";
import { applyEdits, describeBoard, parseEditSpec } from "@/lib/ai/edit";
import { layoutFlow, parseFlowSpec } from "@/lib/ai/flow";
import { DRAW, EDIT, EXPLAIN, REPO } from "@/lib/ai/prompts";
import { attachPaths, parseRepoRef, repoMessage } from "@/lib/ai/repo";
import { AiError, chat, providers, type ProviderId, type Receipt } from "@/lib/ai/llm";
import { addUsage, getUsage, overCap, type Usage } from "@/lib/ai/usage";
import { fetchRepo, RepoError } from "@/lib/github";
import { db } from "@/lib/supabase/server";
import { getWorkspaceAccess } from "@/lib/workspaces";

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

type Meta = { provider: ProviderId; model: string; costUsd: number; estimated: boolean; receipt: Receipt | null; usage: Usage };
type Failure = { ok: false; error: string; usage?: Usage };
type Lang = "hi" | "en";

export type DrawResult = ({ ok: true; objects: CanvasObject[]; bounds: Rect; title: string; summary: string; language: Lang } & Meta) | Failure;
export type BoardEditResult = ({ ok: true; upsert: CanvasObject[]; remove: string[]; bounds: Rect | null; summary: string; language: Lang } & Meta) | Failure;
export type ExplainResult = ({ ok: true; summary: string; language: Lang } & Meta) | Failure;

// The daily cap is checked before any model call, the reply gets one repair attempt if it doesn't
// parse, and what was spent is recorded either way.
async function ask<T>(uid: string, system: string, text: string, provider: ProviderId | undefined, parse: (reply: string) => T):
  Promise<({ ok: true; value: T } & Meta) | Failure> {
  let usage = await getUsage(uid);
  if (overCap(usage)) return { ok: false, usage, error: `Today's AI limit is used up ($${usage.capUsd.toFixed(2)} or ${usage.requestCap} requests). It resets at 00:00 UTC.` };

  const messages = [{ role: "system" as const, content: system }, { role: "user" as const, content: text }];
  try {
    let res = await chat(messages, { provider, customerId: uid });
    let cost = res.costUsd, tokens = res.tokens.input + res.tokens.output;
    let value: T;
    try {
      value = parse(res.text);
    } catch {
      // One repair attempt: show the model its reply and ask again.
      const retry = await chat([...messages, { role: "assistant", content: res.text.slice(0, 4000) },
        { role: "user", content: "That reply was not in the required format. Reply again, following the instructions exactly." }], { provider, customerId: uid });
      cost += retry.costUsd;
      tokens += retry.tokens.input + retry.tokens.output;
      res = { ...retry, costUsd: cost };
      value = parse(retry.text);
    } finally {
      usage = await addUsage(uid, cost, tokens);
    }
    return { ok: true, value, provider: res.provider, model: res.model, costUsd: cost, estimated: res.estimated, receipt: res.receipt, usage };
  } catch (e) {
    console.error("[ai] request failed:", e instanceof Error ? e.message : e);
    // Only our own errors are safe to show as-is; anything else may carry internals.
    const error = e instanceof AiError ? e.message
      : e instanceof SyntaxError || (e instanceof Error && /diagram/.test(e.message)) ? "The model's reply was not usable. Try again or rephrase."
      : "Something went wrong. Try again.";
    return { ok: false, usage, error };
  }
}

const request = (prompt: string) => String(prompt ?? "").trim().slice(0, 2000);

async function boardObjects(workspaceId: string): Promise<CanvasObject[]> {
  const { data, error } = await db().from("canvas_objects").select("object").eq("workspace_id", workspaceId);
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => r.object as CanvasObject);
}

export async function drawFlow(workspaceId: string, prompt: string, origin: Point, provider?: ProviderId): Promise<DrawResult> {
  const { uid } = await requireUser();
  const access = await getWorkspaceAccess(String(workspaceId), uid);
  if (!access?.canEdit) return { ok: false, error: "You can't edit this project." };
  const text = request(prompt);
  if (text.length < 3) return { ok: false, error: "Describe the process you want drawn." };
  const at = { x: Number(origin?.x) || 0, y: Number(origin?.y) || 0 };

  const r = await ask(uid, DRAW, text, provider, (reply) => { const spec = parseFlowSpec(reply); return { spec, ...layoutFlow(spec, at) }; });
  if (!r.ok) return r;
  const { value: { spec, objects, bounds }, ...meta } = r;
  return { ...meta, objects, bounds, title: spec.title, summary: spec.summary, language: spec.language };
}

// A public GitHub repository drawn as a flowchart of how it works (see REPO in prompts.ts).
export async function drawRepo(workspaceId: string, repo: string, focus: string, origin: Point, provider?: ProviderId): Promise<DrawResult> {
  const { uid } = await requireUser();
  const access = await getWorkspaceAccess(String(workspaceId), uid);
  if (!access?.canEdit) return { ok: false, error: "You can't edit this project." };
  const ref = parseRepoRef(String(repo ?? ""));
  if (!ref) return { ok: false, error: "Paste a GitHub repository link, like github.com/owner/name." };
  const at = { x: Number(origin?.x) || 0, y: Number(origin?.y) || 0 };

  let digest;
  try {
    digest = await fetchRepo(ref);
  } catch (e) {
    console.error("[ai] reading the repository failed:", e instanceof Error ? e.message : e);
    return { ok: false, error: e instanceof RepoError ? e.message : "Could not read the repository from GitHub. Try again." };
  }
  const r = await ask(uid, REPO, repoMessage(digest, request(focus)), provider, (reply) => {
    const spec = attachPaths(parseFlowSpec(reply), reply, digest.entries);
    return { spec, ...layoutFlow(spec, at) };
  });
  if (!r.ok) return r;
  const { value: { spec, objects, bounds }, ...meta } = r;
  return { ...meta, objects, bounds, title: spec.title === "Flowchart" ? digest.name : spec.title, summary: spec.summary, language: spec.language };
}

// "Add an OTP step after login": the board is read here, not sent by the browser, so the model only
// ever sees (and the result only ever touches) a board this user may edit.
export async function editBoard(workspaceId: string, prompt: string, provider?: ProviderId): Promise<BoardEditResult> {
  const { uid } = await requireUser();
  const id = String(workspaceId);
  const access = await getWorkspaceAccess(id, uid);
  if (!access?.canEdit) return { ok: false, error: "You can't edit this project." };
  const text = request(prompt);
  if (text.length < 3) return { ok: false, error: "Say what to change on the board." };

  const objects = await boardObjects(id);
  const { graph, ids } = describeBoard(objects);
  if (!graph.shapes.length) return { ok: false, error: "The board is empty. Draw something first, then ask for changes." };

  const r = await ask(uid, EDIT, `Board:\n${JSON.stringify(graph)}\n\nChange request:\n${text}`, provider,
    (reply) => { const spec = parseEditSpec(reply); return { spec, ...applyEdits(objects, spec, ids) }; });
  if (!r.ok) return r;
  const { value: { spec, upsert, remove, bounds }, ...meta } = r;
  if (!upsert.length && !remove.length)
    return { ok: false, usage: meta.usage, error: "The copilot found nothing to change. Try naming the steps you mean." };
  return { ...meta, upsert, remove, bounds, summary: spec.summary || "Board updated.", language: spec.language };
}

// A spoken walkthrough of the board. Viewers may ask too: it reads the board and changes nothing.
export async function explainBoard(workspaceId: string, provider?: ProviderId): Promise<ExplainResult> {
  const { uid } = await requireUser();
  const id = String(workspaceId);
  if (!(await getWorkspaceAccess(id, uid))) return { ok: false, error: "Project not found." };
  const { graph } = describeBoard(await boardObjects(id));
  if (!graph.shapes.length) return { ok: false, error: "The board is empty, so there's nothing to explain yet." };

  // The language is decided here, from the labels: left to the model, it answered in Hindi for English boards.
  const labels = graph.shapes.map((s) => s.label).join(" ");
  const language: Lang = (labels.match(/[\u0900-\u097F]/g) ?? []).length > (labels.match(/[A-Za-z]/g) ?? []).length ? "hi" : "en";
  const write = language === "hi" ? "Write only in Hindi, in Devanagari." : "Write only in English.";
  const r = await ask(uid, `${EXPLAIN}\n${write}`, JSON.stringify(graph), provider, (reply) => {
    // Plain text for the speech engine: drop markdown marks; Gnani reads at most ~2,000 characters.
    const text = reply.replace(/[*#_`>]/g, "").replace(/\s+/g, " ").trim().slice(0, 1000);
    if (!text) throw new Error("The model returned no explanation of the diagram.");
    return text;
  });
  if (!r.ok) return r;
  const { value, ...meta } = r;
  return { ...meta, summary: value, language };
}
