/**
 * VoXසිංහල by kxcore — Premiere Pro CEP / ExtendScript Host Bridge
 * Handles self-healing hostscript loading, sequence/fps/aspect inspection,
 * timeline selection sync, multi-track placement, and selected-clip-only in-place updates.
 */
(function () {
  var fs = typeof require === "function" ? require("fs") : null;
  var path = typeof require === "function" ? require("path") : null;
  var os = typeof require === "function" ? require("os") : null;

  var csInterface = typeof CSInterface === "function"
    ? new CSInterface()
    : {
        evalScript: function (_s, cb) { if (typeof cb === "function") cb('{"ok":false,"error":"Browser preview"}'); },
        getSystemPath: function () { return ""; },
        addEventListener: function () {}
      };

  var state = {
    connected: false,
    loaded: false,
    appVersion: "",
    sequenceName: "",
    fps: 25,
    frameWidth: 1920,
    frameHeight: 1080,
    aspectCategory: "16:9",
    lastError: ""
  };

  function getExtensionRoot() {
    var root = "";
    try {
      root = csInterface.getSystemPath(CSInterface.SystemPath.EXTENSION) || "";
    } catch (e) {}
    if (!root && typeof window !== "undefined" && window.location && /^file:/i.test(window.location.href || "")) {
      var p = decodeURIComponent(window.location.href.replace(/^file:\/\/\//i, "").split(/[?#]/)[0]);
      if (path) root = path.resolve(path.dirname(p), "..");
    }
    return root;
  }

  function escapeForExtendScriptString(str) {
    return String(str || "")
      .replace(/\\/g, "\\\\")
      .replace(/"/g, '\\"')
      .replace(/\r/g, "\\r")
      .replace(/\n/g, "\\n");
  }

  function isEvalScriptFailure(raw) {
    if (typeof raw !== "string") return true;
    var trimmed = raw.trim();
    if (!trimmed) return true;
    if (/^EvalScript error\.?$/i.test(trimmed)) return true;
    if (/^JSX_ERR:/i.test(trimmed)) return true;
    return false;
  }

  function resolveHostScriptFile() {
    if (!fs || !path) return "";
    var root = getExtensionRoot();
    if (!root) return "";
    var candidate = path.join(root, "host", "hostscript.jsx");
    return fs.existsSync(candidate) ? candidate : "";
  }

  function selfHealHostScript(callback) {
    var jsxFile = resolveHostScriptFile();
    if (!jsxFile) {
      return callback(false, "hostscript.jsx not found in extension/host.");
    }
    var jsxUnix = jsxFile.replace(/\\/g, "/");
    var loader = 'try { $.evalFile("' + escapeForExtendScriptString(jsxUnix) + '"); "JSX_OK"; } catch (e) { "JSX_ERR:" + String(e) + (e && e.line ? " (line " + e.line + ")" : ""); }';
    csInterface.evalScript(loader, function (res) {
      if (typeof res === "string" && res.indexOf("JSX_OK") === 0) {
        state.loaded = true;
        callback(true, "");
      } else {
        callback(false, String(res || "EvalScript error loading hostscript.jsx"));
      }
    });
  }

  function evalJson(fnName, expr, callback) {
    if (typeof window === "undefined" || !window.__adobe_cep__) {
      return callback({ ok: false, offline: true, error: "Premiere Pro CEP host not connected (browser preview mode)." });
    }

    var wrapped = 'try { (typeof ' + fnName + ' === "function") ? ' + expr + ' : \'{"ok":false,"errorCode":"MISSING_FN","error":"' + fnName + ' not defined"}\'; } catch (err) { "JSX_ERR:" + String(err); }';
    csInterface.evalScript(wrapped, function (raw) {
      if (isEvalScriptFailure(raw)) {
        return selfHealHostScript(function (ok, loadErr) {
          if (!ok) {
            state.lastError = loadErr;
            return callback({ ok: false, error: "ExtendScript host load failed: " + loadErr });
          }
          csInterface.evalScript(wrapped, function (retryRaw) {
            if (isEvalScriptFailure(retryRaw)) {
              return callback({ ok: false, error: String(retryRaw || "ExtendScript eval error.") });
            }
            try {
              callback(JSON.parse(retryRaw.replace(/^\uFEFF/, "").trim()));
            } catch (eParse) {
              callback({ ok: false, error: "Invalid JSON from ExtendScript: " + String(retryRaw).slice(0, 140) });
            }
          });
        });
      }

      try {
        var parsed = JSON.parse(raw.replace(/^\uFEFF/, "").trim());
        if (parsed && parsed.errorCode === "MISSING_FN") {
          return selfHealHostScript(function (ok, loadErr) {
            if (!ok) return callback({ ok: false, error: loadErr });
            csInterface.evalScript(wrapped, function (retryRaw) {
              try {
                callback(JSON.parse(retryRaw.replace(/^\uFEFF/, "").trim()));
              } catch (e2) {
                callback({ ok: false, error: "ExtendScript retry parse error." });
              }
            });
          });
        }
        callback(parsed);
      } catch (e) {
        callback({ ok: false, error: "Invalid JSON response: " + String(raw).slice(0, 160) });
      }
    });
  }

  function getSequenceContext(sourceMode, callback) {
    evalJson("voxGetSequenceContext", 'voxGetSequenceContext("' + escapeForExtendScriptString(sourceMode) + '")', function (res) {
      if (res && res.frameWidth && res.frameHeight) {
        state.frameWidth = Number(res.frameWidth) || 1920;
        state.frameHeight = Number(res.frameHeight) || 1080;
        state.aspectCategory = res.aspectCategory || "16:9";
      }
      if (res && Number(res.fps) > 0) {
        state.fps = Number(res.fps);
      }
      if (res && res.sequenceName) {
        state.sequenceName = res.sequenceName;
      }
      state.connected = Boolean(res && (res.ok || res.sequenceName || res.projectName));
      callback(res);
    });
  }

  function getSequenceDisplayInfo(callback) {
    evalJson("voxGetSequenceDisplayInfo", "voxGetSequenceDisplayInfo()", function (res) {
      if (res && res.ok) {
        state.connected = true;
        state.sequenceName = res.sequenceName || "";
        state.fps = Number(res.fps) || 25;
        state.frameWidth = Number(res.frameWidth) || 1920;
        state.frameHeight = Number(res.frameHeight) || 1080;
        state.aspectCategory = res.aspectCategory || "16:9";
      }
      callback(res);
    });
  }

  function getSelectedCaptionClips(callback) {
    evalJson("voxGetSelectedCaptionClips", "voxGetSelectedCaptionClips()", callback);
  }

  function writeTempManifest(fileName, data) {
    if (!fs || !path || !os) return "";
    var dir = path.join(os.tmpdir(), "VoXSinhala_by_kxcore");
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    var manifestPath = path.join(dir, fileName);
    fs.writeFileSync(manifestPath, JSON.stringify(data), "utf8");
    return manifestPath;
  }

  function syncAnimatedCaptions(clips, callback) {
    if (typeof window === "undefined" || !window.__adobe_cep__) {
      return callback({ ok: true, offline: true, placedCount: clips.length });
    }
    var mPath = writeTempManifest("vox_sync_manifest.json", clips);
    if (mPath) {
      evalJson("voxSyncAnimatedCaptionsFromFile", 'voxSyncAnimatedCaptionsFromFile("' + escapeForExtendScriptString(mPath) + '")', callback);
    } else {
      evalJson("voxSyncAnimatedCaptions", 'voxSyncAnimatedCaptions("' + escapeForExtendScriptString(JSON.stringify(clips)) + '")', callback);
    }
  }

  function updateSelectedClipsInPlace(updates, callback) {
    if (typeof window === "undefined" || !window.__adobe_cep__) {
      return callback({ ok: true, offline: true, updatedCount: updates.length });
    }
    var mPath = writeTempManifest("vox_inplace_manifest.json", updates);
    if (mPath) {
      evalJson("voxUpdateClipsInPlaceFromFile", 'voxUpdateClipsInPlaceFromFile("' + escapeForExtendScriptString(mPath) + '")', callback);
    } else {
      evalJson("voxUpdateClipsInPlace", 'voxUpdateClipsInPlace("' + escapeForExtendScriptString(JSON.stringify(updates)) + '")', callback);
    }
  }

  function clearAnimatedCaptions(callback) {
    evalJson("voxClearAnimatedCaptions", "voxClearAnimatedCaptions()", callback);
  }

  function onHostEvent(evtName, handler) {
    try {
      if (csInterface && typeof csInterface.addEventListener === "function") {
        csInterface.addEventListener(evtName, handler);
      }
    } catch (e) {}
  }

  window.VoxPremiereBridge = {
    state: state,
    csInterface: csInterface,
    getExtensionRoot: getExtensionRoot,
    escapeForExtendScriptString: escapeForExtendScriptString,
    evalJson: evalJson,
    getSequenceContext: getSequenceContext,
    getSequenceDisplayInfo: getSequenceDisplayInfo,
    getSelectedCaptionClips: getSelectedCaptionClips,
    syncAnimatedCaptions: syncAnimatedCaptions,
    updateSelectedClipsInPlace: updateSelectedClipsInPlace,
    clearAnimatedCaptions: clearAnimatedCaptions,
    onHostEvent: onHostEvent
  };
})();
