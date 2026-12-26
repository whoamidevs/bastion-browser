# Живые обои новой вкладки на Windows: сцена и своё видео (live.mp4, 3 секунды) движутся,
# а когда окно целиком закрыто чужим или свёрнуто — стоят и не тратят процессор.
# live.ps1 <bastion.exe> <папка для снимков>
param([Parameter(Mandatory)][string]$Exe, [Parameter(Mandatory)][string]$Out)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\gui.ps1"
Add-Type 'using System; using System.Runtime.InteropServices; public static class V {
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c); }'
$s = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
$r = [W+R]::new(); $r.L = $s.Left; $r.T = $s.Top; $r.Rt = $s.Right; $r.B = $s.Bottom
# Доля точек внизу страницы, которые поменялись за полсекунды.
function Moves($name) {
  $a = Shot $r "$Out\$name.png"; Start-Sleep -Milliseconds 500; $b = Shot $r "$Out\$name-2.png"
  $n = 0; $diff = 0
  for ($x = [int]($a.Width * 0.05); $x -lt $a.Width * 0.95; $x += 7) {
    for ($y = [int]($a.Height * 0.65); $y -lt $a.Height * 0.9; $y += 7) {
      $p = $a.GetPixel($x, $y); $q = $b.GetPixel($x, $y); $n++
      if ([Math]::Abs($p.R - $q.R) + [Math]::Abs($p.G - $q.G) + [Math]::Abs($p.B - $q.B) -gt 12) { $diff++ }
    }
  }
  $a.Dispose(); $b.Dispose()
  [Math]::Round($diff / $n, 4)
}
# Секунды процессора всех процессов Bastion за $sec секунд, по каждому процессу — в журнал.
function Busy($sec, $what) {
  $was = Spent; Start-Sleep $sec; $now = Spent
  $sum = 0
  foreach ($id in $now.Keys) {
    if (-not $was.ContainsKey($id)) { continue }
    $d = $now[$id].cpu - $was[$id].cpu
    $sum += $d
    Write-Host "  ${what}: $($now[$id].name) $id (от $($now[$id].parent)) $([Math]::Round($d, 2)) с"
  }
  [Math]::Round($sum, 2)
}
# Счётчики Windows, а не Get-Process: у процессов движка в песочнице тот времени не видит.
# Других программ на WebView2 на сборщике нет, поэтому берём все процессы движка.
function Spent {
  $all = @{}
  Get-CimInstance Win32_Process -Filter "Name='bastion.exe' OR Name='msedgewebview2.exe'" | ForEach-Object {
    $all[[int]$_.ProcessId] = @{ name = $_.Name; parent = $_.ParentProcessId; cpu = ($_.KernelModeTime + $_.UserModeTime) / 1e7 }
  }
  $all
}
# Чужое белое окно поверх экрана: на $width его ширины. Отдельная программа, как и в жизни.
$window = @'
param([double]$width)
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$f = New-Object System.Windows.Forms.Form
$f.FormBorderStyle = 'None'; $f.StartPosition = 'Manual'; $f.TopMost = $true; $f.BackColor = 'White'
$f.Bounds = New-Object System.Drawing.Rectangle $b.Left, $b.Top, ([int]($b.Width * $width)), $b.Height
$f.Add_Shown({ $f.Activate() })
[System.Windows.Forms.Application]::Run($f)
'@
function Cover($width) {
  $file = "$Out\window.ps1"
  [IO.File]::WriteAllText($file, $window)
  $p = Start-Process powershell "-NoProfile -Sta -ExecutionPolicy Bypass -File `"$file`" $width" -WindowStyle Minimized -PassThru
  Start-Sleep 6
  $shot = Shot $r "$Out\$name-cover-$width.png"
  $white = Share $shot 'FFFFFF' 0.02 ($width - 0.05) 100 400
  $c = $shot.GetPixel(200, 300)
  $shot.Dispose()
  Need ($white -gt 0.95) "${name}: чужое окно сверху ($width, белого $([Math]::Round($white, 2)), точка $c, жива: $(-not $p.HasExited))"
  $p
}
function Try-Live($name, $look) {
  Json "$Out\$name\settings.json" @{
    onboarded = $true; check_updates = $false; adblock_updates = $false; discord = $false; start_maximized = $true; appearance = $look
  }
  if ($look.bgKind -eq 'video') { Copy-Item "$PSScriptRoot\live.mp4" "$Out\$name\wallpaper.video" }
  $env:BASTION_PROFILE = "$Out\$name"
  $app = Start-Process $Exe -PassThru
  try {
    Start-Sleep 15
    [void](Rect $app)
    [void][W]::SetForegroundWindow($app.MainWindowHandle)
    Start-Sleep 2
    $m = Moves $name
    Need ($m -gt 0.001) "${name}: движется ($m)"
    if ($name -eq 'sea') { return }
    # Дольше самого видео: оно пошло по кругу.
    Start-Sleep 4
    $m = Moves "$name-loop"
    Need ($m -gt 0.001) "${name}: движется и дальше ($m)"
    $open = Busy 4 'открыто'
    $half = Cover 0.5
    $m = Moves "$name-half"
    Need ($m -gt 0.001) "${name}: закрыто наполовину — движется ($m)"
    Stop-Process -Id $half.Id -Force
    $full = Cover 1
    $hidden = Busy 4 'закрыто'
    Stop-Process -Id $full.Id -Force; Start-Sleep 3
    $m = Moves "$name-back"
    Need ($m -gt 0.001) "${name}: снова видно — движется ($m)"
    [void][V]::ShowWindow($app.MainWindowHandle, 6)
    Start-Sleep 3
    $min = Busy 4 'свёрнуто'
    Write-Host "::notice::${name}: процессор за 4 с — открыто $open, закрыто чужим окном $hidden, свёрнуто $min"
    Need ($open -gt 0.2) "${name}: видно, что открытое тратит процессор"
    Need ($hidden -lt $open * 0.35) "${name}: закрытое чужим окном стоит"
    Need ($min -lt $open * 0.35) "${name}: свёрнутое стоит"
  } finally {
    Family $app.Id | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    Start-Sleep 2
  }
}
New-Item -ItemType Directory -Force $Out | Out-Null
Try-Live 'snow' @{ bgKind = 'live'; bgLive = 'snow' }
Try-Live 'video' @{ bgKind = 'video'; bgVideo = 1 }
Try-Live 'sea' @{ bgKind = 'live'; bgLive = 'sea' }
Passed
if ($script:failed) { exit 1 }
