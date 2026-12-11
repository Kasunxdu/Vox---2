/**
 * VoXසිංහල by kxcore — Low-GPU Audio-Only Extractor
 * Extracts a tiny mono 16kHz 24kbps MP3 file directly from the source clip
 * using FFmpeg (-vn skips all video decoding/rendering, minimal CPU/GPU/RAM).
 */
(function () {
  var fs = typeof require === "function" ? require("fs") : null;
  var path = typeof require === "function" ? require("path") : null;
  var os = typeof require === "function" ? require("os") : null;
  var childProcess = typeof require === "function" ? require("child_process") : null;

  var isWindows = (typeof process !== "undefined" && process.platform === "win32") ||
    (typeof navigator !== "undefined" && /Win/i.test(navigator.platform || navigator.userAgent || ""));

  /**
   * Normalizes CEP file:// URLs, %20-encoded strings, surrounding quotes, and mixed slashes
   * into an OS-native filesystem path.
   */
  function normalizeFsPath(rawPath) {
    if (!rawPath || typeof rawPath !== "string") return "";
    var cleaned = rawPath.trim().replace(/^["']+|["']+$/g, "");
    if (!cleaned) return "";

    if (/^file:/i.test(cleaned)) {
      cleaned = cleaned.replace(/^file:\/\/localhost\//i, "file:///");
      if (/^file:\/\/\/[a-zA-Z]:/.test(cleaned)) {
        cleaned = cleaned.replace(/^file:\/\/\//i, "");
      } else if (isWindows && /^file:\/\/[^/]/i.test(cleaned)) {
        // UNC path file://server/share -> \\server\share
        cleaned = "\\\\" + cleaned.replace(/^file:\/\//i, "");
      } else {
        cleaned = cleaned.replace(/^file:\/\//i, "");
      }
      try {
        cleaned = decodeURIComponent(cleaned);
      } catch (e) {
        try {
          cleaned = decodeURI(cleaned);
        } catch (e2) {}
      }
    } else if (/%[0-9a-fA-F]{2}/.test(cleaned)) {
      try {
        cleaned = decodeURIComponent(cleaned);
      } catch (e3) {}
    }

    if (isWindows) {
      // Handle stray leading slash before Windows drive letter (e.g. /C:/Program Files...)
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
        var commonFilesRaw = normalizeFsPath(window.__adobe_cep__.getSystemPath("commonFiles"));
        if (commonFilesRaw) {
          pushRoot(path.join(commonFilesRaw, "Adobe", "CEP", "extensions", "VoXSinhala_by_kxcore"));
        }
      } catch (e) {}
    }

    // Derive <extensionRoot> from client/index.html location (client/index.html -> ..)
    if (typeof window !== "undefined" && window.location && window.location.href && /^file:/i.test(window.location.href)) {
      var htmlPath = normalizeFsPath(window.location.href.split(/[?#]/)[0]);
      if (htmlPath) {
        pushRoot(path.resolve(path.dirname(htmlPath), ".."));
      }
    }

    // Derive <extensionRoot> from Node __dirname if executed inside client/ or client/js/
    if (typeof __dirname === "string" && __dirname) {
      var normDir = normalizeFsPath(__dirname);
      if (normDir) {
        if (/[\\/]client[\\/]js$/i.test(normDir)) {
          pushRoot(path.resolve(normDir, "..", ".."));
        } else if (/[\\/]client$/i.test(normDir)) {
          pushRoot(path.resolve(normDir, ".."));
        } else {
          pushRoot(normDir);
        }
      }
    }

    // Standard Windows Adobe CEP extension directories
    var pf86 = process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
    var pf64 = process.env.ProgramFiles || "C:\\Program Files";
    var appData = process.env.APPDATA || (os ? path.join(os.homedir(), "AppData", "Roaming") : "");

    pushRoot(path.join(pf86, "Common Files", "Adobe", "CEP", "extensions", "VoXSinhala_by_kxcore"));
    pushRoot(path.join(pf64, "Common Files", "Adobe", "CEP", "extensions", "VoXSinhala_by_kxcore"));
    if (appData) {
      pushRoot(path.join(appData, "Adobe", "CEP", "extensions", "VoXSinhala_by_kxcore"));
    }

    return roots;
  }

  function resolveFfmpegBinary(extensionRoot, requestedBin) {
    if (!fs || !path) {
      return isWindows ? "ffmpeg.exe" : "ffmpeg";
    }

    var roots = getExtensionRootCandidates(extensionRoot);
    var candidates = [];
    var reqNorm = normalizeFsPath(requestedBin || "");

    // 1. If a custom path or relative path (other than bare 'ffmpeg' / 'ffmpeg.exe') was supplied, check it first
    if (reqNorm && !/^ffmpeg(\.exe)?$/i.test(reqNorm)) {
      if (path.isAbsolute(reqNorm)) {
        candidates.push(reqNorm);
      } else {
        for (var r = 0; r < roots.length; r++) {
          candidates.push(path.resolve(roots[r], reqNorm));
        }
        candidates.push(path.resolve(process.cwd(), reqNorm));
      }
    }

    // 2. Always prioritize bundled bin\ffmpeg.exe inside the installed CEP extension folder
    for (var i = 0; i < roots.length; i++) {
      candidates.push(path.join(roots[i], "bin", "ffmpeg.exe"));
      candidates.push(path.join(roots[i], "bin", "ffmpeg"));
      candidates.push(path.join(roots[i], "ffmpeg.exe"));
    }

    // 3. Per-user & well-known Windows install locations
    var appData = process.env.APPDATA || (os ? path.join(os.homedir(), "AppData", "Roaming") : "");
    if (appData) {
      candidates.push(path.join(appData, "VoXSinhala_by_kxcore", "bin", "ffmpeg.exe"));
    }
    var localAppData = process.env.LOCALAPPDATA || (os ? path.join(os.homedir(), "AppData", "Local") : "");
    if (localAppData) {
      candidates.push(path.join(localAppData, "Microsoft", "WinGet", "Links", "ffmpeg.exe"));
    }
    candidates.push("C:\\ffmpeg\\bin\\ffmpeg.exe");
    candidates.push("C:\\Program Files\\ffmpeg\\bin\\ffmpeg.exe");
    candidates.push("C:\\Program Files (x86)\\ffmpeg\\bin\\ffmpeg.exe");

    // 4. Explicit scan of system PATH directories so bare 'ffmpeg' / 'ffmpeg.exe' resolves cleanly
    var envPath = process.env.PATH || process.env.Path || "";
    if (envPath) {
      var pathDirs = envPath.split(path.delimiter);
      for (var p = 0; p < pathDirs.length; p++) {
        var dir = normalizeFsPath(pathDirs[p]);
        if (!dir) continue;
        if (isWindows) {
          candidates.push(path.join(dir, "ffmpeg.exe"));
        }
        candidates.push(path.join(dir, "ffmpeg"));
      }
    }

    for (var c = 0; c < candidates.length; c++) {
      if (isExistingFile(candidates[c])) {
        return candidates[c];
      }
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
      var rawDuration = options.durationSec;
      var hasExplicitDuration = rawDuration !== null && typeof rawDuration !== "undefined" && Number(rawDuration) > 0;
      var durationSec = hasExplicitDuration ? Math.max(0.25, Number(rawDuration)) : 0;
      var extensionRoot = options.extensionRoot || "";
      var signal = options.signal;

      if (!mediaPath || !fs.existsSync(mediaPath)) {
        return reject(new Error("Source media file is offline or inaccessible: " + (mediaPath || options.mediaPath)));
      }

      var tempDir = path.join(os.tmpdir(), "VoXSinhala_by_kxcore");
      if (!fs.existsSync(tempDir)) {
        fs.mkdirSync(tempDir, { recursive: true });
      }

      var outFile = path.join(tempDir, "vox_extract_" + Date.now() + ".mp3");
      var ffmpegBin = resolveFfmpegBinary(extensionRoot, options.ffmpegPath);

      // -vn: disable video stream completely (0% GPU decode/render load)
      // -ac 1: mono channel; -ar 16000: 16kHz speech rate; -b:a 24k: fast small upload
      var args = ["-y"];
      if (startSec > 0) {
        args.push("-ss", String(startSec.toFixed(3)));
      }
      if (hasExplicitDuration) {
        args.push("-t", String(durationSec.toFixed(3)));
      }
      args.push(
        "-i", mediaPath,
        "-vn",
        "-ac", "1",
        "-ar", "16000",
        "-b:a", "24k",
        "-f", "mp3",
        outFile
      );

      var settled = false;
      var activeProc = null;
      var abortHandler = function () {
        if (settled) return;
        settled = true;
        try {
          if (activeProc) activeProc.kill("SIGTERM");
        } catch (e) {}
        reject(new Error("Audio extraction cancelled."));
      };

      if (signal) {
        if (signal.aborted) {
          return reject(new Error("Audio extraction cancelled."));
        }
        signal.addEventListener("abort", abortHandler, { once: true });
      }

      function spawnAttempt(binCmd, allowBareFallback) {
        var stderrLog = "";
        var proc = childProcess.spawn(binCmd, args, { windowsHide: true });
        activeProc = proc;

        proc.stderr.on("data", function (chunk) {
          stderrLog += chunk.toString();
        });

        proc.on("error", function (err) {
          if (settled) return;
          if (allowBareFallback && err && err.code === "ENOENT") {
            var altCmd = binCmd === "ffmpeg.exe" ? "ffmpeg" : (binCmd === "ffmpeg" ? "ffmpeg.exe" : "");
            if (altCmd) {
              return spawnAttempt(altCmd, false);
            }
          }
          settled = true;
          if (signal) signal.removeEventListener("abort", abortHandler);
          reject(new Error("Failed to launch FFmpeg (" + binCmd + "). Place ffmpeg.exe in extension/bin or system PATH. Details: " + err.message));
        });

        proc.on("close", function (code) {
          if (settled) return;
          settled = true;
          if (signal) signal.removeEventListener("abort", abortHandler);
          var hasAudioBytes = false;
          try {
            hasAudioBytes = fs.existsSync(outFile) && fs.statSync(outFile).size > 0;
          } catch (eStat) {
            hasAudioBytes = false;
          }
          if (code === 0 && hasAudioBytes) {
            resolve({
              audioFilePath: outFile,
              mimeType: "audio/mp3",
              cleanup: function () {
                try {
                  if (fs.existsSync(outFile)) fs.unlinkSync(outFile);
                } catch (e) {}
              }
            });
          } else if (code === 0 && !hasAudioBytes) {
            reject(new Error("FFmpeg produced an empty audio file — verify the clip/file has an audio stream."));
          } else {
            reject(new Error("FFmpeg audio extraction failed (exit " + code + "): " + stderrLog.slice(-260)));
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
