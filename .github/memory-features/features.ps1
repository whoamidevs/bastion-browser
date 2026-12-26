# Сколько оперативной памяти добавляет каждая функция Bastion на Windows. Один и тот же
# браузер запускается с чистым профилем и одной изменённой настройкой; разница с запуском
# без неё — цена функции. Из этих чисел сделана таблица ui/memcost.js.
# «Своя» память — частный рабочий набор всех процессов, цифра из диспетчера задач Windows;
# в скобках — доля процесса видеокарты: на сборщике видеокарты нет, рисует процессор, и на
# настоящем компьютере эта часть обычно меньше.
# features.ps1 <папка с bastion.exe и tor\> <папка сайта> <папка для итогов> <номер круга> <nt|site|tabs>
param([Parameter(Mandatory)][string]$Dir, [Parameter(Mandatory)][string]$Www, [Parameter(Mandatory)][string]$Out, [int]$Round = 1, [string]$Part = '')
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\..\windows-gui\gui.ps1"
New-Item -ItemType Directory -Force $Out | Out-Null
Add-Content "$env:SystemRoot\System32\drivers\etc\hosts" (1..10 | ForEach-Object { "127.0.0.1 p$_.bench$_.example" })
$web = Serve $Www 8088 "$Out\http.log"
function Page($i) { "http://p$i.bench$i.example:8088/p$i.html" }
$article = Page 9
# Мини-приложение — другая страница: ту же браузер взял бы из кэша, и в журнале её не видно.
$side = Page 8
$types = 'clock', 'search', 'hello', 'note', 'todo', 'calendar', 'timer', 'world', 'moon', 'calc'
$many = for ($i = 0; $i -lt $types.Count; $i++) {
  @{ id = "w$i"; t = $types[$i]; x = 0.1 + 0.2 * ($i % 5); y = 0.1 + 0.45 * [Math]::Floor($i / 5); k = 1; o = @{} }
}
# Мелочи интерфейса — все разом: по одной их не различить.
$small = @{
  island = $false; quickSearch = $false; quickHistory = $false; bookmarksBar = $false; spaces = $false
  showNav = $false; showAiBtn = $false; showNetBtn = $false; tabTitles = $false; islandVideo = $false; islandPip = $false
}
$smallBase = @{
  double_search = $false; search_suggest = $false; discord = $false; strip_tracking = $false; newtab_frequent = $false
  newtab_single = $false; restore_tabs = $false; helper_ai = $false; crash_reports = $false; usage_stats = $false
}
# И то, что выключено по умолчанию и своего процесса не заводит, — тоже разом.
$extra = @{ fullUrl = $true; oled = $true; islandCenter = $true; sideFree = $true; depth = 1; layout = 'side' }
$extraBase = @{ ai_google_header = $true; shield_deaf = $true; tor_stop = $true; warp_ipv6 = $true; check_updates = $true; adblock_updates = $true }
# Имя: s — настройки, a — внешний вид, open — страницы, act — что сделать, wait — сколько ждать.
$cases = [ordered]@{
  'nt'          = @{}
  'nt-scene'    = @{ a = @{ bgKind = 'scene'; bgScene = 'aurora' } }
  'nt-image'    = @{ a = @{ bgKind = 'image'; bgImage = 1 }; file = 'lake.jpg', 'wallpaper.jpg' }
  'nt-snow'     = @{ a = @{ bgKind = 'live'; bgLive = 'snow' } }
  'nt-gl-eco'   = @{ a = @{ bgKind = 'live'; bgLive = 'aurora'; liveQuality = 'eco' } }
  'nt-gl'       = @{ a = @{ bgKind = 'live'; bgLive = 'aurora' } }
  'nt-gl-max'   = @{ a = @{ bgKind = 'live'; bgLive = 'aurora'; liveQuality = 'max' } }
  'nt-video'    = @{ a = @{ bgKind = 'video'; bgVideo = 1 }; video = $true }
  'nt-widgets'  = @{ a = @{ ntLayout = @{ w = 1024; h = 680; items = @($many) } } }
  'site'        = @{ open = , $article }
  'site-small'  = @{ open = , $article; s = $smallBase; a = $small }
  'site-extra'  = @{ open = , $article; s = $extraBase; a = $extra }
  'site-noads'  = @{ open = , $article; s = @{ adblock = $false } }
  'site-nocook' = @{ open = , $article; s = @{ adblock_cookies = $false } }
  'site-noshld' = @{ open = , $article; s = @{ shield = $false; shield_recorders = $false } }
  'site-shmax'  = @{ open = , $article; s = @{ shield_timezone = 'UTC'; shield_canvas = 'noise'; shield_device = 'common'; shield_webrtc = $true; shield_stay = $true } }
  'site-dark'   = @{ open = , $article; s = @{ force_dark = $true } }
  'site-glass'  = @{ open = , $article; a = @{ bgKind = 'scene'; bgScene = 'aurora'; glass = 0.8; glassBlur = 18 } }
  'site-live'   = @{ open = , $article; a = @{ bgKind = 'live'; bgLive = 'aurora' } }
  'site-side'   = @{ open = , $article; a = @{ layout = 'side' } }
  'site-tor'    = @{ open = , $article; s = @{ tor = $true }; wait = 60 }
  'site-app'    = @{ open = , $article; act = 'app' }
  'site-ai'     = @{ open = , $article; act = 'ai' }
  'tabs-1'      = @{ open = 1..10 | ForEach-Object { Page $_ }; s = @{ live_tabs = 1 }; wait = 50 }
  'tabs-3'      = @{ open = 1..10 | ForEach-Object { Page $_ }; s = @{ live_tabs = 3 }; wait = 50 }
  'tabs-all'    = @{ open = 1..10 | ForEach-Object { Page $_ }; s = @{ live_tabs = 0 }; wait = 50 }
}

