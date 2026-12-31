param([string]$Exe, [string]$Out, [string]$Case)
. "$PSScriptRoot\..\windows-gui\gui.ps1"
$ErrorActionPreference = 'Continue'
$ff = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:159.0) Gecko/20100101 Firefox/159.0'
$s = @{ onboarded = $true; check_updates = $false; discord = $false; tor = $true; tor_mode = 'direct' }
if ($Case -like 'firefox*') { $s.user_agent = 'firefox'; $s.referer = 'off' }
$env:BASTION_PROFILE = "$Out\profile"
Json "$Out\profile\settings.json" $s
$app = Start-Process $Exe 'https://vsthemes.org/' -PassThru
Start-Sleep 50
& $Exe 'https://api.ipify.org/'
& $Exe 'https://www.wikipedia.org/'
Start-Sleep 25
[void](Get-Process -Id $app.Id).CloseMainWindow(); Start-Sleep 5
(Get-Content "$Out\profile\session.json" -Raw | ConvertFrom-Json).tabs | ForEach-Object { Write-Host "TAB $($_.url) | $($_.title)" }
Family $app.Id | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
exit 0
