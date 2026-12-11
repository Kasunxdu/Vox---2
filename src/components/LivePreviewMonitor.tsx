import React, { useEffect, useMemo, useRef, useState } from "react";
import { Eye, EyeOff, Layers, Pause, Play, X } from "lucide-react";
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
  autoCodeSwitch: boolean;
  previewEnabled: boolean;
  settings: CaptionStyleSettings;
  selectedPresetId: string;
  clipOverrides: Record<string, PresetClipOverride>;
  selectedSegmentIds: string[];
  aspectMode: AspectRatioMode;
  detectedSequence: SequenceGeometry;
  loadedFonts: Set<string>;
  onTogglePreviewEnabled: () => void;
  onChangeAspectMode: (mode: AspectRatioMode) => void;
  onClearSelectedSegments: () => void;
  onSelectSegment: (id: string, multi?: boolean) => void;
}

export const LivePreviewMonitor: React.FC<LivePreviewMonitorProps> = ({
  language,
  segments,
  cleanFillers,
  autoCodeSwitch,
  previewEnabled,
  settings,
  selectedPresetId,
  clipOverrides,
  selectedSegmentIds,
  aspectMode,
  detectedSequence,
  loadedFonts,
  onTogglePreviewEnabled,
  onChangeAspectMode,
  onClearSelectedSegments,
  onSelectSegment,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastFrameTsRef = useRef<number | null>(null);

  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [playheadTime, setPlayheadTime] = useState<number>(0);

  const primarySelectedId =
    selectedSegmentIds.length > 0 ? selectedSegmentIds[0] : null;
  const seqFps = Number(detectedSequence.fps) > 0 ? Number(detectedSequence.fps) : 25;

  const totalDuration = useMemo(() => {
    if (segments.length === 0) return 3;
    const offset =
      (Number(settings.timingOffset) || 0) +
      (Number(settings.syncOffsetMs) || 0) / 1000;
    return segments.reduce(
      (maxEnd, s) => Math.max(maxEnd, Math.max(0.25, s.end + offset)),
      0.5
    );
  }, [segments, settings.timingOffset, settings.syncOffsetMs]);

  useEffect(() => {
    if (!previewEnabled && isPlaying) {
      setIsPlaying(false);
    }
  }, [previewEnabled, isPlaying]);

  useEffect(() => {
    if (!primarySelectedId) return;
    const seg = segments.find((s) => s.id === primarySelectedId);
    if (!seg) return;
    const offset =
      (Number(settings.timingOffset) || 0) +
      (Number(settings.syncOffsetMs) || 0) / 1000;
    const start = Math.max(0, seg.start + offset);
    const end = Math.max(start + 0.2, seg.end + offset);
    if (playheadTime < start || playheadTime > end) {
      setPlayheadTime(Number(((start + end) * 0.5).toFixed(2)));
    }
  }, [
    primarySelectedId,
    segments,
    settings.timingOffset,
    settings.syncOffsetMs,
    playheadTime,
  ]);

  const effectiveAspect: DetectedSequenceAspect =
    aspectMode === "auto" ? detectedSequence.aspect : aspectMode;

  const canvasDims = useMemo(
    () => getPreviewCanvasDimensions(effectiveAspect),
    [effectiveAspect]
  );

  const activeSegmentInfo = useMemo(() => {
    if (segments.length === 0) return null;
    const offset =
      (Number(settings.timingOffset) || 0) +
      (Number(settings.syncOffsetMs) || 0) / 1000;
    const byId = primarySelectedId
      ? segments.findIndex((s) => s.id === primarySelectedId)
      : -1;
    let idx = segments.findIndex((s) => {
      const st = Math.max(0, s.start + offset);
      const en = Math.max(st + 0.04, s.end + offset);
      return playheadTime >= st && playheadTime <= en;
    });
    if (idx < 0) {
      if (isPlaying || playheadTime > 0.001) {
        if (!isPlaying && byId >= 0) {
          idx = byId;
        } else {
          return null;
        }
      } else {
        idx = byId >= 0 ? byId : 0;
      }
    }
    const seg = segments[idx];
    return { seg, index: idx };
  }, [
    segments,
    primarySelectedId,
    playheadTime,
    isPlaying,
    settings.timingOffset,
    settings.syncOffsetMs,
  ]);

  const activeOverride = activeSegmentInfo
    ? clipOverrides[activeSegmentInfo.seg.id]
    : undefined;
  const effectiveSettings: CaptionStyleSettings = useMemo(
    () => (activeOverride ? { ...settings, ...activeOverride } : settings),
    [settings, activeOverride]
  );
  const effectivePresetId = activeOverride?.presetId || selectedPresetId;

  useEffect(() => {
    if (!previewEnabled) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    if (!activeSegmentInfo) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }

    const { seg } = activeSegmentInfo;
    const words = buildSegmentWordTimings(seg, cleanFillers, language, seqFps);
    if (words.length === 0) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }

    const offset =
      (Number(effectiveSettings.timingOffset) || 0) +
      (Number(effectiveSettings.syncOffsetMs) || 0) / 1000;
    const localTime = Math.max(0, playheadTime - offset);
    const insideActiveSeg =
      localTime >= seg.start - 0.02 && localTime <= seg.end + 0.02;
    let activeWordIdx = -1;
    let visibleCount = words.length;

    if (effectivePresetId === "typewriter") {
      visibleCount = insideActiveSeg
        ? words.filter((w) => localTime >= w.start).length || 1
        : words.length;
      activeWordIdx = Math.max(0, visibleCount - 1);
    } else if (
      effectiveSettings.animationStyle === "glow-highlight" ||
      effectivePresetId === "box-highlight" ||
      effectivePresetId === "emphasis-zoom"
    ) {
      activeWordIdx = words.findIndex(
        (w) => localTime >= w.start && localTime <= w.end
      );
      if (activeWordIdx < 0 && !isPlaying && !insideActiveSeg) {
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
      localTimeSec: insideActiveSeg ? localTime : undefined,
      autoCodeSwitch,
      loadedFonts,
      previewScale,
      previewOffsetY,
      previewAlpha,
    });
  }, [
    previewEnabled,
    activeSegmentInfo,
    cleanFillers,
    autoCodeSwitch,
    effectivePresetId,
    effectiveSettings,
    isPlaying,
    language,
    loadedFonts,
    playheadTime,
    canvasDims,
    seqFps,
  ]);

  useEffect(() => {
    if (!isPlaying || !previewEnabled) {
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
  }, [isPlaying, previewEnabled, totalDuration]);

  const selectedIndices = useMemo(
    () =>
      selectedSegmentIds
        .map((id) => segments.findIndex((s) => s.id === id))
        .filter((i) => i >= 0)
        .map((i) => `#${i + 1}`),
    [selectedSegmentIds, segments]
  );

  const isFmTarget =
    language === "si" && isFmLegacyFont(effectiveSettings.fontFamily);
  const trackLayer = activeSegmentInfo?.seg.trackLayer === 1 ? 1 : 0;
  const playheadPct =
    totalDuration > 0
      ? Math.min(100, Math.max(0, (playheadTime / totalDuration) * 100))
      : 0;

  return (
    <div className="flex flex-col gap-2.5">
      {/* Top Bar: Preview ON/OFF + Aspect Switcher + Seq Readout */}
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
              {mode === "auto" ? "Auto" : mode}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          <span className="font-mono-tabular text-[10px] px-2 py-0.5 rounded-full bg-white/[0.06] border border-white/[0.10] text-white/75">
            {effectiveAspect} ·{" "}
            {Math.abs(seqFps - 23.976) < 0.01
              ? "23.976"
              : Math.abs(seqFps - 29.97) < 0.01
              ? "29.97"
              : Math.abs(seqFps - 59.94) < 0.01
              ? "59.94"
              : Math.abs(seqFps - Math.round(seqFps)) < 0.01
              ? String(Math.round(seqFps))
              : seqFps.toFixed(2)}
            fps
          </span>
          <button
            type="button"
            onClick={onTogglePreviewEnabled}
            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] border transition-colors whitespace-nowrap ${
              previewEnabled
                ? "bg-[#3B82F6]/20 border-[#60A5FA]/45 text-blue-100"
                : "bg-black/35 border-white/[0.12] text-white/55 hover:text-white"
            }`}
            title="Toggle Live Caption Preview Canvas ON/OFF"
          >
            {previewEnabled ? (
              <Eye className="w-3 h-3" />
            ) : (
              <EyeOff className="w-3 h-3" />
            )}
            {previewEnabled ? "Preview ON" : "Preview OFF"}
          </button>
        </div>
      </div>

      {/* Selected In-Place Clip Banner */}
      {selectedIndices.length > 0 && (
        <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-[#3B82F6]/15 border border-[#60A5FA]/45 text-[10.5px] text-blue-100">
          <span className="flex items-center gap-1.5 truncate">
            <Layers className="w-3.5 h-3.5 text-[#93C5FD] shrink-0" />
            <span className="truncate">
              Editing Clip{selectedIndices.length > 1 ? "s" : ""}{" "}
              <strong>{selectedIndices.join(", ")}</strong> In Place
            </span>
          </span>
          <button
            type="button"
            onClick={onClearSelectedSegments}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/10 hover:bg-white/20 text-[10px] text-white shrink-0"
          >
            <X className="w-2.5 h-2.5" />
            Deselect
          </button>
        </div>
      )}

      {/* Aspect-Aware Monitor Stage */}
      {previewEnabled ? (
        <div className="relative w-full rounded-2xl bg-[#06070A] border border-white/[0.12] p-2.5 flex items-center justify-center overflow-hidden">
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
            onClick={(e) => {
              if (activeSegmentInfo) {
                onSelectSegment(
                  activeSegmentInfo.seg.id,
                  e.ctrlKey || e.metaKey
                );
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
      ) : (
        <div className="rounded-2xl bg-black/35 border border-white/[0.08] px-3 py-5 text-center text-[11px] text-white/55">
          Live Caption Preview is turned OFF. Style edits still update selected clips immediately without re-generating words.
        </div>
      )}

      {/* Transport Scrubber & Active Dual-Font / Track Readout */}
      {previewEnabled && (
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
            style={{
              background: `linear-gradient(90deg, rgba(96,165,250,0.85) ${playheadPct}%, rgba(255,255,255,0.14) ${playheadPct}%)`,
            }}
            className="lg-range flex-1"
            aria-label="Preview playhead"
          />
          <span className="font-mono-tabular text-[10px] text-white/65 shrink-0">
            {formatTimecode(playheadTime)} / {formatTimecode(totalDuration)}
          </span>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px] text-white/55 px-0.5">
        <span>
          Dual-Font:{" "}
          <strong className="text-white/85">{effectiveSettings.fontFamily}</strong>
          {language !== "en" && autoCodeSwitch && (
            <>
              {" + "}
              <strong className="text-[#93C5FD]">
                {effectiveSettings.englishFontFamily || "Segoe UI"}
              </strong>
            </>
          )}
        </span>
        <span className="flex items-center gap-1.5">
          <span
            className={`px-1.5 py-0.5 rounded text-[9.5px] border ${
              trackLayer === 1
                ? "bg-amber-500/15 border-amber-400/35 text-amber-200"
                : "bg-white/[0.06] border-white/[0.10] text-white/70"
            }`}
          >
            {trackLayer === 1 ? "Upper Layer (V+2)" : "Base Layer (V+1)"}
          </span>
          {isFmTarget && (
            <span className="text-emerald-300/85">FM Primary</span>
          )}
        </span>
      </div>
    </div>
  );
};
