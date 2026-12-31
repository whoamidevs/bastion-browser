# Скачивание с сайтов со строгой защитой (как vsthemes.org) на Windows: в новой вкладке, из
# формы, фрейма и воркера Bastion называется одним и тем же браузером, своему сайту Referer
# остаётся, а чужому с «Не отправлять» не уходит. Сайт — .github/linux-gui/referer.py.
# referer.ps1 <bastion.exe> <папка для снимков>
param([Parameter(Mandatory)][string]$Exe, [Parameter(Mandatory)][string]$Out, [string[]]$Agents = @('firefox', 'default', 'chrome'))
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\gui.ps1"
function Seen($text) { [bool](Get-Content $log | Where-Object { $_ -like $text }) }
foreach ($agent in $Agents) {
  $dir = "$Out\$agent"
  New-Item -ItemType Directory -Force $dir | Out-Null
  $log = "$dir\http.log"
  Remove-Item "$HOME\Downloads\*.zip" -ErrorAction SilentlyContinue
  $referer = if ($agent -eq 'default') { 'default' } else { 'off' }
  $web = Start-Process python "-u `"$PSScriptRoot\..\linux-gui\referer.py`" 8013" -PassThru -RedirectStandardOutput $log -RedirectStandardError "$log.err"
  $env:BASTION_PROFILE = "$dir\profile"
  Json "$dir\profile\settings.json" @{ onboarded = $true; check_updates = $false; adblock_updates = $false; discord = $false; search_suggest = $false; shield_help = $false; user_agent = $agent; referer = $referer }
  try {
    Start-Sleep 2
    $app = Start-Process $Exe 'http://shop.localhost:8013/' -PassThru -RedirectStandardError "$dir\app.log" -RedirectStandardOutput "$dir\app.out"
    for ($i = 0; $i -lt 60 -and -not (Seen '/theme.zip*'); $i++) { Start-Sleep 1 }
    Start-Sleep 3
    $r = Rect $app
    [void][W]::SetForegroundWindow($app.MainWindowHandle)
    foreach ($way in 'link', 'noref', 'open', 'blank', 'form') {
      & $Exe "http://shop.localhost:8013/theme?$way"
      Start-Sleep 3
      Click ([int](($r.L + $r.Rt) / 2)) ([int](($r.T + $r.B) / 2)) 3
      [void](Shot $r "$dir\$way.png")
    }
    foreach ($file in 'theme', 'link', 'noref', 'open', 'blank', 'form') {
      Need (Seen "/$file.zip http://shop.localhost:8013/* | same |*") "$agent, ${file}: тот же браузер, Referer на месте"
      Need (Test-Path "$HOME\Downloads\$file.zip") "$agent, ${file}: файл скачался"
    }
    Need (Seen '/form.zip * | key=42 | *') "${agent}: форма ушла с содержимым"
    Need (Seen '/frame * | same |*') "${agent}: фрейм — тот же браузер"
    # Подсказок Sec-CH-UA воркеры не шлют и в самом Chromium, поэтому сверяем User-Agent.
    $names = @{}
    foreach ($line in Get-Content $log) { $names[($line -split '[ ?]')[0]] = ($line -split ' \| ')[3] }
    Need ($names['/worker'] -and $names['/worker'] -eq $names['/theme']) "${agent}: воркер — тот же браузер"
    if ($referer -eq 'off') { Need (Seen '/alien.png - |*') "${agent}: чужому сайту Referer не ушёл" }
    Need (-not (Seen '*WebView2*')) "${agent}: WebView2 нигде не назван"
  } finally {
    if ($app) { Family $app.Id | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue } }
    Stop-Process -Id $web.Id -Force -ErrorAction SilentlyContinue
    Write-Host "--- $agent"
    Get-Content $log
    Start-Sleep 2
  }
}
Passed
if ($script:failed) { exit 1 }
