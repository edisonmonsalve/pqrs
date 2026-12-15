# Arranca el MariaDB local del proyecto con los datos en data\mariadb.
# Uso: powershell -ExecutionPolicy Bypass -File .\scripts\start-mariadb.ps1
$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$dataDir = Join-Path $root 'data\mariadb'
$ini = Join-Path $dataDir 'my.ini'
$log = Join-Path $root 'data\mariadb.err.log'

$server = @(
  'C:\Program Files\MariaDB 13.1\bin\mariadbd.exe',
  'C:\Program Files\MariaDB 11.4\bin\mariadbd.exe'
) | Where-Object { Test-Path $_ } | Select-Object -First 1

if (-not $server) {
  $command = Get-Command mariadbd.exe -ErrorAction SilentlyContinue
  if ($command) { $server = $command.Source }
}
if (-not $server) {
  throw 'No se encontró mariadbd.exe. Instala MariaDB o ajusta la ruta en scripts\start-mariadb.ps1.'
}
if (-not (Test-Path $ini)) {
  throw "No existe la configuración $ini. ¿Se movió data\mariadb?"
}

if ((Test-NetConnection -ComputerName 127.0.0.1 -Port 3306 -WarningAction SilentlyContinue).TcpTestSucceeded) {
  Write-Host 'MariaDB ya está escuchando en 127.0.0.1:3306.'
  exit 0
}

Start-Process -FilePath $server -ArgumentList @(
  "--defaults-file=`"$ini`"",
  "--log-error=`"$log`""
) -WindowStyle Hidden

for ($i = 0; $i -lt 30; $i++) {
  Start-Sleep -Milliseconds 500
  if ((Test-NetConnection -ComputerName 127.0.0.1 -Port 3306 -WarningAction SilentlyContinue).TcpTestSucceeded) {
    Write-Host 'MariaDB iniciado en 127.0.0.1:3306.'
    exit 0
  }
}

throw "MariaDB no respondió en el puerto 3306. Revisa $log"
