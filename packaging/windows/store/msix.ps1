# Пакет Bastion для Microsoft Store: target\store\Bastion-Store-x64.msix.
# Сборка: cargo build --release, затем packaging\windows\store\msix.ps1
#
# Подписывать пакет не нужно: после проверки его подписывает сам магазин.
# identity.json — имя и издатель из Partner Center (Product identity); с другими
# значениями магазин пакет не примет.
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path "$PSScriptRoot\..\..\..").Path
$out = "$root\target\store"
$layout = "$out\layout"
Remove-Item $out -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory "$layout\Assets", "$layout\Licenses" | Out-Null

$sdk = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin\10.*\x64\makeappx.exe" |
  Sort-Object { [version]$_.Directory.Parent.Name } | Select-Object -Last 1
if (-not $sdk) { throw 'Нужен Windows SDK: не найден makeappx.exe' }
function Run($tool, [string[]]$with) {
  & "$($sdk.DirectoryName)\$tool.exe" @with
  if ($LASTEXITCODE) { throw "$tool завершился с кодом $LASTEXITCODE" }
}

Copy-Item "$root\target\release\bastion.exe" $layout
Copy-Item "$root\LICENSE" "$layout\Licenses\bastion.txt"
Copy-Item "$root\LICENSES\byedpi.txt" "$layout\Licenses"

# usque и ByeDPI для WARP: в пакете они лежат сразу, а не скачиваются.
# Версии и суммы — те же, что в самом браузере.
$warp = Get-Content "$root\src\net\warp.rs" -Raw
function Pinned($pattern) {
  $m = [regex]::Match($warp, $pattern)
  if (-not $m.Success) { throw "В warp.rs не найдено: $pattern" }
  $m.Groups
}
function Fetch($repo, $version, $asset, $dir) {
  $zip = "$out\$($asset[1].Value)"
  Invoke-WebRequest "https://github.com/$repo/releases/download/v$version/$($asset[1].Value)" -OutFile $zip
  if ((Get-FileHash $zip).Hash -ne $asset[2].Value) { throw "$zip — не тот файл: SHA-256 не совпал" }
  Expand-Archive $zip $dir
}
Fetch 'Diniboy1123/usque' (Pinned 'const VERSION: &str = "([^"]+)"')[1].Value `
  (Pinned 'file: "(usque_[^"]+_windows_amd64\.zip)",\s+sha256: "([0-9a-f]{64})"') "$out\usque"
Fetch 'hufrea/byedpi' (Pinned 'const CIADPI_VERSION: &str = "([^"]+)"')[1].Value `
  (Pinned 'file: "(byedpi-[^"]+-x86_64-w64\.zip)",\s+sha256: "([0-9a-f]{64})"') "$out\byedpi"
Copy-Item "$out\usque\usque.exe" $layout
Copy-Item "$out\usque\LICENSE.md" "$layout\Licenses\usque.txt"
Copy-Item (Get-ChildItem "$out\byedpi" -Recurse -Filter ciadpi.exe).FullName $layout

# Значки: плитка, список приложений, панель задач.
Add-Type -AssemblyName System.Drawing
$logo = [System.Drawing.Image]::FromFile("$root\assets\logo-512.png")
function Icon($size, $name) {
  $b = [System.Drawing.Bitmap]::new($size, $size)
  $g = [System.Drawing.Graphics]::FromImage($b)
  $g.InterpolationMode = 'HighQualityBicubic'
  $g.PixelOffsetMode = 'HighQuality'
  $g.DrawImage($logo, 0, 0, $size, $size)
  $g.Dispose()
  $b.Save("$layout\Assets\$name.png")
  $b.Dispose()
}
foreach ($i in @('StoreLogo', 50), @('Square44x44Logo', 44), @('Square150x150Logo', 150)) {
  foreach ($scale in 100, 200, 400) { Icon ($i[1] * $scale / 100) "$($i[0]).scale-$scale" }
}
foreach ($size in 16, 24, 32, 48, 256) {
  Icon $size "Square44x44Logo.targetsize-$size"
  Icon $size "Square44x44Logo.targetsize-${size}_altform-unplated"
}
$logo.Dispose()

# Магазин не принимает версии с нулём впереди, а последнее число оставляет себе:
# 0.8.3 становится 1.8.3.0, 1.0.0 станет 2.0.0.0 — порядок версий сохраняется.
$cargo = Get-Content "$root\Cargo.toml" -Raw
$v = [regex]::Match($cargo, '(?m)^version = "(\d+)\.(\d+)\.(\d+)"').Groups
if (-not $v[0].Success) { throw 'В Cargo.toml не найдена версия' }
$version = "$([int]$v[1].Value + 1).$($v[2].Value).$($v[3].Value).0"
$id = Get-Content "$PSScriptRoot\identity.json" -Raw | ConvertFrom-Json
$manifest = Get-Content "$PSScriptRoot\AppxManifest.xml" -Raw
$values = @{ NAME = $id.name; PUBLISHER = $id.publisher; PUBLISHER_NAME = $id.publisherName; VERSION = $version }
foreach ($key in $values.Keys) {
  $manifest = $manifest.Replace("@$key@", [System.Security.SecurityElement]::Escape($values[$key]))
}
[IO.File]::WriteAllText("$layout\AppxManifest.xml", $manifest)

Run makepri @('createconfig', '/cf', "$out\priconfig.xml", '/dq', 'ru-RU', '/o')
Run makepri @('new', '/pr', $layout, '/cf', "$out\priconfig.xml", '/mn', "$layout\AppxManifest.xml", '/of', "$layout\resources.pri", '/o')
Run makeappx @('pack', '/d', $layout, '/p', "$out\Bastion-Store-x64.msix", '/o')
"Готово: $out\Bastion-Store-x64.msix, версия $version"
