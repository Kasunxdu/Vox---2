export type AudioSourceMode = "selected_clips" | "selected_sequence" | "in_out_range";

export type CaptionLanguage = "si" | "en" | "ta";

export type AnimationStyle = "glow-highlight" | "pop" | "slide" | "fade" | "none";

export type ScreenPosition = "bottom" | "center" | "top";

export type TextAlignment = "left" | "center" | "right";

export type AspectRatioMode = "auto" | "16:9" | "9:16" | "1:1";

export type DetectedSequenceAspect = "16:9" | "9:16" | "1:1";

export interface SequenceGeometry {
  width: number;
  height: number;
  aspect: DetectedSequenceAspect;
}

export interface WordTiming {
  word: string;
  start: number;
  end: number;
}

export interface CaptionSegment {
  id: string;
  start: number;
  end: number;
  speaker?: string;
  text: string;
  words?: WordTiming[];
}

export interface CaptionStyleSettings {
  fontFamily: string;
  englishFontFamily: string;
  fontByLang?: Record<CaptionLanguage, string>;
  fontSize: number;
  wordsPerGroup: number;
  textColor: string;
  highlightColor: string;
  baseTintColor: string;
  baseTintOpacity: number;
  strokeColor: string;
  strokeWidth: number;
  glowIntensity: number;
  glowRadius: number;
  glowSpread: number;
  dropShadowEnabled: boolean;
  shadowColor: string;
  shadowAngle: number;
  shadowDistance: number;
  shadowBlur: number;
  shadowOpacity: number;
  animationStyle: AnimationStyle;
  animationSpeed: number;
  timingOffset: number;
  position: ScreenPosition;
  alignment: TextAlignment;
  maxLines: 1 | 2;
}

export type PresetClipOverride = Partial<CaptionStyleSettings> & {
  presetId?: string;
};

export interface CaptionPreset {
  id: string;
  name: string;
  description: string;
  sampleWords: string[];
  sampleWordsByLang: Record<CaptionLanguage, string[]>;
  activeWordIndex: number;
  settings: Omit<CaptionStyleSettings, "timingOffset">;
}

export interface CustomUserPreset {
  id: string;
  name: string;
  createdAt: string;
  settings: CaptionStyleSettings;
}

export interface ExtensionFileItem {
  path: string;
  content: string;
}
