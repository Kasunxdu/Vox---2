import {
  CaptionLanguage,
  CaptionSegment,
  CaptionStyleSettings,
  DetectedSequenceAspect,
  WordTiming,
} from "../types/caption";
import { cleanCaptionFillerWords, hexToRgba } from "./captions";
import {
  containsSinhala,
  getFmDisplayAlias,
  isFmLegacyFont,
  splitMixedScriptRuns,
  toPostScriptName,
  unicodeToFm,
} from "./sinhalaFmConverter";

export interface DualFontResolution {
  primaryFamily: string;
  englishFamily: string;
  wantsFm: boolean;
  fmFontAvailable: boolean;
  useFmEncoding: boolean;
  primaryCanvasFont: string;
  englishCanvasFont: string;
}

interface PreparedRun {
  text: string;
  isEnglish: boolean;
  canvasFont: string;
  width: number;
}

interface LaidOutWord {
  word: WordTiming;
  runs: PreparedRun[];
  width: number;
  offsetX?: number;
}

export function isFontAvailableInBrowser(
  fontFamily: string,
  loadedFonts?: Set<string>
): boolean {
  if (!fontFamily) return false;
  if (loadedFonts && loadedFonts.has(fontFamily)) return true;
  try {
    if (
      typeof document !== "undefined" &&
      document.fonts &&
      typeof document.fonts.check === "function"
    ) {
      const safe = fontFamily.replace(/"/g, '\\"');
      return document.fonts.check(`700 16px "${safe}"`);
    }
  } catch {
    // Ignore browser font check errors
  }
  return false;
}

export function resolveDualFonts(
  settings: CaptionStyleSettings,
  language: CaptionLanguage,
  fontSizePx: number,
  loadedFonts?: Set<string>
): DualFontResolution {
  const rawPrimary =
    settings.fontFamily ||
    (language === "ta"
      ? "Noto Sans Tamil"
      : language === "en"
      ? "Segoe UI"
      : "FMBasuru");
  const primaryFamily =
    language === "si" && isFmLegacyFont(rawPrimary)
      ? toPostScriptName(rawPrimary)
      : rawPrimary;
  const primaryAlias = getFmDisplayAlias(primaryFamily);
  const englishFamily =
    settings.englishFontFamily ||
    (language === "en" ? primaryFamily : "Segoe UI") ||
    "Segoe UI";

  const wantsFm = language === "si" && isFmLegacyFont(primaryFamily);
  const fmFontAvailable = wantsFm
    ? isFontAvailableInBrowser(primaryFamily, loadedFonts) ||
      isFontAvailableInBrowser(primaryAlias, loadedFonts)
    : false;
  const useFmEncoding = wantsFm && fmFontAvailable;

  const safePrimary = primaryFamily.replace(/'/g, "\\'");
  const safeAlias = primaryAlias.replace(/'/g, "\\'");
  const safeEnglish = englishFamily.replace(/'/g, "\\'");

  const primaryCanvasFont =
    wantsFm && !fmFontAvailable
      ? `700 ${fontSizePx}px 'Abhaya Libre', 'Noto Sans Sinhala', 'Nirmala UI', sans-serif`
      : `700 ${fontSizePx}px '${safePrimary}', '${safeAlias}', 'Noto Sans Sinhala', 'Noto Sans Tamil', 'Nirmala UI', 'Segoe UI', sans-serif`;

  const englishCanvasFont = `700 ${fontSizePx}px '${safeEnglish}', 'Segoe UI', 'Inter', 'Arial', sans-serif`;

  return {
    primaryFamily,
    englishFamily,
    wantsFm,
    fmFontAvailable,
    useFmEncoding,
    primaryCanvasFont,
    englishCanvasFont,
  };
}

export function buildSegmentWordTimings(
  seg: CaptionSegment,
  cleanFillers: boolean,
  language: CaptionLanguage
): WordTiming[] {
  const rawText = String(seg.text || "").trim();
  const text = cleanFillers
    ? cleanCaptionFillerWords(rawText, language)
    : rawText;
  const tokens = text.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [];

  const start = Math.max(0, Number(seg.start) || 0);
  const end = Math.max(start + 0.25, Number(seg.end) || start + 1.0);
  const srcWords = Array.isArray(seg.words) ? seg.words : [];

  if (srcWords.length === tokens.length) {
    let prev = start;
    return tokens.map((tok, idx) => {
      const ws = Math.max(prev, Number(srcWords[idx].start) || prev);
      const we =
        idx === tokens.length - 1
          ? Math.max(ws + 0.08, end)
          : Math.max(
              ws + 0.08,
              Math.min(end, Number(srcWords[idx].end) || ws + 0.35)
            );
      prev = we;
      return { word: tok, start: ws, end: we };
    });
  }

  const totalDur = end - start;
  const weights = tokens.map((t) => Math.max(1, t.length) + 1.5);
  const weightSum = weights.reduce((a, b) => a + b, 0) || 1;
  let cursor = start;
  return tokens.map((tok, idx) => {
    const share = (weights[idx] / weightSum) * totalDur;
    const ws = cursor;
    cursor = idx === tokens.length - 1 ? end : Math.min(end, cursor + share);
    return { word: tok, start: ws, end: Math.max(ws + 0.08, cursor) };
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawRunsFill(
  ctx: CanvasRenderingContext2D,
  runs: PreparedRun[],
  startX: number,
  cy: number
) {
  let x = startX;
  for (const r of runs) {
    ctx.font = r.canvasFont;
    ctx.fillText(r.text, x, cy);
    x += r.width;
  }
}

function drawRunsStroke(
  ctx: CanvasRenderingContext2D,
  runs: PreparedRun[],
  startX: number,
  cy: number
) {
  let x = startX;
  for (const r of runs) {
    ctx.font = r.canvasFont;
    ctx.strokeText(r.text, x, cy);
    x += r.width;
  }
}

export function getPreviewCanvasDimensions(aspect: DetectedSequenceAspect): {
  width: number;
  height: number;
} {
  if (aspect === "9:16") return { width: 540, height: 960 };
  if (aspect === "1:1") return { width: 720, height: 720 };
  return { width: 960, height: 540 };
}

function computeWordGlowEnvelope(
  wordObj: WordTiming,
  localTimeSec: number | null,
  isForcedActive: boolean
): number {
  if (isForcedActive) return 1;
  if (localTimeSec === null) return 0;
  const s = Number(wordObj.start) || 0;
  const e = Math.max(s + 0.08, Number(wordObj.end) || s + 0.25);
  if (localTimeSec < s - 0.04 || localTimeSec > e + 0.06) return 0;
  if (localTimeSec >= s && localTimeSec <= e) {
    const dur = e - s;
    const attack = Math.min(0.06, dur * 0.28);
    const release = Math.min(0.07, dur * 0.25);
    if (localTimeSec - s < attack && attack > 0) {
      return 0.45 + 0.55 * ((localTimeSec - s) / attack);
    }
    if (e - localTimeSec < release && release > 0) {
      return 0.55 + 0.45 * ((e - localTimeSec) / release);
    }
    return 1;
  }
  if (localTimeSec < s) {
    return Math.max(0, 1 - (s - localTimeSec) / 0.04) * 0.45;
  }
  return Math.max(0, 1 - (localTimeSec - e) / 0.06) * 0.55;
}

export function drawCaptionPreviewFrame(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  options: {
    settings: CaptionStyleSettings;
    language: CaptionLanguage;
    presetId: string;
    words: WordTiming[];
    activeWordIdx: number;
    visibleCount: number;
    localTimeSec?: number;
    autoCodeSwitch?: boolean;
    loadedFonts?: Set<string>;
    previewScale?: number;
    previewOffsetY?: number;
    previewAlpha?: number;
  }
): DualFontResolution | null {
  const { settings: s, language, presetId, words, activeWordIdx, visibleCount } =
    options;
  const autoCodeSwitch = options.autoCodeSwitch !== false;
  const localTimeSec =
    typeof options.localTimeSec === "number" ? options.localTimeSec : null;
  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);

  const drawWords = words.slice(0, visibleCount);
  if (drawWords.length === 0) return null;

  const minDim = Math.min(W, H);
  const scale = H / 1080;
  const fontScale = W < H ? Math.max(0.72, W / 1080) : minDim / 1080;
  const fontSizePx = Math.max(
    14,
    Math.round((Number(s.fontSize) || 44) * fontScale * 1.35)
  );
  const fontInfo = resolveDualFonts(s, language, fontSizePx, options.loadedFonts);

  ctx.textBaseline = "middle";
  ctx.font = fontInfo.englishCanvasFont;
  const spaceW = ctx.measureText(" ").width;

  const measuredWords: LaidOutWord[] = drawWords.map((wObj) => {
    const rawRuns = splitMixedScriptRuns(wObj.word, language, autoCodeSwitch);
    let totalW = 0;
    const runs: PreparedRun[] = rawRuns.map((r) => {
      const useEng = Boolean(r.isEnglish || language === "en");
      const drawText =
        !useEng && fontInfo.useFmEncoding && containsSinhala(r.text)
          ? unicodeToFm(r.text)
          : r.text;
      const canvasFont = useEng
        ? fontInfo.englishCanvasFont
        : fontInfo.primaryCanvasFont;
      ctx.font = canvasFont;
      const w = ctx.measureText(drawText).width;
      totalW += w;
      return { text: drawText, isEnglish: useEng, canvasFont, width: w };
    });
    return { word: wObj, runs, width: totalW };
  });

  const maxWidth = W * 0.86;
  const maxLines = s.maxLines || 2;
  const lines: LaidOutWord[][] = [[]];
  if (maxLines <= 1 || measuredWords.length <= 1) {
    lines[0] = measuredWords;
  } else {
    let lineW = 0;
    for (const item of measuredWords) {
      const current = lines[lines.length - 1];
      const needed = current.length > 0 ? spaceW + item.width : item.width;
      if (current.length > 0 && lineW + needed > maxWidth && lines.length < maxLines) {
        lines.push([item]);
        lineW = item.width;
      } else {
        current.push(item);
        lineW += needed;
      }
    }
  }

  const lineHeight = Math.round(fontSizePx * 1.32);
  const lineMetrics = lines.map((lineItems) => {
    let width = 0;
    const items = lineItems.map((item, wi) => {
      const entry = { ...item, offsetX: width };
      width += item.width + (wi < lineItems.length - 1 ? spaceW : 0);
      return entry;
    });
    return { items, width };
  });

  const maxLineWidth = lineMetrics.reduce((m, l) => Math.max(m, l.width), 0);
  const blockH = lines.length * lineHeight;
  const anchorYRatio =
    s.position === "top" ? 0.16 : s.position === "center" ? 0.5 : 0.82;
  const blockCenterY = H * anchorYRatio;
  const topY = blockCenterY - blockH / 2;

  const padX = Math.round(24 * fontScale);
  const padY = Math.round(14 * fontScale);
  const alignXCenter =
    s.alignment === "left"
      ? Math.max(W * 0.08 + maxLineWidth / 2, padX + 20 * fontScale + maxLineWidth / 2)
      : s.alignment === "right"
      ? Math.min(
          W * 0.92 - maxLineWidth / 2,
          W - padX - 20 * fontScale - maxLineWidth / 2
        )
      : W / 2;

  const animScale = options.previewScale ?? 1;
  const animOffsetY = options.previewOffsetY ?? 0;
  const animAlpha = options.previewAlpha ?? 1;

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, animAlpha));
  if (animScale !== 1 || animOffsetY !== 0) {
    ctx.translate(alignXCenter, blockCenterY + animOffsetY * scale);
    ctx.scale(animScale, animScale);
    ctx.translate(-alignXCenter, -blockCenterY);
  }

  if ((Number(s.baseTintOpacity) || 0) > 0) {
    ctx.save();
    ctx.fillStyle = hexToRgba(s.baseTintColor || "#000000", s.baseTintOpacity);
    drawRoundedRect(
      ctx,
      alignXCenter - maxLineWidth / 2 - padX,
      topY - padY,
      maxLineWidth + padX * 2,
      blockH + padY * 2,
      Math.round(18 * fontScale)
    );
    ctx.fill();
    ctx.restore();
  }

  const isBoxHighlight = presetId === "box-highlight";
  const isEmphasisZoom = presetId === "emphasis-zoom";
  const strokePx = Math.max(0, (Number(s.strokeWidth) || 0) * fontScale * 1.45);
  const glowIntensity = Math.max(0, Math.min(100, Number(s.glowIntensity) || 0));
  const glowRadius = Math.max(0, Number(s.glowRadius) || 0) * fontScale * 1.1;
  const glowSpread = Math.max(0, Number(s.glowSpread) || 0);

  interface WordDraw {
    runs: PreparedRun[];
    width: number;
    x: number;
    y: number;
    isActive: boolean;
    glowStrength: number;
  }

  const wordDraws: WordDraw[] = [];
  let runningIdx = 0;
  lineMetrics.forEach((lm, lineIdx) => {
    const lineStartX =
      s.alignment === "left"
        ? alignXCenter - maxLineWidth / 2
        : s.alignment === "right"
        ? alignXCenter + maxLineWidth / 2 - lm.width
        : alignXCenter - lm.width / 2;
    const cy = topY + lineIdx * lineHeight + lineHeight / 2;
    lm.items.forEach((item) => {
      const idx = runningIdx++;
      const isForcedActive = activeWordIdx === idx;
      const envelope =
        localTimeSec !== null
          ? computeWordGlowEnvelope(item.word, localTimeSec, isForcedActive)
          : isForcedActive
          ? 1
          : 0;
      const ambientRatio =
        activeWordIdx === -1 && s.animationStyle === "glow-highlight" ? 0.35 : 0.14;
      wordDraws.push({
        runs: item.runs,
        width: item.width,
        x: lineStartX + (item.offsetX || 0),
        y: cy,
        isActive: isForcedActive || envelope >= 0.45,
        glowStrength: Math.max(envelope, ambientRatio),
      });
    });
  });

  // Pass 1: Box Highlight, Drop Shadow, Smooth Multi-Pass Optical Glow & Crisp Stroke
  wordDraws.forEach((wd) => {
    ctx.save();
    if (wd.isActive && isEmphasisZoom) {
      const cx = wd.x + wd.width / 2;
      ctx.translate(cx, wd.y);
      ctx.scale(1.13, 1.13);
      ctx.translate(-cx, -wd.y);
    }

    if (wd.isActive && isBoxHighlight) {
      ctx.save();
      ctx.fillStyle = s.highlightColor || "#2563EB";
      const pillPadX = Math.round(10 * fontScale);
      const pillPadY = Math.round(6 * fontScale);
      drawRoundedRect(
        ctx,
        wd.x - pillPadX,
        wd.y - fontSizePx * 0.56 - pillPadY * 0.4,
        wd.width + pillPadX * 2,
        fontSizePx * 1.12 + pillPadY * 0.8,
        Math.round(10 * fontScale)
      );
      ctx.fill();
      ctx.restore();
    }

    if (s.dropShadowEnabled) {
      const rad = ((Number(s.shadowAngle) || 135) * Math.PI) / 180;
      const dist = (Number(s.shadowDistance) || 0) * fontScale * 1.25;
      ctx.save();
      ctx.shadowColor = hexToRgba(s.shadowColor || "#000000", s.shadowOpacity);
      ctx.shadowBlur = (Number(s.shadowBlur) || 0) * fontScale * 1.2;
      ctx.shadowOffsetX = Math.cos(rad) * dist;
      ctx.shadowOffsetY = Math.sin(rad) * dist;
      ctx.fillStyle =
        wd.isActive && !isBoxHighlight
          ? s.highlightColor || "#FACC15"
          : s.textColor || "#FFFFFF";
      drawRunsFill(ctx, wd.runs, wd.x, wd.y);
      ctx.restore();
    }

    if (glowIntensity > 0 && glowRadius > 0 && wd.glowStrength > 0.02) {
      const normInt = (glowIntensity / 100) * wd.glowStrength;
      const spreadBoost = 1 + (Math.max(0, Math.min(100, glowSpread)) / 100) * 0.85;
      const glowColor = s.highlightColor || "#FACC15";
      const gFill =
        wd.isActive && !isBoxHighlight ? glowColor : s.textColor || "#FFFFFF";
      const passes = [
        {
          blur: Math.max(1.5, glowRadius * 0.32),
          alpha: Math.min(48, Math.round(normInt * 36)),
        },
        {
          blur: Math.max(3, glowRadius * 0.72 * spreadBoost * 0.78),
          alpha: Math.min(34, Math.round(normInt * 24)),
        },
        {
          blur: Math.max(5, glowRadius * 1.15 * spreadBoost),
          alpha: Math.min(20, Math.round(normInt * 14)),
        },
      ];
      for (const p of passes) {
        if (p.alpha <= 0) continue;
        ctx.save();
        ctx.shadowColor = hexToRgba(glowColor, p.alpha);
        ctx.shadowBlur = p.blur;
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = 0;
        ctx.fillStyle = hexToRgba(gFill, Math.min(35, p.alpha + 6));
        drawRunsFill(ctx, wd.runs, wd.x, wd.y);
        ctx.restore();
      }
    }

    if (strokePx > 0) {
      ctx.lineJoin = "round";
      ctx.miterLimit = 2;
      ctx.lineWidth = strokePx * 2;
      ctx.strokeStyle = s.strokeColor || "#000000";
      drawRunsStroke(ctx, wd.runs, wd.x, wd.y);
    }

    ctx.restore();
  });

  // Pass 2: Foreground Crisp Dual-Font Fill
  wordDraws.forEach((wd) => {
    ctx.save();
    if (wd.isActive && isEmphasisZoom) {
      const cx = wd.x + wd.width / 2;
      ctx.translate(cx, wd.y);
      ctx.scale(1.13, 1.13);
      ctx.translate(-cx, -wd.y);
    }
    ctx.fillStyle = wd.isActive
      ? isBoxHighlight
        ? "#FFFFFF"
        : s.highlightColor || "#FACC15"
      : s.textColor || "#FFFFFF";
    drawRunsFill(ctx, wd.runs, wd.x, wd.y);
    ctx.restore();
  });

  ctx.restore();
  return fontInfo;
}
