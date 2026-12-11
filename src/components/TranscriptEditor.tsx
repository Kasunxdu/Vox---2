import React from "react";
import { Download, Layers, Plus, Trash2, CheckCircle2 } from "lucide-react";
import {
  CaptionLanguage,
  CaptionSegment,
  PresetClipOverride,
} from "../types/caption";
import { cleanCaptionFillerWords, formatTimecode } from "../utils/captions";
import { buildSegmentWordTimings } from "../utils/canvasCaptionRenderer";
import { splitMixedScriptRuns } from "../utils/sinhalaFmConverter";

interface TranscriptEditorProps {
  language: CaptionLanguage;
  segments: CaptionSegment[];
  cleanFillers: boolean;
  autoCodeSwitch: boolean;
  timingOffset: number;
  fps: number;
  hasGenerated: boolean;
  selectedSegmentIds: string[];
  clipOverrides: Record<string, PresetClipOverride>;
  timelineAppliedMessage: string | null;
  onToggleCleanFillers: (val: boolean) => void;
  onSelectSegment: (id: string, multi?: boolean) => void;
  onUpdateSegment: (id: string, patch: Partial<CaptionSegment>) => void;
  onUpdateSingleWord: (segId: string, wordIdx: number, nextWord: string) => void;
  onDeleteSegment: (id: string) => void;
  onAddSegment: () => void;
  onExportSrt: () => void;
  onExportJson: () => void;
  onApplyToTimeline: () => void;
}

