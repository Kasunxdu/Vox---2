import React, { useEffect, useMemo, useRef, useState } from "react";
import { Layers, Pause, Play, X } from "lucide-react";
import {
  AspectRatioMode,
  CaptionLanguage,
  CaptionSegment,
  CaptionStyleSettings,
  DetectedSequenceAspect,
  PresetClipOverride,
  SequenceGeometry,
} from "../types/caption";
import { formatTimecode } from "../utils/captions";
import {
  buildSegmentWordTimings,
  drawCaptionPreviewFrame,
  getPreviewCanvasDimensions,
} from "../utils/canvasCaptionRenderer";
import { isFmLegacyFont } from "../utils/sinhalaFmConverter";

interface LivePreviewMonitorProps {
  language: CaptionLanguage;
  segments: CaptionSegment[];
  cleanFillers: boolean;
  settings: CaptionStyleSettings;
  selectedPresetId: string;
  clipOverrides: Record<string, PresetClipOverride>;
  selectedSegmentId: string | null;
  aspectMode: AspectRatioMode;
  detectedSequence: SequenceGeometry;
  loadedFonts: Set<string>;
  onChangeAspectMode: (mode: AspectRatioMode) => void;
  onClearSelectedSegment: () => void;
  onSelectSegment: (id: string | null) => void;
}

