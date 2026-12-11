/**
 * Standard Adobe CEP CSInterface Bridge for VoXසිංහල by kxcore (CEP 11/12 compatible)
 * Communicates with hostscript.jsx and queries CEP environment paths & capabilities.
 */
function CSInterface() {}

CSInterface.prototype.evalScript = function (script, callback) {
  var cb = typeof callback === "function" ? callback : function () {};
  if (window.__adobe_cep__ && typeof window.__adobe_cep__.evalScript === "function") {
    window.__adobe_cep__.evalScript(script, cb);
  } else {
    cb(JSON.stringify({ ok: false, error: "Not running inside Adobe CEP host." }));
  }
};

CSInterface.prototype.getSystemPath = function (pathType) {
  if (!window.__adobe_cep__ || typeof window.__adobe_cep__.getSystemPath !== "function") {
    return "";
  }
  var sysPath = window.__adobe_cep__.getSystemPath(pathType) || "";
  if (!sysPath) {
    return "";
  }
  try {
    sysPath = decodeURIComponent(sysPath);
  } catch (e) {
    try {
      sysPath = decodeURI(sysPath);
    } catch (e2) {}
  }

  var isWindows =
    (typeof process !== "undefined" && process.platform === "win32") ||
    (typeof navigator !== "undefined" && /Win/i.test(navigator.platform || navigator.userAgent || ""));

  if (isWindows) {
    // CEP on Windows commonly returns file:///C:/Program%20Files%20(x86)/...
    sysPath = sysPath
      .replace(/^file:\/\/\/([a-zA-Z]:)/, "$1")
      .replace(/^file:\/\/localhost\/([a-zA-Z]:)/i, "$1")
      .replace(/^file:\/\//i, "\\\\")
      .replace(/\//g, "\\");
  } else {
    sysPath = sysPath.replace(/^file:\/\//i, "");
  }
  return sysPath;
};

CSInterface.prototype.addEventListener = function (type, listener, obj) {
  if (window.__adobe_cep__ && typeof window.__adobe_cep__.addEventListener === "function") {
    window.__adobe_cep__.addEventListener(type, listener, obj);
  }
};

CSInterface.prototype.removeEventListener = function (type, listener, obj) {
  if (window.__adobe_cep__ && typeof window.__adobe_cep__.removeEventListener === "function") {
    window.__adobe_cep__.removeEventListener(type, listener, obj);
  }
};

CSInterface.prototype.dispatchEvent = function (event) {
  if (window.__adobe_cep__ && typeof window.__adobe_cep__.dispatchEvent === "function" && event) {
    if (typeof event.data === "object") {
      event.data = JSON.stringify(event.data);
    }
    window.__adobe_cep__.dispatchEvent(event);
  }
};

CSInterface.prototype.getHostEnvironment = function () {
  if (window.__adobe_cep__ && typeof window.__adobe_cep__.getHostEnvironment === "function") {
    var raw = window.__adobe_cep__.getHostEnvironment();
    try {
      return typeof raw === "string" ? JSON.parse(raw) : raw;
    } catch (e) {
      if (typeof console !== "undefined" && console.error) {
        console.error("[VoXSinhala CSInterface] Failed to parse getHostEnvironment raw response:", raw, e);
      }
    }
  }
  return { appName: "PPRO", appVersion: "" };
};

CSInterface.prototype.getHostCapabilities = function () {
  if (window.__adobe_cep__ && typeof window.__adobe_cep__.getHostCapabilities === "function") {
    try {
      return JSON.parse(window.__adobe_cep__.getHostCapabilities());
    } catch (e) {}
  }
  return {};
};

CSInterface.prototype.getExtensionID = function () {
  if (window.__adobe_cep__ && typeof window.__adobe_cep__.getExtensionId === "function") {
    return window.__adobe_cep__.getExtensionId();
  }
  return "com.kxcore.voxsinhala.panel";
};

CSInterface.prototype.getCurrentApiVersion = function () {
  if (window.__adobe_cep__ && typeof window.__adobe_cep__.getCurrentApiVersion === "function") {
    try {
      return JSON.parse(window.__adobe_cep__.getCurrentApiVersion());
    } catch (e) {}
  }
  return { major: 12, minor: 0, micro: 0 };
};

CSInterface.prototype.getOSInformation = function () {
  var userAgent = typeof navigator !== "undefined" ? (navigator.userAgent || "") : "";
  if (typeof process !== "undefined" && process.platform) {
    return process.platform + " (" + process.arch + ")";
  }
  return userAgent || "Unknown OS";
};

function CSEvent(type, scope, appId, extensionId) {
  this.type = type;
  this.scope = scope || "APPLICATION";
  this.appId = appId || "";
  this.extensionId = extensionId || "";
  this.data = "";
}

CSInterface.SystemPath = {
  USER_DATA: "userData",
  COMMON_FILES: "commonFiles",
  MY_DOCUMENTS: "myDocuments",
  APPLICATION: "application",
  EXTENSION: "extension",
  HOST_APPLICATION: "hostApplication"
};
