# Общее для проверок настоящего Bastion на Windows: окно, снимок экрана, цвет, клавиши, щелчки.
# Подключается точкой: . "$PSScriptRoot\gui.ps1"
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type 'using System; using System.Runtime.InteropServices; public static class W {
  public struct R { public int L, T, Rt, B; }
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out R r);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint x, uint y, uint d, UIntPtr e); }'

# Не прошло одно — остальное всё равно проверяем: один прогон показывает всё сразу.
# Прошедшее — одним примечанием (`Passed`): GitHub показывает не больше десяти на шаг.
$script:failed = 0
$script:passed = @()
function Need($ok, $what) {
  if ($ok) { $script:passed += $what; Write-Host "OK: $what" } else { $script:failed++; Write-Host "::error::Не прошло: $what" }
}
function Passed { Write-Host "::notice::Прошло $($script:passed.Count): $($script:passed -join '; ')" }
function Rect($app) {
  $app.Refresh()
  $r = [W+R]::new()
  [void][W]::GetWindowRect($app.MainWindowHandle, [ref]$r)
  $r
}
function Shot($r, $path) {
  $b = [System.Drawing.Bitmap]::new($r.Rt - $r.L, $r.B - $r.T)
  $g = [System.Drawing.Graphics]::FromImage($b)
  $g.CopyFromScreen($r.L, $r.T, 0, 0, $b.Size)
  $g.Dispose()
  $b.Save($path)
  $b
}
# Доля точек цвета $hex в прямоугольнике: доли ширины, точки высоты.
function Share($b, $hex, $x0, $x1, $y0, $y1) {
  $want = [System.Drawing.ColorTranslator]::FromHtml("#$hex")
  $n = 0; $hit = 0
  for ($x = [int]($b.Width * $x0); $x -lt $b.Width * $x1; $x += 5) {
    for ($y = $y0; $y -lt $y1; $y += 5) {
      $c = $b.GetPixel($x, $y); $n++
      if ([Math]::Abs($c.R - $want.R) + [Math]::Abs($c.G - $want.G) + [Math]::Abs($c.B - $want.B) -lt 24) { $hit++ }
    }
  }
  $hit / $n
}
function Keys($k, $wait = 1.5) { [System.Windows.Forms.SendKeys]::SendWait($k); Start-Sleep $wait }
function Click($x, $y, $wait = 1.5) {
  [void][W]::SetCursorPos($x, $y)
  Start-Sleep 0.2
  [W]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero); [W]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero)
  Start-Sleep $wait
}
function Json($path, $value) {
  New-Item -ItemType Directory -Force (Split-Path $path) | Out-Null
  [IO.File]::WriteAllText($path, ($value | ConvertTo-Json -Depth 6), [System.Text.UTF8Encoding]::new($false))
}
# Сайт из папки на 127.0.0.1; каждый запрос — строкой в журнале.
function Serve($dir, $port, $log) {
  Start-Process python "-u -m http.server $port --bind 127.0.0.1 --directory `"$dir`"" -PassThru -RedirectStandardError $log -RedirectStandardOutput "$log.out"
  Start-Sleep 2
}
# Процесс и все его потомки.
function Family($root) {
  $all = Get-CimInstance Win32_Process -Property ProcessId, ParentProcessId, Name, CommandLine
  $ids = [System.Collections.Generic.HashSet[uint32]]::new()
  [void]$ids.Add([uint32]$root)
  do {
    $before = $ids.Count
    foreach ($p in $all) { if ($ids.Contains($p.ParentProcessId)) { [void]$ids.Add($p.ProcessId) } }
  } while ($ids.Count -gt $before)
  $all | Where-Object { $ids.Contains($_.ProcessId) }
}
