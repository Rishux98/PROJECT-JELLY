"use client";

import { useEffect, useRef, useState } from "react";
import {
  ChevronDown, CircleAlert, CircleCheck, FolderGit2, Languages, LoaderCircle, Mic, ScrollText, ShieldCheck, Square,
  SquarePen, TriangleAlert, Volume2, VolumeX, Workflow, X,
} from "lucide-react";
import { JellyIcon } from "@/app/icons";
import type { ProviderId } from "@/lib/ai/llm";
import type { CanvasObject, Point, Rect } from "@/lib/canvas";
import { MAX_SECONDS, startRecording, type Recording } from "@/lib/voice/recorder";
import { drawFlow, drawRepo, editBoard, explainBoard, getAiStatus, type AiStatus, type DrawResult } from "./ai-actions";

type Lang = "auto" | "hi" | "en";
type Phase = "idle" | "recording" | "transcribing" | "drawing" | "editing" | "mapping" | "explaining" | "speaking";
type Mode = "draw" | "edit" | "repo";
// What the panel shows after any request: a drawing, a change or an explanation.
type Done = Pick<Extract<DrawResult, { ok: true }>, "title" | "summary" | "language" | "provider" | "model" | "costUsd" | "estimated" | "receipt" | "usage">
  & { kind: Mode | "explain" };

const MODES = [
  { id: "draw", label: "Draw new", Icon: Workflow, ask: "Describe a process", hint: "e.g. a signup flow with email verification", run: "Draw", running: "Drawing" },
  { id: "edit", label: "Change board", Icon: SquarePen, ask: "Describe a change", hint: "e.g. add an OTP step after login", run: "Apply", running: "Applying" },
  { id: "repo", label: "From repo", Icon: FolderGit2, ask: "What to focus on (optional)", hint: "e.g. how a request reaches the database", run: "Map repo", running: "Mapping" },
] as const;

const EXAMPLES: Record<Mode, string[]> = {
  draw: [
    "Map a signup flow with email verification and a retry if the code is wrong",
    "ऑनलाइन खाना ऑर्डर करने की प्रक्रिया: मेनू देखना, ऑर्डर देना, भुगतान, डिलीवरी",
    "Bug triage: report comes in, check if it's a duplicate, set priority, assign, fix, verify",
  ],
  edit: [
    "Add an OTP check after login, and go back to login if the code is wrong",
    "Rename the last step to 'Order delivered'",
    "भुगतान के बाद एक पुष्टि ईमेल भेजने का कदम जोड़ो",
  ],
  repo: ["github.com/expressjs/express", "github.com/pallets/flask", "github.com/fastapi/full-stack-fastapi-template"],
};

const usd = (n: number) => (n < 0.01 ? `$${n.toFixed(4)}` : `$${n.toFixed(2)}`);
const lang = (text: string) => (/[ऀ-ॿ]/.test(text) ? "hi" : undefined); // so Devanagari gets a matching font and voice
const ring = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40";
const iconButton = `relative flex h-8 w-8 shrink-0 items-center justify-center rounded-md transition-colors disabled:pointer-events-none disabled:opacity-40 ${ring}`;
const Kbd = ({ children }: { children: string }) => (
  <kbd className="rounded border border-tab-border bg-scaffold px-1 font-sans text-[11px] text-neutral-600">{children}</kbd>
);

