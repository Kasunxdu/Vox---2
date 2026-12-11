; ============================================================================
; VoXSinhala_by_kxcore - Windows Inno Setup 6 Script (Clean Install & Official Uninstaller)
; Builds: VoXSinhala_by_kxcore_Setup.exe
; Installs Adobe Premiere Pro CEP Extension + writes %APPDATA%\VoXSinhala_by_kxcore\config.json
; Automatically removes previous versions, legacy folders & Adobe CEP caches on install,
; and provides a full clean uninstaller in Windows Apps & Features + Start Menu.
; ============================================================================

#define MyAppName "VoXSinhala by kxcore"
#define MyAppDisplay "VoXසිංහල by kxcore"
#define MyAppVersion "1.0.0"
#define MyAppPublisher "kxcore"
#define MyAppId "{{9E4A2F7B-7B1D-4C62-9F8E-3A5C8B71D204}"
#define ExtFolderName "VoXSinhala_by_kxcore"

[Setup]
AppId={#MyAppId}
AppName={#MyAppDisplay}
AppVersion={#MyAppVersion}
AppPublisher={#MyAppPublisher}
; Premiere Pro scans 32-bit Common Files on 64-bit Windows:
; C:\Program Files (x86)\Common Files\Adobe\CEP\extensions\VoXSinhala_by_kxcore
DefaultDirName={commoncf32}\Adobe\CEP\extensions\{#ExtFolderName}
DefaultGroupName={#MyAppName}
DisableDirPage=yes
DisableProgramGroupPage=yes
OutputDir=.\output
OutputBaseFilename=VoXSinhala_by_kxcore_Setup
Compression=lzma2/ultra64
SolidCompression=yes
WizardStyle=modern
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
UninstallDisplayName={#MyAppDisplay}
UninstallDisplayIcon={uninstallexe}
CloseApplications=no
SetupLogging=yes

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "factoryreset"; Description: "Clean factory reset (also remove previous Gemini API key, custom models & presets in %APPDATA%)"; Flags: unchecked

[Files]
; Copy CEP Extension files relative to this .iss script (parent directory)
Source: "..\CSXS\*"; DestDir: "{app}\CSXS"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\client\*"; DestDir: "{app}\client"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\host\*"; DestDir: "{app}\host"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\.debug"; DestDir: "{app}"; Flags: ignoreversion
; Bundled static ffmpeg.exe for 0%-GPU audio-only extraction on any Windows PC
Source: "..\bin\*"; DestDir: "{app}\bin"; Flags: ignoreversion recursesubdirs createallsubdirs skipifsourcedoesntexist
; Official standalone deep clean uninstaller & cache sweeper
Source: ".\Uninstall_VoXSinhala_Clean.bat"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{commonprograms}\{#MyAppName}\Uninstall VoXSinhala (Clean)"; Filename: "{uninstallexe}"
Name: "{commonprograms}\{#MyAppName}\Deep Clean Tool (Remove All Old Files & Caches)"; Filename: "{app}\Uninstall_VoXSinhala_Clean.bat"

[Registry]
; Enable CEP PlayerDebugMode across Premiere Pro CC 2019-2026+ (CSXS 9 through 16)
Root: HKCU; Subkey: "Software\Adobe\CSXS.9"; ValueType: string; ValueName: "PlayerDebugMode"; ValueData: "1"; Flags: uninsdeletevalue
Root: HKCU; Subkey: "Software\Adobe\CSXS.10"; ValueType: string; ValueName: "PlayerDebugMode"; ValueData: "1"; Flags: uninsdeletevalue
Root: HKCU; Subkey: "Software\Adobe\CSXS.11"; ValueType: string; ValueName: "PlayerDebugMode"; ValueData: "1"; Flags: uninsdeletevalue
Root: HKCU; Subkey: "Software\Adobe\CSXS.12"; ValueType: string; ValueName: "PlayerDebugMode"; ValueData: "1"; Flags: uninsdeletevalue
Root: HKCU; Subkey: "Software\Adobe\CSXS.13"; ValueType: string; ValueName: "PlayerDebugMode"; ValueData: "1"; Flags: uninsdeletevalue
Root: HKCU; Subkey: "Software\Adobe\CSXS.14"; ValueType: string; ValueName: "PlayerDebugMode"; ValueData: "1"; Flags: uninsdeletevalue
Root: HKCU; Subkey: "Software\Adobe\CSXS.15"; ValueType: string; ValueName: "PlayerDebugMode"; ValueData: "1"; Flags: uninsdeletevalue
Root: HKCU; Subkey: "Software\Adobe\CSXS.16"; ValueType: string; ValueName: "PlayerDebugMode"; ValueData: "1"; Flags: uninsdeletevalue

[UninstallDelete]
Type: filesandordirs; Name: "{app}"
Type: filesandordirs; Name: "{localappdata}\Temp\{#ExtFolderName}"

[Code]
var
  ApiConfigPage: TWizardPage;
  ApiKeyEdit: TNewEdit;
  LangCombo: TNewComboBox;
  ModelCombo: TNewComboBox;
  FontCombo: TNewComboBox;

function EscapeJsonString(const S: string): string;
var
  I: Integer;
  Ch: Char;
begin
  Result := '';
  for I := 1 to Length(S) do
  begin
    Ch := S[I];
    if Ch = '\' then
      Result := Result + '\\'
    else if Ch = '"' then
      Result := Result + '\"'
    else if (Ch <> #13) and (Ch <> #10) then
      Result := Result + Ch;
  end;
end;

function MapLangCode(const LabelText: string): string;
begin
  if Pos('English', LabelText) > 0 then
    Result := 'en'
  else if Pos('Tamil', LabelText) > 0 then
    Result := 'ta'
  else
    Result := 'si';
end;

function NormalizeModelId(const Raw: string): string;
var
  S: string;
begin
  S := Trim(Raw);
  if Pos('models/', Lowercase(S)) = 1 then
    Delete(S, 1, 7);
  if S = '' then
    S := 'gemini-3.5-transcribe';
  Result := S;
end;

function IsProcessRunning(const ExeName: string): Boolean;
var
  ResultCode: Integer;
begin
  Result := False;
  if Exec('cmd.exe', '/C tasklist /FI "IMAGENAME eq ' + ExeName + '" 2>nul | find /I "' + ExeName + '" >nul', '', SW_HIDE, ewWaitUntilTerminated, ResultCode) then
    Result := (ResultCode = 0);
end;

procedure KillProcess(const ExeName: string);
var
  ResultCode: Integer;
begin
  Exec('taskkill.exe', '/F /IM "' + ExeName + '"', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
end;

function EnsurePremiereClosed(IsUninstall: Boolean): Boolean;
var
  IsSilent: Boolean;
begin
  Result := True;
  if IsUninstall then
    IsSilent := UninstallSilent()
  else
    IsSilent := WizardSilent();

  if IsProcessRunning('Adobe Premiere Pro.exe') then
  begin
    if not IsSilent then
    begin
      if MsgBox(
        'Adobe Premiere Pro is currently running.' + #13#10 + #13#10 +
        'To cleanly remove all previous VoXSinhala files and CEP caches, Premiere Pro must be closed first.' + #13#10 + #13#10 +
        'Click Yes to close Premiere Pro automatically and continue, or No to cancel.',
        mbConfirmation, MB_YESNO) = IDNO then
      begin
        Result := False;
        Exit;
      end;
    end;
    KillProcess('Adobe Premiere Pro.exe');
    Sleep(1500);
  end;

  KillProcess('CEPHtmlEngine.exe');
  Sleep(400);
end;

function HasUninstallKeepConfigFlag(): Boolean;
var
  I: Integer;
begin
  Result := False;
  for I := 1 to ParamCount do
  begin
    if Uppercase(ParamStr(I)) = '/KEEPCONFIG' then
    begin
      Result := True;
      Exit;
    end;
  end;
end;

procedure RunCleanSweepPs1(DeleteUserConfig, RunOldUninstallers: Boolean);
var
  PsPath, PsScript, UninstallArgs: string;
  ResultCode: Integer;
begin
  PsPath := ExpandConstant('{localappdata}\Temp\voxsinhala_clean_sweep.ps1');
  if DeleteUserConfig then
    UninstallArgs := '''/VERYSILENT /SUPPRESSMSGBOXES /NORESTART'''
  else
    UninstallArgs := '''/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /KEEPCONFIG''';

  PsScript := '$ErrorActionPreference = ''SilentlyContinue''' + #13#10;

  if RunOldUninstallers then
  begin
    PsScript := PsScript +
      '$roots = @(''HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall'', ''HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall'', ''HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall'')' + #13#10 +
      'foreach ($r in $roots) {' + #13#10 +
      '  if (Test-Path $r) {' + #13#10 +
      '    Get-ChildItem $r | ForEach-Object {' + #13#10 +
      '      $p = Get-ItemProperty $_.PSPath' + #13#10 +
      '      if ($p -and (($p.DisplayName -match ''VoX'') -or ($_.PSChildName -match ''9E4A2F7B-7B1D-4C62-9F8E-3A5C8B71D204'') -or ($p.InstallLocation -match ''VoXSinhala''))) {' + #13#10 +
      '        $un = $p.QuietUninstallString; if (-not $un) { $un = $p.UninstallString }' + #13#10 +
      '        if ($un) {' + #13#10 +
      '          $exe = $un.Trim(''"'').Split('' /'')[0]' + #13#10 +
      '          if ($un -match ''^"([^"]+)"'') { $exe = $matches[1] }' + #13#10 +
      '          if ($exe -and (Test-Path -LiteralPath $exe)) {' + #13#10 +
      '            Start-Process -FilePath $exe -ArgumentList ' + UninstallArgs + ' -Wait -NoNewWindow' + #13#10 +
      '          }' + #13#10 +
      '        }' + #13#10 +
      '      }' + #13#10 +
      '    }' + #13#10 +
      '  }' + #13#10 +
      '}' + #13#10;
  end;

  PsScript := PsScript +
    '$cepDirs = @(' + #13#10 +
    '  (Join-Path ${env:ProgramFiles(x86)} ''Common Files\Adobe\CEP\extensions''),' + #13#10 +
    '  (Join-Path $env:ProgramFiles ''Common Files\Adobe\CEP\extensions''),' + #13#10 +
    '  (Join-Path $env:APPDATA ''Adobe\CEP\extensions''),' + #13#10 +
    '  (Join-Path $env:LOCALAPPDATA ''Adobe\CEP\extensions'')' + #13#10 +
    ')' + #13#10 +
    'foreach ($d in $cepDirs) {' + #13#10 +
    '  if ($d -and (Test-Path -LiteralPath $d)) {' + #13#10 +
    '    Get-ChildItem -LiteralPath $d -Force | Where-Object { $_.Name -match ''vox.*sinhala|com\.kxcore\.voxsinhala'' } | ForEach-Object {' + #13#10 +
    '      Remove-Item -LiteralPath $_.FullName -Recurse -Force' + #13#10 +
    '    }' + #13#10 +
    '  }' + #13#10 +
    '}' + #13#10 +
    '$tempDirs = @($env:TEMP, $env:TMP, (Join-Path $env:LOCALAPPDATA ''Temp'')) | Select-Object -Unique' + #13#10 +
    'foreach ($t in $tempDirs) {' + #13#10 +
    '  if ($t -and (Test-Path -LiteralPath $t)) {' + #13#10 +
    '    Get-ChildItem -LiteralPath $t -Force | Where-Object { ($_.Name -match ''VoXSinhala|com\.kxcore\.voxsinhala'') -and ($_.Name -ne ''voxsinhala_clean_sweep.ps1'') } | ForEach-Object {' + #13#10 +
    '      Remove-Item -LiteralPath $_.FullName -Recurse -Force' + #13#10 +
    '    }' + #13#10 +
    '    $cepCache = Join-Path $t ''cep_cache''' + #13#10 +
    '    if (Test-Path -LiteralPath $cepCache) {' + #13#10 +
    '      Get-ChildItem -LiteralPath $cepCache -Force | Where-Object { $_.Name -match ''voxsinhala|com\.kxcore\.voxsinhala'' } | ForEach-Object {' + #13#10 +
    '        Remove-Item -LiteralPath $_.FullName -Recurse -Force' + #13#10 +
    '      }' + #13#10 +
    '    }' + #13#10 +
    '  }' + #13#10 +
    '}' + #13#10 +
    '$cepLogDir = Join-Path $env:APPDATA ''Adobe\CEP\logs''' + #13#10 +
    'if (Test-Path -LiteralPath $cepLogDir) {' + #13#10 +
    '  Get-ChildItem -LiteralPath $cepLogDir -Force | Where-Object { $_.Name -match ''voxsinhala|com\.kxcore\.voxsinhala'' } | ForEach-Object {' + #13#10 +
    '    Remove-Item -LiteralPath $_.FullName -Recurse -Force' + #13#10 +
    '  }' + #13#10 +
    '}' + #13#10;

  if DeleteUserConfig then
  begin
    PsScript := PsScript +
      '$cfgDirs = @((Join-Path $env:APPDATA ''VoXSinhala_by_kxcore''), (Join-Path $env:LOCALAPPDATA ''VoXSinhala_by_kxcore''))' + #13#10 +
      'foreach ($c in $cfgDirs) {' + #13#10 +
      '  if ($c -and (Test-Path -LiteralPath $c)) {' + #13#10 +
      '    Remove-Item -LiteralPath $c -Recurse -Force' + #13#10 +
      '  }' + #13#10 +
      '}' + #13#10 +
      '$smDirs = @((Join-Path $env:ProgramData ''Microsoft\Windows\Start Menu\Programs\VoXSinhala by kxcore''), (Join-Path $env:APPDATA ''Microsoft\Windows\Start Menu\Programs\VoXSinhala by kxcore''))' + #13#10 +
      'foreach ($sm in $smDirs) {' + #13#10 +
      '  if (Test-Path -LiteralPath $sm) { Remove-Item -LiteralPath $sm -Recurse -Force }' + #13#10 +
      '}' + #13#10;
  end;

  SaveStringToFile(PsPath, PsScript, False);
  Exec('powershell.exe', '-NoProfile -ExecutionPolicy Bypass -File "' + PsPath + '"', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  DeleteFile(PsPath);
end;

procedure InitializeWizard();
var
  LblKey, LblLang, LblModel, LblFont, LblHint: TNewStaticText;
begin
  ApiConfigPage := CreateCustomPage(
    wpSelectTasks,
    'Gemini API & Caption Preferences',
    'Configure your Google Gemini API key, default caption language, and font for Premiere Pro.'
  );

  LblKey := TNewStaticText.Create(ApiConfigPage);
  LblKey.Parent := ApiConfigPage.Surface;
  LblKey.Left := 0;
  LblKey.Top := 2;
  LblKey.Caption := 'Gemini API Key (saved locally to %APPDATA%\VoXSinhala_by_kxcore\config.json):';

  ApiKeyEdit := TNewEdit.Create(ApiConfigPage);
  ApiKeyEdit.Parent := ApiConfigPage.Surface;
  ApiKeyEdit.Left := 0;
  ApiKeyEdit.Top := 20;
  ApiKeyEdit.Width := ApiConfigPage.SurfaceWidth;
  ApiKeyEdit.PasswordChar := '*';
  ApiKeyEdit.Text := '';

  LblLang := TNewStaticText.Create(ApiConfigPage);
  LblLang.Parent := ApiConfigPage.Surface;
  LblLang.Left := 0;
  LblLang.Top := 50;
  LblLang.Caption := 'Default Caption Language:';

  LangCombo := TNewComboBox.Create(ApiConfigPage);
  LangCombo.Parent := ApiConfigPage.Surface;
  LangCombo.Left := 0;
  LangCombo.Top := 68;
  LangCombo.Width := ApiConfigPage.SurfaceWidth;
  LangCombo.Style := csDropDownList;
  LangCombo.Items.Add('Sinhala (si)');
  LangCombo.Items.Add('English (en)');
  LangCombo.Items.Add('Tamil (ta)');
  LangCombo.ItemIndex := 0;

  LblModel := TNewStaticText.Create(ApiConfigPage);
  LblModel.Parent := ApiConfigPage.Surface;
  LblModel.Left := 0;
  LblModel.Top := 98;
  LblModel.Caption := 'Default Gemini Transcription Model (select or type custom ID):';

  ModelCombo := TNewComboBox.Create(ApiConfigPage);
  ModelCombo.Parent := ApiConfigPage.Surface;
  ModelCombo.Left := 0;
  ModelCombo.Top := 116;
  ModelCombo.Width := ApiConfigPage.SurfaceWidth;
  ModelCombo.Style := csDropDown;
  ModelCombo.Items.Add('gemini-3.5-transcribe');
  ModelCombo.Items.Add('gemini-3.5-flash-lite');
  ModelCombo.Items.Add('gemini-4-hydrogen');
  ModelCombo.Items.Add('gemini-4-neon');
  ModelCombo.ItemIndex := 0;

  LblFont := TNewStaticText.Create(ApiConfigPage);
  LblFont.Parent := ApiConfigPage.Surface;
  LblFont.Left := 0;
  LblFont.Top := 146;
  LblFont.Caption := 'Default Caption Font (Windows PC Fonts are auto-scanned in panel):';

  FontCombo := TNewComboBox.Create(ApiConfigPage);
  FontCombo.Parent := ApiConfigPage.Surface;
  FontCombo.Left := 0;
  FontCombo.Top := 164;
  FontCombo.Width := ApiConfigPage.SurfaceWidth;
  FontCombo.Style := csDropDownList;
  FontCombo.Items.Add('FMBasuru');
  FontCombo.Items.Add('FMAbhaya');
  FontCombo.Items.Add('FMMalithi');
  FontCombo.Items.Add('FMBindumathi');
  FontCombo.Items.Add('FMGemunu');
  FontCombo.Items.Add('FMDerana');
  FontCombo.Items.Add('Noto Sans Sinhala');
  FontCombo.Items.Add('Noto Sans Tamil');
  FontCombo.Items.Add('Iskoola Pota');
  FontCombo.Items.Add('Latha');
  FontCombo.Items.Add('Segoe UI');
  FontCombo.ItemIndex := 0;

  LblHint := TNewStaticText.Create(ApiConfigPage);
  LblHint.Parent := ApiConfigPage.Surface;
  LblHint.Left := 0;
  LblHint.Top := 196;
  LblHint.Width := ApiConfigPage.SurfaceWidth;
  LblHint.WordWrap := True;
  LblHint.Caption := 'Clean Install: previous VoXSinhala extension files and Adobe CEP caches will be wiped before installing. You can skip the API key now and set it inside Premiere Pro.';
end;

function PrepareToInstall(var NeedsRestart: Boolean): string;
var
  ConfigFile, BackupFile: string;
  IsFactoryReset: Boolean;
begin
  Result := '';
  if not EnsurePremiereClosed(False) then
  begin
    Result := 'Please close Adobe Premiere Pro and run Setup again for a clean installation.';
    Exit;
  end;

  IsFactoryReset := WizardIsTaskSelected('factoryreset');
  ConfigFile := ExpandConstant('{userappdata}\{#ExtFolderName}\config.json');
  BackupFile := ExpandConstant('{localappdata}\Temp\vox_upgrade_config_backup.json');
  if FileExists(BackupFile) then
    DeleteFile(BackupFile);

  if (not IsFactoryReset) and FileExists(ConfigFile) then
    CopyFile(ConfigFile, BackupFile, False);

  RunCleanSweepPs1(IsFactoryReset, True);
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  ConfigDir, ConfigFile, BackupFile, JsonBody, ApiKeyVal, LangCodeVal, ModelVal, FontVal: string;
  IsFactoryReset: Boolean;
begin
  if CurStep = ssPostInstall then
  begin
    ConfigDir := ExpandConstant('{userappdata}\{#ExtFolderName}');
    if not DirExists(ConfigDir) then
      ForceDirectories(ConfigDir);

    ConfigFile := ConfigDir + '\config.json';
    BackupFile := ExpandConstant('{localappdata}\Temp\vox_upgrade_config_backup.json');
    IsFactoryReset := WizardIsTaskSelected('factoryreset');
    ApiKeyVal := Trim(ApiKeyEdit.Text);

    if (not IsFactoryReset) and FileExists(BackupFile) then
    begin
      if not FileExists(ConfigFile) then
        CopyFile(BackupFile, ConfigFile, False);
      DeleteFile(BackupFile);
    end;

    // Preserve existing config.json if upgrading without factory reset and user left API key blank
    if (not IsFactoryReset) and (ApiKeyVal = '') and FileExists(ConfigFile) then
      Exit;

    LangCodeVal := MapLangCode(LangCombo.Text);
    ModelVal := NormalizeModelId(ModelCombo.Text);
    FontVal := FontCombo.Text;

    JsonBody :=
      '{' + #13#10 +
      '  "geminiApiKey": "' + EscapeJsonString(ApiKeyVal) + '",' + #13#10 +
      '  "defaultLanguage": "' + EscapeJsonString(LangCodeVal) + '",' + #13#10 +
      '  "model": "' + EscapeJsonString(ModelVal) + '",' + #13#10 +
      '  "customModels": [],' + #13#10 +
      '  "defaultFont": "' + EscapeJsonString(FontVal) + '",' + #13#10 +
      '  "customPresets": []' + #13#10 +
      '}' + #13#10;

    SaveStringToFile(ConfigFile, JsonBody, False);
  end;
end;

function InitializeUninstall(): Boolean;
begin
  Result := EnsurePremiereClosed(True);
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if CurUninstallStep = usPostUninstall then
  begin
    RunCleanSweepPs1(not HasUninstallKeepConfigFlag(), False);
  end;
end;
