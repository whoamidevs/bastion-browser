; Установщик Bastion для Windows (Inno Setup 6).
; Сборка: cargo build --release, затем iscc packaging\windows\bastion.iss
;
; Ставит в ту же папку, что и кнопка «Установить» в самом браузере
; (src/system/mod.rs, install_path), поэтому права администратора не нужны,
; а обновления на месте работают как обычно. Ярлык в меню «Пуск» и регистрацию
; браузера делает и убирает сам Bastion: --install и --uninstall.
;
; Обновляет любую прежнюю версию: поставленную установщиком, кнопкой «Установить»
; или обновлённую на месте. Открытый Bastion закрывает сам, даже если он запущен
; из другой папки (RegisterExtraCloseApplicationsResources). Проверка — upgrade.ps1.
;
; Рядом кладёт Tor (src/net/tor.rs): перед сборкой его скачивает packaging\tor\fetch.ps1.

#define Bundle "..\..\target\tor-bundle"
#define Exe "..\..\target\release\bastion.exe"
#define Version GetVersionNumbersString(Exe)

[Setup]
; Не менять: по AppId Windows узнаёт уже установленную копию.
AppId={{6B0B7C6E-52A5-4B0E-9C0B-6E1B3E0C7A41}
; Отдельный браузер «Bastion Tor»: был, пока Tor не вошёл в сам Bastion.
#define TorEdition "{2D9A6F14-8C37-4E5B-A1D2-7F40C95B3E68}"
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
; Сначала просит закрыться по-хорошему (вкладки сохраняются), не ответил — закрывает.
CloseApplications=force
RestartApplications=no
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

[CustomMessages]
ru.RemoveTorEdition=Удалить отдельный браузер Bastion Tor: теперь Tor есть в самом Bastion
en.RemoveTorEdition=Remove the separate Bastion Tor browser: Tor is now part of Bastion

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"
; Профиль Bastion Tor (история, закладки) остаётся на диске.
Name: "removetor"; Description: "{cm:RemoveTorEdition}"; Check: HasTorEdition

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

{ Кто держит эти файлы открытыми, того установщик и закроет. instance.lock держит
  открытый Bastion, откуда бы его ни запустили: иначе новая версия отдала бы
  адреса старому окну и закрылась (src/instance.rs). }
procedure RegisterExtraCloseApplicationsResources;
begin
  RegisterExtraCloseApplicationsResource(False, ExpandConstant('{localappdata}\Bastion\data\instance.lock'));
  if WizardIsTaskSelected('removetor') then
    RegisterExtraCloseApplicationsResource(False, ExpandConstant('{localappdata}\Bastion Tor\data\instance.lock'));
end;

function TorEditionUninstaller: String;
begin
  Result := '';
  RegQueryStringValue(HKCU, 'Software\Microsoft\Windows\CurrentVersion\Uninstall\{#TorEdition}_is1',
    'UninstallString', Result);
  Result := RemoveQuotes(Result);
end;

{ Обновление из самого браузера идёт молча: чужого согласия не спросить — не трогаем. }
function HasTorEdition: Boolean;
begin
  Result := not Relaunch and FileExists(TorEditionUninstaller);
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  Code: Integer;
begin
  if (CurStep = ssPostInstall) and WizardIsTaskSelected('removetor') then
    if not Exec(TorEditionUninstaller, '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART', '', SW_HIDE, ewWaitUntilTerminated, Code) or (Code <> 0) then
      Log(Format('Bastion Tor не удалился: %d', [Code]));
end;