export default function Copilot({ workspaceId, origin, onDraw, onEdit, onClose }: {
  workspaceId: string;
  origin: () => Point;
  onDraw: (objects: CanvasObject[], bounds: Rect) => void;
  onEdit: (upsert: CanvasObject[], remove: string[], bounds: Rect | null) => void;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<Mode>("draw");
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [prompt, setPrompt] = useState("");
  const [repo, setRepo] = useState("");
  const [speech, setSpeech] = useState<Lang>("auto");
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
  const voice = !!status?.voice;

  // Draw a new flowchart, change the board, or explain it; then show the result and maybe read it out.
  async function run(job: Mode | "explain", text: string, spoken: boolean) {
    setError("");
    setPhase(job === "draw" ? "drawing" : job === "edit" ? "editing" : job === "repo" ? "mapping" : "explaining");
    try {
      const p = provider || undefined;
      let res;
      if (job === "draw" || job === "repo") {
        const r = job === "draw" ? await drawFlow(workspaceId, text, origin(), p) : await drawRepo(workspaceId, repo, text, origin(), p);
        if (r.ok) onDraw(r.objects, r.bounds);
        res = r;
      } else if (job === "edit") {
        const r = await editBoard(workspaceId, text, p);
        if (r.ok) onEdit(r.upsert, r.remove, r.bounds);
        res = r.ok ? { ...r, title: "Board updated" } : r;
      } else {
        const r = await explainBoard(workspaceId, p);
        res = r.ok ? { ...r, title: "About this board" } : r;
      }
      const usage = res.usage;
      if (usage) setStatus((s) => (s ? { ...s, usage } : s));
      if (!res.ok) { setError(res.error); setPhase("idle"); return; }
      setResult({ ...res, kind: job });
      if ((spoken || readAloud || job === "explain") && voice && res.summary) await say(res.summary, res.language);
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
      form.append("language", speech);
      const res = await fetch("/api/voice/transcribe", { method: "POST", body: form });
      const body = (await res.json().catch(() => ({}))) as { transcript?: string; error?: string };
      if (!res.ok) throw new Error(body.error ?? "Could not transcribe.");
      if (!body.transcript) throw new Error("I didn't catch that. Try speaking a little longer or closer to the mic.");
      setPrompt(body.transcript);
      await run(mode, body.transcript, true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not transcribe.");
      setPhase("idle");
    }
  }

  const m = MODES.find((x) => x.id === mode)!;
  const recording = phase === "recording";
  const working = phase === "drawing" || phase === "editing" || phase === "mapping";
  const canRun = !busy && !recording && !!(mode === "repo" ? repo : prompt).trim() && !capped && !noModel;
  const providerInfo = status?.providers.find((p) => p.id === provider);
  const via = providerInfo ? `${providerInfo.model} via ${providerInfo.label}` : "the model";
  const phaseText: Record<Phase, string> = {
    idle: "", recording: `Listening, ${Math.floor(seconds)} of ${MAX_SECONDS} seconds. Press stop to finish.`,
    transcribing: "Transcribing with Gnani…",
    drawing: `Drawing with ${via}…`,
    editing: `Changing the board with ${via}…`,
    mapping: `Reading the repository on GitHub, then drawing with ${via}…`,
    explaining: `Reading the board with ${via}…`,
    speaking: "Reading aloud with Gnani…",
  };
  const receipt = result?.receipt;
  // Only worth showing once it reaches a hundredth of a cent.
  const saved = receipt?.costWithoutPruneUsd != null && receipt.costUsd != null && receipt.costWithoutPruneUsd - receipt.costUsd >= 0.0001
    ? receipt.costWithoutPruneUsd - receipt.costUsd : null;
  const share = usage ? Math.min(1, Math.max(usage.spentUsd / usage.capUsd, usage.requests / usage.requestCap)) : 0;

  return (
    <aside data-tour="copilot-panel" aria-label="AI copilot"
      className="absolute top-4 right-4 bottom-20 z-20 flex w-[380px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-xl border border-tab-border bg-tab shadow-lg">
      <header className="flex items-start gap-3 border-b border-tab-border px-4 py-3">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10"><JellyIcon size={22} animated={phase !== "idle"} /></span>
        <div className="min-w-0 flex-1">
          <h2 className="leading-tight font-bold">Board copilot</h2>
          <p className="mt-0.5 text-xs text-neutral-500">Draw, change or explain this board.</p>
        </div>
        <button className={`${iconButton} -mt-0.5 -mr-1.5 text-neutral-400 hover:bg-scaffold hover:text-neutral-700`} onClick={onClose} aria-label="Close copilot" title="Close">
          <X size={16} />
        </button>
      </header>

      {/* Announced once per change; the visible line below the composer also shows the recording clock. */}
      <p role="status" className="sr-only">{recording ? "Listening. Press stop to finish." : phaseText[phase]}</p>

      <div className="flex-1 space-y-5 overflow-y-auto p-4">
        {noModel && (
          <p className="flex gap-2 rounded-lg border border-warn-ink/20 bg-warn-soft px-3 py-2 text-sm text-warn-ink">
            <TriangleAlert size={16} className="mt-0.5 shrink-0" />
            <span>No model is set up yet. Add <code>PRUNE_API_KEY</code> or <code>FEATHERLESS_API_KEY</code> to <code>.env.local</code> and restart the server.</span>
          </p>
        )}

        <section data-tour="copilot-input" aria-label="Ask the copilot" className="space-y-3">
          <div role="group" aria-label="What the copilot does" className="grid grid-cols-3 gap-1 rounded-lg border border-tab-border bg-scaffold p-1">
            {MODES.map(({ id, label, Icon }) => (
              <button key={id} aria-pressed={mode === id} disabled={busy || recording} onClick={() => setMode(id)}
                className={`flex items-center justify-center gap-1 rounded-md px-1.5 py-1.5 text-[13px] font-medium whitespace-nowrap transition-colors disabled:cursor-not-allowed ${ring} ${
                  mode === id ? "bg-tab text-primary shadow-sm" : "text-neutral-500 hover:text-neutral-800"}`}>
                <Icon size={15} className="shrink-0" />{label}
              </button>
            ))}
          </div>

          {/* The composer: what to do, and how to send it, in one box. */}
          <div className={`rounded-lg border bg-tab transition-shadow focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/15 ${recording ? "border-red-300" : "border-tab-border"}`}>
            {mode === "repo" && (
              <label className="flex items-center gap-2 border-b border-tab-border px-3 py-2.5">
                <FolderGit2 size={15} className="shrink-0 text-neutral-400" />
                <span className="sr-only">Public GitHub repository</span>
                <input value={repo} onChange={(e) => setRepo(e.target.value)} disabled={busy} placeholder="github.com/owner/repository"
                  spellCheck={false} autoComplete="off" inputMode="url"
                  onKeyDown={(e) => { if (e.key === "Enter" && canRun) void run("repo", prompt, false); e.stopPropagation(); }}
                  className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-neutral-400 disabled:text-neutral-400" />
              </label>
            )}
            <textarea aria-label={m.ask} placeholder={`${m.ask}, ${m.hint}`} rows={mode === "repo" ? 2 : 4} value={prompt}
              disabled={busy || recording} onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && canRun) void run(mode, prompt, false); e.stopPropagation(); }}
              className="block w-full resize-none rounded-t-lg bg-transparent px-3 pt-2.5 pb-1 text-sm leading-relaxed outline-none placeholder:text-neutral-400 disabled:cursor-not-allowed disabled:text-neutral-400" />
            <div className="flex items-center gap-0.5 px-1.5 pb-1.5">
              {voice ? <>
                {mode !== "repo" && <>
                <button data-tour="copilot-mic" disabled={busy || capped || !!noModel}
                  onClick={() => (recording ? stopAndDraw() : startMic())} aria-pressed={recording}
                  aria-label={recording ? "Stop recording" : mode === "draw" ? "Speak your process" : "Speak your change"}
                  title={recording ? "Stop and send" : "Speak instead of typing"}
                  className={`${iconButton} ${recording ? "bg-red-500 text-white hover:bg-red-600" : "text-neutral-500 hover:bg-scaffold hover:text-neutral-800"}`}>
                  {recording && <span aria-hidden className="absolute inset-0 rounded-md bg-red-400 motion-reduce:hidden"
                    style={{ transform: `scale(${1 + Math.min(level * 3, 0.5)})`, opacity: 0.35 }} />}
                  {recording ? <Square size={12} fill="currentColor" className="relative" /> : <Mic size={16} />}
                </button>
                <label title="Speech language"
                  className={`flex h-8 items-center gap-1 rounded-md pr-1 pl-1.5 text-xs text-neutral-600 hover:bg-scaffold focus-within:ring-2 focus-within:ring-primary/40 ${busy ? "opacity-40" : ""}`}>
                  <Languages size={15} className="text-neutral-500" />
                  <span className="sr-only">Speech language</span>
                  <select className="cursor-pointer bg-transparent outline-none disabled:cursor-not-allowed" value={speech} disabled={busy}
                    onChange={(e) => setSpeech(e.target.value as Lang)}>
                    <option value="auto">Hindi + English</option><option value="hi">हिन्दी</option><option value="en">English</option>
                  </select>
                </label>
                </>}
                <button aria-pressed={readAloud} onClick={() => setReadAloud(!readAloud)} aria-label="Read summaries aloud"
                  title={readAloud ? "Summaries are read aloud" : "Summaries are not read aloud"}
                  className={`${iconButton} ${readAloud ? "text-primary hover:bg-primary/10" : "text-neutral-400 hover:bg-scaffold hover:text-neutral-700"}`}>
                  {readAloud ? <Volume2 size={16} /> : <VolumeX size={16} />}
                </button>
              </> : (
                <span className="pl-1.5 text-[11px] text-neutral-400"><Kbd>Ctrl</Kbd> + <Kbd>Enter</Kbd> to send</span>
              )}
              <button disabled={!canRun} aria-busy={working} title="Ctrl + Enter" onClick={() => run(mode, prompt, false)}
                className={`ml-auto inline-flex h-8 items-center gap-1.5 rounded-md px-3.5 text-sm font-semibold transition ${ring} ${
                  canRun || working ? "bg-primary text-white shadow-sm hover:brightness-110" : "bg-neutral-100 text-neutral-400"} ${working ? "cursor-wait" : ""}`}>
                {working && <LoaderCircle size={14} className="motion-safe:animate-spin" />}
                {working ? m.running : m.run}
              </button>
            </div>
          </div>

          {status && status.providers.length > 1 && (
            <label className="flex items-center justify-between gap-2 text-xs text-neutral-500">Model
              <select className={`min-w-0 rounded-md border border-tab-border bg-tab px-2 py-1 text-xs text-neutral-700 ${ring}`}
                value={provider} onChange={(e) => setProvider(e.target.value as ProviderId)} disabled={busy}>
                {status.providers.map((p) => <option key={p.id} value={p.id}>{p.label}: {p.model}</option>)}
              </select>
            </label>
          )}

          {phase !== "idle" && (
            <div className="flex items-center gap-2 text-sm text-neutral-600">
              {recording
                ? <span aria-hidden className="h-2 w-2 shrink-0 rounded-full bg-red-500 motion-safe:animate-pulse" />
                : <LoaderCircle size={14} className="shrink-0 text-primary motion-safe:animate-spin" />}
              <span aria-hidden className="min-w-0 flex-1">{phaseText[phase]}</span>
              {phase === "speaking" && (
                <button className={`rounded px-1.5 text-xs font-medium text-neutral-500 hover:text-neutral-900 ${ring}`}
                  onClick={() => audio.current?.pause()} aria-label="Stop reading aloud">Stop</button>
              )}
            </div>
          )}
          {error && (
            <p role="alert" className="flex gap-2 rounded-lg border border-danger/25 bg-danger-soft px-3 py-2 text-sm text-danger-ink">
              <CircleAlert size={16} className="mt-0.5 shrink-0" /><span>{error}</span>
            </p>
          )}
        </section>

        <button disabled={busy || recording || capped || !!noModel} onClick={() => run("explain", "", false)}
          className={`group flex w-full items-center gap-3 rounded-lg border border-tab-border bg-tab px-3 py-2.5 text-left transition-colors hover:border-primary/40 disabled:pointer-events-none disabled:opacity-50 ${ring}`}>
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-scaffold text-neutral-500 transition-colors group-hover:text-primary">
            {phase === "explaining" ? <LoaderCircle size={16} className="motion-safe:animate-spin" /> : <ScrollText size={16} />}
          </span>
          <span className="min-w-0">
            <span className="block text-sm font-medium text-neutral-800">Explain this board</span>
            <span className="block text-xs text-neutral-500">{voice ? "A short walkthrough of the flow, read aloud" : "A short walkthrough of the flow"}</span>
          </span>
        </button>

        {!result && !(mode === "repo" ? repo : prompt) && (
          <section aria-labelledby="copilot-examples" className="space-y-2">
            <h3 id="copilot-examples" className="text-xs font-medium text-neutral-500">{mode === "repo" ? "Try a public repository" : "Try an example"}</h3>
            <ul className="divide-y divide-tab-border overflow-hidden rounded-lg border border-tab-border bg-tab">
              {EXAMPLES[mode].map((x) => (
                <li key={x}>
                  <button lang={lang(x)} onClick={() => (mode === "repo" ? setRepo(x) : setPrompt(x))}
                    className="block w-full px-3 py-2.5 text-left text-[13px] leading-snug text-neutral-700 transition-colors hover:bg-scaffold hover:text-neutral-900 focus-visible:bg-scaffold focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:outline-none focus-visible:ring-inset">
                    {x}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {result && (
          <section aria-label="Last result" className="space-y-3 rounded-lg border border-tab-border bg-tab p-3">
            <div className="flex items-start gap-2">
              <CircleCheck size={16} className="mt-0.5 shrink-0 text-emerald-600" />
              <h3 lang={lang(result.title)} className="min-w-0 flex-1 text-sm font-semibold">{result.title}</h3>
              {voice && result.summary && (
                <button className={`${iconButton} -my-1.5 -mr-1.5 text-neutral-500 hover:bg-scaffold hover:text-primary`} disabled={busy}
                  onClick={() => say(result.summary, result.language)} aria-label="Read the summary aloud" title="Listen">
                  <Volume2 size={16} />
                </button>
              )}
            </div>
            {result.summary && <p lang={lang(result.summary)} className="text-sm leading-relaxed text-neutral-700">{result.summary}</p>}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-neutral-500">
              <span>{result.model} via {result.provider === "prune" ? "Prune" : "Featherless"}</span>
              <span className="tabular-nums" title={result.estimated ? "Estimated from the token count" : "As reported by Prune"}>
                {result.estimated ? "about " : ""}{usd(result.costUsd)}
              </span>
              {result.kind !== "explain" && <span>Undo with <Kbd>Ctrl</Kbd> + <Kbd>Z</Kbd></span>}
            </div>
            {receipt && (
              <details className="group rounded-md border border-tab-border text-xs">
                <summary className={`flex cursor-pointer list-none items-center gap-2 rounded-md px-2.5 py-1.5 text-neutral-600 hover:bg-scaffold [&::-webkit-details-marker]:hidden ${ring}`}>
                  <ShieldCheck size={14} className={receipt.signed ? "text-emerald-600" : "text-neutral-400"} />
                  <span className="flex-1">
                    Prune receipt, {receipt.signed ? "signed" : "unsigned"}{receipt.cacheHit ? ", cache hit" : ""}{saved ? `, saved ${usd(saved)}` : ""}
                  </span>
                  <ChevronDown size={14} className="transition-transform group-open:rotate-180" />
                </summary>
                <pre className="max-h-48 overflow-auto border-t border-tab-border bg-scaffold p-2 text-[11px] leading-relaxed">{JSON.stringify(receipt.raw, null, 2)}</pre>
              </details>
            )}
          </section>
        )}
      </div>

      {usage && (
        <footer data-tour="copilot-meter" className="border-t border-tab-border px-4 py-3">
          <div className="mb-2 flex items-baseline justify-between gap-2 text-xs">
            <span className="font-medium text-neutral-700">Today&apos;s AI spend</span>
            <span className={`tabular-nums ${capped ? "font-medium text-danger" : "text-neutral-500"}`}>{usd(usage.spentUsd)} of {usd(usage.capUsd)}</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-scaffold ring-1 ring-tab-border ring-inset" role="meter" aria-label="AI spend today"
            aria-valuemin={0} aria-valuemax={usage.capUsd} aria-valuenow={usage.spentUsd}>
            <div className={`h-full rounded-full transition-[width] ${capped ? "bg-red-500" : share > 0.8 ? "bg-amber-500" : "bg-primary"}`}
              style={{ width: `${share * 100}%` }} />
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2 text-[11px] text-neutral-400">
            <span>{capped ? "Limit reached. It resets at 00:00 UTC." : "Daily limit per person, checked before every request"}</span>
            <span className="shrink-0 tabular-nums">{usage.requests} of {usage.requestCap} requests</span>
          </div>
          {!usage.persisted && <p className="mt-1 text-[11px] text-warn-ink">Counting in memory until supabase/schema.sql is run.</p>}
        </footer>
      )}
    </aside>
  );
}
