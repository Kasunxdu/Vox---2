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

export interface AudioChunkPayload {
  audioBase64: string;
  mimeType: string;
  windowStartSec: number;
  windowDurationSec: number;
  durationSec: number;
  sizeKb: number;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/**
 * Low-GPU browser-side audio-only extractor:
 * Decodes uploaded audio/video clip into 16kHz mono PCM WAV and slices into ~20s silence-anchored
 * windows so long files never develop cumulative Gemini timestamp drift.
 */
export async function extractLightweightAudioChunksBase64(
  file: File,
  maxChunkSec = 20
): Promise<AudioChunkPayload[]> {
  const arrayBuffer = await file.arrayBuffer();
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext })
      .webkitAudioContext;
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
    const totalSamples = pcm.length;
    const targetSec = maxChunkSec > 8 ? maxChunkSec : 20;

    if (decoded.duration <= targetSec + 2.5) {
      const wavBuffer = encodeMono16BitWav(pcm, targetRate);
      const bytes = new Uint8Array(wavBuffer);
      return [
        {
          audioBase64: uint8ToBase64(bytes),
          mimeType: "audio/wav",
          windowStartSec: 0,
          windowDurationSec: decoded.duration,
          durationSec: decoded.duration,
          sizeKb: Math.round(bytes.length / 1024),
        },
      ];
    }

    const chunks: AudioChunkPayload[] = [];
    const winHalf = Math.round(0.025 * targetRate);
    const searchRadius = Math.round(2.5 * targetRate);
    const step = Math.max(1, Math.round(0.02 * targetRate));
    let cursorSample = 0;

    while (cursorSample < totalSamples) {
      const remaining = totalSamples - cursorSample;
      let splitSample = totalSamples;
      if (remaining > Math.round((targetSec + 2.5) * targetRate)) {
        const ideal = cursorSample + Math.round(targetSec * targetRate);
        const minSearch = Math.max(
          cursorSample + Math.round(10 * targetRate),
          ideal - searchRadius
        );
        const maxSearch = Math.min(
          totalSamples - Math.round(4 * targetRate),
          ideal + searchRadius
        );
        let bestSample = ideal;
        let bestEnergy = Infinity;

        for (let s = minSearch; s <= maxSearch; s += step) {
          let energy = 0;
          let count = 0;
          const lo = Math.max(0, s - winHalf);
          const hi = Math.min(totalSamples - 1, s + winHalf);
          for (let k = lo; k <= hi; k += 4) {
            const v = pcm[k];
            energy += v * v;
            count++;
          }
          const meanSq = count > 0 ? energy / count : Infinity;
          if (meanSq < bestEnergy) {
            bestEnergy = meanSq;
            bestSample = s;
          }
        }
        splitSample = bestSample;
      }

      const slice = pcm.subarray(cursorSample, splitSample);
      const wavBuffer = encodeMono16BitWav(slice, targetRate);
      const bytes = new Uint8Array(wavBuffer);
      const winDur = (splitSample - cursorSample) / targetRate;

      chunks.push({
        audioBase64: uint8ToBase64(bytes),
        mimeType: "audio/wav",
        windowStartSec: cursorSample / targetRate,
        windowDurationSec: winDur,
        durationSec: decoded.duration,
        sizeKb: Math.round(bytes.length / 1024),
      });

      cursorSample = splitSample;
    }

    return chunks;
  } catch {
    const bytes = new Uint8Array(arrayBuffer);
    return [
      {
        audioBase64: uint8ToBase64(bytes),
        mimeType:
          file.type && file.type.startsWith("audio/") ? file.type : "audio/mp3",
        windowStartSec: 0,
        windowDurationSec: 0,
        durationSec: 10,
        sizeKb: Math.round(bytes.length / 1024),
      },
    ];
  } finally {
    await ctx.close();
  }
}

export async function extractLightweightMonoAudioBase64(file: File): Promise<{
  audioBase64: string;
  mimeType: string;
  durationSec: number;
  sizeKb: number;
}> {
  const chunks = await extractLightweightAudioChunksBase64(file, 99999);
  return {
    audioBase64: chunks[0]?.audioBase64 || "",
    mimeType: chunks[0]?.mimeType || "audio/wav",
    durationSec: chunks[0]?.durationSec || 0,
    sizeKb: chunks[0]?.sizeKb || 0,
  };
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
  return Number((Math.round(val * safeFps) / safeFps).toFixed(6));
}

