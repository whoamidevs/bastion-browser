# Защита от слежки на Windows: страница spy.html снимает отпечаток и отчитывается, что
# увидела. Без защиты и с обычным уровнем — одно и то же, с подменой — другое. Заодно:
# что ушло на сервер (cookie чужого сайта, отчёты, просьба не продавать данные).
# shield.ps1 <bastion.exe> <папка для снимков>
param([Parameter(Mandatory)][string]$Exe, [Parameter(Mandatory)][string]$Out)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\gui.ps1"
New-Item -ItemType Directory -Force $Out | Out-Null
$log = "$Out\http.log"
$web = Start-Process python "-u `"$PSScriptRoot\..\linux-gui\spy.py`" 8011" -PassThru -RedirectStandardError $log -RedirectStandardOutput "$log.out"
Start-Sleep 2
# Что видят сайты само по себе, без того, что Bastion не пускает.
function Seen($rep) { $rep | Select-Object * -ExcludeProperty gpc, foreign, posts | ConvertTo-Json }
function Visit($name, $extra, $card) {
  Json "$Out\$name\settings.json" (@{ onboarded = $true; check_updates = $false; adblock_updates = $false; discord = $false; start_maximized = $true } + $extra)
  $env:BASTION_PROFILE = "$Out\$name"
  $before = @(Select-String -Path $log -Pattern 'GET /report\?').Count
  $app = Start-Process $Exe "http://spy.localhost:8011/spy.html" -PassThru
  try {
    for ($i = 0; $i -lt 40 -and @(Select-String -Path $log -Pattern 'GET /report\?').Count -le $before; $i++) { Start-Sleep 1 }
    Start-Sleep 3
    $r = Rect $app
    [void][W]::SetForegroundWindow($app.MainWindowHandle)
    $engine = Family $app.Id | Where-Object { $_.Name -eq 'msedgewebview2.exe' -and $_.CommandLine -notmatch '--type=' } | Select-Object -First 1
    $script:lines[$name] = "$($engine.CommandLine)"
    if ($card) {
      # Второй раз — когда правила блокировщика уже собраны.
      & $Exe 'http://spy.localhost:8011/spy.html?again'; Start-Sleep 5
      # Щит — первый значок справа в адресной строке; место зависит от ширины окна.
      Click ($r.Rt - 400) ($r.T + 28) 2
    }
    [void](Shot $r "$Out\$name.png")
  } finally {
    Family $app.Id | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    Start-Sleep 2
  }
  $all = @(Select-String -Path $log -Pattern 'GET /report\?(\S+)')
  if ($all.Count -le $before) { Need $false "${name}: страница не отчиталась"; return $null }
  $rep = [uri]::UnescapeDataString($all[$before].Matches.Groups[1].Value)
  Write-Host "${name}: $rep"
  $rep | ConvertFrom-Json
}
$script:lines = @{}
try {
  $off = Visit 'off' @{ shield = $false } $false
  $watch = Visit 'watch' @{} $true
  # Тот же профиль ещё раз: движок уже записал в него свои настройки.
  $again = Visit 'watch' @{} $false
  $allowed = Visit 'allowed' @{ shield_sites = @('spy.localhost') } $false
  $strict = Visit 'strict' @{ shield_beacons = $true } $false
  $spoof = Visit 'spoof' @{ shield_timezone = 'Asia/Tokyo'; shield_canvas = 'noise'; shield_device = 'common'; shield_language = 'de-DE'; shield_webrtc = $true } $true
  Need ((Seen $off) -eq (Seen $watch)) 'с обычной защитой страница видит настоящее'
  Need ($off.foreign -match 'http=1' -and $off.foreign -match 'js=1') "без защиты чужой сайт хранит cookie ($($off.foreign))"
  Need ($watch.foreign -eq '' -and $again.foreign -eq '' -and $watch.own -match 'mine=1') "чужой сайт без cookie, свои на месте ($($watch.foreign), $($again.foreign), $($watch.own))"
  Need ($allowed.foreign -match 'http=1') "сайту из исключений чужие cookie оставлены ($($allowed.foreign))"
  Need ($off.gpc -eq '|' -and $watch.gpc -eq 'true|1' -and $allowed.gpc -eq '|') "просьба не продавать данные ($($watch.gpc))"
  Need ($off.posts -eq '/client-telemetry/beacon /client-telemetry/fetch /left/csp-report /save /unknown') "без защиты отчёты доходят ($($off.posts))"
  Need ($watch.posts -eq '/save /unknown') "телеметрия и отчёты движка не ушли ($($watch.posts))"
  Need ($strict.posts -eq '/save') "вдогонку не ушло ничего ($($strict.posts))"
  $features = { param($line) [regex]::Matches($line, '--disable-features=(\S+)') | Select-Object -Last 1 | ForEach-Object { $_.Groups[1].Value -split ',' } }
  Need ((& $features $script:lines.watch) -contains 'Reporting' -and (& $features $script:lines.off) -notcontains 'Reporting') 'отчёты движка о сети выключены'
  Need ($spoof.zone -eq 'Asia/Tokyo' -and $spoof.frame -eq 'Asia/Tokyo' -and $spoof.offset -eq -540 -and $spoof.date -match 'GMT\+0900') "часовой пояс подменён ($($spoof.zone))"
  Need ($spoof.canvas -ne $off.canvas -and $spoof.again) 'отпечаток картинки другой и не прыгает'
  Need ($spoof.audio -ne $off.audio) 'отпечаток звука другой'
  Need ($spoof.cores -eq 8) "процессор подменён ($($spoof.cores))"
  Need ($spoof.lang -eq 'de-DE,de' -and $spoof.accept -like 'de-DE*') "язык подменён на странице и в запросах ($($spoof.accept))"
  Need ($off.rtc -eq 'address' -and $spoof.rtc -eq 'hidden') "WebRTC не выдаёт адрес ($($off.rtc), $($spoof.rtc))"
  Need ($watch.native -and $spoof.native) 'функции выглядят родными'

  # «Настройки → Слежка»: раздел открывается мышью, а уровень «Максимум» записывается.
  # Места — от угла развёрнутого окна (его рамка в 8 точек уходит за край экрана).
  Json "$Out\settings\settings.json" @{ onboarded = $true; check_updates = $false; adblock_updates = $false; discord = $false; start_maximized = $true }
  $env:BASTION_PROFILE = "$Out\settings"
  $app = Start-Process $Exe -PassThru
  try {
    Start-Sleep 10
    $r = Rect $app
    [void][W]::SetForegroundWindow($app.MainWindowHandle)
    # Щелчком: клавиатура у окна появляется только после него.
    Click ($r.L + 873) ($r.T + 28) 3
    Click ($r.L + 108) ($r.T + 561) 2
    [void](Shot $r "$Out\settings.png")
    # Высота строк зависит от шрифта: ведём щелчки вниз по ряду уровней, ниже них пусто.
    foreach ($y in 290, 302, 314, 326, 338, 350, 362) { Click ($r.L + 692) ($r.T + $y) 0.4 }
    Start-Sleep 2
    [void](Shot $r "$Out\settings-max.png")
    $saved = Get-Content -Raw "$Out\settings\settings.json" | ConvertFrom-Json
    Need ($saved.shield -and $saved.shield_canvas -ne 'default' -and $saved.shield_device -ne 'default' -and $saved.shield_fonts -and $saved.shield_beacons) "в настройках «Слежка» выбран «Максимум» ($($saved.shield_canvas), $($saved.shield_device))"
  } finally {
    Family $app.Id | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  }
} finally {
  Stop-Process -Id $web.Id -Force -ErrorAction SilentlyContinue
}
Passed
if ($script:failed) { exit 1 }
