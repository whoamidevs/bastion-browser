# Новый установщик обновляет любую прежнюю версию, даже пока она открыта.
# upgrade.ps1 <новый Bastion-Setup-x64.exe> <папка с файлами выпуска 0.8.3> <папка для снимков и журналов>
param([Parameter(Mandatory)][string]$Setup, [Parameter(Mandatory)][string]$Old, [Parameter(Mandatory)][string]$Out)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\gui.ps1"
Add-Type 'using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Text; public static class Ctl {
  delegate bool Cb(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(Cb f, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr h, Cb f, IntPtr l);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  // Видимые и доступные кнопки процесса: «описатель|класс|надпись».
  public static List<string> Buttons(uint pid) {
    var all = new List<string>();
    Cb child = (h, l) => {
      var t = new StringBuilder(300); var c = new StringBuilder(100);
      GetWindowText(h, t, 300); GetClassName(h, c, 100);
      if (IsWindowVisible(h) && IsWindowEnabled(h) && c.ToString().Contains("Button")) all.Add(h.ToInt64() + "|" + c + "|" + t.ToString().Replace("&", ""));
      return true; };
    EnumWindows((h, l) => { uint p; GetWindowThreadProcessId(h, out p); if (p == pid && IsWindowVisible(h)) EnumChildWindows(h, child, IntPtr.Zero); return true; }, IntPtr.Zero);
    return all; } }'

