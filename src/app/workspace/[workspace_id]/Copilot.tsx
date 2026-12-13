"use client";

import { useEffect, useRef, useState } from "react";
import type { ProviderId } from "@/lib/ai/llm";
import type { CanvasObject, Point, Rect } from "@/lib/canvas";
import { MAX_SECONDS, startRecording, type Recording } from "@/lib/voice/recorder";
import { CloseIcon, JellyIcon, MicIcon, SpeakerIcon, StopIcon } from "@/app/icons";
import { IconButton } from "@/app/ui";
import { drawFlow, getAiStatus, type AiStatus, type DrawResult } from "./ai-actions";

type Lang = "auto" | "hi" | "en";
type Phase = "idle" | "recording" | "transcribing" | "drawing" | "speaking";
type Done = Extract<DrawResult, { ok: true }>;

const EXAMPLES = [
  "Map a signup flow with email verification and a retry if the code is wrong",
  "ऑनलाइन खाना ऑर्डर करने की प्रक्रिया: मेनू देखना, ऑर्डर देना, भुगतान, डिलीवरी",
  "Bug triage: report comes in, check if it's a duplicate, set priority, assign, fix, verify",
];

const usd = (n: number) => (n < 0.01 ? `$${n.toFixed(4)}` : `$${n.toFixed(2)}`);

