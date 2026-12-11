/**
 * VoXසිංහල by kxcore — Windows Local PC Font Scanner & Loader (Node.js in CEP)
 * Reads TrueType/OpenType font family names directly from:
 *   1. %WINDIR%\Fonts (System-wide Windows fonts)
 *   2. %LOCALAPPDATA%\Microsoft\Windows\Fonts (Windows 10/11 per-user installed fonts)
 *   3. Any user-browsed .ttf / .otf file on the PC
 * Guarantees compatibility on ANY standard Windows PC without external tools.
 */
(function () {
  var fs = typeof require === "function" ? require("fs") : null;
  var path = typeof require === "function" ? require("path") : null;
  var os = typeof require === "function" ? require("os") : null;

  var cachedFonts = null;
  var injectedStyles = {};

  function readSfntFamilyName(filePath) {
    if (!fs) return null;
    var fd = null;
    try {
      var stat = fs.statSync(filePath);
      var readSize = Math.min(stat.size, 262144); // First 256KB safely covers table directory + name table
      if (readSize < 12) return null;
      var buf = Buffer.allocUnsafe(readSize);
      fd = fs.openSync(filePath, "r");
      fs.readSync(fd, buf, 0, readSize, 0);

      var sfntOffset = 0;
      var tag = buf.toString("ascii", 0, 4);
      if (tag === "ttcf") {
        // TrueType Collection (.ttc): read first font offset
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
        var tblTag = buf.toString("ascii", recOff, recOff + 4);
        if (tblTag === "name") {
          nameTableOffset = buf.readUInt32BE(recOff + 8);
          nameTableLength = buf.readUInt32BE(recOff + 12);
          break;
        }
      }

      if (!nameTableOffset) return null;

      // If name table lies beyond initial read buffer, read it directly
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

      for (var j = 0; j < count; j++) {
        var nr = base + 6 + j * 12;
        if (nr + 12 > nameBuf.length) break;
        var platformID = nameBuf.readUInt16BE(nr);
        var nameID = nameBuf.readUInt16BE(nr + 6);
        if (nameID !== 1 && nameID !== 16) continue;

        var strLen = nameBuf.readUInt16BE(nr + 8);
        var strOff = base + stringOffset + nameBuf.readUInt16BE(nr + 10);
        if (strOff + strLen > nameBuf.length || strLen === 0) continue;

        var decoded = "";
        if (platformID === 3 || platformID === 0) {
          // UTF-16BE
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
        if (nameID === 16 && (!preferredFamily || platformID === 3)) {
          preferredFamily = decoded;
        }
        if (nameID === 1 && (!basicFamily || platformID === 3)) {
          basicFamily = decoded;
        }
      }

      return preferredFamily || basicFamily || null;
    } catch (err) {
      return null;
    } finally {
      if (fd !== null) {
        try { fs.closeSync(fd); } catch (e) {}
      }
    }
  }

  function scanFontDirs(forceRefresh) {
    if (cachedFonts && !forceRefresh) {
      return cachedFonts;
    }
    var universalFallback = [
      "FM Basuru",
      "FM Abhaya",
      "FM Malithi",
      "FM Bindumathi",
      "FM Gemunu",
      "FM Derana",
      "Noto Sans Sinhala",
      "Nirmala UI",
      "Iskoola Pota",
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
        entries: [],
        families: universalFallback
      };
    }

    var dirs = [];
    var winDir = process.env.WINDIR || "C:\\Windows";
    dirs.push({ dir: path.join(winDir, "Fonts"), source: "system" });

    var localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
    dirs.push({ dir: path.join(localAppData, "Microsoft", "Windows", "Fonts"), source: "user" });

    var map = {};
    var entries = [];

    dirs.forEach(function (target) {
      try {
        if (!fs.existsSync(target.dir)) return;
        var files = fs.readdirSync(target.dir);
        for (var i = 0; i < files.length; i++) {
          var fname = files[i];
          if (!/\.(ttf|otf|ttc)$/i.test(fname)) continue;
          var fullPath = path.join(target.dir, fname);
          var family = readSfntFamilyName(fullPath);
          if (!family) {
            family = fname.replace(/\.(ttf|otf|ttc)$/i, "").replace(/[-_]/g, " ");
          }
          var key = family.toLowerCase();
          if (!map[key]) {
            map[key] = true;
            entries.push({
              family: family,
              filePath: fullPath,
              source: target.source
            });
          }
        }
      } catch (e) {}
    });

    entries.sort(function (a, b) {
      // Surface FM legacy fonts first so users see them right at the top
      var aFm = /^fm[\s\-_]/i.test(a.family) ? 0 : 1;
      var bFm = /^fm[\s\-_]/i.test(b.family) ? 0 : 1;
      if (aFm !== bFm) return aFm - bFm;
      return a.family.localeCompare(b.family);
    });

    var families = entries.map(function (e) { return e.family; });
    universalFallback.forEach(function (f) {
      if (!map[f.toLowerCase()]) {
        families.push(f);
      }
    });

    cachedFonts = {
      scanned: entries.length > 0,
      count: entries.length,
      entries: entries,
      families: families
    };
    return cachedFonts;
  }

  function ensureLocalFontCss(family, filePath) {
    if (!family || !filePath || injectedStyles[family]) return;
    try {
      var styleTag = document.getElementById("vox-local-font-faces");
      if (!styleTag) {
        styleTag = document.createElement("style");
        styleTag.id = "vox-local-font-faces";
        document.head.appendChild(styleTag);
      }
      var safeUrl = "file:///" + encodeURI(filePath.replace(/\\/g, "/")).replace(/#/g, "%23").replace(/"/g, "%22");
      var safeFamily = family.replace(/"/g, '\\"');
      styleTag.textContent += '\n@font-face { font-family: "' + safeFamily + '"; src: url("' + safeUrl + '"); }\n';
      injectedStyles[family] = true;
      if (document.fonts && typeof document.fonts.load === "function") {
        document.fonts.load('700 24px "' + safeFamily + '"').then(function () {
          window.dispatchEvent(new CustomEvent("vox-font-loaded", { detail: family }));
        })["catch"](function () {});
      }
    } catch (e) {}
  }

  function inspectFontFile(filePath) {
    var family = readSfntFamilyName(filePath);
    if (!family && path) {
      family = path.basename(filePath).replace(/\.(ttf|otf|ttc)$/i, "");
    }
    if (family) {
      ensureLocalFontCss(family, filePath);
    }
    return family;
  }

  function isFontAvailableInBrowser(family, localFontMap) {
    if (!family) return false;
    if (injectedStyles[family]) return true;
    if (localFontMap && localFontMap[family]) return true;
    try {
      if (typeof document !== "undefined" && document.fonts && typeof document.fonts.check === "function") {
        var safeFamily = String(family).replace(/"/g, '\\"');
        return document.fonts.check('700 16px "' + safeFamily + '"');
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
    scanFontDirs: scanFontDirs,
    ensureLocalFontCss: ensureLocalFontCss,
    inspectFontFile: inspectFontFile,
    isFontAvailableInBrowser: isFontAvailableInBrowser,
    ENGLISH_FONT_DEFAULTS: ENGLISH_FONT_DEFAULTS
  };
})();
