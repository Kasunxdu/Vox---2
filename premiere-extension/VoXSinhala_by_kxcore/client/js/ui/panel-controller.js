/**
 * VoXසිංහල by kxcore — Main Panel Controller
 * Enforces:
 * 1) Strict separation of Generation (Generate button ONLY) vs Style Adjustments
 * 2) Selected-Clip-Only live editing (NEVER silently overwrites the whole sequence)
 * 3) Decoupled word content & live style binding across all 10 styles
 * 4) FMBasuru primary Sinhala default + strict English font separation
 */
(function () {
  var fs = typeof require === "function" ? require("fs") : null;
  var path = typeof require === "function" ? require("path") : null;

  var LANG_META = {
    si: { label: "Sinhala", generateBtn: "Generate Sinhala Captions", defaultSpeaker: "කථික 1", defaultLine: "නව Sinhala caption පෙළක්" },
    en: { label: "English", generateBtn: "Generate English Captions", defaultSpeaker: "Speaker 1", defaultLine: "New English caption line" },
    ta: { label: "Tamil", generateBtn: "Generate Tamil Captions", defaultSpeaker: "பேச்சாளர் 1", defaultLine: "புதிய Tamil caption வரி" }
  };

  var state = {
    language: "si",
    sourceMode: "selected_clips",
    pacingMode: "adaptive",
    autoCodeSwitch: true,
    cleanFillers: true,
    selectedPresetId: "karaoke-glow",
    hasTimelineCaptions: false,
    segments: [],
    rawSegments: [],
    selectedSegmentIds: [],
    clipOverrides: {},
    renderedManifest: [],
    fontByLang: { si: "FMBasuru", ta: "Noto Sans Tamil", en: "Segoe UI" },
    localFontMap: {},
    customPresets: [],
    localMediaPath: "",
    localMediaName: "",
    settings: {
      fontFamily: "FMBasuru",
      englishFontFamily: "Segoe UI",
      fontSize: 46,
      textColor: "#FFFFFF",
      highlightColor: "#FACC15",
      baseTintColor: "#000000",
      baseTintOpacity: 0,
      strokeColor: "#09090B",
      strokeWidth: 3,
      glowIntensity: 76,
      glowRadius: 14,
      glowSpread: 42,
      dropShadowEnabled: true,
      shadowColor: "#000000",
      shadowAngle: 135,
      shadowDistance: 6,
      shadowBlur: 10,
      shadowOpacity: 80,
      animationStyle: "glow-highlight",
      animationSpeed: 1.0,
      timingOffset: 0,
      syncOffsetMs: 0,
      position: "bottom",
      alignment: "center",
      maxLines: 2
    }
  };

  var activeAbort = null;
  var liveSyncTimer = null;

  function el(id) {
    return document.getElementById(id);
  }

  function setStatus(msg, pct, isError) {
    if (el("statusText")) {
      el("statusText").textContent = msg;
      el("statusText").classList.toggle("is-error", Boolean(isError));
    }
    if (typeof pct === "number" && el("progressFill")) {
      el("progressFill").style.width = Math.max(0, Math.min(100, pct)) + "%";
    }
  }

  function getActiveSeqGeometry() {
    var bridge = window.VoxPremiereBridge;
    var pm = window.VoxPreviewMonitor;
    return {
      fps: (bridge && bridge.state.fps) || 25,
      aspect: (pm && pm.getEffectiveAspect()) || (bridge && bridge.state.aspectCategory) || "16:9"
    };
  }

  function getEffectiveSettings(segId) {
    if (segId && state.clipOverrides[segId]) {
      return Object.assign({}, state.settings, state.clipOverrides[segId]);
    }
    return state.settings;
  }

  function getInspectionFocusId() {
    if (state.selectedSegmentIds.length > 0) return state.selectedSegmentIds[0];
    return null;
  }

  function updateApiBadge() {
    var cfg = window.VoxConfig ? window.VoxConfig.loadConfig() : { geminiApiKey: "" };
    var ok = Boolean(cfg.geminiApiKey && cfg.geminiApiKey.trim());
    var badge = el("apiStatusBadge");
    if (badge) {
      badge.textContent = ok ? "Key Ready" : "Set API Key";
      badge.className = "lg-key-status " + (ok ? "is-ready" : "is-missing");
    }
  }

  function populateModelSelector() {
    var sel = el("modelSelect");
    if (!sel || !window.VoxConfig) return;
    var cfg = window.VoxConfig.loadConfig();
    var models = window.VoxConfig.getAllModels();
    sel.innerHTML = "";
    models.forEach(function (m) {
      var opt = document.createElement("option");
      opt.value = m.id;
      opt.textContent = m.label;
      sel.appendChild(opt);
    });
    sel.value = cfg.model || window.VoxConfig.DEFAULT_MODEL;
  }

  function ensureSelectOption(selectId, value) {
    var sel = el(selectId);
    if (!sel || !value) return;
    for (var i = 0; i < sel.options.length; i++) {
      if (sel.options[i].value === value) return;
    }
    var opt = document.createElement("option");
    opt.value = value;
    opt.textContent = value;
    sel.insertBefore(opt, sel.firstChild);
  }

  function populateLocalPcFonts(announce) {
    if (!window.VoxFontScanner) return;
    var res = window.VoxFontScanner.scanFontDirs(Boolean(announce));
    if (res && res.postScriptMap) {
      Object.assign(state.localFontMap, res.postScriptMap);
    }

    var primarySel = el("fontSelect");
    var engSel = el("englishFontSelect");
    var prevPrimary = state.settings.fontFamily || "FMBasuru";
    var prevEng = state.settings.englishFontFamily || "Segoe UI";

    if (primarySel) {
      primarySel.innerHTML = "";
      (res.families || []).forEach(function (f) {
        var opt = document.createElement("option");
        opt.value = f;
        var alias = window.VoxFmFonts ? window.VoxFmFonts.getDisplayAlias(f) : f;
        opt.textContent = (alias && alias !== f) ? (f + " (" + alias + ")") : f;
        primarySel.appendChild(opt);
      });
      ensureSelectOption("fontSelect", prevPrimary);
      primarySel.value = prevPrimary;
    }

    if (engSel) {
      engSel.innerHTML = "";
      var mergedEng = window.VoxFontScanner.ENGLISH_FONT_DEFAULTS.slice();
      (res.families || []).forEach(function (f) {
        if (!window.VoxFmFonts || !window.VoxFmFonts.isFmLegacyFont(f)) {
          if (mergedEng.indexOf(f) === -1) mergedEng.push(f);
        }
      });
      mergedEng.forEach(function (f) {
        var opt = document.createElement("option");
        opt.value = f;
        opt.textContent = f;
        engSel.appendChild(opt);
      });
      ensureSelectOption("englishFontSelect", prevEng);
      engSel.value = prevEng;
    }

    // Preload top FM fonts for Canvas preview
    (res.entries || []).slice(0, 12).forEach(function (entry) {
      if (entry.isFm) {
        window.VoxFontScanner.ensureLocalFontCss(entry.id, entry.filePath, entry.displayFamily);
      }
    });

    if (el("fontCountLabel")) {
      el("fontCountLabel").textContent = res.count > 0 ? (res.count + " PC fonts") : "FM Ready";
    }
    if (announce) {
      setStatus("Scanned " + (res.count || 0) + " Windows PC fonts (FM PostScript prioritized).", 0, false);
    }
  }

  function updateSelectedClipBannerUI() {
    var banner = el("selectedClipBanner");
    var hintText = el("selectedClipBannerText");
    var applyAllBtn = el("applyAllClipsBtn");
    var clearBtn = el("clearSelectionBtn");
    var applyMainBtn = el("applyTimelineBtn");

    var count = state.selectedSegmentIds.length;
    if (count > 0) {
      var labelNums = state.selectedSegmentIds.map(function (id) {
        var i = state.segments.findIndex(function (s) { return s.id === id; });
        return i >= 0 ? "#" + (i + 1) : id;
      }).join(", ");
      if (banner) {
        banner.classList.remove("is-warning");
        banner.classList.add("is-active");
      }
      if (hintText) {
        hintText.textContent = "Editing Selected Clip(s) In Place: " + labelNums + " (unselected sequence clips untouched)";
      }
      if (clearBtn) clearBtn.classList.remove("hidden");
      if (applyAllBtn) applyAllBtn.classList.remove("hidden");
      if (applyMainBtn) applyMainBtn.textContent = "Update Selected Clip(s) In Place";
    } else if (state.hasTimelineCaptions || state.segments.length > 0) {
      if (banner) {
        banner.classList.add("is-warning");
        banner.classList.remove("is-active");
      }
      if (hintText) {
        hintText.textContent = "Select a clip on the Premiere timeline or click a caption below to edit individually — never overwrites entire sequence.";
      }
      if (clearBtn) clearBtn.classList.add("hidden");
      if (applyAllBtn) applyAllBtn.classList.toggle("hidden", !state.hasTimelineCaptions);
      if (applyMainBtn) applyMainBtn.textContent = "Select Clip(s) to Update";
    }
  }

  function updateFmHintUI() {
    var box = el("fmPrimaryBanner");
    if (!box || !window.VoxFmFonts) return;
    var s = getEffectiveSettings(getInspectionFocusId());
    if (state.language !== "si") {
      box.classList.add("hidden");
      return;
    }
    box.classList.remove("hidden");
    var isFm = window.VoxFmFonts.isFmLegacyFont(s.fontFamily);
    box.textContent = isFm
      ? ("FM Legacy Primary Active (" + s.fontFamily + ") · English tokens locked to " + (s.englishFontFamily || "Segoe UI"))
      : ("Unicode Sinhala (" + s.fontFamily + ") · Switch to FMBasuru for legacy FM typography.");
    box.classList.toggle("is-fm", isFm);
  }

  function syncControlsFromState() {
    var focusId = getInspectionFocusId();
    var s = getEffectiveSettings(focusId);
    var geom = getActiveSeqGeometry();

    ensureSelectOption("fontSelect", s.fontFamily);
    ensureSelectOption("englishFontSelect", s.englishFontFamily || "Segoe UI");

    var map = {
      fontSelect: s.fontFamily,
      englishFontSelect: s.englishFontFamily || "Segoe UI",
      fontSizeRange: s.fontSize,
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
      syncOffsetMsRange: s.syncOffsetMs || 0,
      positionSelect: s.position,
      alignmentSelect: s.alignment,
      maxLinesSelect: String(s.maxLines || 2)
    };

    Object.keys(map).forEach(function (id) {
      var node = el(id);
      if (!node) return;
      if (node.type === "checkbox") node.checked = Boolean(map[id]);
      else node.value = map[id];
    });

    if (el("fontSizeVal")) el("fontSizeVal").textContent = s.fontSize + "px";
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
    if (el("syncOffsetVal") && window.VoxLiquidControls) {
      el("syncOffsetVal").textContent = window.VoxLiquidControls.formatSyncReadout(s.syncOffsetMs || 0, geom.fps);
    }

    if (window.VoxLiquidControls) {
      ["textColorPicker", "highlightColorPicker", "baseTintPicker", "strokeColorPicker", "shadowColorPicker"].forEach(function (cid) {
        var n = el(cid);
        if (n) window.VoxLiquidControls.updateColorSwatchVisual(cid, n.value);
      });
      window.VoxLiquidControls.initAllRangeFills();
    }

    var shadowFields = document.querySelectorAll(".shadow-ctrl");
    for (var i = 0; i < shadowFields.length; i++) {
      shadowFields[i].classList.toggle("is-disabled", !s.dropShadowEnabled);
    }
    updateFmHintUI();
  }

  function renderPresetGrid() {
    var grid = el("presetGrid");
    if (!grid || !window.VoxPresets) return;
    grid.innerHTML = "";
    var focusId = getInspectionFocusId();
    var activePreset = (focusId && state.clipOverrides[focusId] && state.clipOverrides[focusId].presetId) || state.selectedPresetId;
    var fm = window.VoxFmFonts;

    window.VoxPresets.CAPTION_STYLE_PRESETS.forEach(function (preset) {
      var isActive = activePreset === preset.id;
      var card = document.createElement("button");
      card.type = "button";
      card.className = "lg-preset-card" + (isActive ? " is-active" : "");
      card.addEventListener("click", function () { applyPresetStyleOnly(preset.id); });

      var previewStrip = document.createElement("div");
      previewStrip.className = "lg-preset-preview";
      var words = (preset.sampleWordsByLang && preset.sampleWordsByLang[state.language]) || ["Sample", "Caption"];

      words.forEach(function (word, wi) {
        var span = document.createElement("span");
        span.className = "lg-preset-word";
        var isActW = wi === preset.activeWordIndex;
        span.style.color = isActW ? (preset.id === "box-highlight" ? "#FFFFFF" : preset.settings.highlightColor) : preset.settings.textColor;
        if (isActW && preset.id === "box-highlight") {
          span.style.background = preset.settings.highlightColor;
          span.style.padding = "1px 5px";
          span.style.borderRadius = "4px";
        }
        if (isActW && preset.settings.glowIntensity > 45) {
          span.style.textShadow = "0 0 8px " + preset.settings.highlightColor + "AA";
        }
        var runs = fm ? fm.splitMixedScriptRuns(word, state.language, state.autoCodeSwitch) : [{ text: word, isEnglish: false }];
        runs.forEach(function (r) {
          var sub = document.createElement("span");
          sub.textContent = r.text;
          sub.style.fontFamily = r.isEnglish
            ? ('"' + preset.settings.englishFontFamily + '", "Segoe UI", sans-serif')
            : (state.language === "si" ? '"Abhaya Libre", "Noto Sans Sinhala", sans-serif' : '"Noto Sans Tamil", sans-serif');
          span.appendChild(sub);
        });
        previewStrip.appendChild(span);
      });

      var footer = document.createElement("div");
      footer.className = "lg-preset-footer";
      var title = document.createElement("span");
      title.className = "lg-preset-title";
      title.textContent = preset.name;
      var fTag = document.createElement("span");
      fTag.className = "lg-preset-font";
      var pFont = (preset.settings.fontByLang && preset.settings.fontByLang[state.language]) || preset.settings.fontFamily;
      fTag.textContent = state.language === "si" ? pFont : "";
      footer.appendChild(title);
      footer.appendChild(fTag);

      card.appendChild(previewStrip);
      card.appendChild(footer);
      grid.appendChild(card);
    });
  }

  function renderCustomPresetList() {
    var list = el("customPresetList");
    if (!list) return;
    list.innerHTML = "";
    if (!state.customPresets || state.customPresets.length === 0) {
      var empty = document.createElement("div");
      empty.className = "lg-empty-msg";
      empty.style.padding = "6px 4px";
      empty.textContent = "Save your current FM font, glow, and color settings here.";
      list.appendChild(empty);
      return;
    }
    var focusId = getInspectionFocusId();
    var activePreset = (focusId && state.clipOverrides[focusId] && state.clipOverrides[focusId].presetId) || state.selectedPresetId;

    state.customPresets.forEach(function (cp) {
      var row = document.createElement("div");
      row.className = "lg-custom-preset-item" + (activePreset === cp.id ? " is-active" : "");

      var loadBtn = document.createElement("button");
      loadBtn.type = "button";
      loadBtn.className = "lg-custom-preset-name";
      loadBtn.textContent = cp.name;
      loadBtn.addEventListener("click", function () {
        if (state.hasTimelineCaptions && state.selectedSegmentIds.length === 0) {
          setStatus("Select clip(s) first to apply custom preset '" + cp.name + "' individually.", 0, true);
          return;
        }
        if (state.selectedSegmentIds.length > 0) {
          state.selectedSegmentIds.forEach(function (id) {
            state.clipOverrides[id] = Object.assign({}, cp.settings, { presetId: cp.id });
          });
          syncControlsFromState();
          renderPresetGrid();
          renderCustomPresetList();
          renderTranscriptList();
          if (window.VoxPreviewMonitor) window.VoxPreviewMonitor.renderFrameAt(undefined);
          pushInPlaceUpdateForClips(state.selectedSegmentIds.slice());
        } else {
          state.selectedPresetId = cp.id;
          state.settings = Object.assign({}, state.settings, cp.settings);
          syncControlsFromState();
          renderPresetGrid();
          renderCustomPresetList();
          if (window.VoxPreviewMonitor) window.VoxPreviewMonitor.renderFrameAt(undefined);
        }
      });

      var delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "lg-icon-btn";
      delBtn.textContent = "×";
      delBtn.addEventListener("click", function () {
        state.customPresets = state.customPresets.filter(function (item) { return item.id !== cp.id; });
        if (window.VoxConfig) window.VoxConfig.saveConfig({ customPresets: state.customPresets });
        renderCustomPresetList();
      });

      row.appendChild(loadBtn);
      row.appendChild(delBtn);
      list.appendChild(row);
    });
  }

  function renderTranscriptList() {
    if (el("segmentCountBadge")) {
      el("segmentCountBadge").textContent = state.segments.length + " clip(s)";
    }
    if (!window.VoxTranscriptEditor) return;
    var geom = getActiveSeqGeometry();
    window.VoxTranscriptEditor.render({
      segments: state.segments,
      selectedSegmentIds: state.selectedSegmentIds,
      clipOverrides: state.clipOverrides,
      language: state.language,
      fps: geom.fps,
      cleanFillers: state.cleanFillers,
      autoCodeSwitch: state.autoCodeSwitch,
      onToggleSelect: function (segId, multi) {
        var idx = state.selectedSegmentIds.indexOf(segId);
        if (multi) {
          if (idx >= 0) state.selectedSegmentIds.splice(idx, 1);
          else state.selectedSegmentIds.push(segId);
        } else {
          state.selectedSegmentIds = (idx >= 0 && state.selectedSegmentIds.length === 1) ? [] : [segId];
        }
        updateSelectedClipBannerUI();
        syncControlsFromState();
        renderPresetGrid();
        renderTranscriptList();
        if (state.selectedSegmentIds.length > 0 && window.VoxPreviewMonitor) {
          var seg = state.segments.find(function (s) { return s.id === state.selectedSegmentIds[0]; });
          if (seg) window.VoxPreviewMonitor.jumpToTime(seg.start + 0.05);
        }
      },
      onUpdateSegmentTiming: function (segId, startSec, endSec) {
        var seg = state.segments.find(function (s) { return s.id === segId; });
        if (!seg) return;
        seg.start = startSec;
        seg.end = endSec;
        seg.words = window.VoxPacingEngine
          ? window.VoxPacingEngine.buildWordTimingsForSegment({ text: seg.text, start: startSec, end: endSec }, state.cleanFillers, state.language, geom.fps)
          : [];
        if (window.VoxPacingEngine) {
          state.segments = window.VoxPacingEngine.assignMultiTrackLayers(state.segments);
        }
        renderTranscriptList();
        if (window.VoxPreviewMonitor) window.VoxPreviewMonitor.renderFrameAt(startSec + 0.05);
        pushInPlaceUpdateForClips([segId]);
      },
      onUpdateSegmentText: function (segId, nextText) {
        var seg = state.segments.find(function (s) { return s.id === segId; });
        if (!seg) return;
        seg.text = nextText;
        seg.words = window.VoxPacingEngine
          ? window.VoxPacingEngine.buildWordTimingsForSegment({ text: nextText, start: seg.start, end: seg.end }, state.cleanFillers, state.language, geom.fps)
          : [];
        if (window.VoxPreviewMonitor) window.VoxPreviewMonitor.renderFrameAt(seg.start + 0.05);
        scheduleSelectedClipLiveUpdate([segId], 240);
      },
      onUpdateSingleWord: function (segId, wordIndex, nextWord) {
        var seg = state.segments.find(function (s) { return s.id === segId; });
        if (!seg) return;
        var words = window.VoxPacingEngine
          ? window.VoxPacingEngine.buildWordTimingsForSegment(seg, state.cleanFillers, state.language, geom.fps)
          : (seg.words || []);
        if (words[wordIndex]) {
          words[wordIndex].word = String(nextWord || "").trim() || words[wordIndex].word;
          seg.words = words;
          seg.text = words.map(function (w) { return w.word; }).join(" ");
        }
        renderTranscriptList();
        if (window.VoxPreviewMonitor) window.VoxPreviewMonitor.renderFrameAt((words[wordIndex] && words[wordIndex].start) || seg.start);
        pushInPlaceUpdateForClips([segId]);
      },
      onDeleteSegment: function (segId) {
        state.segments = state.segments.filter(function (s) { return s.id !== segId; });
        state.selectedSegmentIds = state.selectedSegmentIds.filter(function (id) { return id !== segId; });
        delete state.clipOverrides[segId];
        renderTranscriptList();
        updateSelectedClipBannerUI();
      }
    });
  }

  /**
   * Pushes in-place PNG + keyframe updates ONLY for explicitly specified segment IDs.
   * Never touches unselected sequence clips.
   */
  function pushInPlaceUpdateForClips(targetIds) {
    if (!targetIds || targetIds.length === 0) return;
    if (!state.hasTimelineCaptions || !window.VoxCaptionRenderer || !window.VoxPremiereBridge) return;
    if (!window.__adobe_cep__) return;

    var geom = getActiveSeqGeometry();
    var updates = window.VoxCaptionRenderer.renderClipsForSegments({
      segments: state.segments,
      targetSegmentIds: targetIds,
      settings: state.settings,
      clipOverrides: state.clipOverrides,
      language: state.language,
      presetId: state.selectedPresetId,
      fps: geom.fps,
      aspectCategory: geom.aspect,
      cleanFillers: state.cleanFillers,
      autoCodeSwitch: state.autoCodeSwitch,
      localFontMap: state.localFontMap,
      existingManifest: state.renderedManifest
    });

    if (updates.length === 0) return;
    window.VoxPremiereBridge.updateSelectedClipsInPlace(updates, function (res) {
      if (res && res.ok) {
        updates.forEach(function (u) {
          var idx = state.renderedManifest.findIndex(function (m) { return m.id === u.id; });
          if (idx >= 0) state.renderedManifest[idx] = u;
          else state.renderedManifest.push(u);
        });
        setStatus("Updated " + res.updatedCount + " selected clip frame(s) directly in place.", 100, false);
      } else if (res && res.error) {
        setStatus("In-place clip update: " + res.error, 0, true);
      }
    });
  }

  function scheduleSelectedClipLiveUpdate(targetIds, delayMs) {
    if (liveSyncTimer) window.clearTimeout(liveSyncTimer);
    liveSyncTimer = window.setTimeout(function () {
      liveSyncTimer = null;
      pushInPlaceUpdateForClips(targetIds);
    }, delayMs || 180);
  }

  /**
   * Style mutations NEVER regenerate words and NEVER overwrite unselected timeline clips.
   */
  function handleStyleMutation(key, val) {
    if (state.hasTimelineCaptions && state.selectedSegmentIds.length === 0) {
      setStatus("Select a clip on the Premiere timeline or caption list first to apply style edits individually.", 0, true);
      updateSelectedClipBannerUI();
      syncControlsFromState();
      return;
    }

    if (state.selectedSegmentIds.length > 0) {
      state.selectedSegmentIds.forEach(function (id) {
        if (!state.clipOverrides[id]) state.clipOverrides[id] = Object.assign({}, state.settings);
        state.clipOverrides[id][key] = val;
      });
      renderTranscriptList();
      if (window.VoxPreviewMonitor) window.VoxPreviewMonitor.renderFrameAt(undefined);
      updateFmHintUI();
      scheduleSelectedClipLiveUpdate(state.selectedSegmentIds.slice(), 140);
      return;
    }

    // Pre-generation default configuration
    state.settings[key] = val;
    if (key === "fontFamily" && window.VoxConfig) {
      state.fontByLang[state.language] = val;
      window.VoxConfig.saveConfig({ defaultFont: val, defaultFontByLang: state.fontByLang });
    } else if (key === "englishFontFamily" && window.VoxConfig) {
      window.VoxConfig.saveConfig({ defaultEnglishFont: val });
    }
    updateFmHintUI();
    if (window.VoxPreviewMonitor) window.VoxPreviewMonitor.renderFrameAt(undefined);
  }

  function applyPresetStyleOnly(presetId) {
    var preset = window.VoxPresets && window.VoxPresets.CAPTION_STYLE_PRESETS.find(function (p) { return p.id === presetId; });
    if (!preset) return;
    if (state.hasTimelineCaptions && state.selectedSegmentIds.length === 0) {
      setStatus("Select one or more clips on the timeline/list to apply '" + preset.name + "' without overwriting the whole sequence.", 0, true);
      return;
    }

    var langFont = (preset.settings.fontByLang && preset.settings.fontByLang[state.language]) || preset.settings.fontFamily;
    if (state.selectedSegmentIds.length > 0) {
      state.selectedSegmentIds.forEach(function (id) {
        state.clipOverrides[id] = Object.assign({}, preset.settings, {
          fontFamily: langFont,
          presetId: preset.id,
          timingOffset: state.clipOverrides[id] ? state.clipOverrides[id].timingOffset : state.settings.timingOffset,
          syncOffsetMs: state.clipOverrides[id] ? state.clipOverrides[id].syncOffsetMs : state.settings.syncOffsetMs
        });
      });
      syncControlsFromState();
      renderPresetGrid();
      renderTranscriptList();
      if (window.VoxPreviewMonitor) window.VoxPreviewMonitor.renderFrameAt(undefined);
      pushInPlaceUpdateForClips(state.selectedSegmentIds.slice());
      setStatus("Applied preset '" + preset.name + "' to " + state.selectedSegmentIds.length + " selected clip(s) in place.", 0, false);
      return;
    }

    state.selectedPresetId = preset.id;
    state.fontByLang[state.language] = langFont;
    state.settings = Object.assign({}, preset.settings, {
      fontFamily: langFont,
      timingOffset: state.settings.timingOffset,
      syncOffsetMs: state.settings.syncOffsetMs
    });
    syncControlsFromState();
    renderPresetGrid();
    if (window.VoxPreviewMonitor) window.VoxPreviewMonitor.renderFrameAt(undefined);
    setStatus("Preset '" + preset.name + "' ready (" + langFont + " + " + preset.settings.englishFontFamily + ").", 0, false);
  }

  function applyCurrentStyleToAllClipsExplicit() {
    if (state.segments.length === 0) return;
    var allIds = state.segments.map(function (s) { return s.id; });
    allIds.forEach(function (id) {
      state.clipOverrides[id] = Object.assign({}, state.settings, { presetId: state.selectedPresetId });
    });
    renderTranscriptList();
    if (window.VoxPreviewMonitor) window.VoxPreviewMonitor.renderFrameAt(undefined);
    pushInPlaceUpdateForClips(allIds);
    setStatus("Explicitly applied current style to all " + allIds.length + " clip(s).", 100, false);
  }

  function switchLanguage(lang) {
    state.language = (lang === "en" || lang === "ta") ? lang : "si";
    if (el("langSinhalaBtn")) el("langSinhalaBtn").classList.toggle("active", state.language === "si");
    if (el("langEnglishBtn")) el("langEnglishBtn").classList.toggle("active", state.language === "en");
    if (el("langTamilBtn")) el("langTamilBtn").classList.toggle("active", state.language === "ta");

    var defaultFont = (state.fontByLang && state.fontByLang[state.language]) ||
      (state.language === "si" ? "FMBasuru" : (state.language === "ta" ? "Noto Sans Tamil" : "Segoe UI"));
    state.settings.fontFamily = defaultFont;
    if (el("generateBtn")) {
      el("generateBtn").textContent = (LANG_META[state.language] && LANG_META[state.language].generateBtn) || "Generate Captions";
    }
    if (!state.hasTimelineCaptions && window.VoxPresets && window.VoxPacingEngine) {
      var sample = window.VoxPresets.SAMPLE_SEGMENTS_BY_LANG[state.language] || [];
      var geom = getActiveSeqGeometry();
      state.rawSegments = sample;
      state.segments = window.VoxPacingEngine.paceCaptionSegments(sample, {
        language: state.language,
        cleanFillers: state.cleanFillers,
        aspectCategory: geom.aspect,
        maxLines: state.settings.maxLines,
        pacingMode: state.pacingMode,
        fps: geom.fps
      });
      state.selectedSegmentIds = [];
      state.clipOverrides = {};
    }
    syncControlsFromState();
    renderPresetGrid();
    renderTranscriptList();
    updateSelectedClipBannerUI();
    if (window.VoxPreviewMonitor) window.VoxPreviewMonitor.renderFrameAt(0.4);
  }

  function formatFpsDisplay(fps) {
    var val = Number(fps) > 0 ? Number(fps) : 25;
    if (Math.abs(val - 23.976) < 0.01) return "23.976";
    if (Math.abs(val - 29.97) < 0.01) return "29.97";
    if (Math.abs(val - 59.94) < 0.01) return "59.94";
    return Math.abs(val - Math.round(val)) < 0.01 ? String(Math.round(val)) : val.toFixed(2);
  }

  function inspectPremiereBridge(announce) {
    var bridge = window.VoxPremiereBridge;
    if (!bridge) return;
    bridge.getSequenceDisplayInfo(function (info) {
      if (info && info.ok && window.VoxPreviewMonitor) {
        window.VoxPreviewMonitor.setSequenceGeometry({
          width: info.frameWidth,
          height: info.frameHeight,
          aspect: info.aspectCategory,
          fps: info.fps
        });
      }
      bridge.getSequenceContext(state.sourceMode, function (ctx) {
        var box = el("premiereTargetText");
        if (ctx && ctx.offline) {
          if (box) box.textContent = "Preview Mode — open inside Premiere Pro to bind live timeline.";
          return;
        }
        if (!ctx || !ctx.ok) {
          if (box) box.textContent = (ctx && ctx.error) || "No active sequence selected.";
          if (announce && ctx && ctx.error) setStatus(ctx.error, 0, true);
          return;
        }
        var summary = ctx.sequenceName + " · " + ctx.aspectCategory + " @ " + (ctx.displayFps || formatFpsDisplay(ctx.fps)) + "fps";
        if (ctx.mode === "selected_clips") summary += " · " + ctx.selectedCount + " clip(s)";
        else if (ctx.mode === "in_out_range") summary += " · In-Out " + Number(ctx.rangeInSeconds).toFixed(1) + "s–" + Number(ctx.rangeOutSeconds).toFixed(1) + "s";
        if (box) box.textContent = summary;
        if (announce) setStatus("Premiere synced: " + summary, 0, false);
      });
    });
  }

  function syncPremiereClipSelection() {
    var bridge = window.VoxPremiereBridge;
    if (!bridge || !window.__adobe_cep__) return;
    bridge.getSelectedCaptionClips(function (res) {
      if (!res || !res.ok || !Array.isArray(res.clips)) return;
      var matchedIds = [];
      res.clips.forEach(function (c) {
        if (c.segmentId && state.segments.some(function (s) { return s.id === c.segmentId; })) {
          if (matchedIds.indexOf(c.segmentId) === -1) matchedIds.push(c.segmentId);
        } else {
          var mid = ((Number(c.startSeconds) || 0) + (Number(c.endSeconds) || 0)) / 2;
          var byTime = state.segments.find(function (s) { return mid >= s.start - 0.12 && mid <= s.end + 0.12; });
          if (byTime && matchedIds.indexOf(byTime.id) === -1) matchedIds.push(byTime.id);
        }
      });
      if (matchedIds.length > 0) {
        state.selectedSegmentIds = matchedIds;
        updateSelectedClipBannerUI();
        syncControlsFromState();
        renderPresetGrid();
        renderTranscriptList();
        if (window.VoxPreviewMonitor) {
          var firstSeg = state.segments.find(function (s) { return s.id === matchedIds[0]; });
          if (firstSeg) window.VoxPreviewMonitor.jumpToTime(firstSeg.start + 0.05);
        }
      }
    });
  }

  /**
   * Full Speech Generation — ONLY runs when Generate button is explicitly clicked.
   */
  async function runExplicitGeneration() {
    var cfg = window.VoxConfig ? window.VoxConfig.loadConfig() : { geminiApiKey: "" };
    if (!cfg.geminiApiKey || !cfg.geminiApiKey.trim()) {
      setStatus("Missing Gemini API key. Click 'Set API Key' first.", 0, true);
      if (el("apiKeyModal")) el("apiKeyModal").classList.remove("hidden");
      return;
    }

    var extractor = window.VoxAudioExtractor;
    var transcriber = window.VoxGeminiTranscriber;
    var bridge = window.VoxPremiereBridge;
    var renderer = window.VoxCaptionRenderer;
    var pacing = window.VoxPacingEngine;
    if (!extractor || !transcriber || !bridge) return;

    var selectedModel = el("modelSelect") ? el("modelSelect").value : cfg.model;
    var geom = getActiveSeqGeometry();

    function extractAndTranscribeQueue(queue) {
      var cleanupQueue = [];
      activeAbort = new AbortController();
      el("generateBtn").disabled = true;
      el("cancelBtn").disabled = false;

      (async function () {
        try {
          var allRaw = [];
          var frameStep = 1 / (geom.fps > 0 ? geom.fps : 25);

          for (var i = 0; i < queue.length; i++) {
            var item = queue[i];
            var speedRatio = Number(item.speedRatio) > 0 ? Number(item.speedRatio) : 1;
            setStatus("Extracting 16kHz PCM audio (" + (i + 1) + "/" + queue.length + "): " + item.label, 18 + Math.round((i / queue.length) * 28), false);
            var exRes = await extractor.extractAudioOnly({
              mediaPath: item.mediaPath,
              startSec: item.startSec,
              durationSec: item.durationSec,
              extensionRoot: bridge.getExtensionRoot(),
              signal: activeAbort.signal
            });
            cleanupQueue.push(exRes.cleanup);

            var chunks = typeof extractor.splitWavIntoSyncChunks === "function"
              ? extractor.splitWavIntoSyncChunks(exRes.audioFilePath, 20)
              : [{
                  audioFilePath: exRes.audioFilePath,
                  mimeType: exRes.mimeType,
                  windowStartSec: 0,
                  windowDurationSec: exRes.durationSec || item.durationSec || 0,
                  cleanup: function () {}
                }];
            chunks.forEach(function (ch) {
              if (ch && typeof ch.cleanup === "function") cleanupQueue.push(ch.cleanup);
            });

            for (var ci = 0; ci < chunks.length; ci++) {
              var ch = chunks[ci];
              var chunkWinDur = Number(ch.windowDurationSec) > 0
                ? Number(ch.windowDurationSec)
                : (Number(exRes.durationSec) || Number(item.durationSec) || 0);
              var pct = 46 + Math.round((((i + (ci + 0.5) / chunks.length) / queue.length)) * 38);
              setStatus(
                "Syncing speech timestamps (" + selectedModel + (chunks.length > 1 ? (" · Part " + (ci + 1) + "/" + chunks.length) : "") + ")...",
                pct,
                false
              );

              var trRes = await transcriber.transcribeAudioFile({
                audioFilePath: ch.audioFilePath,
                mimeType: ch.mimeType || exRes.mimeType,
                apiKey: cfg.geminiApiKey,
                model: selectedModel,
                language: state.language,
                cleanFillers: state.cleanFillers,
                autoCodeSwitch: state.autoCodeSwitch,
                fps: geom.fps,
                aspectCategory: geom.aspect,
                maxLines: state.settings.maxLines,
                pacingMode: state.pacingMode,
                windowDurationSec: chunkWinDur,
                windowStartSec: Number(ch.windowStartSec) || 0,
                clipDurationSec: chunkWinDur,
                signal: activeAbort.signal
              });

              var timelineBase = (Number(item.timelineOffsetSec) || 0) + ((Number(ch.windowStartSec) || 0) / speedRatio);
              (trRes.rawSegments || []).forEach(function (rs, idx) {
                var segStart = Math.max(0, timelineBase + (Number(rs.start) || 0) / speedRatio);
                var segEnd = Math.max(segStart + frameStep, timelineBase + (Number(rs.end) || 0) / speedRatio);
                allRaw.push({
                  id: "raw-" + (allRaw.length + idx + 1),
                  start: Number(segStart.toFixed(6)),
                  end: Number(segEnd.toFixed(6)),
                  speaker: rs.speaker || "",
                  text: rs.text,
                  words: (rs.words || []).map(function (w) {
                    var ws = Math.max(0, timelineBase + (Number(w.start) || 0) / speedRatio);
                    var we = Math.max(ws + frameStep, timelineBase + (Number(w.end) || 0) / speedRatio);
                    return {
                      word: w.word,
                      start: Number(ws.toFixed(6)),
                      end: Number(we.toFixed(6))
                    };
                  })
                });
              });
            }
          }

          allRaw.sort(function (a, b) { return a.start - b.start; });
          state.rawSegments = allRaw;
          state.segments = pacing.paceCaptionSegments(allRaw, {
            language: state.language,
            cleanFillers: state.cleanFillers,
            aspectCategory: geom.aspect,
            maxLines: state.settings.maxLines,
            pacingMode: state.pacingMode,
            fps: geom.fps
          });
          state.selectedSegmentIds = [];
          state.clipOverrides = {};
          state.hasTimelineCaptions = Boolean(window.__adobe_cep__);

          renderTranscriptList();
          updateSelectedClipBannerUI();
          if (window.VoxPreviewMonitor) {
            window.VoxPreviewMonitor.renderFrameAt(state.segments.length > 0 ? state.segments[0].start : 0);
          }

          if (window.__adobe_cep__ && renderer) {
            setStatus("Rendering crisp PNG captions & placing on timeline tracks...", 90, false);
            var clips = renderer.renderClipsForSegments({
              segments: state.segments,
              targetSegmentIds: state.segments.map(function (s) { return s.id; }),
              settings: state.settings,
              clipOverrides: {},
              language: state.language,
              presetId: state.selectedPresetId,
              fps: geom.fps,
              aspectCategory: geom.aspect,
              cleanFillers: state.cleanFillers,
              autoCodeSwitch: state.autoCodeSwitch,
              localFontMap: state.localFontMap,
              existingManifest: []
            });
            state.renderedManifest = clips;
            bridge.syncAnimatedCaptions(clips, function (syncRes) {
              if (syncRes && syncRes.ok) {
                var dualNote = syncRes.usedDualTracks ? (" · Multi-track (" + syncRes.baseTrackName + " + " + syncRes.upperTrackName + ")") : (" on " + syncRes.baseTrackName);
                setStatus("Placed " + syncRes.placedCount + " caption frames" + dualNote + ". Click any clip to edit individually.", 100, false);
              } else {
                setStatus((syncRes && syncRes.error) || "Timeline sync failed.", 0, true);
              }
            });
          } else {
            setStatus("Generated " + state.segments.length + " adaptive caption phrases.", 100, false);
          }
        } catch (err) {
          setStatus((err && err.message) || "Generation failed.", 0, true);
        } finally {
          cleanupQueue.forEach(function (fn) { try { if (typeof fn === "function") fn(); } catch (e) {} });
          el("generateBtn").disabled = false;
          el("cancelBtn").disabled = true;
          activeAbort = null;
        }
      })();
    }

    if (state.sourceMode === "local_file") {
      if (!state.localMediaPath) {
        setStatus("Choose a local video or audio file first.", 0, true);
        return;
      }
      var startVal = Math.max(0, parseFloat(el("localStartSecInput") ? el("localStartSecInput").value : 0) || 0);
      var durVal = Math.max(0, parseFloat(el("localDurSecInput") ? el("localDurSecInput").value : 0) || 0);
      extractAndTranscribeQueue([{ label: state.localMediaName || "Local File", mediaPath: state.localMediaPath, startSec: startVal, durationSec: durVal, timelineOffsetSec: 0, speedRatio: 1 }]);
      return;
    }

    setStatus("Reading Premiere Pro sequence & source clips...", 10, false);
    bridge.getSequenceContext(state.sourceMode, function (ctx) {
      if (!ctx || !ctx.ok) {
        setStatus((ctx && ctx.error) || "Could not read sequence.", 0, true);
        return;
      }
      var queue = [];
      if (ctx.mode === "selected_clips") {
        (ctx.selectedClips || []).forEach(function (c) {
          queue.push({
            label: c.clipName || "Clip",
            mediaPath: c.mediaPath,
            startSec: Number(c.extractStartSeconds) || 0,
            durationSec: Math.max(0.25, Number(c.extractDurationSeconds) || 5),
            timelineOffsetSec: Number(c.timelineStartSeconds) || 0,
            speedRatio: Number(c.speedRatio) > 0 ? Number(c.speedRatio) : 1
          });
        });
      } else {
        (ctx.audioSegments || []).forEach(function (seg) {
          queue.push({
            label: seg.clipName || "Audio Segment",
            mediaPath: seg.mediaPath,
            startSec: Number(seg.extractStartSeconds) || 0,
            durationSec: Math.max(0.25, Number(seg.extractDurationSeconds) || 5),
            timelineOffsetSec: Number(seg.timelineStartSeconds) || 0,
            speedRatio: Number(seg.speedRatio) > 0 ? Number(seg.speedRatio) : 1
          });
        });
      }
      if (queue.length === 0) {
        setStatus("No audio clips found in selected range.", 0, true);
        return;
      }
      extractAndTranscribeQueue(queue);
    });
  }

  function switchSourceMode(nextMode) {
    state.sourceMode = nextMode;
    el("sourceSelectedBtn").classList.toggle("active", nextMode === "selected_clips");
    el("sourceSequenceBtn").classList.toggle("active", nextMode === "selected_sequence");
    el("sourceInOutBtn").classList.toggle("active", nextMode === "in_out_range");
    if (el("sourceLocalFileBtn")) el("sourceLocalFileBtn").classList.toggle("active", nextMode === "local_file");
    if (el("localFilePanel")) el("localFilePanel").classList.toggle("hidden", nextMode !== "local_file");
    inspectPremiereBridge(true);
  }

  function bindStyleInput(id, key, parser, labelId, suffix) {
    var node = el(id);
    if (!node) return;
    var evt = (node.tagName === "SELECT" || node.type === "checkbox") ? "change" : "input";
    node.addEventListener(evt, function () {
      var val = node.type === "checkbox" ? node.checked : parser(node.value);
      if (labelId && el(labelId)) {
        if (key === "syncOffsetMs" && window.VoxLiquidControls) {
          el(labelId).textContent = window.VoxLiquidControls.formatSyncReadout(val, getActiveSeqGeometry().fps);
        } else if (key === "animationSpeed") {
          el(labelId).textContent = Number(val).toFixed(2) + "x";
        } else {
          el(labelId).textContent = String(val) + (suffix || "");
        }
      }
      handleStyleMutation(key, val);
    });
  }

  function init() {
    var cfg = window.VoxConfig ? window.VoxConfig.loadConfig() : {};
    if (cfg.defaultFontByLang) state.fontByLang = Object.assign(state.fontByLang, cfg.defaultFontByLang);
    if (cfg.defaultEnglishFont) state.settings.englishFontFamily = cfg.defaultEnglishFont;
    if (cfg.defaultLanguage && LANG_META[cfg.defaultLanguage]) state.language = cfg.defaultLanguage;
    if (typeof cfg.autoCodeSwitch === "boolean") state.autoCodeSwitch = cfg.autoCodeSwitch;
    state.customPresets = Array.isArray(cfg.customPresets) ? cfg.customPresets : [];

    var normalizedPrimary = window.VoxFmFonts
      ? window.VoxFmFonts.normalizePrimaryFontForLang((state.fontByLang && state.fontByLang[state.language]) || cfg.defaultFont, state.language)
      : "FMBasuru";
    state.settings.fontFamily = normalizedPrimary;

    if (window.VoxLiquidControls) {
      window.VoxLiquidControls.initAccordions();
      ["textColorPicker", "highlightColorPicker", "baseTintPicker", "strokeColorPicker", "shadowColorPicker"].forEach(function (cid) {
        var key = cid.replace("Picker", "");
        if (cid === "baseTintPicker") key = "baseTintColor";
        window.VoxLiquidControls.bindColorSwatch(cid, function (hex) {
          handleStyleMutation(key, hex);
        });
      });
    }

    populateModelSelector();
    populateLocalPcFonts(false);
    updateApiBadge();

    if (window.VoxPreviewMonitor) {
      window.VoxPreviewMonitor.init({
        initialEnabled: cfg.previewEnabled !== false,
        getState: function () { return state; },
        onToggleEnabled: function (on) {
          if (window.VoxConfig) window.VoxConfig.saveConfig({ previewEnabled: on });
        }
      });
    }

    switchLanguage(state.language);

    // Language & Source Tabs
    el("langSinhalaBtn").addEventListener("click", function () { switchLanguage("si"); });
    el("langEnglishBtn").addEventListener("click", function () { switchLanguage("en"); });
    el("langTamilBtn").addEventListener("click", function () { switchLanguage("ta"); });

    el("sourceSelectedBtn").addEventListener("click", function () { switchSourceMode("selected_clips"); });
    el("sourceSequenceBtn").addEventListener("click", function () { switchSourceMode("selected_sequence"); });
    el("sourceInOutBtn").addEventListener("click", function () { switchSourceMode("in_out_range"); });
    if (el("sourceLocalFileBtn")) el("sourceLocalFileBtn").addEventListener("click", function () { switchSourceMode("local_file"); });

    if (el("pacingSelect")) {
      el("pacingSelect").addEventListener("change", function (e) {
        state.pacingMode = e.target.value;
      });
    }
    if (el("autoCodeSwitchBtn")) {
      el("autoCodeSwitchBtn").classList.toggle("is-on", state.autoCodeSwitch);
      el("autoCodeSwitchBtn").addEventListener("click", function () {
        state.autoCodeSwitch = !state.autoCodeSwitch;
        el("autoCodeSwitchBtn").classList.toggle("is-on", state.autoCodeSwitch);
        el("autoCodeSwitchBtn").textContent = state.autoCodeSwitch ? "Auto Code-Switch: ON" : "Auto Code-Switch: OFF";
        if (window.VoxConfig) window.VoxConfig.saveConfig({ autoCodeSwitch: state.autoCodeSwitch });
        renderPresetGrid();
        renderTranscriptList();
        if (window.VoxPreviewMonitor) window.VoxPreviewMonitor.renderFrameAt(undefined);
      });
    }

    el("generateBtn").addEventListener("click", runExplicitGeneration);
    el("cancelBtn").addEventListener("click", function () { if (activeAbort) activeAbort.abort(); });

    if (el("scanFontsBtn")) el("scanFontsBtn").addEventListener("click", function () { populateLocalPcFonts(true); });
    if (el("browseFontFileBtn")) {
      el("browseFontFileBtn").addEventListener("click", function () {
        if (window.cep && window.cep.fs && typeof window.cep.fs.showOpenDialogEx === "function" && window.VoxFontScanner) {
          var dlg = window.cep.fs.showOpenDialogEx(false, false, "Select Font (.ttf / .otf)", "", ["ttf", "otf", "ttc"]);
          if (dlg && dlg.err === 0 && dlg.data && dlg.data[0]) {
            var meta = window.VoxFontScanner.inspectFontFile(dlg.data[0]);
            if (meta && meta.family) {
              state.localFontMap[meta.family] = meta.filePath;
              ensureSelectOption("fontSelect", meta.family);
              if (el("fontSelect")) el("fontSelect").value = meta.family;
              handleStyleMutation("fontFamily", meta.family);
              setStatus("Loaded font: " + meta.family + " (PostScript: " + meta.postScriptName + ")", 0, false);
            }
          }
        } else if (el("fontFileBrowserFallback")) {
          el("fontFileBrowserFallback").click();
        }
      });
    }
    if (el("fontFileBrowserFallback")) {
      el("fontFileBrowserFallback").addEventListener("change", function (e) {
        var file = e.target.files && e.target.files[0];
        if (!file) return;
        var rawFamily = file.name.replace(/\.(ttf|otf|ttc|woff|woff2)$/i, "");
        var fam = (window.VoxFmFonts && window.VoxFmFonts.isFmLegacyFont(rawFamily))
          ? window.VoxFmFonts.toPostScriptName(rawFamily)
          : rawFamily;
        if (typeof FontFace === "function" && typeof file.arrayBuffer === "function") {
          file.arrayBuffer().then(function (buf) {
            var face = new FontFace(fam, buf);
            return face.load().then(function () { document.fonts.add(face); });
          }).then(function () {
            state.localFontMap[fam] = fam;
            ensureSelectOption("fontSelect", fam);
            if (el("fontSelect")) el("fontSelect").value = fam;
            handleStyleMutation("fontFamily", fam);
            setStatus("Loaded local font: " + fam, 0, false);
          })["catch"](function () {});
        }
        e.target.value = "";
      });
    }

    if (el("applyCustomFontBtn")) {
      el("applyCustomFontBtn").addEventListener("click", function () {
        var val = (el("customFontInput") ? el("customFontInput").value : "").trim();
        if (!val) return;
        var canonical = (window.VoxFmFonts && state.language === "si" && window.VoxFmFonts.isFmLegacyFont(val))
          ? window.VoxFmFonts.toPostScriptName(val)
          : val;
        ensureSelectOption("fontSelect", canonical);
        if (el("fontSelect")) el("fontSelect").value = canonical;
        handleStyleMutation("fontFamily", canonical);
      });
    }
    if (el("applyCustomEnglishFontBtn")) {
      el("applyCustomEnglishFontBtn").addEventListener("click", function () {
        var val = (el("customEnglishFontInput") ? el("customEnglishFontInput").value : "").trim();
        if (!val) return;
        ensureSelectOption("englishFontSelect", val);
        if (el("englishFontSelect")) el("englishFontSelect").value = val;
        handleStyleMutation("englishFontFamily", val);
      });
    }

    if (el("clearSelectionBtn")) {
      el("clearSelectionBtn").addEventListener("click", function () {
        state.selectedSegmentIds = [];
        updateSelectedClipBannerUI();
        syncControlsFromState();
        renderPresetGrid();
        renderTranscriptList();
      });
    }
    if (el("applyAllClipsBtn")) {
      el("applyAllClipsBtn").addEventListener("click", applyCurrentStyleToAllClipsExplicit);
    }
    if (el("applyTimelineBtn")) {
      el("applyTimelineBtn").addEventListener("click", function () {
        if (state.selectedSegmentIds.length === 0) {
          setStatus("Select a clip in Premiere Pro or click a caption below to update it in place.", 0, true);
          return;
        }
        pushInPlaceUpdateForClips(state.selectedSegmentIds.slice());
      });
    }
    if (el("clearTimelineBtn") && window.VoxPremiereBridge) {
      el("clearTimelineBtn").addEventListener("click", function () {
        window.VoxPremiereBridge.clearAnimatedCaptions(function (res) {
          if (res && res.ok) {
            state.hasTimelineCaptions = false;
            state.renderedManifest = [];
            updateSelectedClipBannerUI();
            setStatus("Cleared VoXSinhala caption clips from timeline.", 0, false);
          }
        });
      });
    }

    // Bind style inputs cleanly
    bindStyleInput("fontSelect", "fontFamily", String);
    bindStyleInput("englishFontSelect", "englishFontFamily", String);
    bindStyleInput("fontSizeRange", "fontSize", Number, "fontSizeVal", "px");
    bindStyleInput("baseTintOpacityRange", "baseTintOpacity", Number, "baseTintOpacityVal", "%");
    bindStyleInput("strokeWidthRange", "strokeWidth", Number, "strokeWidthVal", "px");
    bindStyleInput("glowIntensityRange", "glowIntensity", Number, "glowIntensityVal", "%");
    bindStyleInput("glowRadiusRange", "glowRadius", Number, "glowRadiusVal", "px");
    bindStyleInput("glowSpreadRange", "glowSpread", Number, "glowSpreadVal", "%");
    bindStyleInput("dropShadowToggle", "dropShadowEnabled", Boolean);
    bindStyleInput("shadowAngleRange", "shadowAngle", Number, "shadowAngleVal", "°");
    bindStyleInput("shadowDistanceRange", "shadowDistance", Number, "shadowDistanceVal", "px");
    bindStyleInput("shadowBlurRange", "shadowBlur", Number, "shadowBlurVal", "px");
    bindStyleInput("shadowOpacityRange", "shadowOpacity", Number, "shadowOpacityVal", "%");
    bindStyleInput("animationStyleSelect", "animationStyle", String);
    bindStyleInput("animationSpeedRange", "animationSpeed", Number, "animationSpeedVal", "x");
    bindStyleInput("syncOffsetMsRange", "syncOffsetMs", Number, "syncOffsetVal", "");
    bindStyleInput("positionSelect", "position", String);
    bindStyleInput("alignmentSelect", "alignment", String);
    bindStyleInput("maxLinesSelect", "maxLines", Number);

    // Key & Model Actions
    if (el("changeKeyBtn")) {
      el("changeKeyBtn").addEventListener("click", function () {
        var latest = window.VoxConfig ? window.VoxConfig.loadConfig() : {};
        if (el("apiKeyInput")) el("apiKeyInput").value = latest.geminiApiKey || "";
        if (el("apiKeyModal")) el("apiKeyModal").classList.remove("hidden");
      });
    }
    if (el("closeKeyModalBtn")) {
      el("closeKeyModalBtn").addEventListener("click", function () { el("apiKeyModal").classList.add("hidden"); });
    }
    if (el("saveKeyBtn")) {
      el("saveKeyBtn").addEventListener("click", function () {
        if (window.VoxConfig) window.VoxConfig.saveConfig({ geminiApiKey: (el("apiKeyInput").value || "").trim() });
        updateApiBadge();
        el("apiKeyModal").classList.add("hidden");
        setStatus("Gemini API key saved.", 100, false);
      });
    }
    if (el("modelSelect") && window.VoxConfig) {
      el("modelSelect").addEventListener("change", function (e) {
        window.VoxConfig.saveConfig({ model: e.target.value });
      });
    }
    if (el("addModelBtn") && window.VoxConfig) {
      el("addModelBtn").addEventListener("click", function () {
        var added = window.VoxConfig.addCustomModel(el("customModelInput").value);
        if (added) {
          populateModelSelector();
          el("customModelInput").value = "";
          setStatus("Added model: " + added, 0, false);
        }
      });
    }
    if (el("testConnectionBtn") && window.VoxGeminiTranscriber) {
      el("testConnectionBtn").addEventListener("click", async function () {
        var latest = window.VoxConfig ? window.VoxConfig.loadConfig() : {};
        setStatus("Testing Gemini & Premiere connection...", 40, false);
        inspectPremiereBridge(false);
        try {
          var res = await window.VoxGeminiTranscriber.testConnection(latest.geminiApiKey, el("modelSelect").value);
          setStatus("Gemini OK (" + res.model + ").", 100, false);
        } catch (err) {
          setStatus("Connection failed: " + err.message, 0, true);
        }
      });
    }
    if (el("refreshPremiereBtn")) {
      el("refreshPremiereBtn").addEventListener("click", function () { inspectPremiereBridge(true); syncPremiereClipSelection(); });
    }
    if (el("chooseLocalFileBtn")) {
      el("chooseLocalFileBtn").addEventListener("click", function () {
        if (window.cep && window.cep.fs && typeof window.cep.fs.showOpenDialogEx === "function") {
          var dlg = window.cep.fs.showOpenDialogEx(false, false, "Choose Media File", "", ["mp4", "mov", "mkv", "mp3", "wav", "m4a"]);
          if (dlg && dlg.err === 0 && dlg.data && dlg.data[0]) {
            state.localMediaPath = dlg.data[0];
            state.localMediaName = path ? path.basename(dlg.data[0]) : dlg.data[0];
            if (el("localFileNameText")) el("localFileNameText").textContent = state.localMediaName;
          }
        } else if (el("localFileBrowserFallback")) {
          el("localFileBrowserFallback").click();
        }
      });
    }
    if (el("localFileBrowserFallback")) {
      el("localFileBrowserFallback").addEventListener("change", function (e) {
        var f = e.target.files && e.target.files[0];
        if (!f) return;
        state.localMediaName = f.name;
        if (el("localFileNameText")) el("localFileNameText").textContent = f.name;
        e.target.value = "";
      });
    }
    if (el("fillerCleanupToggle")) {
      el("fillerCleanupToggle").checked = state.cleanFillers;
      el("fillerCleanupToggle").addEventListener("change", function (e) {
        state.cleanFillers = Boolean(e.target.checked);
        renderTranscriptList();
        if (window.VoxPreviewMonitor) window.VoxPreviewMonitor.renderFrameAt(undefined);
      });
    }
    if (el("addLineBtn")) {
      el("addLineBtn").addEventListener("click", function () {
        var geom = getActiveSeqGeometry();
        var lastEnd = state.segments.length > 0 ? state.segments[state.segments.length - 1].end : 0;
        var sStart = window.VoxPacingEngine ? window.VoxPacingEngine.snapToFrame(lastEnd + 0.12, geom.fps) : Number((lastEnd + 0.12).toFixed(2));
        var sEnd = window.VoxPacingEngine ? window.VoxPacingEngine.snapToFrame(sStart + 2.2, geom.fps) : Number((sStart + 2.2).toFixed(2));
        var meta = LANG_META[state.language] || LANG_META.si;
        var newSeg = {
          id: "seg-" + Date.now(),
          start: sStart,
          end: sEnd,
          speaker: meta.defaultSpeaker,
          text: meta.defaultLine,
          trackLayer: 0
        };
        if (window.VoxPacingEngine) {
          newSeg.words = window.VoxPacingEngine.buildWordTimingsForSegment(newSeg, state.cleanFillers, state.language, geom.fps);
        }
        state.segments.push(newSeg);
        state.selectedSegmentIds = [newSeg.id];
        updateSelectedClipBannerUI();
        renderTranscriptList();
        if (window.VoxPreviewMonitor) window.VoxPreviewMonitor.jumpToTime(sStart + 0.05);
      });
    }
    if (el("saveCustomPresetBtn")) {
      el("saveCustomPresetBtn").addEventListener("click", function () {
        var name = (el("newPresetNameInput") ? el("newPresetNameInput").value : "").trim();
        if (!name) return;
        var eff = getEffectiveSettings(getInspectionFocusId());
        var item = {
          id: "custom-" + Date.now(),
          name: name,
          settings: Object.assign({}, eff)
        };
        state.customPresets.unshift(item);
        if (window.VoxConfig) window.VoxConfig.saveConfig({ customPresets: state.customPresets });
        if (el("newPresetNameInput")) el("newPresetNameInput").value = "";
        renderCustomPresetList();
        setStatus("Saved custom preset '" + name + "'.", 0, false);
      });
    }
    if (el("exportSrtBtn")) {
      el("exportSrtBtn").addEventListener("click", function () {
        var lines = state.segments.map(function (seg, i) {
          function fmt(sec) {
            var msTotal = Math.max(0, Math.round(sec * 1000));
            var h = Math.floor(msTotal / 3600000), m = Math.floor((msTotal % 3600000) / 60000), s = Math.floor((msTotal % 60000) / 1000), ms = msTotal % 1000;
            return String(h).padStart(2, "0") + ":" + String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0") + "," + String(ms).padStart(3, "0");
          }
          return (i + 1) + "\n" + fmt(seg.start) + " --> " + fmt(seg.end) + "\n" + seg.text + "\n";
        }).join("\n");
        if (window.cep && window.cep.fs && fs) {
          var dlg = window.cep.fs.showSaveDialogEx("Export .SRT", "", ["srt"], "VoXSinhala_captions.srt");
          if (dlg && dlg.err === 0 && dlg.data) fs.writeFileSync(dlg.data, "\uFEFF" + lines, "utf8");
        } else {
          var blob = new Blob(["\uFEFF" + lines], { type: "text/plain;charset=utf-8" });
          var a = document.createElement("a");
          a.href = URL.createObjectURL(blob);
          a.download = "VoXSinhala_captions.srt";
          a.click();
        }
      });
    }
    if (el("exportJsonBtn")) {
      el("exportJsonBtn").addEventListener("click", function () {
        var payload = JSON.stringify({ language: state.language, settings: state.settings, clipOverrides: state.clipOverrides, segments: state.segments }, null, 2);
        if (window.cep && window.cep.fs && fs) {
          var dlg = window.cep.fs.showSaveDialogEx("Export .JSON", "", ["json"], "VoXSinhala_backup.json");
          if (dlg && dlg.err === 0 && dlg.data) fs.writeFileSync(dlg.data, payload, "utf8");
        } else {
          var blob = new Blob([payload], { type: "application/json" });
          var a = document.createElement("a");
          a.href = URL.createObjectURL(blob);
          a.download = "VoXSinhala_backup.json";
          a.click();
        }
      });
    }

    window.addEventListener("vox-font-loaded", function () {
      if (window.VoxPreviewMonitor) window.VoxPreviewMonitor.renderFrameAt(undefined);
    });

    renderCustomPresetList();

    if (window.VoxPremiereBridge) {
      window.VoxPremiereBridge.onHostEvent("com.adobe.csxs.events.SequenceSelectionChanged", function () {
        inspectPremiereBridge(false);
        syncPremiereClipSelection();
      });
      window.VoxPremiereBridge.onHostEvent("com.adobe.csxs.events.SequenceChanged", function () {
        inspectPremiereBridge(false);
      });
    }
    setTimeout(function () { inspectPremiereBridge(false); }, 500);
  }

  document.addEventListener("DOMContentLoaded", init);
})();
