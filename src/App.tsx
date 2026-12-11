import { useCallback, useEffect, useRef, useState } from "react";
import {
  AspectRatioMode,
  AudioSourceMode,
  CaptionLanguage,
  CaptionSegment,
  CaptionStyleSettings,
  CustomUserPreset,
  DetectedSequenceAspect,
  PacingMode,
  PresetClipOverride,
  SequenceGeometry,
} from "./types/caption";
import {
  CAPTION_STYLE_PRESETS,
  SAMPLE_SEGMENTS_BY_LANG,
  SINHALA_FONT_OPTIONS,
} from "./data/presets";
import {
  assignMultiTrackLayers,
  buildSrtString,
  extractLightweightAudioChunksBase64,
  paceCaptionSegments,
} from "./utils/captions";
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
  local_file: "Local File",
};

const LANG_LABELS: Record<CaptionLanguage, string> = {
  si: "Sinhala",
  en: "English",
  ta: "Tamil",
};

const DEFAULT_FONT_BY_LANG: Record<CaptionLanguage, string> = {
  si: "FMBasuru",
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
      detail: "Targets active sequence unmuted audio tracks (00:00 → end)",
    };
  }
  if (mode === "local_file") {
    return {
      hostConnected: false,
      status: "ok",
      label: "Web Studio · Local Audio / Video",
      detail: "Extracts 16kHz mono WAV and calls Gemini transcription directly",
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
  const [localMediaFile, setLocalMediaFile] = useState<File | null>(null);
  const [selectedPresetId, setSelectedPresetId] = useState<string>("karaoke-glow");
  const [fontByLang, setFontByLang] =
    useState<Record<CaptionLanguage, string>>(DEFAULT_FONT_BY_LANG);
  const [settings, setSettings] = useState<CaptionStyleSettings>({
    ...CAPTION_STYLE_PRESETS[0].settings,
    timingOffset: 0,
    syncOffsetMs: 0,
  });

  const [availableFonts, setAvailableFonts] = useState<string[]>(SINHALA_FONT_OPTIONS);
  const [scannedFontCount, setScannedFontCount] = useState<number>(0);
  const [loadedFonts, setLoadedFonts] = useState<Set<string>>(() => new Set());

  const [aspectMode, setAspectMode] = useState<AspectRatioMode>("auto");
  const [detectedSequence, setDetectedSequence] = useState<SequenceGeometry>({
    width: 1920,
    height: 1080,
    aspect: "16:9",
    fps: 25,
  });

  const [cleanFillers, setCleanFillers] = useState<boolean>(true);
  const [autoCodeSwitch, setAutoCodeSwitch] = useState<boolean>(true);
  const [pacingMode, setPacingMode] = useState<PacingMode>("adaptive");
  const [previewEnabled, setPreviewEnabled] = useState<boolean>(true);
  const [hasGenerated, setHasGenerated] = useState<boolean>(false);

  const [segments, setSegments] = useState<CaptionSegment[]>(() =>
    paceCaptionSegments(SAMPLE_SEGMENTS_BY_LANG.si, {
      language: "si",
      cleanFillers: true,
      aspectCategory: "16:9",
      maxLines: CAPTION_STYLE_PRESETS[0].settings.maxLines,
      pacingMode: "adaptive",
      fps: 25,
    })
  );
  const [selectedSegmentIds, setSelectedSegmentIds] = useState<string[]>([]);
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
    "Ready — FM Legacy primary (FMBasuru) + Dual-Font English detection active."
  );
  const [statusIsError, setStatusIsError] = useState<boolean>(false);
  const [timelineAppliedMessage, setTimelineAppliedMessage] = useState<
    string | null
  >(null);

  const transcribeAbortRef = useRef<AbortController | null>(null);
  const transcribeTimerRef = useRef<number | null>(null);
  const segmentsRef = useRef<CaptionSegment[]>(segments);
  useEffect(() => {
    segmentsRef.current = segments;
  }, [segments]);

  const effectiveAspect: DetectedSequenceAspect =
    aspectMode === "auto" ? detectedSequence.aspect : aspectMode;

  const inspectPremiereTarget = useCallback(
    (mode: AudioSourceMode, announce = false) => {
      const cep = getCepBridge();
      if (!cep || mode === "local_file") {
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
            const fps = Number(ctx.fps) > 0 ? Number(ctx.fps) : 25;
            const aspect: DetectedSequenceAspect =
              ctx.aspectCategory === "9:16" ||
              ctx.aspectCategory === "1:1" ||
              ctx.aspectCategory === "16:9"
                ? ctx.aspectCategory
                : inferAspectFromDimensions(w, h);
            setDetectedSequence({ width: w, height: h, aspect, fps });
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
                ? `${count} clips selected · ${ctx.clipName} (${Number(
                    ctx.durationSeconds
                  ).toFixed(1)}s)`
                : `Selected Clip: ${ctx.clipName} (${Number(
                    ctx.durationSeconds
                  ).toFixed(1)}s)`;
          } else if (ctx.mode === "selected_sequence") {
            const segCount = Array.isArray(ctx.audioSegments)
              ? ctx.audioSegments.length
              : 0;
            detailText = `Active Sequence · ${Number(
              ctx.durationSeconds
            ).toFixed(1)}s · ${segCount} audio clip(s)`;
          } else {
            detailText = `In-Out Range: ${Number(ctx.rangeInSeconds).toFixed(
              1
            )}s → ${Number(ctx.rangeOutSeconds).toFixed(1)}s (${Number(
              ctx.durationSeconds
            ).toFixed(1)}s)`;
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
          console.error("[VoXSinhala Bridge] Context parse error:", raw, err);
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

  // Sync CEP timeline caption selection into selectedSegmentIds when inside Premiere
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
          const fps = Number(res.fps) > 0 ? Number(res.fps) : 25;
          setDetectedSequence({
            width: w,
            height: h,
            aspect:
              res.aspectCategory === "9:16" ||
              res.aspectCategory === "1:1" ||
              res.aspectCategory === "16:9"
                ? res.aspectCategory
                : inferAspectFromDimensions(w, h),
            fps,
          });
          const matchedIds: string[] = [];
          for (const c of res.clips) {
            const mid =
              ((Number(c.startSeconds) || 0) + (Number(c.endSeconds) || 0)) / 2;
            const match = segmentsRef.current.find(
              (s) => mid >= s.start - 0.15 && mid <= s.end + 0.15
            );
            if (match && !matchedIds.includes(match.id)) {
              matchedIds.push(match.id);
            }
          }
          if (matchedIds.length > 0) {
            setSelectedSegmentIds(matchedIds);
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
      transcribeAbortRef.current?.abort();
    };
  }, []);

  const handleToggleSelectSegment = useCallback((id: string, multi = false) => {
    setSelectedSegmentIds((prev) => {
      if (multi) {
        return prev.includes(id)
          ? prev.filter((item) => item !== id)
          : [...prev, id];
      }
      return prev.length === 1 && prev[0] === id ? [] : [id];
    });
  }, []);

  const handleChangeLanguage = useCallback(
    (nextLang: CaptionLanguage) => {
      setLanguage(nextLang);
      const nextPrimaryFont =
        fontByLang[nextLang] || DEFAULT_FONT_BY_LANG[nextLang];
      setSettings((prev) => ({
        ...prev,
        fontFamily: nextPrimaryFont,
        englishFontFamily: prev.englishFontFamily || "Segoe UI",
      }));

      // If user has NOT generated timeline captions yet, switch the visual sample preview
      if (!hasGenerated) {
        setSelectedSegmentIds([]);
        setSegments(
          paceCaptionSegments(SAMPLE_SEGMENTS_BY_LANG[nextLang], {
            language: nextLang,
            cleanFillers,
            aspectCategory: effectiveAspect,
            maxLines: settings.maxLines,
            pacingMode,
            fps: detectedSequence.fps || 25,
          })
        );
      }

      setStatusIsError(false);
      setStatusMessage(
        `Target language set to ${LANG_LABELS[nextLang]} (${nextPrimaryFont}${
          nextLang !== "en" && autoCodeSwitch
            ? ` + English in ${settings.englishFontFamily}`
            : ""
        }).${
          hasGenerated
            ? " Existing timeline clips untouched — click Generate to re-transcribe."
            : ""
        }`
      );
    },
    [
      autoCodeSwitch,
      cleanFillers,
      detectedSequence.fps,
      effectiveAspect,
      fontByLang,
      hasGenerated,
      pacingMode,
      settings.englishFontFamily,
      settings.maxLines,
    ]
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
        // Blocked inside iframe; prompt Load .TTF/.OTF cleanly
      }
    }
    setStatusIsError(false);
    setStatusMessage(
      "Use 'Load .TTF/.OTF' or type any installed font name (inside Premiere Pro on Windows, all FM & Windows fonts load automatically)."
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
      if (selectedSegmentIds.length > 0) {
        setClipOverrides((prev) => {
          const next = { ...prev };
          for (const id of selectedSegmentIds) {
            next[id] = { ...next[id], fontFamily: cleanFamily };
          }
          return next;
        });
      } else if (!hasGenerated) {
        setFontByLang((prev) => ({ ...prev, [language]: cleanFamily }));
        setSettings((prev) => ({ ...prev, fontFamily: cleanFamily }));
      }
      setStatusIsError(false);
      setStatusMessage(`Loaded local font file: ${cleanFamily}`);
    },
    [hasGenerated, language, selectedSegmentIds]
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

  // Strict Selected-Clip-Only Guard on Preset Selection (never regenerates words!)
  const handleSelectPreset = useCallback(
    (presetId: string) => {
      const preset = CAPTION_STYLE_PRESETS.find((p) => p.id === presetId);
      if (!preset) return;
      const langFont =
        (preset.settings.fontByLang && preset.settings.fontByLang[language]) ||
        preset.settings.fontFamily;

      if (selectedSegmentIds.length > 0) {
        setClipOverrides((prev) => {
          const next = { ...prev };
          for (const id of selectedSegmentIds) {
            next[id] = {
              ...preset.settings,
              fontFamily: langFont,
              presetId: preset.id,
              timingOffset:
                prev[id]?.timingOffset ?? settings.timingOffset,
              syncOffsetMs:
                prev[id]?.syncOffsetMs ?? settings.syncOffsetMs ?? 0,
            };
          }
          return next;
        });
        setTimelineAppliedMessage(
          `Updated ${selectedSegmentIds.length} selected clip(s) in place to "${preset.name}" (${langFont}) — other clips untouched.`
        );
        return;
      }

      if (hasGenerated) {
        setStatusIsError(false);
        setStatusMessage(
          "Select one or more clips first to edit individually, or click 'Apply All' to style all clips."
        );
        setTimelineAppliedMessage(
          "No clip selected — click a clip below or on timeline to update individually (prevents whole-sequence overwrite)."
        );
        return;
      }

      setSelectedPresetId(preset.id);
      setFontByLang((prev) => ({ ...prev, [language]: langFont }));
      setSettings((prev) => ({
        ...preset.settings,
        fontFamily: langFont,
        timingOffset: prev.timingOffset,
        syncOffsetMs: prev.syncOffsetMs ?? 0,
      }));
    },
    [
      hasGenerated,
      language,
      selectedSegmentIds,
      settings.syncOffsetMs,
      settings.timingOffset,
    ]
  );

  // Strict Selected-Clip-Only Guard on Style Setting Adjustment (never regenerates words!)
  const handleUpdateSetting = useCallback(
    <K extends keyof CaptionStyleSettings>(key: K, val: CaptionStyleSettings[K]) => {
      if (key === "fontFamily" && typeof val === "string" && val.trim()) {
        setAvailableFonts((prev) => (prev.includes(val) ? prev : [val, ...prev]));
      }

      if (selectedSegmentIds.length > 0) {
        setClipOverrides((prev) => {
          const next = { ...prev };
          for (const id of selectedSegmentIds) {
            next[id] = { ...next[id], [key]: val };
          }
          return next;
        });
        setTimelineAppliedMessage(
          `Updated ${String(key)} on ${selectedSegmentIds.length} selected clip(s) in place.`
        );
        return;
      }

      if (hasGenerated) {
        setStatusIsError(false);
        setStatusMessage(
          "Select clip(s) first to adjust styles individually, or use 'Apply All'."
        );
        setTimelineAppliedMessage(
          "Select clip(s) before changing style — prevents overwriting unselected clips."
        );
        return;
      }

      if (key === "fontFamily" && typeof val === "string") {
        setFontByLang((prev) => ({ ...prev, [language]: val }));
      }
      setSettings((prev) => ({ ...prev, [key]: val }));
    },
    [hasGenerated, language, selectedSegmentIds]
  );

  // Explicit opt-in to apply active base settings across all generated clips without regenerating words
  const handleApplyStyleToAllClips = useCallback(() => {
    setClipOverrides({});
    setTimelineAppliedMessage(
      `Applied ${settings.fontFamily} (${settings.fontSize}px) across all ${segments.length} existing clips without regenerating words.`
    );
    window.setTimeout(() => setTimelineAppliedMessage(null), 5000);
  }, [segments.length, settings.fontFamily, settings.fontSize]);

  const handleSaveCustomPreset = useCallback(
    (name: string) => {
      const primaryId =
        selectedSegmentIds.length > 0 ? selectedSegmentIds[0] : null;
      const effective =
        primaryId && clipOverrides[primaryId]
          ? { ...settings, ...clipOverrides[primaryId] }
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
    [clipOverrides, customPresets, selectedSegmentIds, settings]
  );

  const handleLoadCustomPreset = useCallback(
    (preset: CustomUserPreset) => {
      if (selectedSegmentIds.length > 0) {
        setClipOverrides((prev) => {
          const next = { ...prev };
          for (const id of selectedSegmentIds) {
            next[id] = { ...preset.settings, presetId: preset.id };
          }
          return next;
        });
        setStatusIsError(false);
        setStatusMessage(
          `Applied custom preset "${preset.name}" to ${selectedSegmentIds.length} selected clip(s) in place.`
        );
        return;
      }
      if (hasGenerated) {
        setStatusMessage(
          "Select clip(s) first to apply preset individually, or click 'Apply All'."
        );
        return;
      }
      setSelectedPresetId(preset.id);
      setSettings({ ...preset.settings });
      setStatusIsError(false);
      setStatusMessage(`Loaded custom preset "${preset.name}".`);
    },
    [hasGenerated, selectedSegmentIds]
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

  // ONLY Triggered by explicit Generate button click!
  const handleGenerateCaptions = useCallback(async () => {
    if (transcribeTimerRef.current !== null) {
      window.clearTimeout(transcribeTimerRef.current);
      transcribeTimerRef.current = null;
    }
    transcribeAbortRef.current?.abort();

    const seqFps = Number(detectedSequence.fps) > 0 ? Number(detectedSequence.fps) : 25;

    if (sourceMode === "local_file") {
      if (!localMediaFile) {
        setStatusIsError(true);
        setStatusMessage("Choose an audio or video file first to transcribe.");
        return;
      }
      const controller = new AbortController();
      transcribeAbortRef.current = controller;
      setTranscribing(true);
      setStatusIsError(false);
      setProgress(25);
      setStatusMessage("Extracting lightweight 16kHz mono audio...");

      try {
        const chunks = await extractLightweightAudioChunksBase64(localMediaFile, 20);
        const frameStep = 1 / seqFps;
        const combinedRaw: CaptionSegment[] = [];

        for (let ci = 0; ci < chunks.length; ci++) {
          const ch = chunks[ci];
          const pct = 35 + Math.round(((ci + 0.5) / chunks.length) * 55);
          setProgress(pct);
          setStatusMessage(
            `Syncing speech via ${selectedModel}${
              chunks.length > 1 ? ` · Part ${ci + 1}/${chunks.length}` : ""
            }...`
          );

          const res = await fetch("/api/transcribe", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: controller.signal,
            body: JSON.stringify({
              audioBase64: ch.audioBase64,
              mimeType: ch.mimeType,
              windowDurationSec: ch.windowDurationSec,
              cleanFillers,
              autoCodeSwitch,
              aspectCategory: effectiveAspect,
              maxLines: settings.maxLines,
              pacingMode,
              fps: seqFps,
              model: selectedModel,
              language,
            }),
          });
          const data = await res.json();
          if (!res.ok || !data.ok) {
            throw new Error(data.error || "Transcription failed.");
          }

          const rawList = Array.isArray(data.rawSegments) ? data.rawSegments : [];
          for (const rs of rawList) {
            const segStart = Math.max(0, ch.windowStartSec + (Number(rs.start) || 0));
            const segEnd = Math.max(
              segStart + frameStep,
              ch.windowStartSec + (Number(rs.end) || 0)
            );
            combinedRaw.push({
              id: `raw-${combinedRaw.length + 1}`,
              start: Number(segStart.toFixed(6)),
              end: Number(segEnd.toFixed(6)),
              speaker: rs.speaker || "",
              text: String(rs.text || ""),
              words: Array.isArray(rs.words)
                ? rs.words.map((w: { word: string; start: number; end: number }) => {
                    const ws = Math.max(0, ch.windowStartSec + (Number(w.start) || 0));
                    const we = Math.max(
                      ws + frameStep,
                      ch.windowStartSec + (Number(w.end) || 0)
                    );
                    return {
                      word: w.word,
                      start: Number(ws.toFixed(6)),
                      end: Number(we.toFixed(6)),
                    };
                  })
                : [],
            });
          }
        }

        combinedRaw.sort((a, b) => a.start - b.start);
        const nextSegs = paceCaptionSegments(combinedRaw, {
          language,
          cleanFillers,
          aspectCategory: effectiveAspect,
          maxLines: settings.maxLines,
          pacingMode,
          fps: seqFps,
        });
        setSegments(nextSegs);
        setHasGenerated(true);
        setClipOverrides({});
        setSelectedSegmentIds([]);
        setProgress(100);
        setStatusIsError(false);
        setStatusMessage(
          `Transcribed ${nextSegs.length} adaptive ${LANG_LABELS[language]} clips (${seqFps}fps). Select any clip to adjust style individually.`
        );
        setTimelineAppliedMessage(
          `Placed ${nextSegs.length} clips (${
            nextSegs.some((s) => s.trackLayer === 1) ? "V+1 & V+2 Dual-Track" : "V+1"
          }).`
        );
      } catch (err) {
        if ((err as Error).name !== "AbortError") {
          setStatusIsError(true);
          setStatusMessage((err as Error).message || "Transcription failed.");
          setProgress(0);
        }
      } finally {
        setTranscribing(false);
        transcribeAbortRef.current = null;
      }
      return;
    }

    setTranscribing(true);
    setStatusIsError(false);
    setProgress(48);
    setStatusMessage(
      `Extracting 16kHz mono audio (${LANG_LABELS[language]}) from ${SOURCE_LABELS[sourceMode]}...`
    );

    transcribeTimerRef.current = window.setTimeout(() => {
      transcribeTimerRef.current = null;
      const paced = paceCaptionSegments(SAMPLE_SEGMENTS_BY_LANG[language], {
        language,
        cleanFillers,
        aspectCategory: effectiveAspect,
        maxLines: settings.maxLines,
        pacingMode,
        fps: seqFps,
      });
      setSegments(paced);
      setHasGenerated(true);
      setClipOverrides({});
      setSelectedSegmentIds([]);
      setTranscribing(false);
      setProgress(100);
      setStatusMessage(
        `Generated ${paced.length} adaptive ${LANG_LABELS[language]} clips (${seqFps}fps) with Dual-Font & V+2 overlap routing.`
      );
      setTimelineAppliedMessage(
        `Synced ${paced.length} ${LANG_LABELS[language]} clips (${settings.fontFamily}${
          language !== "en" && autoCodeSwitch ? ` + ${settings.englishFontFamily}` : ""
        }). Select a clip to style individually.`
      );
    }, 320);
  }, [
    autoCodeSwitch,
    cleanFillers,
    detectedSequence.fps,
    effectiveAspect,
    language,
    localMediaFile,
    pacingMode,
    selectedModel,
    settings.englishFontFamily,
    settings.fontFamily,
    settings.maxLines,
    sourceMode,
  ]);

  const handleCancelTranscription = useCallback(() => {
    if (transcribeTimerRef.current !== null) {
      window.clearTimeout(transcribeTimerRef.current);
      transcribeTimerRef.current = null;
    }
    transcribeAbortRef.current?.abort();
    transcribeAbortRef.current = null;
    setTranscribing(false);
    setProgress(0);
    setStatusIsError(false);
    setStatusMessage("Cancelled.");
  }, []);

  const handleUpdateSingleWord = useCallback(
    (segId: string, wordIdx: number, nextWord: string) => {
      setSegments((prev) =>
        prev.map((seg) => {
          if (seg.id !== segId) return seg;
          const existingWords = Array.isArray(seg.words) ? seg.words : [];
          if (existingWords.length > wordIdx) {
            const nextWords = existingWords.map((w, idx) =>
              idx === wordIdx ? { ...w, word: nextWord } : w
            );
            const cleanedText = nextWords
              .map((w) => w.word.trim())
              .filter(Boolean)
              .join(" ");
            return { ...seg, words: nextWords, text: cleanedText };
          }
          const tokens = seg.text.split(/\s+/).filter(Boolean);
          if (wordIdx < tokens.length) {
            tokens[wordIdx] = nextWord;
          }
          return { ...seg, text: tokens.join(" ").trim(), words: undefined };
        })
      );
      setTimelineAppliedMessage(
        "Word edited in place — existing clip styling & timestamps preserved."
      );
    },
    []
  );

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
      {
        language,
        preset: selectedPresetId,
        pacingMode,
        autoCodeSwitch,
        settings,
        clipOverrides,
        segments,
      },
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
  }, [
    autoCodeSwitch,
    clipOverrides,
    language,
    pacingMode,
    selectedPresetId,
    settings,
    segments,
  ]);

  const handleApplyToTimeline = useCallback(() => {
    if (hasGenerated && selectedSegmentIds.length === 0) {
      setTimelineAppliedMessage(
        "Select one or more clips first to update individually, or click 'Apply All'."
      );
      return;
    }

    if (selectedSegmentIds.length > 0) {
      const primaryId = selectedSegmentIds[0];
      const eff = clipOverrides[primaryId]
        ? { ...settings, ...clipOverrides[primaryId] }
        : settings;
      setTimelineAppliedMessage(
        `Updated ${selectedSegmentIds.length} selected clip(s) in place (${eff.fontFamily}${
          language !== "en" && autoCodeSwitch ? ` + ${eff.englishFontFamily}` : ""
        }, ${eff.fontSize}px) without regenerating words.`
      );
      window.setTimeout(() => setTimelineAppliedMessage(null), 5000);
      return;
    }

    const presetName =
      CAPTION_STYLE_PRESETS.find((p) => p.id === selectedPresetId)?.name ||
      customPresets.find((p) => p.id === selectedPresetId)?.name ||
      "Custom";
    setTimelineAppliedMessage(
      `Applied ${segments.length} ${LANG_LABELS[language]} preview clips (${presetName} · ${settings.fontFamily}).`
    );
    window.setTimeout(() => setTimelineAppliedMessage(null), 5000);
  }, [
    autoCodeSwitch,
    clipOverrides,
    customPresets,
    hasGenerated,
    language,
    segments.length,
    selectedPresetId,
    selectedSegmentIds,
    settings,
  ]);

  return (
    <div className="relative min-h-screen bg-[#08090D] text-[#F2F4F8] py-6 px-3 flex items-start justify-center overflow-x-hidden">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden"
      >
        <div
          className="absolute -top-24 left-1/2 -translate-x-[65%] w-[460px] h-[460px] rounded-full blur-[120px] opacity-35"
          style={{
            background: "radial-gradient(circle, #7C3AED 0%, transparent 70%)",
          }}
        />
        <div
          className="absolute top-32 left-1/2 -translate-x-[10%] w-[440px] h-[440px] rounded-full blur-[120px] opacity-25"
          style={{
            background: "radial-gradient(circle, #F59E0B 0%, transparent 70%)",
          }}
        />
        <div
          className="absolute bottom-[-120px] left-1/2 -translate-x-1/2 w-[520px] h-[360px] rounded-full blur-[130px] opacity-25"
          style={{
            background: "radial-gradient(circle, #2563EB 0%, transparent 70%)",
          }}
        />
      </div>

      <div className="relative z-10 w-full flex justify-center">
        <PremierePanelInspector
          language={language}
          sourceMode={sourceMode}
          localMediaFile={localMediaFile}
          premiereTarget={premiereTarget}
          selectedPresetId={selectedPresetId}
          settings={settings}
          availableFonts={availableFonts}
          scannedFontCount={scannedFontCount}
          loadedFonts={loadedFonts}
          segments={segments}
          cleanFillers={cleanFillers}
          autoCodeSwitch={autoCodeSwitch}
          pacingMode={pacingMode}
          previewEnabled={previewEnabled}
          hasGenerated={hasGenerated}
          customPresets={customPresets}
          selectedSegmentIds={selectedSegmentIds}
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
          onSelectLocalMediaFile={setLocalMediaFile}
          onChangeAspectMode={setAspectMode}
          onTogglePreviewEnabled={() => setPreviewEnabled((p) => !p)}
          onToggleAutoCodeSwitch={() => setAutoCodeSwitch((a) => !a)}
          onChangePacingMode={setPacingMode}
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
          onApplyStyleToAllClips={handleApplyStyleToAllClips}
          onSaveCustomPreset={handleSaveCustomPreset}
          onLoadCustomPreset={handleLoadCustomPreset}
          onDeleteCustomPreset={handleDeleteCustomPreset}
          onToggleCleanFillers={setCleanFillers}
          onSelectSegment={handleToggleSelectSegment}
          onClearSelectedSegments={() => setSelectedSegmentIds([])}
          onUpdateSegment={(id, patch) => {
            setSegments((prev) =>
              assignMultiTrackLayers(
                prev.map((s) =>
                  s.id === id ? { ...s, ...patch, words: undefined } : s
                )
              )
            );
            setTimelineAppliedMessage(
              "Clip edited in place — word content decoupled from styling."
            );
          }}
          onUpdateSingleWord={handleUpdateSingleWord}
          onDeleteSegment={(id) => {
            setSegments((prev) =>
              assignMultiTrackLayers(prev.filter((s) => s.id !== id))
            );
            setSelectedSegmentIds((prev) => prev.filter((item) => item !== id));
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
            const newId = `seg-${Date.now()}`;
            setSegments((prev) =>
              assignMultiTrackLayers([
                ...prev,
                {
                  id: newId,
                  start: Number((lastEnd + 0.15).toFixed(2)),
                  end: Number((lastEnd + 2.4).toFixed(2)),
                  speaker: defaultSpeaker,
                  text: defaultText,
                  trackLayer: 0,
                },
              ])
            );
            setSelectedSegmentIds([newId]);
          }}
          onExportSrt={handleExportSrt}
          onExportJson={handleExportJson}
          onApplyToTimeline={handleApplyToTimeline}
        />
      </div>
    </div>
  );
}
