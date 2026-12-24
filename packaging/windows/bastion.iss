; Установщик Bastion для Windows (Inno Setup 6).
; Сборка: cargo build --release, затем iscc packaging\windows\bastion.iss
;
; Ставит в ту же папку, что и кнопка «Установить» в самом браузере
; (src/system/mod.rs, install_path), поэтому права администратора не нужны,
; а обновления на месте работают как обычно. Ярлык в меню «Пуск» и регистрацию
; браузера делает и убирает сам Bastion: --install и --uninstall.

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

[Icons]
Name: "{userdesktop}\Bastion"; Filename: "{app}\bastion.exe"; Tasks: desktopicon

[Run]
Filename: "{app}\bastion.exe"; Parameters: "--install"; Flags: runhidden
Filename: "{app}\bastion.exe"; Description: "{cm:LaunchProgram,Bastion}"; Flags: nowait postinstall skipifsilent

[UninstallRun]
Filename: "{app}\bastion.exe"; Parameters: "--uninstall"; RunOnceId: "unregister"; Flags: runhidden

[UninstallDelete]
; Остаётся после обновления на месте (src/update.rs). Профиль не трогаем.
Type: files; Name: "{app}\bastion.exe.old"
