# Подсказка «Сайт не работает», ровный размер страницы и «Забывать сайт после закрытия» на
# Windows. Сайты — .github/linux-gui/trouble.py, что они отдали, видно в их журнале.
# trouble.ps1 <bastion.exe> <папка для снимков>
param([Parameter(Mandatory)][string]$Exe, [Parameter(Mandatory)][string]$Out)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\gui.ps1"
New-Item -ItemType Directory -Force $Out | Out-Null
$log = "$Out\http.log"
$web = Start-Process python "-u `"$PSScriptRoot\..\linux-gui\trouble.py`" 8012" -PassThru -RedirectStandardOutput $log -RedirectStandardError "$log.err"
Start-Sleep 2
$settings = "$Out\profile\settings.json"
$env:BASTION_PROFILE = "$Out\profile"
function Open($site) { & $Exe "http://$site.localhost:8012/"; Start-Sleep 3 }
function Seen($text) { [bool](Get-Content $log | Where-Object { $_ -like $text }) }
# Что страница рассказала о себе в последний раз.
function Tell($site) { "$(Get-Content $log | Where-Object { $_ -like "$site /tell*" } | Select-Object -Last 1)" }
function Begin($extra) {
  Json $settings (@{ onboarded = $true; check_updates = $false; adblock_updates = $false; discord = $false; search_suggest = $false; start_maximized = $true } + $extra)
  $script:app = Start-Process $Exe 'http://good.localhost:8012/' -PassThru -RedirectStandardError "$Out\app.log" -RedirectStandardOutput "$Out\app.out"
  Start-Sleep 15
  $script:r = Rect $script:app
  [void][W]::SetForegroundWindow($script:app.MainWindowHandle)
}
function End {
  Family $script:app.Id | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Start-Sleep 2
}
# Окошко прижато к правому краю адресной строки: точку считаем от правого края окна.
function Tip($x, $y, $name, $wait = 6) {
  Click ($r.Rt - $x) ($r.T + $y) $wait
  [void](Shot $r "$Out\$name.png")
}
try {
  Begin @{}
  $plain = (Shot $r "$Out\good.png").GetPixel($r.Rt - $r.L - 456, 140).Name
  Open 'blank'
  Need (-not (Seen 'blank /ad_header.js')) 'скрипт остановлен'
  Start-Sleep 11
  $tip = (Shot $r "$Out\blank.png").GetPixel($r.Rt - $r.L - 456, 140).Name
  Need ($tip -ne $plain) "пустая страница: окошко есть, на обычной его нет ($tip, $plain)"
  Tip 456 140 'fixed'
  Need (Seen 'blank /ad_header.js') 'открылась без блокировщика'
  Tip 336 120 'kept' 2
  Need ((Get-Content $settings -Raw) -match 'blank\.localhost') 'сайт в исключениях блокировщика'
  Open 'refused'; Start-Sleep 11
  [void](Shot $r "$Out\refused.png")
  Open 'down'; Start-Sleep 11
  [void](Shot $r "$Out\down.png")
  # Окошко щита: «Что сайт видит обо мне».
  Open 'good'
  Tip 404 28 'card' 2
  Tip 674 246 'face' 3
  End

  Begin @{ shield_window = 'even'; shield_trail = 'day'; shield_forget = $true; shield_remember = @('keep.localhost') }
  Open 'cookie'; Open 'keep'
  [void](Shot $r "$Out\even.png")
  $size = (Tell 'cookie') -replace '.*size=(\d+)x(\d+).*', '$1 $2' -split ' '
  Need ($size.Count -eq 2 -and [int]$size[0] % 200 -eq 0 -and [int]$size[1] % 100 -eq 0) "ровный размер: $size"
  foreach ($n in 1, 2) { Click ($r.L + 500) ($r.T + 400) 1; Keys '^w' 1 }
  [void](Shot $r "$Out\closed.png")
  Start-Sleep 32
  Open 'cookie'; Open 'keep'
  Write-Host (Tell 'cookie'); Write-Host (Tell 'keep')
  Need ((Tell 'cookie') -like '*cookie=&store=&*') 'закрытый сайт забыт'
  Need ((Tell 'keep') -like '*me%3D1*store=1*') 'сайт из «Не забывать» помнит'
  Need (@(Get-Content $log | Where-Object { $_ -like 'cookie /tell*' }).Count -eq 2) 'сайт открывали два раза'
  End

  # Скачивание — не «сайт не открылся». Прокси нужен, чтобы подсказке было что предложить:
  # одно «Повторить» она не показывает. Сайты *.localhost движок открывает мимо него.
  Remove-Item "$HOME\Downloads\setup*.zip" -ErrorAction SilentlyContinue
  Begin @{ proxy_on = $true; proxy_mode = 'custom'; proxy_custom = 'http://127.0.0.1:8012' }
  Open 'file'; Start-Sleep 5
  $page = Share (Shot $r "$Out\file.png") '00c878' 0.4 0.55 100 180
  Need (Test-Path "$HOME\Downloads\setup.zip") 'файл скачался'
  Need ($page -gt 0.95) "при скачивании подсказки нет ($page)"
  & $Exe 'http://gone.localhost:8019/'; Start-Sleep 8
  # А настоящий сбой подсказка замечает. Фон страницы ошибки ровный: берём его сбоку.
  $b = Shot $r "$Out\gone.png"
  $back = '{0:x6}' -f ($b.GetPixel($b.Width - 60, 300).ToArgb() -band 0xffffff)
  $page = Share $b $back 0.4 0.55 100 180
  # Кнопки подсказки почти цвета фона, поэтому не ноль: без неё ровно 1.
  Need ($page -lt 0.8) "сайт не отвечает: подсказка есть ($page)"
} finally {
  End
  Stop-Process -Id $web.Id -Force -ErrorAction SilentlyContinue
  Get-Content $log, "$Out\profile\bastion.log"
}
Passed
if ($script:failed) { exit 1 }
