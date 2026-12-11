/**
 * VoXසිංහල by kxcore — Core Config & Decoupled State Store
 * Separates generated word/timestamp content from visual style bindings
 * and enforces %APPDATA%\VoXSinhala_by_kxcore\config.json persistence.
 */
(function () {
  var fs = typeof require === "function" ? require("fs") : null;
  var path = typeof require === "function" ? require("path") : null;
  var os = typeof require === "function" ? require("os") : null;

  var DEFAULT_MODEL = "gemini-3.5-transcribe";

  var AVAILABLE_MODELS = [
    { id: "gemini-3.5-transcribe", label: "gemini-3.5-transcribe (Speech Transcription)" },
    { id: "gemini-3.5-flash-lite", label: "gemini-3.5-flash-lite (Fast Timestamps)" },
    { id: "gemini-4-hydrogen", label: "gemini-4-hydrogen (Gemini 4 Flash)" },
    { id: "gemini-4-neon", label: "gemini-4-neon (Pro Accuracy)" }
  ];

  var DEPRECATED_MODEL_FALLBACKS = {
    "gemini-2.5-flash": "gemini-3.5-flash-lite",
    "gemini-2.5-pro": "gemini-4-neon",
    "gemini-2.0-flash": "gemini-3.5-flash-lite",
    "gemini-2.0-pro": "gemini-4-neon",
    "gemini-2.0-flash-thinking": "gemini-3.5-flash-lite",
    "gemini-1.5-flash": "gemini-3.5-flash-lite",
    "gemini-1.5-pro": "gemini-4-neon",
    "gemini-pro": "gemini-3.5-flash-lite"
  };

  function normalizeModelId(rawModel) {
    if (!rawModel || typeof rawModel !== "string") return DEFAULT_MODEL;
    var cleaned = rawModel.trim().replace(/^models\//i, "").split(/[?:]/)[0].trim();
    if (!cleaned) return DEFAULT_MODEL;
    var lower = cleaned.toLowerCase();
    return DEPRECATED_MODEL_FALLBACKS[lower] || cleaned;
  }

  function getConfigDir() {
    if (!os || !path) return "";
    var appData = process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming");
    return path.join(appData, "VoXSinhala_by_kxcore");
  }

  function getConfigPath() {
    if (!path) return "";
    return path.join(getConfigDir(), "config.json");
  }

  function getDefaultConfig() {
    return {
      geminiApiKey: "",
      model: DEFAULT_MODEL,
      customModels: [],
      defaultFont: "FMBasuru",
      defaultEnglishFont: "Segoe UI",
      defaultFontByLang: {
        si: "FMBasuru",
        ta: "Noto Sans Tamil",
        en: "Segoe UI"
      },
      defaultLanguage: "si",
      autoCodeSwitch: true,
      previewEnabled: true,
      customPresets: []
    };
  }

  function loadConfig() {
    var fallback = getDefaultConfig();
    if (!fs) return fallback;
    try {
      var cfgPath = getConfigPath();
      if (fs.existsSync(cfgPath)) {
        var parsed = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
        var merged = Object.assign(fallback, parsed);
        merged.model = normalizeModelId(merged.model);
        merged.customModels = Array.isArray(merged.customModels)
          ? merged.customModels.map(normalizeModelId).filter(Boolean)
          : [];
        if (window.VoxFmFonts && typeof window.VoxFmFonts.normalizePrimaryFontForLang === "function") {
          merged.defaultFont = window.VoxFmFonts.normalizePrimaryFontForLang(merged.defaultFont, merged.defaultLanguage || "si");
        }
        return merged;
      }
    } catch (e) {}
    return fallback;
  }

  function saveConfig(patch) {
    if (!fs) return false;
    try {
      var dir = getConfigDir();
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      var current = loadConfig();
      var merged = Object.assign({}, current, patch || {});
      if (typeof merged.model === "string") {
        merged.model = normalizeModelId(merged.model);
      }
      if (Array.isArray(merged.customModels)) {
        merged.customModels = merged.customModels.map(normalizeModelId).filter(Boolean);
      }
      fs.writeFileSync(getConfigPath(), JSON.stringify(merged, null, 2), "utf8");
      return true;
    } catch (e) {
      return false;
    }
  }

  function getAllModels() {
    var cfg = loadConfig();
    var seen = {};
    var list = [];

    AVAILABLE_MODELS.forEach(function (m) {
      var id = normalizeModelId(m.id);
      if (!seen[id]) {
        seen[id] = true;
        list.push({ id: id, label: m.label || id, custom: false });
      }
    });

    (cfg.customModels || []).forEach(function (rawId) {
      var id = normalizeModelId(rawId);
      if (id && !seen[id]) {
        seen[id] = true;
        list.push({ id: id, label: id + " (Custom)", custom: true });
      }
    });

    if (cfg.model && !seen[cfg.model]) {
      seen[cfg.model] = true;
      list.push({ id: cfg.model, label: cfg.model + " (Custom)", custom: true });
    }

    return list;
  }

  function addCustomModel(rawModel) {
    var id = normalizeModelId(rawModel);
    if (!id) return null;
    var cfg = loadConfig();
    var customList = Array.isArray(cfg.customModels) ? cfg.customModels.slice() : [];
    var isBuiltIn = AVAILABLE_MODELS.some(function (m) { return m.id === id; });
    if (!isBuiltIn && customList.indexOf(id) === -1) {
      customList.push(id);
    }
    saveConfig({ customModels: customList, model: id });
    return id;
  }

  window.VoxConfig = {
    DEFAULT_MODEL: DEFAULT_MODEL,
    AVAILABLE_MODELS: AVAILABLE_MODELS,
    normalizeModelId: normalizeModelId,
    getConfigDir: getConfigDir,
    getConfigPath: getConfigPath,
    loadConfig: loadConfig,
    saveConfig: saveConfig,
    getAllModels: getAllModels,
    addCustomModel: addCustomModel
  };
})();
