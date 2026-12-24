; Установщик Bastion для Windows (Inno Setup 6).
; Сборка: cargo build --release, затем iscc packaging\windows\bastion.iss
;
; Ставит в ту же папку, что и кнопка «Установить» в самом браузере
; (src/system/mod.rs, install_path), поэтому права администратора не нужны,
; а обновления на месте работают как обычно. Ярлык в меню «Пуск» и регистрацию
; браузера делает и убирает сам Bastion: --install и --uninstall.
;
; Рядом кладёт Tor (src/net/tor.rs): перед сборкой его скачивает packaging\tor\fetch.ps1.

#define Bundle "..\..\target\tor-bundle"
#define Exe "..\..\target\release\bastion.exe"
#define Version GetVersionNumbersString(Exe)

[Setup]
; Не менять: по AppId Windows узнаёт уже установленную копию.
AppId={{6B0B7C6E-52A5-4B0E-9C0B-6E1B3E0C7A41}
AppName=Bastion
AppVersion={#Version}
AppVerName=Bastion {#Version}
AppPublisher=Bastion
AppPublisherURL=https://github.com/whoamidevs/bastion-browser
VersionInfoVersion={#Version}
VersionInfoCompany=Bastion
VersionInfoProductName=Bastion
VersionInfoDescription=Установщик Bastion
VersionInfoCopyright=MIT License, see LICENSE
DefaultDirName={localappdata}\Programs\Bastion
DisableDirPage=yes
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
CloseApplications=yes
LicenseFile=..\..\LICENSE
SetupIconFile=..\..\assets\bastion.ico
UninstallDisplayIcon={app}\bastion.exe
UninstallDisplayName=Bastion
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
OutputDir=..\..\target\installer
OutputBaseFilename=Bastion-Setup-x64

[Languages]
Name: "ru"; MessagesFile: "compiler:Languages\Russian.isl"
Name: "en"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"

[Files]
Source: "{#Exe}"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\..\LICENSE"; DestDir: "{app}"; DestName: "LICENSE.txt"; Flags: ignoreversion
Source: "..\..\LICENSES\*"; DestDir: "{app}\LICENSES"; Flags: ignoreversion
Source: "{#Bundle}\tor\*"; DestDir: "{app}\tor"; Flags: ignoreversion recursesubdirs
Source: "{#Bundle}\docs\*"; DestDir: "{app}\LICENSES\tor"; Flags: ignoreversion recursesubdirs

[InstallDelete]
; Файлы прошлой версии Tor, которых нет в новой. Данные Tor лежат в профиле.
Type: filesandordirs; Name: "{app}\tor"

[Icons]
Name: "{userdesktop}\Bastion"; Filename: "{app}\bastion.exe"; Tasks: desktopicon

[Run]
Filename: "{app}\bastion.exe"; Parameters: "--install"; Flags: runhidden
Filename: "{app}\bastion.exe"; Description: "{cm:LaunchProgram,Bastion}"; Flags: nowait postinstall skipifsilent
; Обновление из самого браузера (run_installer в src/update.rs).
Filename: "{app}\bastion.exe"; Parameters: "--updated"; Flags: nowait; Check: Relaunch

[UninstallRun]
Filename: "{app}\bastion.exe"; Parameters: "--uninstall"; RunOnceId: "unregister"; Flags: runhidden

[UninstallDelete]
; Остаётся после обновления на месте (src/update.rs). Профиль не трогаем.
Type: files; Name: "{app}\bastion.exe.old"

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
  Dir := ExpandConstant('{localappdata}\Programs\Bastion\');
  for I := 1 to 120 do begin
    if not Busy(Dir + 'bastion.exe') and not Busy(Dir + 'tor\tor.exe') then
      Break;
    Sleep(500);
  end;
end;
