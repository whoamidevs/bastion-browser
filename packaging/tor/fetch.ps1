# Скачивает Tor Expert Bundle от Tor Project и раскладывает его
# в target\tor-bundle (tor\, docs\) — оттуда его берёт bastion.iss.
# Версия и SHA-256 закреплены в bundle.json: другой файл в сборку не попадёт.
# Как обновить версию — docs/TOR.md.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$pin = Get-Content "$PSScriptRoot\bundle.json" -Raw | ConvertFrom-Json
$file = "tor-expert-bundle-windows-x86_64-$($pin.version).tar.gz"
$target = [IO.Path]::GetFullPath("$PSScriptRoot\..\..\target")
$archive = "$target\$file"
$out = "$target\tor-bundle"
New-Item -ItemType Directory -Force $target | Out-Null

function Good { (Test-Path $archive) -and (Get-FileHash $archive -Algorithm SHA256).Hash -eq $pin.sha256 }
# Прошлые версии Tor Project убирает с dist, но хранит в archive.
foreach ($site in 'https://dist.torproject.org/torbrowser', 'https://archive.torproject.org/tor-package-archive/torbrowser') {
  if (Good) { break }
  $url = "$site/$($pin.version)/$file"
  "Скачиваю $url"
  try { Invoke-WebRequest $url -OutFile $archive -MaximumRetryCount 3 -RetryIntervalSec 5 } catch { "Не вышло: $_" }
}
if (-not (Good)) { throw "$file не скачался или его SHA-256 не совпал с bundle.json" }

if (Test-Path $out) { Remove-Item $out -Recurse -Force }
New-Item -ItemType Directory $out | Out-Null
& "$env:SystemRoot\System32\tar.exe" -xf $archive -C $out
if ($LASTEXITCODE) { throw 'архив не распаковался' }
foreach ($need in 'tor\tor.exe', 'tor\pluggable_transports\lyrebird.exe', 'tor\pluggable_transports\pt_config.json') {
  if (-not (Test-Path "$out\$need")) { throw "в архиве нет $need" }
}
# База стран: по ней Bastion показывает, где стоят узлы цепочки.
Move-Item "$out\data\geoip", "$out\data\geoip6" "$out\tor"
"Готово: Tor $($pin.version) в $out"
