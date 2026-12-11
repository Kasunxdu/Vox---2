import { CaptionLanguage, CaptionSegment, CaptionStyleSettings } from "../types/caption";

export function cleanCaptionFillerWords(
  text: string,
  language: CaptionLanguage = "si"
): string {
  if (!text) return "";
  let out = text;
  if (language === "en") {
    out = out.replace(/(^|\s)(um+|uh+|uhh+|erm+|er+|ah+|hmm+)(\.{2,}|…|,|\s|$)/gi, " ");
  } else if (language === "ta") {
    out = out.replace(/(^|\s)(ஆ+|ம்+|உம்+|அஹ்+|ஏ+)(\.{2,}|…|\s|$)/g, " ");
  } else {
    out = out.replace(/(^|\s)(ආ+|ම්+|හ්ම්+|ඒ+|ඌ+|අහ්+)(\.{2,}|…|\s|$)/g, " ");
  }
  return out
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([,.\?!;:])/g, "$1")
    .trim();
}

export function cleanSinhalaFillerWords(text: string): string {
  return cleanCaptionFillerWords(text, "si");
}

export function formatTimecode(seconds: number): string {
  const safe = Math.max(0, seconds);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const ms = Math.floor((safe % 1) * 100);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${String(ms).padStart(2, "0")}`;
}

export function formatSrtTime(seconds: number): string {
  const msTotal = Math.max(0, Math.round(seconds * 1000));
  const h = Math.floor(msTotal / 3600000);
  const m = Math.floor((msTotal % 3600000) / 60000);
  const s = Math.floor((msTotal % 60000) / 1000);
  const ms = msTotal % 1000;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
}

export function buildSrtString(
  segments: CaptionSegment[],
  timingOffset: number,
  cleanFillers: boolean,
  language: CaptionLanguage = "si"
): string {
  return segments
    .map((seg, idx) => {
      const start = Math.max(0, seg.start + timingOffset);
      const end = Math.max(start + 0.25, seg.end + timingOffset);
      const text = cleanFillers
        ? cleanCaptionFillerWords(seg.text, language)
        : seg.text.trim();
      return `${idx + 1}\n${formatSrtTime(start)} --> ${formatSrtTime(end)}\n${text}\n`;
    })
    .join("\n");
}

export function hexToRgba(hex: string, opacityPercent: number): string {
  let clean = (hex || "#000000").replace("#", "");
  if (clean.length === 3) {
    clean = clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2];
  }
  const r = parseInt(clean.slice(0, 2), 16) || 0;
  const g = parseInt(clean.slice(2, 4), 16) || 0;
  const b = parseInt(clean.slice(4, 6), 16) || 0;
  const a = Math.max(0, Math.min(100, opacityPercent)) / 100;
  return `rgba(${r}, ${g}, ${b}, ${a.toFixed(2)})`;
}

export function computeCaptionTextShadow(s: CaptionStyleSettings): string {
  const layers: string[] = [];
  if (s.glowIntensity > 0 && s.glowRadius > 0) {
    const spreadPx = Math.round((s.glowSpread / 100) * 24);
    layers.push(`0 0 ${s.glowRadius}px ${hexToRgba(s.highlightColor, s.glowIntensity)}`);
    layers.push(
      `0 0 ${s.glowRadius + spreadPx}px ${hexToRgba(s.highlightColor, Math.round(s.glowIntensity * 0.55))}`
    );
  }
  if (s.dropShadowEnabled) {
    const rad = (s.shadowAngle * Math.PI) / 180;
    const dx = Math.round(Math.cos(rad) * s.shadowDistance);
    const dy = Math.round(Math.sin(rad) * s.shadowDistance);
    layers.push(`${dx}px ${dy}px ${s.shadowBlur}px ${hexToRgba(s.shadowColor, s.shadowOpacity)}`);
  }
  return layers.length > 0 ? layers.join(", ") : "none";
}

/**
 * Low-GPU browser-side audio-only extractor:
 * Decodes uploaded audio/video clip into a lightweight 16kHz mono WAV base64 buffer
 * so uploads stay tiny and fast.
 */
export async function extractLightweightMonoAudioBase64(file: File): Promise<{
  audioBase64: string;
  mimeType: string;
  durationSec: number;
  sizeKb: number;
}> {
  const arrayBuffer = await file.arrayBuffer();
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();

  try {
    const decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
    const targetRate = 16000;
    const length = Math.max(1, Math.floor(decoded.duration * targetRate));
    const offline = new OfflineAudioContext(1, length, targetRate);
    const src = offline.createBufferSource();
    src.buffer = decoded;
    src.connect(offline.destination);
    src.start(0);

    const rendered = await offline.startRendering();
    const pcm = rendered.getChannelData(0);
    const wavBuffer = encodeMono16BitWav(pcm, targetRate);
    const bytes = new Uint8Array(wavBuffer);
    let binary = "";
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }

    return {
      audioBase64: btoa(binary),
      mimeType: "audio/wav",
      durationSec: decoded.duration,
      sizeKb: Math.round(bytes.length / 1024),
    };
  } catch {
    // Fallback: send raw file bytes if browser cannot decode container natively
    const bytes = new Uint8Array(arrayBuffer);
    let binary = "";
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    return {
      audioBase64: btoa(binary),
      mimeType: file.type && file.type.startsWith("audio/") ? file.type : "audio/mp3",
      durationSec: 10,
      sizeKb: Math.round(bytes.length / 1024),
    };
  } finally {
    await ctx.close();
  }
}

function encodeMono16BitWav(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, samples.length * 2, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  return buffer;
}

export function snapToFrame(seconds: number, fps = 25): number {
  const safeFps = fps > 0 ? fps : 25;
  const val = Math.max(0, Number(seconds) || 0);
  return Number((Math.round(val * safeFps) / safeFps).toFixed(4));
}

function estimateWordVisualWeight(word: string): number {
  const s = String(word || "").replace(/[\u200C\u200D]/g, "");
  const stripped = s.replace(/[\u0DCA-\u0DDF\u0BBE-\u0BCD]/g, "");
  return Math.max(1.5, stripped.length * 0.92);
}

export function assignMultiTrackLayers(segments: CaptionSegment[]): CaptionSegment[] {
  let track0End = -1;
  return (segments || []).map((seg) => {
    const s = Math.max(0, Number(seg.start) || 0);
    const e = Math.max(s + 0.12, Number(seg.end) || s + 0.5);
    const layer: 0 | 1 = s < track0End - 0.008 ? 1 : 0;
    if (layer === 0) {
      track0End = e;
    }
    return { ...seg, trackLayer: layer };
  });
}

export function paceCaptionSegments(
  rawSegments: CaptionSegment[],
  options?: {
    language?: CaptionLanguage;
    cleanFillers?: boolean;
    aspectCategory?: "16:9" | "9:16" | "1:1";
    maxLines?: 1 | 2;
    pacingMode?: "adaptive" | "tight" | "wide";
    fps?: number;
  }
): CaptionSegment[] {
  const language = options?.language || "si";
  const cleanFillers = options?.cleanFillers !== false;
  const aspectCategory = options?.aspectCategory || "16:9";
  const maxLines = options?.maxLines === 1 ? 1 : 2;
  const pacingMode = options?.pacingMode || "adaptive";
  const fps = Number(options?.fps) > 0 ? Number(options?.fps) : 25;

  let maxChars = aspectCategory === "9:16" ? 18 : aspectCategory === "1:1" ? 26 : 36;
  let maxWords = aspectCategory === "9:16" ? 4 : aspectCategory === "1:1" ? 6 : 8;
  if (maxLines === 1) {
    maxChars = Math.round(maxChars * 0.72);
    maxWords = Math.max(2, Math.round(maxWords * 0.65));
  }
  if (pacingMode === "tight") {
    maxChars = Math.round(maxChars * 0.72);
    maxWords = Math.max(2, maxWords - 2);
  } else if (pacingMode === "wide") {
    maxChars = Math.round(maxChars * 1.22);
    maxWords += 2;
  }

  const out: CaptionSegment[] = [];
  let counter = 1;

  for (const seg of rawSegments || []) {
    if (!seg) continue;
    const segStart = Math.max(0, Number(seg.start) || 0);
    const segEnd = Math.max(segStart + 0.2, Number(seg.end) || segStart + 1.2);
    const rawText = String(seg.text || "").trim();
    const cleaned = cleanFillers ? cleanCaptionFillerWords(rawText, language) : rawText;
    const tokens = cleaned.split(/\s+/).filter(Boolean);
    if (tokens.length === 0) continue;

    let wordTimings: Array<{ word: string; start: number; end: number }> = [];
    const srcWords = Array.isArray(seg.words) ? seg.words : [];

    if (srcWords.length > 0) {
      const cleanedWords = srcWords
        .map((w) => ({
          word: cleanFillers
            ? cleanCaptionFillerWords(String(w.word || ""), language)
            : String(w.word || "").trim(),
          start: Number(w.start),
          end: Number(w.end),
        }))
        .filter((w) => w.word.length > 0 && !Number.isNaN(w.start) && !Number.isNaN(w.end));

      if (cleanedWords.length === tokens.length) {
        let prevEnd = segStart;
        wordTimings = cleanedWords.map((w, wi) => {
          const ws = Math.max(prevEnd, Math.min(segEnd - 0.05, w.start));
          const we =
            wi === cleanedWords.length - 1
              ? Math.max(ws + 0.08, segEnd)
              : Math.max(ws + 0.08, Math.min(segEnd, w.end));
          prevEnd = we;
          return {
            word: tokens[wi],
            start: snapToFrame(ws, fps),
            end: snapToFrame(we, fps),
          };
        });
      }
    }

    if (wordTimings.length !== tokens.length) {
      const totalDur = segEnd - segStart;
      const weights = tokens.map((w) => estimateWordVisualWeight(w) + 1.4);
      const sumWeights = weights.reduce((acc, v) => acc + v, 0) || 1;
      let cursor = segStart;
      wordTimings = tokens.map((word, idx) => {
        const share = (weights[idx] / sumWeights) * totalDur;
        const wStart = snapToFrame(cursor, fps);
        cursor = idx === tokens.length - 1 ? segEnd : Math.min(segEnd, cursor + share);
        const wEnd = snapToFrame(Math.max(wStart + 0.08, cursor), fps);
        return { word, start: wStart, end: wEnd };
      });
    }

    let chunk: Array<{ word: string; start: number; end: number }> = [];
    let chunkWeight = 0;

    const flush = () => {
      if (chunk.length === 0) return;
      const cStart = snapToFrame(chunk[0].start, fps);
      const cEnd = snapToFrame(Math.max(cStart + 0.16, chunk[chunk.length - 1].end), fps);
      out.push({
        id: `seg-${counter++}`,
        start: cStart,
        end: cEnd,
        speaker: seg.speaker || "",
        text: chunk.map((w) => w.word).join(" "),
        words: [...chunk],
        trackLayer: 0,
      });
      chunk = [];
      chunkWeight = 0;
    };

    for (const w of wordTimings) {
      const wWeight = estimateWordVisualWeight(w.word) + (chunk.length > 0 ? 1 : 0);
      if (chunk.length > 0) {
        const prev = chunk[chunk.length - 1];
        const pauseGap = w.start - prev.end;
        const endsClause = /[.!?…෴]$/.test(prev.word);
        const endsSoft = /[,;:]$/.test(prev.word) && chunk.length >= 2;
        const exceeds = chunkWeight + wWeight > maxChars || chunk.length >= maxWords;
        if (pauseGap >= 0.28 || endsClause || (endsSoft && chunkWeight >= maxChars * 0.55) || exceeds) {
          flush();
        }
      }
      chunk.push(w);
      chunkWeight += wWeight;
    }
    flush();
  }

  out.sort((a, b) => a.start - b.start);
  return assignMultiTrackLayers(out);
}

export function chunkCaptionSegmentsByWords(
  rawSegments: CaptionSegment[],
  _wordsPerGroup: number,
  language: CaptionLanguage = "si",
  cleanFillers = true
): CaptionSegment[] {
  return paceCaptionSegments(rawSegments, {
    language,
    cleanFillers,
    aspectCategory: "16:9",
    maxLines: 2,
    pacingMode: "adaptive",
    fps: 25,
  });
}

