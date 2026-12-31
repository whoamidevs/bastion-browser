# Игровой режим на Windows: поддельная игра — своя программа с окном. Случаи:
#   store   — небольшое окно из папки Steam: фоновые вкладки засыпают сразу
#             и один раз: открытая уже во время игры ждёт обычного таймера
#   full    — незнакомая программа на весь экран: вкладки не трогаем
#   off     — режим выключен: вкладки не трогаем
#   ignore  — человек сказал «не игра»: вкладки не трогаем
# game.ps1 <bastion.exe> <папка для снимков> <случай>
param([Parameter(Mandatory)][string]$Exe, [Parameter(Mandatory)][string]$Out, [Parameter(Mandatory)][string]$Case)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\gui.ps1"
New-Item -ItemType Directory -Force "$Out\www" | Out-Null
Copy-Item "$PSScriptRoot\beat.html" "$Out\www"
$full = $Case -eq 'full'
$dir = if ($full) { "$Out\programs" } else { "$Out\steamapps\common\Fake Game" }
New-Item -ItemType Directory -Force $dir | Out-Null
$game = "$dir\FakeGame.exe"
$source = @'
using System; using System.Drawing; using System.Windows.Forms;
static class P { [STAThread] static void Main(string[] a) {
  var f = new Form { Text = "Fake Game", BackColor = Color.DarkRed, StartPosition = FormStartPosition.Manual };
  if (a.Length > 0) { f.FormBorderStyle = FormBorderStyle.None; f.Bounds = Screen.PrimaryScreen.Bounds; }
  else { f.Bounds = new Rectangle(100, 100, 500, 350); }
  f.Shown += (s, e) => f.Activate();
  Application.Run(f);
} }
'@
[IO.File]::WriteAllText("$Out\game.cs", $source)
$csc = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
& $csc /nologo /target:winexe "/out:$game" /r:System.Windows.Forms.dll /r:System.Drawing.dll "$Out\game.cs"
if (-not (Test-Path $game)) { throw 'поддельная игра не собралась' }

# Таймер и лимит вкладок сами никого не усыпят: спит — значит, из-за игры.
Json "$Out\profile\settings.json" @{
  onboarded = $true; check_updates = $false; adblock_updates = $false; discord = $false; start_maximized = $true
  sleep_minutes = 120; live_tabs = 0
  game_mode = $Case -ne 'off'
  game_ignore = @(if ($Case -eq 'ignore') { 'FakeGame' })
}
$env:BASTION_PROFILE = "$Out\profile"
$log = "$Out\http.log"
$web = Serve "$Out\www" 8000 $log
$site = 'http://news.localhost:8000/beat.html'
# Сколько раз вкладка стучала за $sec секунд.
function Beats($sec) {
  $was = @(Get-Content $log).Count
  Start-Sleep $sec
  $new = @(Get-Content $log | Select-Object -Skip $was)
  $n = @{}
  foreach ($t in 'one', 'two', 'three', 'four') { $n[$t] = @($new | Where-Object { $_ -match "/beat-$t\?" }).Count }
  Write-Host "  стук: one $($n.one), two $($n.two), three $($n.three)"
  $n
}
$app = Start-Process $Exe "$site`?one" -PassThru
$play = $null
try {
  Start-Sleep 15
  & $Exe "$site`?two"; Start-Sleep 3
  & $Exe "$site`?three"; Start-Sleep 4
  $r = Rect $app
  [void][W]::SetForegroundWindow($app.MainWindowHandle)
  $n = Beats 6
  Need ($n.one -ge 2 -and $n.two -ge 2 -and $n.three -ge 2) 'до игры все три вкладки живые'

  $play = Start-Process $game $(if ($full) { 'full' } else { ' ' }) -PassThru
  Start-Sleep 4
  (Shot $r "$Out\1-game.png").Dispose()
  # Проверка раз в 30 с; незнакомой программе нужно две.
  Start-Sleep $(if ($full) { 66 } else { 36 })
  $n = Beats 6
  if ($Case -eq 'store') {
    Need ($n.one -eq 0 -and $n.two -eq 0) 'в игре фоновые вкладки спят'
  } else {
    Need ($n.one -ge 2 -and $n.two -ge 2) 'фоновые вкладки не тронуты'
  }
  Need ($n.three -ge 1) 'открытая вкладка осталась живой'
  if ($Case -eq 'store') {
    # Во время игры заглянули в другую вкладку: прежняя ушла в фон, до таймера ещё два часа.
    & $Exe "$site`?four"
    Start-Sleep 100
    $n = Beats 6
    Need ($n.three -ge 1) 'вкладка, открытая во время игры, ждёт таймера'
  }

  # Окно возвращается вперёд само или щелчком; сообщение держится пару секунд.
  Stop-Process -Id $play.Id -Force; Start-Sleep -Milliseconds 900
  (Shot $r "$Out\2-back.png").Dispose()
  Click ($r.L + 200) ($r.B - 60) 1
  (Shot $r "$Out\3-click.png").Dispose()
  $n = Beats 5
  $open = if ($Case -eq 'store') { 'four' } else { 'three' }
  Need ($n.$open -ge 2) 'после игры открытая вкладка работает'
  if ($Case -ne 'store') { Need ($n.one -ge 2 -and $n.two -ge 2) 'и после игры фоновые вкладки живые' }
} finally {
  if ($play) { Stop-Process -Id $play.Id -Force -ErrorAction SilentlyContinue }
  Family $app.Id | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Stop-Process -Id $web.Id -Force -ErrorAction SilentlyContinue
}
Passed
if ($script:failed) { exit 1 }
