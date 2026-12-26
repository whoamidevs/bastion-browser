# Память новой вкладки на Windows: свой фон и виджеты, открытая галерея фонов и она же
# закрытая. Закрытая галерея должна отдать память: рисунки в ней тяжёлые.
# gallery.ps1 <bastion.exe> <папка для итогов>
param([Parameter(Mandatory)][string]$Exe, [Parameter(Mandatory)][string]$Out)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\gui.ps1"
New-Item -ItemType Directory -Force $Out | Out-Null
$items = @(
  @{ id = 'clock'; t = 'clock'; x = 0.5; y = 0.05; k = 1; o = @{} }
  @{ id = 'search'; t = 'search'; x = 0.5; y = 0.35; k = 1; o = @{} }
  @{ id = 'cal'; t = 'calendar'; x = 0.15; y = 0.1; k = 1; o = @{ v = 'month'; s = 'glass' } }
  @{ id = 'world'; t = 'world'; x = 0.85; y = 0.1; k = 1; o = @{ s = 'glass' } }
  @{ id = 'timer'; t = 'timer'; x = 0.85; y = 0.5; k = 1; o = @{} }
  @{ id = 'moon'; t = 'moon'; x = 0.15; y = 0.5; k = 1; o = @{} }
)
Json "$Out\profile\settings.json" @{
  onboarded = $true; check_updates = $false; adblock_updates = $false; start_maximized = $true
  appearance = @{ bgKind = 'scene'; bgScene = 'aurora'; bgPanels = $false; ntLayout = @{ w = 1024; h = 680; items = $items } }
}
$env:BASTION_PROFILE = "$Out\profile"
$app = Start-Process $Exe -PassThru
$s = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
$r = [W+R]::new(); $r.L = $s.Left; $r.T = $s.Top; $r.Rt = $s.Right; $r.B = $s.Bottom
$mid = [int](($s.Left + $s.Right) / 2)
function Measure-Own($when, $shot) {
  $ids = (Family $app.Id).ProcessId
  $sum = 0
  Get-CimInstance Win32_PerfRawData_PerfProc_Process -Property IDProcess, WorkingSetPrivate |
    ForEach-Object { if ($ids -contains $_.IDProcess) { $sum += $_.WorkingSetPrivate } }
  $mb = [Math]::Round($sum / 1MB)
  Write-Host "::notice::Новая вкладка, ${when}: своя $mb МБ"
  [void](Shot $r "$Out\$shot.png")
  $mb
}
try {
  Start-Sleep 25
  $before = Measure-Own 'фон и виджеты' '1-page'
  Click ($s.Right - 55) ($s.Bottom - 26) 3
  Click ($mid - 56) ($s.Bottom - 44) 8
  $open = Measure-Own 'галерея открыта' '2-gallery'
  Click ($mid + 168) ($s.Bottom - 44) 45
  $after = Measure-Own 'галерея закрыта' '3-closed'
  Need ($open -gt $before + 5) 'галерея открылась'
  Need ($after -lt $before + 45) "закрытая галерея отдала память ($before, $open, $after МБ)"
} finally {
  Family $app.Id | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
}
if ($script:failed) { exit 1 }
