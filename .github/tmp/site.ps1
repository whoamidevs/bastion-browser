param([string]$Exe, [string]$Out, [string]$Case)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\..\windows-gui\gui.ps1"
New-Item -ItemType Directory -Force $Out | Out-Null
$url = 'https://vsthemes.org/'
$ff = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:159.0) Gecko/20100101 Firefox/159.0'
Write-Host "curl ff: $(curl.exe -s -m 15 -o NUL -w '%{http_code}' -A $ff $url) / $LASTEXITCODE"
Write-Host "curl bare: $(curl.exe -s -m 15 -o NUL -w '%{http_code}' $url) / $LASTEXITCODE"
$net = "$Out\$Case.json"
$key = 'HKLM:\SOFTWARE\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments'
New-Item -Force $key | Out-Null
Set-ItemProperty $key 'bastion.exe' "--log-net-log=$net --net-log-capture-mode=IncludeSensitive"
if ($Case -eq 'edge') {
  $app = Start-Process 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe' "--no-first-run --user-data-dir=$Out\edgeprof --log-net-log=$net --net-log-capture-mode=IncludeSensitive $url" -PassThru
} else {
  $s = @{ onboarded = $true; check_updates = $false; discord = $false; search_suggest = $false }
  if ($Case -ne 'default') { $s += @{ user_agent = 'firefox'; referer = 'off'; adblock_sites = @('vsthemes.org'); shield = $true; shield_canvas = 'noise'; shield_audio = 'noise'; shield_device = 'common'; shield_cookies = $true; shield_edge = $true; shield_traits = $true; shield_origin = $true; shield_window = 'hide'; shield_gpc = $true; shield_telemetry = $true } }
  if ($Case -eq 'warp') { $s += @{ proxy_on = $true; proxy_mode = 'warp' } }
  $env:BASTION_PROFILE = "$Out\profile"
  Json "$Out\profile\settings.json" $s
  $app = Start-Process $Exe $url -PassThru -RedirectStandardError "$Out\app.log" -RedirectStandardOutput "$Out\app.out"
}
Start-Sleep $(if ($Case -eq 'warp') { 50 } else { 30 })
$b = [System.Windows.Forms.SystemInformation]::VirtualScreen
$r = [W+R]::new(); $r.Rt = $b.Width; $r.B = $b.Height
[void](Shot $r "$Out\$Case.png")
Family $app.Id | ForEach-Object { try { (Get-Process -Id $_.ProcessId).CloseMainWindow() | Out-Null } catch {} }
Start-Sleep 5
Get-Process bastion, msedge -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
if (Test-Path "$Out\app.log") { Get-Content "$Out\app.log" | Select-Object -Last 40 }
python "$PSScriptRoot\net.py" $net
