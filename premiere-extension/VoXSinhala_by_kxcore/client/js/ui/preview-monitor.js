/**
 * VoXසිංහල by kxcore — Aspect-Aware Live Preview Monitor (with On/Off Toggle)
 * Auto-detects 16:9, 9:16, 1:1 from Premiere Pro sequence and supports manual switching.
 */
(function () {
  var isEnabled = true;
  var isPlaying = false;
  var rafId = null;
  var lastTs = 0;
  var playheadSec = 0;
  var aspectMode = "auto"; // "auto" | "16:9" | "9:16" | "1:1"
  var sequenceGeometry = { width: 1920, height: 1080, aspect: "16:9", fps: 25 };

  var getStateFn = null;
  var onMonitorStateChangeFn = null;

  function el(id) {
    return document.getElementById(id);
  }

  function getEffectiveAspect() {
    return aspectMode === "auto" ? (sequenceGeometry.aspect || "16:9") : aspectMode;
  }

  function formatTime(sec) {
    var s = Math.max(0, Number(sec) || 0);
    var mins = Math.floor(s / 60);
    var rem = Math.floor(s % 60);
    var cs = Math.floor((s % 1) * 100);
    return String(mins < 10 ? "0" + mins : mins) + ":" +
      String(rem < 10 ? "0" + rem : rem) + "." +
      String(cs < 10 ? "0" + cs : cs);
  }

  function updateStageGeometry() {
    var stage = el("previewStageBox");
    var canvas = el("livePreviewCanvas");
    var aspect = getEffectiveAspect();
    if (stage) {
      stage.classList.remove("aspect-landscape", "aspect-portrait", "aspect-square");
      if (aspect === "9:16") stage.classList.add("aspect-portrait");
      else if (aspect === "1:1") stage.classList.add("aspect-square");
      else stage.classList.add("aspect-landscape");
    }
    if (canvas) {
      if (aspect === "9:16") {
        canvas.width = 540;
        canvas.height = 960;
      } else if (aspect === "1:1") {
        canvas.width = 720;
        canvas.height = 720;
      } else {
        canvas.width = 960;
        canvas.height = 540;
      }
    }
    var badge = el("previewAspectBadge");
    if (badge) {
      var fpsNum = Number(sequenceGeometry.fps) > 0 ? Number(sequenceGeometry.fps) : 25;
      var fpsText = Math.abs(fpsNum - 23.976) < 0.01 ? "23.976"
        : (Math.abs(fpsNum - 29.97) < 0.01 ? "29.97"
          : (Math.abs(fpsNum - 59.94) < 0.01 ? "59.94"
            : (Math.abs(fpsNum - Math.round(fpsNum)) < 0.01 ? String(Math.round(fpsNum)) : fpsNum.toFixed(2))));
      badge.textContent = (aspectMode === "auto" ? "Auto " : "") + aspect + " · " + fpsText + "fps";
    }
  }

  function setEnabled(nextVal, persistCb) {
    isEnabled = Boolean(nextVal);
    if (!isEnabled && isPlaying) {
      stopPlayback();
    }
    var body = el("previewMonitorBody");
    var toggleBtn = el("previewPowerBtn");
    if (body) body.classList.toggle("hidden", !isEnabled);
    if (toggleBtn) {
      toggleBtn.classList.toggle("is-on", isEnabled);
      toggleBtn.textContent = isEnabled ? "Preview ON" : "Preview OFF";
    }
    if (typeof persistCb === "function") persistCb(isEnabled);
    if (isEnabled) renderFrameAt(playheadSec);
  }

  function setSequenceGeometry(geom) {
    if (!geom) return;
    sequenceGeometry = {
      width: Number(geom.width) || 1920,
      height: Number(geom.height) || 1080,
      aspect: geom.aspect || "16:9",
      fps: Number(geom.fps) || 25
    };
    updateStageGeometry();
    if (isEnabled) renderFrameAt(playheadSec);
  }

  function setAspectMode(mode) {
    aspectMode = (mode === "16:9" || mode === "9:16" || mode === "1:1") ? mode : "auto";
    var sel = el("previewAspectSelect");
    if (sel && sel.value !== aspectMode) sel.value = aspectMode;
    updateStageGeometry();
    if (isEnabled) renderFrameAt(playheadSec);
    if (typeof onMonitorStateChangeFn === "function") {
      onMonitorStateChangeFn({ aspectMode: aspectMode, effectiveAspect: getEffectiveAspect() });
    }
  }

  function getTotalDuration(segments, offsetSec) {
    if (!segments || segments.length === 0) return 3.0;
    return segments.reduce(function (mx, seg) {
      return Math.max(mx, Math.max(0.25, (Number(seg.end) || 0.5) + offsetSec));
    }, 0.5);
  }

  function updateScrubBounds() {
    if (!getStateFn) return;
    var st = getStateFn();
    var offset = (Number(st.settings.syncOffsetMs) || 0) / 1000;
    var total = getTotalDuration(st.segments, offset);
    var scrub = el("previewScrubRange");
    if (scrub) {
      scrub.max = total.toFixed(2);
      if (playheadSec > total) playheadSec = 0;
      scrub.value = playheadSec.toFixed(2);
      if (window.VoxLiquidControls) window.VoxLiquidControls.updateRangeFill(scrub);
    }
    if (el("previewTimeReadout")) {
      el("previewTimeReadout").textContent = formatTime(playheadSec) + " / " + formatTime(total);
    }
  }

  function renderFrameAt(sec) {
    if (!isEnabled || !getStateFn) return;
    var canvas = el("livePreviewCanvas");
    var renderer = window.VoxCaptionRenderer;
    var pacing = window.VoxPacingEngine;
    if (!canvas || !renderer) return;
    var ctx = canvas.getContext("2d");
    if (!ctx) return;

    var st = getStateFn();
    var segments = st.segments || [];
    var globalSettings = st.settings || {};
    var selectedIds = st.selectedSegmentIds || [];
    var offsetSec = (Number(globalSettings.syncOffsetMs) || 0) / 1000;

    if (typeof sec === "number" && !isNaN(sec)) {
      playheadSec = Math.max(0, sec);
    }
    updateScrubBounds();

    if (segments.length === 0) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }

    var activeSeg = null;
    for (var i = 0; i < segments.length; i++) {
      var seg = segments[i];
      var effOffset = st.clipOverrides && st.clipOverrides[seg.id] && typeof st.clipOverrides[seg.id].syncOffsetMs === "number"
        ? st.clipOverrides[seg.id].syncOffsetMs / 1000
        : offsetSec;
      var s = Math.max(0, Number(seg.start) + effOffset);
      var e = Math.max(s + 0.04, Number(seg.end) + effOffset);
      if (playheadSec >= s && playheadSec <= e) {
        activeSeg = seg;
        // Prefer upper track if overlapping at playhead
        if (Number(seg.trackLayer) === 1) break;
      }
    }

    var inGap = !activeSeg;
    if (inGap) {
      if (isPlaying || playheadSec > 0.001) {
        if (!isPlaying && selectedIds.length > 0) {
          activeSeg = segments.find(function (x) { return x.id === selectedIds[0]; }) || null;
        }
        if (!activeSeg) {
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          return;
        }
      } else {
        activeSeg = (selectedIds.length > 0 && segments.find(function (x) { return x.id === selectedIds[0]; })) || segments[0];
      }
    }

    var override = (st.clipOverrides && st.clipOverrides[activeSeg.id]) || null;
    var eff = override ? Object.assign({}, globalSettings, override) : globalSettings;
    var effPreset = (override && override.presetId) || st.selectedPresetId || "karaoke-glow";
    var segOffset = (Number(eff.syncOffsetMs) || 0) / 1000;

    var words = pacing
      ? pacing.buildWordTimingsForSegment(activeSeg, st.cleanFillers, st.language, sequenceGeometry.fps)
      : (activeSeg.words || []);
    if (words.length === 0) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }

    var localTime = Math.max(0, playheadSec - segOffset);
    var insideActiveSeg = localTime >= (Number(activeSeg.start) || 0) - 0.02 && localTime <= (Number(activeSeg.end) || 0) + 0.02;
    var activeIdx = -1;
    var visibleCount = words.length;
    if (effPreset === "typewriter") {
      visibleCount = insideActiveSeg
        ? (words.filter(function (w) { return localTime >= w.start; }).length || 1)
        : words.length;
      activeIdx = Math.max(0, visibleCount - 1);
    } else if (eff.animationStyle === "glow-highlight" || effPreset === "box-highlight" || effPreset === "emphasis-zoom") {
      activeIdx = words.findIndex(function (w) { return localTime >= w.start && localTime <= w.end; });
      if (activeIdx < 0 && !isPlaying && !insideActiveSeg) {
        activeIdx = Math.min(words.length - 1, Math.floor(words.length / 2));
      }
    }

    var trackBadge = el("previewTrackBadge");
    if (trackBadge) {
      trackBadge.textContent = Number(activeSeg.trackLayer) > 0 ? "Upper Layer (V+2)" : "Base Layer (V+1)";
      trackBadge.classList.toggle("is-upper", Number(activeSeg.trackLayer) > 0);
    }

    renderer.drawFrameOnCanvas(canvas, ctx, {
      settings: eff,
      language: st.language,
      presetId: effPreset,
      words: words,
      activeWordIdx: activeIdx,
      visibleCount: visibleCount,
      localTimeSec: insideActiveSeg ? localTime : null,
      localFontMap: st.localFontMap,
      autoCodeSwitch: st.autoCodeSwitch
    });
  }

  function tick(ts) {
    if (!isPlaying || !isEnabled || !getStateFn) return;
    if (!lastTs) lastTs = ts;
    var dt = (ts - lastTs) / 1000;
    lastTs = ts;
    var st = getStateFn();
    var total = getTotalDuration(st.segments, (Number(st.settings.syncOffsetMs) || 0) / 1000);
    var next = playheadSec + dt;
    if (next > total) next = 0;
    renderFrameAt(next);
    rafId = window.requestAnimationFrame(tick);
  }

  function startPlayback() {
    if (!isEnabled || isPlaying) return;
    isPlaying = true;
    lastTs = 0;
    if (el("previewPlayBtn")) el("previewPlayBtn").textContent = "❚❚";
    rafId = window.requestAnimationFrame(tick);
  }

  function stopPlayback() {
    isPlaying = false;
    if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (el("previewPlayBtn")) el("previewPlayBtn").textContent = "▶";
  }

  function init(options) {
    getStateFn = options.getState;
    onMonitorStateChangeFn = options.onStateChange;
    if (typeof options.initialEnabled === "boolean") isEnabled = options.initialEnabled;

    updateStageGeometry();
    setEnabled(isEnabled);

    var toggleBtn = el("previewPowerBtn");
    if (toggleBtn) {
      toggleBtn.addEventListener("click", function () {
        setEnabled(!isEnabled, options.onToggleEnabled);
      });
    }

    var playBtn = el("previewPlayBtn");
    if (playBtn) {
      playBtn.addEventListener("click", function () {
        if (isPlaying) stopPlayback();
        else startPlayback();
      });
    }

    var scrub = el("previewScrubRange");
    if (scrub) {
      scrub.addEventListener("input", function () {
        stopPlayback();
        renderFrameAt(parseFloat(scrub.value) || 0);
      });
    }

    var aspectSel = el("previewAspectSelect");
    if (aspectSel) {
      aspectSel.addEventListener("change", function () {
        setAspectMode(aspectSel.value);
      });
    }
  }

  window.VoxPreviewMonitor = {
    init: init,
    setEnabled: setEnabled,
    isEnabled: function () { return isEnabled; },
    setSequenceGeometry: setSequenceGeometry,
    setAspectMode: setAspectMode,
    getEffectiveAspect: getEffectiveAspect,
    renderFrameAt: renderFrameAt,
    stopPlayback: stopPlayback,
    jumpToTime: function (sec) { stopPlayback(); renderFrameAt(sec); }
  };
})();
