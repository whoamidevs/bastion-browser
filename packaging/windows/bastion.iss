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
; Для людей — без последнего нуля: 0.9.0.
#define Short Copy(Version, 1, RPos(".", Version) - 1)

[Setup]
; Не менять: по AppId Windows узнаёт уже установленную копию.
#define Id "{6B0B7C6E-52A5-4B0E-9C0B-6E1B3E0C7A41}"
AppId={{#Id}
; Отдельный браузер «Bastion Tor»: был, пока Tor не вошёл в сам Bastion.
#define TorEdition "{2D9A6F14-8C37-4E5B-A1D2-7F40C95B3E68}"
AppName=Bastion
AppVersion={#Short}
AppVerName=Bastion {#Short}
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
; Тёмное окно в цветах Bastion; картинки рисует make_images.py.
WizardStyle=modern dark includetitlebar hidebevels
WizardBackColor=#0d0e13
WizardImageFile=side.png
WizardSmallImageFile=corner.png
OutputDir=..\..\target\installer
OutputBaseFilename=Bastion-Setup-x64

[Languages]
Name: "ru"; MessagesFile: "compiler:Languages\Russian.isl"
Name: "en"; MessagesFile: "compiler:Default.isl"

[CustomMessages]
ru.RemoveTorEdition=Удалить отдельный браузер Bastion Tor: теперь Tor есть в самом Bastion
en.RemoveTorEdition=Remove the separate Bastion Tor browser: Tor is now part of Bastion

; Bastion уже стоит: установщик не спрашивает лишнего и говорит, что это обновление.
ru.UpdTitle=Обновление Bastion
en.UpdTitle=Updating Bastion
ru.UpdReady=Bastion обновится
en.UpdReady=Bastion will be updated
ru.UpdFromTo=С версии %1 до %2
en.UpdFromTo=From version %1 to %2
ru.UpdSame=Версия %1 уже стоит, её файлы запишутся заново
en.UpdSame=Version %1 is already installed, its files will be written again
ru.UpdReadyText=Нажмите «Обновить». Это займёт меньше минуты.
en.UpdReadyText=Click Update. It takes less than a minute.
ru.UpdKeep1=Вкладки, закладки, пароли и настройки останутся на месте.
en.UpdKeep1=Your tabs, bookmarks, passwords and settings stay in place.
ru.UpdKeep2=Если Bastion открыт, он закроется сам, а вкладки вернутся после обновления.
en.UpdKeep2=If Bastion is open, it closes by itself and your tabs come back after the update.
ru.UpdButton=&Обновить
en.UpdButton=&Update
ru.UpdInstalling=Bastion обновляется…
en.UpdInstalling=Updating Bastion…
ru.UpdDone=Bastion обновлён
en.UpdDone=Bastion is updated
ru.UpdDoneText=Теперь у вас версия %1. Вкладки, закладки и настройки на месте.
en.UpdDoneText=You now have version %1. Your tabs, bookmarks and settings are in place.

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
var
  { Версия, которая стоит сейчас; пусто — первая установка. }
  Was: String;

function InstalledVersion: String;
var
  A, B, C, D: Word;
begin
  Result := '';
  if GetVersionComponents(ExpandConstant('{localappdata}\Programs\Bastion\bastion.exe'), A, B, C, D) then
    Result := Format('%d.%d.%d', [A, B, C]);
end;

function Updating: Boolean;
begin
  Result := Was <> '';
end;

function FromTo: String;
begin
  if Was = '{#Short}' then
    Result := FmtMessage(CustomMessage('UpdSame'), ['{#Short}'])
  else
    Result := FmtMessage(CustomMessage('UpdFromTo'), [Was, '{#Short}']);
end;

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
  Was := InstalledVersion;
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

function SetTimer(Wnd, Id, Elapse: LongWord; Proc: NativeInt): LongWord;
  external 'SetTimer@user32.dll stdcall';
function KillTimer(Wnd, Id: LongWord): LongWord;
  external 'KillTimer@user32.dll stdcall';

{ Страницу «закрыть приложения?» установщик показывает без своего события, поэтому
  ждём её по таймеру. Ответ человек уже дал: рядом с «Обновить» сказано, что Bastion
  закроется сам. }
procedure AgreeToClose(Wnd, Msg, Id, Time: LongWord);
begin
  if (WizardForm.CurPageID = wpPreparing) and WizardForm.PreparingYesRadio.Visible and
    WizardForm.PreparingYesRadio.Checked and WizardForm.NextButton.Visible and
    WizardForm.NextButton.Enabled then begin
    KillTimer(0, Id);
    WizardForm.NextButton.OnClick(WizardForm.NextButton);
  end;
end;

procedure InitializeWizard;
begin
  if Updating then begin
    WizardForm.Caption := CustomMessage('UpdTitle');
    if not WizardSilent then
      SetTimer(0, 0, 100, CreateCallback(@AgreeToClose));
  end;
end;

{ Лицензию приняли при первой установке. Задачи спрашиваем, если установщика ещё не
  было (Bastion поставлен кнопкой) или стоит отдельный Bastion Tor. }
function ShouldSkipPage(PageID: Integer): Boolean;
begin
  Result := Updating and ((PageID = wpLicense) or
    ((PageID = wpSelectTasks) and not HasTorEdition and
      RegKeyExists(HKCU, 'Software\Microsoft\Windows\CurrentVersion\Uninstall\{#Id}_is1')));
end;

function UpdateReadyMemo(Space, NewLine, MemoUserInfoInfo, MemoDirInfo, MemoTypeInfo,
  MemoComponentsInfo, MemoGroupInfo, MemoTasksInfo: String): String;
begin
  if Updating then begin
    Result := CustomMessage('UpdKeep1') + NewLine + NewLine + CustomMessage('UpdKeep2');
    if MemoTasksInfo <> '' then
      Result := Result + NewLine + NewLine + MemoTasksInfo;
  end else
    Result := MemoTasksInfo;
end;

procedure CurPageChanged(CurPageID: Integer);
begin
  if not Updating then
    Exit;
  case CurPageID of
    wpReady: begin
      WizardForm.PageNameLabel.Caption := CustomMessage('UpdReady');
      WizardForm.PageDescriptionLabel.Caption := FromTo;
      WizardForm.ReadyLabel.Caption := CustomMessage('UpdReadyText');
      WizardForm.NextButton.Caption := CustomMessage('UpdButton');
    end;
    wpInstalling: begin
      WizardForm.PageNameLabel.Caption := CustomMessage('UpdInstalling');
      WizardForm.PageDescriptionLabel.Caption := FromTo;
    end;
    wpFinished: begin
      WizardForm.FinishedHeadingLabel.Caption := CustomMessage('UpdDone');
      WizardForm.FinishedLabel.Caption := FmtMessage(CustomMessage('UpdDoneText'), ['{#Short}']);
    end;
  end;
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  Code: Integer;
begin
  if (CurStep = ssPostInstall) and WizardIsTaskSelected('removetor') then
    if not Exec(TorEditionUninstaller, '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART', '', SW_HIDE, ewWaitUntilTerminated, Code) or (Code <> 0) then
      Log(Format('Bastion Tor не удалился: %d', [Code]));
end;
