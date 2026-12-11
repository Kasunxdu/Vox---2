/**
 * VoXසිංහල by kxcore — Shared Native Canvas Caption Renderer (CEP Chromium + Node.js)
 * Powers BOTH:
 *   1. Instant 60fps In-Panel Live Preview Monitor (Dual-Font + FM Legacy + Aspect-Aware)
 *   2. Sequence-matched transparent RGBA PNG caption overlays & instant in-place partial updates
 */
(function () {
  var fs = typeof require === "function" ? require("fs") : null;
  var path = typeof require === "function" ? require("path") : null;
  var os = typeof require === "function" ? require("os") : null;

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

  function drawRoundedRect(ctx, x, y, w, h, r) {
    var radius = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
    ctx.lineTo(x + w, y + h - radius);
    ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    ctx.lineTo(x + radius, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
  }

  function getRenderSessionRoot() {
    if (!path || !os) return "";
    return path.join(os.tmpdir(), "VoXSinhala_by_kxcore", "renders");
  }

  function safeRemoveDirRecursive(dirPath) {
    if (!fs || !dirPath || !fs.existsSync(dirPath)) return;
    if (typeof fs.rmSync === "function") {
      fs.rmSync(dirPath, { recursive: true, force: true });
      return;
    }
    var entries = fs.readdirSync(dirPath);
    entries.forEach(function (entry) {
      var full = path.join(dirPath, entry);
      var stat = fs.statSync(full);
      if (stat.isDirectory()) {
        safeRemoveDirRecursive(full);
      } else {
        fs.unlinkSync(full);
      }
    });
    fs.rmdirSync(dirPath);
  }

  function pruneOldBatches(rootDir, keepBatchName) {
    if (!fs || !path || !rootDir) return;
    try {
      if (!fs.existsSync(rootDir)) return;
      var entries = fs.readdirSync(rootDir);
      entries.forEach(function (name) {
        if (name === keepBatchName) return;
        var full = path.join(rootDir, name);
        try {
          safeRemoveDirRecursive(full);
        } catch (e) {
          // Windows/Premiere may lock an active frame briefly; ignore safely
        }
      });
    } catch (e) {}
  }

  function isFontLoadedLocally(fontFamily, localFontMap) {
    if (!fontFamily) return false;
    if (window.VoxFontScanner && typeof window.VoxFontScanner.isFontAvailableInBrowser === "function") {
      return window.VoxFontScanner.isFontAvailableInBrowser(fontFamily, localFontMap);
    }
    if (localFontMap && localFontMap[fontFamily]) return true;
    try {
      if (document.fonts && typeof document.fonts.check === "function") {
        return document.fonts.check('700 16px "' + String(fontFamily).replace(/"/g, '\\"') + '"');
      }
    } catch (e) {}
    return false;
  }

  function buildWordListForSegment(seg, cleanFillers, language) {
    var rawText = String(seg.text || "").trim();
    var text = cleanFillers && window.VoxGeminiService
      ? window.VoxGeminiService.cleanFillerWords(rawText, language)
      : rawText;
    var tokens = text.split(/\s+/).filter(Boolean);
    if (tokens.length === 0) return [];

    var start = Math.max(0, Number(seg.start) || 0);
    var end = Math.max(start + 0.25, Number(seg.end) || start + 1.0);
    var srcWords = Array.isArray(seg.words) ? seg.words : [];

    if (srcWords.length === tokens.length) {
      var prev = start;
      return tokens.map(function (tok, idx) {
        var ws = Math.max(prev, Number(srcWords[idx].start) || prev);
        var we = idx === tokens.length - 1
          ? Math.max(ws + 0.08, end)
          : Math.max(ws + 0.08, Math.min(end, Number(srcWords[idx].end) || (ws + 0.35)));
        prev = we;
        return { word: tok, start: ws, end: we };
      });
    }

    var totalDur = end - start;
    var weights = tokens.map(function (t) { return Math.max(1, t.length) + 1.5; });
    var weightSum = weights.reduce(function (a, b) { return a + b; }, 0) || 1;
    var cursor = start;
    return tokens.map(function (tok, idx) {
      var share = (weights[idx] / weightSum) * totalDur;
      var ws = cursor;
      cursor = idx === tokens.length - 1 ? end : Math.min(end, cursor + share);
      return { word: tok, start: ws, end: Math.max(ws + 0.08, cursor) };
    });
  }

  function resolveDualFonts(settings, language, fontSizePx, localFontMap) {
    var s = settings || {};
    var primaryFamily = String(s.fontFamily || (language === "ta" ? "Noto Sans Tamil" : language === "en" ? "Segoe UI" : "FM Basuru"));
    var englishFamily = String(s.englishFontFamily || (language === "en" ? primaryFamily : "Segoe UI") || "Segoe UI");
    var conv = window.VoxFmConverter;

    var wantsFm = Boolean(conv && conv.isFmLegacyFont(primaryFamily) && language === "si");
    var fmFontAvailable = wantsFm ? isFontLoadedLocally(primaryFamily, localFontMap) : false;

    var safePrimary = primaryFamily.replace(/'/g, "\\'");
    var safeEnglish = englishFamily.replace(/'/g, "\\'");

    // Never pass FM-encoded ASCII to a Unicode font if the FM font file isn't installed locally
    var effectivePrimaryCanvasFont = (wantsFm && !fmFontAvailable)
      ? ("700 " + fontSizePx + "px 'Abhaya Libre', 'Noto Sans Sinhala', 'Nirmala UI', sans-serif")
      : ("700 " + fontSizePx + "px '" + safePrimary + "', 'Noto Sans Sinhala', 'Noto Sans Tamil', 'Nirmala UI', 'Segoe UI', sans-serif");

    var effectiveEnglishCanvasFont =
      "700 " + fontSizePx + "px '" + safeEnglish + "', 'Segoe UI', 'Inter', 'Arial', sans-serif";

    return {
      primaryFamily: primaryFamily,
      englishFamily: englishFamily,
      useFmEncoding: wantsFm && fmFontAvailable,
      wantsFm: wantsFm,
      fmFontAvailable: fmFontAvailable,
      primaryCanvasFont: effectivePrimaryCanvasFont,
      englishCanvasFont: effectiveEnglishCanvasFont
    };
  }

  function prepareWordRuns(ctx, wordText, language, fontInfo) {
    var conv = window.VoxFmConverter;
    var runs = conv && typeof conv.splitMixedScriptRuns === "function"
      ? conv.splitMixedScriptRuns(wordText, language)
      : [{ text: String(wordText || ""), script: language, isEnglish: language === "en" }];

    var totalWidth = 0;
    var prepared = runs.map(function (r) {
      var useEng = Boolean(r.isEnglish || language === "en");
      var drawText = (!useEng && fontInfo.useFmEncoding && conv && conv.containsSinhala(r.text))
        ? conv.unicodeToFm(r.text)
        : r.text;
      var canvasFont = useEng ? fontInfo.englishCanvasFont : fontInfo.primaryCanvasFont;
      ctx.font = canvasFont;
      var w = ctx.measureText(drawText).width;
      totalWidth += w;
      return {
        text: drawText,
        rawText: r.text,
        isEnglish: useEng,
        canvasFont: canvasFont,
        width: w
      };
    });

    return {
      runs: prepared,
      width: totalWidth
    };
  }

  function layoutWordLines(ctx, words, maxWidth, maxLines, language, fontInfo) {
    ctx.font = fontInfo.englishCanvasFont;
    var spaceW = ctx.measureText(" ").width;

    var measuredWords = words.map(function (wObj) {
      var prep = prepareWordRuns(ctx, wObj.word, language, fontInfo);
      return {
        wordObj: wObj,
        runs: prep.runs,
        width: prep.width
      };
    });

    if (maxLines <= 1 || measuredWords.length <= 1) {
      return { lines: [measuredWords], spaceW: spaceW };
    }

    var lines = [[]];
    var lineW = 0;

    for (var i = 0; i < measuredWords.length; i++) {
      var item = measuredWords[i];
      var needed = lines[lines.length - 1].length > 0 ? (spaceW + item.width) : item.width;
      if (lines[lines.length - 1].length > 0 && (lineW + needed) > maxWidth && lines.length < maxLines) {
        lines.push([item]);
        lineW = item.width;
      } else {
        lines[lines.length - 1].push(item);
        lineW += needed;
      }
    }

    return { lines: lines, spaceW: spaceW };
  }

  function drawRunsFill(ctx, runs, startX, cy) {
    var x = startX;
    for (var i = 0; i < runs.length; i++) {
      var r = runs[i];
      ctx.font = r.canvasFont;
      ctx.fillText(r.text, x, cy);
      x += r.width;
    }
  }

  function drawRunsStroke(ctx, runs, startX, cy) {
    var x = startX;
    for (var i = 0; i < runs.length; i++) {
      var r = runs[i];
      ctx.font = r.canvasFont;
      ctx.strokeText(r.text, x, cy);
      x += r.width;
    }
  }

  /**
   * Shared 2-pass Dual-Font Canvas renderer (background box + shadows/glows/strokes, then foreground fills).
   * Automatically applies FM encoding to Sinhala runs when FM legacy font is installed/loaded,
   * while rendering English/numbers/punctuation cleanly in englishFontFamily.
   */
  function drawCaptionFrame(canvas, ctx, frameOpts) {
    var W = canvas.width;
    var H = canvas.height;
    var minDim = Math.min(W, H);
    var scale = H / 1080;
    // Slight adaptive boost for portrait/square frames so text reads crisply across 16:9, 9:16, 1:1
    var fontScale = (W < H) ? Math.max(0.72, W / 1080) : (minDim / 1080);

    var s = frameOpts.settings || {};
    var language = frameOpts.language || "si";
    var words = frameOpts.words || [];
    var activeWordIdx = typeof frameOpts.activeWordIdx === "number" ? frameOpts.activeWordIdx : -1;
    var visibleCount = frameOpts.visibleCount;
    var isBoxHighlight = Boolean(frameOpts.isBoxHighlight);
    var isEmphasisZoom = Boolean(frameOpts.isEmphasisZoom);
    var clearCanvas = frameOpts.clearCanvas !== false;

    if (clearCanvas) {
      ctx.clearRect(0, 0, W, H);
    }

    var drawWords = typeof visibleCount === "number" ? words.slice(0, visibleCount) : words;
    if (drawWords.length === 0) {
      return false;
    }

    var fontSizePx = Math.max(12, Math.round((Number(s.fontSize) || 44) * fontScale * 1.35));
    var fontInfo = resolveDualFonts(s, language, fontSizePx, frameOpts.localFontMap);
    ctx.textBaseline = "middle";

    var maxTextW = W * 0.86;
    var laidOut = layoutWordLines(ctx, drawWords, maxTextW, Number(s.maxLines) || 2, language, fontInfo);
    var lines = laidOut.lines;
    var spaceW = laidOut.spaceW;
    var lineHeight = Math.round(fontSizePx * 1.30);

    var lineMetrics = lines.map(function (lineItems) {
      var width = 0;
      var items = lineItems.map(function (mItem, wi) {
        var entry = {
          wordObj: mItem.wordObj,
          runs: mItem.runs,
          width: mItem.width,
          offsetX: width
        };
        width += mItem.width + (wi < lineItems.length - 1 ? spaceW : 0);
        return entry;
      });
      return { items: items, width: width };
    });

    var maxLineWidth = lineMetrics.reduce(function (m, lm) { return Math.max(m, lm.width); }, 0);
    var blockH = lines.length * lineHeight;

    var anchorYRatio = s.position === "top" ? 0.14 : s.position === "center" ? 0.50 : 0.84;
    var blockCenterY = H * anchorYRatio;
    var topY = blockCenterY - blockH / 2;

    var padX = Math.round(24 * fontScale);
    var padY = Math.round(14 * fontScale);

    var alignXCenter = s.alignment === "left"
      ? Math.max(W * 0.08 + maxLineWidth / 2, padX + 20 * fontScale + maxLineWidth / 2)
      : s.alignment === "right"
      ? Math.min(W * 0.92 - maxLineWidth / 2, W - padX - 20 * fontScale - maxLineWidth / 2)
      : W / 2;

    var animScale = typeof frameOpts.previewScale === "number" ? frameOpts.previewScale : 1;
    var animOffsetY = typeof frameOpts.previewOffsetY === "number" ? frameOpts.previewOffsetY : 0;
    var animAlpha = typeof frameOpts.previewAlpha === "number" ? frameOpts.previewAlpha : 1;

    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, animAlpha));
    if (animScale !== 1 || animOffsetY !== 0) {
      ctx.translate(alignXCenter, blockCenterY + animOffsetY * scale);
      ctx.scale(animScale, animScale);
      ctx.translate(-alignXCenter, -blockCenterY);
    }

    // 1. Optional Base Tint Card
    if ((Number(s.baseTintOpacity) || 0) > 0) {
      ctx.save();
      ctx.fillStyle = hexToRgba(s.baseTintColor || "#000000", s.baseTintOpacity);
      var boxX = alignXCenter - maxLineWidth / 2 - padX;
      var boxY = topY - padY;
      var boxW = maxLineWidth + padX * 2;
      var boxH = blockH + padY * 2;
      drawRoundedRect(ctx, boxX, boxY, boxW, boxH, Math.round(18 * fontScale));
      ctx.fill();
      ctx.restore();
    }

    var strokePx = Math.max(0, (Number(s.strokeWidth) || 0) * fontScale * 1.45);
    var glowIntensity = Math.max(0, Math.min(100, Number(s.glowIntensity) || 0));
    var glowRadius = Math.max(0, Number(s.glowRadius) || 0) * fontScale * 1.25;
    var glowSpread = Math.max(0, Number(s.glowSpread) || 0);

    var wordDraws = [];
    var runningWordIdx = 0;
    lineMetrics.forEach(function (lm, lineIdx) {
      var lineStartX = s.alignment === "left"
        ? (alignXCenter - maxLineWidth / 2)
        : s.alignment === "right"
        ? (alignXCenter + maxLineWidth / 2 - lm.width)
        : (alignXCenter - lm.width / 2);
      var cy = topY + lineIdx * lineHeight + lineHeight / 2;

      lm.items.forEach(function (item) {
        var globalIdx = runningWordIdx++;
        wordDraws.push({
          word: item.wordObj.word,
          runs: item.runs,
          width: item.width,
          x: lineStartX + item.offsetX,
          y: cy,
          isActive: activeWordIdx === globalIdx
        });
      });
    });

    // Pass 1: Box Highlight pills, Drop Shadows, Outer Glow, and Stroke outlines
    wordDraws.forEach(function (wd) {
      ctx.save();
      if (wd.isActive && isEmphasisZoom) {
        var wordCx = wd.x + wd.width / 2;
        ctx.translate(wordCx, wd.y);
        ctx.scale(1.13, 1.13);
        ctx.translate(-wordCx, -wd.y);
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
        ctx.shadowBlur = (Number(s.shadowBlur) || 0) * fontScale * 1.25;
        ctx.shadowOffsetX = Math.cos(rad) * dist;
        ctx.shadowOffsetY = Math.sin(rad) * dist;
        ctx.fillStyle = (wd.isActive && !isBoxHighlight)
          ? (s.highlightColor || "#FACC15")
          : (s.textColor || "#FFFFFF");
        drawRunsFill(ctx, wd.runs, wd.x, wd.y);
        ctx.restore();
      }

      var applyGlow = glowIntensity > 0 && glowRadius > 0 && (wd.isActive || activeWordIdx === -1 || s.animationStyle === "glow-highlight");
      if (applyGlow) {
        var effectiveAlpha = wd.isActive ? glowIntensity : Math.round(glowIntensity * 0.35);
        ctx.save();
        ctx.shadowColor = hexToRgba(s.highlightColor || "#FACC15", effectiveAlpha);
        ctx.shadowBlur = glowRadius + (glowSpread / 100) * (18 * fontScale);
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = 0;
        ctx.fillStyle = (wd.isActive && !isBoxHighlight)
          ? (s.highlightColor || "#FACC15")
          : (s.textColor || "#FFFFFF");
        drawRunsFill(ctx, wd.runs, wd.x, wd.y);
        ctx.restore();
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

    // Pass 2: Crisp Foreground Text Fill (per-run Dual-Font)
    wordDraws.forEach(function (wd) {
      ctx.save();
      if (wd.isActive && isEmphasisZoom) {
        var wordCx = wd.x + wd.width / 2;
        ctx.translate(wordCx, wd.y);
        ctx.scale(1.13, 1.13);
        ctx.translate(-wordCx, -wd.y);
      }
      ctx.fillStyle = wd.isActive
        ? (isBoxHighlight ? "#FFFFFF" : (s.highlightColor || "#FACC15"))
        : (s.textColor || "#FFFFFF");
      drawRunsFill(ctx, wd.runs, wd.x, wd.y);
      ctx.restore();
    });

    ctx.restore();
    return true;
  }

  function renderFrameToPngFile(canvas, ctx, frameOpts, outFilePath) {
    var ok = drawCaptionFrame(canvas, ctx, frameOpts);
    if (!ok) return false;
    var dataUrl = canvas.toDataURL("image/png");
    var base64Data = dataUrl.replace(/^data:image\/png;base64,/, "");
    fs.writeFileSync(outFilePath, Buffer.from(base64Data, "base64"));
    return true;
  }

  function mergeEffectiveSettings(baseSettings, clipOverride) {
    if (!clipOverride || typeof clipOverride !== "object") return baseSettings;
    return Object.assign({}, baseSettings, clipOverride);
  }

  function renderTimelineCaptionClips(options) {
    if (!fs || !path || !os) {
      throw new Error("Node.js fs/path/os required for timeline caption rendering.");
    }

    var segments = Array.isArray(options.segments) ? options.segments : [];
    var baseSettings = options.settings || {};
    var clipOverrides = options.clipOverrides || {};
    var language = options.language || "si";
    var presetId = options.presetId || "";
    var cleanFillers = Boolean(options.cleanFillers);
    var localFontMap = options.localFontMap || {};
    var seqWidth = Math.max(320, Number(options.seqWidth) || 1920);
    var seqHeight = Math.max(240, Number(options.seqHeight) || 1080);

    var batchDir;
    if (options.outputDir) {
      batchDir = String(options.outputDir);
      if (!fs.existsSync(batchDir)) {
        fs.mkdirSync(batchDir, { recursive: true });
      }
    } else {
      var rootDir = getRenderSessionRoot();
      if (!fs.existsSync(rootDir)) {
        fs.mkdirSync(rootDir, { recursive: true });
      }
      var batchName = "batch_" + Date.now();
      batchDir = path.join(rootDir, batchName);
      fs.mkdirSync(batchDir, { recursive: true });
      pruneOldBatches(rootDir, batchName);
    }

    var canvas = document.createElement("canvas");
    canvas.width = seqWidth;
    canvas.height = seqHeight;
    var ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("2D Canvas rendering context unavailable.");
    }

    var clips = [];
    var clipIndex = 1;

    segments.forEach(function (seg, segIdx) {
      var segWords = buildWordListForSegment(seg, cleanFillers, language);
      if (segWords.length === 0) return;

      var override = clipOverrides[seg.id] || null;
      var s = mergeEffectiveSettings(baseSettings, override);
      var effPresetId = (override && override.presetId) || presetId;
      var timingOffset = Number(s.timingOffset) || 0;

      var isBoxHighlight = effPresetId === "box-highlight";
      var isTypewriter = effPresetId === "typewriter";
      var isEmphasisZoom = effPresetId === "emphasis-zoom";
      var usesWordStates =
        s.animationStyle === "glow-highlight" ||
        isBoxHighlight ||
        isTypewriter ||
        isEmphasisZoom;

      var anchorYRatio = s.position === "top" ? 0.14 : s.position === "center" ? 0.50 : 0.84;

      var segStart = Math.max(0, (Number(seg.start) || 0) + timingOffset);
      var segEnd = Math.max(segStart + 0.2, (Number(seg.end) || segStart + 1.0) + timingOffset);

      if (usesWordStates && segWords.length > 1) {
        for (var wi = 0; wi < segWords.length; wi++) {
          var wStart = wi === 0
            ? segStart
            : Math.max(segStart, (Number(segWords[wi].start) || segStart) + timingOffset);
          var wEnd = wi === segWords.length - 1
            ? segEnd
            : Math.max(wStart + 0.08, Math.min(segEnd, (Number(segWords[wi + 1].start) || segEnd) + timingOffset));

          if (wEnd <= wStart) continue;

          var clipId = "VOXCAP_" + String(clipIndex).padStart(4, "0");
          var pngPath = path.join(batchDir, clipId + ".png");

          var ok = renderFrameToPngFile(canvas, ctx, {
            settings: s,
            language: language,
            localFontMap: localFontMap,
            words: segWords,
            activeWordIdx: wi,
            visibleCount: isTypewriter ? (wi + 1) : segWords.length,
            isBoxHighlight: isBoxHighlight,
            isEmphasisZoom: isEmphasisZoom
          }, pngPath);

          if (ok) {
            clips.push({
              id: clipId,
              segmentId: seg.id,
              segmentIndex: segIdx,
              wordIndex: wi,
              activeWordIdx: wi,
              visibleCount: isTypewriter ? (wi + 1) : segWords.length,
              presetId: effPresetId,
              pngPath: pngPath,
              startSeconds: Number(wStart.toFixed(3)),
              endSeconds: Number(wEnd.toFixed(3)),
              animationStyle: wi === 0 ? (s.animationStyle || "none") : "none",
              animationSpeed: Number(s.animationSpeed) || 1.0,
              anchorY: anchorYRatio
            });
            clipIndex++;
          }
        }
      } else {
        var singleId = "VOXCAP_" + String(clipIndex).padStart(4, "0");
        var singlePath = path.join(batchDir, singleId + ".png");
        var singleActiveIdx = s.animationStyle === "glow-highlight" ? 0 : -1;
        var singleOk = renderFrameToPngFile(canvas, ctx, {
          settings: s,
          language: language,
          localFontMap: localFontMap,
          words: segWords,
          activeWordIdx: singleActiveIdx,
          visibleCount: segWords.length,
          isBoxHighlight: isBoxHighlight,
          isEmphasisZoom: isEmphasisZoom
        }, singlePath);

        if (singleOk) {
          clips.push({
            id: singleId,
            segmentId: seg.id,
            segmentIndex: segIdx,
            wordIndex: 0,
            activeWordIdx: singleActiveIdx,
            visibleCount: segWords.length,
            presetId: effPresetId,
            pngPath: singlePath,
            startSeconds: Number(segStart.toFixed(3)),
            endSeconds: Number(segEnd.toFixed(3)),
            animationStyle: s.animationStyle || "none",
            animationSpeed: Number(s.animationSpeed) || 1.0,
            anchorY: anchorYRatio
          });
          clipIndex++;
        }
      }
    });

    var manifestPath = path.join(batchDir, "sync_manifest.json");
    fs.writeFileSync(manifestPath, JSON.stringify(clips), "utf8");

    return {
      batchDir: batchDir,
      manifestPath: manifestPath,
      seqWidth: seqWidth,
      seqHeight: seqHeight,
      clips: clips
    };
  }

  /**
   * Renders updated PNG frames ONLY for specified existing timeline clips using cache-busting filenames
   * so Premiere Pro updates those TrackItems directly in place via changeMediaPath().
   */
  function renderInPlaceUpdates(options) {
    if (!fs || !path || !os) {
      throw new Error("Node.js fs/path/os required for in-place caption updates.");
    }

    var targets = Array.isArray(options.targets) ? options.targets : [];
    var segmentsById = {};
    (options.segments || []).forEach(function (seg) {
      segmentsById[seg.id] = seg;
    });

    var baseSettings = options.settings || {};
    var clipOverrides = options.clipOverrides || {};
    var language = options.language || "si";
    var presetId = options.presetId || "";
    var cleanFillers = Boolean(options.cleanFillers);
    var localFontMap = options.localFontMap || {};
    var seqWidth = Math.max(320, Number(options.seqWidth) || 1920);
    var seqHeight = Math.max(240, Number(options.seqHeight) || 1080);

    var outDir = options.batchDir;
    if (!outDir || !fs.existsSync(outDir)) {
      var rootDir = getRenderSessionRoot();
      outDir = path.join(rootDir, "inplace_" + Date.now());
      fs.mkdirSync(outDir, { recursive: true });
    }

    var canvas = document.createElement("canvas");
    canvas.width = seqWidth;
    canvas.height = seqHeight;
    var ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("2D Canvas rendering context unavailable.");
    }

    var stamp = Date.now();
    var updates = [];

    targets.forEach(function (entry, idx) {
      var seg = entry.segment || segmentsById[entry.segmentId];
      if (!seg) return;

      var segWords = buildWordListForSegment(seg, cleanFillers, language);
      if (segWords.length === 0) return;

      var s = mergeEffectiveSettings(baseSettings, clipOverrides[seg.id] || null);
      var effPresetId = (clipOverrides[seg.id] && clipOverrides[seg.id].presetId) || entry.presetId || presetId;
      var isBoxHighlight = effPresetId === "box-highlight";
      var isTypewriter = effPresetId === "typewriter";
      var isEmphasisZoom = effPresetId === "emphasis-zoom";
      var anchorYRatio = s.position === "top" ? 0.14 : s.position === "center" ? 0.50 : 0.84;

      var clipId = entry.id || entry.clipName;
      var newPngPath = path.join(outDir, clipId + "_v" + stamp + "_" + idx + ".png");

      var activeIdx = typeof entry.activeWordIdx === "number"
        ? Math.min(entry.activeWordIdx, segWords.length - 1)
        : (s.animationStyle === "glow-highlight" ? 0 : -1);
      var visCount = isTypewriter && typeof entry.visibleCount === "number"
        ? Math.min(entry.visibleCount, segWords.length)
        : segWords.length;

      var ok = renderFrameToPngFile(canvas, ctx, {
        settings: s,
        language: language,
        localFontMap: localFontMap,
        words: segWords,
        activeWordIdx: activeIdx,
        visibleCount: visCount,
        isBoxHighlight: isBoxHighlight,
        isEmphasisZoom: isEmphasisZoom
      }, newPngPath);

      if (ok) {
        updates.push({
          clipName: clipId,
          segmentId: seg.id,
          pngPath: newPngPath,
          oldPngPath: entry.pngPath || "",
          startSeconds: entry.startSeconds,
          endSeconds: entry.endSeconds,
          animationStyle: entry.animationStyle || "none",
          animationSpeed: Number(s.animationSpeed) || 1.0,
          anchorY: anchorYRatio,
          text: seg.text,
          fmText: (window.VoxFmConverter && window.VoxFmConverter.convertTextForFont)
            ? window.VoxFmConverter.convertTextForFont(seg.text, s.fontFamily, language, false)
            : seg.text
        });
      }
    });

    var updateManifestPath = path.join(outDir, "inplace_manifest_" + stamp + ".json");
    fs.writeFileSync(updateManifestPath, JSON.stringify(updates), "utf8");

    return {
      batchDir: outDir,
      manifestPath: updateManifestPath,
      updates: updates
    };
  }

  window.VoxCaptionRenderer = {
    buildWordListForSegment: buildWordListForSegment,
    resolveDualFonts: resolveDualFonts,
    drawCaptionFrame: drawCaptionFrame,
    renderTimelineCaptionClips: renderTimelineCaptionClips,
    renderInPlaceUpdates: renderInPlaceUpdates
  };
})();
