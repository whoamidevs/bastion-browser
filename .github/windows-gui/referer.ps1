# «Referer: не отправлять» на Windows: чужой сайт его не получает, а свой получает — иначе
# сайты вроде vsthemes.org рвут скачивание. Сайт — .github/linux-gui/referer.py.
# referer.ps1 <bastion.exe> <папка для снимков>
param([Parameter(Mandatory)][string]$Exe, [Parameter(Mandatory)][string]$Out)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\gui.ps1"
New-Item -ItemType Directory -Force $Out | Out-Null
$log = "$Out\http.log"
$web = Start-Process python "-u `"$PSScriptRoot\..\linux-gui\referer.py`" 8013" -PassThru -RedirectStandardOutput $log -RedirectStandardError "$log.err"
$env:BASTION_PROFILE = "$Out\profile"
Json "$Out\profile\settings.json" @{ onboarded = $true; check_updates = $false; adblock_updates = $false; discord = $false; search_suggest = $false; user_agent = 'firefox'; referer = 'off' }
function Seen($text) { [bool](Get-Content $log | Where-Object { $_ -like $text }) }
try {
  Start-Sleep 2
  $app = Start-Process $Exe 'http://shop.localhost:8013/' -PassThru -RedirectStandardError "$Out\app.log" -RedirectStandardOutput "$Out\app.out"
  for ($i = 0; $i -lt 60 -and -not (Seen '/theme.zip*'); $i++) { Start-Sleep 1 }
  Start-Sleep 3
  $r = Rect $app
  [void][W]::SetForegroundWindow($app.MainWindowHandle)
  Click ([int](($r.L + $r.Rt) / 2)) ([int](($r.T + $r.B) / 2)) 5
  [void](Shot (Rect $app) "$Out\referer.png")
  Need (Seen '/theme.zip http://shop.localhost:8013/theme |*') 'скачивание со своего сайта: Referer на месте'
  Need (Seen '/own.png http://shop.localhost:8013/*') 'поддомену: Referer на месте'
  Need (Seen '/alien.png - |*') 'чужому сайту Referer не ушёл'
  Need (Seen '/tell?from=http%3A%2F%2Fshop.localhost%3A8013%2F http*') 'document.referrer своего сайта на месте'
  Need (Test-Path "$HOME\Downloads\theme.zip") 'файл скачался'
  Need (Seen '/tab.zip http://shop.localhost:8013/theme | *Firefox/*') 'скачивание в новой вкладке: Referer и User-Agent на месте'
} finally {
  if ($app) { Family $app.Id | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue } }
  Stop-Process -Id $web.Id -Force -ErrorAction SilentlyContinue
  Get-Content $log, "$Out\app.log"
}
Passed
if ($script:failed) { exit 1 }