export function snapDurationAtLeastOneFrame(
  startSec: number,
  endSec: number,
  fps = 25
): { start: number; end: number } {
  const safeFps = fps > 0 ? fps : 25;
  const minStep = 1 / safeFps;
  const s = snapToFrame(startSec, safeFps);
  const rawEnd = Math.max(s + minStep, Number(endSec) || s + minStep);
  let e = snapToFrame(rawEnd, safeFps);
  if (e < s + minStep * 0.85) {
    e = snapToFrame(s + minStep, safeFps);
  }
  return { start: s, end: e };
}

function estimateWordVisualWeight(word: string): number {
  const s = String(word || "").replace(/[\u200C\u200D]/g, "");
  const stripped = s.replace(/[\u0DCA-\u0DDF\u0BBE-\u0BCD]/g, "");
  return Math.max(1.5, stripped.length * 0.92);
}

function finalizeNonOverlappingWordList(
  items: Array<{ word: string; start: number; end: number }>,
  safeFps: number
): Array<{ word: string; start: number; end: number }> {
  const frameStep = 1 / safeFps;
  for (let i = 0; i < items.length; i++) {
    let ws = Math.max(0, Number(items[i].start) || 0);
    let we = Math.max(ws + frameStep, Number(items[i].end) || ws + frameStep);
    if (i > 0) {
      const prev = items[i - 1];
      if (prev.end > ws) {
        if (ws >= prev.start + frameStep) {
          prev.end = snapToFrame(ws, safeFps);
        } else {
          ws = snapToFrame(prev.start + frameStep, safeFps);
          prev.end = ws;
          we = Math.max(ws + frameStep, we);
        }
      }
    }
    const sn = snapDurationAtLeastOneFrame(ws, we, safeFps);
    items[i].start = sn.start;
    items[i].end = sn.end;
  }
  return items;
}

function interpolateTokensOverAnchors(
  tokens: string[],
  anchors: Array<{ word: string; start: number; end: number }>,
  segStart: number,
  segEnd: number,
  safeFps: number
): Array<{ word: string; start: number; end: number }> {
  const n = tokens.length;
  const m = anchors.length;
  const frameStep = 1 / safeFps;
  const out: Array<{ word: string; start: number; end: number }> = [];

  if (m === 1) {
    const a0s = Math.max(
      0,
      Number.isFinite(anchors[0].start) ? anchors[0].start : segStart
    );
    const a0e = Math.max(
      a0s + frameStep,
      Number.isFinite(anchors[0].end) ? anchors[0].end : segEnd
    );
    const weights = tokens.map((t) => estimateWordVisualWeight(t) + 1.0);
    const sumW = weights.reduce((a, b) => a + b, 0) || 1;
    let cur = a0s;
    for (let i = 0; i < n; i++) {
      const share = (weights[i] / sumW) * (a0e - a0s);
      const nextCur = i === n - 1 ? a0e : cur + share;
      const sn = snapDurationAtLeastOneFrame(
        cur,
        Math.max(cur + frameStep, nextCur),
        safeFps
      );
      out.push({ word: tokens[i], start: sn.start, end: sn.end });
      cur = nextCur;
    }
    return out;
  }

  for (let k = 0; k < n; k++) {
    const uStart = k / n;
    const uEnd = (k + 1) / n;
    const idxS = Math.min(m - 1, Math.floor(uStart * m));
    const idxE = Math.min(m - 1, Math.max(idxS, Math.ceil(uEnd * m) - 1));
    const fracS = uStart * m - idxS;
    const fracE = uEnd * m - idxE;
    let sTime =
      anchors[idxS].start +
      Math.max(0, Math.min(1, fracS)) *
        Math.max(frameStep, anchors[idxS].end - anchors[idxS].start);
    let eTime =
      anchors[idxE].start +
      Math.max(0, Math.min(1, fracE)) *
        Math.max(frameStep, anchors[idxE].end - anchors[idxE].start);
    if (k === 0) sTime = anchors[0].start;
    if (k === n - 1) eTime = Math.max(sTime + frameStep, anchors[m - 1].end);
    const sn = snapDurationAtLeastOneFrame(
      sTime,
      Math.max(sTime + frameStep, eTime),
      safeFps
    );
    out.push({ word: tokens[k], start: sn.start, end: sn.end });
  }
  return finalizeNonOverlappingWordList(out, safeFps);
}