export const TranscriptEditor: React.FC<TranscriptEditorProps> = ({
  language,
  segments,
  cleanFillers,
  autoCodeSwitch,
  timingOffset,
  fps,
  hasGenerated,
  selectedSegmentIds,
  clipOverrides,
  timelineAppliedMessage,
  onToggleCleanFillers,
  onSelectSegment,
  onUpdateSegment,
  onUpdateSingleWord,
  onDeleteSegment,
  onAddSegment,
  onExportSrt,
  onExportJson,
  onApplyToTimeline,
}) => {
  const fillerLabel =
    language === "en"
      ? "Filler Word Clean-up (um, uh...)"
      : language === "ta"
      ? "Filler Word Clean-up (ஆ..., ம்...)"
      : "Filler Word Clean-up (ආ..., ම්...)";

  const frameStep = Number((1 / Math.max(1, fps || 25)).toFixed(3));
  const selectedCount = selectedSegmentIds.length;

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-white/[0.08]">
        <label className="inline-flex items-center gap-2 text-[11px] text-white/85 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={cleanFillers}
            onChange={(e) => onToggleCleanFillers(e.target.checked)}
            className="lg-switch"
          />
          <span>{fillerLabel}</span>
        </label>

        <button
          type="button"
          onClick={onAddSegment}
          className="liquid-glass-btn inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] text-white/90 whitespace-nowrap"
        >
          <Plus className="w-3 h-3" />
          Add Line
        </button>
      </div>

      <p className="text-[10px] text-white/50">
        Click a clip card (or Ctrl/Cmd+Click multiple) to edit words, timing, or style in place.
      </p>

      <div className="flex flex-col gap-2 max-h-[290px] overflow-y-auto pr-0.5">
        {segments.length === 0 ? (
          <div className="py-5 text-center text-xs text-white/50">
            No caption segments yet.
          </div>
        ) : (
          segments.map((seg, idx) => {
            const adjStart = Math.max(0, seg.start + timingOffset);
            const adjEnd = Math.max(adjStart + 0.16, seg.end + timingOffset);
            const previewText = cleanFillers
              ? cleanCaptionFillerWords(seg.text, language)
              : seg.text;
            const isSelected = selectedSegmentIds.includes(seg.id);
            const hasOverride = Boolean(clipOverrides[seg.id]);
            const hasDualScript =
              language !== "en" &&
              autoCodeSwitch &&
              splitMixedScriptRuns(previewText, language, true).some(
                (r) => r.isEnglish && /[A-Za-z]/.test(r.text)
              );
            const wordChips = buildSegmentWordTimings(seg, false, language);

            return (
              <div
                key={seg.id}
                onClick={(e) => {
                  const target = e.target as HTMLElement;
                  if (
                    target.tagName === "TEXTAREA" ||
                    target.tagName === "INPUT" ||
                    target.tagName === "BUTTON" ||
                    target.closest("button")
                  ) {
                    if (!isSelected) {
                      onSelectSegment(seg.id, e.ctrlKey || e.metaKey);
                    }
                    return;
                  }
                  onSelectSegment(seg.id, e.ctrlKey || e.metaKey);
                }}
                className={`p-2.5 rounded-xl border flex flex-col gap-1.5 cursor-pointer transition-all ${
                  isSelected
                    ? "bg-[#3B82F6]/15 border-[#60A5FA]/75 shadow-[inset_0_1px_1px_rgba(255,255,255,0.20),0_0_18px_rgba(59,130,246,0.16)]"
                    : "bg-black/25 border-white/[0.09] hover:border-white/[0.18]"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono-tabular text-[11px] font-medium text-[#93C5FD]">
                      #{idx + 1} · {formatTimecode(adjStart)} → {formatTimecode(adjEnd)}
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[9.5px] border ${
                        seg.trackLayer === 1
                          ? "bg-amber-500/15 border-amber-400/35 text-amber-200"
                          : "bg-white/[0.05] border-white/[0.10] text-white/60"
                      }`}
                    >
                      {seg.trackLayer === 1 ? "V+2 Upper" : "V+1"}
                    </span>
                    {hasDualScript && (
                      <span className="px-1.5 py-0.5 rounded bg-violet-500/20 border border-violet-400/35 text-[9.5px] text-violet-200">
                        Dual-Font
                      </span>
                    )}
                    {hasOverride && (
                      <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/35 text-[9.5px] text-emerald-200">
                        In-Place
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <label className="inline-flex items-center gap-1 text-[10.5px] text-white/60">
                      In
                      <input
                        type="number"
                        step={frameStep}
                        value={Number(seg.start.toFixed(2))}
                        onChange={(e) => {
                          const nextStart = Math.max(0, Number(e.target.value) || 0);
                          onUpdateSegment(seg.id, {
                            start: nextStart,
                            end: Math.max(
                              seg.end,
                              Number((nextStart + 0.16).toFixed(2))
                            ),
                          });
                        }}
                        className="w-14 bg-black/35 border border-white/[0.12] rounded-lg px-1.5 py-0.5 text-[10.5px] font-mono-tabular text-white focus:outline-none focus:border-white/35"
                      />
                    </label>
                    <label className="inline-flex items-center gap-1 text-[10.5px] text-white/60">
                      Out
                      <input
                        type="number"
                        step={frameStep}
                        value={Number(seg.end.toFixed(2))}
                        onChange={(e) =>
                          onUpdateSegment(seg.id, {
                            end: Math.max(
                              seg.start + 0.16,
                              Number(e.target.value) || 0.5
                            ),
                          })
                        }
                        className="w-14 bg-black/35 border border-white/[0.12] rounded-lg px-1.5 py-0.5 text-[10.5px] font-mono-tabular text-white focus:outline-none focus:border-white/35"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteSegment(seg.id);
                      }}
                      className="p-1 text-white/45 hover:text-[#FB7185] transition-colors"
                      aria-label={`Delete segment ${idx + 1}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <textarea
                  rows={2}
                  value={seg.text}
                  onFocus={() => {
                    if (!isSelected) onSelectSegment(seg.id, false);
                  }}
                  onChange={(e) =>
                    onUpdateSegment(seg.id, { text: e.target.value })
                  }
                  className="w-full bg-black/30 border border-white/[0.10] focus:border-white/30 focus:outline-none rounded-lg px-2.5 py-1.5 text-xs font-sinhala text-white resize-none"
                />

                {/* Inline Word Chips */}
                {wordChips.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {wordChips.map((wObj, wi) => (
                      <div
                        key={`${seg.id}-w-${wi}`}
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-lg bg-white/[0.04] border border-white/[0.09] focus-within:border-[#60A5FA]/60"
                      >
                        <input
                          type="text"
                          value={wObj.word}
                          size={Math.max(3, Math.min(18, wObj.word.length + 1))}
                          onFocus={() => {
                            if (!isSelected) onSelectSegment(seg.id, false);
                          }}
                          onChange={(e) =>
                            onUpdateSingleWord(seg.id, wi, e.target.value)
                          }
                          className="bg-transparent text-[10.5px] font-sinhala text-white/90 focus:outline-none min-w-[24px]"
                          aria-label={`Edit word ${wi + 1} in clip ${idx + 1}`}
                        />
                        <span className="font-mono-tabular text-[9px] text-white/40 select-none">
                          {wObj.start.toFixed(2)}s
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {cleanFillers && previewText !== seg.text && (
                  <p className="text-[10.5px] text-white/55 font-sinhala">
                    Cleaned: <span className="text-white/90">{previewText}</span>
                  </p>
                )}
              </div>
            );
          })
        )}
      </div>

      <div className="pt-2 border-t border-white/[0.08] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onExportSrt}
            disabled={segments.length === 0}
            className="liquid-glass-btn inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-[11px] text-white/90 disabled:opacity-40 whitespace-nowrap"
          >
            <Download className="w-3 h-3" />
            Export .SRT
          </button>
          <button
            type="button"
            onClick={onExportJson}
            disabled={segments.length === 0}
            className="liquid-glass-btn inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-[11px] text-white/90 disabled:opacity-40 whitespace-nowrap"
          >
            <Download className="w-3 h-3" />
            Export .JSON
          </button>
        </div>

        <button
          type="button"
          onClick={onApplyToTimeline}
          disabled={segments.length === 0}
          className="liquid-glass-primary inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-[11.5px] font-semibold text-white disabled:opacity-40 whitespace-nowrap"
        >
          {selectedCount > 0 && <Layers className="w-3.5 h-3.5" />}
          {selectedCount > 0
            ? `Update Selected Clip${selectedCount > 1 ? "s" : ""} In Place`
            : hasGenerated
            ? "Select Clip(s) to Update"
            : "Update Timeline Captions"}
        </button>
      </div>

      {timelineAppliedMessage && (
        <div className="px-3 py-2 rounded-xl bg-emerald-500/15 border border-emerald-400/25 text-[11px] text-emerald-200 flex items-center gap-1.5">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-300" />
          <span>{timelineAppliedMessage}</span>
        </div>
      )}
    </div>
  );
};
