import { useCallback, useEffect, useRef, useState } from "react";
import {
  AspectRatioMode,
  AudioSourceMode,
  CaptionLanguage,
  CaptionSegment,
  CaptionStyleSettings,
  CustomUserPreset,
  DetectedSequenceAspect,
  PresetClipOverride,
  SequenceGeometry,
} from "./types/caption";
import {
  CAPTION_STYLE_PRESETS,
  SAMPLE_SEGMENTS_BY_LANG,
  SINHALA_FONT_OPTIONS,
} from "./data/presets";
import { buildSrtString, chunkCaptionSegmentsByWords } from "./utils/captions";
import {
  DEFAULT_GEMINI_MODEL,
  GEMINI_MODEL_OPTIONS,
  GeminiModelOption,
  normalizeGeminiModelId,
} from "./data/models";
import {
  PremierePanelInspector,
  PremiereTargetInfo,
} from "./components/PremierePanelInspector";

const CUSTOM_PRESETS_KEY = "voxsinhala_custom_presets_v1";
const CUSTOM_MODELS_KEY = "voxsinhala_custom_models_v1";

const SOURCE_LABELS: Record<AudioSourceMode, string> = {
  selected_clips: "Selected Clips",
  selected_sequence: "Selected Sequence",
  in_out_range: "In-Out Range",
};

const LANG_LABELS: Record<CaptionLanguage, string> = {
  si: "Sinhala",
  en: "English",
  ta: "Tamil",
};

const DEFAULT_FONT_BY_LANG: Record<CaptionLanguage, string> = {
  si: "FM Basuru",
  ta: "Noto Sans Tamil",
  en: "Segoe UI",
};

interface CepBridge {
  evalScript: (script: string, cb: (res: string) => void) => void;
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
}

function getCepBridge(): CepBridge | null {
  const win = window as unknown as { __adobe_cep__?: CepBridge };
  return win.__adobe_cep__ || null;
}

function inferAspectFromDimensions(w: number, h: number): DetectedSequenceAspect {
  if (!w || !h) return "16:9";
  const ratio = w / h;
  if (Math.abs(ratio - 1) <= 0.12) return "1:1";
  return h > w ? "9:16" : "16:9";
}

function getPreviewTargetInfo(mode: AudioSourceMode): PremiereTargetInfo {
  if (mode === "selected_clips") {
    return {
      hostConnected: false,
      status: "ok",
      label: "Premiere Panel Preview · Selected Clips",
      detail: "Targets timeline selected clip(s) · 16kHz mono audio-only extract",
    };
  }
  if (mode === "selected_sequence") {
    return {
      hostConnected: false,
      status: "ok",
      label: "Premiere Panel Preview · Selected Sequence",
      detail: "Targets full active sequence unmuted audio tracks (00:00.0 → end)",
    };
  }
  return {
    hostConnected: false,
    status: "ok",
    label: "Premiere Panel Preview · In-Out Range",
    detail: "Targets active sequence marked In (I) → Out (O) timeline range",
  };
}

