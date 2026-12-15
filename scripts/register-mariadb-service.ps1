# Registra MariaDB como servicio de Windows para que arranque solo con el equipo.
# Requiere una consola de PowerShell como administrador.
# Uso: powershell -ExecutionPolicy Bypass -File .\scripts\register-mariadb-service.ps1
#Requires -RunAsAdministrator
$ErrorActionPreference = 'Stop'

$serviceName = 'MariaDB-PQR'
$root = Split-Path -Parent $PSScriptRoot
$ini = Join-Path $root 'data\mariadb\my.ini'

$server = @(
  'C:\Program Files\MariaDB 13.1\bin\mariadbd.exe',
  'C:\Program Files\MariaDB 11.4\bin\mariadbd.exe'
) | Where-Object { Test-Path $_ } | Select-Object -First 1

if (-not $server) { throw 'No se encontró mariadbd.exe.' }
if (-not (Test-Path $ini)) { throw "No existe la configuración $ini." }

# Idempotente: si el servicio ya existe, se detiene y se recrea con la
# configuración vigente.
$existing = Get-Service -Name $serviceName -ErrorAction SilentlyContinue
if ($existing) {
  Write-Host "El servicio $serviceName ya existe: se detiene y se recrea."
  Stop-Service -Name $serviceName -Force -ErrorAction SilentlyContinue
  & sc.exe delete $serviceName | Out-Null
  Start-Sleep -Seconds 2
}

if (Get-Process -Name mariadbd -ErrorAction SilentlyContinue) {
  Write-Host 'Detén primero la instancia manual con scripts\stop-mariadb.ps1.'
  exit 1
}

$rootForward = $root.Replace('\', '/')
$logError = Join-Path $root 'data\mariadb.err.log'
# Ojo (verificado 2026-12-15): como servicio de Windows, mariadbd NO aplicó el
# --defaults-file y arrancó con el datadir de la instalación. Por eso el
# datadir/puerto/bind/log van explícitos en la línea de comando; el
# defaults-file sigue para el resto de ajustes de my.ini.
New-Service -Name $serviceName `
  -DisplayName 'MariaDB PQR (local)' `
  -Description 'Servidor MariaDB local de la Plataforma PQR de Discol.' `
  -BinaryPathName "`"$server`" --defaults-file=`"$ini`" --datadir=`"$rootForward/data/mariadb`" --port=3306 --bind-address=127.0.0.1 --log-error=`"$logError`"" `
  -StartupType Automatic

Start-Service -Name $serviceName
Get-Service -Name $serviceName
