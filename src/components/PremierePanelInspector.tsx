import React, { useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FolderOpen,
  Layers,
  RefreshCw,
  Save,
  Trash2,
  Upload,
} from "lucide-react";
import {
  AnimationStyle,
  AspectRatioMode,
  AudioSourceMode,
  CaptionLanguage,
  CaptionSegment,
  CaptionStyleSettings,
  CustomUserPreset,
  PacingMode,
  PresetClipOverride,
  ScreenPosition,
  SequenceGeometry,
  TextAlignment,
} from "../types/caption";
import { CAPTION_STYLE_PRESETS, ENGLISH_FONT_OPTIONS } from "../data/presets";
import { GeminiModelOption } from "../data/models";
import { TranscriptEditor } from "./TranscriptEditor";
import { LivePreviewMonitor } from "./LivePreviewMonitor";
import {
  getFmDisplayAlias,
  isFmLegacyFont,
  splitMixedScriptRuns,
} from "../utils/sinhalaFmConverter";

export interface PremiereTargetInfo {
  hostConnected: boolean;
  status: "ok" | "warn";
  label: string;
  detail: string;
}

interface PremierePanelInspectorProps {
  language: CaptionLanguage;
  sourceMode: AudioSourceMode;
  localMediaFile: File | null;
  premiereTarget: PremiereTargetInfo;
  selectedPresetId: string;
  settings: CaptionStyleSettings;
  availableFonts: string[];
  scannedFontCount: number;
  loadedFonts: Set<string>;
  segments: CaptionSegment[];
  cleanFillers: boolean;
  autoCodeSwitch: boolean;
  pacingMode: PacingMode;
  previewEnabled: boolean;
  hasGenerated: boolean;
  customPresets: CustomUserPreset[];
  selectedSegmentIds: string[];
  clipOverrides: Record<string, PresetClipOverride>;
  aspectMode: AspectRatioMode;
  detectedSequence: SequenceGeometry;
  apiConnected: boolean;
  testingConnection: boolean;
  connectionNote: string | null;
  transcribing: boolean;
  progress: number;
  statusMessage: string;
  statusIsError: boolean;
  selectedModel: string;
  availableModels: GeminiModelOption[];
  timelineAppliedMessage: string | null;
  onChangeLanguage: (lang: CaptionLanguage) => void;
  onChangeSourceMode: (mode: AudioSourceMode) => void;
  onSelectLocalMediaFile: (file: File | null) => void;
  onChangeAspectMode: (mode: AspectRatioMode) => void;
  onTogglePreviewEnabled: () => void;
  onToggleAutoCodeSwitch: () => void;
  onChangePacingMode: (mode: PacingMode) => void;
  onRefreshPremiereTarget: () => void;
  onScanLocalFonts: () => void;
  onLoadFontFile: (file: File) => void;
  onChangeModel: (model: string) => void;
  onAddCustomModel: (rawModel: string) => void;
  onGenerateCaptions: () => void;
  onCancelTranscription: () => void;
  onTestConnection: () => void;
  onSelectPreset: (presetId: string) => void;
  onUpdateSetting: <K extends keyof CaptionStyleSettings>(
    key: K,
    val: CaptionStyleSettings[K]
  ) => void;
  onApplyStyleToAllClips: () => void;
  onSaveCustomPreset: (name: string) => void;
  onLoadCustomPreset: (preset: CustomUserPreset) => void;
  onDeleteCustomPreset: (id: string) => void;
  onToggleCleanFillers: (val: boolean) => void;
  onSelectSegment: (id: string, multi?: boolean) => void;
  onClearSelectedSegments: () => void;
  onUpdateSegment: (id: string, patch: Partial<CaptionSegment>) => void;
  onUpdateSingleWord: (segId: string, wordIdx: number, nextWord: string) => void;
  onDeleteSegment: (id: string) => void;
  onAddSegment: () => void;
  onExportSrt: () => void;
  onExportJson: () => void;
  onApplyToTimeline: () => void;
}

interface AccordionSectionProps {
  title: string;
  defaultOpen?: boolean;
  rightLabel?: string;
  children: React.ReactNode;
}

const AccordionSection: React.FC<AccordionSectionProps> = ({
  title,
  defaultOpen = true,
  rightLabel,
  children,
}) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="liquid-glass-card rounded-2xl overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full px-3.5 py-2.5 bg-white/[0.03] hover:bg-white/[0.06] flex items-center justify-between text-left border-b border-white/[0.07] transition-colors"
      >
        <span className="flex items-center gap-1.5 text-[11.5px] font-semibold text-white/95">
          {open ? (
            <ChevronDown className="w-3.5 h-3.5 text-white/55" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5 text-white/55" />
          )}
          {title}
        </span>
        {rightLabel && (
          <span className="text-[10.5px] text-white/55">{rightLabel}</span>
        )}
      </button>
      {open && <div className="p-3 flex flex-col gap-3">{children}</div>}
    </div>
  );
};

interface LiquidColorPillProps {
  label: string;
  value: string;
  onChange: (hex: string) => void;
}

const LiquidColorPill: React.FC<LiquidColorPillProps> = ({
  label,
  value,
  onChange,
}) => {
  const normalized = /^#[0-9A-Fa-f]{6}$/.test(value) ? value : "#FFFFFF";
  return (
    <label className="lg-color-pill">
      <span className="text-[11px] text-white/85 truncate">{label}</span>
      <span className="flex items-center gap-1.5 shrink-0">
        <span className="font-mono-tabular text-[10px] text-white/60 uppercase">
          {normalized}
        </span>
        <span
          className="lg-color-orb"
          style={{
            backgroundColor: normalized,
            boxShadow: `0 0 12px ${normalized}55`,
          }}
        />
      </span>
      <input
        type="color"
        value={normalized}
        onChange={(e) => onChange(e.target.value)}
        className="absolute inset-0 opacity-0 w-full h-full cursor-pointer"
        aria-label={label}
      />
    </label>
  );
};

