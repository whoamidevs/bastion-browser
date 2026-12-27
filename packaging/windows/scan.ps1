# Проверка файлов антивирусом Microsoft Defender: scan.ps1 <файл> [<файл> …]
$mp = "$env:ProgramFiles\Windows Defender\MpCmdRun.exe"
& $mp -SignatureUpdate
# Код 0 — чисто, 2 — угроза. Файлы не трогаем, только проверяем.
function Scan($path) { & $mp -Scan -ScanType 3 -File $path -DisableRemediation | Out-Host; $LASTEXITCODE }
# Сначала убеждаемся, что антивирус вообще работает: безвредный тестовый файл
# EICAR он обязан узнать. Строка собрана из частей, чтобы не ругался на репозиторий.
$eicar = "$env:RUNNER_TEMP\eicar.txt"
'X5O!P%@AP[4\PZX54(P^)7CC)7}$' + 'EICAR-STANDARD-' + 'ANTIVIRUS-TEST-FILE!$H+H*' | Set-Content $eicar -NoNewline -Encoding ascii
if ((Test-Path $eicar) -and (Scan $eicar) -ne 2) { throw 'Defender не узнал тестовый файл — проверка не работает' }
foreach ($f in $args) {
  $code = Scan (Resolve-Path $f).Path
  if ($code -ne 0) { throw "Defender: $f, код $code" }
  "OK: $f чист"
}
exit 0
