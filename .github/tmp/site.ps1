param([string]$Exe, [string]$Out, [string]$Case)
. "$PSScriptRoot\..\windows-gui\gui.ps1"
$ErrorActionPreference = 'Continue'
$url = 'https://vsthemes.org/'
$net = "$Out\net.json"
# Те же условия, что в referer.ps1: User-Agent Firefox и Referer «Не отправлять», либо всё по умолчанию.
$s = @{ onboarded = $true; check_updates = $false; discord = $false }
if ($Case -like 'firefox*') { $s.user_agent = 'firefox'; $s.referer = 'off' }
if ($Case -like '*tor') { $s.tor = $true; $s.tor_mode = 'direct' }
$env:BASTION_PROFILE = "$Out\profile"
Json "$Out\profile\settings.json" $s
if ($Case -notlike '*tor') {
  $key = 'HKLM:\SOFTWARE\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments'
  New-Item -Force $key | Out-Null
  Set-ItemProperty $key 'bastion.exe' "--log-net-log=$net --net-log-capture-mode=IncludeSensitive"
}
$app = Start-Process $Exe $url -PassThru
Start-Sleep $(if ($Case -like '*tor') { 75 } else { 20 })
for ($i = 0; $i -lt 3; $i++) {
  Write-Host "TITLE $i $((Get-Process -Id $app.Id).MainWindowTitle)"
  & $Exe "${url}wallpapers/"
  Start-Sleep 14
}
Write-Host "TITLE end $((Get-Process -Id $app.Id).MainWindowTitle)"
[void](Get-Process -Id $app.Id).CloseMainWindow(); Start-Sleep 6
Get-ChildItem "$Out\profile\session.json" -ErrorAction SilentlyContinue | ForEach-Object { Write-Host "SESSION $(Get-Content $_ -Raw)" }
Family $app.Id | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
if (Test-Path $net) { python "$PSScriptRoot\net.py" $net }
exit 0
