# Detiene el MariaDB local del proyecto.
# Uso: powershell -ExecutionPolicy Bypass -File .\scripts\stop-mariadb.ps1
$ErrorActionPreference = 'Stop'

$processes = @(Get-Process -Name mariadbd -ErrorAction SilentlyContinue)
if ($processes.Count -eq 0) {
  Write-Host 'MariaDB no está corriendo.'
  exit 0
}

# Al no tener la contraseña de root local, se detiene el proceso directamente.
# InnoDB hace recuperación automática desde sus logs en el siguiente arranque.
$processes | Stop-Process -Force
for ($i = 0; $i -lt 20; $i++) {
  Start-Sleep -Milliseconds 300
  if (-not (Get-Process -Name mariadbd -ErrorAction SilentlyContinue)) {
    Write-Host 'MariaDB detenido.'
    exit 0
  }
}

throw 'No se pudo detener mariadbd.exe.'
