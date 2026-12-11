/**
 * VoXසිංහල by kxcore — Gemini Speech Transcription & Word-Level Alignment Service
 * Uses Gemini speech transcription mode + accurate word-level timestamps and feeds
 * natural speech phrases into VoxPacingEngine (never rigid fixed 3-word slicing).
 */
(function () {
  var fs = typeof require === "function" ? require("fs") : null;
  var https = typeof require === "function" ? require("https") : null;

  function httpsPostJson(urlString, bodyObj, signal) {
    return new Promise(function (resolve, reject) {
      if (!https) {
        return reject(new Error("Node.js https module is unavailable. Ensure --enable-nodejs is enabled."));
      }
      var url = new URL(urlString);
      var payload = JSON.stringify(bodyObj);

      var req = https.request(
        {
          hostname: url.hostname,
          path: url.pathname + url.search,
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Content-Length": Buffer.byteLength(payload)
          }
        },
        function (res) {
          var chunks = [];
          res.on("data", function (d) { chunks.push(d); });
          res.on("end", function () {
            var raw = Buffer.concat(chunks).toString("utf8");
            try {
              var parsed = JSON.parse(raw);
              if (res.statusCode >= 400) {
                var apiMsg = (parsed && parsed.error && parsed.error.message) ? parsed.error.message : ("HTTP " + res.statusCode);
                if (res.statusCode === 401 || res.statusCode === 403) {
                  return reject(new Error("Gemini API key rejected (" + res.statusCode + "): " + apiMsg));
                }
                if (res.statusCode === 404) {
                  return reject(new Error("Gemini model unavailable (404): " + apiMsg));
                }
                if (res.statusCode === 429) {
                  return reject(new Error("Gemini quota/rate limit reached (429): " + apiMsg));
                }
                return reject(new Error(apiMsg));
              }
              resolve(parsed);
            } catch (e) {
              reject(new Error("Invalid JSON from Gemini API (HTTP " + res.statusCode + ")"));
            }
          });
        }
      );

      req.setTimeout(120000, function () {
        req.destroy(new Error("Gemini API request timed out after 120s."));
      });
      req.on("error", reject);

      if (signal) {
        if (signal.aborted) {
          req.destroy();
          return reject(new Error("Transcription cancelled by user."));
        }
        signal.addEventListener("abort", function () {
          req.destroy();
          reject(new Error("Transcription cancelled by user."));
        }, { once: true });
      }

      req.write(payload);
      req.end();
    });
  }

  function buildLanguageInstruction(language, autoCodeSwitch) {
    if (language === "en") {
      return "Transcribe the spoken English speech in this audio accurately with natural punctuation.";
    }
    var codeSwitchRule = autoCodeSwitch !== false
      ? " CODE-SWITCHING RULE: Keep any spoken English words, brand names, tech terms, or English phrases in standard English Latin script (e.g., Premiere Pro, YouTube, Video, Subscribe, 4K, OK) — NEVER transliterate English words into native script."
      : "";
    if (language === "ta") {
      return "Transcribe the spoken Tamil speech accurately into clean Tamil Unicode script (தமிழ் யூனிகோட்) with natural punctuation." + codeSwitchRule;
    }
    return "Transcribe the spoken Sinhala speech accurately into clean Sinhala Unicode script (සිංහල යුනිකෝඩ්) with natural punctuation." + codeSwitchRule;
  }

  function buildTimestampResponseSchema() {
    return {
      type: "OBJECT",
      properties: {
        segments: {
          type: "ARRAY",
          items: {
            type: "OBJECT",
            properties: {
              start: { type: "NUMBER" },
              end: { type: "NUMBER" },
              speaker: { type: "STRING" },
              text: { type: "STRING" },
              words: {
                type: "ARRAY",
                items: {
                  type: "OBJECT",
                  properties: {
                    word: { type: "STRING" },
                    start: { type: "NUMBER" },
                    end: { type: "NUMBER" }
                  },
                  required: ["word", "start", "end"]
                }
              }
            },
            required: ["start", "end", "text"]
          }
        }
      },
      required: ["segments"]
    };
  }

  async function testConnection(apiKey, model) {
    if (!apiKey || !apiKey.trim()) throw new Error("Missing Gemini API key.");
    var cfg = window.VoxConfig;
    var targetModel = cfg ? cfg.normalizeModelId(model) : (model || "gemini-3.5-transcribe");
    var probeModel = targetModel === "gemini-3.5-transcribe" ? "gemini-3.5-flash-lite" : targetModel;
    var endpoint = "https://generativelanguage.googleapis.com/v1beta/models/" +
      encodeURIComponent(probeModel) + ":generateContent?key=" + encodeURIComponent(apiKey.trim());

    var response = await httpsPostJson(endpoint, {
      contents: [{ parts: [{ text: "Reply with OK only." }] }],
      generationConfig: { maxOutputTokens: 64 }
    });

    var text = response && response.candidates && response.candidates[0] &&
      response.candidates[0].content && response.candidates[0].content.parts &&
      response.candidates[0].content.parts[0] && response.candidates[0].content.parts[0].text;
    return { ok: true, model: targetModel, probeModel: probeModel, reply: (text || "OK").trim() };
  }

  function parseTimestampSec(val) {
    if (typeof val === "number") return isFinite(val) ? val : NaN;
    var s = String(val || "").trim();
    if (!s) return NaN;
    if (/^\d+(\.\d+)?$/.test(s)) return parseFloat(s);
    var parts = s.split(":");
    if (parts.length === 2 || parts.length === 3) {
      var secs = 0;
      for (var i = 0; i < parts.length; i++) {
        var n = parseFloat(parts[i].replace(",", "."));
        if (isNaN(n)) return NaN;
        secs = secs * 60 + n;
      }
      return secs;
    }
    return NaN;
  }

  async function requestTimedAlignment(apiKey, alignModel, mimeType, base64Audio, referenceTranscript, langInstruction, windowDurationSec, signal) {
    var endpoint = "https://generativelanguage.googleapis.com/v1beta/models/" +
      encodeURIComponent(alignModel) + ":generateContent?key=" + encodeURIComponent(apiKey.trim());

    var durNote = windowDurationSec > 0
      ? (" This audio clip duration is exactly " + windowDurationSec.toFixed(2) + " seconds; all timestamps MUST lie strictly within 0.00 to " + windowDurationSec.toFixed(2) + ".")
      : "";

    var promptParts = [
      "You are an expert speech-to-timestamp aligner and broadcast captioner.",
      langInstruction,
      "Group segments along natural spoken phrases and speech pauses (do NOT merge unrelated sentences, and do NOT artificially chop into fixed 3-word groups).",
      "SYNC PRECISION RULE: Measure every `start` and `end` strictly in elapsed decimal seconds starting from 0.00 at the exact start of this audio file (preserve any leading silence before speech starts).",
      "Record true acoustic word onset and offset in `words`: short rapid words MUST keep their real brief duration (e.g., 0.08s-0.18s). NEVER space words uniformly, NEVER invent minimum padding, and NEVER let timestamps drift late." + durNote
    ];
    if (referenceTranscript) {
      promptParts.push("Use this verbatim speech transcript as your exact word reference (preserving Sinhala/Tamil Unicode and English Latin script cleanly): " + referenceTranscript);
    }

    var body = {
      contents: [{
        parts: [
          { inlineData: { mimeType: mimeType, data: base64Audio } },
          { text: promptParts.join(" ") }
        ]
      }],
      generationConfig: {
        temperature: 0,
        responseMimeType: "application/json",
        responseSchema: buildTimestampResponseSchema()
      }
    };

    var json = await httpsPostJson(endpoint, body, signal);
    var textOut = json && json.candidates && json.candidates[0] &&
      json.candidates[0].content && json.candidates[0].content.parts &&
      json.candidates[0].content.parts[0] && json.candidates[0].content.parts[0].text;
    if (!textOut) throw new Error("Empty JSON alignment response.");
    var trimmed = textOut.replace(/^```json\s*/i, "").replace(/\s*```$/i, "").trim();
    return JSON.parse(trimmed);
  }

  async function transcribeAudioFile(options) {
    var cfg = window.VoxConfig;
    var pacing = window.VoxPacingEngine;
    var audioFilePath = options.audioFilePath;
    var mimeType = options.mimeType || "audio/wav";
    var apiKey = options.apiKey;
    var model = cfg ? cfg.normalizeModelId(options.model) : (options.model || "gemini-3.5-transcribe");
    var language = options.language || "si";
    var cleanFillers = options.cleanFillers !== false;
    var autoCodeSwitch = options.autoCodeSwitch !== false;
    var fps = Number(options.fps) > 0 ? Number(options.fps) : 25;
    var aspectCategory = options.aspectCategory || "16:9";
    var maxLines = options.maxLines || 2;
    var pacingMode = options.pacingMode || "adaptive";
    var windowDurationSec = Number(options.windowDurationSec) > 0
      ? Number(options.windowDurationSec)
      : (Number(options.clipDurationSec) > 0 ? Number(options.clipDurationSec) : 0);
    var signal = options.signal;

    if (!apiKey || !apiKey.trim()) {
      throw new Error("Gemini API key is missing.");
    }
    if (!fs || !fs.existsSync(audioFilePath)) {
      throw new Error("Extracted audio file not found: " + audioFilePath);
    }

    var base64Audio = fs.readFileSync(audioFilePath).toString("base64");
    var langInstruction = buildLanguageInstruction(language, autoCodeSwitch);
    var parsedSegments = null;

    if (model === "gemini-3.5-transcribe") {
      // Pass 1: Pure speech transcription with gemini-3.5-transcribe
      var transcribeEndpoint = "https://generativelanguage.googleapis.com/v1beta/models/" +
        encodeURIComponent(model) + ":generateContent?key=" + encodeURIComponent(apiKey.trim());
      var tJson = await httpsPostJson(transcribeEndpoint, {
        contents: [{
          parts: [
            { inlineData: { mimeType: mimeType, data: base64Audio } },
            { text: langInstruction }
          ]
        }]
      }, signal);

      var transcriptText = (tJson && tJson.candidates && tJson.candidates[0] &&
        tJson.candidates[0].content && tJson.candidates[0].content.parts &&
        tJson.candidates[0].content.parts[0] && tJson.candidates[0].content.parts[0].text) || "";
      transcriptText = transcriptText.trim();
      if (!transcriptText) {
        // Silent chunk check: return empty segments rather than crashing chunk loop
        return { rawSegments: [], segments: [], model: model };
      }

      // Pass 2: Audio-grounded word-level timestamp alignment using gemini-3.5-flash-lite
      try {
        var aligned = await requestTimedAlignment(apiKey, "gemini-3.5-flash-lite", mimeType, base64Audio, transcriptText, langInstruction, windowDurationSec, signal);
        if (aligned && Array.isArray(aligned.segments) && aligned.segments.length > 0) {
          parsedSegments = aligned.segments;
        }
      } catch (alignErr) {
        // Fallback: distribute smoothly within exact windowDurationSec
        var dur = windowDurationSec > 0 ? windowDurationSec : Math.max(0.5, transcriptText.split(/\s+/).length * 0.34);
        parsedSegments = [{
          start: 0,
          end: dur,
          speaker: language === "en" ? "Speaker 1" : language === "ta" ? "பேச்சாளர் 1" : "කථික 1",
          text: transcriptText,
          words: []
        }];
      }
    } else {
      var directRes = await requestTimedAlignment(apiKey, model, mimeType, base64Audio, "", langInstruction, windowDurationSec, signal);
      parsedSegments = directRes && Array.isArray(directRes.segments) ? directRes.segments : [];
    }

    var minStep = 1 / fps;
    var maxBound = windowDurationSec > 0 ? windowDurationSec : Infinity;

    var rawList = (parsedSegments || []).map(function (seg, idx) {
      var sRaw = parseTimestampSec(seg.start);
      var eRaw = parseTimestampSec(seg.end);
      var s = Math.max(0, Math.min(maxBound - minStep, isFinite(sRaw) ? sRaw : 0));
      var e = Math.max(s + minStep, Math.min(maxBound, isFinite(eRaw) ? eRaw : (s + 0.4)));
      var wordsIn = Array.isArray(seg.words) ? seg.words : [];
      var cleanWords = [];
      for (var wi = 0; wi < wordsIn.length; wi++) {
        var wText = String(wordsIn[wi].word || "").trim();
        if (!wText) continue;
        var wsRaw = parseTimestampSec(wordsIn[wi].start);
        var weRaw = parseTimestampSec(wordsIn[wi].end);
        var ws = isFinite(wsRaw) ? Math.max(0, Math.min(maxBound - minStep, wsRaw)) : s;
        var we = isFinite(weRaw) ? Math.max(ws + minStep, Math.min(maxBound, weRaw)) : (ws + minStep);
        cleanWords.push({ word: wText, start: ws, end: we });
      }
      if (cleanWords.length > 0) {
        s = Math.min(s, cleanWords[0].start);
        e = Math.max(e, cleanWords[cleanWords.length - 1].end);
      }
      return {
        id: "raw-" + (idx + 1),
        start: s,
        end: Math.max(s + minStep, e),
        speaker: seg.speaker || "",
        text: String(seg.text || "").trim(),
        words: cleanWords
      };
    }).filter(function (s) { return s.text.length > 0; });

    var paced = pacing.paceCaptionSegments(rawList, {
      language: language,
      cleanFillers: cleanFillers,
      aspectCategory: aspectCategory,
      maxLines: maxLines,
      pacingMode: pacingMode,
      fps: fps
    });

    return {
      rawSegments: rawList,
      segments: paced,
      model: model
    };
  }

  window.VoxGeminiTranscriber = {
    testConnection: testConnection,
    transcribeAudioFile: transcribeAudioFile
  };
})();
