# Удаление cookie одного сайта на Windows: кнопкой в окошке замка (обычное окно и
# инкогнито) и в «Настройки → Данные → Cookie сайта». Какие cookie браузер шлёт сайту,
# видно в журнале сервера (.github/linux-gui/cookies.py).
# cookies.ps1 <bastion.exe> <папка для снимков>
param([Parameter(Mandatory)][string]$Exe, [Parameter(Mandatory)][string]$Out)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\gui.ps1"
New-Item -ItemType Directory -Force $Out | Out-Null
$log = "$Out\http.log"
$web = Start-Process python "-u `"$PSScriptRoot\..\linux-gui\cookies.py`" 8012" -PassThru -RedirectStandardOutput $log -RedirectStandardError "$log.err"
Start-Sleep 2
$shop = 'http://shop.localhost:8012'; $other = 'http://other.test.localhost:8012'
$all = '[deep hidden lasting plain wide]'
# С какими cookie страница открылась в последний раз.
function Last($page) { "$(Get-Content $log | Where-Object { $_ -like "$page *" } | Select-Object -Last 1)".Substring($page.Length + 1) }
function Open($url) { & $Exe $url; Start-Sleep 4 }
function Go($url) { Keys '^l' 0.5; Keys ($url -replace '([+^%~(){}])', '{$1}') 0.5; Keys '{ENTER}' 4 }
# Окошко щита прижато к его правому краю, кнопка в нём — над нижней строкой. Место щита —
# от правого края окна; у окна инкогнито справа ещё и подпись «Инкогнито».
function Delete($r, $shield, $name) {
  Click ($r.Rt - $shield) ($r.T + 28) 2
  [void](Shot $r "$Out\$name-1.png")
  Click ($r.Rt - $shield - 130) ($r.T + 246) 1
  [void](Shot $r "$Out\$name-2.png")
  Click ($r.Rt - $shield - 130) ($r.T + 246) 4
  [void](Shot $r "$Out\$name-3.png")
}
Json "$Out\profile\settings.json" @{ onboarded = $true; check_updates = $false; adblock_updates = $false; discord = $false; search_suggest = $false; start_maximized = $true }
$env:BASTION_PROFILE = "$Out\profile"
$app = Start-Process $Exe "$other/login" -PassThru
try {
  Start-Sleep 15
  Open "$shop/login"; Open "$shop/deep"
  $r = Rect $app
  [void][W]::SetForegroundWindow($app.MainWindowHandle)
  Need ((Last 'shop.localhost/deep') -eq $all) "сайт поставил cookie ($(Last 'shop.localhost/deep'))"
  Click ($r.L + 500) ($r.B - 100)
  Delete $r 400 'shield'
  Need ((Last 'shop.localhost/deep') -eq '[]') "кнопка удалила все cookie сайта и обновила страницу ($(Last 'shop.localhost/deep'))"
  Open "$other/deep"
  Need ((Last 'other.test.localhost/deep') -eq $all) "cookie другого сайта на месте ($(Last 'other.test.localhost/deep'))"

  # Настройки: сайт берём из открытых вкладок.
  Open "$shop/login"; Open "$shop/deep"
  Need ((Last 'shop.localhost/deep') -eq $all) 'сайт снова поставил cookie'
  Click ($r.L + 500) ($r.B - 100)
  Keys '^,' 3
  [void](Shot $r "$Out\settings-1.png")

  # Инкогнито: свои cookie; обычные при этом остаются.
  Open "$shop/deep"
  Click ($r.L + 500) ($r.B - 100)
  Keys '^+n' 5
  Go "$shop/login"; Go "$shop/deep"
  [void](Shot $r "$Out\incognito-1.png")
} finally {
  Family $app.Id | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Stop-Process -Id $web.Id -Force -ErrorAction SilentlyContinue
  Get-Content $log
}
Passed
if ($script:failed) { exit 1 }
