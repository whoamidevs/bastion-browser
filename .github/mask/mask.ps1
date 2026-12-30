# Чем Bastion отличается от Edge на том же движке: слепок (mask.js) в обоих и разница.
# mask.ps1 <bastion.exe> <папка для итогов>
param([Parameter(Mandatory)][string]$Exe, [Parameter(Mandatory)][string]$Out)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\..\windows-gui\gui.ps1"
New-Item -ItemType Directory -Force $Out | Out-Null
$web = Start-Process python "-u `"$PSScriptRoot\server.py`" 8097 `"$Out`"" -PassThru
Start-Sleep 2
function Mask($name, $file, $arguments) {
  $app = Start-Process $file $arguments -PassThru
  try {
    for ($i = 0; $i -lt 90 -and -not (Test-Path "$Out\$name.json"); $i++) { Start-Sleep 1 }
    Start-Sleep 1
    [void](Shot (Rect $app) "$Out\$name.png")
  } catch { Write-Host "снимок ${name}: $_" } finally {
    Family $app.Id | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    Get-Process msedge -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
    Start-Sleep 2
  }
  Need (Test-Path "$Out\$name.json") "$name прислал слепок"
}
function Bastion($name, $extra) {
  Json "$Out\p-$name\settings.json" (@{ onboarded = $true; check_updates = $false; adblock_updates = $false; discord = $false; start_maximized = $true } + $extra)
  $env:BASTION_PROFILE = "$Out\p-$name"
  Mask $name $Exe "http://localhost:8097/index.html?$name"
}
try {
  $edge = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
  Mask 'edge' $edge "--user-data-dir=`"$Out\p-edge`" --no-first-run --no-default-browser-check --start-maximized http://localhost:8097/index.html?edge"
  Bastion 'off' @{ shield = $false }
  Bastion 'base' @{}
  Bastion 'max' @{ shield_timezone = 'UTC'; shield_canvas = 'noise'; shield_audio = 'noise'; shield_device = 'common'; shield_fonts = $true; shield_beacons = $true; shield_webrtc = $true; shield_stay = $true; shield_replay = $true; shield_voices = $true }
  # Рекламные API: какими флагами движок их убирает.
  $key = 'HKLM:\SOFTWARE\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments'
  New-Item -Force $key | Out-Null
  $ads = 'BrowsingTopics,BrowsingTopicsDocumentAPI,Fledge,AdInterestGroupAPI,FencedFrames,SharedStorageAPI,AttributionReporting,ConversionMeasurement,PrivateAggregationApi,InterestGroupStorage,PrivacySandboxAdsAPIsOverride'
  Set-ItemProperty $key (Split-Path $Exe -Leaf) "--disable-features=msPdfOOUI,msSmartScreenProtection,AudioServiceOutOfProcess,$ads"
  Bastion 'features' @{ shield = $false }
  Set-ItemProperty $key (Split-Path $Exe -Leaf) "--disable-blink-features=$ads"
  Bastion 'blink' @{ shield = $false }
  foreach ($n in 'off', 'base', 'max', 'features', 'blink') {
    if (Test-Path "$Out\$n.json") { node "$PSScriptRoot\diff.js" "$Out\edge.json" "$Out\$n.json" | Out-File -Encoding utf8 "$Out\edge-$n.txt"; Write-Host "$n : $(Get-Content "$Out\edge-$n.txt" -Tail 1)" }
  }
} finally { Stop-Process -Id $web.Id -Force -ErrorAction SilentlyContinue }
Passed
if ($script:failed) { exit 1 }
