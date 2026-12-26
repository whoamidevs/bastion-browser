# Обзор вкладок на Windows: в сетке видна картинка страницы, которая сейчас в фоне (она
# залита одним ярким цветом), обзор лежит поверх страницы, а Enter открывает выбранную.
# overview.ps1 <папка для снимков>
param([Parameter(Mandatory)][string]$Out)
$ErrorActionPreference = 'Stop'
$root = Resolve-Path "$PSScriptRoot\..\.."
New-Item -ItemType Directory -Force $Out, "$Out\profile" | Out-Null
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type 'using System; using System.Runtime.InteropServices; public static class W {
  public struct R { public int L, T, Rt, B; }
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out R r);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint x, uint y, uint d, UIntPtr e); }'

$script:failed = 0
function Need($ok, $what) {
  if ($ok) { "::notice::OK: $what" } else { $script:failed++; "::error::Не прошло: $what" }
}
# Снимок окна и доля точек цвета страницы ниже панели.
function Pink($name) {
  $b = [System.Drawing.Bitmap]::new($r.Rt - $r.L, $r.B - $r.T)
  [System.Drawing.Graphics]::FromImage($b).CopyFromScreen($r.L, $r.T, 0, 0, $b.Size)
  $b.Save("$Out\$name.png")
  $n = 0; $hit = 0
  for ($x = 20; $x -lt $b.Width - 20; $x += 6) {
    for ($y = 60; $y -lt $b.Height - 20; $y += 6) {
      $c = $b.GetPixel($x, $y); $n++
      # Картинка — JPEG: цвет чуть плывёт.
      if ($c.R -gt 225 -and $c.G -lt 50 -and $c.B -gt 225) { $hit++ }
    }
  }
  [math]::Round($hit / $n, 3)
}
function Keys($k) { [System.Windows.Forms.SendKeys]::SendWait($k) }

$utf = [System.Text.UTF8Encoding]::new($false)
[IO.File]::WriteAllText("$Out\profile\settings.json", '{"onboarded":true,"check_updates":false,"usage_stats":false,"crash_reports":false,"adblock_updates":false,"search_suggest":false}', $utf)
$env:BASTION_PROFILE = "$Out\profile"
$web = Start-Process python "-u -m http.server 8001 --bind 127.0.0.1 --directory $PSScriptRoot" -PassThru -RedirectStandardError "$Out\http.log" -RedirectStandardOutput "$Out\http.out"
Start-Sleep 2
$bin = "$root\target\debug\bastion.exe"
$app = Start-Process $bin 'http://127.0.0.1:8001/quick.html' -PassThru -RedirectStandardError "$Out\bastion.log" -RedirectStandardOutput "$Out\bastion.out"
try {
  Start-Sleep 15
  $app.Refresh()
  Need ($app.MainWindowHandle -ne 0) 'окно открылось'
  if ($script:failed) { exit 1 }
  Start-Process $bin 'http://127.0.0.1:8001/dark.html' -Wait
  Start-Sleep 5
  $r = [W+R]::new()
  [void][W]::GetWindowRect($app.MainWindowHandle, [ref]$r)
  [void][W]::SetForegroundWindow($app.MainWindowHandle)
  # Клавиатура у страницы: сочетание ловит WebView2, а не интерфейс.
  [void][W]::SetCursorPos($r.L + 200, $r.B - 60)
  [W]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero); [W]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero)
  Start-Sleep 1
  $p = Pink '1-second'; Need ($p -eq 0) "на экране вторая вкладка ($p)"

  Keys '^+e'
  Start-Sleep 3
  $p = Pink '2-overview'; Need ($p -gt 0.02 -and $p -lt 0.4) "в обзоре картинка фоновой вкладки ($p)"

  Keys '{ESC}'
  Start-Sleep 2
  $p = Pink '3-closed'; Need ($p -eq 0) "после Esc страница на месте ($p)"

  Keys '^+e'
  Start-Sleep 2
  Keys '{LEFT}'
  Keys '{ENTER}'
  Start-Sleep 3
  $p = Pink '4-first'; Need ($p -gt 0.98) "Enter открыл выбранную вкладку ($p)"
  Keys 'z'
  Start-Sleep 2
  Need (Select-String -Path "$Out\http.log" -Pattern 'key\?z ' -Quiet) 'клавиатура у открытой страницы'
} finally {
  Stop-Process -Id $app.Id, $web.Id -Force -ErrorAction SilentlyContinue
}
if ($script:failed) { exit 1 }
