# Удаление cookie одного сайта на Windows: кнопкой в окошке щита (обычное окно и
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
  $x = $r.Rt - $shield - 270; $y = $r.T + 246
  Click ($r.Rt - $shield) ($r.T + 28) 2
  $shots = @(Shot $r "$Out\$name-1.png")
  Click $x $y 1; $shots += Shot $r "$Out\$name-2.png"
  Click $x $y 1; $shots += Shot $r "$Out\$name-3.png"
  Start-Sleep 3
  # Кнопка: серая, после первого щелчка — красная, после второго окошка нет.
  "${name}: $(($shots | ForEach-Object { $_.GetPixel($x - $r.L, $y - $r.T).Name }) -join ', ')" | Write-Host
}
Json "$Out\profile\settings.json" @{ onboarded = $true; check_updates = $false; adblock_updates = $false; discord = $false; search_suggest = $false; start_maximized = $true }
$env:BASTION_PROFILE = "$Out\profile"
$app = Start-Process $Exe "$other/login" -PassThru -RedirectStandardError "$Out\app.log" -RedirectStandardOutput "$Out\app.out"
try {
  Start-Sleep 15
  Open "$shop/login"; Open "$shop/deep"
  $r = Rect $app
  Write-Host "окно $($r.L),$($r.T) $($r.Rt),$($r.B)"
  [void][W]::SetForegroundWindow($app.MainWindowHandle)
  Need ((Last 'shop.localhost/deep') -eq $all) "сайт поставил cookie ($(Last 'shop.localhost/deep'))"
  Click ($r.L + 500) ($r.B - 100)
  Delete $r 404 'shield'
  Need ((Last 'shop.localhost/deep') -eq '[]') "кнопка удалила все cookie сайта и обновила страницу ($(Last 'shop.localhost/deep'))"
  Open "$other/deep"
  Need ((Last 'other.test.localhost/deep') -eq $all) "cookie другого сайта на месте ($(Last 'other.test.localhost/deep'))"

  # Настройки: сайт берём из открытых вкладок.
  Open "$shop/login"; Open "$shop/deep"
  Need ((Last 'shop.localhost/deep') -eq $all) 'сайт снова поставил cookie'
  Click ($r.L + 500) ($r.B - 100)
  Keys '^,' 3
  Click ($r.L + 138) ($r.T + 128) 1
  Keys 'cookie cookies' 2
  Click ($r.Rt - 119) ($r.T + 234) 2
  Keys 'shop.localhost' 1
  [void](Shot $r "$Out\settings-1.png")
  # «Удалить» — третья после поля, «Да» — после двух открытых сайтов.
  Keys '{TAB}{TAB}{TAB}{ENTER}' 1
  [void](Shot $r "$Out\settings-2.png")
  Keys '{TAB}{TAB}{TAB}{ENTER}' 3
  [void](Shot $r "$Out\settings-3.png")
  Open "$shop/deep"
  Need ((Last 'shop.localhost/deep') -eq '[]') "в настройках cookie сайта удалены ($(Last 'shop.localhost/deep'))"

  # Инкогнито: свои cookie; обычные при этом остаются.
  Open "$shop/login"
  Click ($r.L + 500) ($r.B - 100)
  Keys '^+n' 5
  Go "$shop/login"; Go "$shop/deep"
  Need ((Last 'shop.localhost/deep') -eq $all) "сайт поставил cookie и в инкогнито ($(Last 'shop.localhost/deep'))"
  Delete $r 388 'incognito'
  Need ((Last 'shop.localhost/deep') -eq '[]') "в инкогнито cookie удалены ($(Last 'shop.localhost/deep'))"
  Keys '^+w' 3
  Open "$shop/deep"
  Need ((Last 'shop.localhost/deep') -eq $all) "в обычном окне cookie остались ($(Last 'shop.localhost/deep'))"
} finally {
  Family $app.Id | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Stop-Process -Id $web.Id -Force -ErrorAction SilentlyContinue
  Get-Content $log, "$Out\app.log"
}
Passed
if ($script:failed) { exit 1 }
