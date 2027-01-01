# Островок с видео настоящей мышью: видео выезжает под чёлку, кнопки в ней нажимаются,
# островок сворачивается, разворачивается и закрывается.
# island.ps1 <bastion.exe> <папка для снимков>
param([Parameter(Mandatory)][string]$Bin, [Parameter(Mandatory)][string]$Out)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\gui.ps1"
New-Item -ItemType Directory -Force $Out, "$Out\profile", "$Out\www" | Out-Null
Copy-Item "$PSScriptRoot\island.html", "$PSScriptRoot\island.webm" "$Out\www"
Json "$Out\profile\settings.json" @{
  onboarded = $true; check_updates = $false; usage_stats = $false; crash_reports = $false; adblock_updates = $false
  search_suggest = $false; start_maximized = $true; appearance = @{ layout = 'two'; islandCenter = $true; mode = 'light' }
}
$env:BASTION_PROFILE = "$Out\profile"
$env:BASTION_PEEK_LOG = "$Out\peek.log"
$web = Serve "$Out\www" 8002 "$Out\http.log"
$app = Start-Process $Bin 'http://127.0.0.1:8002/island.html' -PassThru -RedirectStandardError "$Out\bastion.log" -RedirectStandardOutput "$Out\bastion.out"
# Чёлка раскрывается от движения мыши, а не от прыжка курсора: подводим по шагам.
function Glide($x, $y) {
  foreach ($k in 5..0) { [void][W]::SetCursorPos($x + 4 * $k, $y); Start-Sleep -Milliseconds 30 }
}
$script:n = 0
# Рамка видео и чёлка — цвета ряда вкладок (светлая тема), а не чёрные.
function Same($name) {
  $b = Shot $r ('{0}\{1}.png' -f $Out, $name)
  $top = [Math]::Max(0, -$r.T)
  $row = $b.GetPixel([int]($b.Width * 0.8), $top + 3)
  $notch = $b.GetPixel($cx - 120, $top + 3)
  $frame = $b.GetPixel($cx - 196, $top + 110)
  $b.Dispose()
  Write-Host "ряд $row, чёлка $notch, рамка $frame"
  $far = { param($c) [Math]::Abs($c.R - $row.R) + [Math]::Abs($c.G - $row.G) + [Math]::Abs($c.B - $row.B) }
  $row.R -gt 200 -and (& $far $notch) -lt 9 -and (& $far $frame) -lt 9
}
# Доля цвета видео там, где остров.
function Video($name) {
  $script:n++
  $b = Shot $r ('{0}\{1:00}-{2}.png' -f $Out, $script:n, $name)
  $s = Share $b 'ff00ff' (($cx - 170) / $b.Width) (($cx + 170) / $b.Width) 50 210
  $b.Dispose()
  Write-Host ('{0}: видео {1:p0}' -f $name, $s)
  $s -gt 0.8
}
function Events { @(Select-String -Path "$Out\http.log" -Pattern 'event\?(\w+)-' | ForEach-Object { $_.Matches[0].Groups[1].Value }) }
function Leave { Glide ($r.L + 200) ($r.B - 120); Start-Sleep 1.5 }
try {
  # Первый запуск на машине GitHub бывает долгим: ждём настоящее окно, а не служебное 16×16, и видео.
  Start-Sleep 5
  foreach ($k in 1..40) {
    $r = Rect $app
    if ($r.Rt - $r.L -gt 600 -and (Select-String -Path "$Out\http.log" -Pattern 'island\.webm' -Quiet)) { break }
    Start-Sleep 1
  }
  Start-Sleep 3
  $r = Rect $app
  $cx = [int](($r.Rt - $r.L) / 2)
  $x = $r.L + $cx; $y = $r.T + 11
  if ($r.T -lt 0) { $y = 11 }
  Write-Host "окно $($r.L) $($r.T) $($r.Rt) $($r.B)"
  [void][W]::SetForegroundWindow($app.MainWindowHandle)
  Click ($r.L + 300) ($r.T + 300)
  Need (@(Events)[-1] -eq 'play') 'видео играет во вкладке'
  Keys '^t' 4
  [void](Video 'чёлка')
  Glide $x $y; Start-Sleep 2
  Need (Video 'выехало') 'навели мышь: видео выехало'
  Need (Same 'цвет') 'чёлка и рамка — в цвете темы'
  # Сколько прошло от наведения (после паузы 50 мс) до целиком выехавшего видео.
  # На машине GitHub анимации Windows выключены: выезд там сразу.
  $at = { param($re) [double]((Select-String -Path "$Out\peek.log" -Pattern $re)[0].Line -split ' ')[0] }
  $hover = & $at ' hover$'; $go = & $at 'anim open=true'; $end = & $at 'frame k=1\.000'
  Write-Host ('::notice::Подготовка {0:n0} мс, выезд {1:n0} мс' -f ($go - $hover), ($end - $go))
  # Кнопки чёлки шириной 400: крестик у края, левее «свернуть», «вкладка», «в окне», «играть».
  Click ($x + 83) $y
  Need (@(Events)[-1] -eq 'pause') 'пауза нажимается'
  Need (Video 'пауза') 'на паузе видео ещё под чёлкой'
  Click ($x + 83) $y
  Need (@(Events)[-1] -eq 'play') '«играть» нажимается'
  Click ($x + 83) $y
  Leave
  Need (-not (Video 'мышь ушла')) 'мышь ушла: видео уехало'
  Glide $x $y; Start-Sleep 2
  Need (Video 'снова') 'на паузе видео выезжает снова'
  Click ($x + 158) $y
  Need (-not (Video 'свёрнут')) '«свернуть» прячет видео'
  Leave
  [void](Video 'свёрнут без мыши')
  Click $x ([Math]::Max($r.T, 0) + 5)
  Glide $x ($r.B - 120); Start-Sleep 1
  Glide $x $y; Start-Sleep 2
  Need (Video 'развёрнут') 'развернули: видео снова выезжает'
  Click ($x + 83) $y
  Need (@(Events)[-1] -eq 'play') 'играет перед закрытием'
  # Крестик — у самого края экрана: мышь уводят вверх до упора.
  Click ($x + 183) ([Math]::Max($r.T, 0)) 2
  Need (-not (Video 'закрыт')) 'крестик закрывает видео'
  Need (@(Events)[-1] -eq 'pause') 'крестик ставит на паузу'
  Leave
  Glide $x $y; Start-Sleep 2
  Need (-not (Video 'закрыт совсем')) 'закрытый островок не возвращается'
} finally {
  Stop-Process -Id $app.Id, $web.Id -Force -ErrorAction SilentlyContinue
}
Passed
if ($script:failed) { exit 1 }