interface LiquidRangeProps {
  min: number;
  max: number;
  step?: number;
  value: number;
  onChange: (value: number) => void;
  ariaLabel: string;
}

const LiquidRange: React.FC<LiquidRangeProps> = ({
  min,
  max,
  step = 1,
  value,
  onChange,
  ariaLabel,
}) => {
  const span = max - min || 1;
  const pct = Math.min(100, Math.max(0, ((value - min) / span) * 100));
  return (
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      style={{
        background: `linear-gradient(90deg, rgba(96,165,250,0.85) ${pct}%, rgba(255,255,255,0.14) ${pct}%)`,
      }}
      className="lg-range"
      aria-label={ariaLabel}
    />
  );
};

export const PremierePanelInspector: React.FC<PremierePanelInspectorProps> = ({
  language,
  sourceMode,
  localMediaFile,
  premiereTarget,
  selectedPresetId,
  settings,
  availableFonts,
  scannedFontCount,
  loadedFonts,
  segments,
  cleanFillers,
  autoCodeSwitch,
  pacingMode,
  previewEnabled,
  hasGenerated,
  customPresets,
  selectedSegmentIds,
  clipOverrides,
  aspectMode,
  detectedSequence,
  apiConnected,
  testingConnection,
  connectionNote,
  transcribing,
  progress,
  statusMessage,
  statusIsError,
  selectedModel,
  availableModels,
  timelineAppliedMessage,
  onChangeLanguage,
  onChangeSourceMode,
  onSelectLocalMediaFile,
  onChangeAspectMode,
  onTogglePreviewEnabled,
  onToggleAutoCodeSwitch,
  onChangePacingMode,
  onRefreshPremiereTarget,
  onScanLocalFonts,
  onLoadFontFile,
  onChangeModel,
  onAddCustomModel,
  onGenerateCaptions,
  onCancelTranscription,
  onTestConnection,
  onSelectPreset,
  onUpdateSetting,
  onApplyStyleToAllClips,
  onSaveCustomPreset,
  onLoadCustomPreset,
  onDeleteCustomPreset,
  onToggleCleanFillers,
  onSelectSegment,
  onClearSelectedSegments,
  onUpdateSegment,
  onUpdateSingleWord,
  onDeleteSegment,
  onAddSegment,
  onExportSrt,
  onExportJson,
  onApplyToTimeline,
}) => {
  const [customFontInput, setCustomFontInput] = useState("");
  const [customEnglishFontInput, setCustomEnglishFontInput] = useState("");
  const [customModelDraft, setCustomModelDraft] = useState("");
  const [newPresetName, setNewPresetName] = useState("");
  const fontFileRef = useRef<HTMLInputElement>(null);
  const localMediaRef = useRef<HTMLInputElement>(null);

  const primarySelectedId =
    selectedSegmentIds.length > 0 ? selectedSegmentIds[0] : null;
  const activeOverride = primarySelectedId
    ? clipOverrides[primarySelectedId]
    : undefined;
  const effectiveSettings: CaptionStyleSettings = useMemo(
    () => (activeOverride ? { ...settings, ...activeOverride } : settings),
    [settings, activeOverride]
  );
  const effectivePresetId = activeOverride?.presetId || selectedPresetId;

  const englishFontList = useMemo(() => {
    const merged = Array.from(
      new Set([
        ...ENGLISH_FONT_OPTIONS,
        ...availableFonts.filter((f) => !isFmLegacyFont(f)),
      ])
    );
    if (
      effectiveSettings.englishFontFamily &&
      !merged.includes(effectiveSettings.englishFontFamily)
    ) {
      merged.unshift(effectiveSettings.englishFontFamily);
    }
    return merged;
  }, [availableFonts, effectiveSettings.englishFontFamily]);

  const primaryFontLabel =
    language === "ta"
      ? "Tamil Caption Font"
      : language === "en"
      ? "English Caption Font"
      : "Sinhala Font (FM Primary)";

  const generateLabel =
    language === "en"
      ? "Generate English Captions"
      : language === "ta"
      ? "Generate Tamil Captions"
      : "Generate Sinhala Captions";

  const selectedIndices = useMemo(
    () =>
      selectedSegmentIds
        .map((id) => segments.findIndex((s) => s.id === id))
        .filter((i) => i >= 0)
        .map((i) => `#${i + 1}`),
    [selectedSegmentIds, segments]
  );

  const seqFps = Number(detectedSequence.fps) > 0 ? Number(detectedSequence.fps) : 25;
  const syncOffsetMs = Number(effectiveSettings.syncOffsetMs) || 0;
  const syncOffsetFrames = Math.round((syncOffsetMs / 1000) * seqFps);

  const isFmPrimary =
    language === "si" && isFmLegacyFont(effectiveSettings.fontFamily);

  return (
    <div className="liquid-glass-shell w-full max-w-[504px] mx-auto rounded-3xl flex flex-col overflow-hidden">
      {/* Liquid Glass Header */}
      <header className="bg-white/[0.04] border-b border-white/[0.10] px-4 py-3 flex items-center justify-between gap-3 shrink-0">
        <div className="w-[225px] sm:w-[255px] h-[60px] overflow-hidden flex items-center justify-center shrink-0">
          <img
            src="/assets/aistudio/Vox_Logo_8958bd17.png"
            alt="VoXසිංහල by kxcore"
            className="w-full h-auto max-w-none select-none pointer-events-none"
          />
        </div>

        <div className="flex flex-col items-end gap-1.5 shrink-0">
          <span
            className={`text-[11px] font-semibold ${
              apiConnected ? "text-emerald-300" : "text-amber-300"
            }`}
          >
            {apiConnected ? "Connected" : "Offline"}
          </span>
          <button
            type="button"
            onClick={onTestConnection}
            disabled={testingConnection}
            className="liquid-glass-btn inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] text-white/90 disabled:opacity-50 whitespace-nowrap"
          >
            <RefreshCw
              className={`w-3 h-3 ${testingConnection ? "animate-spin" : ""}`}
            />
            Test Connection
          </button>
        </div>
      </header>

      {/* Panel Body */}
      <div className="p-3.5 flex flex-col gap-3">
        {connectionNote && (
          <div className="text-[11px] px-3 py-1.5 rounded-xl bg-black/30 border border-white/[0.10] text-white/85">
            {connectionNote}
          </div>
        )}

        {/* 1. Audio Source & Transcription (Generate Button Only) */}
        <AccordionSection
          title="Audio Source & Transcription"
          rightLabel="Generate Only"
        >
          {/* Language Selector */}
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-white/65 shrink-0">Language</span>
            <div className="flex-1 grid grid-cols-3 gap-1 bg-black/30 p-1 border border-white/[0.08] rounded-xl">
              {(["si", "en", "ta"] as CaptionLanguage[]).map((lang) => (
                <button
                  key={lang}
                  type="button"
                  onClick={() => onChangeLanguage(lang)}
                  className={`py-1 px-2 rounded-lg text-[10.5px] transition-all whitespace-nowrap ${
                    language === lang
                      ? "bg-white/[0.16] text-white font-semibold shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]"
                      : "text-white/55 hover:text-white"
                  }`}
                >
                  {lang === "si" ? "සිංහල" : lang === "ta" ? "தமிழ்" : "English"}
                </button>
              ))}
            </div>
          </div>

          {/* Audio Source Mode */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 bg-black/30 p-1 border border-white/[0.08] rounded-xl">
            {(
              [
                { id: "selected_clips", label: "Clips" },
                { id: "selected_sequence", label: "Sequence" },
                { id: "in_out_range", label: "In-Out" },
                { id: "local_file", label: "Local File" },
              ] as Array<{ id: AudioSourceMode; label: string }>
            ).map((src) => (
              <button
                key={src.id}
                type="button"
                onClick={() => onChangeSourceMode(src.id)}
                className={`py-1.5 px-2 rounded-lg text-[10.5px] transition-all whitespace-nowrap ${
                  sourceMode === src.id
                    ? "bg-white/[0.16] text-white font-semibold shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]"
                    : "text-white/55 hover:text-white"
                }`}
              >
                {src.label}
              </button>
            ))}
          </div>

          {sourceMode === "local_file" && (
            <div className="flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 bg-black/25 border border-white/[0.10]">
              <input
                ref={localMediaRef}
                type="file"
                accept="audio/*,video/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0] || null;
                  onSelectLocalMediaFile(file);
                }}
              />
              <span className="text-[10.5px] text-white/75 truncate">
                {localMediaFile
                  ? `${localMediaFile.name} (${Math.max(
                      1,
                      Math.round(localMediaFile.size / 1024)
                    )} KB)`
                  : "Pick an audio/video file for Gemini transcription"}
              </span>
              <button
                type="button"
                onClick={() => localMediaRef.current?.click()}
                className="liquid-glass-btn inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] text-white shrink-0 whitespace-nowrap"
              >
                <Upload className="w-3 h-3" />
                Choose File
              </button>
            </div>
          )}

          {/* Premiere Target Context */}
          <div
            className={`flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 bg-black/25 border ${
              premiereTarget.status === "warn"
                ? "border-amber-400/35"
                : "border-white/[0.09]"
            }`}
          >
            <div className="min-w-0 flex flex-col gap-0.5">
              <div className="flex items-center gap-1.5">
                {premiereTarget.status === "warn" ? (
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#93C5FD] shrink-0" />
                )}
                <span className="text-[10px] font-semibold text-white/90 truncate">
                  {premiereTarget.label}
                </span>
              </div>
              <span className="text-[10px] text-white/55 truncate">
                {premiereTarget.detail}
              </span>
            </div>
            <button
              type="button"
              onClick={onRefreshPremiereTarget}
              className="liquid-glass-btn px-2.5 py-1 rounded-full text-[10px] text-white/85 shrink-0 whitespace-nowrap"
              title="Re-check Premiere Pro active selection or In-Out range"
            >
              Refresh
            </button>
          </div>

          {/* Model + Adaptive Pacing */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-[11px] text-white/65 shrink-0">
                Gemini Model
              </label>
              <select
                value={selectedModel}
                onChange={(e) => onChangeModel(e.target.value)}
                className="flex-1 bg-black/30 border border-white/[0.12] rounded-xl px-2.5 py-1.5 text-[11px] text-white focus:outline-none focus:border-white/30"
                aria-label="Transcription Model"
              >
                {availableModels.map((m) => (
                  <option key={m.id} value={m.id} className="bg-[#14161D]">
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-center justify-between gap-2">
              <label className="text-[11px] text-white/65 shrink-0">
                Word Pacing
              </label>
              <select
                value={pacingMode}
                onChange={(e) =>
                  onChangePacingMode(e.target.value as PacingMode)
                }
                className="flex-1 bg-black/30 border border-white/[0.12] rounded-xl px-2.5 py-1.5 text-[11px] text-white focus:outline-none focus:border-white/30"
                aria-label="Adaptive Word Pacing"
              >
                <option value="adaptive" className="bg-[#14161D]">
                  Adaptive (Speech + Frame Space)
                </option>
                <option value="tight" className="bg-[#14161D]">
                  Tight (Short / Vertical Punch)
                </option>
                <option value="wide" className="bg-[#14161D]">
                  Wide (Relaxed Clauses)
                </option>
              </select>
            </div>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={customModelDraft}
                onChange={(e) => setCustomModelDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && customModelDraft.trim()) {
                    e.preventDefault();
                    onAddCustomModel(customModelDraft);
                    setCustomModelDraft("");
                  }
                }}
                placeholder="Add model (e.g. gemini-3.5-flash-lite)"
                className="flex-1 min-w-0 bg-black/30 border border-white/[0.12] rounded-xl px-2.5 py-1 text-[10.5px] text-white placeholder:text-white/35 focus:outline-none focus:border-white/30"
                aria-label="Custom Gemini Model"
              />
              <button
                type="button"
                onClick={() => {
                  if (!customModelDraft.trim()) return;
                  onAddCustomModel(customModelDraft);
                  setCustomModelDraft("");
                }}
                className="liquid-glass-btn px-2.5 py-1 rounded-full text-[10.5px] text-white/90 shrink-0"
              >
                Add
              </button>
            </div>
          </div>

          {/* Explicit Generate Button */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onGenerateCaptions}
              disabled={transcribing}
              className="liquid-glass-primary flex-1 py-2 px-4 rounded-full disabled:opacity-50 text-xs font-semibold text-white whitespace-nowrap"
            >
              {transcribing ? "Transcribing..." : generateLabel}
            </button>
            {transcribing && (
              <button
                type="button"
                onClick={onCancelTranscription}
                className="liquid-glass-btn px-3.5 py-2 rounded-full text-xs text-white/90 whitespace-nowrap"
              >
                Cancel
              </button>
            )}
          </div>

          <div className="w-full h-1.5 bg-black/35 rounded-full overflow-hidden border border-white/[0.06]">
            <div
              className="h-full bg-gradient-to-r from-[#60A5FA] to-[#A78BFA] transition-all duration-200"
              style={{ width: `${progress}%` }}
            />
          </div>
          <p
            className={`text-[11px] leading-snug ${
              statusIsError ? "text-[#FB7185]" : "text-white/60"
            }`}
          >
            {statusMessage}
          </p>
        </AccordionSection>

        {/* 2. Live Aspect-Aware Dual-Font Preview Monitor */}
        <AccordionSection
          title="Live Preview Monitor"
          rightLabel={
            previewEnabled
              ? aspectMode === "auto"
                ? `Auto · ${detectedSequence.aspect}`
                : aspectMode
              : "Paused"
          }
          defaultOpen={true}
        >
          <LivePreviewMonitor
            language={language}
            segments={segments}
            cleanFillers={cleanFillers}
            autoCodeSwitch={autoCodeSwitch}
            previewEnabled={previewEnabled}
            settings={settings}
            selectedPresetId={selectedPresetId}
            clipOverrides={clipOverrides}
            selectedSegmentIds={selectedSegmentIds}
            aspectMode={aspectMode}
            detectedSequence={detectedSequence}
            loadedFonts={loadedFonts}
            onTogglePreviewEnabled={onTogglePreviewEnabled}
            onChangeAspectMode={onChangeAspectMode}
            onClearSelectedSegments={onClearSelectedSegments}
            onSelectSegment={onSelectSegment}
          />
        </AccordionSection>

        {/* Selected-Clip-Only Guard Banner (Always clear before Presets & Styling) */}
        {hasGenerated && (
          <div
            className={`flex items-center justify-between gap-2 px-3 py-2 rounded-2xl border text-[10.5px] ${
              selectedIndices.length > 0
                ? "bg-[#3B82F6]/15 border-[#60A5FA]/45 text-blue-100"
                : "bg-amber-500/12 border-amber-400/35 text-amber-100"
            }`}
          >
            <span className="flex items-center gap-1.5 min-w-0">
              {selectedIndices.length > 0 ? (
                <Layers className="w-3.5 h-3.5 text-[#93C5FD] shrink-0" />
              ) : (
                <AlertTriangle className="w-3.5 h-3.5 text-amber-300 shrink-0" />
              )}
              <span className="truncate">
                {selectedIndices.length > 0
                  ? `Updating Clip${selectedIndices.length > 1 ? "s" : ""} ${selectedIndices.join(
                      ", "
                    )} only (no sequence overwrite)`
                  : "Select clip(s) below or on timeline to edit individually"}
              </span>
            </span>
            <div className="flex items-center gap-1 shrink-0">
              {selectedIndices.length > 0 && (
                <button
                  type="button"
                  onClick={onClearSelectedSegments}
                  className="px-2 py-0.5 rounded-full bg-white/10 hover:bg-white/20 text-[10px] text-white"
                >
                  Deselect
                </button>
              )}
              <button
                type="button"
                onClick={onApplyStyleToAllClips}
                className="px-2 py-0.5 rounded-full bg-white/12 hover:bg-white/22 text-[10px] text-white whitespace-nowrap"
                title="Explicitly apply current style across all placed clips"
              >
                Apply All
              </button>
            </div>
          </div>
        )}

        {/* 3. 10 Visual Caption Style Presets */}
        <AccordionSection title="Caption Style Presets (10)" defaultOpen={true}>
          <div className="grid grid-cols-2 gap-2">
            {CAPTION_STYLE_PRESETS.map((preset) => {
              const active = effectivePresetId === preset.id;
              const presetPrimaryFont =
                (preset.settings.fontByLang &&
                  preset.settings.fontByLang[language]) ||
                preset.settings.fontFamily;
              const cardPrimaryCssFont =
                language === "si" && isFmLegacyFont(presetPrimaryFont)
                  ? '"Abhaya Libre", "Noto Sans Sinhala", sans-serif'
                  : `"${presetPrimaryFont}", "Noto Sans Sinhala", "Noto Sans Tamil", "Nirmala UI", sans-serif`;
              const cardEngCssFont = `"${preset.settings.englishFontFamily}", "Segoe UI", sans-serif`;

              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => onSelectPreset(preset.id)}
                  className={`text-left rounded-xl p-2 border transition-all flex flex-col gap-1.5 ${
                    active
                      ? "bg-[#3B82F6]/20 border-[#60A5FA]/70 shadow-[inset_0_1px_1px_rgba(255,255,255,0.28),0_0_20px_rgba(59,130,246,0.18)]"
                      : "bg-black/25 border-white/[0.09] hover:bg-white/[0.06] hover:border-white/[0.18]"
                  }`}
                >
                  <div
                    className="w-full rounded-lg py-1.5 px-2 text-center text-[11px] truncate border border-white/[0.06]"
                    style={{
                      backgroundColor:
                        preset.id === "glass-card"
                          ? "rgba(30, 41, 59, 0.72)"
                          : preset.id === "lower-third-clean"
                          ? "rgba(10, 10, 12, 0.85)"
                          : "rgba(8, 9, 13, 0.75)",
                    }}
                  >
                    {(preset.sampleWordsByLang[language] || preset.sampleWords).map(
                      (w, wi) => {
                        const runs = splitMixedScriptRuns(
                          w,
                          language,
                          autoCodeSwitch
                        );
                        return (
                          <span
                            key={wi}
                            className="mx-0.5"
                            style={{
                              color:
                                wi === preset.activeWordIndex
                                  ? preset.id === "box-highlight"
                                    ? "#FFFFFF"
                                    : preset.settings.highlightColor
                                  : preset.settings.textColor,
                              backgroundColor:
                                preset.id === "box-highlight" &&
                                wi === preset.activeWordIndex
                                  ? preset.settings.highlightColor
                                  : "transparent",
                              padding:
                                preset.id === "box-highlight" &&
                                wi === preset.activeWordIndex
                                  ? "0 4px"
                                  : undefined,
                              borderRadius: "4px",
                              textShadow:
                                preset.settings.glowIntensity > 45
                                  ? `0 0 ${Math.min(10, preset.settings.glowRadius)}px ${preset.settings.highlightColor}99`
                                  : undefined,
                            }}
                          >
                            {runs.map((run, ri) => (
                              <span
                                key={ri}
                                style={{
                                  fontFamily: run.isEnglish
                                    ? cardEngCssFont
                                    : cardPrimaryCssFont,
                                }}
                              >
                                {run.text}
                              </span>
                            ))}
                          </span>
                        );
                      }
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-1 px-0.5">
                    <span className="text-[10.5px] font-medium text-white/90 truncate">
                      {preset.name}
                    </span>
                    <span className="flex items-center gap-1 shrink-0">
                      {language === "si" && isFmLegacyFont(presetPrimaryFont) && (
                        <span className="text-[8.5px] px-1 py-0.2 rounded bg-white/[0.07] text-white/60">
                          {getFmDisplayAlias(presetPrimaryFont)}
                        </span>
                      )}
                      {active && <Check className="w-3.5 h-3.5 text-[#93C5FD]" />}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </AccordionSection>

        {/* 4. Font, Typography & Colors (Dual-Font + FM Legacy Primary + Liquid Glass Swatches) */}
        <AccordionSection
          title="Font, Typography & Colors"
          rightLabel={
            selectedIndices.length > 0
              ? `Clip ${selectedIndices.join(",")} Only`
              : scannedFontCount > 0
              ? `${scannedFontCount} PC fonts`
              : "Dual-Font"
          }
          defaultOpen={true}
        >
          {language === "si" && (
            <div
              className={`px-2.5 py-1.5 rounded-xl border text-[10px] leading-snug ${
                isFmPrimary
                  ? "bg-emerald-500/10 border-emerald-400/30 text-emerald-200"
                  : "bg-black/25 border-white/[0.10] text-white/70"
              }`}
            >
              {isFmPrimary ? (
                <>
                  <strong>
                    FM Legacy Primary ({effectiveSettings.fontFamily}):
                  </strong>{" "}
                  Sinhala tokens map to FM glyphs cleanly while English words use{" "}
                  <strong>
                    {effectiveSettings.englishFontFamily || "Segoe UI"}
                  </strong>
                  .
                </>
              ) : (
                <>
                  Using Unicode font (<strong>{effectiveSettings.fontFamily}</strong>
                  ). Select <strong>FMBasuru</strong> / <strong>FMAbhaya</strong>{" "}
                  at the top of the list for primary FM typography.
                </>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {/* Primary Language Font */}
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between gap-1">
                <label className="text-[10.5px] text-white/70 truncate">
                  {primaryFontLabel}
                </label>
                <button
                  type="button"
                  onClick={onScanLocalFonts}
                  className="liquid-glass-btn px-2 py-0.5 rounded-full text-[9.5px] text-white/85 whitespace-nowrap"
                >
                  Scan PC
                </button>
              </div>
              <select
                value={effectiveSettings.fontFamily}
                onChange={(e) => onUpdateSetting("fontFamily", e.target.value)}
                className="bg-black/30 border border-white/[0.12] rounded-xl px-2.5 py-1.5 text-[11px] text-white focus:outline-none focus:border-white/30"
              >
                {availableFonts.map((f) => (
                  <option key={f} value={f} className="bg-[#14161D]">
                    {isFmLegacyFont(f) ? `${f} (${getFmDisplayAlias(f)})` : f}
                  </option>
                ))}
                {!availableFonts.includes(effectiveSettings.fontFamily) && (
                  <option
                    value={effectiveSettings.fontFamily}
                    className="bg-[#14161D]"
                  >
                    {effectiveSettings.fontFamily}
                  </option>
                )}
              </select>
            </div>

            {/* Custom Primary Font / Load TTF */}
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between gap-1">
                <label className="text-[10.5px] text-white/60">
                  Custom / .TTF Font
                </label>
                <button
                  type="button"
                  onClick={() => fontFileRef.current?.click()}
                  className="liquid-glass-btn px-2 py-0.5 rounded-full text-[9.5px] text-white/85 whitespace-nowrap"
                >
                  Load .TTF/.OTF
                </button>
              </div>
              <input
                ref={fontFileRef}
                type="file"
                accept=".ttf,.otf,.ttc,.woff,.woff2"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onLoadFontFile(file);
                  e.target.value = "";
                }}
              />
              <div className="flex gap-1.5">
                <input
                  type="text"
                  placeholder="e.g. FMBasuru"
                  value={customFontInput}
                  onChange={(e) => setCustomFontInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && customFontInput.trim()) {
                      e.preventDefault();
                      onUpdateSetting("fontFamily", customFontInput.trim());
                      setCustomFontInput("");
                    }
                  }}
                  className="flex-1 min-w-0 bg-black/30 border border-white/[0.12] rounded-xl px-2.5 py-1.5 text-[11px] text-white focus:outline-none focus:border-white/30"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (customFontInput.trim()) {
                      onUpdateSetting("fontFamily", customFontInput.trim());
                      setCustomFontInput("");
                    }
                  }}
                  className="liquid-glass-btn px-3 py-1 rounded-xl text-[10.5px] text-white"
                >
                  Use
                </button>
              </div>
            </div>

            {/* Dedicated English Words Font + Auto Code-Switch Toggle */}
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between gap-1">
                <label className="text-[10.5px] text-[#93C5FD]">
                  English Words Font
                </label>
                <button
                  type="button"
                  onClick={onToggleAutoCodeSwitch}
                  className={`px-2 py-0.5 rounded-full text-[9px] border transition-colors whitespace-nowrap ${
                    autoCodeSwitch
                      ? "bg-[#3B82F6]/25 border-[#60A5FA]/50 text-blue-100"
                      : "bg-white/[0.06] border-white/[0.12] text-white/55"
                  }`}
                >
                  Auto Code-Switch: {autoCodeSwitch ? "ON" : "OFF"}
                </button>
              </div>
              <select
                value={effectiveSettings.englishFontFamily || "Segoe UI"}
                onChange={(e) =>
                  onUpdateSetting("englishFontFamily", e.target.value)
                }
                disabled={!autoCodeSwitch && language !== "en"}
                className="bg-black/30 border border-[#60A5FA]/35 rounded-xl px-2.5 py-1.5 text-[11px] text-white focus:outline-none focus:border-[#60A5FA] disabled:opacity-45"
              >
                {englishFontList.map((f) => (
                  <option key={f} value={f} className="bg-[#14161D]">
                    {f}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-[10.5px] text-white/60">
                Custom English Font
              </label>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  placeholder="e.g. Montserrat"
                  value={customEnglishFontInput}
                  onChange={(e) => setCustomEnglishFontInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && customEnglishFontInput.trim()) {
                      e.preventDefault();
                      onUpdateSetting(
                        "englishFontFamily",
                        customEnglishFontInput.trim()
                      );
                      setCustomEnglishFontInput("");
                    }
                  }}
                  className="flex-1 min-w-0 bg-black/30 border border-white/[0.12] rounded-xl px-2.5 py-1.5 text-[11px] text-white focus:outline-none focus:border-white/30"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (customEnglishFontInput.trim()) {
                      onUpdateSetting(
                        "englishFontFamily",
                        customEnglishFontInput.trim()
                      );
                      setCustomEnglishFontInput("");
                    }
                  }}
                  className="liquid-glass-btn px-3 py-1 rounded-xl text-[10.5px] text-white"
                >
                  Use
                </button>
              </div>
            </div>

            {/* Font Size & Stroke Thickness */}
            <div className="flex flex-col gap-1">
              <div className="flex justify-between text-[10.5px] text-white/60">
                <span>Font Size</span>
                <span className="font-mono-tabular text-[#93C5FD]">
                  {effectiveSettings.fontSize}px
                </span>
              </div>
              <LiquidRange
                min={20}
                max={96}
                value={effectiveSettings.fontSize}
                onChange={(v) => onUpdateSetting("fontSize", v)}
                ariaLabel="Font Size"
              />
            </div>

            <div className="flex flex-col gap-1">
              <div className="flex justify-between text-[10.5px] text-white/60">
                <span>Stroke Thickness</span>
                <span className="font-mono-tabular text-[#93C5FD]">
                  {effectiveSettings.strokeWidth}px
                </span>
              </div>
              <LiquidRange
                min={0}
                max={10}
                value={effectiveSettings.strokeWidth}
                onChange={(v) => onUpdateSetting("strokeWidth", v)}
                ariaLabel="Stroke Thickness"
              />
            </div>

            {/* Liquid Glass Color Swatch Pills (No Default OS Boxes) */}
            <LiquidColorPill
              label="Text Color"
              value={effectiveSettings.textColor}
              onChange={(hex) => onUpdateSetting("textColor", hex)}
            />
            <LiquidColorPill
              label="Highlight / Glow"
              value={effectiveSettings.highlightColor}
              onChange={(hex) => onUpdateSetting("highlightColor", hex)}
            />
            <LiquidColorPill
              label="Base Tint"
              value={effectiveSettings.baseTintColor}
              onChange={(hex) => onUpdateSetting("baseTintColor", hex)}
            />
            <LiquidColorPill
              label="Stroke Color"
              value={effectiveSettings.strokeColor}
              onChange={(hex) => onUpdateSetting("strokeColor", hex)}
            />

            <div className="flex flex-col gap-1 sm:col-span-2">
              <div className="flex justify-between text-[10.5px] text-white/60">
                <span>Base Tint Opacity</span>
                <span className="font-mono-tabular text-[#93C5FD]">
                  {effectiveSettings.baseTintOpacity}%
                </span>
              </div>
              <LiquidRange
                min={0}
                max={100}
                value={effectiveSettings.baseTintOpacity}
                onChange={(v) => onUpdateSetting("baseTintOpacity", v)}
                ariaLabel="Base Tint Opacity"
              />
            </div>
          </div>
        </AccordionSection>

        {/* 5. Drop Shadow & Smooth Optical Glow */}
        <AccordionSection title="Drop Shadow & Smooth Glow" defaultOpen={false}>
          <label className="inline-flex items-center justify-between text-[11px] text-white/90 cursor-pointer">
            <span>Enable Drop Shadow</span>
            <input
              type="checkbox"
              checked={effectiveSettings.dropShadowEnabled}
              onChange={(e) =>
                onUpdateSetting("dropShadowEnabled", e.target.checked)
              }
              className="lg-switch"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="flex flex-col gap-1">
              <div className="flex justify-between text-[10.5px] text-white/60">
                <span>Glow Intensity</span>
                <span className="font-mono-tabular text-[#93C5FD]">
                  {effectiveSettings.glowIntensity}%
                </span>
              </div>
              <LiquidRange
                min={0}
                max={100}
                value={effectiveSettings.glowIntensity}
                onChange={(v) => onUpdateSetting("glowIntensity", v)}
                ariaLabel="Glow Intensity"
              />
            </div>

            <div className="flex flex-col gap-1">
              <div className="flex justify-between text-[10.5px] text-white/60">
                <span>Glow Radius</span>
                <span className="font-mono-tabular text-[#93C5FD]">
                  {effectiveSettings.glowRadius}px
                </span>
              </div>
              <LiquidRange
                min={0}
                max={40}
                value={effectiveSettings.glowRadius}
                onChange={(v) => onUpdateSetting("glowRadius", v)}
                ariaLabel="Glow Radius"
              />
            </div>

            <div className="flex flex-col gap-1 sm:col-span-2">
              <div className="flex justify-between text-[10.5px] text-white/60">
                <span>Glow Flow / Spread</span>
                <span className="font-mono-tabular text-[#93C5FD]">
                  {effectiveSettings.glowSpread}%
                </span>
              </div>
              <LiquidRange
                min={0}
                max={100}
                value={effectiveSettings.glowSpread}
                onChange={(v) => onUpdateSetting("glowSpread", v)}
                ariaLabel="Glow Spread"
              />
            </div>

            {effectiveSettings.dropShadowEnabled && (
              <>
                <LiquidColorPill
                  label="Shadow Color"
                  value={effectiveSettings.shadowColor}
                  onChange={(hex) => onUpdateSetting("shadowColor", hex)}
                />

                <div className="flex flex-col gap-1">
                  <div className="flex justify-between text-[10.5px] text-white/60">
                    <span>Shadow Angle</span>
                    <span className="font-mono-tabular text-[#93C5FD]">
                      {effectiveSettings.shadowAngle}°
                    </span>
                  </div>
                  <LiquidRange
                    min={0}
                    max={360}
                    value={effectiveSettings.shadowAngle}
                    onChange={(v) => onUpdateSetting("shadowAngle", v)}
                    ariaLabel="Shadow Angle"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <div className="flex justify-between text-[10.5px] text-white/60">
                    <span>Distance</span>
                    <span className="font-mono-tabular text-[#93C5FD]">
                      {effectiveSettings.shadowDistance}px
                    </span>
                  </div>
                  <LiquidRange
                    min={0}
                    max={30}
                    value={effectiveSettings.shadowDistance}
                    onChange={(v) => onUpdateSetting("shadowDistance", v)}
                    ariaLabel="Shadow Distance"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <div className="flex justify-between text-[10.5px] text-white/60">
                    <span>Blur / Softness</span>
                    <span className="font-mono-tabular text-[#93C5FD]">
                      {effectiveSettings.shadowBlur}px
                    </span>
                  </div>
                  <LiquidRange
                    min={0}
                    max={40}
                    value={effectiveSettings.shadowBlur}
                    onChange={(v) => onUpdateSetting("shadowBlur", v)}
                    ariaLabel="Shadow Blur"
                  />
                </div>

                <div className="flex flex-col gap-1 sm:col-span-2">
                  <div className="flex justify-between text-[10.5px] text-white/60">
                    <span>Shadow Intensity / Opacity</span>
                    <span className="font-mono-tabular text-[#93C5FD]">
                      {effectiveSettings.shadowOpacity}%
                    </span>
                  </div>
                  <LiquidRange
                    min={0}
                    max={100}
                    value={effectiveSettings.shadowOpacity}
                    onChange={(v) => onUpdateSetting("shadowOpacity", v)}
                    ariaLabel="Shadow Opacity"
                  />
                </div>
              </>
            )}
          </div>
        </AccordionSection>

        {/* 6. Animation, Frame Sync & Position */}
        <AccordionSection title="Animation, Sync & Position" defaultOpen={false}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="flex flex-col gap-1">
              <label className="text-[10.5px] text-white/60">Animation</label>
              <select
                value={effectiveSettings.animationStyle}
                onChange={(e) =>
                  onUpdateSetting(
                    "animationStyle",
                    e.target.value as AnimationStyle
                  )
                }
                className="bg-black/30 border border-white/[0.12] rounded-xl px-2.5 py-1.5 text-[11px] text-white focus:outline-none focus:border-white/30"
              >
                <option value="glow-highlight" className="bg-[#14161D]">
                  Word-by-Word Glow
                </option>
                <option value="pop" className="bg-[#14161D]">
                  Pop
                </option>
                <option value="slide" className="bg-[#14161D]">
                  Slide
                </option>
                <option value="fade" className="bg-[#14161D]">
                  Fade
                </option>
                <option value="none" className="bg-[#14161D]">
                  None
                </option>
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <div className="flex justify-between text-[10.5px] text-white/60">
                <span>Speed</span>
                <span className="font-mono-tabular text-[#93C5FD]">
                  {effectiveSettings.animationSpeed.toFixed(2)}x
                </span>
              </div>
              <LiquidRange
                min={0.5}
                max={2.0}
                step={0.05}
                value={effectiveSettings.animationSpeed}
                onChange={(v) => onUpdateSetting("animationSpeed", v)}
                ariaLabel="Animation Speed"
              />
            </div>

            <div className="flex flex-col gap-1 sm:col-span-2">
              <div className="flex justify-between text-[10.5px] text-white/60">
                <span>Frame Sync Offset (±ms / frames)</span>
                <span className="font-mono-tabular text-[#93C5FD]">
                  {syncOffsetMs >= 0 ? "+" : ""}
                  {syncOffsetMs}ms ({syncOffsetFrames >= 0 ? "+" : ""}
                  {syncOffsetFrames}f @ {seqFps}fps)
                </span>
              </div>
              <LiquidRange
                min={-250}
                max={250}
                step={10}
                value={syncOffsetMs}
                onChange={(v) => onUpdateSetting("syncOffsetMs", v)}
                ariaLabel="Frame Sync Offset"
              />
            </div>

            <div className="flex flex-col gap-1 sm:col-span-2">
              <div className="flex justify-between text-[10.5px] text-white/60">
                <span>Clip Timing Shift</span>
                <span className="font-mono-tabular text-[#93C5FD]">
                  {effectiveSettings.timingOffset >= 0 ? "+" : ""}
                  {effectiveSettings.timingOffset.toFixed(2)}s
                </span>
              </div>
              <LiquidRange
                min={-2.0}
                max={2.0}
                step={0.05}
                value={effectiveSettings.timingOffset}
                onChange={(v) => onUpdateSetting("timingOffset", v)}
                ariaLabel="Timing Offset"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-[10.5px] text-white/60">Position</label>
              <select
                value={effectiveSettings.position}
                onChange={(e) =>
                  onUpdateSetting("position", e.target.value as ScreenPosition)
                }
                className="bg-black/30 border border-white/[0.12] rounded-xl px-2.5 py-1.5 text-[11px] text-white focus:outline-none focus:border-white/30"
              >
                <option value="bottom" className="bg-[#14161D]">
                  Bottom Safe Area
                </option>
                <option value="center" className="bg-[#14161D]">
                  Center
                </option>
                <option value="top" className="bg-[#14161D]">
                  Top
                </option>
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-[10.5px] text-white/60">
                Align &amp; Lines
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                <select
                  value={effectiveSettings.alignment}
                  onChange={(e) =>
                    onUpdateSetting(
                      "alignment",
                      e.target.value as TextAlignment
                    )
                  }
                  className="bg-black/30 border border-white/[0.12] rounded-xl px-2 py-1.5 text-[11px] text-white focus:outline-none focus:border-white/30"
                >
                  <option value="center" className="bg-[#14161D]">
                    Center
                  </option>
                  <option value="left" className="bg-[#14161D]">
                    Left
                  </option>
                  <option value="right" className="bg-[#14161D]">
                    Right
                  </option>
                </select>
                <select
                  value={effectiveSettings.maxLines}
                  onChange={(e) =>
                    onUpdateSetting(
                      "maxLines",
                      Number(e.target.value) as 1 | 2
                    )
                  }
                  className="bg-black/30 border border-white/[0.12] rounded-xl px-2 py-1.5 text-[11px] text-white focus:outline-none focus:border-white/30"
                >
                  <option value={1} className="bg-[#14161D]">
                    1 Line
                  </option>
                  <option value={2} className="bg-[#14161D]">
                    2 Lines
                  </option>
                </select>
              </div>
            </div>
          </div>
        </AccordionSection>

        {/* 7. Custom Saved Presets */}
        <AccordionSection title="Custom Presets" defaultOpen={false}>
          <div className="flex gap-1.5">
            <input
              type="text"
              placeholder="Preset name (e.g. Vlog Gold)"
              value={newPresetName}
              onChange={(e) => setNewPresetName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && newPresetName.trim()) {
                  e.preventDefault();
                  onSaveCustomPreset(newPresetName.trim());
                  setNewPresetName("");
                }
              }}
              className="flex-1 min-w-0 bg-black/30 border border-white/[0.12] rounded-xl px-2.5 py-1.5 text-[11px] text-white focus:outline-none focus:border-white/30"
            />
            <button
              type="button"
              onClick={() => {
                if (newPresetName.trim()) {
                  onSaveCustomPreset(newPresetName.trim());
                  setNewPresetName("");
                }
              }}
              className="liquid-glass-btn inline-flex items-center gap-1 px-3 py-1 rounded-xl text-[11px] text-white whitespace-nowrap"
            >
              <Save className="w-3 h-3" />
              Save
            </button>
          </div>

          {customPresets.length > 0 ? (
            <div className="flex flex-col gap-1.5">
              {customPresets.map((cp) => (
                <div
                  key={cp.id}
                  className={`flex items-center justify-between px-3 py-1.5 rounded-xl border ${
                    effectivePresetId === cp.id
                      ? "bg-[#3B82F6]/20 border-[#60A5FA]/60"
                      : "bg-black/25 border-white/[0.09]"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onLoadCustomPreset(cp)}
                    className="flex items-center gap-1.5 text-[11px] text-white/90 hover:text-[#93C5FD] truncate"
                  >
                    <FolderOpen className="w-3.5 h-3.5 shrink-0 text-[#FACC15]" />
                    <span className="truncate">{cp.name}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteCustomPreset(cp.id)}
                    className="p-0.5 text-white/45 hover:text-[#FB7185]"
                    aria-label={`Delete custom preset ${cp.name}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-[10.5px] text-white/55">
              Save your current FM font, dual-font pairing, smooth glow, and shadow settings for reuse.
            </p>
          )}
        </AccordionSection>

        {/* 8. Editable Transcripts & Words (No Re-Generation) */}
        <AccordionSection
          title="Captions & In-Place Timeline Sync"
          rightLabel={`${segments.length} clips`}
          defaultOpen={true}
        >
          <TranscriptEditor
            language={language}
            segments={segments}
            cleanFillers={cleanFillers}
            autoCodeSwitch={autoCodeSwitch}
            timingOffset={effectiveSettings.timingOffset}
            fps={seqFps}
            hasGenerated={hasGenerated}
            selectedSegmentIds={selectedSegmentIds}
            clipOverrides={clipOverrides}
            timelineAppliedMessage={timelineAppliedMessage}
            onToggleCleanFillers={onToggleCleanFillers}
            onSelectSegment={onSelectSegment}
            onUpdateSegment={onUpdateSegment}
            onUpdateSingleWord={onUpdateSingleWord}
            onDeleteSegment={onDeleteSegment}
            onAddSegment={onAddSegment}
            onExportSrt={onExportSrt}
            onExportJson={onExportJson}
            onApplyToTimeline={onApplyToTimeline}
          />
        </AccordionSection>
      </div>
    </div>
  );
};
