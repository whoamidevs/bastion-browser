# Живые обои новой вкладки на Windows: сцена и своё видео (live.mp4, 3 секунды) движутся,
# а когда окно целиком закрыто чужим или свёрнуто — стоят и не тратят процессор.
# live.ps1 <bastion.exe> <папка для снимков>
param([Parameter(Mandatory)][string]$Exe, [Parameter(Mandatory)][string]$Out)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\gui.ps1"
Add-Type 'using System; using System.Runtime.InteropServices; public static class V {
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, [Out] int[] r);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  delegate bool Cb(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(Cb f, IntPtr l);
  // Само окно: MainWindowHandle, взятый до его появления, остаётся служебным.
  public static IntPtr Main(int id) {
    IntPtr found = IntPtr.Zero;
    EnumWindows((h, l) => {
      uint pid; GetWindowThreadProcessId(h, out pid);
      var r = new int[4];
      if (pid == id && IsWindowVisible(h) && GetWindowRect(h, r) && r[2] - r[0] > 300) { found = h; return false; }
      return true;
    }, IntPtr.Zero);
    return found;
  }
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, int id);
  [DllImport("kernel32.dll")] static extern bool QueryProcessCycleTime(IntPtr h, out ulong cycles);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  public static double Cycles(int id) {
    IntPtr h = OpenProcess(0x1000, false, id);
    ulong c = 0;
    if (h == IntPtr.Zero || !QueryProcessCycleTime(h, out c)) c = 0;
    if (h != IntPtr.Zero) CloseHandle(h);
    return c / 1e6;
  } }'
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
# Миллионы тактов всех процессов Bastion за $sec секунд, по процессам — в журнал. Такты, а не
# секунды: время процессов на виртуальной машине сборщика Windows считает почти нулевым.
# Других программ на WebView2 там нет, поэтому берём все процессы движка.
function Busy($sec, $what) {
  $was = Spent; Start-Sleep $sec; $now = Spent
  $sum = 0
  foreach ($id in $now.Keys) {
    if (-not $was.ContainsKey($id)) { continue }
    $sum += $now[$id] - $was[$id]
    Write-Host "  ${what}: $id $([Math]::Round($now[$id] - $was[$id]))"
  }
  [Math]::Round($sum)
}
function Spent {
  $all = @{}
  Get-Process bastion, msedgewebview2 | ForEach-Object { $all[$_.Id] = [V]::Cycles($_.Id) }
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
  $shot.Dispose()
  Need ($white -gt 0.95) "${name}: чужое окно сверху ($width)"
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
    [void][W]::SetForegroundWindow([V]::Main($app.Id))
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
    $h = [V]::Main($app.Id)
    [void][V]::ShowWindow($h, 6)
    Start-Sleep 3
    (Shot $r "$Out\$name-min.png").Dispose()
    Need ([V]::IsIconic($h)) "${name}: свернулось"
    $min = Busy 4 'свёрнуто'
    Write-Host "::notice::${name}: миллионов тактов за 4 с — открыто $open, закрыто чужим окном $hidden, свёрнуто $min"
    Need ($open -gt 200) "${name}: видно, что открытое тратит процессор"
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
