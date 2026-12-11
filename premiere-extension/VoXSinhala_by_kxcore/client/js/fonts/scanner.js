/**
 * VoXසිංහල by kxcore — Windows SFNT Font Scanner & Exact PostScript Mapper
 * Extracts nameID 6 (PostScript Name e.g. FMBasuru), nameID 16 (Preferred Family), and nameID 1 (Family)
 * directly from Windows system & user font directories and registers @font-face rules with local() + file:///.
 */
(function () {
  var fs = typeof require === "function" ? require("fs") : null;
  var path = typeof require === "function" ? require("path") : null;
  var os = typeof require === "function" ? require("os") : null;

  var cachedFonts = null;
  var injectedKeys = {};

  function readSfntFontMeta(filePath) {
    if (!fs) return null;
    var fd = null;
    try {
      var stat = fs.statSync(filePath);
      var readSize = Math.min(stat.size, 262144);
      if (readSize < 12) return null;
      var buf = Buffer.allocUnsafe(readSize);
      fd = fs.openSync(filePath, "r");
      fs.readSync(fd, buf, 0, readSize, 0);

      var sfntOffset = 0;
      if (buf.toString("ascii", 0, 4) === "ttcf") {
        if (readSize < 16) return null;
        sfntOffset = buf.readUInt32BE(12);
        if (sfntOffset + 12 > readSize) return null;
      }

      var numTables = buf.readUInt16BE(sfntOffset + 4);
      var nameTableOffset = 0;
      var nameTableLength = 0;

      for (var i = 0; i < numTables; i++) {
        var recOff = sfntOffset + 12 + i * 16;
        if (recOff + 16 > readSize) break;
        if (buf.toString("ascii", recOff, recOff + 4) === "name") {
          nameTableOffset = buf.readUInt32BE(recOff + 8);
          nameTableLength = buf.readUInt32BE(recOff + 12);
          break;
        }
      }

      if (!nameTableOffset) return null;

      var nameBuf = buf;
      var base = nameTableOffset;
      if (nameTableOffset + Math.min(nameTableLength, 65536) > readSize) {
        var len = Math.min(nameTableLength, 65536);
        nameBuf = Buffer.allocUnsafe(len);
        fs.readSync(fd, nameBuf, 0, len, nameTableOffset);
        base = 0;
      }

      if (base + 6 > nameBuf.length) return null;
      var count = nameBuf.readUInt16BE(base + 2);
      var stringOffset = nameBuf.readUInt16BE(base + 4);

      var preferredFamily = "";
      var basicFamily = "";
      var postScriptName = "";

      for (var j = 0; j < count; j++) {
        var nr = base + 6 + j * 12;
        if (nr + 12 > nameBuf.length) break;
        var platformID = nameBuf.readUInt16BE(nr);
        var nameID = nameBuf.readUInt16BE(nr + 6);
        if (nameID !== 1 && nameID !== 6 && nameID !== 16) continue;

        var strLen = nameBuf.readUInt16BE(nr + 8);
        var strOff = base + stringOffset + nameBuf.readUInt16BE(nr + 10);
        if (strOff + strLen > nameBuf.length || strLen === 0) continue;

        var decoded = "";
        if (platformID === 3 || platformID === 0) {
          var slice = nameBuf.slice(strOff, strOff + strLen);
          var swapped = Buffer.allocUnsafe(slice.length - (slice.length % 2));
          for (var b = 0; b + 1 < slice.length; b += 2) {
            swapped[b] = slice[b + 1];
            swapped[b + 1] = slice[b];
          }
          decoded = swapped.toString("utf16le").replace(/\0/g, "").trim();
        } else if (platformID === 1) {
          decoded = nameBuf.slice(strOff, strOff + strLen).toString("latin1").replace(/\0/g, "").trim();
        }

        if (!decoded) continue;
        if (nameID === 6 && (!postScriptName || platformID === 3)) {
          postScriptName = decoded;
        }
        if (nameID === 16 && (!preferredFamily || platformID === 3)) {
          preferredFamily = decoded;
        }
        if (nameID === 1 && (!basicFamily || platformID === 3)) {
          basicFamily = decoded;
        }
      }

      var displayFamily = preferredFamily || basicFamily || postScriptName || "";
      if (!displayFamily && !postScriptName) return null;
      return {
        postScriptName: postScriptName || (window.VoxFmFonts ? window.VoxFmFonts.toPostScriptName(displayFamily) : displayFamily),
        displayFamily: displayFamily || postScriptName
      };
    } catch (e) {
      return null;
    } finally {
      if (fd !== null) {
        try { fs.closeSync(fd); } catch (e2) {}
      }
    }
  }

  function scanFontDirs(forceRefresh) {
    if (cachedFonts && !forceRefresh) {
      return cachedFonts;
    }

    var fmPresets = [
      { id: "FMBasuru", label: "FMBasuru (FM Basuru · Primary)" },
      { id: "FMAbhaya", label: "FMAbhaya (FM Abhaya)" },
      { id: "FMMalithi", label: "FMMalithi (FM Malithi)" },
      { id: "FMBindumathi", label: "FMBindumathi (FM Bindumathi)" },
      { id: "FMGemunu", label: "FMGemunu (FM Gemunu)" },
      { id: "FMDerana", label: "FMDerana (FM Derana)" }
    ];

    var universalFallback = [
      "FMBasuru",
      "FMAbhaya",
      "FMMalithi",
      "FMBindumathi",
      "FMGemunu",
      "FMDerana",
      "Noto Sans Sinhala",
      "Iskoola Pota",
      "Nirmala UI",
      "Noto Sans Tamil",
      "Latha",
      "Segoe UI",
      "Montserrat",
      "Inter",
      "Poppins",
      "Roboto",
      "Arial",
      "Abhaya Libre",
      "Gemunu Libre"
    ];

    if (!fs || !path || !os) {
      return {
        scanned: false,
        count: 0,
        entries: [],
        postScriptMap: {},
        families: universalFallback
      };
    }

    var dirs = [];
    var winDir = process.env.WINDIR || "C:\\Windows";
    dirs.push({ dir: path.join(winDir, "Fonts"), source: "system" });

    var localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
    dirs.push({ dir: path.join(localAppData, "Microsoft", "Windows", "Fonts"), source: "user" });

    var seen = {};
    var entries = [];
    var postScriptMap = {};
    var fmUtil = window.VoxFmFonts;

    dirs.forEach(function (target) {
      try {
        if (!fs.existsSync(target.dir)) return;
        var files = fs.readdirSync(target.dir);
        for (var i = 0; i < files.length; i++) {
          var fname = files[i];
          if (!/\.(ttf|otf|ttc)$/i.test(fname)) continue;
          var fullPath = path.join(target.dir, fname);
          var meta = readSfntFontMeta(fullPath);
          var fallbackName = fname.replace(/\.(ttf|otf|ttc)$/i, "").replace(/[-_]/g, " ");
          var displayFamily = (meta && meta.displayFamily) || fallbackName;
          var psName = (meta && meta.postScriptName) || (fmUtil ? fmUtil.toPostScriptName(displayFamily) : displayFamily);

          // For FM legacy fonts, strictly key by PostScript name (e.g. FMBasuru)
          var isFm = fmUtil ? (fmUtil.isFmLegacyFont(psName) || fmUtil.isFmLegacyFont(displayFamily)) : /^fm/i.test(displayFamily);
          var canonicalId = isFm ? (fmUtil ? fmUtil.toPostScriptName(psName || displayFamily) : psName) : displayFamily;
          var key = canonicalId.toLowerCase();

          postScriptMap[canonicalId.toLowerCase()] = fullPath;
          postScriptMap[displayFamily.toLowerCase()] = fullPath;
          if (psName) postScriptMap[psName.toLowerCase()] = fullPath;

          if (!seen[key]) {
            seen[key] = true;
            entries.push({
              id: canonicalId,
              family: canonicalId,
              displayFamily: displayFamily,
              postScriptName: psName,
              isFm: isFm,
              filePath: fullPath,
              source: target.source
            });
          }
        }
      } catch (e) {}
    });

    entries.sort(function (a, b) {
      if (a.isFm !== b.isFm) return a.isFm ? -1 : 1;
      if (a.id === "FMBasuru") return -1;
      if (b.id === "FMBasuru") return 1;
      return a.id.localeCompare(b.id);
    });

    var families = [];
    var familySeen = {};
    entries.forEach(function (e) {
      if (!familySeen[e.id.toLowerCase()]) {
        familySeen[e.id.toLowerCase()] = true;
        families.push(e.id);
      }
    });

    fmPresets.forEach(function (p) {
      if (!familySeen[p.id.toLowerCase()]) {
        familySeen[p.id.toLowerCase()] = true;
        families.unshift(p.id);
      }
    });

    universalFallback.forEach(function (f) {
      if (!familySeen[f.toLowerCase()]) {
        familySeen[f.toLowerCase()] = true;
        families.push(f);
      }
    });

    cachedFonts = {
      scanned: entries.length > 0,
      count: entries.length,
      entries: entries,
      postScriptMap: postScriptMap,
      families: families
    };
    return cachedFonts;
  }

  function ensureLocalFontCss(fontId, filePath, displayAlias) {
    if (!fontId || !filePath) return;
    var key = fontId + "|" + filePath;
    if (injectedKeys[key]) return;
    try {
      var styleTag = document.getElementById("vox-local-font-faces");
      if (!styleTag) {
        styleTag = document.createElement("style");
        styleTag.id = "vox-local-font-faces";
        document.head.appendChild(styleTag);
      }
      var safeUrl = "file:///" + encodeURI(filePath.replace(/\\/g, "/")).replace(/#/g, "%23").replace(/"/g, "%22");
      var safeId = fontId.replace(/"/g, '\\"');
      var alias = displayAlias || (window.VoxFmFonts ? window.VoxFmFonts.getDisplayAlias(fontId) : fontId);
      var safeAlias = String(alias).replace(/"/g, '\\"');
      var rules = '@font-face { font-family: "' + safeId + '"; src: url("' + safeUrl + '"); }\n';
      if (safeAlias && safeAlias !== safeId) {
        rules += '@font-face { font-family: "' + safeAlias + '"; src: url("' + safeUrl + '"); }\n';
      }
      styleTag.textContent += "\n" + rules;
      injectedKeys[key] = true;

      if (document.fonts && typeof document.fonts.load === "function") {
        document.fonts.load('700 24px "' + safeId + '"').then(function () {
          window.dispatchEvent(new CustomEvent("vox-font-loaded", { detail: fontId }));
        })["catch"](function () {});
      }
    } catch (e) {}
  }

  function inspectFontFile(filePath) {
    var meta = readSfntFontMeta(filePath);
    var fmUtil = window.VoxFmFonts;
    var rawName = (meta && (meta.postScriptName || meta.displayFamily)) ||
      (path ? path.basename(filePath).replace(/\.(ttf|otf|ttc)$/i, "") : "");
    if (!rawName) return null;

    var isFm = fmUtil ? (fmUtil.isFmLegacyFont(rawName) || fmUtil.isFmLegacyFont(meta && meta.displayFamily)) : false;
    var canonical = isFm && fmUtil ? fmUtil.toPostScriptName(rawName) : (meta && meta.displayFamily) || rawName;
    ensureLocalFontCss(canonical, filePath, meta && meta.displayFamily);
    return {
      family: canonical,
      postScriptName: (meta && meta.postScriptName) || canonical,
      displayFamily: (meta && meta.displayFamily) || canonical,
      filePath: filePath
    };
  }

  function isFontAvailableInBrowser(fontId, localFontMap) {
    if (!fontId) return false;
    var lower = String(fontId).toLowerCase();
    var fmUtil = window.VoxFmFonts;
    var ps = fmUtil ? fmUtil.toPostScriptName(fontId) : fontId;
    var alias = fmUtil ? fmUtil.getDisplayAlias(fontId) : fontId;

    if (localFontMap && (localFontMap[fontId] || localFontMap[ps] || localFontMap[alias] || localFontMap[lower])) {
      return true;
    }
    if (cachedFonts && cachedFonts.postScriptMap && (cachedFonts.postScriptMap[lower] || cachedFonts.postScriptMap[ps.toLowerCase()])) {
      return true;
    }
    try {
      if (typeof document !== "undefined" && document.fonts && typeof document.fonts.check === "function") {
        if (document.fonts.check('700 16px "' + ps.replace(/"/g, '\\"') + '"')) return true;
        if (document.fonts.check('700 16px "' + alias.replace(/"/g, '\\"') + '"')) return true;
      }
    } catch (e) {}
    return false;
  }

  var ENGLISH_FONT_DEFAULTS = [
    "Segoe UI",
    "Montserrat",
    "Inter",
    "Poppins",
    "Roboto",
    "Arial",
    "Plus Jakarta Sans",
    "Impact",
    "Georgia",
    "JetBrains Mono"
  ];

  window.VoxFontScanner = {
    readSfntFontMeta: readSfntFontMeta,
    scanFontDirs: scanFontDirs,
    ensureLocalFontCss: ensureLocalFontCss,
    inspectFontFile: inspectFontFile,
    isFontAvailableInBrowser: isFontAvailableInBrowser,
    ENGLISH_FONT_DEFAULTS: ENGLISH_FONT_DEFAULTS
  };
})();
