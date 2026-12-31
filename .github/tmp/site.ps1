param([string]$Exe, [string]$Out, [string]$Case)
. "$PSScriptRoot\..\windows-gui\gui.ps1"
$ff = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:159.0) Gecko/20100101 Firefox/159.0'
$env:BASTION_PROFILE = "$Out\profile"
Json "$Out\profile\settings.json" @{ onboarded = $true; check_updates = $false; discord = $false; search_suggest = $false; user_agent = 'firefox'; referer = 'off'; proxy_on = $true; proxy_mode = 'warp' }
$app = Start-Process $Exe 'https://vsthemes.org/' -PassThru
$port = $null
for ($i = 0; $i -lt 60 -and -not $port; $i++) {
  Start-Sleep 1
  $m = Get-ChildItem "$Out\profile" -Recurse -Filter *.log | Where-Object FullName -notmatch 'webview' | Select-String 'SOCKS proxy listening on 127.0.0.1:(\d+)' | Select-Object -Last 1
  if ($m) { $port = $m.Matches[0].Groups[1].Value }
}
Start-Sleep 15
Get-Content "$Out\profile\*.log" | Select-Object -Last 40
Write-Host "PORT $port"
for ($i = 0; $i -lt 6; $i++) {
  Write-Host "ip: $((curl.exe -s -m 15 --socks5-hostname 127.0.0.1:$port https://www.cloudflare.com/cdn-cgi/trace | Select-String '^(ip|warp|colo)=') -join ' ')"
  Write-Host "site: $(curl.exe -sS -m 15 -o NUL -w '%{http_code}' -A $ff --socks5-hostname 127.0.0.1:$port https://vsthemes.org/ 2>&1) / $LASTEXITCODE"
  Start-Sleep 2
}
Family $app.Id | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
exit 0
