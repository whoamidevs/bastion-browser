# Режим Tor на Windows с настоящей сетью Tor: новый установщик обновляет прошлый выпуск,
# страницы идут по цепочке, которую показывает Bastion, а мимо Tor — ничего.
# tor.ps1 <новый Bastion-Setup-x64.exe> <прошлый Bastion-Setup-x64.exe> <папка для снимков>
param([Parameter(Mandatory)][string]$Setup, [Parameter(Mandatory)][string]$Old, [Parameter(Mandatory)][string]$Out)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\gui.ps1"
New-Item -ItemType Directory -Force $Out | Out-Null
$dir = "$env:LOCALAPPDATA\Programs\Bastion"
$exe = "$dir\bastion.exe"
$silent = '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART'
$uninstall = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall'

function Profile($path, $more) {
  $env:BASTION_PROFILE = $path
  Json "$path\settings.json" (@{ onboarded = $true; check_updates = $false; adblock_updates = $false; start_maximized = $true } + $more)
}
function Log { Get-Content "$env:BASTION_PROFILE\bastion.log" -Raw -Encoding utf8 -ErrorAction SilentlyContinue }

# Прошлый выпуск, запущенный один раз, — как у человека, который обновляется.
$p = Start-Process $Old $silent -Wait -PassThru
Need ($p.ExitCode -eq 0 -and -not (Test-Path "$dir\tor")) 'прошлый выпуск установлен, Tor в нём нет'
$before = (Get-FileHash $exe).Hash
Profile "$Out\profile" @{ sleep_minutes = 25 }
$app = Start-Process $exe -PassThru
Start-Sleep 12
# Обновление поверх открытого браузера, как из самого Bastion: установщик ждёт, пока он закроется.
$up = Start-Process $Setup "$silent /RELAUNCH=1" -PassThru
Start-Sleep 5
Need (-not $up.HasExited) 'установщик ждёт закрытия браузера'
Stop-Process -Id $app.Id -Force
[void]$up.WaitForExit(120000)
Start-Sleep 12
$again = Get-Process bastion -ErrorAction SilentlyContinue
Need ($up.HasExited -and $again) 'после обновления Bastion открылся снова'
Need ((Get-FileHash $exe).Hash -ne $before -and (Test-Path "$dir\tor\tor.exe") -and (Test-Path "$dir\tor\geoip")) 'установщик обновил Bastion и добавил Tor'
$entries = @(Get-ChildItem $uninstall | Where-Object { $_.GetValue('DisplayName') -like 'Bastion*' })
Need ($entries.Count -eq 1) "в «Приложениях» один Bastion ($($entries.Count))"
Need ((Get-Content "$Out\profile\settings.json" -Raw | ConvertFrom-Json).sleep_minutes -eq 25) 'настройки на месте'
Need (-not (Get-Process tor -ErrorAction SilentlyContinue)) 'без режима Tor tor.exe не запущен'
$again | Stop-Process -Force
Start-Sleep 4

# Режим Tor.
$prof = "$Out\profile-tor"
Profile $prof @{ tor = $true; tor_stop = $true }
Clear-DnsClientCache
$app = Start-Process $exe 'https://check.torproject.org/' -PassThru
# Соединения наружу бывают только у tor.exe и его мостов.
$leaks = @(); $viaTor = 0; $title = ''; $settled = $false
$until = (Get-Date).AddSeconds(150)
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
Start-Sleep 5
$r = Rect $app
[void](Shot $r "$Out\1-check.png")
Need ($title -eq 'Congratulations') "check.torproject.org видит Tor ('$title')"
Need ($viaTor -gt 0) 'tor.exe соединён с сетью Tor'
Need (-not $leaks) "мимо Tor соединений нет ($($leaks | Sort-Object -Unique))"
$dns = Get-DnsClientCache -ErrorAction SilentlyContinue | Where-Object Entry -like '*check.torproject.org*'
Need (-not $dns) 'Windows не спрашивала имя сайта у DNS'

# Цепочка: три узла, у каждого адрес и страна (журнал пишет только число).
Need ((Log) -match 'tor: цепочка из 3 узлов, адреса у 3, страны у [23]') 'видна вся цепочка'
[void][W]::SetForegroundWindow($app.MainWindowHandle)
foreach ($dx in 245, 235, 255, 225, 265) {
  Click ($r.Rt - $dx) ($r.T + 24) 1
}
[void](Shot $r "$Out\2-chain.png")

# Обрыв: tor.exe убит посреди работы. Страницы стоят, мимо Tor ничего не идёт.
Get-Process tor | Stop-Process -Force
$leaks = @()
for ($i = 0; $i -lt 10; $i++) {
  Start-Sleep 1
  $family = @{}
  Family $app.Id | ForEach-Object { $family[[uint32]$_.ProcessId] = $_.Name }
  foreach ($c in Get-NetTCPConnection -ErrorAction SilentlyContinue) {
    $name = $family[[uint32]$c.OwningProcess]
    if ($name -and $c.State -ne 'Listen' -and $c.RemoteAddress -notin '127.0.0.1', '::1', '0.0.0.0', '::' -and $name -notin 'tor.exe', 'lyrebird.exe') { $leaks += "$name $($c.RemoteAddress)" }
  }
}
Need (-not $leaks) "после обрыва мимо Tor ничего не пошло ($($leaks | Sort-Object -Unique))"
[void](Shot $r "$Out\3-broken.png")
# Tor перезапускается сам, и порт управления снова пускает Bastion: следующий обрыв он заметит.
for ($i = 0; $i -lt 60; $i++) {
  if (([regex]::Matches((Log), 'готово на 100%')).Count -ge 2) { break }
  Start-Sleep 2
}
Start-Sleep 5
$after = (Log) -split 'не подключился: Tor остановился'
Need ($after.Count -eq 2 -and $after[-1] -match 'готово на 100%' -and $after[-1] -notmatch 'больше не видно') 'после обрыва Tor поднялся и цепочка под присмотром'
Write-Host '--- журнал Tor'
(Log) -split "`n" | Where-Object { $_ -match 'tor:' } | Select-Object -Last 40 | Write-Host
Stop-Process -Id $app.Id -Force
Start-Sleep 5
Need (-not (Get-Process tor -ErrorAction SilentlyContinue)) 'tor.exe закрылся вместе с браузером'

# Мосты для мест, где Tor заблокирован: настоящие, встроенные в Tor Expert Bundle.
# Snowflake — это добровольцы, и мост может быть занят: хватит одного из двух видов.
$bridges = foreach ($mode in 'obfs4', 'snowflake') {
  Profile "$Out\profile-$mode" @{ tor = $true; tor_mode = $mode }
  $b = Start-Process $exe -PassThru
  $ok = $false
  for ($i = 0; $i -lt 50 -and -not $ok; $i++) {
    Start-Sleep 2
    $text = Log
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
Need (-not (Test-Path $exe) -and -not (Test-Path "$dir\tor")) 'Bastion удалён вместе с Tor'
Passed
exit [int]($script:failed -gt 0)
