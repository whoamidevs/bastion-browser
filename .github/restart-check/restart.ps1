# Временно: возвращается ли активная вкладка после перезапуска. restart.ps1 <exe> <папка> <раз>
param([string]$Exe, [string]$Out, [int]$Times)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\..\windows-gui\gui.ps1"
New-Item -ItemType Directory -Force "$Out\www" | Out-Null
Copy-Item "$PSScriptRoot\..\windows-gui\*.html" "$Out\www"
$site = 'http://news.localhost:8000'
Json "$Out\profile\settings.json" @{ onboarded = $true; check_updates = $false; adblock_updates = $false; discord = $false; start_maximized = $true }
$env:BASTION_PROFILE = "$Out\profile"
$web = Serve "$Out\www" 8000 "$Out\http.log"
$app = Start-Process $Exe "$site/nobg.html" -PassThru
Start-Sleep 14
& $Exe "$site/dark.html"; Start-Sleep 2
& $Exe "$site/quick.html"; Start-Sleep 4
$res = @()
for ($i = 1; $i -le $Times; $i++) {
  [void]$app.CloseMainWindow()
  $closed = $app.WaitForExit(15000)
  Start-Sleep 3
  $app = Start-Process $Exe -PassThru
  $t = [Diagnostics.Stopwatch]::StartNew(); $at = 0
  while ($t.Elapsed.TotalSeconds -lt 30) {
    Start-Sleep -Milliseconds 500
    $r = Rect $app
    if ($r.Rt - $r.L -lt 700 -or $r.B - $r.T -lt 600) { continue }
    $b = Shot $r "$Out\last.png"
    $p = Share $b 'ff00ff' 0.3 0.6 250 500; $b.Dispose()
    if ($p -gt 0.95) { $at = [Math]::Round($t.Elapsed.TotalSeconds, 1); break }
  }
  if (-not $at) { Copy-Item "$Out\last.png" "$Out\stuck-$i.png" }
  $res += if ($at) { "$at" } else { 'НЕТ' }
  if (-not $closed) { $res += '(не закрылся сам)' }
}
Stop-Process -Id $app.Id, $web.Id -Force -ErrorAction SilentlyContinue
Write-Host "::notice::RESULT $($res -join ' ')"
