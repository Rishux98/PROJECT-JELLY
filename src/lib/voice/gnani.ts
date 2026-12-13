import "server-only";

// Gnani (Vachana) speech APIs: Prisma speech-to-text and Timbre text-to-speech, Indian languages.
// Docs: https://docs.gnani.ai — one key in the X-API-Key-ID header for both.
const BASE = "https://api.vachana.ai";

export type VoiceLang = "auto" | "hi" | "en";
const STT_CODES: Record<VoiceLang, string> = { auto: "hi-IN,en-IN", hi: "hi-IN", en: "en-IN" };

export class VoiceError extends Error {
  readonly status: number;
  constructor(message: string, status = 502) { super(message); this.status = status; }
}

function key() {
  const k = process.env.GNANI_API_KEY;
  if (!k) throw new VoiceError("Voice is not set up. Add GNANI_API_KEY to .env.local and restart the server.", 503);
  return k;
}

async function failure(res: Response, what: string) {
  const body = (await res.json().catch(() => null)) as
    | { error?: { message?: string }; detail?: { message?: string }; message?: string } | null;
  const detail = body?.error?.message ?? body?.detail?.message ?? body?.message ?? "";
  if (res.status === 429) return new VoiceError("Gnani is busy (one request at a time on the free plan). Try again in a second.", 429);
  return new VoiceError(`Gnani ${what} error ${res.status}${detail ? `: ${detail}` : ""}`);
}

// audio: a WAV clip of at most 30 seconds (Gnani's REST limit).
export async function transcribe(audio: Blob, lang: VoiceLang): Promise<{ transcript: string; language: "hi" | "en" }> {
  const form = new FormData();
  form.append("audio_file", audio, "clip.wav");
  form.append("language_code", STT_CODES[lang]);
  form.append("model", "prisma-v3.0"); // v3.0 accepts a list of languages and reports which one it heard
  const res = await fetch(`${BASE}/stt/v3`, {
    method: "POST", headers: { "X-API-Key-ID": key() }, body: form, signal: AbortSignal.timeout(45_000),
  });
  if (!res.ok) throw await failure(res, "speech-to-text");
  const body = (await res.json()) as { success?: boolean; transcript?: string; detected_language_code?: string };
  const transcript = (body.transcript ?? "").trim();
  const heard = body.detected_language_code ?? (lang === "auto" ? "" : STT_CODES[lang]);
  return { transcript, language: heard.startsWith("hi") || /[ऀ-ॿ]/.test(transcript) ? "hi" : "en" };
}

export async function speak(text: string, language: "hi" | "en"): Promise<ArrayBuffer> {
  const voice = language === "hi" ? process.env.GNANI_VOICE_HI || "Shivani" : process.env.GNANI_VOICE_EN || "Sunaina";
  const res = await fetch(`${BASE}/api/v1/tts/inference`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-API-Key-ID": key() },
    body: JSON.stringify({
      text, voice, model: "timbre-v3.0", language: language === "hi" ? "hi-IN" : "en-IN",
      audio_config: { container: "wav", sample_rate: 24000 },
    }),
    signal: AbortSignal.timeout(45_000),
  });
  if (!res.ok) throw await failure(res, "text-to-speech");
  return res.arrayBuffer();
}
