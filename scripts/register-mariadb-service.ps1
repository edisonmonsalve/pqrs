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

if (Get-Service -Name $serviceName -ErrorAction SilentlyContinue) {
  throw "El servicio $serviceName ya existe."
}

if (Get-Process -Name mariadbd -ErrorAction SilentlyContinue) {
  Write-Host 'Detén primero la instancia manual con scripts\stop-mariadb.ps1.'
  exit 1
}

New-Service -Name $serviceName `
  -DisplayName 'MariaDB PQR (local)' `
  -Description 'Servidor MariaDB local de la Plataforma PQR de Discol.' `
  -BinaryPathName "`"$server`" --defaults-file=`"$ini`"" `
  -StartupType Automatic

Start-Service -Name $serviceName
Get-Service -Name $serviceName
