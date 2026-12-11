/**
 * VoXසිංහල by kxcore — Liquid Glass Custom UI Control Bindings
 * Synchronizes translucent Liquid Glass color swatches (orb + hex readout),
 * range sliders, accordion drawers, and frame/ms sync offsets.
 */
(function () {
  function initAccordions() {
    var headers = document.querySelectorAll(".lg-accordion-header");
    for (var i = 0; i < headers.length; i++) {
      (function (btn) {
        btn.addEventListener("click", function () {
          var card = btn.closest(".lg-accordion");
          if (!card) return;
          card.classList.toggle("is-collapsed");
          var arrow = btn.querySelector(".lg-accordion-arrow");
          if (arrow) {
            arrow.textContent = card.classList.contains("is-collapsed") ? "▸" : "▾";
          }
        });
      })(headers[i]);
    }
  }

  function updateColorSwatchVisual(inputId, hexValue) {
    var input = document.getElementById(inputId);
    if (!input) return;
    var wrap = input.closest(".lg-color-pill");
    if (!wrap) return;
    var orb = wrap.querySelector(".lg-color-orb");
    var hexLabel = wrap.querySelector(".lg-color-hex");
    var normHex = String(hexValue || "#FFFFFF").toUpperCase();
    if (orb) {
      orb.style.background = normHex;
      orb.style.boxShadow = "0 0 12px " + normHex + "66, inset 0 1px 1px rgba(255,255,255,0.45)";
    }
    if (hexLabel) {
      hexLabel.textContent = normHex;
    }
  }

  function bindColorSwatch(inputId, onChange) {
    var input = document.getElementById(inputId);
    if (!input) return;
    updateColorSwatchVisual(inputId, input.value);
    input.addEventListener("input", function () {
      updateColorSwatchVisual(inputId, input.value);
      if (typeof onChange === "function") {
        onChange(input.value);
      }
    });
  }

  function updateRangeFill(rangeEl) {
    if (!rangeEl) return;
    var min = parseFloat(rangeEl.min);
    var max = parseFloat(rangeEl.max);
    var val = parseFloat(rangeEl.value);
    if (isNaN(min)) min = 0;
    if (isNaN(max)) max = 100;
    if (isNaN(val)) val = min;
    var pct = max > min ? Math.max(0, Math.min(100, ((val - min) / (max - min)) * 100)) : 0;
    rangeEl.style.setProperty("--lg-pct", pct.toFixed(1) + "%");
  }

  function initAllRangeFills() {
    var ranges = document.querySelectorAll('input[type="range"].lg-range');
    for (var i = 0; i < ranges.length; i++) {
      updateRangeFill(ranges[i]);
      (function (r) {
        r.addEventListener("input", function () { updateRangeFill(r); });
      })(ranges[i]);
    }
  }

  function formatFpsDisplay(fps) {
    var val = Number(fps) > 0 ? Number(fps) : 25;
    if (Math.abs(val - 23.976) < 0.01) return "23.976";
    if (Math.abs(val - 29.97) < 0.01) return "29.97";
    if (Math.abs(val - 59.94) < 0.01) return "59.94";
    return Math.abs(val - Math.round(val)) < 0.01 ? String(Math.round(val)) : val.toFixed(2);
  }

  function formatSyncReadout(msVal, fps) {
    var safeFps = Number(fps) > 0 ? Number(fps) : 25;
    var ms = Math.round(Number(msVal) || 0);
    var frames = Math.round((ms / 1000) * safeFps);
    var signMs = ms >= 0 ? "+" : "";
    var signFr = frames >= 0 ? "+" : "";
    return signMs + ms + "ms (" + signFr + frames + "f @ " + formatFpsDisplay(safeFps) + "fps)";
  }

  window.VoxLiquidControls = {
    initAccordions: initAccordions,
    updateColorSwatchVisual: updateColorSwatchVisual,
    bindColorSwatch: bindColorSwatch,
    updateRangeFill: updateRangeFill,
    initAllRangeFills: initAllRangeFills,
    formatSyncReadout: formatSyncReadout
  };
})();
