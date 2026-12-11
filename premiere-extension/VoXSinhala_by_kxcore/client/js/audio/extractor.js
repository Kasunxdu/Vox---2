/**
 * VoXසිංහල by kxcore — Low-GPU Audio-Only Extractor (16kHz Mono MP3 via FFmpeg)
 */
(function () {
  var fs = typeof require === "function" ? require("fs") : null;
  var path = typeof require === "function" ? require("path") : null;
  var os = typeof require === "function" ? require("os") : null;
  var childProcess = typeof require === "function" ? require("child_process") : null;

  var isWindows = (typeof process !== "undefined" && process.platform === "win32") ||
    (typeof navigator !== "undefined" && /Win/i.test(navigator.platform || navigator.userAgent || ""));

  function normalizeFsPath(rawPath) {
    if (!rawPath || typeof rawPath !== "string") return "";
    var cleaned = rawPath.trim().replace(/^["']+|["']+$/g, "");
    if (!cleaned) return "";

    if (/^file:/i.test(cleaned)) {
      cleaned = cleaned.replace(/^file:\/\/localhost\//i, "file:///");
      if (/^file:\/\/\/[a-zA-Z]:/.test(cleaned)) {
        cleaned = cleaned.replace(/^file:\/\/\//i, "");
      } else if (isWindows && /^file:\/\/[^/]/i.test(cleaned)) {
        cleaned = "\\\\" + cleaned.replace(/^file:\/\//i, "");
      } else {
        cleaned = cleaned.replace(/^file:\/\//i, "");
      }
      try { cleaned = decodeURIComponent(cleaned); } catch (e) {}
    } else if (/%[0-9a-fA-F]{2}/.test(cleaned)) {
      try { cleaned = decodeURIComponent(cleaned); } catch (e2) {}
    }

    if (isWindows) {
      cleaned = cleaned.replace(/^\/+([a-zA-Z]:)/, "$1");
    }

    if (path) {
      cleaned = path.normalize(cleaned);
      if (cleaned.length > 3 && (cleaned.slice(-1) === "\\" || cleaned.slice(-1) === "/")) {
        cleaned = cleaned.slice(0, -1);
      }
    }
    return cleaned;
  }

  function isExistingFile(filePath) {
    if (!fs || !filePath) return false;
    try {
      return fs.existsSync(filePath) && fs.statSync(filePath).isFile();
    } catch (e) {
      return false;
    }
  }

  function getExtensionRootCandidates(explicitRoot) {
    if (!path) return [];
    var seen = {};
    var roots = [];

    function pushRoot(raw) {
      var norm = normalizeFsPath(raw);
      if (!norm) return;
      var key = isWindows ? norm.toLowerCase() : norm;
      if (!seen[key]) {
        seen[key] = true;
        roots.push(norm);
      }
    }

    pushRoot(explicitRoot);
    if (typeof window !== "undefined" && window.__adobe_cep__ && typeof window.__adobe_cep__.getSystemPath === "function") {
      try {
        pushRoot(window.__adobe_cep__.getSystemPath("extension"));
        var cf = normalizeFsPath(window.__adobe_cep__.getSystemPath("commonFiles"));
        if (cf) pushRoot(path.join(cf, "Adobe", "CEP", "extensions", "VoXSinhala_by_kxcore"));
      } catch (e) {}
    }

    if (typeof window !== "undefined" && window.location && /^file:/i.test(window.location.href || "")) {
      var htmlPath = normalizeFsPath(window.location.href.split(/[?#]/)[0]);
      if (htmlPath) pushRoot(path.resolve(path.dirname(htmlPath), ".."));
    }

    var pf86 = process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
    var pf64 = process.env.ProgramFiles || "C:\\Program Files";
    var appData = process.env.APPDATA || (os ? path.join(os.homedir(), "AppData", "Roaming") : "");
    pushRoot(path.join(pf86, "Common Files", "Adobe", "CEP", "extensions", "VoXSinhala_by_kxcore"));
    pushRoot(path.join(pf64, "Common Files", "Adobe", "CEP", "extensions", "VoXSinhala_by_kxcore"));
    if (appData) pushRoot(path.join(appData, "Adobe", "CEP", "extensions", "VoXSinhala_by_kxcore"));
    return roots;
  }

  function resolveFfmpegBinary(extensionRoot, requestedBin) {
    if (!fs || !path) return isWindows ? "ffmpeg.exe" : "ffmpeg";
    var roots = getExtensionRootCandidates(extensionRoot);
    var candidates = [];
    var reqNorm = normalizeFsPath(requestedBin || "");

    if (reqNorm && !/^ffmpeg(\.exe)?$/i.test(reqNorm)) {
      if (path.isAbsolute(reqNorm)) candidates.push(reqNorm);
      else roots.forEach(function (r) { candidates.push(path.resolve(r, reqNorm)); });
    }

    roots.forEach(function (r) {
      candidates.push(path.join(r, "bin", "ffmpeg.exe"));
      candidates.push(path.join(r, "bin", "ffmpeg"));
      candidates.push(path.join(r, "ffmpeg.exe"));
    });

    var appData = process.env.APPDATA || (os ? path.join(os.homedir(), "AppData", "Roaming") : "");
    if (appData) candidates.push(path.join(appData, "VoXSinhala_by_kxcore", "bin", "ffmpeg.exe"));
    candidates.push("C:\\ffmpeg\\bin\\ffmpeg.exe");
    candidates.push("C:\\Program Files\\ffmpeg\\bin\\ffmpeg.exe");

    var envPath = process.env.PATH || process.env.Path || "";
    if (envPath) {
      envPath.split(path.delimiter).forEach(function (dirRaw) {
        var dir = normalizeFsPath(dirRaw);
        if (!dir) return;
        if (isWindows) candidates.push(path.join(dir, "ffmpeg.exe"));
        candidates.push(path.join(dir, "ffmpeg"));
      });
    }

    for (var i = 0; i < candidates.length; i++) {
      if (isExistingFile(candidates[i])) return candidates[i];
    }
    return isWindows ? "ffmpeg.exe" : "ffmpeg";
  }

  function extractAudioOnly(options) {
    return new Promise(function (resolve, reject) {
      if (!childProcess || !fs || !path || !os) {
        return reject(new Error("Node.js runtime modules are required for audio extraction."));
      }

      var mediaPath = normalizeFsPath(options.mediaPath);
      var startSec = Math.max(0, Number(options.startSec) || 0);
      var rawDur = options.durationSec;
      var hasDur = rawDur !== null && typeof rawDur !== "undefined" && Number(rawDur) > 0;
      var durationSec = hasDur ? Math.max(0.25, Number(rawDur)) : 0;
      var signal = options.signal;

      if (!mediaPath || !fs.existsSync(mediaPath)) {
        return reject(new Error("Source media file not found: " + (mediaPath || options.mediaPath)));
      }

      var tempDir = path.join(os.tmpdir(), "VoXSinhala_by_kxcore");
      if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });

      var outFile = path.join(tempDir, "vox_extract_" + Date.now() + ".mp3");
      var ffmpegBin = resolveFfmpegBinary(options.extensionRoot || "", options.ffmpegPath);

      var args = ["-y"];
      if (startSec > 0) args.push("-ss", String(startSec.toFixed(3)));
      if (hasDur) args.push("-t", String(durationSec.toFixed(3)));
      args.push("-i", mediaPath, "-vn", "-ac", "1", "-ar", "16000", "-b:a", "24k", "-f", "mp3", outFile);

      var settled = false;
      var activeProc = null;
      function onAbort() {
        if (settled) return;
        settled = true;
        try { if (activeProc) activeProc.kill("SIGTERM"); } catch (e) {}
        reject(new Error("Audio extraction cancelled."));
      }

      if (signal) {
        if (signal.aborted) return reject(new Error("Audio extraction cancelled."));
        signal.addEventListener("abort", onAbort, { once: true });
      }

      function spawnAttempt(binCmd, allowFallback) {
        var stderrLog = "";
        var proc = childProcess.spawn(binCmd, args, { windowsHide: true });
        activeProc = proc;
        proc.stderr.on("data", function (c) { stderrLog += c.toString(); });

        proc.on("error", function (err) {
          if (settled) return;
          if (allowFallback && err && err.code === "ENOENT") {
            return spawnAttempt(binCmd === "ffmpeg.exe" ? "ffmpeg" : "ffmpeg.exe", false);
          }
          settled = true;
          if (signal) signal.removeEventListener("abort", onAbort);
          reject(new Error("Failed to launch FFmpeg (" + binCmd + "): " + err.message));
        });

        proc.on("close", function (code) {
          if (settled) return;
          settled = true;
          if (signal) signal.removeEventListener("abort", onAbort);
          var okBytes = false;
          try { okBytes = fs.existsSync(outFile) && fs.statSync(outFile).size > 0; } catch (e) {}
          if (code === 0 && okBytes) {
            resolve({
              audioFilePath: outFile,
              mimeType: "audio/mp3",
              cleanup: function () {
                try { if (fs.existsSync(outFile)) fs.unlinkSync(outFile); } catch (e2) {}
              }
            });
          } else {
            reject(new Error("FFmpeg failed (exit " + code + "): " + stderrLog.slice(-240)));
          }
        });
      }

      spawnAttempt(ffmpegBin, /^ffmpeg(\.exe)?$/i.test(ffmpegBin));
    });
  }

  window.VoxAudioExtractor = {
    normalizeFsPath: normalizeFsPath,
    resolveFfmpegBinary: resolveFfmpegBinary,
    extractAudioOnly: extractAudioOnly
  };
})();
