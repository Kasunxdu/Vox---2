/**
 * VoXසිංහල by kxcore — Smooth Optical Glow & Strict Dual-Font Canvas Renderer
 * Eliminates blobby "ball-like" glow artifacts with multi-pass feathered luminance layers,
 * resolves exact PostScript FM fonts + English fonts per token, and supports Selected-Clip-Only PNG updates.
 */
(function () {
  var fs = typeof require === "function" ? require("fs") : null;
  var path = typeof require === "function" ? require("path") : null;
  var os = typeof require === "function" ? require("os") : null;

  var offscreenCanvas = null;

  function getRenderDimensions(aspectCategory) {
    if (aspectCategory === "9:16") return { width: 1080, height: 1920 };
    if (aspectCategory === "1:1") return { width: 1080, height: 1080 };
    return { width: 1920, height: 1080 };
  }

  function hexToRgba(hex, opacityPercent) {
    var clean = String(hex || "#000000").replace("#", "");
    if (clean.length === 3) {
      clean = clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2];
    }
    var r = parseInt(clean.slice(0, 2), 16) || 0;
    var g = parseInt(clean.slice(2, 4), 16) || 0;
    var b = parseInt(clean.slice(4, 6), 16) || 0;
    var a = Math.max(0, Math.min(100, Number(opacityPercent) || 0)) / 100;
    return "rgba(" + r + "," + g + "," + b + "," + a.toFixed(3) + ")";
  }

  function resolveDualFonts(settings, language, fontSizePx, localFontMap) {
    var fm = window.VoxFmFonts;
    var scanner = window.VoxFontScanner;

    var rawPrimary = settings.fontFamily || (language === "ta" ? "Noto Sans Tamil" : (language === "en" ? "Segoe UI" : "FMBasuru"));
    var primaryFamily = fm && language === "si" && fm.isFmLegacyFont(rawPrimary)
      ? fm.toPostScriptName(rawPrimary)
      : rawPrimary;
    var primaryAlias = fm ? fm.getDisplayAlias(primaryFamily) : primaryFamily;

    var englishFamily = settings.englishFontFamily || (language === "en" ? primaryFamily : "Segoe UI") || "Segoe UI";
    var wantsFm = language === "si" && fm && fm.isFmLegacyFont(primaryFamily);
    var fmAvailable = wantsFm && scanner ? scanner.isFontAvailableInBrowser(primaryFamily, localFontMap) : false;

    // Strict FM safeguard: only pass FM glyph codes when the FM font is actually loaded on the system/browser;
    // otherwise draw clean Sinhala Unicode in Abhaya Libre / Noto Sans Sinhala so text never becomes gibberish.
    var useFmEncoding = Boolean(wantsFm && fmAvailable);
    var safePrimary = primaryFamily.replace(/'/g, "\\'");
    var safeAlias = primaryAlias.replace(/'/g, "\\'");
    var safeEnglish = englishFamily.replace(/'/g, "\\'");

    var primaryCanvasFont = (wantsFm && !fmAvailable)
      ? ("700 " + fontSizePx + "px 'Abhaya Libre', 'Noto Sans Sinhala', 'Nirmala UI', sans-serif")
      : ("700 " + fontSizePx + "px '" + safePrimary + "', '" + safeAlias + "', 'Noto Sans Sinhala', 'Noto Sans Tamil', 'Nirmala UI', sans-serif");

    var englishCanvasFont = "700 " + fontSizePx + "px '" + safeEnglish + "', 'Segoe UI', 'Inter', 'Arial', sans-serif";

    return {
      primaryFamily: primaryFamily,
      englishFamily: englishFamily,
      wantsFm: wantsFm,
      fmAvailable: fmAvailable,
      useFmEncoding: useFmEncoding,
      primaryCanvasFont: primaryCanvasFont,
      englishCanvasFont: englishCanvasFont
    };
  }

  function drawRoundedRect(ctx, x, y, w, h, r) {
    var rad = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
    ctx.closePath();
  }

  function drawRunsFill(ctx, runs, startX, cy) {
    var x = startX;
    for (var i = 0; i < runs.length; i++) {
      ctx.font = runs[i].canvasFont;
      ctx.fillText(runs[i].text, x, cy);
      x += runs[i].width;
    }
  }

  function drawRunsStroke(ctx, runs, startX, cy) {
    var x = startX;
    for (var i = 0; i < runs.length; i++) {
      ctx.font = runs[i].canvasFont;
      ctx.strokeText(runs[i].text, x, cy);
      x += runs[i].width;
    }
  }

  /**
   * Computes smooth word highlight envelope (0..1) centered around active spoken word timing,
   * supporting frame-accurate transitions without abrupt pops or blobby overdraw.
   */
  function computeWordGlowEnvelope(wordObj, localTimeSec, isForcedActive) {
    if (isForcedActive) return 1;
    if (!wordObj || typeof localTimeSec !== "number") return 0;
    var s = Number(wordObj.start) || 0;
    var e = Math.max(s + 0.08, Number(wordObj.end) || s + 0.25);
    if (localTimeSec < s - 0.04 || localTimeSec > e + 0.06) return 0;
    if (localTimeSec >= s && localTimeSec <= e) {
      var dur = e - s;
      var attack = Math.min(0.06, dur * 0.28);
      var release = Math.min(0.07, dur * 0.25);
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

  /**
   * Multi-pass feathered optical glow (eliminates dense "ball-like" shadow artifacts).
   */
  function drawSmoothOpticalGlow(ctx, wd, glowColor, intensityPct, radiusPx, spreadPct, fontScale, fillHex) {
    if (intensityPct <= 0 || radiusPx <= 0 || wd.glowStrength <= 0.02) return;
    var normInt = (intensityPct / 100) * wd.glowStrength;
    var spreadBoost = 1 + (Math.max(0, Math.min(100, spreadPct)) / 100) * 0.85;

    var passes = [
      { blur: Math.max(1.5, radiusPx * 0.32), alpha: Math.min(48, Math.round(normInt * 36)) },
      { blur: Math.max(3, radiusPx * 0.72 * spreadBoost * 0.78), alpha: Math.min(34, Math.round(normInt * 24)) },
      { blur: Math.max(5, radiusPx * 1.15 * spreadBoost), alpha: Math.min(20, Math.round(normInt * 14)) }
    ];

    for (var i = 0; i < passes.length; i++) {
      if (passes[i].alpha <= 0) continue;
      ctx.save();
      ctx.shadowColor = hexToRgba(glowColor, passes[i].alpha);
      ctx.shadowBlur = passes[i].blur;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 0;
      ctx.fillStyle = hexToRgba(fillHex || glowColor, Math.min(35, passes[i].alpha + 6));
      drawRunsFill(ctx, wd.runs, wd.x, wd.y);
      ctx.restore();
    }
  }

  function drawFrameOnCanvas(canvas, ctx, opts) {
    var s = opts.settings || {};
    var language = opts.language || "si";
    var presetId = opts.presetId || "karaoke-glow";
    var words = opts.words || [];
    var activeWordIdx = typeof opts.activeWordIdx === "number" ? opts.activeWordIdx : -1;
    var visibleCount = typeof opts.visibleCount === "number" ? opts.visibleCount : words.length;
    var localTimeSec = typeof opts.localTimeSec === "number" ? opts.localTimeSec : null;
    var autoCodeSwitch = opts.autoCodeSwitch !== false;

    var W = canvas.width;
    var H = canvas.height;
    ctx.clearRect(0, 0, W, H);

    var drawWords = words.slice(0, Math.max(0, visibleCount));
    if (drawWords.length === 0) return null;

    var fm = window.VoxFmFonts;
    var minDim = Math.min(W, H);
    var scale = H / 1080;
    var fontScale = W < H ? Math.max(0.72, W / 1080) : minDim / 1080;
    var fontSizePx = Math.max(16, Math.round((Number(s.fontSize) || 44) * fontScale * 1.35));
    var fontInfo = resolveDualFonts(s, language, fontSizePx, opts.localFontMap);

    ctx.textBaseline = "middle";
    ctx.font = fontInfo.englishCanvasFont;
    var spaceW = ctx.measureText(" ").width;

    var measuredWords = drawWords.map(function (wObj) {
      var wordStr = typeof wObj === "string" ? wObj : String(wObj.word || "");
      var rawRuns = fm ? fm.splitMixedScriptRuns(wordStr, language, autoCodeSwitch) : [{ text: wordStr, isEnglish: language === "en" }];
      var totalW = 0;
      var runs = rawRuns.map(function (r) {
        var useEng = Boolean(r.isEnglish || language === "en");
        var drawText = (!useEng && fontInfo.useFmEncoding && fm && fm.containsSinhala(r.text))
          ? fm.unicodeToFm(r.text)
          : r.text;
        var canvasFont = useEng ? fontInfo.englishCanvasFont : fontInfo.primaryCanvasFont;
        ctx.font = canvasFont;
        var w = ctx.measureText(drawText).width;
        totalW += w;
        return { text: drawText, isEnglish: useEng, canvasFont: canvasFont, width: w };
      });
      return { word: wObj, runs: runs, width: totalW };
    });

    var maxWidth = W * 0.86;
    var maxLines = Number(s.maxLines) === 1 ? 1 : 2;
    var lines = [[]];
    if (maxLines <= 1 || measuredWords.length <= 1) {
      lines[0] = measuredWords;
    } else {
      var lineW = 0;
      for (var m = 0; m < measuredWords.length; m++) {
        var item = measuredWords[m];
        var current = lines[lines.length - 1];
        var needed = current.length > 0 ? spaceW + item.width : item.width;
        if (current.length > 0 && lineW + needed > maxWidth && lines.length < maxLines) {
          lines.push([item]);
          lineW = item.width;
        } else {
          current.push(item);
          lineW += needed;
        }
      }
    }

    var lineHeight = Math.round(fontSizePx * 1.32);
    var lineMetrics = lines.map(function (lineItems) {
      var width = 0;
      var items = lineItems.map(function (item, wi) {
        var entry = { word: item.word, runs: item.runs, width: item.width, offsetX: width };
        width += item.width + (wi < lineItems.length - 1 ? spaceW : 0);
        return entry;
      });
      return { items: items, width: width };
    });

    var maxLineWidth = lineMetrics.reduce(function (mx, l) { return Math.max(mx, l.width); }, 0);
    var blockH = lines.length * lineHeight;
    var anchorYRatio = s.position === "top" ? 0.16 : (s.position === "center" ? 0.5 : 0.82);
    var blockCenterY = H * anchorYRatio;
    var topY = blockCenterY - blockH / 2;

    var padX = Math.round(24 * fontScale);
    var padY = Math.round(14 * fontScale);
    var alignXCenter = s.alignment === "left"
      ? Math.max(W * 0.08 + maxLineWidth / 2, padX + 20 * fontScale + maxLineWidth / 2)
      : (s.alignment === "right"
        ? Math.min(W * 0.92 - maxLineWidth / 2, W - padX - 20 * fontScale - maxLineWidth / 2)
        : W / 2);

    var animScale = typeof opts.previewScale === "number" ? opts.previewScale : 1;
    var animOffsetY = typeof opts.previewOffsetY === "number" ? opts.previewOffsetY : 0;
    var animAlpha = typeof opts.previewAlpha === "number" ? opts.previewAlpha : 1;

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

    var isBoxHighlight = presetId === "box-highlight";
    var isEmphasisZoom = presetId === "emphasis-zoom";
    var strokePx = Math.max(0, (Number(s.strokeWidth) || 0) * fontScale * 1.4);
    var glowIntensity = Math.max(0, Math.min(100, Number(s.glowIntensity) || 0));
    var glowRadius = Math.max(0, Number(s.glowRadius) || 0) * fontScale * 1.1;
    var glowSpread = Math.max(0, Number(s.glowSpread) || 0);

    var wordDraws = [];
    var runningIdx = 0;
    lineMetrics.forEach(function (lm, lineIdx) {
      var lineStartX = s.alignment === "left"
        ? alignXCenter - maxLineWidth / 2
        : (s.alignment === "right"
          ? alignXCenter + maxLineWidth / 2 - lm.width
          : alignXCenter - lm.width / 2);
      var cy = topY + lineIdx * lineHeight + lineHeight / 2;
      lm.items.forEach(function (item) {
        var idx = runningIdx++;
        var isForcedActive = activeWordIdx === idx;
        var envelope = localTimeSec !== null
          ? computeWordGlowEnvelope(item.word, localTimeSec, isForcedActive)
          : (isForcedActive ? 1 : 0);
        var ambientRatio = (activeWordIdx === -1 && s.animationStyle === "glow-highlight") ? 0.35 : 0.14;
        wordDraws.push({
          runs: item.runs,
          width: item.width,
          x: lineStartX + (item.offsetX || 0),
          y: cy,
          isActive: isForcedActive || envelope >= 0.45,
          glowStrength: Math.max(envelope, ambientRatio)
        });
      });
    });

    // Pass 1: Box Highlight pills, Drop Shadows, Smooth Optical Glow & crisp Strokes
    wordDraws.forEach(function (wd) {
      ctx.save();
      if (wd.isActive && isEmphasisZoom) {
        var cx = wd.x + wd.width / 2;
        ctx.translate(cx, wd.y);
        ctx.scale(1.12, 1.12);
        ctx.translate(-cx, -wd.y);
      }

      if (wd.isActive && isBoxHighlight) {
        ctx.save();
        ctx.fillStyle = s.highlightColor || "#2563EB";
        var pillPadX = Math.round(10 * fontScale);
        var pillPadY = Math.round(6 * fontScale);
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
        var rad = ((Number(s.shadowAngle) || 135) * Math.PI) / 180;
        var dist = (Number(s.shadowDistance) || 0) * fontScale * 1.25;
        ctx.save();
        ctx.shadowColor = hexToRgba(s.shadowColor || "#000000", s.shadowOpacity);
        ctx.shadowBlur = (Number(s.shadowBlur) || 0) * fontScale * 1.2;
        ctx.shadowOffsetX = Math.cos(rad) * dist;
        ctx.shadowOffsetY = Math.sin(rad) * dist;
        ctx.fillStyle = (wd.isActive && !isBoxHighlight) ? (s.highlightColor || "#FACC15") : (s.textColor || "#FFFFFF");
        drawRunsFill(ctx, wd.runs, wd.x, wd.y);
        ctx.restore();
      }

      if (glowIntensity > 0 && glowRadius > 0) {
        var gFill = (wd.isActive && !isBoxHighlight) ? (s.highlightColor || "#FACC15") : (s.textColor || "#FFFFFF");
        drawSmoothOpticalGlow(ctx, wd, s.highlightColor || "#FACC15", glowIntensity, glowRadius, glowSpread, fontScale, gFill);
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

    // Pass 2: Sharp foreground fill
    wordDraws.forEach(function (wd) {
      ctx.save();
      if (wd.isActive && isEmphasisZoom) {
        var cx = wd.x + wd.width / 2;
        ctx.translate(cx, wd.y);
        ctx.scale(1.12, 1.12);
        ctx.translate(-cx, -wd.y);
      }
      ctx.fillStyle = wd.isActive
        ? (isBoxHighlight ? "#FFFFFF" : (s.highlightColor || "#FACC15"))
        : (s.textColor || "#FFFFFF");
      drawRunsFill(ctx, wd.runs, wd.x, wd.y);
      ctx.restore();
    });

    ctx.restore();
    return fontInfo;
  }

  function ensureOffscreenCanvas(width, height) {
    if (!offscreenCanvas) {
      offscreenCanvas = document.createElement("canvas");
    }
    if (offscreenCanvas.width !== width || offscreenCanvas.height !== height) {
      offscreenCanvas.width = width;
      offscreenCanvas.height = height;
    }
    return offscreenCanvas;
  }

  function writeCanvasPngToTemp(canvas, filePrefix) {
    if (!fs || !path || !os) return "";
    var dir = path.join(os.tmpdir(), "VoXSinhala_by_kxcore", "rendered_frames");
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    var dataUrl = canvas.toDataURL("image/png");
    var base64 = dataUrl.replace(/^data:image\/png;base64,/, "");
    var outPath = path.join(dir, filePrefix + "_" + Date.now() + "_" + Math.floor(Math.random() * 1000) + ".png");
    fs.writeFileSync(outPath, Buffer.from(base64, "base64"));
    return outPath;
  }

  /**
   * Builds frame-accurate sub-clips per segment (snapped strictly to sequence fps) and writes PNG overlays
   * only for the specified `targetSegmentIds` (or all segments during initial Generate).
   */
  function renderClipsForSegments(options) {
    var segments = options.segments || [];
    var targetIds = Array.isArray(options.targetSegmentIds) && options.targetSegmentIds.length > 0
      ? options.targetSegmentIds
      : segments.map(function (s) { return s.id; });
    var targetSet = {};
    targetIds.forEach(function (id) { targetSet[id] = true; });

    var baseSettings = options.settings || {};
    var clipOverrides = options.clipOverrides || {};
    var language = options.language || "si";
    var presetId = options.presetId || "karaoke-glow";
    var fps = Number(options.fps) > 0 ? Number(options.fps) : 25;
    var aspectCategory = options.aspectCategory || "16:9";
    var cleanFillers = options.cleanFillers !== false;
    var autoCodeSwitch = options.autoCodeSwitch !== false;
    var localFontMap = options.localFontMap || {};
    var existingManifest = Array.isArray(options.existingManifest) ? options.existingManifest : [];

    var dims = getRenderDimensions(aspectCategory);
    var canvas = ensureOffscreenCanvas(dims.width, dims.height);
    var ctx = canvas.getContext("2d");
    var pacing = window.VoxPacingEngine;

    var renderedClips = [];
    segments.forEach(function (seg, segIdx) {
      if (!targetSet[seg.id]) return;

      var eff = clipOverrides[seg.id] ? Object.assign({}, baseSettings, clipOverrides[seg.id]) : baseSettings;
      var effPreset = (clipOverrides[seg.id] && clipOverrides[seg.id].presetId) || presetId;
      var offsetSec = Number(eff.timingOffset) || 0;
      var syncMsOffset = (Number(eff.syncOffsetMs) || 0) / 1000;
      var totalOffset = offsetSec + syncMsOffset;

      var words = pacing
        ? pacing.buildWordTimingsForSegment(seg, cleanFillers, language, fps)
        : (seg.words || []);
      if (words.length === 0) return;

      var frameStep = 1 / fps;
      var perWordMode = (effPreset === "typewriter" || effPreset === "box-highlight" || effPreset === "emphasis-zoom" || eff.animationStyle === "glow-highlight");

      if (!perWordMode || words.length === 1) {
        var clipId = "VOXCAP_" + seg.id + "_FULL";
        var sTime = Math.max(0, (Number(seg.start) || 0) + totalOffset);
        var eTime = Math.max(sTime + frameStep, (Number(seg.end) || sTime + 0.4) + totalOffset);
        var snapped = pacing ? pacing.snapDurationAtLeastOneFrame(sTime, eTime, fps) : { start: sTime, end: eTime };

        drawFrameOnCanvas(canvas, ctx, {
          settings: eff,
          language: language,
          presetId: effPreset,
          words: words,
          activeWordIdx: words.length === 1 && eff.animationStyle === "glow-highlight" ? 0 : -1,
          visibleCount: words.length,
          localFontMap: localFontMap,
          autoCodeSwitch: autoCodeSwitch
        });

        var pngPath = writeCanvasPngToTemp(canvas, clipId);
        var prev = existingManifest.find(function (m) { return m.id === clipId; });
        renderedClips.push({
          id: clipId,
          clipName: clipId,
          segmentId: seg.id,
          trackLayer: Number(seg.trackLayer) || 0,
          startSeconds: snapped.start,
          endSeconds: snapped.end,
          animationStyle: eff.animationStyle || "none",
          animationSpeed: Number(eff.animationSpeed) || 1.0,
          anchorY: eff.position === "top" ? 0.16 : (eff.position === "center" ? 0.5 : 0.82),
          pngPath: pngPath,
          oldPngPath: prev ? prev.pngPath : ""
        });
      } else {
        var wordStarts = [];
        for (var k = 0; k < words.length; k++) {
          var rawStart = Math.max(0, Number(words[k].start) + totalOffset);
          var snappedStart = pacing ? pacing.snapToFrame(rawStart, fps) : rawStart;
          if (k > 0 && snappedStart < wordStarts[k - 1] + frameStep * 0.85) {
            var nextTick = wordStarts[k - 1] + frameStep;
            snappedStart = pacing ? pacing.snapToFrame(nextTick, fps) : nextTick;
          }
          wordStarts.push(snappedStart);
        }

        var segEndRaw = Math.max(wordStarts[words.length - 1] + frameStep, (Number(words[words.length - 1].end) || Number(seg.end) || 0) + totalOffset);
        var segEndSnapped = pacing ? pacing.snapToFrame(segEndRaw, fps) : segEndRaw;
        if (segEndSnapped < wordStarts[words.length - 1] + frameStep * 0.85) {
          segEndSnapped = pacing ? pacing.snapToFrame(wordStarts[words.length - 1] + frameStep, fps) : (wordStarts[words.length - 1] + frameStep);
        }

        for (var wi = 0; wi < words.length; wi++) {
          var w = words[wi];
          var subId = "VOXCAP_" + seg.id + "_W" + (wi + 1);
          var ws = wordStarts[wi];
          var we = wi < words.length - 1 ? wordStarts[wi + 1] : segEndSnapped;

          drawFrameOnCanvas(canvas, ctx, {
            settings: eff,
            language: language,
            presetId: effPreset,
            words: words,
            activeWordIdx: wi,
            visibleCount: effPreset === "typewriter" ? (wi + 1) : words.length,
            localTimeSec: (Number(w.start) + Number(w.end)) / 2,
            localFontMap: localFontMap,
            autoCodeSwitch: autoCodeSwitch
          });

          var subPng = writeCanvasPngToTemp(canvas, subId);
          var prevSub = existingManifest.find(function (m) { return m.id === subId; });
          renderedClips.push({
            id: subId,
            clipName: subId,
            segmentId: seg.id,
            trackLayer: Number(seg.trackLayer) || 0,
            startSeconds: ws,
            endSeconds: we,
            animationStyle: wi === 0 ? (eff.animationStyle || "none") : "none",
            animationSpeed: Number(eff.animationSpeed) || 1.0,
            anchorY: eff.position === "top" ? 0.16 : (eff.position === "center" ? 0.5 : 0.82),
            pngPath: subPng,
            oldPngPath: prevSub ? prevSub.pngPath : ""
          });
        }
      }
    });

    return renderedClips;
  }

  window.VoxCaptionRenderer = {
    getRenderDimensions: getRenderDimensions,
    hexToRgba: hexToRgba,
    resolveDualFonts: resolveDualFonts,
    computeWordGlowEnvelope: computeWordGlowEnvelope,
    drawFrameOnCanvas: drawFrameOnCanvas,
    renderClipsForSegments: renderClipsForSegments
  };
})();
