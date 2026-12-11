/**
 * VoXසිංහල by kxcore — Adaptive Word Pacing, Frame Accuracy & Multi-Track Routing Engine
 * Groups speech naturally by acoustic pauses, punctuation, and active sequence frame space
 * instead of forcing rigid 3-word chops, snaps timings to sequence fps, and routes
 * overlapping/fast-following phrases onto upper video track (layer 1).
 */
(function () {
  function snapToFrame(seconds, fps) {
    var safeFps = Number(fps) > 0 ? Number(fps) : 25;
    var val = Math.max(0, Number(seconds) || 0);
    return Number((Math.round(val * safeFps) / safeFps).toFixed(6));
  }

  function snapDurationAtLeastOneFrame(startSec, endSec, fps) {
    var safeFps = Number(fps) > 0 ? Number(fps) : 25;
    var minStep = 1 / safeFps;
    var s = snapToFrame(startSec, safeFps);
    var rawEnd = Math.max(s + minStep, Number(endSec) || s + minStep);
    var e = snapToFrame(rawEnd, safeFps);
    if (e < s + minStep * 0.85) {
      e = snapToFrame(s + minStep, safeFps);
    }
    return { start: s, end: e };
  }

  function cleanFillerWords(text, language) {
    if (!text) return "";
    var out = String(text);
    if (language === "en") {
      out = out.replace(/(^|\s)(um+|uh+|uhh+|erm+|er+|ah+|hmm+)(\.{2,}|…|,|\s|$)/gi, " ");
    } else if (language === "ta") {
      out = out.replace(/(^|\s)(ஆ+|ம்+|உம்+|அஹ்+|ஏ+)(\.{2,}|…|\s|$)/g, " ");
    } else {
      out = out.replace(/(^|\s)(ආ+|ම්+|හ්ම්+|ඒ+|ඌ+|අහ්+)(\.{2,}|…|\s|$)/g, " ");
    }
    return out
      .replace(/\s{2,}/g, " ")
      .replace(/\s+([,.\?!;:])/g, "$1")
      .trim();
  }

  function estimateWordVisualWeight(word) {
    var s = String(word || "").replace(/[\u200C\u200D]/g, "");
    // Sinhala/Tamil combining vowel signs take zero or narrow extra horizontal width
    var stripped = s.replace(/[\u0DCA-\u0DDF\u0BBE-\u0BCD]/g, "");
    return Math.max(1.5, stripped.length * 0.92);
  }

  function getAspectBudget(aspectCategory, maxLines, pacingMode) {
    var lines = maxLines === 1 ? 1 : 2;
    var baseChars = aspectCategory === "9:16" ? 18 : (aspectCategory === "1:1" ? 26 : 36);
    var baseMaxWords = aspectCategory === "9:16" ? 4 : (aspectCategory === "1:1" ? 6 : 8);
    if (lines === 1) {
      baseChars = Math.round(baseChars * 0.72);
      baseMaxWords = Math.max(2, Math.round(baseMaxWords * 0.65));
    }
    if (pacingMode === "tight") {
      baseChars = Math.round(baseChars * 0.72);
      baseMaxWords = Math.max(2, baseMaxWords - 2);
    } else if (pacingMode === "wide") {
      baseChars = Math.round(baseChars * 1.22);
      baseMaxWords = baseMaxWords + 2;
    }
    return {
      maxChars: baseChars,
      maxWords: baseMaxWords
    };
  }

  function interpolateTokensOverAnchors(tokens, anchors, segStart, segEnd, safeFps) {
    var n = tokens.length;
    var m = anchors.length;
    var frameStep = 1 / safeFps;
    var out = [];

    if (m === 1) {
      var a0s = Math.max(0, isFinite(anchors[0].start) ? anchors[0].start : segStart);
      var a0e = Math.max(a0s + frameStep, isFinite(anchors[0].end) ? anchors[0].end : segEnd);
      var weights = tokens.map(function (t) { return estimateWordVisualWeight(t) + 1.0; });
      var sumW = weights.reduce(function (acc, v) { return acc + v; }, 0) || 1;
      var cur = a0s;
      for (var i = 0; i < n; i++) {
        var share = (weights[i] / sumW) * (a0e - a0s);
        var nextCur = i === n - 1 ? a0e : cur + share;
        var sn = snapDurationAtLeastOneFrame(cur, Math.max(cur + frameStep, nextCur), safeFps);
        out.push({ word: tokens[i], start: sn.start, end: sn.end });
        cur = nextCur;
      }
      return out;
    }

    for (var k = 0; k < n; k++) {
      var uStart = k / n;
      var uEnd = (k + 1) / n;
      var idxS = Math.min(m - 1, Math.floor(uStart * m));
      var idxE = Math.min(m - 1, Math.max(idxS, Math.ceil(uEnd * m) - 1));
      var fracS = (uStart * m) - idxS;
      var fracE = (uEnd * m) - idxE;
      var sTime = anchors[idxS].start + Math.max(0, Math.min(1, fracS)) * Math.max(frameStep, anchors[idxS].end - anchors[idxS].start);
      var eTime = anchors[idxE].start + Math.max(0, Math.min(1, fracE)) * Math.max(frameStep, anchors[idxE].end - anchors[idxE].start);
      if (k === 0) sTime = anchors[0].start;
      if (k === n - 1) eTime = Math.max(sTime + frameStep, anchors[m - 1].end);
      var snapped = snapDurationAtLeastOneFrame(sTime, Math.max(sTime + frameStep, eTime), safeFps);
      out.push({ word: tokens[k], start: snapped.start, end: snapped.end });
    }
    return finalizeNonOverlappingWordList(out, safeFps);
  }

  function finalizeNonOverlappingWordList(items, safeFps) {
    var frameStep = 1 / safeFps;
    for (var i = 0; i < items.length; i++) {
      var ws = Math.max(0, Number(items[i].start) || 0);
      var we = Math.max(ws + frameStep, Number(items[i].end) || (ws + frameStep));
      if (i > 0) {
        var prev = items[i - 1];
        if (prev.end > ws) {
          if (ws >= prev.start + frameStep) {
            prev.end = snapToFrame(ws, safeFps);
          } else {
            ws = snapToFrame(prev.start + frameStep, safeFps);
            prev.end = ws;
            we = Math.max(ws + frameStep, we);
          }
        }
      }
      var sn = snapDurationAtLeastOneFrame(ws, we, safeFps);
      items[i].start = sn.start;
      items[i].end = sn.end;
    }
    return items;
  }

  function buildWordTimingsForSegment(seg, cleanFillers, language, fps) {
    var safeFps = Number(fps) > 0 ? Number(fps) : 25;
    var frameStep = 1 / safeFps;
    var rawText = String((seg && seg.text) || "").trim();
    var text = cleanFillers ? cleanFillerWords(rawText, language) : rawText;
    var tokens = text.split(/\s+/).filter(Boolean);
    if (tokens.length === 0) return [];

    var segStart = Math.max(0, Number(seg.start) || 0);
    var segEnd = Math.max(segStart + frameStep, Number(seg.end) || (segStart + tokens.length * 0.28));
    var srcWords = Array.isArray(seg.words) ? seg.words : [];

    if (srcWords.length > 0) {
      var filtered = srcWords.map(function (w) {
        var wt = cleanFillers ? cleanFillerWords(String(w.word || ""), language) : String(w.word || "").trim();
        var ws = Math.max(0, Number(w.start));
        var we = Math.max(ws + frameStep, Number(w.end));
        return {
          word: wt,
          start: ws,
          end: we
        };
      }).filter(function (w) { return w.word.length > 0 && isFinite(w.start) && isFinite(w.end); });

      if (filtered.length === tokens.length) {
        var exactList = [];
        for (var i = 0; i < tokens.length; i++) {
          exactList.push({
            word: tokens[i],
            start: Math.max(0, filtered[i].start),
            end: Math.max(filtered[i].start + frameStep, filtered[i].end)
          });
        }
        return finalizeNonOverlappingWordList(exactList, safeFps);
      }

      if (filtered.length > 0) {
        return interpolateTokensOverAnchors(tokens, filtered, segStart, segEnd, safeFps);
      }
    }

    var totalDur = Math.max(frameStep * tokens.length, segEnd - segStart);
    var weights = tokens.map(function (w) { return estimateWordVisualWeight(w) + 1.1; });
    var sum = weights.reduce(function (a, b) { return a + b; }, 0) || 1;
    var cursor = segStart;
    var normalized = [];
    for (var k = 0; k < tokens.length; k++) {
      var share = (weights[k] / sum) * totalDur;
      var sTime = cursor;
      cursor = k === tokens.length - 1 ? Math.max(sTime + frameStep, segEnd) : (cursor + share);
      var sn = snapDurationAtLeastOneFrame(sTime, Math.max(sTime + frameStep, cursor), safeFps);
      normalized.push({
        word: tokens[k],
        start: sn.start,
        end: sn.end
      });
    }
    return finalizeNonOverlappingWordList(normalized, safeFps);
  }

  /**
   * Assigns trackLayer (0 = primary V+1 track, 1 = upper V+2 track) so fast or overlapping speech
   * never overwrites or truncates the preceding phrase.
   */
  function assignMultiTrackLayers(segments) {
    var track0End = -1;
    var track1End = -1;
    return (segments || []).map(function (seg) {
      var s = Math.max(0, Number(seg.start) || 0);
      var e = Math.max(s + 0.02, Number(seg.end) || s + 0.25);
      var layer = 0;
      if (s < track0End - 0.004) {
        layer = 1;
        track1End = Math.max(track1End, e);
      } else {
        layer = 0;
        track0End = e;
      }
      return Object.assign({}, seg, { trackLayer: layer });
    });
  }

  /**
   * Adaptive Word Pacing: groups raw speech segments & word timings into natural readable phrases
   * matching speech cadence, punctuation, and sequence frame dimensions with zero timestamp drift.
   */
  function paceCaptionSegments(rawSegments, options) {
    var opts = options || {};
    var language = opts.language || "si";
    var cleanFillers = opts.cleanFillers !== false;
    var aspectCategory = opts.aspectCategory || "16:9";
    var maxLines = opts.maxLines || 2;
    var pacingMode = opts.pacingMode || "adaptive"; // "adaptive" | "tight" | "wide"
    var fps = Number(opts.fps) > 0 ? Number(opts.fps) : 25;

    var budget = getAspectBudget(aspectCategory, maxLines, pacingMode);
    var out = [];
    var counter = 1;

    (rawSegments || []).forEach(function (seg) {
      if (!seg) return;
      var words = buildWordTimingsForSegment(seg, cleanFillers, language, fps);
      if (words.length === 0) return;

      var chunk = [];
      var chunkWeight = 0;

      function flushChunk() {
        if (chunk.length === 0) return;
        var snapped = snapDurationAtLeastOneFrame(chunk[0].start, chunk[chunk.length - 1].end, fps);
        out.push({
          id: "seg-" + counter++,
          start: snapped.start,
          end: snapped.end,
          speaker: seg.speaker || "",
          text: chunk.map(function (w) { return w.word; }).join(" "),
          words: chunk.slice(),
          trackLayer: 0
        });
        chunk = [];
        chunkWeight = 0;
      }

      for (var i = 0; i < words.length; i++) {
        var w = words[i];
        var wWeight = estimateWordVisualWeight(w.word) + (chunk.length > 0 ? 1 : 0);

        if (chunk.length > 0) {
          var prevWord = chunk[chunk.length - 1];
          var pauseGap = w.start - prevWord.end;
          var endsClause = /[.!?…෴]$/.test(prevWord.word);
          var endsSoftClause = /[,;:]$/.test(prevWord.word) && chunk.length >= 2;
          var exceedsBudget = (chunkWeight + wWeight > budget.maxChars) || (chunk.length >= budget.maxWords);

          if (pauseGap >= 0.20 || endsClause || (endsSoftClause && chunkWeight >= budget.maxChars * 0.55) || exceedsBudget) {
            flushChunk();
          }
        }

        chunk.push(w);
        chunkWeight += wWeight;
      }
      flushChunk();
    });

    out.sort(function (a, b) { return a.start - b.start; });
    return assignMultiTrackLayers(out);
  }

  window.VoxPacingEngine = {
    snapToFrame: snapToFrame,
    snapDurationAtLeastOneFrame: snapDurationAtLeastOneFrame,
    cleanFillerWords: cleanFillerWords,
    getAspectBudget: getAspectBudget,
    buildWordTimingsForSegment: buildWordTimingsForSegment,
    assignMultiTrackLayers: assignMultiTrackLayers,
    paceCaptionSegments: paceCaptionSegments
  };
})();
