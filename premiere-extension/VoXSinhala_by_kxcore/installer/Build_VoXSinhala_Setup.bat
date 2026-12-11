@echo off
setlocal EnableExtensions EnableDelayedExpansion

echo ============================================================================
echo   VoXSinhala by kxcore - Universal Windows Setup Builder
echo ============================================================================
echo.

set "SCRIPT_DIR=%~dp0"
set "EXT_ROOT=%SCRIPT_DIR%.."
set "BIN_DIR=%EXT_ROOT%\bin"
set "FFMPEG_EXE=%BIN_DIR%\ffmpeg.exe"

REM 1. Ensure ffmpeg.exe is bundled inside ..\bin so Setup.exe works on ANY PC
if not exist "!FFMPEG_EXE!" (
  echo [1/3] ffmpeg.exe not found in bin\. Downloading static Windows build...
  if not exist "!BIN_DIR!" mkdir "!BIN_DIR!"
  set "VOX_FFMPEG_DEST=!FFMPEG_EXE!"
  powershell -NoProfile -ExecutionPolicy Bypass -Command ^
    "$ProgressPreference='SilentlyContinue'; " ^
    "$zip = Join-Path $env:TEMP 'ffmpeg_essentials.zip'; " ^
    "$ext = Join-Path $env:TEMP 'ffmpeg_essentials_extract'; " ^
    "Invoke-WebRequest -Uri 'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip' -OutFile $zip; " ^
    "if (Test-Path -LiteralPath $ext) { Remove-Item -LiteralPath $ext -Recurse -Force }; " ^
    "Expand-Archive -Path $zip -DestinationPath $ext -Force; " ^
    "$found = Get-ChildItem -Path $ext -Filter 'ffmpeg.exe' -Recurse | Select-Object -First 1; " ^
    "if ($found -and $env:VOX_FFMPEG_DEST) { Copy-Item -LiteralPath $found.FullName -Destination $env:VOX_FFMPEG_DEST -Force }; " ^
    "Remove-Item -LiteralPath $zip -Force -ErrorAction SilentlyContinue; " ^
    "Remove-Item -LiteralPath $ext -Recurse -Force -ErrorAction SilentlyContinue;"
)

if exist "!FFMPEG_EXE!" (
  echo [OK] Bundled ffmpeg.exe ready: !FFMPEG_EXE!
) else (
  echo [WARN] Could not auto-download ffmpeg.exe. Setup will still build, and PCs with ffmpeg in PATH will work.
)

REM 2. Verify required installer assets
if not exist "!SCRIPT_DIR!Uninstall_VoXSinhala_Clean.bat" (
  echo [ERROR] Missing required file: !SCRIPT_DIR!Uninstall_VoXSinhala_Clean.bat
  pause
  exit /b 1
)

REM 3. Locate Inno Setup 6 Compiler (ISCC.exe)
set "ISCC_EXE="
if defined ProgramFiles(x86) (
  if exist "%ProgramFiles(x86)%\Inno Setup 6\ISCC.exe" set "ISCC_EXE=%ProgramFiles(x86)%\Inno Setup 6\ISCC.exe"
)
if not defined ISCC_EXE if defined ProgramFiles (
  if exist "%ProgramFiles%\Inno Setup 6\ISCC.exe" set "ISCC_EXE=%ProgramFiles%\Inno Setup 6\ISCC.exe"
)
if not defined ISCC_EXE (
  for /f "delims=" %%i in ('where ISCC.exe 2^>nul') do (
    if not defined ISCC_EXE set "ISCC_EXE=%%i"
  )
)

if not defined ISCC_EXE (
  echo.
  echo [ERROR] Inno Setup 6 (ISCC.exe) was not found on this PC.
  echo Download and install Inno Setup 6 from: https://jrsoftware.org/isdl.php
  echo Then double-click Build_VoXSinhala_Setup.bat again.
  pause
  exit /b 1
)

REM 4. Compile Setup .exe
echo [2/3] Compiling VoXSinhala_Setup.iss with Inno Setup...
"!ISCC_EXE!" "!SCRIPT_DIR!VoXSinhala_Setup.iss"
if errorlevel 1 (
  echo [ERROR] Inno Setup compilation failed.
  pause
  exit /b 1
)

echo.
echo [3/3] SUCCESS! Installer created at:
echo       !SCRIPT_DIR!output\VoXSinhala_by_kxcore_Setup.exe
echo.
echo   Clean Install: Automatically removes all older VoXSinhala builds ^& CEP caches before installing.
echo   Official Uninstaller: Registered in Windows Apps ^& Features, Start Menu, and bundled as:
echo       !SCRIPT_DIR!Uninstall_VoXSinhala_Clean.bat
echo.
pause

