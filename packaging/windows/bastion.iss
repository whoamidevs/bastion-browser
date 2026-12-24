; Установщик Bastion для Windows (Inno Setup 6).
; Сборка: cargo build --release, затем iscc packaging\windows\bastion.iss
;
; Ставит в ту же папку, что и кнопка «Установить» в самом браузере
; (src/system/mod.rs, install_path), поэтому права администратора не нужны,
; а обновления на месте работают как обычно. Ярлык в меню «Пуск» и регистрацию
; браузера делает и убирает сам Bastion: --install и --uninstall.
;
; Bastion Tor (src/edition.rs) — отдельная программа рядом с Bastion:
;   packaging\tor\fetch.ps1
;   cargo build --release --features tor
;   iscc /DTor packaging\windows\bastion.iss

#ifdef Tor
  #define App "Bastion Tor"
  ; Имя должно совпадать с edition::EXE.
  #define ExeName "bastion-tor.exe"
  #define Icon "bastion-tor.ico"
  #define Output "Bastion-Tor-Setup-x64"
  #define Bundle "..\..\target\tor-bundle"
#else
  #define App "Bastion"
  #define ExeName "bastion.exe"
  #define Icon "bastion.ico"
  #define Output "Bastion-Setup-x64"
#endif
#define Exe "..\..\target\release\bastion.exe"
#define Version GetVersionNumbersString(Exe)

[Setup]
; Не менять: по AppId Windows узнаёт уже установленную копию.
#ifdef Tor
AppId={{2D9A6F14-8C37-4E5B-A1D2-7F40C95B3E68}
#else
AppId={{6B0B7C6E-52A5-4B0E-9C0B-6E1B3E0C7A41}
#endif
AppName={#App}
AppVersion={#Version}
AppVerName={#App} {#Version}
AppPublisher=Bastion
AppPublisherURL=https://github.com/whoamidevs/bastion-browser
VersionInfoVersion={#Version}
VersionInfoCompany=Bastion
VersionInfoProductName={#App}
VersionInfoDescription=Установщик {#App}
VersionInfoCopyright=MIT License, see LICENSE
DefaultDirName={localappdata}\Programs\{#App}
DisableDirPage=yes
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
CloseApplications=yes
LicenseFile=..\..\LICENSE
SetupIconFile=..\..\assets\{#Icon}
UninstallDisplayIcon={app}\{#ExeName}
UninstallDisplayName={#App}
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
OutputDir=..\..\target\installer
OutputBaseFilename={#Output}

[Languages]
Name: "ru"; MessagesFile: "compiler:Languages\Russian.isl"
Name: "en"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"

[Files]
Source: "{#Exe}"; DestDir: "{app}"; DestName: "{#ExeName}"; Flags: ignoreversion
Source: "..\..\LICENSE"; DestDir: "{app}"; DestName: "LICENSE.txt"; Flags: ignoreversion
Source: "..\..\LICENSES\*"; DestDir: "{app}\LICENSES"; Flags: ignoreversion
#ifdef Tor
Source: "{#Bundle}\tor\*"; DestDir: "{app}\tor"; Flags: ignoreversion recursesubdirs
Source: "{#Bundle}\docs\*"; DestDir: "{app}\LICENSES\tor"; Flags: ignoreversion recursesubdirs

[InstallDelete]
; Файлы прошлой версии Tor, которых нет в новой. Данные Tor лежат в профиле.
Type: filesandordirs; Name: "{app}\tor"
#endif

[Icons]
Name: "{userdesktop}\{#App}"; Filename: "{app}\{#ExeName}"; Tasks: desktopicon

[Run]
Filename: "{app}\{#ExeName}"; Parameters: "--install"; Flags: runhidden
Filename: "{app}\{#ExeName}"; Description: "{cm:LaunchProgram,{#App}}"; Flags: nowait postinstall skipifsilent
#ifdef Tor
; Обновление из самого браузера (run_installer в src/update.rs).
Filename: "{app}\{#ExeName}"; Parameters: "--updated"; Flags: nowait; Check: Relaunch
#endif

[UninstallRun]
Filename: "{app}\{#ExeName}"; Parameters: "--uninstall"; RunOnceId: "unregister"; Flags: runhidden

[UninstallDelete]
; Остаётся после обновления на месте (src/update.rs). Профиль не трогаем.
Type: files; Name: "{app}\{#ExeName}.old"

#ifdef Tor
[Code]
function Relaunch: Boolean;
begin
  Result := ExpandConstant('{param:RELAUNCH|0}') = '1';
end;

function Busy(const Path: String): Boolean;
var
  F: TFileStream;
begin
  Result := False;
  if FileExists(Path) then
    try
      F := TFileStream.Create(Path, fmOpenReadWrite or fmShareExclusive);
      F.Free;
    except
      Result := True;
    end;
end;

{ Обновление запускает сам браузер и закрывается: ждём его и tor.exe до минуты. }
function InitializeSetup: Boolean;
var
  I: Integer;
  Dir: String;
begin
  Result := True;
  if not Relaunch then
    Exit;
  Dir := ExpandConstant('{localappdata}\Programs\{#App}\');
  for I := 1 to 120 do begin
    if not Busy(Dir + '{#ExeName}') and not Busy(Dir + 'tor\tor.exe') then
      Break;
    Sleep(500);
  end;
end;
#endif