function Memory($id) {
  $perf = @{}
  Get-CimInstance Win32_PerfRawData_PerfProc_Process -Property IDProcess, WorkingSetPrivate |
    ForEach-Object { $perf[[uint32]$_.IDProcess] = $_.WorkingSetPrivate }
  $family = (Family $id).ProcessId
  $lines = @{}
  Get-CimInstance Win32_Process -Property ProcessId, CommandLine | ForEach-Object { $lines[[uint32]$_.ProcessId] = $_.CommandLine }
  $all = 0; $gpu = 0
  foreach ($p in $family) {
    $all += $perf[$p]
    if ($lines[$p] -match '--type=gpu-process') { $gpu += $perf[$p] }
  }
  "$([Math]::Round($all / 1MB))($([Math]::Round($gpu / 1MB)))"
}
function Asked($page) { @(Select-String -Path "$Out\http.log" -Pattern "GET /$page" -SimpleMatch).Count }

function Run($name, $case) {
  $prof = "$Out\p-$name"
  if (Test-Path $prof) { Remove-Item $prof -Recurse -Force -ErrorAction SilentlyContinue; $prof += '-2' }
  $look = @{ webappsLast = $side }
  if ($case.a) { foreach ($k in $case.a.Keys) { $look[$k] = $case.a[$k] } }
  $set = @{
    onboarded = $true; check_updates = $false; adblock_updates = $false; start_maximized = $true; discord_chosen = $true
    web_apps = @(@{ name = 'Статья'; url = $side }); appearance = $look
  }
  if ($case.s) { foreach ($k in $case.s.Keys) { $set[$k] = $case.s[$k] } }
  Json "$prof\settings.json" $set
  if ($case.file) { Copy-Item "$Www\$($case.file[0])" "$prof\$($case.file[1])" }
  if ($case.video) { Copy-Item "$PSScriptRoot\..\windows-gui\live.mp4" "$prof\wallpaper.video" }
  $env:BASTION_PROFILE = $prof
  $open = @($case.open | Where-Object { $_ })
  $app = if ($open) { Start-Process "$Dir\bastion.exe" $open[0] -PassThru } else { Start-Process "$Dir\bastion.exe" -PassThru }
  try {
    if ($open.Count -gt 1) {
      Start-Sleep 8
      foreach ($u in $open | Select-Object -Skip 1) { Start-Process "$Dir\bastion.exe" $u; Start-Sleep 3 }
    }
    if ($case.act) {
      Start-Sleep 12
      $r = Rect $app
      [void][W]::SetForegroundWindow($app.MainWindowHandle)
      Click ($r.L + 200) ($r.B - 60) 1
      if ($case.act -eq 'ai') { Keys '^k' 2 }
      if ($case.act -eq 'app') {
        $before = Asked 'p8.html'
        foreach ($dx in 211, 200, 222, 190, 232, 180, 243) {
          Click ($r.Rt - $dx) ($r.T + 24) 3
          if ((Asked 'p8.html') -gt $before) { break }
          Keys '{ESC}' 1
        }
        if ((Asked 'p8.html') -le $before) { Write-Host "::warning::${name}: мини-приложение не открылось" }
      }
    }
    Start-Sleep $(if ($case.wait) { $case.wait } else { 35 })
    $m = Memory $app.Id
    $s = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
    $r = [W+R]::new(); $r.L = $s.Left; $r.T = $s.Top; $r.Rt = $s.Right; $r.B = $s.Bottom
    (Shot $r "$Out\$name.png").Dispose()
    if ($case.s.tor -and -not (Get-Process tor -ErrorAction SilentlyContinue)) { Write-Host "::warning::${name}: tor.exe не запущен" }
    Write-Host "${name}: $m"
    $m
  } finally {
    Family $app.Id | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    Start-Sleep 2
  }
}

# В каждом круге порядок начинается с другого места, чтобы прогрев машины не достался одним и тем же.
$names = @($cases.Keys | Where-Object { $_ -like "$Part*" })
$shift = (($Round - 1) * 5) % $names.Count
$order = @($names[$shift..($names.Count - 1)]) + @($names | Select-Object -First $shift)
$got = foreach ($name in $order) { "$name=$(Run $name $cases[$name])" }
Stop-Process -Id $web.Id -Force -ErrorAction SilentlyContinue
Write-Host "::notice title=$Part, круг $Round::$($got -join ' ')"
