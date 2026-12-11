/**
 * VoXසිංහල by kxcore — Inline Word, Phrase & Timestamp Editor
 * Allows clicking any caption clip (or multi-selecting) for Selected-Clip-Only live editing
 * and directly editing individual words or timestamps without regenerating anything.
 */
(function () {
  function render(options) {
    var listEl = document.getElementById("transcriptList");
    if (!listEl) return;
    listEl.innerHTML = "";

    var segments = options.segments || [];
    var selectedIds = options.selectedSegmentIds || [];
    var clipOverrides = options.clipOverrides || {};
    var language = options.language || "si";
    var fps = Number(options.fps) > 0 ? Number(options.fps) : 25;
    var cleanFillers = options.cleanFillers !== false;
    var autoCodeSwitch = options.autoCodeSwitch !== false;
    var fm = window.VoxFmFonts;
    var pacing = window.VoxPacingEngine;

    if (segments.length === 0) {
      var empty = document.createElement("div");
      empty.className = "lg-empty-msg";
      empty.textContent = "No captions yet — select a source range and click Generate.";
      listEl.appendChild(empty);
      return;
    }

    segments.forEach(function (seg, idx) {
      var isSelected = selectedIds.indexOf(seg.id) !== -1;
      var hasOverride = Boolean(clipOverrides[seg.id]);
      var hasMixed = Boolean(language !== "en" && autoCodeSwitch && fm && fm.containsEnglishTokens(seg.text));
      var words = pacing
        ? pacing.buildWordTimingsForSegment(seg, cleanFillers, language, fps)
        : (seg.words || []);

      var card = document.createElement("div");
      card.className = "lg-transcript-row" + (isSelected ? " is-selected" : "");
      card.addEventListener("click", function (ev) {
        var tag = ev.target && ev.target.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "BUTTON") return;
        options.onToggleSelect(seg.id, ev.ctrlKey || ev.metaKey || ev.shiftKey);
      });

      var topBar = document.createElement("div");
      topBar.className = "lg-transcript-top";

      var badgeWrap = document.createElement("div");
      badgeWrap.className = "lg-badge-row";

      var idxBadge = document.createElement("span");
      idxBadge.className = "lg-mono-badge";
      idxBadge.textContent = "#" + (idx + 1);
      badgeWrap.appendChild(idxBadge);

      var trackBadge = document.createElement("span");
      trackBadge.className = "lg-track-chip" + (Number(seg.trackLayer) > 0 ? " is-upper" : "");
      trackBadge.textContent = Number(seg.trackLayer) > 0 ? "V+2 Upper" : "V+1";
      badgeWrap.appendChild(trackBadge);

      if (hasMixed) {
        var dfBadge = document.createElement("span");
        dfBadge.className = "lg-soft-chip";
        dfBadge.textContent = "Dual-Font";
        badgeWrap.appendChild(dfBadge);
      }
      if (hasOverride) {
        var ovBadge = document.createElement("span");
        ovBadge.className = "lg-soft-chip is-accent";
        ovBadge.textContent = "Custom Style";
        badgeWrap.appendChild(ovBadge);
      }

      var timeControls = document.createElement("div");
      timeControls.className = "lg-time-inputs";

      var inInput = document.createElement("input");
      inInput.type = "number";
      inInput.step = (1 / fps).toFixed(3);
      inInput.value = Number(seg.start).toFixed(2);
      inInput.className = "lg-num-input";
      inInput.title = "Clip start (seconds)";
      inInput.addEventListener("change", function () {
        var nextS = Math.max(0, parseFloat(inInput.value) || 0);
        options.onUpdateSegmentTiming(seg.id, nextS, Math.max(nextS + 0.12, seg.end));
      });

      var sep = document.createElement("span");
      sep.className = "lg-muted";
      sep.textContent = "→";

      var outInput = document.createElement("input");
      outInput.type = "number";
      outInput.step = (1 / fps).toFixed(3);
      outInput.value = Number(seg.end).toFixed(2);
      outInput.className = "lg-num-input";
      outInput.title = "Clip end (seconds)";
      outInput.addEventListener("change", function () {
        var nextE = Math.max(seg.start + 0.12, parseFloat(outInput.value) || 0.5);
        options.onUpdateSegmentTiming(seg.id, seg.start, nextE);
      });

      var delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "lg-icon-btn";
      delBtn.textContent = "×";
      delBtn.title = "Remove caption line";
      delBtn.addEventListener("click", function (ev) {
        ev.stopPropagation();
        options.onDeleteSegment(seg.id);
      });

      timeControls.appendChild(inInput);
      timeControls.appendChild(sep);
      timeControls.appendChild(outInput);
      timeControls.appendChild(delBtn);

      topBar.appendChild(badgeWrap);
      topBar.appendChild(timeControls);

      // Phrase text inline editor
      var textInput = document.createElement("textarea");
      textInput.rows = 2;
      textInput.className = "lg-seg-textarea";
      textInput.value = seg.text;
      textInput.addEventListener("focus", function () {
        if (!isSelected) options.onToggleSelect(seg.id, false);
      });
      textInput.addEventListener("input", function () {
        options.onUpdateSegmentText(seg.id, textInput.value);
      });

      // Inline word chips with per-word editable word text
      var wordRail = document.createElement("div");
      wordRail.className = "lg-word-rail";
      words.forEach(function (wObj, wIdx) {
        var chip = document.createElement("div");
        chip.className = "lg-word-chip";

        var wordEdit = document.createElement("input");
        wordEdit.type = "text";
        wordEdit.value = wObj.word;
        wordEdit.className = "lg-word-input";
        wordEdit.size = Math.max(2, Math.min(18, String(wObj.word || "").length + 1));
        wordEdit.title = wObj.start.toFixed(2) + "s → " + wObj.end.toFixed(2) + "s";
        wordEdit.addEventListener("focus", function () {
          if (!isSelected) options.onToggleSelect(seg.id, false);
        });
        wordEdit.addEventListener("change", function () {
          options.onUpdateSingleWord(seg.id, wIdx, wordEdit.value);
        });

        var tsTag = document.createElement("span");
        tsTag.className = "lg-word-ts";
        tsTag.textContent = wObj.start.toFixed(2) + "s";

        chip.appendChild(wordEdit);
        chip.appendChild(tsTag);
        wordRail.appendChild(chip);
      });

      card.appendChild(topBar);
      card.appendChild(textInput);
      card.appendChild(wordRail);
      listEl.appendChild(card);
    });
  }

  window.VoxTranscriptEditor = {
    render: render
  };
})();
