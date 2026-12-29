# Проверка Bastion на Windows целиком: фон страниц, реклама и окна cookie, мини-приложение
# вместе с быстрым поиском, загрузка файла, восстановление вкладок.
# check.ps1 <bastion.exe> <папка для снимков>
param([Parameter(Mandatory)][string]$Exe, [Parameter(Mandatory)][string]$Out)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\gui.ps1"
New-Item -ItemType Directory -Force $Out, "$Out\www" | Out-Null
Copy-Item "$PSScriptRoot\*.html", "$PSScriptRoot\..\linux-gui\www\ads.html", "$PSScriptRoot\..\linux-gui\www\own.js" "$Out\www"
[IO.File]::WriteAllBytes("$Out\www\file.bin", [byte[]]::new(300000))
$site = 'http://news.localhost:8000'
$settings = @{
  onboarded = $true; check_updates = $false; adblock_updates = $false; search_suggest = $false; start_maximized = $true
  web_apps = @(@{ name = 'Мини'; url = "$site/app.html" })
  appearance = @{ webappsLast = "$site/app.html" }
}
Json "$Out\profile\settings.json" $settings
$env:BASTION_PROFILE = "$Out\profile"
$log = "$Out\http.log"
$web = Serve "$Out\www" 8000 $log
function Seen($pattern) { [bool](Select-String -Path $log -Pattern $pattern -Quiet) }
$got = "$env:USERPROFILE\Downloads\file.bin"
Remove-Item $got -ErrorAction SilentlyContinue

$app = Start-Process $Exe "$site/nobg.html" -PassThru
try {
  Start-Sleep 20
  $r = Rect $app
  Need ($app.MainWindowHandle -ne 0) "окно открылось ($($r.Rt - $r.L)x$($r.B - $r.T))"
  if ($script:failed) { exit 1 }
  [void][W]::SetForegroundWindow($app.MainWindowHandle)
  $x = $r.L + 200; $y = $r.B - 60
  Click $x $y
  $body = 0.3, 0.6, 250, 500

  $b = Shot $r "$Out\1-nobg.png"
  $p = Share $b 'ffffff' @body; Need ($p -gt 0.95) "под страницей без своего фона белый ($p)"
  & $Exe "$site/dark.html"; Start-Sleep 4
  $b = Shot $r "$Out\2-dark.png"
  $p = Share $b 'ffffff' @body; Need ($p -lt 0.05) "страница со своей тёмной темой осталась тёмной ($p)"

  & $Exe "$site/ads.html"; Start-Sleep 14
  [void](Shot $r "$Out\3-ads.png")
  $line = (Select-String -Path $log -Pattern 'GET /report\?(\S+)' | Select-Object -Last 1).Matches.Groups[1].Value
  $rep = [uri]::UnescapeDataString("$line") | ConvertFrom-Json
  $seen = 'g1', 'g2', 'ad_block', 'g3', 'onetrust-banner-sdk' | Where-Object { $rep.css.$_ -ne 'none' }
  Need ($rep -and -not $seen) "реклама и окно cookie скрыты (видно: $seen)"
  Need ($rep.css.title -ne 'none' -and $rep.own) 'обычное на странице осталось'

  # Кнопка мини-приложений — левее кнопок ИИ, настроек и окна; её место зависит от ширины.
  $side = 0
  foreach ($dx in 211, 200, 222, 190, 232, 180, 243) {
    Click ($r.Rt - $dx) ($r.T + 24) 4
    if (Seen '/app-opened') { $side = $dx; break }
    Keys '{ESC}'
  }
  Need $side "мини-приложение открылось (кнопка в $side точках от края)"
  $b = Shot $r "$Out\4-app.png"
  $p = Share $b 'ffee99' 0.85 0.95 300 500; Need ($p -gt 0.95) "мини-приложение на экране ($p)"
  Click $x $y
  Keys '^+a' 2
  $b = Shot $r "$Out\5-app-quick.png"
  $p = Share $b 'ffee99' 0.94 0.98 450 550; Need ($p -gt 0.95) "мини-приложение видно и под быстрым поиском ($p)"
  Keys '{ESC}'
  Click ($r.Rt - $side) ($r.T + 24) 2
  $b = Shot $r "$Out\6-app-closed.png"
  $p = Share $b 'ffee99' 0.85 0.95 300 500; Need ($p -lt 0.05) "мини-приложение спряталось ($p)"

  & $Exe "$site/file.bin"; Start-Sleep 6
  [void](Shot $r "$Out\7-download.png")
  Need ((Test-Path $got) -and (Get-Item $got).Length -eq 300000) 'файл скачался целиком'

  & $Exe "$site/quick.html"; Start-Sleep 5
  $b = Shot $r "$Out\8-page.png"
  Click ($r.L + 200) ($r.B - 60)
  Keys '^j' 2
  $b = Shot $r "$Out\9-downloads.png"
  $p = Share $b 'ff00ff' 0.05 0.3 300 600; Need ($p -gt 0.95) "страница видна рядом с окошком загрузок ($p)"
  Keys '{ESC}'

  # Закрыли и открыли: активная вкладка на месте и загружается сама.
  $before = (Select-String -Path $log -Pattern 'GET /quick.html').Count
  [void]$app.CloseMainWindow()
  Need ($app.WaitForExit(15000)) 'браузер закрылся сам'
  Start-Sleep 3
  $app = Start-Process $Exe -PassThru
  $clock = [Diagnostics.Stopwatch]::StartNew()
  # На странице нет текста, и «Просыпается…» закрывает её до 8 с; сам WebView2 на этой машине
  # иногда запускается на 5 с дольше. Поэтому ждём страницу, а не снимаем через 12 с.
  do {
    Start-Sleep 2
    $r = Rect $app
    if ($r.Rt - $r.L -lt 300) { $p = 0; continue }
    $b = Shot $r "$Out\10-restored.png"
    $p = Share $b 'ff00ff' 0.3 0.6 250 500
  } while ($p -le 0.95 -and $clock.Elapsed.TotalSeconds -lt 30)
  Need ($p -gt 0.95) "вкладка вернулась после перезапуска ($p, $([int]$clock.Elapsed.TotalSeconds) с)"
} finally {
  Stop-Process -Id $app.Id, $web.Id -Force -ErrorAction SilentlyContinue
}
Passed
Get-Content "$Out\profile\bastion.log" -Tail 30
if ($script:failed) { exit 1 }
