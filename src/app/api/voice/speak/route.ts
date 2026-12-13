import { getUser } from "@/lib/auth";
import { speak, VoiceError } from "@/lib/voice/gnani";

// POST JSON { text, language: hi | en } -> audio/wav, the diagram summary read aloud.
export async function POST(request: Request) {
  if (!(await getUser())) return Response.json({ error: "Sign in first." }, { status: 401 });
  const body = (await request.json().catch(() => null)) as { text?: unknown; language?: unknown } | null;
  const text = typeof body?.text === "string" ? body.text.trim().slice(0, 1000) : "";
  if (!text) return Response.json({ error: "Nothing to read." }, { status: 400 });
  const language = body?.language === "hi" || /[ऀ-ॿ]/.test(text) ? "hi" : "en";

  try {
    const audio = await speak(text, language);
    return new Response(audio, { headers: { "Content-Type": "audio/wav", "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("[voice] speak failed:", e instanceof Error ? e.message : e);
    const status = e instanceof VoiceError ? e.status : 500;
    return Response.json({ error: e instanceof VoiceError ? e.message : "Could not read the summary aloud." }, { status });
  }
}
