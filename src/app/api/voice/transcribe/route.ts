import { getUser } from "@/lib/auth";
import { transcribe, VoiceError, type VoiceLang } from "@/lib/voice/gnani";

// POST multipart { audio: WAV blob, language: auto | hi | en } -> { transcript, language }.
// A route handler rather than a server action: a 30 s clip is close to the 1 MB action body limit.
const MAX_BYTES = 2_000_000;

export async function POST(request: Request) {
  if (!(await getUser())) return Response.json({ error: "Sign in first." }, { status: 401 });
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BYTES + 20_000)
    return Response.json({ error: "Recording is too long (30 seconds max)." }, { status: 413 });

  const form = await request.formData().catch(() => null);
  const audio = form?.get("audio");
  if (!(audio instanceof Blob) || audio.size < 1000) return Response.json({ error: "No audio was recorded." }, { status: 400 });
  if (audio.size > MAX_BYTES) return Response.json({ error: "Recording is too long (30 seconds max)." }, { status: 413 });
  const lang = String(form?.get("language") ?? "auto");

  try {
    const result = await transcribe(audio, (["auto", "hi", "en"].includes(lang) ? lang : "auto") as VoiceLang);
    return Response.json(result);
  } catch (e) {
    console.error("[voice] transcribe failed:", e instanceof Error ? e.message : e);
    const status = e instanceof VoiceError ? e.status : 500;
    return Response.json({ error: e instanceof VoiceError ? e.message : "Could not transcribe the recording." }, { status });
  }
}
