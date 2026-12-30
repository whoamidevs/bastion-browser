# Временный замер: от Enter на новой вкладке до запроса к сайту и до первого кадра.
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\gui.ps1"
$Out = $args[0]
New-Item -ItemType Directory -Force $Out | Out-Null
[IO.File]::WriteAllText("$Out\srv.py", @'
import http.server, time, sys
sys.stdout.reconfigure(line_buffering=True)
class H(http.server.BaseHTTPRequestHandler):
    def do_GET(s):
        sys.stdout.write('%d %s\n' % (time.time()*1000, s.path))
        b = b"<!doctype html><html lang=ru><title>t</title><body style='background:#0f0'>x<script>requestAnimationFrame(()=>requestAnimationFrame(()=>fetch('/seen'+location.pathname)))</script>" if s.path.startswith('/p') else b''
        s.send_response(200); s.send_header('content-type','text/html'); s.send_header('content-length',str(len(b))); s.end_headers(); s.wfile.write(b)
    def log_message(s,*a): pass
http.server.ThreadingHTTPServer(('127.0.0.1',8002),H).serve_forever()
'@)
$web = Start-Process python "-u `"$Out\srv.py`"" -PassThru -RedirectStandardOutput "$Out\srv.log"
Start-Sleep 2
$builds = $args | Select-Object -Skip 1 | ForEach-Object { $n, $p = $_ -split '=', 2; @{ name = $n; exe = $p } }
$sent = @{}
$n = 0
foreach ($round in 0..1) {
  foreach ($b in $builds) {
    $dir = "$Out\$($b.name)"
    if ($round -eq 0) { Json "$dir\settings.json" @{ onboarded = $true; check_updates = $false; adblock_updates = $false; usage_stats = $false; crash_reports = $false; search_suggest = $false; live_tabs = 3 } }
    $env:BASTION_PROFILE = $dir
    $app = Start-Process $b.exe -PassThru
    Start-Sleep 9
    $r = Rect $app
    [void][W]::SetForegroundWindow($app.MainWindowHandle)
    Click ($r.L + 300) ($r.B - 60) 0.5
    foreach ($i in 0..7) {
      $n++
      Keys '^t' 0.8
      foreach ($c in "127.0.0.1:8002/p$n".ToCharArray()) { Keys "$c" 0.05 }
      $sent["/p$n"] = @{ b = $b.name; at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }
      Keys '{ENTER}' 1.6
    }
    if ($round -eq 0) { [void](Shot $r "$Out\$($b.name).png") }
    Stop-Process -Id $app.Id -Force
    Start-Sleep 2
  }
}
Stop-Process -Id $web.Id -Force
$rows = Get-Content "$Out\srv.log" | ForEach-Object { $t, $p = $_ -split ' '; if ($p -match '^(/seen)?(/p\d+)$' -and $sent[$Matches[2]]) { [pscustomobject]@{ b = $sent[$Matches[2]].b; k = $(if ($Matches[1]) { 'кадр' } else { 'запрос' }); ms = [long]$t - $sent[$Matches[2]].at } } }
$rows | Group-Object b, k | ForEach-Object { $m = @($_.Group.ms | Sort-Object); Write-Host "$($_.Name): медиана $($m[[int](($m.Count-1)/2)]), n=$($m.Count): $($m -join ' ')" }
