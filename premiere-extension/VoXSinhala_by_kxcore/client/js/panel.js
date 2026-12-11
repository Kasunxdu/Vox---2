/**
 * VoXසිංහල by kxcore — Main CEP Panel Controller
 * Features:
 *   - Premiere Pro ExtendScript bridge (Selected Clips, Sequence, In-Out Range, Local File)
 *   - Dual-Font Code-Switching Detection (auto-assigns dedicated English font inside Sinhala/Tamil captions)
 *   - FM Legacy Fonts as Primary Default for Sinhala (FM Basuru default + Unicode <-> FM encoding)
 *   - Aspect-Ratio-Aware Preview Monitor (Auto-detects 16:9 / 9:16 / 1:1 from active sequence + manual toggle)
 *   - Instant Live Editing of Existing Timeline Clips In Place (no duplicate clips or re-generation)
 */
(function () {
  var fs = typeof require === "function" ? require("fs") : null;
  var path = typeof require === "function" ? require("path") : null;
  var os = typeof require === "function" ? require("os") : null;

  var csInterface = new CSInterface();
  var activeAbortController = null;

  var LANG_META = {
    si: {
      label: "Sinhala",
      primaryFontLabel: "Sinhala Font (FM Default)",
      defaultPrimaryFont: "FM Basuru",
      generateBtn: "Generate Sinhala Captions",
      fillerLabel: "Filler Word Clean-up (ආ..., ම්...)",
      defaultLine: "නව සිංහල Caption පෙළක්",
      defaultSpeaker: "කථික 1"
    },
    en: {
      label: "English",
      primaryFontLabel: "English Caption Font",
      defaultPrimaryFont: "Segoe UI",
      generateBtn: "Generate English Captions",
      fillerLabel: "Filler Word Clean-up (um, uh...)",
      defaultLine: "New English caption line",
      defaultSpeaker: "Speaker 1"
    },
    ta: {
      label: "Tamil",
      primaryFontLabel: "Tamil Caption Font",
      defaultPrimaryFont: "Noto Sans Tamil",
      generateBtn: "Generate Tamil Captions",
      fillerLabel: "Filler Word Clean-up (ஆ..., ம்...)",
      defaultLine: "புதிய தமிழ் Caption வரி",
      defaultSpeaker: "பேச்சாளர் 1"
    }
  };

  var DEFAULT_RAW_SAMPLES_BY_LANG = {
    si: [
      {
        id: "raw-1",
        start: 0.4,
        end: 3.1,
        speaker: "කථික 1",
        text: "සුභ උදෑසනක් යාළුවනේ, අද අපි Premiere Pro Plugin ගැන කතා කරමු."
      },
      {
        id: "raw-2",
        start: 3.25,
        end: 6.4,
        speaker: "කථික 1",
        text: "Video Edit කරන විට Auto Sinhala Captions ඉතාම වේගයෙන් හදන්න පුළුවන්."
      }
    ],
    en: [
      {
        id: "raw-1",
        start: 0.4,
        end: 3.1,
        speaker: "Speaker 1",
        text: "Welcome back everyone, today we are testing VoXSinhala captions."
      },
      {
        id: "raw-2",
        start: 3.25,
        end: 6.4,
        speaker: "Speaker 1",
        text: "Every slider updates your Premiere Pro timeline directly in place."
      }
    ],
    ta: [
      {
        id: "raw-1",
        start: 0.4,
        end: 3.1,
        speaker: "பேச்சாளர் 1",
        text: "வணக்கம் நண்பர்களே, இன்று நாம் Premiere Pro Plugin பற்றிப் பேசலாம்."
      },
      {
        id: "raw-2",
        start: 3.25,
        end: 6.4,
        speaker: "பேச்சாளர் 1",
        text: "Video Edit செய்யும் போது Auto Captions விரைவாக உருவாக்கலாம்."
      }
    ]
  };

  function cloneSegmentList(list) {
    return (list || []).map(function (s, idx) {
      return {
        id: s.id || ("seg-" + (idx + 1)),
        start: Number(s.start) || 0,
        end: Number(s.end) || 0.5,
        speaker: s.speaker || "",
        text: String(s.text || ""),
        words: Array.isArray(s.words)
          ? s.words.map(function (w) {
              return { word: w.word, start: Number(w.start) || 0, end: Number(w.end) || 0 };
            })
          : []
      };
    });
  }

  var initialPreset = window.VOX_STYLE_PRESETS[0];

  var state = {
    language: "si",
    sourceMode: "selected_clips",
    selectedPresetId: initialPreset.id,
    settings: Object.assign({}, initialPreset.settings, {
      fontFamily: "FM Basuru",
      englishFontFamily: initialPreset.settings.englishFontFamily || "Segoe UI",
      timingOffset: 0
    }),
    fontByLang: {
      si: "FM Basuru",
      ta: "Noto Sans Tamil",
      en: "Segoe UI"
    },
    cleanFillers: true,
    liveTimelineSync: true,
    syncSrtTrack: false,
    hasTranscribed: false,
    hasTimelineCaptions: false,
    customPresets: [],
    lastPremiereCtx: null,
    localFontMap: {},
    localMediaPath: "",
    localMediaName: "",
    previewTimeSec: 0.6,
    previewPlaying: false,
    previewAspectMode: "auto",
    detectedSeqAspect: "16:9",
    detectedSeqDims: { width: 1920, height: 1080 },
    selectedSegmentId: null,
    selectedTimelineClips: [],
    clipOverrides: {},
    renderedManifest: [],
    renderedBatchDir: "",
    renderedStructureSig: "",
    rawSegments: cloneSegmentList(DEFAULT_RAW_SAMPLES_BY_LANG.si),
    segments: []
  };

  var bridgeState = {
    selfHealAttempted: false,
    startupRetryScheduled: false,
    lastDiagnostic: "",
    fullReport: ""
  };

  var syncDebounceTimer = null;
  var isSyncingTimeline = false;
  var pendingResync = false;
  var pendingSyncIsStructural = false;
  var previewRafId = null;
  var previewLastTickMs = 0;

  function rechunkSegments() {
    if (window.VoxGeminiService && typeof window.VoxGeminiService.chunkSegmentsByWordsPerGroup === "function") {
      state.segments = window.VoxGeminiService.chunkSegmentsByWordsPerGroup(
        state.rawSegments,
        state.settings.wordsPerGroup,
        state.language,
        state.cleanFillers
      );
    } else {
      state.segments = cloneSegmentList(state.rawSegments);
    }
    if (state.selectedSegmentId && !state.segments.some(function (s) { return s.id === state.selectedSegmentId; })) {
      state.selectedSegmentId = null;
    }
  }

  rechunkSegments();

  function el(id) {
    return document.getElementById(id);
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function formatShortTime(seconds) {
    var safe = Math.max(0, Number(seconds) || 0);
    var m = Math.floor(safe / 60);
    var s = (safe % 60).toFixed(1).padStart(4, "0");
    return String(m).padStart(2, "0") + ":" + s;
  }

  function formatSrtTime(seconds) {
    var msTotal = Math.max(0, Math.round(seconds * 1000));
    var h = Math.floor(msTotal / 3600000);
    var m = Math.floor((msTotal % 3600000) / 60000);
    var s = Math.floor((msTotal % 60000) / 1000);
    var ms = msTotal % 1000;
    return String(h).padStart(2, "0") + ":" + String(m).padStart(2, "0") + ":" +
      String(s).padStart(2, "0") + "," + String(ms).padStart(3, "0");
  }

  function computeStructureSignature(settingsObj, presetIdStr) {
    var s = settingsObj || state.settings;
    var p = presetIdStr || state.selectedPresetId;
    var usesWordStates =
      s.animationStyle === "glow-highlight" ||
      p === "box-highlight" ||
      p === "typewriter" ||
      p === "emphasis-zoom";
    var ids = state.segments.map(function (seg) {
      return seg.id + ":" + Number(seg.start).toFixed(2) + "-" + Number(seg.end).toFixed(2);
    }).join("|");
    return [state.language, s.wordsPerGroup, usesWordStates ? "W1" : "W0", ids].join("::");
  }

  function getTimelineCachePath() {
    if (!path || !os) return "";
    var appData = process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming");
    return path.join(appData, "VoXSinhala_by_kxcore", "timeline_cache.json");
  }

  function saveTimelineCache() {
    if (!fs) return;
    try {
      var p = getTimelineCachePath();
      if (!p) return;
      var dir = path.dirname(p);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      var payload = {
        language: state.language,
        selectedPresetId: state.selectedPresetId,
        settings: state.settings,
        fontByLang: state.fontByLang,
        clipOverrides: state.clipOverrides,
        rawSegments: state.rawSegments,
        segments: state.segments,
        renderedManifest: state.renderedManifest,
        renderedBatchDir: state.renderedBatchDir,
        renderedStructureSig: state.renderedStructureSig,
        hasTimelineCaptions: state.hasTimelineCaptions
      };
      fs.writeFileSync(p, JSON.stringify(payload), "utf8");
    } catch (e) {}
  }

  function loadTimelineCache() {
    if (!fs) return;
    try {
      var p = getTimelineCachePath();
      if (!p || !fs.existsSync(p)) return;
      var raw = JSON.parse(fs.readFileSync(p, "utf8"));
      if (!raw || typeof raw !== "object") return;
      if (Array.isArray(raw.renderedManifest) && raw.renderedManifest.length > 0 && Array.isArray(raw.segments) && raw.segments.length > 0) {
        state.renderedManifest = raw.renderedManifest;
        state.renderedBatchDir = raw.renderedBatchDir || "";
        state.renderedStructureSig = raw.renderedStructureSig || "";
        state.clipOverrides = raw.clipOverrides || {};
        state.hasTimelineCaptions = Boolean(raw.hasTimelineCaptions);
        if (raw.hasTimelineCaptions) {
          state.rawSegments = cloneSegmentList(raw.rawSegments && raw.rawSegments.length ? raw.rawSegments : raw.segments);
          state.segments = cloneSegmentList(raw.segments);
        }
      }
    } catch (e) {}
  }

  function getEffectiveSettings(segmentId) {
    if (segmentId && state.clipOverrides[segmentId]) {
      return Object.assign({}, state.settings, state.clipOverrides[segmentId]);
    }
    return Object.assign({}, state.settings);
  }

  function getEffectivePresetId(segmentId) {
    if (segmentId && state.clipOverrides[segmentId] && state.clipOverrides[segmentId].presetId) {
      return state.clipOverrides[segmentId].presetId;
    }
    return state.selectedPresetId;
  }

  function buildSrtContent() {
    var offset = Number(state.settings.timingOffset) || 0;
    return state.segments.map(function (seg, idx) {
      var start = Math.max(0, seg.start + offset);
      var end = Math.max(start + 0.25, seg.end + offset);
      var text = state.cleanFillers
        ? window.VoxGeminiService.cleanFillerWords(seg.text, state.language)
        : seg.text.trim();
      var eff = getEffectiveSettings(seg.id);
      if (window.VoxFmConverter && state.language === "si" && window.VoxFmConverter.isFmLegacyFont(eff.fontFamily)) {
        text = window.VoxFmConverter.convertTextForFont(text, eff.fontFamily, state.language, true);
      }
      return (idx + 1) + "\n" + formatSrtTime(start) + " --> " + formatSrtTime(end) + "\n" + text + "\n";
    }).join("\n");
  }

  function setStatus(message, progressPercent, isError) {
    var statusEl = el("statusText");
    var barEl = el("progressFill");
    if (statusEl) {
      statusEl.textContent = message;
      statusEl.className = "status-text " + (isError ? "status-error" : "");
    }
    if (barEl && typeof progressPercent === "number") {
      barEl.style.width = Math.max(0, Math.min(100, progressPercent)) + "%";
    }
  }

  function escapeForExtendScriptString(str) {
    return String(str || "")
      .replace(/\\/g, "\\\\")
      .replace(/"/g, '\\"')
      .replace(/\r/g, "\\r")
      .replace(/\n/g, "\\n")
      .replace(/\t/g, "\\t")
      .replace(/\u2028/g, "\\u2028")
      .replace(/\u2029/g, "\\u2029");
  }

  function formatRawExtendScriptPreview(raw) {
    if (raw === null) return "<null>";
    if (typeof raw === "undefined") return "<undefined>";
    var s = String(raw);
    if (!s) return "<empty>";
    return s.length > 220 ? (s.slice(0, 220) + "...") : s;
  }

  function parseExtendScriptJson(callLabel, raw) {
    var preview = formatRawExtendScriptPreview(raw);
    if (typeof raw !== "string" || !raw.replace(/^\uFEFF/, "").trim()) {
      return {
        ok: false,
        parseError: true,
        rawResponse: preview,
        error: "Could not parse ExtendScript response (" + callLabel + "). Raw: " + preview
      };
    }

    var cleaned = raw.replace(/^\uFEFF/, "").trim();
    try {
      var parsed = JSON.parse(cleaned);
      if (!parsed || typeof parsed !== "object") {
        return {
          ok: false,
          parseError: true,
          rawResponse: preview,
          error: "Invalid JSON payload (" + callLabel + "). Raw: " + preview
        };
      }
      return parsed;
    } catch (e) {
      return {
        ok: false,
        parseError: true,
        rawResponse: preview,
        error: "Could not parse ExtendScript response (" + callLabel + "). Raw: " + preview
      };
    }
  }

  function getHostEnvSummary() {
    try {
      var env = csInterface.getHostEnvironment();
      if (env && env.appName) {
        return env.appName + " " + (env.appVersion || "");
      }
    } catch (e) {}
    return "PPRO";
  }

  function normalizeLocalPath(rawPath) {
    if (!rawPath) return "";
    if (window.VoxAudioExtractor && typeof window.VoxAudioExtractor.normalizeFsPath === "function") {
      return window.VoxAudioExtractor.normalizeFsPath(rawPath);
    }
    return String(rawPath).replace(/^file:\/\/\//i, "").replace(/%20/g, " ");
  }

  function resolveHostScriptFilePath() {
    var extRoot = normalizeLocalPath(csInterface.getSystemPath(CSInterface.SystemPath.EXTENSION));
    if (!extRoot && window.location && window.location.href && /^file:/i.test(window.location.href)) {
      var htmlPath = normalizeLocalPath(window.location.href.split(/[?#]/)[0]);
      if (htmlPath && path) extRoot = path.resolve(path.dirname(htmlPath), "..");
    }
    if (!extRoot) return "";
    var joined = path ? path.join(extRoot, "host", "hostscript.jsx") : (extRoot.replace(/[\\/]+$/, "") + "/host/hostscript.jsx");
    return joined.replace(/\\/g, "/");
  }

  function collectPremiereBridgeDiagnostics(probeLabel, rawProbe) {
    var hostDesc = getHostEnvSummary();
    var apiVer = csInterface.getCurrentApiVersion();
    var apiText = apiVer && typeof apiVer.major !== "undefined"
      ? (apiVer.major + "." + (apiVer.minor || 0) + "." + (apiVer.micro || 0))
      : "unknown";
    var extPath = csInterface.getSystemPath(CSInterface.SystemPath.EXTENSION) || resolveHostScriptFilePath() || "";
    var extId = csInterface.getExtensionID();

    var reportLines = [
      "VoXSinhala Premiere Bridge Diagnostics",
      "Host: " + hostDesc + " | CEP API: " + apiText + " | ExtID: " + extId,
      "Extension Path: " + (extPath || "<unknown>"),
      "Probe: " + probeLabel + " -> " + formatRawExtendScriptPreview(rawProbe)
    ];
    bridgeState.fullReport = reportLines.join("\n");
    return "ExtendScript bridge failed (" + hostDesc + ", CEP " + apiText + "). Ensure Premiere Pro has an open sequence or restart Premiere.";
  }

  function loadHostScriptIntoEngine(callback) {
    var jsxPath = resolveHostScriptFilePath();
    if (!jsxPath) {
      callback(false, "Could not locate host/hostscript.jsx inside extension directory.");
      return;
    }

    var loaderScript = '(function(){ try { var f = new File("' + escapeForExtendScriptString(jsxPath) +
      '"); if (!f.exists) { return "MISSING:" + f.fsName; } $.evalFile(f); return (typeof voxUpdateClipsInPlaceFromFile === "function") ? "LOADED" : "NO_ENTRYPOINTS"; } catch(e) { return "JSX_ERR:" + String(e) + (e && e.line ? " (line " + e.line + ")" : ""); } })()';

    csInterface.evalScript(loaderScript, function (evalFileRaw) {
      var evalFileRes = typeof evalFileRaw === "string" ? evalFileRaw.trim() : "";
      if (evalFileRes === "LOADED") {
        callback(true, "LOADED");
        return;
      }

      if (fs && /^MISSING:/i.test(evalFileRes)) {
        try {
          var fsPath = path ? path.normalize(jsxPath) : jsxPath;
          if (fs.existsSync(fsPath)) {
            var jsxSource = fs.readFileSync(fsPath, "utf8").replace(/^\uFEFF/, "");
            var directEval = jsxSource + '\n;(typeof voxUpdateClipsInPlaceFromFile === "function") ? "LOADED" : "NO_ENTRYPOINTS";';
            csInterface.evalScript(directEval, function (directRaw) {
              var directRes = typeof directRaw === "string" ? directRaw.trim() : "";
              if (directRes === "LOADED") {
                callback(true, "LOADED");
              } else {
                callback(false, "Failed to load hostscript.jsx.");
              }
            });
            return;
          }
        } catch (eRead) {}
      }

      callback(false, "Failed to load hostscript.jsx (" + formatRawExtendScriptPreview(evalFileRaw) + ").");
    });
  }

  function evalExtendScriptJson(callLabel, script, callback, forceReloadHost) {
    if (!window.__adobe_cep__) {
      if (typeof callback === "function") {
        callback({ ok: false, bridgeUnavailable: true, error: "Not running inside Adobe Premiere Pro CEP." }, "");
      }
      return;
    }

    function finishWithResult(raw) {
      var parsed = parseExtendScriptJson(callLabel, raw);
      if (typeof callback === "function") callback(parsed, raw);
    }

    csInterface.evalScript(script, function (raw) {
      var trimmed = typeof raw === "string" ? raw.trim() : "";
      var isEngineErr =
        trimmed === "EvalScript error." ||
        trimmed === "undefined" ||
        trimmed === "";

      if (!isEngineErr && !forceReloadHost) {
        bridgeState.lastDiagnostic = "";
        bridgeState.fullReport = "";
        finishWithResult(raw);
        return;
      }

      if (isEngineErr && bridgeState.selfHealAttempted && !forceReloadHost) {
        var hostDesc = getHostEnvSummary();
        var preview = formatRawExtendScriptPreview(raw);
        if (typeof callback === "function") {
          callback({
            ok: false,
            bridgeUnavailable: true,
            rawResponse: preview,
            error: bridgeState.lastDiagnostic || ("Premiere ExtendScript error (" + hostDesc + "): " + preview)
          }, raw);
        }
        return;
      }

      if (!isEngineErr && forceReloadHost) {
        finishWithResult(raw);
        return;
      }

      bridgeState.selfHealAttempted = true;
      csInterface.evalScript("1+1", function (bareRaw) {
        var bareTrim = typeof bareRaw === "string" ? bareRaw.trim() : "";
        if (bareTrim === "2") {
          loadHostScriptIntoEngine(function (loadedOk, loadDiag) {
            if (!loadedOk) {
              bridgeState.lastDiagnostic = loadDiag;
              if (typeof callback === "function") {
                callback({ ok: false, bridgeUnavailable: true, rawResponse: loadDiag, error: loadDiag }, loadDiag);
              }
              return;
            }
            csInterface.evalScript(script, function (retryRaw) {
              var retryTrim = typeof retryRaw === "string" ? retryRaw.trim() : "";
              if (retryTrim === "EvalScript error." || retryTrim === "undefined" || retryTrim === "") {
                var retryErr = "ExtendScript call " + callLabel + " failed.";
                bridgeState.lastDiagnostic = retryErr;
                if (typeof callback === "function") {
                  callback({ ok: false, bridgeUnavailable: true, rawResponse: retryTrim, error: retryErr }, retryRaw);
                }
                return;
              }
              bridgeState.lastDiagnostic = "";
              bridgeState.fullReport = "";
              finishWithResult(retryRaw);
            });
          });
          return;
        }

        var diag = collectPremiereBridgeDiagnostics("1+1", bareRaw);
        bridgeState.lastDiagnostic = diag;
        if (typeof callback === "function") {
          callback({
            ok: false,
            bridgeUnavailable: true,
            rawResponse: formatRawExtendScriptPreview(bareRaw),
            error: diag
          }, bareRaw);
        }
      });
    });
  }

  function updateFmHintUI() {
    var hintEl = el("fmFontHint");
    if (!hintEl || !window.VoxFmConverter) return;
    var activeSettings = getEffectiveSettings(state.selectedSegmentId);
    var isFm = window.VoxFmConverter.isFmLegacyFont(activeSettings.fontFamily);
    var engFont = activeSettings.englishFontFamily || "Segoe UI";

    if (state.language === "en") {
      hintEl.className = "fm-encoding-note";
      hintEl.innerHTML = 'English mode active · Primary font: <strong>' + escapeHtml(activeSettings.fontFamily) + "</strong>";
      return;
    }

    if (isFm) {
      var loaded = window.VoxFontScanner && window.VoxFontScanner.isFontAvailableInBrowser(activeSettings.fontFamily, state.localFontMap);
      if (loaded) {
        hintEl.className = "fm-encoding-note";
        hintEl.innerHTML = 'FM Legacy Active: <strong>' + escapeHtml(activeSettings.fontFamily) + '</strong> (Auto Unicode → FM) · English: <strong>' + escapeHtml(engFont) + "</strong>";
      } else {
        hintEl.className = "fm-encoding-note warn";
        hintEl.innerHTML = 'Selected FM font <strong>' + escapeHtml(activeSettings.fontFamily) + '</strong> not detected on PC yet — preview uses Unicode fallback while Premiere target stays FM. Load .TTF/.OTF or install FM fonts.';
      }
    } else {
      hintEl.className = "fm-encoding-note";
      hintEl.innerHTML = 'Unicode Mode: <strong>' + escapeHtml(activeSettings.fontFamily) + '</strong> · English words: <strong>' + escapeHtml(engFont) + "</strong>";
    }
  }

  function updateSelectedClipBannerUI() {
    var banner = el("selectedClipBanner");
    var txt = el("selectedClipBannerText");
    if (!banner || !txt) return;

    if (state.selectedSegmentId) {
      var idx = -1;
      for (var i = 0; i < state.segments.length; i++) {
        if (state.segments[i].id === state.selectedSegmentId) {
          idx = i;
          break;
        }
      }
      if (idx !== -1) {
        banner.classList.remove("hidden");
        var clipInfo = state.renderedManifest.filter(function (m) { return m.segmentId === state.selectedSegmentId; });
        var clipTag = clipInfo.length > 0 ? clipInfo[0].id : ("#" + (idx + 1));
        txt.textContent = "In-Place Edit: Clip #" + (idx + 1) + " (" + clipTag + ") — live updates existing clip only";
        return;
      }
    }

    if (state.selectedTimelineClips && state.selectedTimelineClips.length > 0) {
      banner.classList.remove("hidden");
      txt.textContent = "Timeline Selected (" + state.selectedTimelineClips.length + " caption clip): Instant In-Place Edit active";
      return;
    }

    banner.classList.add("hidden");
  }

  function detectAspectFromDims(w, h) {
    if (!w || !h) return "16:9";
    var ratio = w / h;
    if (Math.abs(ratio - 1.0) <= 0.12) return "1:1";
    if (h > w) return "9:16";
    return "16:9";
  }

  function applyPreviewAspect(modeOrAspect, skipRender) {
    if (modeOrAspect === "auto" || modeOrAspect === "16:9" || modeOrAspect === "9:16" || modeOrAspect === "1:1") {
      state.previewAspectMode = modeOrAspect;
    }
    var resolved = state.previewAspectMode === "auto" ? state.detectedSeqAspect : state.previewAspectMode;

    var wrap = el("previewStageWrap");
    var canvas = el("livePreviewCanvas");
    var sel = el("previewAspectSelect");
    var badge = el("previewAspectBadge");

    if (sel) sel.value = state.previewAspectMode;
    if (wrap) {
      wrap.classList.toggle("portrait", resolved === "9:16");
      wrap.classList.toggle("square", resolved === "1:1");
    }
    if (badge) {
      var labelPrefix = state.previewAspectMode === "auto" ? "Auto " : "";
      var dimsStr = state.detectedSeqDims && state.detectedSeqDims.width
        ? (" · " + state.detectedSeqDims.width + "×" + state.detectedSeqDims.height)
        : "";
      badge.textContent = labelPrefix + resolved + (state.previewAspectMode === "auto" ? dimsStr : "");
    }
    if (canvas) {
      if (resolved === "9:16") {
        canvas.width = 540;
        canvas.height = 960;
      } else if (resolved === "1:1") {
        canvas.width = 720;
        canvas.height = 720;
      } else {
        canvas.width = 960;
        canvas.height = 540;
      }
    }
    if (!skipRender) {
      renderLivePreviewAt(state.previewTimeSec);
    }
  }

  function updateDetectedSequenceGeometry(info) {
    if (!info || !info.frameWidth || !info.frameHeight) return;
    state.detectedSeqDims = { width: info.frameWidth, height: info.frameHeight };
    state.detectedSeqAspect = info.aspectCategory || detectAspectFromDims(info.frameWidth, info.frameHeight);
    applyPreviewAspect(state.previewAspectMode);
  }

  function attachOptionalSrtTrack(callback) {
    if (!fs || !path || !os) {
      if (typeof callback === "function") callback({ ok: false, error: "File system unavailable." });
      return;
    }
    try {
      var tempDir = path.join(os.tmpdir(), "VoXSinhala_by_kxcore");
      if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });
      var srtPath = path.join(tempDir, "VoXSinhala_Captions_" + Date.now() + ".srt");
      fs.writeFileSync(srtPath, "\uFEFF" + buildSrtContent(), "utf8");

      var escapedPath = escapeForExtendScriptString(srtPath);
      var styleJson = escapeForExtendScriptString(JSON.stringify(state.settings));
      evalExtendScriptJson(
        "voxApplyCaptionsToTimeline",
        'voxApplyCaptionsToTimeline("' + escapedPath + '", 0, "' + styleJson + '")',
        function (res) {
          if (typeof callback === "function") callback(res);
        }
      );
    } catch (e) {
      if (typeof callback === "function") callback({ ok: false, error: e.message });
    }
  }

  /**
   * Smart Timeline Sync Engine:
   * - If existing caption clips are already on the timeline AND the structure (chunk count/word-animation split)
   *   has NOT changed, updates ONLY the affected existing clip(s) directly IN PLACE via changeMediaPath()!
   * - Otherwise builds/rebuilds the caption track cleanly once.
   */
  function syncAnimatedCaptionsToPremiere(isManualRebuild, forceStructuralRebuild) {
    if (state.segments.length === 0) {
      if (isManualRebuild) {
        setStatus("Generate or add caption lines first.", 0, true);
      }
      return;
    }

    if (!window.__adobe_cep__) {
      if (isManualRebuild) {
        setStatus("Open this panel inside Adobe Premiere Pro to sync captions to the timeline.", 0, true);
      }
      return;
    }

    if (!window.VoxCaptionRenderer) {
      setStatus("Caption renderer script not loaded.", 0, true);
      return;
    }

    if (isSyncingTimeline) {
      pendingResync = true;
      if (forceStructuralRebuild) pendingSyncIsStructural = true;
      return;
    }

    isSyncingTimeline = true;
    var currentStructSig = computeStructureSignature(state.settings, state.selectedPresetId);
    var canAttemptInPlace =
      !forceStructuralRebuild &&
      !isManualRebuild &&
      state.renderedManifest.length > 0 &&
      state.renderedStructureSig === currentStructSig;

    if (isManualRebuild) {
      setStatus("Rendering captions for Premiere Pro timeline...", 85, false);
    }

    evalExtendScriptJson("voxGetSequenceDisplayInfo", "voxGetSequenceDisplayInfo()", function (info) {
      if (!info || !info.ok) {
        isSyncingTimeline = false;
        if (isManualRebuild || (info && (info.parseError || info.bridgeUnavailable))) {
          setStatus((info && info.error) || "Open an active sequence in Premiere Pro first.", 0, true);
        }
        if (pendingResync) {
          var nextStruct = pendingSyncIsStructural;
          pendingResync = false;
          pendingSyncIsStructural = false;
          syncAnimatedCaptionsToPremiere(false, nextStruct);
        }
        return;
      }

      updateDetectedSequenceGeometry(info);

      // 1. Instant In-Place Update Path (updates existing clip media + keyframes without replacing/duplicating!)
      if (canAttemptInPlace && typeof window.VoxCaptionRenderer.renderInPlaceUpdates === "function") {
        try {
          var targets = [];
          if (state.selectedSegmentId) {
            targets = state.renderedManifest.filter(function (m) { return m.segmentId === state.selectedSegmentId; });
          } else if (state.selectedTimelineClips && state.selectedTimelineClips.length > 0) {
            var selNames = {};
            state.selectedTimelineClips.forEach(function (c) { selNames[String(c.clipName || "").toLowerCase()] = true; });
            targets = state.renderedManifest.filter(function (m) {
              return selNames[String(m.id || "").toLowerCase()];
            });
          } else {
            targets = state.renderedManifest.slice();
          }

          if (targets.length > 0) {
            var inPlaceRes = window.VoxCaptionRenderer.renderInPlaceUpdates({
              targets: targets,
              segments: state.segments,
              settings: state.settings,
              clipOverrides: state.clipOverrides,
              language: state.language,
              presetId: state.selectedPresetId,
              cleanFillers: state.cleanFillers,
              localFontMap: state.localFontMap,
              batchDir: state.renderedBatchDir,
              seqWidth: info.frameWidth,
              seqHeight: info.frameHeight
            });

            if (inPlaceRes.updates.length > 0 && inPlaceRes.manifestPath) {
              evalExtendScriptJson(
                "voxUpdateClipsInPlaceFromFile",
                'voxUpdateClipsInPlaceFromFile("' + escapeForExtendScriptString(inPlaceRes.manifestPath.replace(/\\/g, "/")) + '")',
                function (uRes) {
                  if (uRes && uRes.ok) {
                    // Update manifest paths to the new revisioned PNGs so subsequent edits keep matching
                    var newPathByClipId = {};
                    inPlaceRes.updates.forEach(function (u) {
                      newPathByClipId[u.clipName] = u.pngPath;
                    });
                    state.renderedManifest.forEach(function (m) {
                      if (newPathByClipId[m.id]) m.pngPath = newPathByClipId[m.id];
                    });
                    state.hasTimelineCaptions = true;
                    saveTimelineCache();
                    setStatus(
                      uRes.note || ("Updated " + uRes.updatedCount + " existing clip(s) directly in place."),
                      100,
                      false
                    );
                    isSyncingTimeline = false;
                    if (pendingResync) {
                      var nextStruct2 = pendingSyncIsStructural;
                      pendingResync = false;
                      pendingSyncIsStructural = false;
                      syncAnimatedCaptionsToPremiere(false, nextStruct2);
                    }
                    return;
                  }

                  // If clips were removed manually from timeline, gracefully fall through to full sync
                  isSyncingTimeline = false;
                  syncAnimatedCaptionsToPremiere(false, true);
                }
              );
              return;
            }
          }
        } catch (eInPlace) {
          // Fallback to full render if in-place prep hit an unexpected issue
        }
      }

      // 2. Full Track Build / Rebuild Path
      try {
        var renderRes = window.VoxCaptionRenderer.renderTimelineCaptionClips({
          segments: state.segments,
          settings: state.settings,
          clipOverrides: state.clipOverrides,
          language: state.language,
          presetId: state.selectedPresetId,
          cleanFillers: state.cleanFillers,
          localFontMap: state.localFontMap,
          seqWidth: info.frameWidth,
          seqHeight: info.frameHeight
        });

        var useFileSync = Boolean(renderRes.manifestPath);
        var syncLabel = useFileSync ? "voxSyncAnimatedCaptionsFromFile" : "voxSyncAnimatedCaptions";
        var syncCall = useFileSync
          ? ('voxSyncAnimatedCaptionsFromFile("' + escapeForExtendScriptString(renderRes.manifestPath.replace(/\\/g, "/")) + '")')
          : ('voxSyncAnimatedCaptions("' + escapeForExtendScriptString(JSON.stringify(renderRes.clips)) + '")');

        evalExtendScriptJson(
          syncLabel,
          syncCall,
          function (res) {
            try {
              if (res && res.ok) {
                state.hasTimelineCaptions = true;
                state.renderedManifest = renderRes.clips || [];
                state.renderedBatchDir = renderRes.batchDir || "";
                state.renderedStructureSig = currentStructSig;
                saveTimelineCache();

                var doneMsg = res.note || ("Synced " + (res.placedCount || 0) + " caption clip(s) to timeline.");
                if (state.syncSrtTrack && isManualRebuild) {
                  attachOptionalSrtTrack(function (srtRes) {
                    if (srtRes && srtRes.ok) {
                      setStatus(doneMsg + " (+ Native .SRT track attached)", 100, false);
                    } else {
                      setStatus(doneMsg + " (SRT note: " + ((srtRes && srtRes.error) || "skipped") + ")", 100, false);
                    }
                  });
                } else {
                  setStatus(doneMsg, 100, false);
                }
              } else {
                setStatus((res && res.error) || "Could not sync animated captions to timeline.", 0, true);
              }
            } finally {
              isSyncingTimeline = false;
              if (pendingResync) {
                var nextStruct3 = pendingSyncIsStructural;
                pendingResync = false;
                pendingSyncIsStructural = false;
                syncAnimatedCaptionsToPremiere(false, nextStruct3);
              }
            }
          }
        );
      } catch (renderErr) {
        isSyncingTimeline = false;
        setStatus("Caption frame render failed: " + renderErr.message, 0, true);
        if (pendingResync) {
          var nextStruct4 = pendingSyncIsStructural;
          pendingResync = false;
          pendingSyncIsStructural = false;
          syncAnimatedCaptionsToPremiere(false, nextStruct4);
        }
      }
    });
  }

  function getTotalCaptionDuration() {
    if (!state.segments || state.segments.length === 0) return 5.0;
    var offset = Number(state.settings.timingOffset) || 0;
    var maxEnd = 1.0;
    state.segments.forEach(function (seg) {
      var e = (Number(seg.end) || 0) + offset;
      if (e > maxEnd) maxEnd = e;
    });
    return maxEnd;
  }

  function updatePreviewScrubBounds() {
    var range = el("previewScrubRange");
    if (!range) return;
    var total = Math.max(1.0, getTotalCaptionDuration());
    range.max = total.toFixed(2);
    if (state.previewTimeSec > total) {
      state.previewTimeSec = state.segments.length > 0
        ? Math.max(0, (Number(state.segments[0].start) || 0) + (Number(state.settings.timingOffset) || 0) + 0.15)
        : 0;
    }
    range.value = String(state.previewTimeSec.toFixed(2));
  }

  function renderLivePreviewAt(timeSec) {
    var canvas = el("livePreviewCanvas");
    if (!canvas || !window.VoxCaptionRenderer) return;
    var ctx = canvas.getContext("2d");
    if (!ctx) return;

    var t = Math.max(0, Number(timeSec) || 0);
    state.previewTimeSec = t;

    var readout = el("previewTimeReadout");
    if (readout) {
      readout.textContent = formatShortTime(t);
    }
    var scrub = el("previewScrubRange");
    if (scrub && document.activeElement !== scrub) {
      scrub.value = String(t.toFixed(2));
    }

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!state.segments || state.segments.length === 0) return;

    var activeSeg = null;
    for (var i = 0; i < state.segments.length; i++) {
      var segEffOffset = Number(getEffectiveSettings(state.segments[i].id).timingOffset) || 0;
      var s0 = Math.max(0, (Number(state.segments[i].start) || 0) + segEffOffset);
      var e0 = Math.max(s0 + 0.2, (Number(state.segments[i].end) || (s0 + 1.0)) + segEffOffset);
      if (t >= s0 && t <= e0) {
        activeSeg = state.segments[i];
        break;
      }
    }
    if (!activeSeg && !state.previewPlaying) {
      if (state.selectedSegmentId) {
        activeSeg = state.segments.filter(function (s) { return s.id === state.selectedSegmentId; })[0] || state.segments[0];
      } else {
        activeSeg = state.segments[0];
      }
    }
    if (!activeSeg) return;

    var sEff = getEffectiveSettings(activeSeg.id);
    var pEff = getEffectivePresetId(activeSeg.id);
    var offset = Number(sEff.timingOffset) || 0;

    var segWords = window.VoxCaptionRenderer.buildWordListForSegment(activeSeg, state.cleanFillers, state.language);
    if (segWords.length === 0) return;

    var segStart = Math.max(0, (Number(activeSeg.start) || 0) + offset);
    var segEnd = Math.max(segStart + 0.2, (Number(activeSeg.end) || (segStart + 1.0)) + offset);
    var elapsed = Math.max(0, t - segStart);
    var dur = Math.max(0.2, segEnd - segStart);

    var isBoxHighlight = pEff === "box-highlight";
    var isTypewriter = pEff === "typewriter";
    var isEmphasisZoom = pEff === "emphasis-zoom";
    var usesWordStates =
      sEff.animationStyle === "glow-highlight" ||
      isBoxHighlight ||
      isTypewriter ||
      isEmphasisZoom;

    var activeWordIdx = usesWordStates ? 0 : -1;
    if (usesWordStates) {
      for (var wi = 0; wi < segWords.length; wi++) {
        var ws = (Number(segWords[wi].start) || segStart) + offset;
        var we = (Number(segWords[wi].end) || segEnd) + offset;
        if (t >= ws && t <= we) {
          activeWordIdx = wi;
          break;
        }
        if (t > we) {
          activeWordIdx = wi;
        }
      }
    }

    var speed = Math.max(0.25, Math.min(3.0, Number(sEff.animationSpeed) || 1.0));
    var animStyle = sEff.animationStyle || "none";
    var previewScale = 1;
    var previewOffsetY = 0;
    var previewAlpha = 1;

    if (animStyle === "pop") {
      var p1 = Math.min(dur * 0.42, 0.11 / speed);
      var p2 = Math.min(dur * 0.82, 0.22 / speed);
      if (elapsed < p1 && p1 > 0) {
        var k1 = elapsed / p1;
        previewScale = 0.78 + (1.12 - 0.78) * k1;
        previewAlpha = 0.35 + 0.65 * k1;
      } else if (elapsed < p2 && p2 > p1) {
        var k2 = (elapsed - p1) / (p2 - p1);
        previewScale = 1.12 + (1.0 - 1.12) * k2;
      }
    } else if (animStyle === "slide") {
      var sDur = Math.min(dur * 0.65, 0.22 / speed);
      if (elapsed < sDur && sDur > 0) {
        var ks = elapsed / sDur;
        var eased = 1 - Math.pow(1 - ks, 2);
        previewOffsetY = 38 * (1 - eased);
        previewAlpha = 0.3 + 0.7 * eased;
      }
    } else if (animStyle === "fade") {
      var fi = Math.min(dur * 0.35, 0.16 / speed);
      var fo = Math.min(dur * 0.28, 0.14 / speed);
      if (elapsed < fi && fi > 0) {
        previewAlpha = 0.15 + 0.85 * (elapsed / fi);
      } else if (t > segEnd - fo && fo > 0) {
        previewAlpha = 0.15 + 0.85 * Math.max(0, (segEnd - t) / fo);
      }
    }

    window.VoxCaptionRenderer.drawCaptionFrame(canvas, ctx, {
      settings: sEff,
      language: state.language,
      localFontMap: state.localFontMap,
      words: segWords,
      activeWordIdx: activeWordIdx,
      visibleCount: isTypewriter ? (activeWordIdx + 1) : segWords.length,
      isBoxHighlight: isBoxHighlight,
      isEmphasisZoom: isEmphasisZoom,
      previewScale: previewScale,
      previewOffsetY: previewOffsetY,
      previewAlpha: previewAlpha,
      clearCanvas: false
    });
  }

  function stopPreviewPlayback() {
    state.previewPlaying = false;
    if (previewRafId) {
      cancelAnimationFrame(previewRafId);
      previewRafId = null;
    }
    if (el("previewPlayBtn")) el("previewPlayBtn").textContent = "Play";
  }

  function togglePreviewPlayback() {
    if (state.previewPlaying) {
      stopPreviewPlayback();
      renderLivePreviewAt(state.previewTimeSec);
      return;
    }
    state.previewPlaying = true;
    if (el("previewPlayBtn")) el("previewPlayBtn").textContent = "Pause";
    previewLastTickMs = performance.now();

    function step(nowMs) {
      if (!state.previewPlaying) return;
      var dt = Math.min(0.1, Math.max(0, (nowMs - previewLastTickMs) / 1000));
      previewLastTickMs = nowMs;
      var total = getTotalCaptionDuration();
      var nextT = state.previewTimeSec + dt;
      if (nextT > total + 0.15) nextT = 0;
      renderLivePreviewAt(nextT);
      previewRafId = requestAnimationFrame(step);
    }

    previewRafId = requestAnimationFrame(step);
  }

  function scheduleLiveTimelineSync(delayMs, isStructural) {
    renderLivePreviewAt(state.previewTimeSec);
    if (!state.liveTimelineSync || !state.hasTimelineCaptions) return;
    if (!window.__adobe_cep__ || state.segments.length === 0) return;

    if (isStructural) pendingSyncIsStructural = true;
    if (syncDebounceTimer) {
      clearTimeout(syncDebounceTimer);
    }
    syncDebounceTimer = setTimeout(function () {
      syncDebounceTimer = null;
      var forceStruct = pendingSyncIsStructural;
      pendingSyncIsStructural = false;
      syncAnimatedCaptionsToPremiere(false, forceStruct);
    }, typeof delayMs === "number" ? delayMs : 220);
  }

  function clearAnimatedCaptionsFromPremiere() {
    if (syncDebounceTimer) {
      clearTimeout(syncDebounceTimer);
      syncDebounceTimer = null;
    }
    if (!window.__adobe_cep__) {
      state.hasTimelineCaptions = false;
      state.renderedManifest = [];
      saveTimelineCache();
      setStatus("Open inside Premiere Pro to clear timeline caption clips.", 0, true);
      return;
    }
    evalExtendScriptJson("voxClearAnimatedCaptions", "voxClearAnimatedCaptions()", function (res) {
      if (res && res.ok) {
        state.hasTimelineCaptions = false;
        state.renderedManifest = [];
        state.renderedStructureSig = "";
        state.selectedTimelineClips = [];
        updateSelectedClipBannerUI();
        saveTimelineCache();
        setStatus("Cleared " + (res.removedCount || 0) + " VoXSinhala caption clip(s) from sequence.", 0, false);
      } else {
        setStatus((res && res.error) || "Failed to clear caption track.", 0, true);
      }
    });
  }

  function populateModelSelect() {
    var sel = el("modelSelect");
    if (!sel || !window.VoxGeminiService) return;
    var cfg = window.VoxGeminiService.loadConfig();
    var models = window.VoxGeminiService.getAllModels();
    sel.innerHTML = "";
    models.forEach(function (m) {
      var opt = document.createElement("option");
      opt.value = m.id;
      opt.textContent = m.label || m.id;
      sel.appendChild(opt);
    });
    sel.value = window.VoxGeminiService.normalizeModelId(cfg.model);
  }

  function handleAddCustomModel() {
    var input = el("customModelInput");
    if (!input || !window.VoxGeminiService) return;
    var raw = (input.value || "").trim();
    if (!raw) return;
    var addedId = window.VoxGeminiService.addCustomModel(raw);
    populateModelSelect();
    if (el("modelSelect") && addedId) {
      el("modelSelect").value = addedId;
    }
    input.value = "";
    setStatus("Active Gemini model set to: " + addedId, 0, false);
  }

  function updateApiBadge() {
    var cfg = window.VoxGeminiService.loadConfig();
    var badge = el("apiStatusBadge");
    if (!badge) return;
    if (cfg.geminiApiKey && cfg.geminiApiKey.trim().length > 10) {
      badge.textContent = "Key Ready";
      badge.className = "status-badge connected";
    } else {
      badge.textContent = "Missing Key";
      badge.className = "status-badge missing";
    }
    if (el("modelSelect")) {
      populateModelSelect();
    }
  }

  function ensureFontOptionInSelect(selectId, fontName) {
    var sel = el(selectId);
    if (!sel || !fontName) return;
    for (var i = 0; i < sel.options.length; i++) {
      if (sel.options[i].value === fontName) return;
    }
    var opt = document.createElement("option");
    opt.value = fontName;
    opt.textContent = fontName;
    sel.appendChild(opt);
  }

  function ensureFontOptionExists(fontName) {
    ensureFontOptionInSelect("fontSelect", fontName);
  }

  function populateLocalPcFonts(forceRefresh) {
    if (!window.VoxFontScanner) return;
    var scan = window.VoxFontScanner.scanFontDirs(forceRefresh);
    var sel = el("fontSelect");
    var engSel = el("englishFontSelect");
    var hint = el("fontScanHint");

    state.localFontMap = {};
    (scan.entries || []).forEach(function (entry) {
      state.localFontMap[entry.family] = entry.filePath;
    });

    if (sel) {
      var currentVal = state.settings.fontFamily || "FM Basuru";
      sel.innerHTML = "";
      (scan.families || []).forEach(function (family) {
        var opt = document.createElement("option");
        opt.value = family;
        opt.textContent = state.localFontMap[family] ? (family + " (PC)") : family;
        sel.appendChild(opt);
      });
      ensureFontOptionInSelect("fontSelect", currentVal);
      sel.value = currentVal;
      if (state.localFontMap[currentVal]) {
        window.VoxFontScanner.ensureLocalFontCss(currentVal, state.localFontMap[currentVal]);
      }
    }

    if (engSel) {
      var curEng = state.settings.englishFontFamily || "Segoe UI";
      engSel.innerHTML = "";
      var engDefaults = window.VoxFontScanner.ENGLISH_FONT_DEFAULTS || ["Segoe UI", "Montserrat", "Inter", "Arial"];
      var engSeen = {};
      engDefaults.forEach(function (ef) {
        engSeen[ef.toLowerCase()] = true;
        var optE = document.createElement("option");
        optE.value = ef;
        optE.textContent = state.localFontMap[ef] ? (ef + " (PC)") : ef;
        engSel.appendChild(optE);
      });
      (scan.families || []).forEach(function (family) {
        if (!engSeen[family.toLowerCase()] && !/^fm[\s\-_]/i.test(family) && !/sinhala|tamil|iskoola|latha/i.test(family)) {
          engSeen[family.toLowerCase()] = true;
          var optP = document.createElement("option");
          optP.value = family;
          optP.textContent = state.localFontMap[family] ? (family + " (PC)") : family;
          engSel.appendChild(optP);
        }
      });
      ensureFontOptionInSelect("englishFontSelect", curEng);
      engSel.value = curEng;
      if (state.localFontMap[curEng]) {
        window.VoxFontScanner.ensureLocalFontCss(curEng, state.localFontMap[curEng]);
      }
    }

    if (hint) {
      hint.textContent = scan.scanned ? (scan.count + " PC fonts") : "FM + System fonts";
    }
    updateFmHintUI();
    if (forceRefresh) {
      setStatus(scan.scanned ? ("Scanned " + scan.count + " local fonts from Windows Fonts folders.") : "Loaded FM & Windows fonts.", 0, false);
    }
  }

  function updateLanguageFontControlsUI() {
    var meta = LANG_META[state.language] || LANG_META.si;
    if (el("primaryFontLabel")) {
      el("primaryFontLabel").textContent = meta.primaryFontLabel;
    }
    // Always show English Words Font selector (in Sinhala/Tamil for code-switched English words,
    // and synced cleanly in English mode as companion highlight/English font)
    if (el("englishFontField")) {
      el("englishFontField").classList.toggle("hidden", state.language === "en");
    }
    if (el("customEnglishFontField")) {
      el("customEnglishFontField").classList.toggle("hidden", state.language === "en");
    }
    updateFmHintUI();
  }

  function switchLanguage(nextLang) {
    if (!LANG_META[nextLang]) return;
    state.language = nextLang;
    el("langSinhalaBtn").classList.toggle("active", nextLang === "si");
    el("langEnglishBtn").classList.toggle("active", nextLang === "en");
    el("langTamilBtn").classList.toggle("active", nextLang === "ta");

    if (el("generateBtn") && !el("generateBtn").disabled) {
      el("generateBtn").textContent = LANG_META[nextLang].generateBtn;
    }
    if (el("fillerCleanupLabel")) {
      el("fillerCleanupLabel").textContent = LANG_META[nextLang].fillerLabel;
    }

    // Apply per-language remembered font (defaulting Sinhala directly to FM Basuru)
    var preferredPrimary = (state.fontByLang && state.fontByLang[nextLang]) || LANG_META[nextLang].defaultPrimaryFont;
    state.settings.fontFamily = preferredPrimary;
    if (nextLang === "en") {
      state.settings.englishFontFamily = preferredPrimary;
    }

    if (!state.hasTranscribed && DEFAULT_RAW_SAMPLES_BY_LANG[nextLang]) {
      state.rawSegments = cloneSegmentList(DEFAULT_RAW_SAMPLES_BY_LANG[nextLang]);
      rechunkSegments();
    }

    window.VoxGeminiService.saveConfig({
      defaultLanguage: nextLang,
      defaultFont: state.settings.fontFamily,
      defaultEnglishFont: state.settings.englishFontFamily,
      defaultFontByLang: state.fontByLang
    });

    syncControlsFromState();
    updateLanguageFontControlsUI();
    renderPresetGrid();
    renderTranscriptList();
    setStatus("Caption language set to " + LANG_META[nextLang].label + " (Font: " + state.settings.fontFamily + ").", 0, false);
    scheduleLiveTimelineSync(80, true);
  }

  function selectSegmentForInPlaceEdit(segmentId, jumpPlayhead) {
    state.selectedSegmentId = segmentId || null;
    if (segmentId && jumpPlayhead) {
      var seg = state.segments.filter(function (s) { return s.id === segmentId; })[0];
      if (seg) {
        var eff = getEffectiveSettings(seg.id);
        state.previewTimeSec = Math.max(0, (Number(seg.start) || 0) + (Number(eff.timingOffset) || 0) + 0.12);
      }
    }
    updateSelectedClipBannerUI();
    syncControlsFromState();
    renderTranscriptList();
    renderLivePreviewAt(state.previewTimeSec);
  }

  function inspectSelectedTimelineCaptionClips() {
    if (!window.__adobe_cep__) return;
    evalExtendScriptJson("voxGetSelectedCaptionClips", "voxGetSelectedCaptionClips()", function (res) {
      if (!res || !res.ok) return;
      if (res.frameWidth && res.frameHeight) {
        updateDetectedSequenceGeometry(res);
      }
      var selClips = Array.isArray(res.clips) ? res.clips : [];
      state.selectedTimelineClips = selClips;

      if (selClips.length > 0 && state.renderedManifest.length > 0) {
        var firstSel = selClips[0];
        var matchedEntry = null;
        for (var i = 0; i < state.renderedManifest.length; i++) {
          var m = state.renderedManifest[i];
          if (m.id && firstSel.clipName && m.id.toLowerCase() === firstSel.clipName.toLowerCase()) {
            matchedEntry = m;
            break;
          }
          if (firstSel.mediaPath && m.pngPath && m.pngPath.toLowerCase() === firstSel.mediaPath.toLowerCase()) {
            matchedEntry = m;
            break;
          }
          if (Math.abs((Number(m.startSeconds) || 0) - (Number(firstSel.startSeconds) || 0)) < 0.08) {
            matchedEntry = m;
            break;
          }
        }

        if (matchedEntry && matchedEntry.segmentId) {
          if (state.selectedSegmentId !== matchedEntry.segmentId) {
            selectSegmentForInPlaceEdit(matchedEntry.segmentId, true);
            setStatus("Selected timeline clip " + matchedEntry.id + " for live in-place editing.", 0, false);
          }
          return;
        }
      }
      updateSelectedClipBannerUI();
    });
  }

  function inspectPremiereTarget(announceInStatus, forceReloadHost) {
    var bar = el("premiereTargetBar");
    var dot = el("premiereHostDot");
    var label = el("premiereHostLabel");
    var detail = el("premiereTargetText");
    var copyBtn = el("copyBridgeDiagBtn");
    if (!bar || !dot || !label || !detail) return;

    if (state.sourceMode === "local_file") {
      bar.className = state.localMediaPath ? "premiere-target-bar ok" : "premiere-target-bar warn";
      dot.className = state.localMediaPath ? "host-dot online" : "host-dot warn";
      label.textContent = "Local Media File Mode";
      detail.textContent = state.localMediaPath
        ? ("Ready: " + (state.localMediaName || state.localMediaPath))
        : "Click 'Choose Video / Audio...' above to select a local media file.";
      if (copyBtn) copyBtn.classList.add("hidden");
      return;
    }

    if (!window.__adobe_cep__) {
      bar.className = "premiere-target-bar warn";
      dot.className = "host-dot offline";
      label.textContent = "Premiere CEP Not Detected";
      detail.textContent = "Open Window > Extensions > VoXසිංහල inside Adobe Premiere Pro (or switch to Local File).";
      if (copyBtn) copyBtn.classList.add("hidden");
      return;
    }

    evalExtendScriptJson(
      "voxGetSequenceContext",
      'voxGetSequenceContext("' + escapeForExtendScriptString(state.sourceMode) + '")',
      function (ctx) {
        state.lastPremiereCtx = ctx;

        if (ctx && ctx.frameWidth && ctx.frameHeight) {
          updateDetectedSequenceGeometry(ctx);
        } else {
          evalExtendScriptJson("voxGetSequenceDisplayInfo", "voxGetSequenceDisplayInfo()", function (disp) {
            if (disp && disp.ok) updateDetectedSequenceGeometry(disp);
          });
        }

        inspectSelectedTimelineCaptionClips();

        if (!ctx || ctx.bridgeUnavailable || ctx.parseError) {
          bar.className = "premiere-target-bar warn";
          dot.className = "host-dot offline";
          label.textContent = "Premiere Bridge Error (" + getHostEnvSummary() + ")";
          detail.textContent = (ctx && ctx.error) || "Could not communicate with Premiere Pro ExtendScript.";
          detail.title = bridgeState.fullReport || detail.textContent;
          if (copyBtn) copyBtn.classList.remove("hidden");
          if (announceInStatus) {
            setStatus(detail.textContent, 0, true);
          } else if (!bridgeState.startupRetryScheduled) {
            bridgeState.startupRetryScheduled = true;
            setTimeout(function () {
              inspectPremiereTarget(false, true);
            }, 1400);
          }
          return;
        }

        if (copyBtn) copyBtn.classList.add("hidden");

        if (!ctx.ok) {
          bar.className = "premiere-target-bar warn";
          dot.className = "host-dot warn";
          label.textContent = ctx.sequenceName ? ("Premiere Connected · " + ctx.sequenceName) : "Premiere Connected · Action Needed";
          detail.textContent = ctx.error || "Check Premiere Pro timeline selection.";
          detail.title = detail.textContent;
          if (announceInStatus) {
            setStatus(ctx.error || "Premiere Pro target not ready.", 0, true);
          }
          return;
        }

        bar.className = "premiere-target-bar ok";
        dot.className = "host-dot online";

        if (ctx.mode === "selected_clips") {
          var count = ctx.selectedCount || (ctx.selectedClips ? ctx.selectedClips.length : 1);
          label.textContent = "Premiere Connected · " + ctx.sequenceName + " (" + (ctx.aspectCategory || state.detectedSeqAspect) + ")";
          detail.textContent = count > 1
            ? (count + " clips selected · " + ctx.clipName + " (" + ctx.durationSeconds.toFixed(1) + "s total)")
            : ("Selected Clip: " + ctx.clipName + " (" + formatShortTime(ctx.timelineStartSeconds) + " → " + formatShortTime(ctx.timelineEndSeconds) + ")");
        } else if (ctx.mode === "selected_sequence") {
          var segCount = ctx.audioSegments ? ctx.audioSegments.length : 0;
          label.textContent = "Premiere Connected · " + ctx.sequenceName + " (" + (ctx.aspectCategory || state.detectedSeqAspect) + " · " + ctx.fps + "fps)";
          detail.textContent = "Full Sequence · " + formatShortTime(ctx.durationSeconds) + " · " + segCount + " unmuted audio clip(s)";
        } else {
          var ioCount = ctx.audioSegments ? ctx.audioSegments.length : 0;
          label.textContent = "Premiere Connected · " + ctx.sequenceName + " (" + (ctx.aspectCategory || state.detectedSeqAspect) + ")";
          detail.textContent = "In-Out Range: " + formatShortTime(ctx.rangeInSeconds) + " → " + formatShortTime(ctx.rangeOutSeconds) +
            " (" + ctx.durationSeconds.toFixed(1) + "s · " + ioCount + " clip(s))";
        }
        detail.title = detail.textContent;

        if (announceInStatus) {
          setStatus("Target synced: " + detail.textContent, 0, false);
        }
      },
      Boolean(forceReloadHost)
    );
  }

  function renderPresetWordHtml(word, preset, isActive) {
    var conv = window.VoxFmConverter;
    var runs = conv && typeof conv.splitMixedScriptRuns === "function"
      ? conv.splitMixedScriptRuns(word, state.language)
      : [{ text: word, isEnglish: state.language === "en" }];

    var engFont = (preset.settings.englishFontFamily || state.settings.englishFontFamily || "Segoe UI").replace(/'/g, "\\'");
    var baseColor = isActive
      ? (preset.id === "box-highlight" ? "#FFFFFF" : preset.settings.highlightColor)
      : preset.settings.textColor;

    var inner = runs.map(function (r) {
      var fontCss = r.isEnglish
        ? ("font-family:'" + engFont + "','Segoe UI',sans-serif;")
        : "font-family:'Abhaya Libre','Noto Sans Sinhala','Noto Sans Tamil','Nirmala UI',sans-serif;";
      return '<span style="' + fontCss + '">' + escapeHtml(r.text) + "</span>";
    }).join("");

    if (isActive && preset.id === "box-highlight") {
      return '<span style="color:#FFFFFF;background:' + preset.settings.highlightColor + ';padding:0 4px;border-radius:4px;font-weight:700;">' + inner + "</span>";
    }
    return '<span style="color:' + baseColor + ';' + (isActive ? "font-weight:700;" : "") + '">' + inner + "</span>";
  }

  function renderPresetGrid() {
    var grid = el("presetGrid");
    if (!grid) return;
    grid.innerHTML = "";
    var activePreset = getEffectivePresetId(state.selectedSegmentId);

    window.VOX_STYLE_PRESETS.forEach(function (preset) {
      var card = document.createElement("button");
      card.type = "button";
      card.className = "preset-card" + (activePreset === preset.id ? " active" : "");

      var words = (preset.sampleWordsByLang && preset.sampleWordsByLang[state.language]) || preset.sampleWords;
      var previewHtml = words.map(function (w, idx) {
        return renderPresetWordHtml(w, preset, idx === preset.activeWordIndex);
      }).join(" ");

      card.innerHTML =
        '<div class="preset-preview">' + previewHtml + "</div>" +
        '<div class="preset-name">' + escapeHtml(preset.name) + "</div>";

      card.addEventListener("click", function () {
        var presetPrimaryFont = (preset.settings.fontByLang && preset.settings.fontByLang[state.language]) || preset.settings.fontFamily;
        var presetEnglishFont = preset.settings.englishFontFamily || state.settings.englishFontFamily || "Segoe UI";

        if (state.selectedSegmentId) {
          var prevEff = getEffectiveSettings(state.selectedSegmentId);
          state.clipOverrides[state.selectedSegmentId] = Object.assign({}, preset.settings, {
            presetId: preset.id,
            fontFamily: presetPrimaryFont,
            englishFontFamily: presetEnglishFont,
            wordsPerGroup: prevEff.wordsPerGroup,
            timingOffset: prevEff.timingOffset || 0
          });
          syncControlsFromState();
          renderPresetGrid();
          renderTranscriptList();
          scheduleLiveTimelineSync(60, false);
          return;
        }

        var prevWordsPerGroup = state.settings.wordsPerGroup;
        state.selectedPresetId = preset.id;
        state.settings = Object.assign({}, preset.settings, {
          fontFamily: presetPrimaryFont,
          englishFontFamily: presetEnglishFont,
          timingOffset: state.settings.timingOffset || 0
        });
        state.fontByLang[state.language] = presetPrimaryFont;

        var needsStructural = state.settings.wordsPerGroup !== prevWordsPerGroup;
        if (needsStructural) {
          rechunkSegments();
          renderTranscriptList();
        }
        syncControlsFromState();
        renderPresetGrid();
        renderCustomPresets();
        scheduleLiveTimelineSync(60, needsStructural);
      });

      grid.appendChild(card);
    });
  }

  function renderCustomPresets() {
    var list = el("customPresetsList");
    if (!list) return;
    list.innerHTML = "";

    if (!state.customPresets || state.customPresets.length === 0) {
      var empty = document.createElement("div");
      empty.className = "status-text";
      empty.textContent = "Save your current font, glow, and shadow settings for reuse.";
      list.appendChild(empty);
      return;
    }

    state.customPresets.forEach(function (cp) {
      var row = document.createElement("div");
      row.className = "custom-preset-row" + (getEffectivePresetId(state.selectedSegmentId) === cp.id ? " active" : "");

      var loadBtn = document.createElement("button");
      loadBtn.type = "button";
      loadBtn.className = "custom-preset-load";
      loadBtn.textContent = cp.name;
      loadBtn.addEventListener("click", function () {
        if (state.selectedSegmentId) {
          var prevEff = getEffectiveSettings(state.selectedSegmentId);
          state.clipOverrides[state.selectedSegmentId] = Object.assign({}, cp.settings, {
            presetId: cp.id,
            wordsPerGroup: prevEff.wordsPerGroup
          });
          syncControlsFromState();
          renderPresetGrid();
          renderCustomPresets();
          renderTranscriptList();
          scheduleLiveTimelineSync(60, false);
          return;
        }

        var prevWordsPerGroup = state.settings.wordsPerGroup;
        state.selectedPresetId = cp.id;
        state.settings = Object.assign({ englishFontFamily: "Segoe UI" }, cp.settings);
        if (state.settings.wordsPerGroup !== prevWordsPerGroup) {
          rechunkSegments();
          renderTranscriptList();
        }
        syncControlsFromState();
        renderPresetGrid();
        renderCustomPresets();
        setStatus("Loaded custom preset: " + cp.name, 0, false);
        scheduleLiveTimelineSync(60, state.settings.wordsPerGroup !== prevWordsPerGroup);
      });

      var delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "seg-delete-btn";
      delBtn.textContent = "×";
      delBtn.title = "Delete preset";
      delBtn.addEventListener("click", function () {
        state.customPresets = state.customPresets.filter(function (item) { return item.id !== cp.id; });
        window.VoxGeminiService.saveConfig({ customPresets: state.customPresets });
        if (state.selectedPresetId === cp.id) state.selectedPresetId = "";
        renderCustomPresets();
      });

      row.appendChild(loadBtn);
      row.appendChild(delBtn);
      list.appendChild(row);
    });
  }

  function updateTranscriptActionButtons() {
    var empty = state.segments.length === 0;
    if (el("exportSrtBtn")) el("exportSrtBtn").disabled = empty;
    if (el("exportJsonBtn")) el("exportJsonBtn").disabled = empty;
    if (el("applyTimelineBtn")) el("applyTimelineBtn").disabled = empty;
    if (el("captionCountHint")) {
      el("captionCountHint").textContent = state.segments.length + " chunks · " + state.settings.wordsPerGroup + "w";
    }
  }

  function syncRawSegmentsFromEditedChunks() {
    state.rawSegments = state.segments.map(function (seg, i) {
      return {
        id: seg.id || ("raw-" + (i + 1)),
        start: Number(seg.start) || 0,
        end: Number(seg.end) || 0.5,
        speaker: seg.speaker || "",
        text: String(seg.text || ""),
        words: []
      };
    });
  }

  function renderTranscriptList() {
    var list = el("transcriptList");
    if (!list) return;
    list.innerHTML = "";
    updateTranscriptActionButtons();
    updatePreviewScrubBounds();
    renderLivePreviewAt(state.previewTimeSec);

    if (state.segments.length === 0) {
      var emptyMsg = document.createElement("div");
      emptyMsg.className = "status-text";
      emptyMsg.style.textAlign = "center";
      emptyMsg.style.padding = "14px 0";
      emptyMsg.textContent = "No caption segments yet.";
      list.appendChild(emptyMsg);
      return;
    }

    state.segments.forEach(function (seg, idx) {
      var isSelected = state.selectedSegmentId === seg.id;
      var hasOverride = Boolean(state.clipOverrides[seg.id]);
      var conv = window.VoxFmConverter;
      var hasMixedEng = Boolean(state.language !== "en" && conv && conv.containsEnglishLetters(seg.text));

      var row = document.createElement("div");
      row.className = "transcript-row" + (isSelected ? " selected-clip" : "");
      row.addEventListener("click", function (ev) {
        if (ev.target && (ev.target.tagName === "INPUT" || ev.target.tagName === "TEXTAREA" || ev.target.tagName === "BUTTON")) {
          return;
        }
        selectSegmentForInPlaceEdit(isSelected ? null : seg.id, !isSelected);
      });

      var timeRow = document.createElement("div");
      timeRow.className = "transcript-times";

      var indexWrap = document.createElement("span");
      indexWrap.className = "seg-index";
      indexWrap.style.display = "inline-flex";
      indexWrap.style.alignItems = "center";
      indexWrap.style.gap = "4px";
      indexWrap.textContent = "#" + (idx + 1);
      if (hasMixedEng) {
        var mixBadge = document.createElement("span");
        mixBadge.className = "clip-badge";
        mixBadge.textContent = "Dual-Font";
        indexWrap.appendChild(mixBadge);
      }
      if (hasOverride) {
        var ovBadge = document.createElement("span");
        ovBadge.className = "clip-badge";
        ovBadge.textContent = "In-Place";
        indexWrap.appendChild(ovBadge);
      }

      var startInput = document.createElement("input");
      startInput.type = "number";
      startInput.step = "0.05";
      startInput.value = seg.start.toFixed(2);
      startInput.className = "time-input";
      startInput.addEventListener("change", function () {
        var nextStart = Math.max(0, parseFloat(startInput.value) || 0);
        state.segments[idx].start = nextStart;
        if (state.segments[idx].end < nextStart + 0.2) {
          state.segments[idx].end = Number((nextStart + 0.2).toFixed(2));
          endInput.value = state.segments[idx].end.toFixed(2);
        }
        state.segments[idx].words = [];
        syncRawSegmentsFromEditedChunks();
        scheduleLiveTimelineSync(180, true);
      });

      var endInput = document.createElement("input");
      endInput.type = "number";
      endInput.step = "0.05";
      endInput.value = seg.end.toFixed(2);
      endInput.className = "time-input";
      endInput.addEventListener("change", function () {
        var nextEnd = Math.max(state.segments[idx].start + 0.2, parseFloat(endInput.value) || 0.5);
        state.segments[idx].end = nextEnd;
        endInput.value = nextEnd.toFixed(2);
        state.segments[idx].words = [];
        syncRawSegmentsFromEditedChunks();
        scheduleLiveTimelineSync(180, true);
      });

      var delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "seg-delete-btn";
      delBtn.textContent = "×";
      delBtn.title = "Delete segment";
      delBtn.addEventListener("click", function (ev) {
        ev.stopPropagation();
        delete state.clipOverrides[seg.id];
        if (state.selectedSegmentId === seg.id) state.selectedSegmentId = null;
        state.segments.splice(idx, 1);
        syncRawSegmentsFromEditedChunks();
        renderTranscriptList();
        scheduleLiveTimelineSync(120, true);
      });

      timeRow.appendChild(indexWrap);
      timeRow.appendChild(startInput);
      timeRow.appendChild(endInput);
      timeRow.appendChild(delBtn);

      var textArea = document.createElement("textarea");
      textArea.rows = 2;
      textArea.className = "seg-textarea";
      textArea.value = seg.text;

      var cleanedEl = document.createElement("p");
      cleanedEl.className = "cleaned-preview";

      function refreshCleanedHint() {
        var cleaned = window.VoxGeminiService.cleanFillerWords(state.segments[idx].text, state.language);
        var eff = getEffectiveSettings(seg.id);
        var parts = [];
        if (state.cleanFillers && cleaned !== state.segments[idx].text) {
          parts.push("Cleaned: " + cleaned);
        }
        if (state.language === "si" && conv && conv.isFmLegacyFont(eff.fontFamily)) {
          parts.push("FM (" + eff.fontFamily + "): " + conv.convertTextForFont(cleaned, eff.fontFamily, "si", true));
        }
        if (parts.length > 0) {
          cleanedEl.textContent = parts.join(" · ");
          cleanedEl.style.display = "block";
        } else {
          cleanedEl.style.display = "none";
        }
      }

      textArea.addEventListener("focus", function () {
        if (state.selectedSegmentId !== seg.id) {
          state.selectedSegmentId = seg.id;
          updateSelectedClipBannerUI();
          syncControlsFromState();
          renderPresetGrid();
        }
        var offset = Number(getEffectiveSettings(seg.id).timingOffset) || 0;
        renderLivePreviewAt(Math.max(0, (Number(state.segments[idx].start) || 0) + offset + 0.1));
      });
      textArea.addEventListener("input", function () {
        state.segments[idx].text = textArea.value;
        state.segments[idx].words = [];
        syncRawSegmentsFromEditedChunks();
        refreshCleanedHint();
        // Text change on existing clip updates its PNG directly in place without rebuilding the track
        scheduleLiveTimelineSync(280, false);
      });

      refreshCleanedHint();
      row.appendChild(timeRow);
      row.appendChild(textArea);
      row.appendChild(cleanedEl);
      list.appendChild(row);
    });
  }

  function updateShadowControlsEnabled(sObj) {
    var s = sObj || getEffectiveSettings(state.selectedSegmentId);
    var enabled = Boolean(s.dropShadowEnabled);
    var shadowNodes = document.querySelectorAll(".shadow-ctrl");
    for (var i = 0; i < shadowNodes.length; i++) {
      if (enabled) {
        shadowNodes[i].classList.remove("is-disabled");
      } else {
        shadowNodes[i].classList.add("is-disabled");
      }
    }
  }

  function syncControlsFromState() {
    var s = getEffectiveSettings(state.selectedSegmentId);
    ensureFontOptionInSelect("fontSelect", s.fontFamily);
    ensureFontOptionInSelect("englishFontSelect", s.englishFontFamily || "Segoe UI");
    if (window.VoxFontScanner && state.localFontMap[s.fontFamily]) {
      window.VoxFontScanner.ensureLocalFontCss(s.fontFamily, state.localFontMap[s.fontFamily]);
    }
    if (window.VoxFontScanner && s.englishFontFamily && state.localFontMap[s.englishFontFamily]) {
      window.VoxFontScanner.ensureLocalFontCss(s.englishFontFamily, state.localFontMap[s.englishFontFamily]);
    }

    var map = {
      fontSelect: s.fontFamily,
      englishFontSelect: s.englishFontFamily || "Segoe UI",
      fontSizeRange: s.fontSize,
      wordsPerGroupRange: s.wordsPerGroup,
      textColorPicker: s.textColor,
      highlightColorPicker: s.highlightColor,
      baseTintPicker: s.baseTintColor,
      baseTintOpacityRange: s.baseTintOpacity || 0,
      strokeColorPicker: s.strokeColor,
      strokeWidthRange: s.strokeWidth,
      glowIntensityRange: s.glowIntensity,
      glowRadiusRange: s.glowRadius,
      glowSpreadRange: s.glowSpread,
      dropShadowToggle: s.dropShadowEnabled,
      shadowColorPicker: s.shadowColor,
      shadowAngleRange: s.shadowAngle,
      shadowDistanceRange: s.shadowDistance,
      shadowBlurRange: s.shadowBlur,
      shadowOpacityRange: s.shadowOpacity,
      animationStyleSelect: s.animationStyle,
      animationSpeedRange: s.animationSpeed,
      timingOffsetRange: s.timingOffset || 0,
      positionSelect: s.position,
      alignmentSelect: s.alignment,
      maxLinesSelect: String(s.maxLines)
    };

    Object.keys(map).forEach(function (id) {
      var node = el(id);
      if (!node) return;
      if (node.type === "checkbox") {
        node.checked = Boolean(map[id]);
      } else {
        node.value = map[id];
      }
    });

    if (el("fontSizeVal")) el("fontSizeVal").textContent = s.fontSize + "px";
    if (el("wordsPerGroupVal")) el("wordsPerGroupVal").textContent = String(s.wordsPerGroup);
    if (el("baseTintOpacityVal")) el("baseTintOpacityVal").textContent = (s.baseTintOpacity || 0) + "%";
    if (el("strokeWidthVal")) el("strokeWidthVal").textContent = s.strokeWidth + "px";
    if (el("glowIntensityVal")) el("glowIntensityVal").textContent = s.glowIntensity + "%";
    if (el("glowRadiusVal")) el("glowRadiusVal").textContent = s.glowRadius + "px";
    if (el("glowSpreadVal")) el("glowSpreadVal").textContent = s.glowSpread + "%";
    if (el("shadowAngleVal")) el("shadowAngleVal").textContent = s.shadowAngle + "°";
    if (el("shadowDistanceVal")) el("shadowDistanceVal").textContent = s.shadowDistance + "px";
    if (el("shadowBlurVal")) el("shadowBlurVal").textContent = s.shadowBlur + "px";
    if (el("shadowOpacityVal")) el("shadowOpacityVal").textContent = s.shadowOpacity + "%";
    if (el("animationSpeedVal")) el("animationSpeedVal").textContent = Number(s.animationSpeed).toFixed(2) + "x";
    if (el("timingOffsetVal")) el("timingOffsetVal").textContent = ((s.timingOffset || 0) >= 0 ? "+" : "") + Number(s.timingOffset || 0).toFixed(2) + "s";

    updateShadowControlsEnabled(s);
    updateFmHintUI();
  }

  function applySettingMutation(settingKey, val) {
    if (state.selectedSegmentId && settingKey !== "wordsPerGroup") {
      if (!state.clipOverrides[state.selectedSegmentId]) {
        state.clipOverrides[state.selectedSegmentId] = Object.assign({}, state.settings);
      }
      state.clipOverrides[state.selectedSegmentId][settingKey] = val;
      return;
    }

    state.settings[settingKey] = val;
    if (settingKey === "fontFamily") {
      state.fontByLang[state.language] = val;
      if (state.language === "en") {
        state.settings.englishFontFamily = val;
      }
      window.VoxGeminiService.saveConfig({
        defaultFont: val,
        defaultFontByLang: state.fontByLang
      });
    } else if (settingKey === "englishFontFamily") {
      window.VoxGeminiService.saveConfig({ defaultEnglishFont: val });
    }
  }

  function bindControl(id, settingKey, parser, labelId, suffix, onAfterUpdate, isStructuralChange) {
    var node = el(id);
    if (!node) return;
    var eventName = (node.tagName === "SELECT" || node.type === "checkbox") ? "change" : "input";
    node.addEventListener(eventName, function () {
      var val = node.type === "checkbox" ? node.checked : parser(node.value);
      applySettingMutation(settingKey, val);
      if (labelId && el(labelId)) {
        var formatted = settingKey === "animationSpeed"
          ? Number(val).toFixed(2)
          : settingKey === "timingOffset"
          ? ((val >= 0 ? "+" : "") + Number(val).toFixed(2))
          : String(val);
        el(labelId).textContent = formatted + (suffix || "");
      }
      if (typeof onAfterUpdate === "function") {
        onAfterUpdate(val);
      }
      if (state.selectedSegmentId) {
        renderTranscriptList();
        updateSelectedClipBannerUI();
      }
      updateFmHintUI();
      scheduleLiveTimelineSync(eventName === "change" ? 60 : 220, Boolean(isStructuralChange));
    });
  }

  function buildExtractionQueue(ctx) {
    if (ctx.mode === "selected_clips") {
      var clips = Array.isArray(ctx.selectedClips) && ctx.selectedClips.length > 0
        ? ctx.selectedClips
        : [{
            clipName: ctx.clipName || "Selected Clip",
            mediaPath: ctx.mediaPath,
            extractStartSeconds: ctx.sourceInSeconds || 0,
            extractDurationSeconds: ctx.durationSeconds || 10,
            timelineStartSeconds: ctx.timelineStartSeconds || 0
          }];
      return clips.map(function (c) {
        return {
          label: c.clipName || "Clip",
          mediaPath: c.mediaPath,
          startSec: Number(c.extractStartSeconds != null ? c.extractStartSeconds : c.sourceInSeconds) || 0,
          durationSec: Math.max(0.25, Number(c.extractDurationSeconds != null ? c.extractDurationSeconds : c.durationSeconds) || 10),
          timelineOffsetSec: Number(c.timelineStartSeconds) || 0
        };
      });
    }

    var audioSegs = Array.isArray(ctx.audioSegments) ? ctx.audioSegments : [];
    return audioSegs.map(function (seg) {
      return {
        label: seg.clipName || "Audio Segment",
        mediaPath: seg.mediaPath,
        startSec: Number(seg.extractStartSeconds != null ? seg.extractStartSeconds : seg.sourceInSeconds) || 0,
        durationSec: Math.max(0.25, Number(seg.extractDurationSeconds) || 10),
        timelineOffsetSec: Number(seg.timelineStartSeconds) || 0
      };
    });
  }

  function offsetSegmentList(list, offsetSec) {
    return (list || []).map(function (s, idx) {
      return {
        id: "raw-" + (idx + 1),
        start: Number(((Number(s.start) || 0) + offsetSec).toFixed(2)),
        end: Number(((Number(s.end) || 0.5) + offsetSec).toFixed(2)),
        speaker: s.speaker || "",
        text: String(s.text || ""),
        words: Array.isArray(s.words)
          ? s.words.map(function (w) {
              return {
                word: w.word,
                start: Number(((Number(w.start) || 0) + offsetSec).toFixed(3)),
                end: Number(((Number(w.end) || 0) + offsetSec).toFixed(3))
              };
            })
          : []
      };
    });
  }

  function parseSrtTimeToSeconds(tc) {
    var m = String(tc || "").trim().match(/^(\d{1,3}):(\d{2}):(\d{2})[,.](\d{1,3})$/);
    if (!m) return NaN;
    var hh = parseInt(m[1], 10) || 0;
    var mm = parseInt(m[2], 10) || 0;
    var ss = parseInt(m[3], 10) || 0;
    var msStr = (m[4] + "00").slice(0, 3);
    var ms = parseInt(msStr, 10) || 0;
    return hh * 3600 + mm * 60 + ss + ms / 1000;
  }

  function parseSrtContent(rawText) {
    var normalized = String(rawText || "").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
    if (!normalized) return [];
    var blocks = normalized.split(/\n{2,}/);
    var out = [];
    blocks.forEach(function (blk, idx) {
      var lines = blk.split("\n").map(function (l) { return l.trim(); }).filter(Boolean);
      if (lines.length < 2) return;
      var timeIdx = lines[0].indexOf("-->") !== -1 ? 0 : (lines[1].indexOf("-->") !== -1 ? 1 : -1);
      if (timeIdx === -1) return;
      var parts = lines[timeIdx].split("-->");
      var sSec = parseSrtTimeToSeconds(parts[0]);
      var eSec = parseSrtTimeToSeconds(parts[1]);
      var text = lines.slice(timeIdx + 1).join(" ").replace(/<[^>]+>/g, "").trim();
      if (!isNaN(sSec) && !isNaN(eSec) && text) {
        out.push({
          id: "raw-" + (idx + 1),
          start: Number(Math.max(0, sSec).toFixed(2)),
          end: Number(Math.max(sSec + 0.25, eSec).toFixed(2)),
          speaker: "",
          text: text,
          words: []
        });
      }
    });
    return out;
  }

  function importCaptionsFromContent(fileName, contentStr) {
    var lower = String(fileName || "").toLowerCase();
    var importedRaw = [];
    try {
      if (lower.slice(-5) === ".json" || contentStr.trim().charAt(0) === "{") {
        var parsed = JSON.parse(contentStr.replace(/^\uFEFF/, ""));
        if (parsed && parsed.settings && typeof parsed.settings === "object") {
          state.settings = Object.assign({}, state.settings, parsed.settings);
          syncControlsFromState();
        }
        if (parsed && parsed.language && LANG_META[parsed.language]) {
          switchLanguage(parsed.language);
        }
        var srcList = Array.isArray(parsed && parsed.segments) ? parsed.segments : (Array.isArray(parsed) ? parsed : []);
        importedRaw = cloneSegmentList(srcList);
      } else {
        importedRaw = parseSrtContent(contentStr);
      }
    } catch (err) {
      setStatus("Could not parse caption file: " + err.message, 0, true);
      return;
    }

    if (importedRaw.length === 0) {
      setStatus("No valid caption lines found in " + fileName + ".", 0, true);
      return;
    }

    state.rawSegments = importedRaw;
    state.hasTranscribed = true;
    state.clipOverrides = {};
    state.selectedSegmentId = null;
    rechunkSegments();
    renderTranscriptList();
    setStatus("Imported " + state.segments.length + " caption chunk(s) from " + fileName + ".", 100, false);
    if (state.hasTimelineCaptions) {
      scheduleLiveTimelineSync(80, true);
    }
  }

  function pickImportCaptionsFile() {
    if (window.cep && window.cep.fs && typeof window.cep.fs.showOpenDialogEx === "function" && fs) {
      try {
        var dlg = window.cep.fs.showOpenDialogEx(false, false, "Import .SRT or .JSON Captions", "", ["srt", "json"]);
        if (dlg && dlg.err === 0 && dlg.data && dlg.data.length > 0 && dlg.data[0]) {
          var content = fs.readFileSync(dlg.data[0], "utf8");
          importCaptionsFromContent(path ? path.basename(dlg.data[0]) : dlg.data[0], content);
          return;
        }
        return;
      } catch (e) {}
    }
    if (el("importCaptionsInput")) {
      el("importCaptionsInput").click();
    }
  }

  async function processAudioExtractionQueue(queue, cfg, langName) {
    var cleanupQueue = [];
    try {
      var selectedModel = el("modelSelect") ? el("modelSelect").value : (cfg.model || window.VoxGeminiService.DEFAULT_MODEL);
      var allRawSegments = [];

      for (var i = 0; i < queue.length; i++) {
        if (activeAbortController && activeAbortController.signal.aborted) {
          throw new Error("Transcription cancelled by user.");
        }
        var item = queue[i];
        var stepBase = 15 + Math.round((i / queue.length) * 65);

        setStatus("Extracting 16kHz mono audio (" + (i + 1) + "/" + queue.length + "): " + item.label + "...", stepBase, false);
        var extractorResult = await window.VoxAudioExtractor.extractAudioOnly({
          mediaPath: item.mediaPath,
          startSec: item.startSec,
          durationSec: item.durationSec,
          extensionRoot: csInterface.getSystemPath(CSInterface.SystemPath.EXTENSION),
          signal: activeAbortController ? activeAbortController.signal : null
        });
        cleanupQueue.push(extractorResult.cleanup);

        setStatus("Transcribing " + langName + " speech (" + (i + 1) + "/" + queue.length + ")...", stepBase + 15, false);
        var segs = await window.VoxGeminiService.transcribeAudioFile({
          audioFilePath: extractorResult.audioFilePath,
          mimeType: extractorResult.mimeType,
          apiKey: cfg.geminiApiKey,
          model: selectedModel,
          language: state.language,
          wordsPerGroup: state.settings.wordsPerGroup,
          cleanFillers: state.cleanFillers,
          clipDurationSec: item.durationSec > 0 ? item.durationSec : undefined,
          signal: activeAbortController ? activeAbortController.signal : null
        });

        var rawBatch = Array.isArray(segs.rawSegments) && segs.rawSegments.length > 0
          ? segs.rawSegments
          : segs;
        allRawSegments = allRawSegments.concat(offsetSegmentList(rawBatch, item.timelineOffsetSec));
      }

      allRawSegments.sort(function (a, b) { return a.start - b.start; });
      state.rawSegments = allRawSegments;
      state.hasTranscribed = true;
      state.clipOverrides = {};
      state.selectedSegmentId = null;
      rechunkSegments();
      updateSelectedClipBannerUI();
      renderTranscriptList();

      if (window.__adobe_cep__) {
        state.hasTimelineCaptions = true;
        setStatus(
          "Transcribed " + state.segments.length + " " + langName + " chunks (" +
          state.settings.wordsPerGroup + "w/group). Syncing to Premiere Pro timeline...",
          88,
          false
        );
        syncAnimatedCaptionsToPremiere(true, true);
      } else {
        setStatus("Transcribed " + state.segments.length + " " + langName + " chunks.", 100, false);
      }
    } catch (err) {
      var isCancel = activeAbortController && activeAbortController.signal.aborted;
      setStatus(err.message || "Transcription failed.", 0, !isCancel);
    } finally {
      cleanupQueue.forEach(function (fn) {
        try { if (typeof fn === "function") fn(); } catch (e) {}
      });
      el("generateBtn").disabled = false;
      el("generateBtn").textContent = (LANG_META[state.language] && LANG_META[state.language].generateBtn) || "Generate Captions";
      el("cancelBtn").disabled = true;
      activeAbortController = null;
    }
  }

  async function runTranscription() {
    var cfg = window.VoxGeminiService.loadConfig();
    if (!cfg.geminiApiKey) {
      setStatus("Missing Gemini API Key. Click 'Change Key' first.", 0, true);
      el("apiKeyModal").classList.remove("hidden");
      return;
    }

    var langName = (LANG_META[state.language] && LANG_META[state.language].label) || "Sinhala";

    if (state.sourceMode === "local_file") {
      if (!state.localMediaPath) {
        setStatus("Choose a local video or audio file first.", 0, true);
        return;
      }
      var startVal = Math.max(0, parseFloat(el("localStartSecInput") ? el("localStartSecInput").value : 0) || 0);
      var durVal = Math.max(0, parseFloat(el("localDurSecInput") ? el("localDurSecInput").value : 0) || 0);
      activeAbortController = new AbortController();
      el("cancelBtn").disabled = false;
      el("generateBtn").disabled = true;
      await processAudioExtractionQueue(
        [{
          label: state.localMediaName || "Local File",
          mediaPath: state.localMediaPath,
          startSec: startVal,
          durationSec: durVal,
          timelineOffsetSec: 0
        }],
        cfg,
        langName
      );
      return;
    }

    activeAbortController = new AbortController();
    el("cancelBtn").disabled = false;
    el("generateBtn").disabled = true;
    setStatus("Reading active Premiere Pro timeline (" + state.sourceMode.replace(/_/g, " ") + ")...", 12, false);

    evalExtendScriptJson(
      "voxGetSequenceContext",
      'voxGetSequenceContext("' + escapeForExtendScriptString(state.sourceMode) + '")',
      async function (ctx) {
        if (!ctx || !ctx.ok) {
          el("generateBtn").disabled = false;
          el("generateBtn").textContent = (LANG_META[state.language] && LANG_META[state.language].generateBtn) || "Generate Captions";
          el("cancelBtn").disabled = true;
          activeAbortController = null;
          setStatus((ctx && ctx.error) || "Failed to read Premiere Pro timeline.", 0, true);
          inspectPremiereTarget(false, false);
          return;
        }

        inspectPremiereTarget(false, false);
        var queue = buildExtractionQueue(ctx);
        if (queue.length === 0) {
          el("generateBtn").disabled = false;
          el("generateBtn").textContent = (LANG_META[state.language] && LANG_META[state.language].generateBtn) || "Generate Captions";
          el("cancelBtn").disabled = true;
          activeAbortController = null;
          setStatus("No extractable audio clips found in the selected source.", 0, true);
          return;
        }

        await processAudioExtractionQueue(queue, cfg, langName);
      },
      true
    );
  }

  function saveExportFile(defaultFilename, contentStr, mimeType) {
    if (window.cep && window.cep.fs && typeof window.cep.fs.showSaveDialogEx === "function" && fs) {
      try {
        var ext = path ? path.extname(defaultFilename).replace(".", "") : "";
        var dlg = window.cep.fs.showSaveDialogEx("Save " + defaultFilename, "", [ext], defaultFilename);
        if (dlg && dlg.err === 0 && dlg.data) {
          fs.writeFileSync(dlg.data, contentStr, "utf8");
          setStatus("Saved: " + dlg.data, 100, false);
          return;
        }
        if (dlg && !dlg.data) {
          return;
        }
      } catch (e) {}
    }
    var blob = new Blob([contentStr], { type: mimeType });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = defaultFilename;
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    setStatus("Exported " + defaultFilename, 100, false);
  }

  function applyCustomFont(customVal) {
    var input = el("customFontInput");
    var val = (typeof customVal === "string" ? customVal : (input ? input.value : "")).trim();
    if (!val) return;
    applySettingMutation("fontFamily", val);
    ensureFontOptionInSelect("fontSelect", val);
    if (el("fontSelect")) el("fontSelect").value = val;
    if (window.VoxFontScanner && state.localFontMap[val]) {
      window.VoxFontScanner.ensureLocalFontCss(val, state.localFontMap[val]);
    }
    if (input && typeof customVal !== "string") input.value = "";
    updateFmHintUI();
    renderTranscriptList();
    setStatus("Applied primary font: " + val, 0, false);
    scheduleLiveTimelineSync(80, false);
  }

  function applyCustomEnglishFont(customVal) {
    var input = el("customEnglishFontInput");
    var val = (typeof customVal === "string" ? customVal : (input ? input.value : "")).trim();
    if (!val) return;
    applySettingMutation("englishFontFamily", val);
    ensureFontOptionInSelect("englishFontSelect", val);
    if (el("englishFontSelect")) el("englishFontSelect").value = val;
    if (window.VoxFontScanner && state.localFontMap[val]) {
      window.VoxFontScanner.ensureLocalFontCss(val, state.localFontMap[val]);
    }
    if (input && typeof customVal !== "string") input.value = "";
    updateFmHintUI();
    renderTranscriptList();
    setStatus("Applied English words font: " + val, 0, false);
    scheduleLiveTimelineSync(80, false);
  }

  function handleBrowseFontFile() {
    if (window.cep && window.cep.fs && typeof window.cep.fs.showOpenDialogEx === "function" && window.VoxFontScanner) {
      try {
        var dlg = window.cep.fs.showOpenDialogEx(false, false, "Select Local Font (.ttf / .otf)", "", ["ttf", "otf", "ttc"]);
        if (dlg && dlg.err === 0 && dlg.data && dlg.data.length > 0) {
          var filePath = dlg.data[0];
          var family = window.VoxFontScanner.inspectFontFile(filePath);
          if (family) {
            state.localFontMap[family] = filePath;
            applyCustomFont(family);
            return;
          }
        }
      } catch (e) {}
    }
    if (el("fontFileInput")) {
      el("fontFileInput").click();
    }
  }

  function saveCurrentAsCustomPreset() {
    var input = el("newPresetNameInput");
    if (!input) return;
    var name = (input.value || "").trim();
    if (!name) return;

    var nextPreset = {
      id: "custom-" + Date.now(),
      name: name,
      createdAt: new Date().toISOString(),
      settings: Object.assign({}, getEffectiveSettings(state.selectedSegmentId))
    };
    state.customPresets = [nextPreset].concat(state.customPresets || []);
    state.selectedPresetId = nextPreset.id;
    window.VoxGeminiService.saveConfig({ customPresets: state.customPresets });
    input.value = "";
    renderPresetGrid();
    renderCustomPresets();
    setStatus("Saved custom preset: " + name, 0, false);
  }

  function setSelectedLocalMedia(filePath) {
    if (!filePath) return;
    var norm = normalizeLocalPath(filePath);
    state.localMediaPath = norm;
    state.localMediaName = path ? path.basename(norm) : norm;
    if (el("localFileNameText")) {
      el("localFileNameText").textContent = state.localMediaName;
      el("localFileNameText").title = norm;
    }
    inspectPremiereTarget(false, false);
    setStatus("Selected local media: " + state.localMediaName, 0, false);
  }

  function pickLocalMediaFile() {
    if (window.cep && window.cep.fs && typeof window.cep.fs.showOpenDialogEx === "function") {
      try {
        var dlg = window.cep.fs.showOpenDialogEx(
          false,
          false,
          "Choose Video or Audio File",
          "",
          ["mp4", "mov", "mkv", "avi", "m4v", "mp3", "wav", "m4a", "aac", "flac"]
        );
        if (dlg && dlg.err === 0 && dlg.data && dlg.data.length > 0 && dlg.data[0]) {
          setSelectedLocalMedia(dlg.data[0]);
          return;
        }
        if (dlg && dlg.err === 0) return;
      } catch (e) {}
    }
    if (el("localFileInput")) {
      el("localFileInput").click();
    }
  }

  function switchSourceMode(nextMode) {
    state.sourceMode = nextMode;
    el("sourceSelectedBtn").classList.toggle("active", nextMode === "selected_clips");
    el("sourceSequenceBtn").classList.toggle("active", nextMode === "selected_sequence");
    el("sourceInOutBtn").classList.toggle("active", nextMode === "in_out_range");
    if (el("sourceLocalFileBtn")) {
      el("sourceLocalFileBtn").classList.toggle("active", nextMode === "local_file");
    }
    if (el("localFilePanel")) {
      el("localFilePanel").classList.toggle("hidden", nextMode !== "local_file");
    }
    inspectPremiereTarget(true);
  }

  function init() {
    var cfg = window.VoxGeminiService.loadConfig();
    state.customPresets = Array.isArray(cfg.customPresets) ? cfg.customPresets : [];
    if (cfg.defaultFontByLang && typeof cfg.defaultFontByLang === "object") {
      state.fontByLang = Object.assign(state.fontByLang, cfg.defaultFontByLang);
    }
    if (cfg.defaultEnglishFont) {
      state.settings.englishFontFamily = cfg.defaultEnglishFont;
    }
    if (cfg.defaultLanguage && LANG_META[cfg.defaultLanguage]) {
      state.language = cfg.defaultLanguage;
    }
    state.settings.fontFamily = (state.fontByLang && state.fontByLang[state.language]) || cfg.defaultFont || "FM Basuru";

    loadTimelineCache();
    updateApiBadge();
    populateLocalPcFonts(false);
    renderPresetGrid();
    renderCustomPresets();
    syncControlsFromState();
    switchLanguage(state.language);
    applyPreviewAspect("auto", true);
    updatePreviewScrubBounds();
    updateSelectedClipBannerUI();
    renderLivePreviewAt(state.previewTimeSec);

    el("langSinhalaBtn").addEventListener("click", function () { switchLanguage("si"); });
    el("langEnglishBtn").addEventListener("click", function () { switchLanguage("en"); });
    el("langTamilBtn").addEventListener("click", function () { switchLanguage("ta"); });

    el("sourceSelectedBtn").addEventListener("click", function () { switchSourceMode("selected_clips"); });
    el("sourceSequenceBtn").addEventListener("click", function () { switchSourceMode("selected_sequence"); });
    el("sourceInOutBtn").addEventListener("click", function () { switchSourceMode("in_out_range"); });
    if (el("sourceLocalFileBtn")) {
      el("sourceLocalFileBtn").addEventListener("click", function () { switchSourceMode("local_file"); });
    }
    if (el("chooseLocalFileBtn")) {
      el("chooseLocalFileBtn").addEventListener("click", pickLocalMediaFile);
    }
    if (el("localFileInput")) {
      el("localFileInput").addEventListener("change", function (e) {
        var file = e.target.files && e.target.files[0];
        if (file && file.path) {
          setSelectedLocalMedia(file.path);
        }
        e.target.value = "";
      });
    }
    if (el("previewPlayBtn")) {
      el("previewPlayBtn").addEventListener("click", togglePreviewPlayback);
    }
    if (el("previewScrubRange")) {
      el("previewScrubRange").addEventListener("input", function (e) {
        if (state.previewPlaying) stopPreviewPlayback();
        renderLivePreviewAt(parseFloat(e.target.value) || 0);
      });
    }
    if (el("previewAspectSelect")) {
      el("previewAspectSelect").addEventListener("change", function (e) {
        applyPreviewAspect(e.target.value);
      });
    }
    if (el("clearSelectedClipBtn")) {
      el("clearSelectedClipBtn").addEventListener("click", function () {
        state.selectedTimelineClips = [];
        selectSegmentForInPlaceEdit(null, false);
        renderPresetGrid();
        setStatus("Switched back to editing all caption clips.", 0, false);
      });
    }

    el("refreshPremiereBtn").addEventListener("click", function () { inspectPremiereTarget(true, true); });
    if (el("copyBridgeDiagBtn")) {
      el("copyBridgeDiagBtn").addEventListener("click", function () {
        var text = bridgeState.fullReport || (el("premiereTargetText") ? el("premiereTargetText").textContent : "") || "";
        if (!text) return;
        if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
          navigator.clipboard.writeText(text).then(function () {
            setStatus("Copied Premiere CEP bridge diagnostics to clipboard.", 0, false);
          }, function () {
            setStatus(text, 0, false);
          });
        }
      });
    }

    if (el("scanFontsBtn")) {
      el("scanFontsBtn").addEventListener("click", function () { populateLocalPcFonts(true); });
    }
    if (el("browseFontFileBtn")) {
      el("browseFontFileBtn").addEventListener("click", handleBrowseFontFile);
    }
    if (el("fontFileInput")) {
      el("fontFileInput").addEventListener("change", function (e) {
        var file = e.target.files && e.target.files[0];
        if (!file) return;
        if (file.path && window.VoxFontScanner) {
          var family = window.VoxFontScanner.inspectFontFile(file.path);
          if (family) {
            state.localFontMap[family] = file.path;
            applyCustomFont(family);
          }
        } else {
          var fallbackName = file.name.replace(/\.(ttf|otf|ttc|woff|woff2)$/i, "");
          applyCustomFont(fallbackName);
        }
        e.target.value = "";
      });
    }

    if (el("modelSelect")) {
      el("modelSelect").addEventListener("change", function (e) {
        var norm = window.VoxGeminiService.normalizeModelId(e.target.value);
        window.VoxGeminiService.saveConfig({ model: norm });
        setStatus("Gemini model switched to: " + norm, 0, false);
      });
    }
    if (el("addModelBtn")) {
      el("addModelBtn").addEventListener("click", handleAddCustomModel);
    }
    if (el("customModelInput")) {
      el("customModelInput").addEventListener("keydown", function (e) {
        if (e.key === "Enter") {
          e.preventDefault();
          handleAddCustomModel();
        }
      });
    }

    el("generateBtn").addEventListener("click", runTranscription);
    el("cancelBtn").addEventListener("click", function () {
      if (activeAbortController) activeAbortController.abort();
    });

    el("changeKeyBtn").addEventListener("click", function () {
      var latest = window.VoxGeminiService.loadConfig();
      el("apiKeyInput").value = latest.geminiApiKey || "";
      el("apiKeyModal").classList.remove("hidden");
    });

    el("closeKeyModalBtn").addEventListener("click", function () {
      el("apiKeyModal").classList.add("hidden");
    });

    el("saveKeyBtn").addEventListener("click", function () {
      var key = el("apiKeyInput").value.trim();
      window.VoxGeminiService.saveConfig({ geminiApiKey: key });
      updateApiBadge();
      el("apiKeyModal").classList.add("hidden");
      setStatus("Gemini API key saved to config.json.", 100, false);
    });

    el("testConnectionBtn").addEventListener("click", async function () {
      var latest = window.VoxGeminiService.loadConfig();
      var model = el("modelSelect") ? el("modelSelect").value : latest.model;
      setStatus("Testing Gemini API & Premiere Pro bridge...", 50, false);
      inspectPremiereTarget(false);
      try {
        var res = await window.VoxGeminiService.testConnection(latest.geminiApiKey, model);
        setStatus("Gemini Connection OK (" + res.model + ").", 100, false);
        updateApiBadge();
      } catch (err) {
        setStatus("Connection failed: " + err.message, 0, true);
      }
    });

    el("fillerCleanupToggle").addEventListener("change", function (e) {
      state.cleanFillers = e.target.checked;
      rechunkSegments();
      renderTranscriptList();
      scheduleLiveTimelineSync(80, false);
    });

    if (el("liveTimelineSyncToggle")) {
      el("liveTimelineSyncToggle").checked = state.liveTimelineSync;
      el("liveTimelineSyncToggle").addEventListener("change", function (e) {
        state.liveTimelineSync = Boolean(e.target.checked);
        setStatus(
          state.liveTimelineSync
            ? "Live Program Monitor sync & instant in-place editing enabled."
            : "Live sync paused — click 'Rebuild Timeline Captions' to push edits.",
          0,
          false
        );
        if (state.liveTimelineSync && state.hasTimelineCaptions) {
          syncAnimatedCaptionsToPremiere(false, false);
        }
      });
    }

    if (el("syncSrtTrackToggle")) {
      el("syncSrtTrackToggle").checked = state.syncSrtTrack;
      el("syncSrtTrackToggle").addEventListener("change", function (e) {
        state.syncSrtTrack = Boolean(e.target.checked);
      });
    }

    el("addLineBtn").addEventListener("click", function () {
      var meta = LANG_META[state.language] || LANG_META.si;
      var lastEnd = state.segments.length > 0 ? state.segments[state.segments.length - 1].end : 0;
      state.rawSegments.push({
        id: "raw-" + Date.now(),
        start: Number((lastEnd + 0.15).toFixed(2)),
        end: Number((lastEnd + 2.4).toFixed(2)),
        speaker: meta.defaultSpeaker,
        text: meta.defaultLine,
        words: []
      });
      rechunkSegments();
      renderTranscriptList();
      scheduleLiveTimelineSync(120, true);
    });

    if (el("importCaptionsBtn")) {
      el("importCaptionsBtn").addEventListener("click", pickImportCaptionsFile);
    }
    if (el("importCaptionsInput")) {
      el("importCaptionsInput").addEventListener("change", function (e) {
        var file = e.target.files && e.target.files[0];
        if (!file) return;
        if (file.path && fs) {
          try {
            importCaptionsFromContent(file.name, fs.readFileSync(file.path, "utf8"));
          } catch (err) {
            setStatus("Failed to read file: " + err.message, 0, true);
          }
        } else {
          var reader = new FileReader();
          reader.onload = function () {
            importCaptionsFromContent(file.name, String(reader.result || ""));
          };
          reader.readAsText(file, "utf8");
        }
        e.target.value = "";
      });
    }

    el("exportSrtBtn").addEventListener("click", function () {
      saveExportFile("VoXSinhala_captions.srt", "\uFEFF" + buildSrtContent(), "text/plain;charset=utf-8");
    });

    el("exportJsonBtn").addEventListener("click", function () {
      var payload = JSON.stringify({ language: state.language, preset: state.selectedPresetId, settings: state.settings, clipOverrides: state.clipOverrides, segments: state.segments }, null, 2);
      saveExportFile("VoXSinhala_backup.json", payload, "application/json;charset=utf-8");
    });

    if (el("clearTimelineBtn")) {
      el("clearTimelineBtn").addEventListener("click", clearAnimatedCaptionsFromPremiere);
    }

    el("applyTimelineBtn").addEventListener("click", function () {
      if (window.__adobe_cep__) {
        state.hasTimelineCaptions = true;
      }
      syncAnimatedCaptionsToPremiere(true, true);
    });

    if (el("applyCustomFontBtn")) {
      el("applyCustomFontBtn").addEventListener("click", function () { applyCustomFont(); });
    }
    if (el("customFontInput")) {
      el("customFontInput").addEventListener("keydown", function (e) {
        if (e.key === "Enter") {
          e.preventDefault();
          applyCustomFont();
        }
      });
    }
    if (el("applyCustomEnglishFontBtn")) {
      el("applyCustomEnglishFontBtn").addEventListener("click", function () { applyCustomEnglishFont(); });
    }
    if (el("customEnglishFontInput")) {
      el("customEnglishFontInput").addEventListener("keydown", function (e) {
        if (e.key === "Enter") {
          e.preventDefault();
          applyCustomEnglishFont();
        }
      });
    }

    if (el("saveCustomPresetBtn")) {
      el("saveCustomPresetBtn").addEventListener("click", saveCurrentAsCustomPreset);
    }
    if (el("newPresetNameInput")) {
      el("newPresetNameInput").addEventListener("keydown", function (e) {
        if (e.key === "Enter") {
          e.preventDefault();
          saveCurrentAsCustomPreset();
        }
      });
    }

    bindControl("fontSelect", "fontFamily", String, null, null, function (val) {
      if (window.VoxFontScanner && state.localFontMap[val]) {
        window.VoxFontScanner.ensureLocalFontCss(val, state.localFontMap[val]);
      }
    }, false);
    bindControl("englishFontSelect", "englishFontFamily", String, null, null, function (val) {
      if (window.VoxFontScanner && state.localFontMap[val]) {
        window.VoxFontScanner.ensureLocalFontCss(val, state.localFontMap[val]);
      }
    }, false);
    bindControl("fontSizeRange", "fontSize", Number, "fontSizeVal", "px", null, false);
    bindControl("wordsPerGroupRange", "wordsPerGroup", Number, "wordsPerGroupVal", "", function () {
      rechunkSegments();
      renderTranscriptList();
    }, true);
    bindControl("textColorPicker", "textColor", String, null, null, null, false);
    bindControl("highlightColorPicker", "highlightColor", String, null, null, null, false);
    bindControl("baseTintPicker", "baseTintColor", String, null, null, null, false);
    bindControl("baseTintOpacityRange", "baseTintOpacity", Number, "baseTintOpacityVal", "%", null, false);
    bindControl("strokeColorPicker", "strokeColor", String, null, null, null, false);
    bindControl("strokeWidthRange", "strokeWidth", Number, "strokeWidthVal", "px", null, false);
    bindControl("glowIntensityRange", "glowIntensity", Number, "glowIntensityVal", "%", null, false);
    bindControl("glowRadiusRange", "glowRadius", Number, "glowRadiusVal", "px", null, false);
    bindControl("glowSpreadRange", "glowSpread", Number, "glowSpreadVal", "%", null, false);
    bindControl("dropShadowToggle", "dropShadowEnabled", Boolean, null, null, function () { updateShadowControlsEnabled(); }, false);
    bindControl("shadowColorPicker", "shadowColor", String, null, null, null, false);
    bindControl("shadowAngleRange", "shadowAngle", Number, "shadowAngleVal", "°", null, false);
    bindControl("shadowDistanceRange", "shadowDistance", Number, "shadowDistanceVal", "px", null, false);
    bindControl("shadowBlurRange", "shadowBlur", Number, "shadowBlurVal", "px", null, false);
    bindControl("shadowOpacityRange", "shadowOpacity", Number, "shadowOpacityVal", "%", null, false);
    bindControl("animationStyleSelect", "animationStyle", String, null, null, null, false);
    bindControl("animationSpeedRange", "animationSpeed", Number, "animationSpeedVal", "x", null, false);
    bindControl("timingOffsetRange", "timingOffset", Number, "timingOffsetVal", "s", null, true);
    bindControl("positionSelect", "position", String, null, null, null, false);
    bindControl("alignmentSelect", "alignment", String, null, null, null, false);
    bindControl("maxLinesSelect", "maxLines", Number, null, null, null, false);

    setTimeout(function () {
      inspectPremiereTarget(false, false);
    }, 650);
    window.addEventListener("focus", function () {
      inspectPremiereTarget(false, false);
    });
    window.addEventListener("vox-font-loaded", function () {
      updateFmHintUI();
      renderLivePreviewAt(state.previewTimeSec);
    });
    csInterface.addEventListener("com.adobe.csxs.events.SequenceSelectionChanged", function () {
      inspectPremiereTarget(false, false);
    });
    csInterface.addEventListener("com.adobe.csxs.events.SequenceChanged", function () {
      inspectPremiereTarget(false, false);
    });
  }

  document.addEventListener("DOMContentLoaded", init);
})();
