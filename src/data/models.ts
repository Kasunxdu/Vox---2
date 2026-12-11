export interface GeminiModelOption {
  id: string;
  label: string;
}

/**
 * Central Gemini model catalog for VoXසිංහල.
 * Add new models here once — both the UI selector and server routes use this list.
 */
export const DEFAULT_GEMINI_MODEL = "gemini-3.5-transcribe";

export const GEMINI_MODEL_OPTIONS: GeminiModelOption[] = [
  {
    id: "gemini-3.5-transcribe",
    label: "gemini-3.5-transcribe (Speech Transcription)",
  },
  {
    id: "gemini-3.5-flash-lite",
    label: "gemini-3.5-flash-lite (Fast Timestamps)",
  },
  {
    id: "gemini-4-hydrogen",
    label: "gemini-4-hydrogen (Gemini 4 Flash)",
  },
];

const DEPRECATED_MODEL_FALLBACKS: Record<string, string> = {
  "gemini-2.5-flash": "gemini-3.5-flash-lite",
  "gemini-2.5-pro": "gemini-4-hydrogen",
  "gemini-2.0-flash": "gemini-3.5-flash-lite",
  "gemini-2.0-pro": "gemini-4-hydrogen",
  "gemini-2.0-flash-thinking": "gemini-3.5-flash-lite",
  "gemini-1.5-flash": "gemini-3.5-flash-lite",
  "gemini-1.5-pro": "gemini-4-hydrogen",
  "gemini-pro": "gemini-3.5-flash-lite",
};

/**
 * Normalizes user/config model IDs:
 * - trims whitespace
 * - strips leading `models/` prefix (e.g. `models/gemini-3.5-flash-lite` -> `gemini-3.5-flash-lite`)
 * - strips accidental `:generateContent` suffix
 * - auto-upgrades retired model IDs to active equivalents
 */
export function normalizeGeminiModelId(rawModel?: string | null): string {
  if (!rawModel || typeof rawModel !== "string") {
    return DEFAULT_GEMINI_MODEL;
  }
  let cleaned = rawModel.trim();
  if (!cleaned) return DEFAULT_GEMINI_MODEL;

  cleaned = cleaned.replace(/^models\//i, "");
  cleaned = cleaned.split(/[?:]/)[0].trim();
  if (!cleaned) return DEFAULT_GEMINI_MODEL;

  const lower = cleaned.toLowerCase();
  if (DEPRECATED_MODEL_FALLBACKS[lower]) {
    return DEPRECATED_MODEL_FALLBACKS[lower];
  }
  return cleaned;
}
