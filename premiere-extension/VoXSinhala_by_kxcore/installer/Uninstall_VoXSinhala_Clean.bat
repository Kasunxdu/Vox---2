@echo off
setlocal EnableExtensions EnableDelayedExpansion

REM ============================================================================
REM VoXSinhala by kxcore - Official Clean Uninstaller & Cache Sweeper
REM Removes ALL old/current VoXSinhala extension files, CEP/CEF caches,
REM temp renders, registry entries, and user config folders for a 100% clean state.
REM Supports /silent and /keepconfig flags.
REM ============================================================================

set "SILENT_MODE=0"
set "KEEP_CONFIG=0"
for %%A in (%*) do (
  if /I "%%~A"=="/silent" set "SILENT_MODE=1"
  if /I "%%~A"=="--silent" set "SILENT_MODE=1"
  if /I "%%~A"=="/keepconfig" set "KEEP_CONFIG=1"
  if /I "%%~A"=="--keepconfig" set "KEEP_CONFIG=1"
)

set "RELAUNCH_ARGS="
if "%SILENT_MODE%"=="1" set "RELAUNCH_ARGS=!RELAUNCH_ARGS! /silent"
if "%KEEP_CONFIG%"=="1" set "RELAUNCH_ARGS=!RELAUNCH_ARGS! /keepconfig"

REM If running from inside the extension folder that is about to be deleted, copy to %TEMP% first
set "SELF_TEMP=%TEMP%\VoXSinhala_Uninstall_Runner.bat"
if /I not "%~f0"=="%SELF_TEMP%" (
  echo "%~dp0" | find /I "CEP\extensions" >nul
  if not errorlevel 1 (
    copy /Y "%~f0" "%SELF_TEMP%" >nul
    if exist "%SELF_TEMP%" (
      call "%SELF_TEMP%" !RELAUNCH_ARGS!
      exit /b %errorlevel%
    )
  )
)

REM Auto-elevate to Administrator so Program Files (x86)\Common Files can be wiped
net session >nul 2>&1
if errorlevel 1 (
  if "%SILENT_MODE%"=="0" (
    echo [INFO] Requesting Administrator permission to cleanly remove VoXSinhala files...
  )
  if defined RELAUNCH_ARGS (
    powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process -FilePath '%~f0' -ArgumentList '%RELAUNCH_ARGS:~1%' -Verb RunAs -Wait"
  ) else (
    powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process -FilePath '%~f0' -Verb RunAs -Wait"
  )
  exit /b %errorlevel%
)

if "%SILENT_MODE%"=="0" (
  echo ============================================================================
  echo   VoXSinhala by kxcore - Official Clean Uninstaller
  echo ============================================================================
  echo.
  echo This will completely remove:
  echo   1. All VoXSinhala CEP extension versions in Program Files / AppData
  echo   2. All Adobe Premiere Pro CEP browser caches (cep_cache) for VoXSinhala
  echo   3. All temporary audio/PNG caption render folders in %%TEMP%%
  if "%KEEP_CONFIG%"=="0" (
    echo   4. Saved config.json, API key, and custom presets in %%APPDATA%%
  ) else (
    echo   4. ^(Skipped: /keepconfig keeps %%APPDATA%%\VoXSinhala_by_kxcore^)
  )
  echo   5. Windows Programs ^& Features uninstall entries for VoXSinhala
  echo.
  choice /C YN /M "Proceed with complete clean uninstall"
  if errorlevel 2 (
    echo Cancelled by user.
    pause
    exit /b 0
  )
)

echo.
echo [1/5] Checking running Adobe Premiere Pro / CEPHtmlEngine processes...
tasklist /FI "IMAGENAME eq Adobe Premiere Pro.exe" 2>nul | find /I "Adobe Premiere Pro.exe" >nul
if not errorlevel 1 (
  if "%SILENT_MODE%"=="0" (
    echo [WARN] Adobe Premiere Pro is currently running.
    choice /C YN /M "Close Adobe Premiere Pro now so locked extension/cache files can be wiped"
    if errorlevel 2 (
      echo [ERROR] Please close Adobe Premiere Pro first and run this uninstaller again.
      pause
      exit /b 1
    )
  )
  taskkill /F /IM "Adobe Premiere Pro.exe" >nul 2>&1
  timeout /t 2 /nobreak >nul
)
taskkill /F /IM "CEPHtmlEngine.exe" >nul 2>&1

