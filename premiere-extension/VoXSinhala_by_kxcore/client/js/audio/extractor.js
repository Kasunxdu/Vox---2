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

      var outFile = path.join(tempDir, "vox_extract_" + Date.now() + ".wav");
      var ffmpegBin = resolveFfmpegBinary(options.extensionRoot || "", options.ffmpegPath);

      // Sample-accurate seeking: coarse fast jump to (startSec - 3s) before -i,
      // then sample-exact -ss and -t AFTER -i into uncompressed 16kHz mono PCM WAV (zero encoder delay).
      var args = ["-y"];
      var coarseSec = startSec > 3.0 ? (startSec - 3.0) : 0;
      var fineSec = startSec - coarseSec;
      if (coarseSec > 0) {
        args.push("-ss", String(coarseSec.toFixed(6)));
      }
      args.push("-i", mediaPath);
      if (fineSec > 0.0005) {
        args.push("-ss", String(fineSec.toFixed(6)));
      }
      if (hasDur) {
        args.push("-t", String(durationSec.toFixed(6)));
      }
      args.push("-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", "-f", "wav", outFile);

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
          try { okBytes = fs.existsSync(outFile) && fs.statSync(outFile).size > 44; } catch (e) {}
          if (code === 0 && okBytes) {
            var durMeasured = measureWavDurationSeconds(outFile);
            resolve({
              audioFilePath: outFile,
              mimeType: "audio/wav",
              durationSec: durMeasured > 0 ? durMeasured : durationSec,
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

  function parseWavDataLayout(buf) {
    if (!buf || buf.length < 44) return null;
    if (buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") return null;
    var offset = 12;
    var sampleRate = 16000;
    var channels = 1;
    var bitsPerSample = 16;
    var dataStart = -1;
    var dataSize = 0;

    while (offset + 8 <= buf.length) {
      var chunkId = buf.toString("ascii", offset, offset + 4);
      var chunkSize = buf.readUInt32LE(offset + 4);
      var bodyStart = offset + 8;
      if (chunkId === "fmt " && chunkSize >= 16 && bodyStart + 16 <= buf.length) {
        channels = buf.readUInt16LE(bodyStart + 2);
        sampleRate = buf.readUInt32LE(bodyStart + 4);
        bitsPerSample = buf.readUInt16LE(bodyStart + 14);
      } else if (chunkId === "data") {
        dataStart = bodyStart;
        dataSize = Math.min(chunkSize, buf.length - bodyStart);
        break;
      }
      offset = bodyStart + chunkSize + (chunkSize % 2);
    }

    if (dataStart < 0 || dataSize <= 0) return null;
    var bytesPerSample = Math.max(1, Math.floor((bitsPerSample / 8) * channels));
    var totalSamples = Math.floor(dataSize / bytesPerSample);
    return {
      sampleRate: sampleRate || 16000,
      channels: channels || 1,
      bitsPerSample: bitsPerSample || 16,
      bytesPerSample: bytesPerSample,
      dataStart: dataStart,
      dataSize: totalSamples * bytesPerSample,
      totalSamples: totalSamples
    };
  }

  function measureWavDurationSeconds(wavPath) {
    if (!fs || !wavPath) return 0;
    try {
      var buf = fs.readFileSync(wavPath);
      var layout = parseWavDataLayout(buf);
      if (!layout || !layout.sampleRate) return 0;
      return layout.totalSamples / layout.sampleRate;
    } catch (e) {
      return 0;
    }
  }

  function buildPcm16WavBuffer(pcmSlice, sampleRate, channels) {
    var hdr = Buffer.alloc(44);
    var ch = channels || 1;
    var sr = sampleRate || 16000;
    var byteRate = sr * ch * 2;
    hdr.write("RIFF", 0, 4, "ascii");
    hdr.writeUInt32LE(36 + pcmSlice.length, 4);
    hdr.write("WAVE", 8, 4, "ascii");
    hdr.write("fmt ", 12, 4, "ascii");
    hdr.writeUInt32LE(16, 16);
    hdr.writeUInt16LE(1, 20);
    hdr.writeUInt16LE(ch, 22);
    hdr.writeUInt32LE(sr, 24);
    hdr.writeUInt32LE(byteRate, 28);
    hdr.writeUInt16LE(ch * 2, 32);
    hdr.writeUInt16LE(16, 34);
    hdr.write("data", 36, 4, "ascii");
    hdr.writeUInt32LE(pcmSlice.length, 40);
    return Buffer.concat([hdr, pcmSlice]);
  }

  /**
   * Splits a WAV file into ~20s silence-anchored windows so Gemini word timestamps
   * never accumulate long-audio drift. Each chunk preserves exact sample-level windowStartSec.
   */
  function splitWavIntoSyncChunks(wavPath, maxChunkSec) {
    var targetSec = Number(maxChunkSec) > 8 ? Number(maxChunkSec) : 20;
    if (!fs || !path || !os || !wavPath || !fs.existsSync(wavPath)) {
      return [{ audioFilePath: wavPath, mimeType: "audio/wav", windowStartSec: 0, windowDurationSec: 0, cleanup: function () {} }];
    }

    var buf = fs.readFileSync(wavPath);
    var layout = parseWavDataLayout(buf);
    if (!layout || layout.bitsPerSample !== 16) {
      var fallbackDur = measureWavDurationSeconds(wavPath);
      return [{ audioFilePath: wavPath, mimeType: "audio/wav", windowStartSec: 0, windowDurationSec: fallbackDur, cleanup: function () {} }];
    }

    var totalDur = layout.totalSamples / layout.sampleRate;
    if (totalDur <= targetSec + 2.5) {
      return [{ audioFilePath: wavPath, mimeType: "audio/wav", windowStartSec: 0, windowDurationSec: totalDur, cleanup: function () {} }];
    }

    var tempDir = path.join(os.tmpdir(), "VoXSinhala_by_kxcore");
    if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });

    var sr = layout.sampleRate;
    var bps = layout.bytesPerSample;
    var totalSamples = layout.totalSamples;
    var winHalfSamples = Math.round(0.025 * sr); // 50ms RMS window
    var searchRadiusSamples = Math.round(2.5 * sr);

    var chunks = [];
    var cursorSample = 0;
    var chunkIndex = 0;

    while (cursorSample < totalSamples) {
      var remainingSamples = totalSamples - cursorSample;
      var splitSample = totalSamples;

      if (remainingSamples > Math.round((targetSec + 2.5) * sr)) {
        var ideal = cursorSample + Math.round(targetSec * sr);
        var minSearch = Math.max(cursorSample + Math.round(10 * sr), ideal - searchRadiusSamples);
        var maxSearch = Math.min(totalSamples - Math.round(4 * sr), ideal + searchRadiusSamples);
        var bestSample = ideal;
        var bestEnergy = Infinity;
        var step = Math.max(1, Math.round(0.02 * sr));

        for (var s = minSearch; s <= maxSearch; s += step) {
          var energy = 0;
          var count = 0;
          var lo = Math.max(0, s - winHalfSamples);
          var hi = Math.min(totalSamples - 1, s + winHalfSamples);
          for (var k = lo; k <= hi; k += 4) {
            var val = buf.readInt16LE(layout.dataStart + k * bps);
            energy += val * val;
            count++;
          }
          var meanSq = count > 0 ? (energy / count) : Infinity;
          if (meanSq < bestEnergy) {
            bestEnergy = meanSq;
            bestSample = s;
          }
        }
        splitSample = bestSample;
      }

      var byteFrom = layout.dataStart + cursorSample * bps;
      var byteTo = layout.dataStart + splitSample * bps;
      var pcmSlice = buf.slice(byteFrom, byteTo);
      var chunkPath = path.join(tempDir, "vox_chunk_" + Date.now() + "_" + (chunkIndex++) + ".wav");
      fs.writeFileSync(chunkPath, buildPcm16WavBuffer(pcmSlice, sr, layout.channels));

      chunks.push({
        audioFilePath: chunkPath,
        mimeType: "audio/wav",
        windowStartSec: cursorSample / sr,
        windowDurationSec: (splitSample - cursorSample) / sr,
        cleanup: (function (p) {
          return function () {
            try { if (fs.existsSync(p)) fs.unlinkSync(p); } catch (e) {}
          };
        })(chunkPath)
      });

      cursorSample = splitSample;
    }

    return chunks;
  }

  window.VoxAudioExtractor = {
    normalizeFsPath: normalizeFsPath,
    resolveFfmpegBinary: resolveFfmpegBinary,
    extractAudioOnly: extractAudioOnly,
    splitWavIntoSyncChunks: splitWavIntoSyncChunks,
    measureWavDurationSeconds: measureWavDurationSeconds
  };
})();
