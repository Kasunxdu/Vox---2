# VoXසිංහල by kxcore — Windows Universal Setup & Build Guide

## 1. Universal PC Compatibility Checklist (Included)
- **Multilingual Captions (`සිංහල` / `English` / `தமிழ்`)**: Language switcher sends dedicated Gemini transcription prompts and language-specific hesitation filler cleanup.
- **Automatic Local Windows Font Scanning**: `client/js/font-scanner.js` reads TrueType/OpenType font names from both `C:\Windows\Fonts` and `%LOCALAPPDATA%\Microsoft\Windows\Fonts` (per-user fonts), plus allows browsing any standalone `.ttf` / `.otf` / `.ttc` file. Built-in Windows fonts (`Nirmala UI`, `Iskoola Pota`, `Latha`, `Segoe UI`) work on any standard Windows 10/11 PC out of the box.
- **Premiere Pro CC 2019–2026+ Support**: `CSXS/manifest.xml` targets `CSXS 9.0+` and `VoXSinhala_Setup.iss` sets `PlayerDebugMode=1` across `CSXS.9` through `CSXS.14`.
- **Self-Contained Low-GPU Audio Extraction**: `Build_VoXSinhala_Setup.bat` automatically bundles a static `ffmpeg.exe` into `bin\ffmpeg.exe` so the compiled `.exe` works on any target Windows PC without needing FFmpeg pre-installed.

## 2. One-Click Build of `VoXSinhala_by_kxcore_Setup.exe` (Windows)
1. Install **Inno Setup 6** (Unicode) from `https://jrsoftware.org/isdl.php`.
2. Double-click `installer\Build_VoXSinhala_Setup.bat`.
   - It automatically downloads/bundles static `ffmpeg.exe` into `bin\ffmpeg.exe` (if not already present).
   - It compiles `installer\VoXSinhala_Setup.iss` into:
     `installer\output\VoXSinhala_by_kxcore_Setup.exe`
3. Share or run `VoXSinhala_by_kxcore_Setup.exe` on any Windows 10/11 PC with Adobe Premiere Pro installed.

## 3. Manual Local Testing in Premiere Pro (Windows)
1. Copy `VoXSinhala_by_kxcore` to:
   `C:\Program Files (x86)\Common Files\Adobe\CEP\extensions\VoXSinhala_by_kxcore`
2. Enable CEP debug mode in Windows Registry (`CSXS.9`–`CSXS.14`), e.g.:
   `reg add HKCU\Software\Adobe\CSXS.12 /v PlayerDebugMode /t REG_SZ /d 1 /f`
3. Launch Adobe Premiere Pro -> **Window > Extensions > VoXසිංහල (by kxcore)**.
4. Inspect live CEP panel logs in Chrome/Edge at `http://localhost:8088`.
