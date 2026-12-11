import express from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";
import { GoogleGenAI, Type } from "@google/genai";
import {
  DEFAULT_GEMINI_MODEL,
  normalizeGeminiModelId,
} from "./src/data/models.ts";
import { paceCaptionSegments } from "./src/utils/captions.ts";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const EXTENSION_ROOT = path.resolve(__dirname, "premiere-extension", "VoXSinhala_by_kxcore");

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || !apiKey.trim()) {
    return null;
  }
  return new GoogleGenAI({
    apiKey: apiKey.trim(),
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

type CaptionLang = "si" | "en" | "ta";

function collectFilesRecursively(dirPath: string, baseDir: string): Array<{ path: string; content: string; encoding?: "utf8" | "base64" }> {
  if (!fs.existsSync(dirPath)) return [];
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  const results: Array<{ path: string; content: string; encoding?: "utf8" | "base64" }> = [];

  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFilesRecursively(fullPath, baseDir));
    } else {
      const relPath = path.relative(baseDir, fullPath).replace(/\\/g, "/");
      const isBinary = /\.(png|jpg|jpeg|ico|exe)$/i.test(entry.name);
      const content = fs.readFileSync(fullPath, isBinary ? "base64" : "utf8");
      results.push({ path: `VoXSinhala_by_kxcore/${relPath}`, content, encoding: isBinary ? "base64" : "utf8" });
    }
  }
  return results.sort((a, b) => a.path.localeCompare(b.path));
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "35mb" }));

  // Health & server Gemini status
  app.get("/api/health", (_req, res) => {
    res.json({
      ok: true,
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim()),
    });
  });

  // Live Gemini connection test
  app.post("/api/test-connection", async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      return res.status(400).json({
        ok: false,
        error: "GEMINI_API_KEY is not configured in environment secrets.",
      });
    }

    const testModel = normalizeGeminiModelId(req.body?.model || DEFAULT_GEMINI_MODEL);
    const probeModel = testModel === "gemini-3.5-transcribe" ? "gemini-3.5-flash-lite" : testModel;

    try {
      const response = await ai.models.generateContent({
        model: probeModel,
        contents: "Reply with OK only.",
      });
      res.json({
        ok: true,
        model: testModel,
        probeModel,
        reply: (response.text ?? "OK").trim(),
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Failed to connect to Gemini API.";
      res.status(502).json({ ok: false, error: message });
    }
  });

  function parseTimestampSec(val: unknown): number {
    if (typeof val === "number") return Number.isFinite(val) ? val : NaN;
    const s = String(val ?? "").trim();
    if (!s) return NaN;
    if (/^\d+(\.\d+)?$/.test(s)) return parseFloat(s);
    const parts = s.split(":");
    if (parts.length === 2 || parts.length === 3) {
      let secs = 0;
      for (const p of parts) {
        const n = parseFloat(p.replace(",", "."));
        if (Number.isNaN(n)) return NaN;
        secs = secs * 60 + n;
      }
      return secs;
    }
    return NaN;
  }

  // Server-side Gemini speech transcription & word-level alignment
  app.post("/api/transcribe", async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      return res.status(400).json({
        ok: false,
        error: "GEMINI_API_KEY is missing in Settings > Secrets.",
      });
    }

    const {
      audioBase64,
      mimeType,
      cleanFillers = true,
      autoCodeSwitch = true,
      aspectCategory = "16:9",
      maxLines = 2,
      pacingMode = "adaptive",
      fps = 25,
      windowDurationSec = 0,
      model = DEFAULT_GEMINI_MODEL,
      language = "si",
    } = req.body ?? {};
    if (!audioBase64 || typeof audioBase64 !== "string") {
      return res.status(400).json({ ok: false, error: "Audio data is required for transcription." });
    }

    const lang: CaptionLang = language === "en" || language === "ta" ? language : "si";
    const selectedModel = normalizeGeminiModelId(model);
    const safeFps = Number(fps) > 0 ? Number(fps) : 25;
    const minStep = 1 / safeFps;
    const winDur = Number(windowDurationSec) > 0 ? Number(windowDurationSec) : 0;

    const alignmentSchema = {
      type: Type.OBJECT,
      properties: {
        segments: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              start: { type: Type.NUMBER },
              end: { type: Type.NUMBER },
              speaker: { type: Type.STRING },
              text: { type: Type.STRING },
              words: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    word: { type: Type.STRING },
                    start: { type: Type.NUMBER },
                    end: { type: Type.NUMBER },
                  },
                  required: ["word", "start", "end"],
                },
              },
            },
            required: ["start", "end", "text"],
          },
        },
      },
      required: ["segments"],
    };

    try {
      const audioPart = {
        inlineData: {
          mimeType: typeof mimeType === "string" && mimeType.startsWith("audio/") ? mimeType : "audio/wav",
          data: audioBase64,
        },
      };

      const codeSwitchRule = autoCodeSwitch
        ? " CODE-SWITCHING RULE: Keep any spoken English words, brand names, tech terms, or English phrases in standard English Latin script (e.g., Premiere Pro, YouTube, Video, Subscribe, 4K, OK) rather than transliterating them into native script."
        : "";

      const langPrompt =
        lang === "en"
          ? "Transcribe the spoken English speech in this audio accurately into clean, properly punctuated English captions."
          : lang === "ta"
          ? "Transcribe the spoken Tamil speech in this audio accurately into clean Tamil Unicode script (தமிழ் யூனிகோட்) with natural punctuation." + codeSwitchRule
          : "Transcribe the spoken Sinhala speech in this audio accurately into clean Sinhala Unicode script (සිංහල යුනිකෝඩ්) with natural punctuation." + codeSwitchRule;

      const durNote =
        winDur > 0
          ? ` This audio clip duration is exactly ${winDur.toFixed(2)} seconds; all timestamps MUST lie strictly within 0.00 to ${winDur.toFixed(2)}.`
          : "";

      const syncRule =
        "SYNC PRECISION RULE: Measure every `start` and `end` strictly in elapsed decimal seconds starting from 0.00 at the exact start of this audio file (preserve any leading silence before speech starts). Record true acoustic word onset and offset in `words`: short rapid words MUST keep their real brief duration (e.g., 0.08s-0.18s). NEVER space words uniformly, NEVER invent minimum padding, and NEVER let timestamps drift late." +
        durNote;

      const defaultSpeaker = lang === "en" ? "Speaker 1" : lang === "ta" ? "பேச்சாளர் 1" : "කථික 1";
      let parsedRawSegments: Array<{ start?: unknown; end?: unknown; speaker?: string; text?: string; words?: Array<{ word: string; start: unknown; end: unknown }> }> = [];

      if (selectedModel === "gemini-3.5-transcribe") {
        // Pass 1: Speech transcription
        const transcribeRes = await ai.models.generateContent({
          model: selectedModel,
          contents: { parts: [audioPart, { text: langPrompt }] },
        });
        const rawText = (transcribeRes.text ?? "").trim();
        if (!rawText) {
          return res.json({ ok: true, model: selectedModel, language: lang, segments: [], rawSegments: [] });
        }

        // Pass 2: Audio-grounded word-level timestamps
        try {
          const alignRes = await ai.models.generateContent({
            model: "gemini-3.5-flash-lite",
            contents: {
              parts: [
                audioPart,
                {
                  text: [
                    "You are an expert speech-to-timestamp aligner and broadcast captioner.",
                    langPrompt,
                    "Group segments along natural spoken phrases and speech pauses (do NOT artificially slice into rigid 3-word groups).",
                    syncRule,
                    `Verbatim speech reference: ${rawText}`,
                  ].join(" "),
                },
              ],
            },
            config: {
              temperature: 0,
              responseMimeType: "application/json",
              responseSchema: alignmentSchema,
            },
          });
          const alignParsed = JSON.parse((alignRes.text ?? '{"segments":[]}').trim());
          parsedRawSegments = Array.isArray(alignParsed.segments) ? alignParsed.segments : [];
        } catch {
          parsedRawSegments = [
            {
              start: 0,
              end: winDur > 0 ? winDur : Math.max(0.5, rawText.split(/\s+/).length * 0.34),
              speaker: defaultSpeaker,
              text: rawText,
              words: [],
            },
          ];
        }
      } else {
        const response = await ai.models.generateContent({
          model: selectedModel,
          contents: {
            parts: [
              audioPart,
              {
                text: [
                  "You are an expert multilingual broadcast captioner and speech-to-text engine.",
                  langPrompt,
                  "Group segments naturally around spoken phrases, punctuation, and pauses (never artificially chop into fixed 3-word blocks).",
                  syncRule,
                ].join(" "),
              },
            ],
          },
          config: {
            temperature: 0,
            responseMimeType: "application/json",
            responseSchema: alignmentSchema,
          },
        });
        const parsed = JSON.parse((response.text ?? '{"segments":[]}').trim());
        parsedRawSegments = Array.isArray(parsed.segments) ? parsed.segments : [];
      }

      const maxBound = winDur > 0 ? winDur : Infinity;

      const rawSegments = parsedRawSegments
        .map((seg, idx) => {
          const text = String(seg.text ?? "").trim();
          const sRaw = parseTimestampSec(seg.start);
          const eRaw = parseTimestampSec(seg.end);
          let start = Math.max(0, Math.min(maxBound - minStep, Number.isFinite(sRaw) ? sRaw : 0));
          let end = Math.max(start + minStep, Math.min(maxBound, Number.isFinite(eRaw) ? eRaw : start + 0.4));
          const cleanWords: Array<{ word: string; start: number; end: number }> = [];
          if (Array.isArray(seg.words)) {
            for (const w of seg.words) {
              const wt = String(w.word ?? "").trim();
              if (!wt) continue;
              const wsRaw = parseTimestampSec(w.start);
              const weRaw = parseTimestampSec(w.end);
              const ws = Number.isFinite(wsRaw) ? Math.max(0, Math.min(maxBound - minStep, wsRaw)) : start;
              const we = Number.isFinite(weRaw) ? Math.max(ws + minStep, Math.min(maxBound, weRaw)) : ws + minStep;
              cleanWords.push({ word: wt, start: ws, end: we });
            }
          }
          if (cleanWords.length > 0) {
            start = Math.min(start, cleanWords[0].start);
            end = Math.max(end, cleanWords[cleanWords.length - 1].end);
          }
          return {
            id: `raw-${idx + 1}`,
            start,
            end: Math.max(start + minStep, end),
            speaker: seg.speaker || defaultSpeaker,
            text,
            words: cleanWords,
          };
        })
        .filter((s) => s.text.length > 0);

      const segments = paceCaptionSegments(rawSegments, {
        language: lang,
        cleanFillers: Boolean(cleanFillers),
        aspectCategory: aspectCategory === "9:16" || aspectCategory === "1:1" ? aspectCategory : "16:9",
        maxLines: maxLines === 1 ? 1 : 2,
        pacingMode: pacingMode === "tight" || pacingMode === "wide" ? pacingMode : "adaptive",
        fps: safeFps,
      });

      res.json({ ok: true, model: selectedModel, language: lang, segments, rawSegments });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Transcription failed.";
      res.status(502).json({ ok: false, error: message });
    }
  });

  // Serve real extension & installer files from disk for inspection and ZIP export
  app.get("/api/extension-files", (_req, res) => {
    try {
      const files = collectFilesRecursively(EXTENSION_ROOT, EXTENSION_ROOT);
      res.json({ ok: true, files });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Failed to read extension files.";
      res.status(500).json({ ok: false, error: message });
    }
  });

  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("/{*path}", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`VoXSinhala Studio running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
