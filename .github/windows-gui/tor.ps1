# Bastion Tor на Windows с настоящей сетью Tor: ставится рядом с Bastion, открывает
# проверку Tor Project, не соединяется мимо Tor, обновляется и удаляется.
# tor.ps1 <Bastion-Tor-Setup-x64.exe> <Bastion-Setup-x64.exe> <папка для снимков>
param([Parameter(Mandatory)][string]$Setup, [Parameter(Mandatory)][string]$Plain, [Parameter(Mandatory)][string]$Out)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\gui.ps1"
New-Item -ItemType Directory -Force $Out | Out-Null
$programs = "$env:LOCALAPPDATA\Programs"
$dir = "$programs\Bastion Tor"
$exe = "$dir\bastion-tor.exe"
$clients = 'HKCU:\Software\Clients\StartMenuInternet'
$menu = "$env:APPDATA\Microsoft\Windows\Start Menu\Programs"
$silent = '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART'

foreach ($f in $Plain, $Setup) {
  $p = Start-Process $f $silent -Wait -PassThru
  Need ($p.ExitCode -eq 0) "$(Split-Path $f -Leaf) установлен"
}
Need ((Test-Path $exe) -and (Test-Path "$dir\tor\tor.exe") -and (Test-Path "$programs\Bastion\bastion.exe")) 'Bastion и Bastion Tor стоят рядом'
Need ((Test-Path "$menu\Bastion.lnk") -and (Test-Path "$menu\Bastion Tor.lnk")) 'у каждого свой ярлык'
Need ((Test-Path "$clients\Bastion") -and (Test-Path "$clients\Bastion Tor")) 'у каждого своя регистрация'

$prof = "$Out\profile"
$env:BASTION_PROFILE = $prof
Json "$prof\settings.json" @{ onboarded = $true; check_updates = $false; adblock_updates = $false; start_maximized = $true }
Clear-DnsClientCache
$app = Start-Process $exe 'https://check.torproject.org/' -PassThru
function Log { Get-Content "$prof\bastion.log" -Raw -Encoding utf8 -ErrorAction SilentlyContinue }

# Соединения Bastion Tor наружу: они бывают только у tor.exe и его мостов.
$leaks = @(); $viaTor = 0
$until = (Get-Date).AddSeconds(150)
$title = ''
while ((Get-Date) -lt $until) {
  $family = @{}
  Family $app.Id | ForEach-Object { $family[[uint32]$_.ProcessId] = $_.Name }
  foreach ($c in Get-NetTCPConnection -ErrorAction SilentlyContinue) {
    $name = $family[[uint32]$c.OwningProcess]
    if (-not $name -or $c.State -eq 'Listen' -or $c.RemoteAddress -in '127.0.0.1', '::1', '0.0.0.0', '::') { continue }
    if ($name -in 'tor.exe', 'lyrebird.exe') { $viaTor++ } else { $leaks += "$name $($c.RemoteAddress):$($c.RemotePort)" }
  }
  $history = Get-Content "$prof\history.json" -Raw -Encoding utf8 -ErrorAction SilentlyContinue
  if ($history -match 'Congratulations|Sorry\. You are not using Tor') { $title = $Matches[0]; if ($settled) { break }; $settled = $true }
  Start-Sleep 2
}
$app.Refresh()
Need (-not $app.HasExited) 'Bastion Tor работает'
$r = Rect $app
[void](Shot $r "$Out\1-check.png")
Need ($title -eq 'Congratulations') "check.torproject.org видит Tor ('$title')"
Need ($viaTor -gt 0) 'tor.exe соединён с сетью Tor'
Need (-not $leaks) "мимо Tor соединений нет ($($leaks | Sort-Object -Unique))"
$dns = Get-DnsClientCache -ErrorAction SilentlyContinue | Where-Object Entry -like '*check.torproject.org*'
Need (-not $dns) 'Windows не спрашивала имя сайта у DNS'

# Обновление из браузера: установщик ждёт, пока Bastion Tor закроется, и открывает его снова.
$up = Start-Process $Setup "$silent /RELAUNCH=1" -PassThru
Start-Sleep 5
Need (-not $up.HasExited) 'установщик ждёт закрытия браузера'
Stop-Process -Id $app.Id -Force
[void]$up.WaitForExit(90000)
Start-Sleep 12
$again = Get-Process bastion-tor -ErrorAction SilentlyContinue
Need ($up.HasExited -and $again) 'после обновления Bastion Tor открылся снова'
if ($again) { [void](Shot (Rect $again[0]) "$Out\2-updated.png"); $again | Stop-Process -Force }
Start-Sleep 5
Need (-not (Get-Process tor -ErrorAction SilentlyContinue)) 'tor.exe закрылся вместе с браузером'

# Мосты для мест, где Tor заблокирован: настоящие, встроенные в Tor Expert Bundle.
# Snowflake — это добровольцы, и мост может быть занят: хватит одного из двух видов.
$bridges = foreach ($mode in 'obfs4', 'snowflake') {
  $env:BASTION_PROFILE = "$Out\profile-$mode"
  Json "$env:BASTION_PROFILE\settings.json" @{ onboarded = $true; check_updates = $false; adblock_updates = $false; tor_mode = $mode }
  $b = Start-Process $exe -PassThru
  $ok = $false
  for ($i = 0; $i -lt 50 -and -not $ok; $i++) {
    Start-Sleep 2
    $text = Get-Content "$env:BASTION_PROFILE\bastion.log" -Raw -Encoding utf8 -ErrorAction SilentlyContinue
    $ok = $text -match "путь: $mode" -and $text -match 'готово на 100%'
  }
  Write-Host "мост ${mode}: $(if ($ok) { "подключился за $($i * 2) с" } else { "не подключился`n$text" })"
  Stop-Process -Id $b.Id -Force
  Start-Sleep 3
  if ($ok) { $mode }
}
Need $bridges "Tor подключается через мосты ($bridges)"

$p = Start-Process "$dir\unins000.exe" $silent -Wait -PassThru
Start-Sleep 4
Need (-not (Test-Path $exe) -and -not (Test-Path "$dir\tor")) 'Bastion Tor удалён вместе с Tor'
Need (-not (Test-Path "$clients\Bastion Tor") -and -not (Test-Path "$menu\Bastion Tor.lnk")) 'его регистрация и ярлык убраны'
Need ((Test-Path "$programs\Bastion\bastion.exe") -and (Test-Path "$clients\Bastion")) 'обычный Bastion остался'
Write-Host '--- журнал Tor'
(Log) -split "`n" | Where-Object { $_ -match 'tor:' } | Select-Object -Last 40 | Write-Host
Passed
exit [int]($script:failed -gt 0)
