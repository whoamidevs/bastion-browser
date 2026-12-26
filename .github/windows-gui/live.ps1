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
# Секунды процессора всех процессов Bastion за $sec секунд. Чужое окно тем временем живёт.
function Busy($app, $sec) {
  $ids = (Family $app.Id).ProcessId
  $was = Spent $ids
  Pump $sec
  [Math]::Round((Spent $ids) - $was, 2)
}
# Счётчики Windows, а не Get-Process: у процессов движка в песочнице тот времени не видит.
function Spent($ids) {
  $sum = 0
  Get-CimInstance Win32_Process -Property ProcessId, KernelModeTime, UserModeTime |
    ForEach-Object { if ($ids -contains $_.ProcessId) { $sum += $_.KernelModeTime + $_.UserModeTime } }
  $sum / 1e7
}
function Pump($sec) {
  $end = (Get-Date).AddSeconds($sec)
  while ((Get-Date) -lt $end) { [System.Windows.Forms.Application]::DoEvents(); Start-Sleep -Milliseconds 30 }
}
function Cover($width) {
  $f = [System.Windows.Forms.Form]::new()
  $f.FormBorderStyle = 'None'; $f.StartPosition = 'Manual'; $f.TopMost = $true
  $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
  $f.Bounds = [System.Drawing.Rectangle]::new($b.Left, $b.Top, [int]($b.Width * $width), $b.Height)
  $f.BackColor = 'White'
  $f.Show()
  # Первое окно процесса Windows показывает так, как запустили сам процесс, а на сборщике он скрыт.
  [void][V]::ShowWindow($f.Handle, 5)
  [void]$f.Activate()
  Pump 3
  $p = Shot $r "$Out\$name-cover.png"
  Need ((Share $p 'FFFFFF' 0 ($width - 0.05) 100 400) -gt 0.95) "${name}: чужое окно сверху ($width)"
  $p.Dispose()
  $f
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
    $open = Busy $app 4
    $half = Cover 0.5
    $m = Moves "$name-half"
    Need ($m -gt 0.001) "${name}: закрыто наполовину — движется ($m)"
    $half.Close()
    $full = Cover 1
    $hidden = Busy $app 4
    $full.Close(); Pump 3
    $m = Moves "$name-back"
    Need ($m -gt 0.001) "${name}: снова видно — движется ($m)"
    [void][V]::ShowWindow($app.MainWindowHandle, 6)
    Pump 3
    $min = Busy $app 4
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
