# get-python.ps1 FOLDER : the official embeddable Python, checked against a known checksum
param([Parameter(Mandatory)][string]$Folder)
$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
$arch, $sum = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64' -or $env:PROCESSOR_ARCHITEW6432 -eq 'ARM64') { 'arm64', 'cba392bd5c7aed68b26d1b523822cc3d80802c085481dfde79262ebfc7179d26' } else { 'amd64', '91d828c2da3a029b41699e918674a0cb379c02cf20dab9c501306885f837402a' }
if (-not [Environment]::Is64BitOperatingSystem) { Write-Host 'Нужна 64-разрядная Windows. / 64-bit Windows is required.'; exit 1 }
$zip = Join-Path ([IO.Path]::GetTempPath()) "nubia-python-$PID.zip"
try {
    Invoke-WebRequest "https://www.python.org/ftp/python/3.13.9/python-3.13.9-embed-$arch.zip" -OutFile $zip -UseBasicParsing
    if ((Get-FileHash $zip -Algorithm SHA256).Hash -ne $sum) { throw 'checksum' }
    $new = "$Folder.new"; if (Test-Path $new) { Remove-Item $new -Recurse -Force }
    Expand-Archive $zip $new; if (Test-Path $Folder) { Remove-Item $Folder -Recurse -Force }; Move-Item $new $Folder
} catch {
    Write-Host "Python скачать не удалось: $($_.Exception.Message)"; Write-Host 'Установите Python 3.9 или новее с python.org и запустите install.cmd ещё раз.'
    Write-Host 'Python could not be downloaded. Install Python 3.9 or newer from python.org and start install.cmd again.'; exit 1
} finally { Remove-Item $zip -Force -ErrorAction SilentlyContinue }
