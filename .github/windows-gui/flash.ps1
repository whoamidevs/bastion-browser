# Закрытие и переключение вкладок без чёрного кадра: экран снимается подряд, пока
# вкладки закрываются, и между цветными страницами не должно быть ничего, кроме них.
# flash.ps1 <bastion.exe> <папка для снимков>
param([Parameter(Mandatory)][string]$Bin, [Parameter(Mandatory)][string]$Out)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\gui.ps1"
New-Item -ItemType Directory -Force $Out, "$Out\profile", "$Out\www" | Out-Null
Add-Type -ReferencedAssemblies System.Drawing, System.Drawing.Common, System.Drawing.Primitives, System.Collections, System.Threading, System.Threading.Thread, System.Diagnostics.Process, System.Runtime.InteropServices -TypeDefinition @'
using System; using System.Collections.Generic; using System.Drawing; using System.Drawing.Imaging;
using System.Diagnostics; using System.Runtime.InteropServices; using System.Threading;
// Снимает прямоугольник экрана без остановки; кадры, где картинка сменилась, запоминает.
public class Film {
  public class Shot { public double At; public int Page, Black, Other, Bar; public string Color; public Bitmap Pic; }
  public List<Shot> Shots = new List<Shot>(); public int Frames;
  volatile bool stop; Thread t; Rectangle r; int top; Stopwatch clock;
  public Film(int x, int y, int w, int h, int top) {
    r = new Rectangle(x, y, w, h); this.top = top; clock = Stopwatch.StartNew();
    t = new Thread(Run); t.Start();
  }
  public double Now { get { return clock.Elapsed.TotalMilliseconds; } }
  public void Stop() { stop = true; t.Join(); }
  void Run() {
    var b = new Bitmap(r.Width, r.Height, PixelFormat.Format32bppRgb);
    var g = Graphics.FromImage(b); string last = "";
    while (!stop) {
      double at = Now;
      g.CopyFromScreen(r.X, r.Y, 0, 0, r.Size); Frames++;
      var d = b.LockBits(new Rectangle(0, 0, r.Width, r.Height), ImageLockMode.ReadOnly, b.PixelFormat);
      int page = 0, black = 0, other = 0, n = 0, bar = 0, m = 0;
      for (int y = 6; y < r.Height - 12; y += 12) for (int x = 24; x < r.Width - 24; x += 24) {
        int c = Marshal.ReadInt32(d.Scan0, y * d.Stride + x * 4);
        int R = (c >> 16) & 255, G = (c >> 8) & 255, B = c & 255; bool dark = R + G + B < 12;
        if (y < top) { m++; if (dark) bar++; continue; }
        n++;
        if (dark) black++; else if (Math.Max(R, Math.Max(G, B)) > 200 && Math.Min(R, Math.Min(G, B)) < 60) page++; else other++;
      }
      string mid = (Marshal.ReadInt32(d.Scan0, r.Height / 2 * d.Stride + r.Width / 2 * 4) & 0xffffff).ToString("x6");
      b.UnlockBits(d);
      var s = new Shot { At = at, Page = page * 100 / n, Black = black * 100 / n, Other = other * 100 / n, Bar = bar * 100 / m, Color = mid };
      string key = mid + s.Page / 10 + "/" + s.Black / 10 + "/" + s.Other / 10 + "/" + s.Bar / 10;
      if (key != last && Shots.Count < 200) { s.Pic = (Bitmap)b.Clone(); Shots.Add(s); last = key; }
    }
  }
}
'@
$i = 0
foreach ($c in 'ff00ff', '00ff00', '00ffff', 'ffff00', 'ff0000', '00ff20', 'ff20ff', '20ffff') {
  $i++
  # Со второй половины — тяжёлые: много слоёв, их рисовать дольше.
  $boxes = if ($i -gt 4) { "<script>for(let i=0;i<3000;i++){const d=document.createElement('div');d.style.cssText='position:absolute;width:300px;height:200px;background:#$c;will-change:transform;left:'+i%60*20+'px;top:'+(i/60|0)*20+'px';document.body.append(d)}</script>" } else { '' }
  [IO.File]::WriteAllText("$Out\www\$i.html", "<!doctype html><html lang=ru><title>$i</title><body style='margin:0;background:#$c;overflow:hidden' onkeydown='fetch(`"key?$i`"+event.key)'>$boxes")
}
Json "$Out\profile\settings.json" @{ onboarded = $true; check_updates = $false; usage_stats = $false; crash_reports = $false; adblock_updates = $false; search_suggest = $false }
$env:BASTION_PROFILE = "$Out\profile"
$web = Serve "$Out\www" 8001 "$Out\http.log"
$app = Start-Process $Bin 'http://127.0.0.1:8001/1.html' -PassThru -RedirectStandardError "$Out\bastion.log" -RedirectStandardOutput "$Out\bastion.out"
# Действие под съёмкой: сколько миллисекунд страницы на экране не было.
function Film($name, [scriptblock]$do, $wait = 1.5) {
  $f = [Film]::new($r.L, $r.T, $r.Rt - $r.L, $r.B - $r.T, 110)
  Start-Sleep 0.3
  $from = $f.Now
  & $do
  Start-Sleep $wait
  $f.Stop()
  $gone = 0; $black = 0
  for ($k = 0; $k -lt $f.Shots.Count; $k++) {
    $s = $f.Shots[$k]
    $till = if ($k + 1 -lt $f.Shots.Count) { $f.Shots[$k + 1].At } else { $f.Now }
    if ($s.Page -lt 90) { $gone += $till - $s.At }
    if ($s.Black -gt 5 -or $s.Bar -gt 50) { $black += $till - $s.At }
    Write-Host ('  {0,7:n0} мс: {5}, страница {1}%, чёрное {2}%, другое {3}%, панель чёрная {4}%' -f ($s.At - $from), $s.Page, $s.Black, $s.Other, $s.Bar, $s.Color)
    $s.Pic.Save("$Out\$name-$k.png")
  }
  $last = $f.Shots[$f.Shots.Count - 1]
  $new = if ($last.Color -ne $f.Shots[0].Color) { $last.At - $from } else { -1 }
  Write-Host ('{0}: без страницы {1:n0} мс, чёрное {2:n0} мс, новая через {3:n0} мс, кадров {4}' -f $name, $gone, $black, $new, $f.Frames)
  [pscustomobject]@{ Name = $name; Gone = $gone; Black = $black; New = $new }
}
try {
  Start-Sleep 15
  foreach ($n in 2..8) {
    # Соседние — разных сайтов: у каждого свой процесс.
    $where = if ($n % 2) { '127.0.0.1' } else { 'localhost' }
    Start-Process $Bin "http://${where}:8001/$n.html" -Wait
    Start-Sleep 2
  }
  Start-Sleep 4
  $r = Rect $app
  [void][W]::SetForegroundWindow($app.MainWindowHandle)
  Click ($r.L + 300) ($r.B - 60)
  $all = @()
  foreach ($k in 1..3) { $all += Film "switch-$k" { Keys '^+{TAB}' 0 } }
  foreach ($k in 1..3) { $all += Film "back-$k" { Keys '^{TAB}' 0 } }
  foreach ($k in 1..3) { $all += Film "close-$k" { Keys '^w' 0 } }
  # Клавиатура — у страницы, которая осталась: после трёх закрытий это пятая.
  Keys 'z' 1
  Need (Select-String -Path "$Out\http.log" -Pattern 'key\?5z ' -Quiet) 'клавиатура у страницы, которая осталась'
  # Подряд, как закрывают ненужное.
  $all += Film 'close-row' { foreach ($k in 1..3) { Keys '^w' 0.15 } } 2
  foreach ($a in $all) { Write-Host "::notice::$($a.Name): без страницы $([int]$a.Gone) мс, чёрное $([int]$a.Black) мс, новая через $([int]$a.New) мс" }
  $stuck = @($all | Where-Object { $_.New -lt 0 -or $_.New -gt 1000 })
  Need ($stuck.Count -eq 0) "новая страница появляется ($(($stuck | ForEach-Object { $_.Name }) -join ', '))"
  $bad = @($all | Where-Object { $_.Gone -gt 20 })
  Need ($bad.Count -eq 0) "страница не пропадает при закрытии и переключении ($(($bad | ForEach-Object { "$($_.Name) $([int]$_.Gone) мс" }) -join ', '))"
} finally {
  Stop-Process -Id $app.Id, $web.Id -Force -ErrorAction SilentlyContinue
}
if ($script:failed) { exit 1 }