export function buildWordTimingsForSegment(
  seg: CaptionSegment,
  cleanFillers: boolean,
  language: CaptionLanguage = "si",
  fps = 25
): Array<{ word: string; start: number; end: number }> {
  const safeFps = fps > 0 ? fps : 25;
  const frameStep = 1 / safeFps;
  const rawText = String(seg.text || "").trim();
  const cleaned = cleanFillers ? cleanCaptionFillerWords(rawText, language) : rawText;
  const tokens = cleaned.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [];

  const segStart = Math.max(0, Number(seg.start) || 0);
  const segEnd = Math.max(
    segStart + frameStep,
    Number(seg.end) || segStart + tokens.length * 0.28
  );
  const srcWords = Array.isArray(seg.words) ? seg.words : [];

  if (srcWords.length > 0) {
    const cleanedWords = srcWords
      .map((w) => {
        const word = cleanFillers
          ? cleanCaptionFillerWords(String(w.word || ""), language)
          : String(w.word || "").trim();
        const ws = Math.max(0, Number(w.start));
        const we = Math.max(ws + frameStep, Number(w.end));
        return { word, start: ws, end: we };
      })
      .filter(
        (w) =>
          w.word.length > 0 && Number.isFinite(w.start) && Number.isFinite(w.end)
      );

    if (cleanedWords.length === tokens.length) {
      const exactList = cleanedWords.map((w, wi) => ({
        word: tokens[wi],
        start: Math.max(0, w.start),
        end: Math.max(w.start + frameStep, w.end),
      }));
      return finalizeNonOverlappingWordList(exactList, safeFps);
    }

    if (cleanedWords.length > 0) {
      return interpolateTokensOverAnchors(
        tokens,
        cleanedWords,
        segStart,
        segEnd,
        safeFps
      );
    }
  }

  const totalDur = Math.max(frameStep * tokens.length, segEnd - segStart);
  const weights = tokens.map((w) => estimateWordVisualWeight(w) + 1.1);
  const sumWeights = weights.reduce((acc, v) => acc + v, 0) || 1;
  let cursor = segStart;
  const normalized = tokens.map((word, idx) => {
    const share = (weights[idx] / sumWeights) * totalDur;
    const sTime = cursor;
    cursor = idx === tokens.length - 1 ? Math.max(sTime + frameStep, segEnd) : cursor + share;
    const sn = snapDurationAtLeastOneFrame(
      sTime,
      Math.max(sTime + frameStep, cursor),
      safeFps
    );
    return { word, start: sn.start, end: sn.end };
  });
  return finalizeNonOverlappingWordList(normalized, safeFps);
}

export function assignMultiTrackLayers(segments: CaptionSegment[]): CaptionSegment[] {
  let track0End = -1;
  return (segments || []).map((seg) => {
    const s = Math.max(0, Number(seg.start) || 0);
    const e = Math.max(s + 0.02, Number(seg.end) || s + 0.25);
    const layer: 0 | 1 = s < track0End - 0.004 ? 1 : 0;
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
    const wordTimings = buildWordTimingsForSegment(seg, cleanFillers, language, fps);
    if (wordTimings.length === 0) continue;

    let chunk: Array<{ word: string; start: number; end: number }> = [];
    let chunkWeight = 0;

    const flush = () => {
      if (chunk.length === 0) return;
      const snapped = snapDurationAtLeastOneFrame(
        chunk[0].start,
        chunk[chunk.length - 1].end,
        fps
      );
      out.push({
        id: `seg-${counter++}`,
        start: snapped.start,
        end: snapped.end,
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
        if (pauseGap >= 0.20 || endsClause || (endsSoft && chunkWeight >= maxChars * 0.55) || exceeds) {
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

