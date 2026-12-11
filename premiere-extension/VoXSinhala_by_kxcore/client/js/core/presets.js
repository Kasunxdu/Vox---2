/**
 * VoXසිංහල by kxcore — Universal Caption Style Presets (10 Styles)
 * All presets enforce FM Legacy PostScript defaults (FMBasuru, FMAbhaya, FMMalithi, etc.)
 * for Sinhala with strict English dual-font pairings and smooth non-blobby optical glow.
 */
(function () {
  var CAPTION_STYLE_PRESETS = [
    {
      id: "karaoke-glow",
      name: "Karaoke Glow",
      description: "Crisp base text with smooth per-word optical glow",
      sampleWordsByLang: {
        si: ["සුභ", "උදෑසනක්", "Friends"],
        en: ["Good", "Morning", "Friends"],
        ta: ["இனிய", "காலை", "Friends"]
      },
      activeWordIndex: 1,
      settings: {
        fontFamily: "FMBasuru",
        englishFontFamily: "Segoe UI",
        fontByLang: { si: "FMBasuru", ta: "Noto Sans Tamil", en: "Segoe UI" },
        fontSize: 46,
        textColor: "#FFFFFF",
        highlightColor: "#FACC15",
        baseTintColor: "#000000",
        baseTintOpacity: 0,
        strokeColor: "#09090B",
        strokeWidth: 3,
        glowIntensity: 76,
        glowRadius: 14,
        glowSpread: 42,
        dropShadowEnabled: true,
        shadowColor: "#000000",
        shadowAngle: 135,
        shadowDistance: 6,
        shadowBlur: 10,
        shadowOpacity: 80,
        animationStyle: "glow-highlight",
        animationSpeed: 1.0,
        position: "bottom",
        alignment: "center",
        maxLines: 2
      }
    },
    {
      id: "pop-bounce",
      name: "Pop & Bounce",
      description: "Dynamic pop scale entrance on spoken words",
      sampleWordsByLang: {
        si: ["අලුත්", "Video", "එකක්"],
        en: ["Brand", "New", "Video"],
        ta: ["புதிய", "Video", "ஒன்று"]
      },
      activeWordIndex: 0,
      settings: {
        fontFamily: "FMBasuru",
        englishFontFamily: "Montserrat",
        fontByLang: { si: "FMBasuru", ta: "Noto Sans Tamil", en: "Montserrat" },
        fontSize: 48,
        textColor: "#FFFFFF",
        highlightColor: "#38BDF8",
        baseTintColor: "#0F172A",
        baseTintOpacity: 0,
        strokeColor: "#020617",
        strokeWidth: 4,
        glowIntensity: 48,
        glowRadius: 11,
        glowSpread: 28,
        dropShadowEnabled: true,
        shadowColor: "#000000",
        shadowAngle: 120,
        shadowDistance: 7,
        shadowBlur: 11,
        shadowOpacity: 85,
        animationStyle: "pop",
        animationSpeed: 1.25,
        position: "bottom",
        alignment: "center",
        maxLines: 1
      }
    },
    {
      id: "box-highlight",
      name: "Box Highlight",
      description: "Highlight pill gliding behind active spoken word",
      sampleWordsByLang: {
        si: ["මෙන්න", "නියම", "Tip එක"],
        en: ["Here's", "Great", "Tip"],
        ta: ["இதோ", "சிறந்த", "Tip"]
      },
      activeWordIndex: 1,
      settings: {
        fontFamily: "FMAbhaya",
        englishFontFamily: "Segoe UI",
        fontByLang: { si: "FMAbhaya", ta: "Noto Sans Tamil", en: "Segoe UI" },
        fontSize: 42,
        textColor: "#F8FAFC",
        highlightColor: "#2563EB",
        baseTintColor: "#09090B",
        baseTintOpacity: 65,
        strokeColor: "#000000",
        strokeWidth: 0,
        glowIntensity: 26,
        glowRadius: 8,
        glowSpread: 20,
        dropShadowEnabled: true,
        shadowColor: "#000000",
        shadowAngle: 90,
        shadowDistance: 4,
        shadowBlur: 8,
        shadowOpacity: 65,
        animationStyle: "slide",
        animationSpeed: 1.1,
        position: "bottom",
        alignment: "center",
        maxLines: 2
      }
    },
    {
      id: "neon-edge",
      name: "Neon Edge",
      description: "Feathered optical neon edge glow without muddy blobs",
      sampleWordsByLang: {
        si: ["රාත්‍රී", "Ride", "පටන් ගමු"],
        en: ["Night", "Ride", "Starts"],
        ta: ["இரவுப்", "Ride", "தொடங்குவோம்"]
      },
      activeWordIndex: 2,
      settings: {
        fontFamily: "FMBasuru",
        englishFontFamily: "Inter",
        fontByLang: { si: "FMBasuru", ta: "Noto Sans Tamil", en: "Inter" },
        fontSize: 46,
        textColor: "#E0F2FE",
        highlightColor: "#22D3EE",
        baseTintColor: "#020617",
        baseTintOpacity: 0,
        strokeColor: "#0891B2",
        strokeWidth: 2,
        glowIntensity: 90,
        glowRadius: 18,
        glowSpread: 55,
        dropShadowEnabled: true,
        shadowColor: "#06B6D4",
        shadowAngle: 90,
        shadowDistance: 2,
        shadowBlur: 12,
        shadowOpacity: 60,
        animationStyle: "glow-highlight",
        animationSpeed: 1.0,
        position: "bottom",
        alignment: "center",
        maxLines: 2
      }
    },
    {
      id: "typewriter",
      name: "Typewriter",
      description: "Frame-accurate word reveal synced tightly to speech",
      sampleWordsByLang: {
        si: ["කතාව", "Story", "පටන් ගත්තා"],
        en: ["The", "Story", "Began"],
        ta: ["கதை", "Story", "தொடங்கியது"]
      },
      activeWordIndex: 2,
      settings: {
        fontFamily: "FMMalithi",
        englishFontFamily: "Segoe UI",
        fontByLang: { si: "FMMalithi", ta: "Noto Sans Tamil", en: "Segoe UI" },
        fontSize: 40,
        textColor: "#F4F4F5",
        highlightColor: "#A3E635",
        baseTintColor: "#18181B",
        baseTintOpacity: 72,
        strokeColor: "#000000",
        strokeWidth: 1,
        glowIntensity: 24,
        glowRadius: 7,
        glowSpread: 18,
        dropShadowEnabled: true,
        shadowColor: "#000000",
        shadowAngle: 135,
        shadowDistance: 3,
        shadowBlur: 6,
        shadowOpacity: 75,
        animationStyle: "fade",
        animationSpeed: 1.3,
        position: "bottom",
        alignment: "left",
        maxLines: 2
      }
    },
    {
      id: "lower-third-clean",
      name: "Lower-Third Clean",
      description: "Legible lower-third subtitle card for interviews",
      sampleWordsByLang: {
        si: ["අපේ", "නව", "Project"],
        en: ["Our", "New", "Project"],
        ta: ["எமது", "புதிய", "Project"]
      },
      activeWordIndex: 1,
      settings: {
        fontFamily: "FMBasuru",
        englishFontFamily: "Segoe UI",
        fontByLang: { si: "FMBasuru", ta: "Latha", en: "Segoe UI" },
        fontSize: 38,
        textColor: "#FFFFFF",
        highlightColor: "#93C5FD",
        baseTintColor: "#0A0A0C",
        baseTintOpacity: 78,
        strokeColor: "#000000",
        strokeWidth: 1,
        glowIntensity: 18,
        glowRadius: 6,
        glowSpread: 14,
        dropShadowEnabled: true,
        shadowColor: "#000000",
        shadowAngle: 135,
        shadowDistance: 3,
        shadowBlur: 5,
        shadowOpacity: 85,
        animationStyle: "fade",
        animationSpeed: 1.0,
        position: "bottom",
        alignment: "center",
        maxLines: 2
      }
    },
    {
      id: "speaker-pill",
      name: "Speaker Pill",
      description: "Speaker badge paired with clean FM caption typography",
      sampleWordsByLang: {
        si: ["Host:", "සාදරයෙන්", "පිළිගන්නවා"],
        en: ["Host:", "Warmly", "Welcomes"],
        ta: ["Host:", "அன்புடன்", "வரவேற்கிறோம்"]
      },
      activeWordIndex: 0,
      settings: {
        fontFamily: "FMBindumathi",
        englishFontFamily: "Segoe UI",
        fontByLang: { si: "FMBindumathi", ta: "Noto Sans Tamil", en: "Segoe UI" },
        fontSize: 40,
        textColor: "#FFFFFF",
        highlightColor: "#F97316",
        baseTintColor: "#18181B",
        baseTintOpacity: 82,
        strokeColor: "#09090B",
        strokeWidth: 1,
        glowIntensity: 28,
        glowRadius: 8,
        glowSpread: 22,
        dropShadowEnabled: true,
        shadowColor: "#000000",
        shadowAngle: 135,
        shadowDistance: 5,
        shadowBlur: 10,
        shadowOpacity: 75,
        animationStyle: "slide",
        animationSpeed: 1.0,
        position: "bottom",
        alignment: "left",
        maxLines: 2
      }
    },
    {
      id: "emphasis-zoom",
      name: "Emphasis Zoom",
      description: "Emphasized spoken keywords scale gently with glow",
      sampleWordsByLang: {
        si: ["හරිම", "Important", "දෙයක්"],
        en: ["Very", "Important", "Thing"],
        ta: ["மிகவும்", "Important", "விஷயம்"]
      },
      activeWordIndex: 1,
      settings: {
        fontFamily: "FMGemunu",
        englishFontFamily: "Poppins",
        fontByLang: { si: "FMGemunu", ta: "Noto Sans Tamil", en: "Poppins" },
        fontSize: 48,
        textColor: "#E2E8F0",
        highlightColor: "#FB7185",
        baseTintColor: "#000000",
        baseTintOpacity: 0,
        strokeColor: "#0F172A",
        strokeWidth: 4,
        glowIntensity: 60,
        glowRadius: 13,
        glowSpread: 36,
        dropShadowEnabled: true,
        shadowColor: "#000000",
        shadowAngle: 135,
        shadowDistance: 7,
        shadowBlur: 12,
        shadowOpacity: 88,
        animationStyle: "pop",
        animationSpeed: 1.35,
        position: "center",
        alignment: "center",
        maxLines: 2
      }
    },
    {
      id: "glass-card",
      name: "Glass Card",
      description: "Frosted translucent card backing with crisp dual-font text",
      sampleWordsByLang: {
        si: ["සරලව", "Explain", "කරමු"],
        en: ["Let's", "Explain", "Simply"],
        ta: ["எளிமையாக", "Explain", "செய்வோம்"]
      },
      activeWordIndex: 1,
      settings: {
        fontFamily: "FMBasuru",
        englishFontFamily: "Segoe UI",
        fontByLang: { si: "FMBasuru", ta: "Noto Sans Tamil", en: "Segoe UI" },
        fontSize: 40,
        textColor: "#F8FAFC",
        highlightColor: "#60A5FA",
        baseTintColor: "#1E293B",
        baseTintOpacity: 56,
        strokeColor: "#0F172A",
        strokeWidth: 1,
        glowIntensity: 34,
        glowRadius: 10,
        glowSpread: 28,
        dropShadowEnabled: true,
        shadowColor: "#020617",
        shadowAngle: 90,
        shadowDistance: 8,
        shadowBlur: 18,
        shadowOpacity: 62,
        animationStyle: "fade",
        animationSpeed: 0.95,
        position: "bottom",
        alignment: "center",
        maxLines: 2
      }
    },
    {
      id: "comic-bold",
      name: "Comic / Bold Impact",
      description: "High-contrast impact style with thick stroke & crisp shadow",
      sampleWordsByLang: {
        si: ["අන්න", "ඒක", "True!"],
        en: ["That's", "So", "True!"],
        ta: ["அதுதான்", "சரியான", "True!"]
      },
      activeWordIndex: 2,
      settings: {
        fontFamily: "FMDerana",
        englishFontFamily: "Arial",
        fontByLang: { si: "FMDerana", ta: "Noto Sans Tamil", en: "Arial" },
        fontSize: 52,
        textColor: "#FEF08A",
        highlightColor: "#EF4444",
        baseTintColor: "#000000",
        baseTintOpacity: 0,
        strokeColor: "#000000",
        strokeWidth: 6,
        glowIntensity: 36,
        glowRadius: 9,
        glowSpread: 22,
        dropShadowEnabled: true,
        shadowColor: "#000000",
        shadowAngle: 135,
        shadowDistance: 9,
        shadowBlur: 2,
        shadowOpacity: 95,
        animationStyle: "pop",
        animationSpeed: 1.45,
        position: "bottom",
        alignment: "center",
        maxLines: 1
      }
    }
  ];

  var SAMPLE_SEGMENTS_BY_LANG = {
    si: [
      {
        id: "raw-1",
        start: 0.3,
        end: 3.1,
        speaker: "කථික 1",
        text: "සුභ උදෑසනක් Friends, අද අපි VoXසිංහල ගැන කතා කරමු.",
        words: [
          { word: "සුභ", start: 0.3, end: 0.65 },
          { word: "උදෑසනක්", start: 0.68, end: 1.15 },
          { word: "Friends,", start: 1.18, end: 1.72 },
          { word: "අද", start: 1.85, end: 2.05 },
          { word: "අපි", start: 2.08, end: 2.28 },
          { word: "VoXසිංහල", start: 2.3, end: 2.65 },
          { word: "ගැන", start: 2.68, end: 2.84 },
          { word: "කතා කරමු.", start: 2.86, end: 3.1 }
        ]
      },
      {
        id: "raw-2",
        start: 3.25,
        end: 6.4,
        speaker: "කථික 1",
        text: "Premiere Pro වල Low GPU බරකින් 4K Captions හදන්න පුළුවන්.",
        words: [
          { word: "Premiere", start: 3.25, end: 3.65 },
          { word: "Pro", start: 3.68, end: 3.92 },
          { word: "වල", start: 3.95, end: 4.18 },
          { word: "Low", start: 4.2, end: 4.42 },
          { word: "GPU", start: 4.45, end: 4.78 },
          { word: "බරකින්", start: 4.82, end: 5.25 },
          { word: "4K", start: 5.28, end: 5.55 },
          { word: "Captions", start: 5.58, end: 5.95 },
          { word: "හදන්න", start: 5.98, end: 6.18 },
          { word: "පුළුවන්.", start: 6.2, end: 6.4 }
        ]
      }
    ],
    en: [
      {
        id: "raw-1",
        start: 0.3,
        end: 3.1,
        speaker: "Speaker 1",
        text: "Welcome back everyone, today we are exploring VoX Studio captions.",
        words: [
          { word: "Welcome", start: 0.3, end: 0.72 },
          { word: "back", start: 0.75, end: 1.0 },
          { word: "everyone,", start: 1.02, end: 1.48 },
          { word: "today", start: 1.6, end: 1.92 },
          { word: "we", start: 1.94, end: 2.08 },
          { word: "are", start: 2.1, end: 2.24 },
          { word: "exploring", start: 2.26, end: 2.7 },
          { word: "VoX", start: 2.72, end: 2.9 },
          { word: "captions.", start: 2.92, end: 3.1 }
        ]
      }
    ],
    ta: [
      {
        id: "raw-1",
        start: 0.3,
        end: 3.1,
        speaker: "பேச்சாளர் 1",
        text: "வணக்கம் Friends, இன்று நாம் Premiere Pro Captions பற்றிப் பேசலாம்.",
        words: [
          { word: "வணக்கம்", start: 0.3, end: 0.85 },
          { word: "Friends,", start: 0.88, end: 1.42 },
          { word: "இன்று", start: 1.55, end: 1.85 },
          { word: "நாம்", start: 1.88, end: 2.12 },
          { word: "Premiere", start: 2.15, end: 2.52 },
          { word: "Pro", start: 2.54, end: 2.74 },
          { word: "பேசலாம்.", start: 2.76, end: 3.1 }
        ]
      }
    ]
  };

  window.VoxPresets = {
    CAPTION_STYLE_PRESETS: CAPTION_STYLE_PRESETS,
    SAMPLE_SEGMENTS_BY_LANG: SAMPLE_SEGMENTS_BY_LANG
  };
})();
