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
import { chunkCaptionSegmentsByWords } from "./src/utils/captions.ts";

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

function cleanCaptionFillerWords(text: string, language: CaptionLang = "si"): string {
  if (!text) return "";
  let out = text;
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

    try {
      const response = await ai.models.generateContent({
        model: testModel,
        contents: "Reply with OK only.",
      });
      res.json({
        ok: true,
        model: testModel,
        reply: (response.text ?? "OK").trim(),
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Failed to connect to Gemini API.";
      res.status(502).json({ ok: false, error: message });
    }
  });

  // Server-side Gemini Sinhala audio transcription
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
      wordsPerGroup = 3,
      cleanFillers = true,
      model = DEFAULT_GEMINI_MODEL,
      language = "si",
    } = req.body ?? {};
    if (!audioBase64 || typeof audioBase64 !== "string") {
      return res.status(400).json({ ok: false, error: "Audio data is required for transcription." });
    }

    const lang: CaptionLang = language === "en" || language === "ta" ? language : "si";
    const selectedModel = normalizeGeminiModelId(model);

    try {
      const audioPart = {
        inlineData: {
          mimeType: typeof mimeType === "string" && mimeType.startsWith("audio/") ? mimeType : "audio/mp3",
          data: audioBase64,
        },
      };

      const langPrompt =
        lang === "en"
          ? "Transcribe the spoken English speech in this audio accurately into clean, properly punctuated English captions."
          : lang === "ta"
          ? "Transcribe the spoken Tamil speech in this audio accurately into clean Tamil Unicode script (தமிழ் யூனிகோட் / தமிழ் எழுத்துகள்) with natural punctuation. CODE-SWITCHING RULE: Keep any spoken English words, brand names, tech terms, or English phrases in standard English Latin script (e.g., Premiere Pro, Video, YouTube, OK) rather than transliterating them into Tamil."
          : "Transcribe the spoken Sinhala speech in this audio accurately into clean Sinhala Unicode script (සිංහල යුනිකෝඩ්) with natural punctuation. CODE-SWITCHING RULE: Keep any spoken English words, brand names, tech terms, or English phrases in standard English Latin script (e.g., Premiere Pro, Video, YouTube, OK) rather than transliterating them into Sinhala.";

      const groupSize = Math.max(1, Math.min(8, Math.round(Number(wordsPerGroup) || 3)));
      const prompt = [
        "You are an expert multilingual broadcast captioner and speech-to-text engine.",
        langPrompt,
        `STRICT RULE: Break the transcript into short subtitle chunks of AT MOST ${groupSize} words per segment (never combine multiple sentences into one block).`,
        "Provide accurate start and end timestamps in seconds, natural punctuation, speaker label if clear, and word-level start/end timings in `words`.",
      ].join(" ");

      if (selectedModel === "gemini-3.5-transcribe") {
        const transcribeRes = await ai.models.generateContent({
          model: selectedModel,
          contents: { parts: [audioPart, { text: langPrompt }] },
        });
        const rawText = (transcribeRes.text ?? "").trim();
        const words = (cleanFillers ? cleanCaptionFillerWords(rawText, lang) : rawText)
          .split(/\s+/)
          .filter(Boolean);
        const totalDur = Math.max(1.2, words.length * 0.45);
        const rawSegments = words.length > 0
          ? [{
              id: "raw-1",
              start: 0,
              end: totalDur,
              speaker: lang === "en" ? "Speaker 1" : lang === "ta" ? "பேச்சாளர் 1" : "කථික 1",
              text: words.join(" "),
            }]
          : [];
        const segments = chunkCaptionSegmentsByWords(rawSegments, groupSize, lang, Boolean(cleanFillers));
        return res.json({ ok: true, model: selectedModel, language: lang, segments, rawSegments });
      }

      const response = await ai.models.generateContent({
        model: selectedModel,
        contents: { parts: [audioPart, { text: prompt }] },
        config: {
          responseMimeType: "application/json",
          responseSchema: {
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
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{"segments":[]}').trim());
      const parsedRawSegments = Array.isArray(parsed.segments) ? parsed.segments : [];
      const defaultSpeaker = lang === "en" ? "Speaker 1" : lang === "ta" ? "பேச்சாளர் 1" : "කථික 1";
      const rawSegments = parsedRawSegments
        .map((seg: { start?: number; end?: number; speaker?: string; text?: string; words?: Array<{ word: string; start: number; end: number }> }, idx: number) => {
          const text = (seg.text ?? "").trim();
          const start = Math.max(0, Number(seg.start) || 0);
          const end = Math.max(start + 0.3, Number(seg.end) || start + 1.5);
          return {
            id: `raw-${idx + 1}`,
            start,
            end,
            speaker: seg.speaker || defaultSpeaker,
            text,
            words: Array.isArray(seg.words) ? seg.words : [],
          };
        })
        .filter((s: { text: string }) => s.text.length > 0);

      const segments = chunkCaptionSegmentsByWords(rawSegments, groupSize, lang, Boolean(cleanFillers));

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