New-Item -ItemType Directory -Force $Out | Out-Null
$dir = "$env:LOCALAPPDATA\Programs\Bastion"
$exe = "$dir\bastion.exe"
$data = "$env:LOCALAPPDATA\Bastion\data"
$silent = '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART'
$uninstall = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall'
function Entries { @(Get-ChildItem $uninstall -ErrorAction SilentlyContinue | Where-Object { $_.GetValue('DisplayName') -like 'Bastion*' }) }
function Number($file) {
  $v = [Diagnostics.FileVersionInfo]::GetVersionInfo($file)
  "$($v.FileMajorPart).$($v.FileMinorPart).$($v.FileBuildPart)"
}
function Version { Number $exe }
$new = Number $Setup
function Running($path) { @(Get-Process | Where-Object { $_.Path -eq $path }) }
function Screen($name) {
  $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
  (Shot ([W+R]@{ L = 0; T = 0; Rt = $b.Width; B = $b.Height }) "$Out\$name.png").Dispose()
}
function Remove-Bastion {
  Get-Process bastion -ErrorAction SilentlyContinue | Stop-Process -Force
  Start-Sleep 3
  if (Test-Path "$dir\unins000.exe") { Start-Process "$dir\unins000.exe" $silent -Wait; Start-Sleep 4 }
  Remove-Item $dir, $data -Recurse -Force -ErrorAction SilentlyContinue
}
# Профиль человека, который давно пользуется Bastion.
function Seed {
  Json "$data\settings.json" @{ onboarded = $true; check_updates = $false; adblock_updates = $false; sleep_minutes = 25 }
  [IO.File]::WriteAllText("$data\bookmarks.json", '[{"url":"https://example.org/","title":"Закладка","folder":"","added":1}]')
}
function Kept($what) {
  Need ((Get-Content "$data\settings.json" -Raw | ConvertFrom-Json).sleep_minutes -eq 25) "${what}: настройки на месте"
  Need ((Get-Content "$data\bookmarks.json" -Raw -Encoding utf8) -match 'Закладка') "${what}: закладки на месте"
}
# Человек жмёт «Далее» в окне установщика, ничего больше не выбирая.
function Wizard($setup) {
  $before = @(Get-Process | ForEach-Object Id)
  $p = Start-Process $setup "/LANG=ru `"/LOG=$Out\wizard.log`"" -PassThru
  $n = 0
  $script:pressed = @()
  $until = (Get-Date).AddSeconds(180)
  while (-not $p.HasExited -and (Get-Date) -lt $until) {
    Start-Sleep 2
    # Окно рисует не сам файл, а его распакованная копия .tmp.
    $buttons = @(Get-Process | Where-Object { $_.Id -notin $before -and $_.Name -like 'Bastion-Setup*' } | ForEach-Object { [Ctl]::Buttons([uint32]$_.Id) })
    $accept = $buttons | Where-Object { $_ -match '\|Я принимаю' } | Select-Object -First 1
    $go = $buttons | Where-Object { $_ -match '\|(Далее|Установить|Обновить|Завершить)' } | Select-Object -First 1
    if ($accept -and -not $go) { $go = $accept }
    if (-not $go) { continue }
    $n++
    $script:pressed += ($go -split '\|')[2]
    Screen "wizard-$n"
    Write-Host "шаг ${n}: $($buttons -join ' ; ')"
    [void][Ctl]::PostMessage([IntPtr][long]($go -split '\|')[0], 0xF5, [IntPtr]::Zero, [IntPtr]::Zero)
  }
  $p
}

Need ($new -ne '0.8.3') "номер новой версии другой ($new)"

# 1. Версия 0.8.3 открыта, человек запускает новый установщик и жмёт «Далее».
$site = "$Out\site"
New-Item -ItemType Directory -Force $site | Out-Null
'a', 'b' | ForEach-Object { "<title>Страница $_</title><p>$_" | Set-Content "$site\$_.html" -Encoding utf8 }
$server = Serve $site 8791 "$Out\site.txt"
Start-Process "$Old\Bastion-Setup-x64.exe" $silent -Wait
Need ((Version) -eq '0.8.3') 'поставлен выпуск 0.8.3'
Seed
$was = Start-Process $exe 'http://127.0.0.1:8791/a.html', 'http://127.0.0.1:8791/b.html' -PassThru
Start-Sleep 20
Need (-not $was.HasExited) 'версия 0.8.3 открыта'
$p = Wizard $Setup
Need ($p.HasExited -and $p.ExitCode -eq 0) 'установщик с окном дошёл до конца'
Need $was.HasExited 'открытую 0.8.3 установщик закрыл сам'
Need ($pressed[0] -eq 'Обновить' -and $pressed -notcontains 'Далее') "обновление без лишних вопросов ($($pressed -join ', '))"
Start-Sleep 20
Need ((Version) -eq $new) "установлена новая версия ($(Version))"
Need ((Running $exe).Count -gt 0) 'новая версия открылась'
Screen 'after-wizard'
$entry = Entries
Need ($entry.Count -eq 1 -and "$($entry[0].GetValue('DisplayVersion'))" -like "$new*") 'в «Приложениях» один Bastion с новым номером'
Kept 'с окном'
$session = Get-Content "$data\session.json" -Raw -Encoding utf8
Need ($session -match '8791/a\.html' -and $session -match '8791/b\.html') 'вкладки вернулись'
Need ((Get-Content "$data\last-run.json" -Raw) -match [regex]::Escape($new)) 'профиль открыт новой версией'
Remove-Bastion

# 2. Без установщика: файл запущен из другой папки, поставлен кнопкой «Установить» и обновлялся на месте.
$copy = "$Out\Мои программы"
New-Item -ItemType Directory -Force $copy | Out-Null
Copy-Item "$Old\Bastion-windows-x64.exe" "$copy\bastion.exe"
Start-Process "$copy\bastion.exe" '--install' -Wait
Copy-Item $exe "$exe.old"
Need ((Version) -eq '0.8.3' -and (Entries).Count -eq 0) 'поставлен кнопкой, без установщика'
Seed
$was = Start-Process "$copy\bastion.exe" -PassThru
Start-Sleep 15
Need (-not $was.HasExited) 'копия из другой папки открыта'
$p = Start-Process $Setup "$silent `"/LOG=$Out\copy.log`"" -Wait -PassThru
Need ($p.ExitCode -eq 0) 'установщик прошёл молча'
Need $was.HasExited 'копию из другой папки установщик закрыл сам'
Need ((Version) -eq $new -and (Entries).Count -eq 1) 'обновлена версия, поставленная кнопкой'
Kept 'кнопкой'
# Старый файл или ярлык на него теперь открывает новую версию: сначала она отмечается в профиле.
$first = Start-Process $exe -PassThru
Start-Sleep 12
Stop-Process -Id $first.Id -Force
Start-Sleep 4
$again = Start-Process "$copy\bastion.exe" -PassThru
Start-Sleep 12
Need ($again.HasExited -and (Running $exe).Count -gt 0) 'старая копия открывает новую версию'
Screen 'old-copy'
Remove-Bastion

# 3. Стоит 0.8.3 и отдельный Bastion Tor (его AppId; настоящая сборка не публиковалась, хватит пустышки).
$iscc = "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe"
if (-not (Test-Path $iscc)) { choco install innosetup -y --no-progress | Out-Null }
@"
[Setup]
AppId={{2D9A6F14-8C37-4E5B-A1D2-7F40C95B3E68}
AppName=Bastion Tor
AppVersion=0.8.3
DefaultDirName={localappdata}\Programs\Bastion Tor
PrivilegesRequired=lowest
OutputDir=$Out
OutputBaseFilename=stub
[Files]
Source: "$PSCommandPath"; DestDir: "{app}"; DestName: "bastion-tor.exe"
"@ | Set-Content "$Out\stub.iss" -Encoding utf8BOM
& $iscc /Q "$Out\stub.iss"
Start-Process "$Out\stub.exe" $silent -Wait
Start-Process "$Old\Bastion-Setup-x64.exe" $silent -Wait
$torData = "$env:LOCALAPPDATA\Bastion Tor\data"
New-Item -ItemType Directory -Force $torData | Out-Null
'[]' | Set-Content "$torData\bookmarks.json"
Need ((Version) -eq '0.8.3' -and (Entries).Count -eq 2) 'стоят 0.8.3 и отдельный Bastion Tor'
# Без -Wait: он ждал бы и открытый установщиком Bastion. Ключи — как в src/update.rs.
$p = Start-Process $Setup '/LANG=ru /SILENT /SUPPRESSMSGBOXES /NOCANCEL /NORESTART /RELAUNCH=1' -PassThru
$titles = @()
for ($i = 0; $i -lt 200 -and -not $p.HasExited; $i++) {
  $t = Get-Process -Name 'Bastion-Setup*' -ErrorAction SilentlyContinue | Where-Object MainWindowTitle | ForEach-Object MainWindowTitle
  if ($t) { $titles += $t; if ($titles.Count -le 6) { Screen "silent-$($titles.Count)" } }
  Start-Sleep 0.5
}
Need ($titles -contains 'Обновление Bastion') "обновление из браузера показывает окошко ($(($titles | Select-Object -Unique) -join ', '))"
Start-Sleep 12
Need ((Version) -eq $new -and (Entries).Count -eq 2) 'обновление изнутри браузера Bastion Tor не трогает'
$p = Start-Process $Setup "$silent `"/LOG=$Out\tor-edition.log`"" -Wait -PassThru
Start-Sleep 3
Need ($p.ExitCode -eq 0 -and (Entries).Count -eq 1 -and (Entries)[0].GetValue('DisplayName') -eq 'Bastion') 'остался один Bastion, с Tor внутри'
Need (Test-Path "$torData\bookmarks.json") 'данные Bastion Tor не удалены'
Remove-Bastion
Stop-Process -Id $server.Id -Force
Passed
exit [int]($script:failed -gt 0)
