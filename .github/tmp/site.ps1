param([string]$Exe, [string]$Out, [string]$Case)
. "$PSScriptRoot\..\windows-gui\gui.ps1"
$ErrorActionPreference = 'Continue'
$env:BASTION_PROFILE = "$Out\profile"
Json "$Out\profile\settings.json" @{ onboarded = $true; check_updates = $false; discord = $false; tor = $true; tor_mode = 'direct' }
$app = Start-Process $Exe 'https://example.com/' -PassThru
Start-Sleep 60
$ff = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:159.0) Gecko/20100101 Firefox/159.0'
Write-Host "direct: $(curl.exe -s -m 15 -o NUL -w '%{http_code}' -A $ff https://vsthemes.org/) / $LASTEXITCODE"
foreach ($t in Get-Process | Where-Object Name -like 'tor*') {
  foreach ($port in (Get-NetTCPConnection -State Listen -OwningProcess $t.Id | Select-Object -ExpandProperty LocalPort -Unique)) {
    Write-Host "$($t.Name) port $port"
    # Другие имя и пароль — другая цепочка, то есть другой выходной адрес.
    1..8 | ForEach-Object {
      $via = "socks5h://u${_}:p@127.0.0.1:$port"
      $ip = curl.exe -s -m 25 --proxy $via https://api.ipify.org
      if (-not $ip) { Write-Host "$_ no tor"; return }
      $e = curl.exe -sS -m 25 -o NUL -w '%{http_code}' -A $ff --proxy $via https://vsthemes.org/ 2>&1
      $o = curl.exe -s -m 25 -o NUL -w '%{http_code}' -A $ff --proxy $via https://www.wikipedia.org/
      Write-Host "$_ $ip vsthemes: $e | wikipedia: $o"
    }
  }
}
Family $app.Id | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
exit 0