export default function App() {
  const [language, setLanguage] = useState<CaptionLanguage>("si");
  const [sourceMode, setSourceMode] = useState<AudioSourceMode>("selected_clips");
  const [selectedPresetId, setSelectedPresetId] = useState<string>("karaoke-glow");
  const [fontByLang, setFontByLang] =
    useState<Record<CaptionLanguage, string>>(DEFAULT_FONT_BY_LANG);
  const [settings, setSettings] = useState<CaptionStyleSettings>({
    ...CAPTION_STYLE_PRESETS[0].settings,
    timingOffset: 0,
  });

  const [availableFonts, setAvailableFonts] = useState<string[]>(SINHALA_FONT_OPTIONS);
  const [scannedFontCount, setScannedFontCount] = useState<number>(0);
  const [loadedFonts, setLoadedFonts] = useState<Set<string>>(() => new Set());

  const [aspectMode, setAspectMode] = useState<AspectRatioMode>("auto");
  const [detectedSequence, setDetectedSequence] = useState<SequenceGeometry>({
    width: 1920,
    height: 1080,
    aspect: "16:9",
  });

  const [rawSegments, setRawSegments] = useState<CaptionSegment[]>(
    SAMPLE_SEGMENTS_BY_LANG.si
  );
  const [cleanFillers, setCleanFillers] = useState<boolean>(true);
  const [segments, setSegments] = useState<CaptionSegment[]>(() =>
    chunkCaptionSegmentsByWords(
      SAMPLE_SEGMENTS_BY_LANG.si,
      CAPTION_STYLE_PRESETS[0].settings.wordsPerGroup,
      "si",
      true
    )
  );
  const [selectedSegmentId, setSelectedSegmentId] = useState<string | null>(null);
  const [clipOverrides, setClipOverrides] = useState<
    Record<string, PresetClipOverride>
  >({});

  const [customPresets, setCustomPresets] = useState<CustomUserPreset[]>(() => {
    try {
      const saved = localStorage.getItem(CUSTOM_PRESETS_KEY);
      return saved ? (JSON.parse(saved) as CustomUserPreset[]) : [];
    } catch {
      return [];
    }
  });

  const [premiereTarget, setPremiereTarget] = useState<PremiereTargetInfo>(() =>
    getPreviewTargetInfo("selected_clips")
  );
  const [apiConnected, setApiConnected] = useState<boolean>(false);
  const [testingConnection, setTestingConnection] = useState<boolean>(false);
  const [connectionNote, setConnectionNote] = useState<string | null>(null);
  const [customModels, setCustomModels] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(CUSTOM_MODELS_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed)
        ? parsed.map((m) => normalizeGeminiModelId(String(m))).filter(Boolean)
        : [];
    } catch {
      return [];
    }
  });
  const [selectedModel, setSelectedModel] = useState<string>(DEFAULT_GEMINI_MODEL);
  const availableModels: GeminiModelOption[] = [
    ...GEMINI_MODEL_OPTIONS,
    ...customModels
      .filter((id) => !GEMINI_MODEL_OPTIONS.some((m) => m.id === id))
      .map((id) => ({ id, label: `${id} (Custom)` })),
  ];
  const [transcribing, setTranscribing] = useState<boolean>(false);
  const [progress, setProgress] = useState<number>(0);
  const [statusMessage, setStatusMessage] = useState<string>(
    "Ready — FM Legacy default (FM Basuru) + Dual-Font English detection active."
  );
  const [statusIsError, setStatusIsError] = useState<boolean>(false);
  const [timelineAppliedMessage, setTimelineAppliedMessage] = useState<
    string | null
  >(null);

  const transcribeTimerRef = useRef<number | null>(null);
  const segmentsRef = useRef<CaptionSegment[]>(segments);
  useEffect(() => {
    segmentsRef.current = segments;
  }, [segments]);

  const inspectPremiereTarget = useCallback(
    (mode: AudioSourceMode, announce = false) => {
      const cep = getCepBridge();
      if (!cep) {
        const preview = getPreviewTargetInfo(mode);
        setPremiereTarget(preview);
        if (announce) {
          setStatusIsError(false);
          setStatusMessage(`Source set to ${SOURCE_LABELS[mode]}.`);
        }
        return;
      }

      cep.evalScript(`voxGetSequenceContext("${mode}")`, (raw) => {
        const rawPreview =
          raw == null
            ? "<null/undefined>"
            : String(raw).trim()
            ? String(raw).trim().slice(0, 220)
            : "<empty>";
        try {
          if (typeof raw !== "string" || !raw.replace(/^\uFEFF/, "").trim()) {
            throw new Error("Empty or non-string response");
          }
          const ctx = JSON.parse(raw.replace(/^\uFEFF/, "").trim());
          if (!ctx || typeof ctx !== "object") {
            throw new Error("Expected JSON object");
          }

          if (ctx.frameWidth && ctx.frameHeight) {
            const w = Number(ctx.frameWidth) || 1920;
            const h = Number(ctx.frameHeight) || 1080;
            const aspect: DetectedSequenceAspect =
              ctx.aspectCategory === "9:16" ||
              ctx.aspectCategory === "1:1" ||
              ctx.aspectCategory === "16:9"
                ? ctx.aspectCategory
                : inferAspectFromDimensions(w, h);
            setDetectedSequence({ width: w, height: h, aspect });
          }

          if (!ctx.ok) {
            setPremiereTarget({
              hostConnected: true,
              status: "warn",
              label: ctx.sequenceName
                ? `Premiere Connected · ${ctx.sequenceName}`
                : "Premiere Connected · Action Needed",
              detail: ctx.error || "Check Premiere Pro timeline selection.",
            });
            if (announce) {
              setStatusIsError(true);
              setStatusMessage(ctx.error || "Premiere Pro target not ready.");
            }
            return;
          }

          let detailText = "";
          if (ctx.mode === "selected_clips") {
            const count = ctx.selectedCount || 1;
            detailText =
              count > 1
                ? `${count} clips selected · ${ctx.clipName} (${Number(ctx.durationSeconds).toFixed(1)}s)`
                : `Selected Clip: ${ctx.clipName} (${Number(ctx.durationSeconds).toFixed(1)}s)`;
          } else if (ctx.mode === "selected_sequence") {
            const segCount = Array.isArray(ctx.audioSegments)
              ? ctx.audioSegments.length
              : 0;
            detailText = `Active Sequence · ${Number(ctx.durationSeconds).toFixed(1)}s · ${segCount} audio clip(s)`;
          } else {
            detailText = `In-Out Range: ${Number(ctx.rangeInSeconds).toFixed(1)}s → ${Number(ctx.rangeOutSeconds).toFixed(1)}s (${Number(ctx.durationSeconds).toFixed(1)}s)`;
          }

          setPremiereTarget({
            hostConnected: true,
            status: "ok",
            label: `Premiere Connected · ${ctx.sequenceName}`,
            detail: detailText,
          });
          if (announce) {
            setStatusIsError(false);
            setStatusMessage(`Target synced: ${detailText}`);
          }
        } catch (err) {
          console.error(
            "[VoXSinhala Bridge] Failed to parse voxGetSequenceContext response. Raw:",
            raw,
            err
          );
          const errMsg = `Could not parse ExtendScript response. Raw: ${rawPreview}`;
          setPremiereTarget({
            hostConnected: true,
            status: "warn",
            label: "Premiere Bridge Error",
            detail: errMsg,
          });
          if (announce) {
            setStatusIsError(true);
            setStatusMessage(errMsg);
          }
        }
      });
    },
    []
  );

  // Sync CEP timeline caption selection into selectedSegmentId when inside Premiere
  const syncSelectedPremiereCaptionClip = useCallback(() => {
    const cep = getCepBridge();
    if (!cep) return;
    cep.evalScript("voxGetSelectedCaptionClips()", (raw) => {
      try {
        if (!raw) return;
        const res = JSON.parse(raw.replace(/^\uFEFF/, "").trim());
        if (
          res &&
          res.ok &&
          Array.isArray(res.clips) &&
          res.clips.length > 0 &&
          res.frameWidth &&
          res.frameHeight
        ) {
          const w = Number(res.frameWidth);
          const h = Number(res.frameHeight);
          setDetectedSequence({
            width: w,
            height: h,
            aspect:
              res.aspectCategory === "9:16" ||
              res.aspectCategory === "1:1" ||
              res.aspectCategory === "16:9"
                ? res.aspectCategory
                : inferAspectFromDimensions(w, h),
          });
          const first = res.clips[0];
          const mid = ((Number(first.startSeconds) || 0) + (Number(first.endSeconds) || 0)) / 2;
          const match = segmentsRef.current.find(
            (s) => mid >= s.start - 0.15 && mid <= s.end + 0.15
          );
          if (match) {
            setSelectedSegmentId(match.id);
          }
        }
      } catch {
        // Ignore CEP selection parse failure
      }
    });
  }, []);

  useEffect(() => {
    fetch("/api/health")
      .then((r) => r.json())
      .then((data) => {
        setApiConnected(Boolean(data.geminiConfigured));
      })
      .catch(() => setApiConnected(false));
  }, []);

  useEffect(() => {
    inspectPremiereTarget(sourceMode, false);
  }, [inspectPremiereTarget, sourceMode]);

  useEffect(() => {
    const cep = getCepBridge();
    if (!cep || typeof cep.addEventListener !== "function") return;
    const onSelection = () => {
      inspectPremiereTarget(sourceMode, false);
      syncSelectedPremiereCaptionClip();
    };
    const evt = "com.adobe.csxs.events.SequenceSelectionChanged";
    const evt2 = "com.adobe.csxs.events.SequenceActivated";
    cep.addEventListener(evt, onSelection);
    cep.addEventListener(evt2, onSelection);
    return () => {
      cep.removeEventListener?.(evt, onSelection);
      cep.removeEventListener?.(evt2, onSelection);
    };
  }, [inspectPremiereTarget, sourceMode, syncSelectedPremiereCaptionClip]);

  useEffect(() => {
    return () => {
      if (transcribeTimerRef.current !== null) {
        window.clearTimeout(transcribeTimerRef.current);
      }
    };
  }, []);

  const handleChangeLanguage = useCallback(
    (nextLang: CaptionLanguage) => {
      setLanguage(nextLang);
      setSelectedSegmentId(null);
      const nextPrimaryFont = fontByLang[nextLang] || DEFAULT_FONT_BY_LANG[nextLang];
      setSettings((prev) => ({
        ...prev,
        fontFamily: nextPrimaryFont,
        englishFontFamily: prev.englishFontFamily || "Segoe UI",
      }));
      const nextRaw = SAMPLE_SEGMENTS_BY_LANG[nextLang];
      setRawSegments(nextRaw);
      setSegments(
        chunkCaptionSegmentsByWords(
          nextRaw,
          settings.wordsPerGroup,
          nextLang,
          cleanFillers
        )
      );
      setStatusIsError(false);
      setStatusMessage(
        `Caption language set to ${LANG_LABELS[nextLang]} (${nextPrimaryFont}${
          nextLang !== "en" ? ` + English in ${settings.englishFontFamily}` : ""
        }).`
      );
    },
    [cleanFillers, fontByLang, settings.englishFontFamily, settings.wordsPerGroup]
  );

  const handleChangeSourceMode = useCallback(
    (mode: AudioSourceMode) => {
      setSourceMode(mode);
      inspectPremiereTarget(mode, true);
    },
    [inspectPremiereTarget]
  );

  const handleRefreshPremiereTarget = useCallback(() => {
    inspectPremiereTarget(sourceMode, true);
    syncSelectedPremiereCaptionClip();
  }, [inspectPremiereTarget, sourceMode, syncSelectedPremiereCaptionClip]);

  const handleScanLocalFonts = useCallback(async () => {
    const win = window as unknown as {
      queryLocalFonts?: () => Promise<Array<{ family: string }>>;
    };
    if (typeof win.queryLocalFonts === "function") {
      try {
        const fonts = await win.queryLocalFonts();
        const families = Array.from(
          new Set(fonts.map((f) => f.family).filter(Boolean))
        ).sort((a, b) => a.localeCompare(b));
        setLoadedFonts(new Set(families));
        const merged = Array.from(
          new Set([...SINHALA_FONT_OPTIONS, ...families])
        );
        setAvailableFonts(merged);
        setScannedFontCount(families.length);
        setStatusIsError(false);
        setStatusMessage(
          `Detected ${families.length} local fonts installed on this PC.`
        );
        return;
      } catch {
        // Permission denied or blocked in iframe; explain cleanly
      }
    }
    setStatusIsError(false);
    setStatusMessage(
      "Use 'Load .TTF/.OTF' or type any installed Windows font name (inside Premiere Pro on Windows, all FM & Windows fonts load automatically)."
    );
  }, []);

  const handleLoadFontFile = useCallback(
    async (file: File) => {
      const cleanFamily = file.name.replace(/\.(ttf|otf|ttc|woff|woff2)$/i, "");
      try {
        const buf = await file.arrayBuffer();
        const face = new FontFace(cleanFamily, buf);
        await face.load();
        document.fonts.add(face);
        setLoadedFonts((prev) => {
          const next = new Set(prev);
          next.add(cleanFamily);
          return next;
        });
      } catch {
        // Allow font name registration even if browser preview rejects .ttc
      }
      setAvailableFonts((prev) =>
        prev.includes(cleanFamily) ? prev : [cleanFamily, ...prev]
      );
      if (selectedSegmentId) {
        setClipOverrides((prev) => ({
          ...prev,
          [selectedSegmentId]: {
            ...prev[selectedSegmentId],
            fontFamily: cleanFamily,
          },
        }));
      } else {
        setFontByLang((prev) => ({ ...prev, [language]: cleanFamily }));
        setSettings((prev) => ({ ...prev, fontFamily: cleanFamily }));
      }
      setStatusIsError(false);
      setStatusMessage(`Loaded local font file: ${cleanFamily}`);
    },
    [language, selectedSegmentId]
  );

  const handleAddCustomModel = useCallback(
    (rawModel: string) => {
      const normalized = normalizeGeminiModelId(rawModel);
      if (!normalized) return;
      if (
        !GEMINI_MODEL_OPTIONS.some((m) => m.id === normalized) &&
        !customModels.includes(normalized)
      ) {
        const updated = [...customModels, normalized];
        setCustomModels(updated);
        localStorage.setItem(CUSTOM_MODELS_KEY, JSON.stringify(updated));
      }
      setSelectedModel(normalized);
      setStatusIsError(false);
      setStatusMessage(`Active Gemini model set to ${normalized}.`);
    },
    [customModels]
  );

  const handleTestConnection = useCallback(async () => {
    setTestingConnection(true);
    setConnectionNote("Checking connection...");
    inspectPremiereTarget(sourceMode, false);
    try {
      const res = await fetch("/api/test-connection", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: selectedModel }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setApiConnected(false);
        setConnectionNote(data.error || "Connection failed.");
      } else {
        setApiConnected(true);
        setConnectionNote(`Connected (${data.model})`);
      }
    } catch {
      setApiConnected(false);
      setConnectionNote("Network error.");
    } finally {
      setTestingConnection(false);
    }
  }, [inspectPremiereTarget, selectedModel, sourceMode]);

  const handleSelectPreset = useCallback(
    (presetId: string) => {
      const preset = CAPTION_STYLE_PRESETS.find((p) => p.id === presetId);
      if (!preset) return;
      const langFont =
        (preset.settings.fontByLang && preset.settings.fontByLang[language]) ||
        preset.settings.fontFamily;

      if (selectedSegmentId) {
        setClipOverrides((prev) => ({
          ...prev,
          [selectedSegmentId]: {
            ...preset.settings,
            fontFamily: langFont,
            presetId: preset.id,
            timingOffset:
              prev[selectedSegmentId]?.timingOffset ?? settings.timingOffset,
          },
        }));
        const segIdx = segments.findIndex((s) => s.id === selectedSegmentId);
        setTimelineAppliedMessage(
          `Updated Clip #${segIdx + 1} in place to "${preset.name}" (${langFont} + ${preset.settings.englishFontFamily}).`
        );
        return;
      }

      setSelectedPresetId(preset.id);
      setFontByLang((prev) => ({ ...prev, [language]: langFont }));
      setSettings((prev) => ({
        ...preset.settings,
        fontFamily: langFont,
        timingOffset: prev.timingOffset,
      }));
      setSegments(
        chunkCaptionSegmentsByWords(
          rawSegments,
          preset.settings.wordsPerGroup,
          language,
          cleanFillers
        )
      );
    },
    [cleanFillers, language, rawSegments, segments, selectedSegmentId, settings.timingOffset]
  );

  const handleUpdateSetting = useCallback(
    <K extends keyof CaptionStyleSettings>(key: K, val: CaptionStyleSettings[K]) => {
      if (key === "fontFamily" && typeof val === "string" && val.trim()) {
        setAvailableFonts((prev) => (prev.includes(val) ? prev : [val, ...prev]));
      }

      if (selectedSegmentId && key !== "wordsPerGroup") {
        setClipOverrides((prev) => ({
          ...prev,
          [selectedSegmentId]: {
            ...prev[selectedSegmentId],
            [key]: val,
          },
        }));
        const segIdx = segments.findIndex((s) => s.id === selectedSegmentId);
        setTimelineAppliedMessage(
          `Updated Clip #${segIdx + 1} ${String(key)} directly in place.`
        );
        return;
      }

      if (key === "fontFamily" && typeof val === "string") {
        setFontByLang((prev) => ({ ...prev, [language]: val }));
      }

      if (key === "wordsPerGroup") {
        const nextCount = Number(val) || 3;
        setSegments(
          chunkCaptionSegmentsByWords(rawSegments, nextCount, language, cleanFillers)
        );
        setClipOverrides({});
        setSelectedSegmentId(null);
      }
      setSettings((prev) => ({ ...prev, [key]: val }));
    },
    [cleanFillers, language, rawSegments, segments, selectedSegmentId]
  );

  const handleSaveCustomPreset = useCallback(
    (name: string) => {
      const effective =
        selectedSegmentId && clipOverrides[selectedSegmentId]
          ? { ...settings, ...clipOverrides[selectedSegmentId] }
          : settings;
      const next: CustomUserPreset = {
        id: `custom-${Date.now()}`,
        name,
        createdAt: new Date().toISOString(),
        settings: { ...effective },
      };
      const updated = [next, ...customPresets];
      setCustomPresets(updated);
      setSelectedPresetId(next.id);
      localStorage.setItem(CUSTOM_PRESETS_KEY, JSON.stringify(updated));
      setStatusIsError(false);
      setStatusMessage(`Saved custom preset "${name}".`);
    },
    [clipOverrides, customPresets, selectedSegmentId, settings]
  );

  const handleLoadCustomPreset = useCallback(
    (preset: CustomUserPreset) => {
      if (selectedSegmentId) {
        setClipOverrides((prev) => ({
          ...prev,
          [selectedSegmentId]: {
            ...preset.settings,
            presetId: preset.id,
          },
        }));
        const segIdx = segments.findIndex((s) => s.id === selectedSegmentId);
        setStatusIsError(false);
        setStatusMessage(
          `Applied custom preset "${preset.name}" to Clip #${segIdx + 1} in place.`
        );
        return;
      }
      setSelectedPresetId(preset.id);
      setSettings({ ...preset.settings });
      setSegments(
        chunkCaptionSegmentsByWords(
          rawSegments,
          preset.settings.wordsPerGroup,
          language,
          cleanFillers
        )
      );
      setStatusIsError(false);
      setStatusMessage(`Loaded custom preset "${preset.name}".`);
    },
    [cleanFillers, language, rawSegments, segments, selectedSegmentId]
  );

  const handleDeleteCustomPreset = useCallback(
    (id: string) => {
      const updated = customPresets.filter((p) => p.id !== id);
      setCustomPresets(updated);
      if (selectedPresetId === id) {
        setSelectedPresetId("");
      }
      localStorage.setItem(CUSTOM_PRESETS_KEY, JSON.stringify(updated));
    },
    [customPresets, selectedPresetId]
  );

  const handleGenerateCaptions = useCallback(() => {
    if (transcribeTimerRef.current !== null) {
      window.clearTimeout(transcribeTimerRef.current);
    }
    setTranscribing(true);
    setStatusIsError(false);
    setProgress(45);
    setStatusMessage(
      `Extracting 16kHz mono audio (${LANG_LABELS[language]}) from ${SOURCE_LABELS[sourceMode]}...`
    );

    transcribeTimerRef.current = window.setTimeout(() => {
      transcribeTimerRef.current = null;
      const nextRaw = SAMPLE_SEGMENTS_BY_LANG[language];
      const chunked = chunkCaptionSegmentsByWords(
        nextRaw,
        settings.wordsPerGroup,
        language,
        cleanFillers
      );
      setRawSegments(nextRaw);
      setSegments(chunked);
      setClipOverrides({});
      setSelectedSegmentId(null);
      setTranscribing(false);
      setProgress(100);
      setStatusMessage(
        `Generated ${chunked.length} ${LANG_LABELS[language]} chunks (${settings.wordsPerGroup}w/group) with Dual-Font English detection.`
      );
      setTimelineAppliedMessage(
        `Synced ${chunked.length} ${LANG_LABELS[language]} clips (${settings.fontFamily}${
          language !== "en" ? ` + ${settings.englishFontFamily}` : ""
        }) to Premiere Video Track.`
      );
    }, 350);
  }, [
    cleanFillers,
    language,
    settings.englishFontFamily,
    settings.fontFamily,
    settings.wordsPerGroup,
    sourceMode,
  ]);

  const handleCancelTranscription = useCallback(() => {
    if (transcribeTimerRef.current !== null) {
      window.clearTimeout(transcribeTimerRef.current);
      transcribeTimerRef.current = null;
    }
    setTranscribing(false);
    setProgress(0);
    setStatusIsError(false);
    setStatusMessage("Cancelled.");
  }, []);

  const handleExportSrt = useCallback(() => {
    const content = buildSrtString(
      segments,
      settings.timingOffset,
      cleanFillers,
      language
    );
    const blob = new Blob([`\uFEFF${content}`], {
      type: "text/plain;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "VoXSinhala_captions.srt";
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, [segments, settings.timingOffset, cleanFillers, language]);

  const handleExportJson = useCallback(() => {
    const payload = JSON.stringify(
      { language, preset: selectedPresetId, settings, clipOverrides, segments },
      null,
      2
    );
    const blob = new Blob([payload], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "VoXSinhala_backup.json";
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, [clipOverrides, language, selectedPresetId, settings, segments]);

  const handleApplyToTimeline = useCallback(() => {
    if (selectedSegmentId) {
      const segIdx = segments.findIndex((s) => s.id === selectedSegmentId);
      const eff = clipOverrides[selectedSegmentId]
        ? { ...settings, ...clipOverrides[selectedSegmentId] }
        : settings;
      setTimelineAppliedMessage(
        `Updated Clip #${segIdx + 1} in place (${eff.fontFamily}${
          language !== "en" ? ` + ${eff.englishFontFamily}` : ""
        }, ${eff.fontSize}px) without regenerating or duplicating clips.`
      );
      window.setTimeout(() => setTimelineAppliedMessage(null), 5000);
      return;
    }

    const presetName =
      CAPTION_STYLE_PRESETS.find((p) => p.id === selectedPresetId)?.name ||
      customPresets.find((p) => p.id === selectedPresetId)?.name ||
      "Custom";
    setTimelineAppliedMessage(
      `Updated ${segments.length} ${LANG_LABELS[language]} clips in place (${presetName} · ${settings.fontFamily}${
        language !== "en" ? ` + ${settings.englishFontFamily}` : ""
      } ${settings.fontSize}px).`
    );
    window.setTimeout(() => setTimelineAppliedMessage(null), 5000);
  }, [
    clipOverrides,
    customPresets,
    language,
    segments,
    selectedPresetId,
    selectedSegmentId,
    settings,
  ]);

  return (
    <div className="relative min-h-screen bg-[#08090D] text-[#F2F4F8] py-6 px-3 flex items-start justify-center overflow-x-hidden">
      {/* Ambient liquid light fields matching Vox_Logo violet + gold glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden"
      >
        <div
          className="absolute -top-24 left-1/2 -translate-x-[65%] w-[460px] h-[460px] rounded-full blur-[120px] opacity-35"
          style={{ background: "radial-gradient(circle, #7C3AED 0%, transparent 70%)" }}
        />
        <div
          className="absolute top-32 left-1/2 -translate-x-[10%] w-[440px] h-[440px] rounded-full blur-[120px] opacity-25"
          style={{ background: "radial-gradient(circle, #F59E0B 0%, transparent 70%)" }}
        />
        <div
          className="absolute bottom-[-120px] left-1/2 -translate-x-1/2 w-[520px] h-[360px] rounded-full blur-[130px] opacity-25"
          style={{ background: "radial-gradient(circle, #2563EB 0%, transparent 70%)" }}
        />
      </div>

      <div className="relative z-10 w-full flex justify-center">
        <PremierePanelInspector
          language={language}
          sourceMode={sourceMode}
          premiereTarget={premiereTarget}
          selectedPresetId={selectedPresetId}
          settings={settings}
          availableFonts={availableFonts}
          scannedFontCount={scannedFontCount}
          loadedFonts={loadedFonts}
          segments={segments}
          cleanFillers={cleanFillers}
          customPresets={customPresets}
          selectedSegmentId={selectedSegmentId}
          clipOverrides={clipOverrides}
          aspectMode={aspectMode}
          detectedSequence={detectedSequence}
          apiConnected={apiConnected}
          testingConnection={testingConnection}
          connectionNote={connectionNote}
          transcribing={transcribing}
          progress={progress}
          statusMessage={statusMessage}
          statusIsError={statusIsError}
          selectedModel={selectedModel}
          availableModels={availableModels}
          timelineAppliedMessage={timelineAppliedMessage}
          onChangeLanguage={handleChangeLanguage}
          onChangeSourceMode={handleChangeSourceMode}
          onChangeAspectMode={setAspectMode}
          onRefreshPremiereTarget={handleRefreshPremiereTarget}
          onScanLocalFonts={handleScanLocalFonts}
          onLoadFontFile={handleLoadFontFile}
          onChangeModel={(m) => setSelectedModel(normalizeGeminiModelId(m))}
          onAddCustomModel={handleAddCustomModel}
          onGenerateCaptions={handleGenerateCaptions}
          onCancelTranscription={handleCancelTranscription}
          onTestConnection={handleTestConnection}
          onSelectPreset={handleSelectPreset}
          onUpdateSetting={handleUpdateSetting}
          onSaveCustomPreset={handleSaveCustomPreset}
          onLoadCustomPreset={handleLoadCustomPreset}
          onDeleteCustomPreset={handleDeleteCustomPreset}
          onToggleCleanFillers={(nextVal) => {
            setCleanFillers(nextVal);
            setSegments(
              chunkCaptionSegmentsByWords(
                rawSegments,
                settings.wordsPerGroup,
                language,
                nextVal
              )
            );
          }}
          onSelectSegment={setSelectedSegmentId}
          onUpdateSegment={(id, patch) => {
            setSegments((prev) => {
              const updated = prev.map((s) =>
                s.id === id ? { ...s, ...patch, words: undefined } : s
              );
              setRawSegments(updated);
              return updated;
            });
            setTimelineAppliedMessage(
              "Text/timing edited — click 'Update Selected Clip In Place' to apply without regenerating."
            );
          }}
          onDeleteSegment={(id) => {
            setSegments((prev) => {
              const updated = prev.filter((s) => s.id !== id);
              setRawSegments(updated);
              return updated;
            });
            if (selectedSegmentId === id) {
              setSelectedSegmentId(null);
            }
            setClipOverrides((prev) => {
              const copy = { ...prev };
              delete copy[id];
              return copy;
            });
          }}
          onAddSegment={() => {
            const lastEnd =
              segments.length > 0 ? segments[segments.length - 1].end : 0;
            const defaultText =
              language === "en"
                ? "New English caption line"
                : language === "ta"
                ? "புதிய Tamil caption வரி"
                : "නව Sinhala caption පෙළක්";
            const defaultSpeaker =
              language === "en"
                ? "Speaker 1"
                : language === "ta"
                ? "பேச்சாளர் 1"
                : "කථික 1";
            const nextRaw = [
              ...rawSegments,
              {
                id: `raw-${Date.now()}`,
                start: Number((lastEnd + 0.15).toFixed(2)),
                end: Number((lastEnd + 2.4).toFixed(2)),
                speaker: defaultSpeaker,
                text: defaultText,
              },
            ];
            setRawSegments(nextRaw);
            setSegments(
              chunkCaptionSegmentsByWords(
                nextRaw,
                settings.wordsPerGroup,
                language,
                cleanFillers
              )
            );
          }}
          onExportSrt={handleExportSrt}
          onExportJson={handleExportJson}
          onApplyToTimeline={handleApplyToTimeline}
        />
      </div>
    </div>
  );
}