echo [2/5] Running any registered Inno Setup uninstaller for VoXSinhala...
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$roots = @('HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall', 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall', 'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall');" ^
  "foreach ($r in $roots) {" ^
  "  if (Test-Path $r) {" ^
  "    Get-ChildItem $r -ErrorAction SilentlyContinue | ForEach-Object {" ^
  "      $p = Get-ItemProperty $_.PSPath -ErrorAction SilentlyContinue;" ^
  "      if ($p -and (($p.DisplayName -match 'VoX') -or ($_.PSChildName -match '9E4A2F7B-7B1D-4C62-9F8E-3A5C8B71D204') -or ($p.InstallLocation -match 'VoXSinhala'))) {" ^
  "        $un = $p.QuietUninstallString; if (-not $un) { $un = $p.UninstallString };" ^
  "        if ($un) {" ^
  "          $exe = $un.Trim('\"').Split(' /')[0];" ^
  "          if ($un -match '^\"([^\"]+)\"') { $exe = $matches[1] };" ^
  "          if (Test-Path -LiteralPath $exe) {" ^
  "            Write-Host ('  -> Running uninstaller: ' + $exe);" ^
  "            Start-Process -FilePath $exe -ArgumentList '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART' -Wait -NoNewWindow -ErrorAction SilentlyContinue;" ^
  "          }" ^
  "        }" ^
  "      }" ^
  "    }" ^
  "  }" ^
  "}"

echo [3/5] Removing all VoXSinhala CEP extension folders (current ^& legacy)...
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$cepDirs = @(" ^
  "  (Join-Path ${env:ProgramFiles(x86)} 'Common Files\Adobe\CEP\extensions')," ^
  "  (Join-Path $env:ProgramFiles 'Common Files\Adobe\CEP\extensions')," ^
  "  (Join-Path $env:APPDATA 'Adobe\CEP\extensions')," ^
  "  (Join-Path $env:LOCALAPPDATA 'Adobe\CEP\extensions')" ^
  ");" ^
  "foreach ($d in $cepDirs) {" ^
  "  if ($d -and (Test-Path -LiteralPath $d)) {" ^
  "    Get-ChildItem -LiteralPath $d -Force -ErrorAction SilentlyContinue | Where-Object { $_.Name -match 'vox.*sinhala|com\.kxcore\.voxsinhala' } | ForEach-Object {" ^
  "      Write-Host ('  -> Deleting extension: ' + $_.FullName);" ^
  "      Remove-Item -LiteralPath $_.FullName -Recurse -Force -ErrorAction SilentlyContinue;" ^
  "    }" ^
  "  }" ^
  "}"

echo [4/5] Clearing Adobe CEP browser cache, logs, and temp render files...
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$tempDirs = @($env:TEMP, $env:TMP, (Join-Path $env:LOCALAPPDATA 'Temp')) | Select-Object -Unique;" ^
  "foreach ($t in $tempDirs) {" ^
  "  if ($t -and (Test-Path -LiteralPath $t)) {" ^
  "    Get-ChildItem -LiteralPath $t -Force -ErrorAction SilentlyContinue | Where-Object { ($_.Name -match 'VoXSinhala|com\.kxcore\.voxsinhala') -and ($_.Name -ne 'VoXSinhala_Uninstall_Runner.bat') } | ForEach-Object {" ^
  "      Write-Host ('  -> Deleting temp: ' + $_.FullName);" ^
  "      Remove-Item -LiteralPath $_.FullName -Recurse -Force -ErrorAction SilentlyContinue;" ^
  "    };" ^
  "    $cepCache = Join-Path $t 'cep_cache';" ^
  "    if (Test-Path -LiteralPath $cepCache) {" ^
  "      Get-ChildItem -LiteralPath $cepCache -Force -ErrorAction SilentlyContinue | Where-Object { $_.Name -match 'voxsinhala|com\.kxcore\.voxsinhala' } | ForEach-Object {" ^
  "        Write-Host ('  -> Clearing CEP cache: ' + $_.FullName);" ^
  "        Remove-Item -LiteralPath $_.FullName -Recurse -Force -ErrorAction SilentlyContinue;" ^
  "      }" ^
  "    }" ^
  "  }" ^
  "}" ^
  "$cepLogDir = Join-Path $env:APPDATA 'Adobe\CEP\logs';" ^
  "if (Test-Path -LiteralPath $cepLogDir) {" ^
  "  Get-ChildItem -LiteralPath $cepLogDir -Force -ErrorAction SilentlyContinue | Where-Object { $_.Name -match 'voxsinhala|com\.kxcore\.voxsinhala' } | ForEach-Object {" ^
  "    Remove-Item -LiteralPath $_.FullName -Recurse -Force -ErrorAction SilentlyContinue;" ^
  "  }" ^
  "}"

echo [5/5] Cleaning user config ^& Start Menu shortcuts...
if "%KEEP_CONFIG%"=="0" (
  powershell -NoProfile -ExecutionPolicy Bypass -Command ^
    "$cfgDirs = @((Join-Path $env:APPDATA 'VoXSinhala_by_kxcore'), (Join-Path $env:LOCALAPPDATA 'VoXSinhala_by_kxcore'));" ^
    "foreach ($c in $cfgDirs) {" ^
    "  if ($c -and (Test-Path -LiteralPath $c)) {" ^
    "    Write-Host ('  -> Deleting config folder: ' + $c);" ^
    "    Remove-Item -LiteralPath $c -Recurse -Force -ErrorAction SilentlyContinue;" ^
    "  }" ^
    "}"
)
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$smDirs = @((Join-Path $env:ProgramData 'Microsoft\Windows\Start Menu\Programs\VoXSinhala by kxcore'), (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\VoXSinhala by kxcore'));" ^
  "foreach ($sm in $smDirs) { if (Test-Path -LiteralPath $sm) { Remove-Item -LiteralPath $sm -Recurse -Force -ErrorAction SilentlyContinue; } }"

echo.
echo [OK] Clean uninstall complete! All previous VoXSinhala files and caches have been removed.
if "%SILENT_MODE%"=="0" pause
exit /b 0
