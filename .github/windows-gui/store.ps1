# Проверка пакета Microsoft Store: установка, запуск, профиль, ссылка, удаление.
# store.ps1 <пакет.msix> <папка для снимков>. Нужны права администратора: пакет
# подписываем одноразовым сертификатом, которому верит только эта машина.
param([Parameter(Mandatory)][string]$Msix, [Parameter(Mandatory)][string]$Out)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\gui.ps1"
# В PowerShell 7 модуль Appx работает только через Windows PowerShell.
Import-Module Appx -UseWindowsPowerShell -WarningAction SilentlyContinue
New-Item -ItemType Directory -Force "$Out\www" | Out-Null
Copy-Item "$PSScriptRoot\*.html" "$Out\www"

$id = Get-Content "$PSScriptRoot\..\..\packaging\windows\store\identity.json" -Raw | ConvertFrom-Json
$test = "$env:RUNNER_TEMP\bastion-test.msix"
Copy-Item $Msix $test
$cert = New-SelfSignedCertificate -Type CodeSigningCert -Subject $id.publisher -CertStoreLocation Cert:\CurrentUser\My
Export-Certificate -Cert $cert -FilePath "$env:RUNNER_TEMP\test.cer" | Out-Null
Import-Certificate "$env:RUNNER_TEMP\test.cer" -CertStoreLocation Cert:\LocalMachine\TrustedPeople | Out-Null
$sign = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin\10.*\x64\signtool.exe" | Select-Object -Last 1
& $sign sign /fd SHA256 /sha1 $cert.Thumbprint $test
if ($LASTEXITCODE) { throw 'signtool не подписал пакет' }

Add-AppxPackage $test
$pkg = Get-AppxPackage $id.name
Need $pkg 'пакет установился'
Need ((Test-Path "$($pkg.InstallLocation)\usque.exe") -and (Test-Path "$($pkg.InstallLocation)\ciadpi.exe")) 'программы для WARP в пакете'
$apps = Get-ItemProperty 'HKCU:\Software\RegisteredApplications'
$keys = @($apps.PSObject.Properties | Where-Object { $_.Value -like "*$($pkg.PackageFullName)*" } | ForEach-Object Value)
$urls = $keys | ForEach-Object { Get-ItemProperty "HKCU:\$_\URLAssociations" -ErrorAction SilentlyContinue }
Need ($urls.http -and $urls.https) 'Windows предлагает Bastion как браузер по умолчанию'

$data = "$env:LOCALAPPDATA\Packages\$($pkg.PackageFamilyName)\LocalState\data"
Json "$data\settings.json" @{ onboarded = $true; adblock_updates = $false; search_suggest = $false; start_maximized = $true }
$log = "$Out\http.log"
$web = Serve "$Out\www" 8000 $log
try {
  Start-Process "shell:AppsFolder\$($pkg.PackageFamilyName)!Bastion"
  Start-Sleep 20
  $app = Get-Process bastion -ErrorAction SilentlyContinue | Select-Object -First 1
  Need $app 'браузер запустился из меню «Пуск»'
  if (-not $app) { exit 1 }
  Need ($app.Path -eq "$($pkg.InstallLocation)\bastion.exe") "запущен из пакета ($($app.Path))"
  Need ($app.MainWindowHandle -ne 0) 'окно открылось'
  Need ((Test-Path "$data\bastion.log") -and (Test-Path "$data\webview\EBWebView")) 'профиль и WebView2 в данных пакета'
  Need (-not (Test-Path "$env:LOCALAPPDATA\Programs\Bastion")) 'сам себя не ставит'

  # Так Windows передаёт ссылку: второй запуск в том же пакете отдаёт её первому.
  Invoke-CommandInDesktopPackage -PackageFamilyName $pkg.PackageFamilyName -AppId Bastion -Command "$($pkg.InstallLocation)\bastion.exe" -Args '"http://news.localhost:8000/quick.html"'
  Start-Sleep 8
  [void][W]::SetForegroundWindow($app.MainWindowHandle)
  $b = Shot (Rect $app) "$Out\1-page.png"
  $p = Share $b 'ff00ff' 0.3 0.6 250 500; Need ($p -gt 0.95) "ссылка открылась в том же окне ($p)"
  Keys '^,' 4
  [void](Shot (Rect $app) "$Out\2-settings.png")

  [void]$app.CloseMainWindow()
  Need ($app.WaitForExit(15000)) 'браузер закрылся сам'
  Start-Sleep 3
  Get-Content "$data\bastion.log" -Tail 30
  Remove-AppxPackage $pkg.PackageFullName
  Start-Sleep 3
  Need (-not (Get-AppxPackage $id.name)) 'пакет удалился'
  Need (-not (Test-Path $data)) 'данные удалились вместе с ним'
} finally {
  Stop-Process -Id $web.Id -Force -ErrorAction SilentlyContinue
}
Passed
if ($script:failed) { exit 1 }