export const LivePreviewMonitor: React.FC<LivePreviewMonitorProps> = ({
  language,
  segments,
  cleanFillers,
  settings,
  selectedPresetId,
  clipOverrides,
  selectedSegmentId,
  aspectMode,
  detectedSequence,
  loadedFonts,
  onChangeAspectMode,
  onClearSelectedSegment,
  onSelectSegment,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastFrameTsRef = useRef<number | null>(null);

  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [playheadTime, setPlayheadTime] = useState<number>(0);

  const totalDuration = useMemo(() => {
    if (segments.length === 0) return 3;
    const offset = Number(settings.timingOffset) || 0;
    return segments.reduce(
      (maxEnd, s) => Math.max(maxEnd, Math.max(0.25, s.end + offset)),
      0.5
    );
  }, [segments, settings.timingOffset]);

  // Keep playhead within valid segment bounds when selecting a clip in place
  useEffect(() => {
    if (!selectedSegmentId) return;
    const seg = segments.find((s) => s.id === selectedSegmentId);
    if (!seg) return;
    const offset = Number(settings.timingOffset) || 0;
    const start = Math.max(0, seg.start + offset);
    const end = Math.max(start + 0.2, seg.end + offset);
    if (playheadTime < start || playheadTime > end) {
      setPlayheadTime(Number(((start + end) * 0.5).toFixed(2)));
    }
  }, [selectedSegmentId, segments, settings.timingOffset, playheadTime]);

  const effectiveAspect: DetectedSequenceAspect =
    aspectMode === "auto" ? detectedSequence.aspect : aspectMode;

  const canvasDims = useMemo(
    () => getPreviewCanvasDimensions(effectiveAspect),
    [effectiveAspect]
  );

  // Determine active segment at playhead (prefer clicked segment when paused inside or fallback)
  const activeSegmentInfo = useMemo(() => {
    if (segments.length === 0) return null;
    const offset = Number(settings.timingOffset) || 0;
    const byId = selectedSegmentId
      ? segments.findIndex((s) => s.id === selectedSegmentId)
      : -1;
    let idx = segments.findIndex((s) => {
      const st = Math.max(0, s.start + offset);
      const en = Math.max(st + 0.2, s.end + offset);
      return playheadTime >= st && playheadTime <= en;
    });
    if (idx < 0) {
      idx = byId >= 0 ? byId : 0;
    }
    const seg = segments[idx];
    return { seg, index: idx };
  }, [segments, selectedSegmentId, playheadTime, settings.timingOffset]);

  const activeOverride = activeSegmentInfo
    ? clipOverrides[activeSegmentInfo.seg.id]
    : undefined;
  const effectiveSettings: CaptionStyleSettings = useMemo(
    () =>
      activeOverride
        ? { ...settings, ...activeOverride }
        : settings,
    [settings, activeOverride]
  );
  const effectivePresetId = activeOverride?.presetId || selectedPresetId;

  // Render canvas frame whenever state/playhead/styles change
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    if (!activeSegmentInfo) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }

    const { seg } = activeSegmentInfo;
    const words = buildSegmentWordTimings(seg, cleanFillers, language);
    if (words.length === 0) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }

    const offset = Number(effectiveSettings.timingOffset) || 0;
    const localTime = Math.max(0, playheadTime - offset);
    let activeWordIdx = -1;
    let visibleCount = words.length;

    if (effectivePresetId === "typewriter") {
      visibleCount = words.filter((w) => localTime >= w.start).length || 1;
      activeWordIdx = Math.max(0, visibleCount - 1);
    } else if (
      effectiveSettings.animationStyle === "glow-highlight" ||
      effectivePresetId === "box-highlight" ||
      effectivePresetId === "emphasis-zoom"
    ) {
      activeWordIdx = words.findIndex(
        (w) => localTime >= w.start && localTime <= w.end
      );
      if (activeWordIdx < 0) {
        activeWordIdx = Math.min(words.length - 1, Math.floor(words.length / 2));
      }
    }

    const segStart = Math.max(0, seg.start + offset);
    const elapsed = Math.max(0, playheadTime - segStart);
    const speed = Math.max(0.5, Number(effectiveSettings.animationSpeed) || 1);
    const animT = Math.min(1, elapsed / Math.max(0.06, 0.22 / speed));

    let previewScale = 1;
    let previewOffsetY = 0;
    let previewAlpha = 1;
    if (isPlaying) {
      if (effectiveSettings.animationStyle === "pop") {
        previewScale = 0.88 + 0.12 * animT;
        previewAlpha = Math.min(1, animT * 1.4);
      } else if (effectiveSettings.animationStyle === "slide") {
        previewOffsetY = (1 - animT) * 28;
        previewAlpha = Math.min(1, animT * 1.3);
      } else if (effectiveSettings.animationStyle === "fade") {
        previewAlpha = Math.min(1, animT);
      }
    }

    drawCaptionPreviewFrame(canvas, ctx, {
      settings: effectiveSettings,
      language,
      presetId: effectivePresetId,
      words,
      activeWordIdx,
      visibleCount,
      loadedFonts,
      previewScale,
      previewOffsetY,
      previewAlpha,
    });
  }, [
    activeSegmentInfo,
    cleanFillers,
    effectivePresetId,
    effectiveSettings,
    isPlaying,
    language,
    loadedFonts,
    playheadTime,
    canvasDims,
  ]);

  // 60fps playback ticker
  useEffect(() => {
    if (!isPlaying) {
      lastFrameTsRef.current = null;
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      return;
    }

    const tick = (ts: number) => {
      if (lastFrameTsRef.current === null) {
        lastFrameTsRef.current = ts;
      }
      const dt = (ts - lastFrameTsRef.current) / 1000;
      lastFrameTsRef.current = ts;
      setPlayheadTime((prev) => {
        const next = prev + dt;
        return next >= totalDuration ? 0 : next;
      });
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, [isPlaying, totalDuration]);

  const selectedIdx = selectedSegmentId
    ? segments.findIndex((s) => s.id === selectedSegmentId)
    : -1;

  const isFmTarget =
    language === "si" && isFmLegacyFont(effectiveSettings.fontFamily);

  return (
    <div className="flex flex-col gap-2.5">
      {/* Top Bar: Auto / 16:9 / 9:16 / 1:1 Aspect Switcher + Detected Readout */}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="inline-flex items-center gap-1 bg-black/35 border border-white/[0.08] rounded-xl p-0.5">
          {(["auto", "16:9", "9:16", "1:1"] as AspectRatioMode[]).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => onChangeAspectMode(mode)}
              className={`px-2 py-0.5 rounded-lg text-[10px] transition-all whitespace-nowrap ${
                aspectMode === mode
                  ? "bg-white/[0.16] text-white font-semibold shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]"
                  : "text-white/55 hover:text-white"
              }`}
            >
              {mode === "auto" ? "Auto (Seq)" : mode}
            </button>
          ))}
        </div>

        <span className="font-mono-tabular text-[10px] px-2 py-0.5 rounded-full bg-white/[0.06] border border-white/[0.10] text-white/75">
          {aspectMode === "auto" ? "Detected " : ""}
          {effectiveAspect} · {detectedSequence.width}×{detectedSequence.height}
        </span>
      </div>

      {/* Selected In-Place Clip Banner */}
      {selectedSegmentId && selectedIdx >= 0 && (
        <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-[#3B82F6]/15 border border-[#60A5FA]/45 text-[10.5px] text-blue-100">
          <span className="flex items-center gap-1.5 truncate">
            <Layers className="w-3.5 h-3.5 text-[#93C5FD] shrink-0" />
            <span className="truncate">
              Editing Clip <strong>#{selectedIdx + 1}</strong> In Place (no duplicate/regen)
            </span>
          </span>
          <button
            type="button"
            onClick={onClearSelectedSegment}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/10 hover:bg-white/20 text-[10px] text-white shrink-0"
          >
            <X className="w-2.5 h-2.5" />
            Edit All
          </button>
        </div>
      )}

      {/* Aspect-Aware Monitor Stage */}
      <div className="relative w-full rounded-2xl bg-[#06070A] border border-white/[0.12] p-2.5 flex items-center justify-center overflow-hidden">
        {/* Subtle broadcast safe grid backdrop */}
        <div
          className={`relative w-full flex items-center justify-center rounded-xl overflow-hidden border border-white/[0.10] shadow-inner ${
            effectiveAspect === "9:16"
              ? "aspect-[9/16] max-h-[290px] w-auto"
              : effectiveAspect === "1:1"
              ? "aspect-square max-h-[250px] w-auto"
              : "aspect-video"
          }`}
          style={{
            background:
              "radial-gradient(circle at 50% 35%, rgba(59,130,246,0.14), rgba(8,9,13,0.96) 72%), repeating-linear-gradient(0deg, rgba(255,255,255,0.02) 0px, rgba(255,255,255,0.02) 1px, transparent 1px, transparent 24px), repeating-linear-gradient(90deg, rgba(255,255,255,0.02) 0px, rgba(255,255,255,0.02) 1px, transparent 1px, transparent 24px)",
          }}
          onClick={() => {
            if (activeSegmentInfo && !selectedSegmentId) {
              onSelectSegment(activeSegmentInfo.seg.id);
            }
          }}
          title="Click monitor or a transcript line to target a clip in place"
        >
          <canvas
            ref={canvasRef}
            width={canvasDims.width}
            height={canvasDims.height}
            className="w-full h-full object-contain cursor-pointer"
          />
        </div>
      </div>

      {/* Transport Scrubber & Active Dual-Font Readout */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setIsPlaying((p) => !p)}
          className="liquid-glass-btn w-7 h-7 rounded-full flex items-center justify-center text-white shrink-0"
          aria-label={isPlaying ? "Pause preview" : "Play preview"}
        >
          {isPlaying ? (
            <Pause className="w-3.5 h-3.5" />
          ) : (
            <Play className="w-3.5 h-3.5 ml-0.5" />
          )}
        </button>
        <input
          type="range"
          min={0}
          max={totalDuration}
          step={0.02}
          value={Math.min(playheadTime, totalDuration)}
          onChange={(e) => {
            setIsPlaying(false);
            setPlayheadTime(Number(e.target.value));
          }}
          className="flex-1 accent-[#60A5FA] h-1.5 cursor-pointer"
          aria-label="Preview playhead"
        />
        <span className="font-mono-tabular text-[10px] text-white/65 shrink-0">
          {formatTimecode(playheadTime)} / {formatTimecode(totalDuration)}
        </span>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px] text-white/55 px-0.5">
        <span>
          Dual-Font:{" "}
          <strong className="text-white/85">{effectiveSettings.fontFamily}</strong>
          {language !== "en" && (
            <>
              {" + "}
              <strong className="text-[#93C5FD]">
                {effectiveSettings.englishFontFamily || "Segoe UI"}
              </strong>
            </>
          )}
        </span>
        {isFmTarget && (
          <span className="text-emerald-300/85">FM Legacy Active</span>
        )}
      </div>
    </div>
  );
};
