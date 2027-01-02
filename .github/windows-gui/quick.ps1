# Быстрый поиск поверх страницы на Windows: страница залита одним ярким цветом, поэтому
# видно, где она закрывает окошко. Проверяется экран, а не разметка: нативный webview
# страницы лежит поверх интерфейса, и из самого интерфейса этого не заметить.
# quick.ps1 <папка для снимков>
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

# Не прошло одно — остальное всё равно проверяем: один прогон показывает всё сразу.
$script:failed = 0
function Need($ok, $what) {
  if ($ok) { "::notice::OK: $what" } else { $script:failed++; "::error::Не прошло: $what" }
}
function Shot($name) {
  $b = [System.Drawing.Bitmap]::new($r.Rt - $r.L, $r.B - $r.T)
  [System.Drawing.Graphics]::FromImage($b).CopyFromScreen($r.L, $r.T, 0, 0, $b.Size)
  $b.Save("$Out\$name.png")
  $b
}
# Доля точек цвета страницы в прямоугольнике окна (доли ширины, точки высоты).
function Pink($b, $x0, $x1, $y0, $y1) {
  $n = 0; $hit = 0
  for ($x = [int]($b.Width * $x0); $x -lt $b.Width * $x1; $x += 5) {
    for ($y = $y0; $y -lt $y1; $y += 5) {
      $c = $b.GetPixel($x, $y); $n++
      if ($c.R -gt 230 -and $c.G -lt 40 -and $c.B -gt 230) { $hit++ }
    }
  }
  $hit / $n
}
function Keys($k) { [System.Windows.Forms.SendKeys]::SendWait($k) }

$now = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
$utf = [System.Text.UTF8Encoding]::new($false)
[IO.File]::WriteAllText("$Out\profile\settings.json", '{"onboarded":true,"check_updates":false,"usage_stats":false,"crash_reports":false,"adblock_updates":false,"search_suggest":false}', $utf)
[IO.File]::WriteAllText("$Out\profile\bookmarks.json", '[{"url":"https://crates.io/","title":"crates.io: Rust Package Registry"}]', $utf)
[IO.File]::WriteAllText("$Out\profile\history.json", "[{`"url`":`"https://doc.rust-lang.org/book/`",`"title`":`"The Rust Programming Language`",`"visits`":3,`"last`":$now}]", $utf)
$env:BASTION_PROFILE = "$Out\profile"
$web = Start-Process python "-u -m http.server 8000 --bind 127.0.0.1 --directory $PSScriptRoot" -PassThru -RedirectStandardError "$Out\http.log" -RedirectStandardOutput "$Out\http.out"
Start-Sleep 2
$app = Start-Process "$root\target\debug\bastion.exe" 'http://127.0.0.1:8000/quick.html' -PassThru -RedirectStandardError "$Out\bastion.log" -RedirectStandardOutput "$Out\bastion.out"
try {
  Start-Sleep 20
  # При медленном первом запуске MainWindowHandle — ещё служебное окошко 16×16: ждём настоящего.
  $r = [W+R]::new()
  for ($i = 0; $i -lt 40; $i++) {
    $app.Refresh()
    if ($app.MainWindowHandle -ne 0) { [void][W]::GetWindowRect($app.MainWindowHandle, [ref]$r) }
    if ($r.Rt - $r.L -gt 400) { break }
    Start-Sleep 1
  }
  Need ($r.Rt - $r.L -gt 400) "окно открылось ($($r.Rt - $r.L)x$($r.B - $r.T))"
  if ($script:failed) { exit 1 }
  [void][W]::SetForegroundWindow($app.MainWindowHandle)
  # Щелчок по странице: клавиатура у неё, как у человека, который её читает.
  [void][W]::SetCursorPos($r.L + 200, $r.B - 60)
  [W]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero); [W]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero)
  Start-Sleep 1
  $b = Shot '1-page'
  $box = 0.35, 0.65, 170, 330
  $p = Pink $b @box; Need ($p -gt 0.99) "страница на экране ($p)"

  Keys '^+a'
  Start-Sleep 2
  $b = Shot '2-open'
  $p = Pink $b @box; Need ($p -lt 0.01) "окошко поверх страницы ($p)"
  # Окошко шириной до 640 точек посередине; окно на сервере — около 1000: левее 0.15 его нет.
  $p = Pink $b 0.05 0.15 170 330; Need ($p -gt 0.99) "страница вокруг окошка видна ($p)"

  Keys 'rust'
  Start-Sleep 2
  $b = Shot '3-rust'
  $p = Pink $b @box; Need ($p -lt 0.01) "окошко с результатами поверх страницы ($p)"
  Need (-not (Select-String -Path "$Out\http.log" -Pattern 'key\?r ' -Quiet)) 'набранное не попадает на страницу'

  Keys '{ESC}'
  Start-Sleep 2
  $b = Shot '4-closed'
  $p = Pink $b @box; Need ($p -gt 0.99) "после Esc страница целая ($p)"
  Keys 'z'
  Start-Sleep 2
  Need (Select-String -Path "$Out\http.log" -Pattern 'key\?z ' -Quiet) 'после Esc клавиатура снова у страницы'
} finally {
  Stop-Process -Id $app.Id, $web.Id -Force -ErrorAction SilentlyContinue
}
if ($script:failed) { exit 1 }