export default function Copilot({ workspaceId, origin, onDraw, onClose }: {
  workspaceId: string;
  origin: () => Point;
  onDraw: (objects: CanvasObject[], bounds: Rect) => void;
  onClose: () => void;
}) {
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [prompt, setPrompt] = useState("");
  const [lang, setLang] = useState<Lang>("auto");
  const [provider, setProvider] = useState<ProviderId | "">("");
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState("");
  const [result, setResult] = useState<Done | null>(null);
  const [readAloud, setReadAloud] = useState(true);
  const [seconds, setSeconds] = useState(0);
  const [level, setLevel] = useState(0);
  const rec = useRef<Recording | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    getAiStatus().then((s) => { setStatus(s); setProvider(s.providers[0]?.id ?? ""); }).catch(() => setError("Could not load AI settings."));
    return () => { rec.current?.cancel(); audio.current?.pause(); };
  }, []);

  // Recording clock and input level; stops by itself at Gnani's 30 s limit.
  useEffect(() => {
    if (phase !== "recording") return;
    const started = Date.now();
    const id = setInterval(() => {
      const s = (Date.now() - started) / 1000;
      setSeconds(s);
      setLevel(rec.current?.level() ?? 0);
      if (s >= MAX_SECONDS) void stopAndDraw();
    }, 100);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- restart only when recording starts
  }, [phase]);

  const busy = phase !== "idle" && phase !== "recording";
  const usage = result?.usage ?? status?.usage;
  const capped = !!usage && (usage.spentUsd >= usage.capUsd || usage.requests >= usage.requestCap);
  const noModel = status && !status.providers.length;

  async function draw(text: string, spoken: boolean) {
    setError("");
    setPhase("drawing");
    try {
      const res = await drawFlow(workspaceId, text, origin(), provider || undefined);
      if (res.usage) setStatus((s) => (s ? { ...s, usage: res.usage! } : s));
      if (!res.ok) { setError(res.error); setPhase("idle"); return; }
      setResult(res);
      onDraw(res.objects, res.bounds);
      if ((spoken || readAloud) && status?.voice && res.summary) await say(res.summary, res.language);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    }
    setPhase("idle");
  }

  async function say(text: string, language: "hi" | "en") {
    setPhase("speaking");
    try {
      const res = await fetch("/api/voice/speak", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, language }) });
      if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? "Could not read aloud.");
      const url = URL.createObjectURL(await res.blob());
      audio.current?.pause();
      const a = new Audio(url);
      audio.current = a;
      await new Promise<void>((resolve) => {
        a.onended = a.onerror = a.onpause = () => { URL.revokeObjectURL(url); resolve(); };
        a.play().catch(() => resolve());
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not read aloud.");
    }
    setPhase("idle");
  }

  async function startMic() {
    setError("");
    try {
      rec.current = await startRecording();
      setSeconds(0);
      setPhase("recording");
    } catch {
      setError("Microphone is blocked. Allow it in the browser's address bar and try again.");
    }
  }

  async function stopAndDraw() {
    const r = rec.current;
    rec.current = null;
    if (!r) return;
    setPhase("transcribing");
    try {
      const wav = await r.stop();
      const form = new FormData();
      form.append("audio", wav, "clip.wav");
      form.append("language", lang);
      const res = await fetch("/api/voice/transcribe", { method: "POST", body: form });
      const body = (await res.json().catch(() => ({}))) as { transcript?: string; error?: string };
      if (!res.ok) throw new Error(body.error ?? "Could not transcribe.");
      if (!body.transcript) throw new Error("I didn't catch that. Try speaking a little longer or closer to the mic.");
      setPrompt(body.transcript);
      await draw(body.transcript, true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not transcribe.");
      setPhase("idle");
    }
  }

  const providerInfo = status?.providers.find((p) => p.id === provider);
  const phaseText: Record<Phase, string> = {
    idle: "", recording: `Listening… ${Math.floor(seconds)}s / ${MAX_SECONDS}s, click to finish`,
    transcribing: "Transcribing with Gnani…",
    drawing: `Drawing with ${providerInfo ? `${providerInfo.model} via ${providerInfo.label}` : "the model"}…`,
    speaking: "Reading the summary aloud with Gnani…",
  };

  return (
    <aside data-tour="copilot-panel" aria-label="AI copilot"
      className="absolute top-4 right-4 bottom-20 z-20 flex w-[380px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border border-tab-border bg-tab shadow-xl">
      <div className="flex items-center gap-3 border-b border-tab-border px-4 py-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10">
          <JellyIcon size={28} animated={phase !== "idle"} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="leading-tight font-bold">AI copilot</h2>
          <p className="text-xs text-neutral-500">Type or say a process in Hindi or English.</p>
        </div>
        <IconButton label="Close copilot" tip="bottom-end" onClick={onClose}><CloseIcon size={18} /></IconButton>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {noModel && (
          <p className="rounded-lg bg-warn-soft p-3 text-sm text-warn-ink">
            No model is set up yet. Add <code>PRUNE_API_KEY</code> or <code>FEATHERLESS_API_KEY</code> to <code>.env.local</code> and restart the server.
          </p>
        )}

        <div data-tour="copilot-input" className="space-y-2">
          <textarea className="input h-28 resize-none text-sm" placeholder="e.g. map a signup flow with email verification" value={prompt}
            disabled={busy || phase === "recording"} onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && prompt.trim()) void draw(prompt, false); e.stopPropagation(); }} />
          <div className="flex items-center gap-2">
            <button className="btn-primary flex-1" disabled={busy || phase === "recording" || !prompt.trim() || capped || !!noModel}
              onClick={() => draw(prompt, false)}>
              {phase === "drawing" ? "Drawing…" : "Draw flowchart"}
            </button>
            {status?.voice && (
              <button data-tour="copilot-mic" disabled={busy || capped || !!noModel}
                onClick={() => (phase === "recording" ? stopAndDraw() : startMic())}
                aria-label={phase === "recording" ? "Stop recording" : "Speak your process"} aria-pressed={phase === "recording"}
                className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full border transition disabled:opacity-50 ${phase === "recording" ? "border-red-500 bg-red-500 text-white" : "border-tab-border bg-tab text-neutral-600 hover:border-primary hover:text-primary"}`}>
                {phase === "recording" && <span className="absolute inset-0 rounded-full bg-red-400" style={{ transform: `scale(${1 + Math.min(level * 3, 0.6)})`, opacity: 0.35 }} />}
                {phase === "recording" ? <StopIcon size={18} className="relative" /> : <MicIcon size={18} className="relative" />}
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs text-neutral-600">
            {status?.voice && (
              <label className="flex items-center gap-1">Speech
                <select className="rounded border border-tab-border bg-tab px-1 py-0.5" value={lang} onChange={(e) => setLang(e.target.value as Lang)} disabled={busy}>
                  <option value="auto">Hindi + English</option><option value="hi">हिन्दी</option><option value="en">English</option>
                </select>
              </label>
            )}
            {status && status.providers.length > 1 && (
              <label className="flex items-center gap-1">Model
                <select className="rounded border border-tab-border bg-tab px-1 py-0.5" value={provider} onChange={(e) => setProvider(e.target.value as ProviderId)} disabled={busy}>
                  {status.providers.map((p) => <option key={p.id} value={p.id}>{p.label} · {p.model}</option>)}
                </select>
              </label>
            )}
            {status?.voice && (
              <label className="flex items-center gap-1"><input type="checkbox" className="accent-primary" checked={readAloud} onChange={(e) => setReadAloud(e.target.checked)} />Read summary aloud</label>
            )}
          </div>
          {phase !== "idle" && <p className="text-sm text-primary" role="status">{phaseText[phase]}</p>}
          {error && <p role="alert" className="rounded-lg bg-danger-soft p-2 text-sm text-danger-ink">{error}</p>}
        </div>

        {!result && !prompt && (
          <div className="space-y-1">
            <p className="text-xs font-medium text-neutral-500">Try one</p>
            {EXAMPLES.map((x) => (
              <button key={x} className="block w-full rounded-lg border border-tab-border px-3 py-2 text-left text-sm hover:border-primary hover:bg-primary/5"
                onClick={() => setPrompt(x)}>{x}</button>
            ))}
          </div>
        )}

        {result && (
          <div className="space-y-2 rounded-lg border border-tab-border p-3">
            <div className="flex items-start justify-between gap-2">
              <h3 className="font-semibold">{result.title}</h3>
              {status?.voice && result.summary && (
                <button className="flex shrink-0 items-center gap-1 rounded-lg px-1.5 py-0.5 text-sm font-medium text-primary hover:bg-primary/10 disabled:opacity-50"
                  disabled={busy} onClick={() => say(result.summary, result.language)} aria-label="Read summary aloud">
                  <SpeakerIcon size={16} />Listen
                </button>
              )}
            </div>
            {result.summary && <p className="text-sm text-neutral-700">{result.summary}</p>}
            <p className="text-xs text-neutral-500">
              {result.model} via {result.provider === "prune" ? "Prune" : "Featherless"} · {result.estimated ? "≈" : ""}{usd(result.costUsd)} · Undo with Ctrl+Z
            </p>
            {result.receipt && (
              <details className="text-xs">
                <summary className="cursor-pointer text-neutral-600">
                  Prune receipt {result.receipt.signed ? "✓ signed" : "(unsigned)"}
                  {result.receipt.cacheHit ? " · cache hit" : ""}
                  {result.receipt.costWithoutPruneUsd != null && result.receipt.costUsd != null
                    ? ` · saved ${usd(Math.max(0, result.receipt.costWithoutPruneUsd - result.receipt.costUsd))}` : ""}
                </summary>
                <pre className="mt-1 max-h-48 overflow-auto rounded bg-neutral-50 p-2 text-[11px]">{JSON.stringify(result.receipt.raw, null, 2)}</pre>
              </details>
            )}
          </div>
        )}
      </div>

      {usage && (
        <div data-tour="copilot-meter" className="border-t border-tab-border px-4 py-3">
          <div className="mb-1 flex justify-between text-xs">
            <span className="font-medium">Today&apos;s AI spend</span>
            <span className={capped ? "font-medium text-danger" : "text-neutral-500"}>
              {usd(usage.spentUsd)} of {usd(usage.capUsd)} · {usage.requests}/{usage.requestCap} drawings
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-neutral-100" role="meter" aria-label="AI spend today"
            aria-valuemin={0} aria-valuemax={usage.capUsd} aria-valuenow={usage.spentUsd}>
            <div className={`h-full rounded-full ${capped ? "bg-red-500" : usage.spentUsd / usage.capUsd > 0.8 ? "bg-amber-500" : "bg-primary"}`}
              style={{ width: `${Math.min(100, Math.max(usage.spentUsd / usage.capUsd, usage.requests / usage.requestCap) * 100)}%` }} />
          </div>
          <p className="mt-1 text-[11px] text-neutral-400">
            {capped ? "Limit reached. Resets at 00:00 UTC." : "Hard cap per person per day, checked before every model call."}
            {!usage.persisted && " (Counting in memory: run supabase/schema.sql to keep it.)"}
          </p>
        </div>
      )}
    </aside>
  );
}
