# Память на Windows: десять страниц (.github/memory-pages) во вкладках, замер через минуту
# и через семь минут покоя. Bastion и для сравнения Edge и Chrome — разом, на одной машине.
# Считаются все процессы браузера. «Своя» — частный рабочий набор, та цифра, что в
# диспетчере задач Windows; «выделено» — вместе с тем, что система выгрузила из памяти.
# memory.ps1 <bastion.exe> <папка сайта> <папка для итогов>
param([Parameter(Mandatory)][string]$Exe, [Parameter(Mandatory)][string]$Www, [Parameter(Mandatory)][string]$Out)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\gui.ps1"
New-Item -ItemType Directory -Force $Out | Out-Null
$hosts = "$env:SystemRoot\System32\drivers\etc\hosts"
# Одной записью: на десяти подряд файл иногда оказывался занят («Stream was not readable»).
Add-Content $hosts (1..10 | ForEach-Object { "127.0.0.1 p$_.bench$_.example" })
Copy-Item "$PSScriptRoot\app.html" $Www
$web = Serve $Www 8088 "$Out\http.log"
$settings = @{
  onboarded = $true; check_updates = $false; adblock_updates = $false; start_maximized = $true
  web_apps = @(@{ name = 'Статья'; url = 'http://p9.bench9.example:8088/p9.html' })
  appearance = @{ webappsLast = 'http://p9.bench9.example:8088/p9.html' }
}
Json "$Out\profile\settings.json" $settings
$env:BASTION_PROFILE = "$Out\profile"
$pf = ${env:ProgramFiles(x86)}, $env:ProgramFiles
$edge = $pf | ForEach-Object { "$_\Microsoft\Edge\Application\msedge.exe" } | Where-Object { Test-Path $_ } | Select-Object -First 1
$chrome = $pf | ForEach-Object { "$_\Google\Chrome\Application\chrome.exe" } | Where-Object { Test-Path $_ } | Select-Object -First 1
$quiet = '--no-first-run', '--no-default-browser-check'
$list = [ordered]@{ Bastion = @($Exe) }
if ($edge) { $list.Edge = @($edge, "--user-data-dir=$Out\edge") + $quiet }
if ($chrome) { $list.Chrome = @($chrome, "--user-data-dir=$Out\chrome") + $quiet }

function Measure-Browser($name, $id, $when) {
  $family = Family $id
  $perf = @{}
  Get-CimInstance Win32_PerfRawData_PerfProc_Process -Property IDProcess, WorkingSetPrivate, PrivateBytes |
    ForEach-Object { $perf[[uint32]$_.IDProcess] = $_ }
  $own = 0; $commit = 0
  foreach ($p in $family) { if ($perf[$p.ProcessId]) { $own += $perf[$p.ProcessId].WorkingSetPrivate; $commit += $perf[$p.ProcessId].PrivateBytes } }
  $kinds = ($family | Group-Object Name | ForEach-Object { "$($_.Name) $($_.Count)" }) -join ', '
  Write-Host "::notice::$name, ${when}: своя $([Math]::Round($own / 1MB)) МБ, выделено $([Math]::Round($commit / 1MB)) МБ ($kinds)"
}

$run = [ordered]@{}
foreach ($name in $list.Keys) {
  $cmd = $list[$name]
  $rest = @($cmd | Select-Object -Skip 1)
  $first = 'http://p1.bench1.example:8088/p1.html'
  $asked = { @(Select-String -Path "$Out\http.log" -Pattern 'GET /p1\.html').Count }
  $before = & $asked
  $run[$name] = Start-Process $cmd[0] ($rest + $first) -PassThru
  for ($i = 0; $i -lt 15 -and (& $asked) -le $before; $i++) { Start-Sleep 1 }
  # Edge при первом запуске с новым профилем иногда теряет адрес из командной строки. Без этой
  # вкладки сравнение нечестное, поэтому просим ещё раз. Самому Bastion второй попытки нет.
  if ($name -ne 'Bastion' -and (& $asked) -le $before) {
    Write-Host "${name}: первая страница потерялась, открываем снова"
    Start-Process $cmd[0] ($rest + $first)
    Start-Sleep 5
  }
}
Start-Sleep 10
foreach ($i in 2..10) {
  foreach ($name in $list.Keys) {
    $rest = @($list[$name] | Select-Object -Skip 1)
    Start-Process $list[$name][0] ($rest + "http://p$i.bench$i.example:8088/p$i.html")
  }
  Start-Sleep 5
}
$start = Get-Date
$os = Get-CimInstance Win32_OperatingSystem
Write-Host "::notice::$($os.Caption), памяти $([Math]::Round($os.TotalVisibleMemorySize / 1MB)) ГБ, свободно $([Math]::Round($os.FreePhysicalMemory / 1MB, 1)) ГБ, ядер $env:NUMBER_OF_PROCESSORS"
try {
  foreach ($wait in 60, 420) {
    while (((Get-Date) - $start).TotalSeconds -lt $wait) { Start-Sleep 1 }
    foreach ($name in $run.Keys) { Measure-Browser $name $run[$name].Id "через $wait с" }
  }
  foreach ($i in 1..10) {
    $n = (Select-String -Path "$Out\http.log" -Pattern "GET /p$i\.html").Count
    if ($n -lt $run.Count) { Need $false "страница p$i открылась не везде ($n из $($run.Count))" }
  }
  # Что добавляет открытое мини-приложение: статья с фотографией.
  foreach ($name in 'Edge', 'Chrome') { if ($run[$name]) { Family $run[$name].Id | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue } } }
  Start-Sleep 3
  $app = $run.Bastion
  $r = Rect $app
  [void][W]::SetForegroundWindow($app.MainWindowHandle)
  Click ($r.L + 200) ($r.B - 60) 5
  Measure-Browser 'Bastion' $app.Id 'до мини-приложения'
  $before = (Select-String -Path "$Out\http.log" -Pattern 'GET /p9\.html').Count
  foreach ($dx in 211, 200, 222, 190, 232, 180, 243) {
    Click ($r.Rt - $dx) ($r.T + 24) 4
    if ((Select-String -Path "$Out\http.log" -Pattern 'GET /p9\.html').Count -gt $before) { break }
    Keys '{ESC}'
  }
  Need ((Select-String -Path "$Out\http.log" -Pattern 'GET /p9\.html').Count -gt $before) 'мини-приложение открылось'
  Start-Sleep 30
  Measure-Browser 'Bastion' $app.Id 'с открытым мини-приложением'
  [void](Shot $r "$Out\app.png")
} finally {
  foreach ($p in $run.Values) { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue }
  Stop-Process -Id $web.Id -Force -ErrorAction SilentlyContinue
}
if ($script:failed) { exit 1 }
