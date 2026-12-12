// Browser microphone -> 16 kHz mono 16-bit WAV.
// Gnani's speech-to-text takes WAV/MP3/OGG/FLAC but not WebM, which is all Chrome's MediaRecorder
// makes, so this captures raw samples with an AudioWorklet and writes the WAV itself.

export const MAX_SECONDS = 30; // Gnani REST limit per clip
const RATE = 16000;

const WORKLET = `class Tap extends AudioWorkletProcessor {
  process(inputs) { const ch = inputs[0] && inputs[0][0]; if (ch) this.port.postMessage(ch.slice(0)); return true; }
}
registerProcessor("jf-tap", Tap);`;

export type Recording = { stop: () => Promise<Blob>; cancel: () => void; level: () => number };

export async function startRecording(): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
  const ctx = new AudioContext();
  const url = URL.createObjectURL(new Blob([WORKLET], { type: "application/javascript" }));
  try {
    await ctx.audioWorklet.addModule(url);
  } catch (e) {
    stream.getTracks().forEach((t) => t.stop());
    void ctx.close();
    throw e;
  } finally {
    URL.revokeObjectURL(url);
  }
  const source = ctx.createMediaStreamSource(stream);
  const tap = new AudioWorkletNode(ctx, "jf-tap");
  const chunks: Float32Array[] = [];
  let peak = 0;
  let total = 0;
  const maxSamples = ctx.sampleRate * MAX_SECONDS;
  tap.port.onmessage = (e: MessageEvent<Float32Array>) => {
    if (total >= maxSamples) return;
    chunks.push(e.data);
    total += e.data.length;
    let p = 0;
    for (const v of e.data) p = Math.max(p, Math.abs(v));
    peak = p;
  };
  source.connect(tap);

  const close = () => {
    source.disconnect();
    tap.disconnect();
    stream.getTracks().forEach((t) => t.stop());
    void ctx.close();
  };

  return {
    level: () => peak,
    cancel: close,
    stop: async () => {
      const rate = ctx.sampleRate;
      close();
      const all = new Float32Array(total);
      let o = 0;
      for (const c of chunks) { all.set(c, o); o += c.length; }
      return encodeWav(downsample(all, rate, RATE), RATE);
    },
  };
}

// Box-filter downsampling: average the input samples that fall into each output sample.
function downsample(input: Float32Array, from: number, to: number): Float32Array {
  if (from === to) return input;
  const ratio = from / to;
  const out = new Float32Array(Math.floor(input.length / ratio));
  for (let i = 0; i < out.length; i++) {
    const a = Math.floor(i * ratio), b = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = a; j < b; j++) sum += input[j];
    out[i] = sum / Math.max(1, b - a);
  }
  return out;
}

function encodeWav(samples: Float32Array, rate: number): Blob {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buf);
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, "RIFF"); v.setUint32(4, 36 + samples.length * 2, true); str(8, "WAVE");
  str(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, "data"); v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([buf], { type: "audio/wav" });
}
