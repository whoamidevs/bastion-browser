# «Настройки → Данные → Cookie → Входы из Firefox» на настоящем Bastion: сайт получает
# cookie из пробного профиля Firefox, а просроченные и из контейнеров — нет.
# firefox.ps1 <папка для снимков>. Нужна отладочная сборка: у неё есть BASTION_UI_HASH.
param([Parameter(Mandatory)][string]$Out)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\gui.ps1"
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
New-Item -ItemType Directory -Force $Out | Out-Null
$exe = (Resolve-Path target\debug\bastion.exe).Path
$firefox = "$env:APPDATA\Mozilla\Firefox"
# На машине GitHub профиль иногда уже есть (Firefox из её образа): убираем его в сторону. На своём ПК не трогаем.
if ($env:GITHUB_ACTIONS -and (Test-Path $firefox)) { Move-Item $firefox "$firefox.image" }
if (Test-Path $firefox) { throw "Здесь уже есть профиль Firefox: $firefox" }
python "$PSScriptRoot\firefox.py" profile $firefox
Json "$Out\profile\settings.json" @{ onboarded = $true; check_updates = $false; adblock_updates = $false; start_maximized = $true }
$env:BASTION_PROFILE = "$Out\profile"
$env:BASTION_UI_HASH = 'settings:data'
$log = "$Out\cookies.log"
$web = Start-Process python "`"$PSScriptRoot\firefox.py`" serve 8000 `"$log`"" -PassThru

# Последняя кнопка с таким именем: выше неё — перенос закладок и истории.
function Press($app, $name) {
  $app.Refresh()
  $as = [System.Windows.Automation.AutomationElement]
  $what = [System.Windows.Automation.AndCondition]::new(
    [System.Windows.Automation.PropertyCondition]::new($as::NameProperty, $name),
    [System.Windows.Automation.PropertyCondition]::new($as::ControlTypeProperty, [System.Windows.Automation.ControlType]::Button))
  for ($i = 0; $i -lt 15; $i++) {
    $found = $as::FromHandle($app.MainWindowHandle).FindAll('Descendants', $what)
    if ($found.Count) {
      $found[$found.Count - 1].GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
      return $found.Count
    }
    Start-Sleep 1
  }
  0
}

$app = Start-Process $exe -PassThru
try {
  Start-Sleep 15
  $r = Rect $app
  [void](Shot $r "$Out\1-settings.png")
  # Кнопок закладок столько, сколько браузеров на машине; ещё одна — входы из Firefox.
  $n = Press $app 'Перенести'; Need ($n -ge 2) "есть перенос закладок и перенос входов (кнопок: $n)"
  Start-Sleep 1
  [void](Shot $r "$Out\2-ask.png")
  $ask = Press $app 'Перенести'; Need ($ask -eq $n + 1) "Bastion сначала переспрашивает (кнопок: $ask)"
  Start-Sleep 10
  [void](Shot $r "$Out\3-done.png")
  $texts = [System.Windows.Automation.AutomationElement]::FromHandle($app.MainWindowHandle).FindAll('Descendants',
    [System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Text))
  $done = "$($texts | ForEach-Object { $_.Current.Name } | Where-Object { $_ -like 'Готово: из Firefox*' } | Select-Object -First 1)"
  Need ($done -like '*3002 из 3002, сайтов: 601.*') "перенесено всё ($done)"
  & $exe 'http://news.localhost:8000/check'
  Start-Sleep 6
  $line = "$(Get-Content $log | Where-Object { $_ -like '/check *' } | Select-Object -Last 1)"
  Need ($line -match 'sid=firefox' -and $line -match 'plain=ok') "сайт получил вход из Firefox ($line)"
  Need ($line -and $line -notmatch 'expired|container') 'просроченные и из контейнеров не перенесены'
  Need (-not (Test-Path "$Out\profile\import-firefox.tmp")) 'копия базы удалена'
} finally {
  Stop-Process -Id $app.Id, $web.Id -Force -ErrorAction SilentlyContinue
}
Passed
# В отладочной сборке журнал идёт в консоль, файла может не быть.
Get-Content "$Out\profile\bastion.log" -Tail 20 -ErrorAction SilentlyContinue
Remove-Item "$Out\profile" -Recurse -Force -ErrorAction SilentlyContinue
if ($script:failed) { exit 1 }
