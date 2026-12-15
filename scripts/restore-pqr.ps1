# Restauracion de un respaldo completo (RNF-06): base MariaDB + archivos de
# correo (data/uploads). Por defecto es dry-run: verifica el manifiesto
# (SHA-256 de cada artefacto) y muestra el plan sin escribir nada.
# Con -Apply ejecuta: restaura la base (default: la del manifiesto) y los
# archivos al directorio destino; si ya hay archivos ahi, los renombra a
# <destino>.pre-restore-<sello> antes de sobrescribir. Detener la API antes.
# Uso: powershell -ExecutionPolicy Bypass -File .\scripts\restore-pqr.ps1 -BackupDir <ruta> [-Apply] [-DatabaseName <db>] [-UploadsDir <ruta>]
param(
  [Parameter(Mandatory = $true)][string]$BackupDir,
  [switch]$Apply,
  [string]$DatabaseName = '',
  [string]$UploadsDir = ''
)
$ErrorActionPreference = 'Stop'

function Get-EnvValue([string]$Name) {
  $value = [Environment]::GetEnvironmentVariable($Name)
  if ($value) { return $value }
  $envFile = Join-Path $root '.env'
  if (-not (Test-Path $envFile)) { return '' }
  $line = Get-Content $envFile | Where-Object { $_ -match "^\s*$Name\s*=" } | Select-Object -Last 1
  if (-not $line) { return '' }
  return (($line -split '=', 2)[1]).Trim().Trim('"').Trim("'")
}

function Find-MariaTool([string]$ExeName) {
  $candidates = @(
    "C:\Program Files\MariaDB 13.1\bin\$ExeName",
    "C:\Program Files\MariaDB 11.4\bin\$ExeName"
  )
  $found = $candidates | Where-Object { Test-Path $_ } | Select-Object -First 1
  if ($found) { return $found }
  $command = Get-Command $ExeName -ErrorAction SilentlyContinue
  if ($command) { return $command.Source }
  return $null
}

$root = Split-Path -Parent $PSScriptRoot
$manifestPath = Join-Path $BackupDir 'manifest.json'
if (-not (Test-Path $manifestPath)) { throw "No existe el manifiesto: $manifestPath" }
$manifest = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json

if (-not $DatabaseName) { $DatabaseName = $manifest.database }
if (-not $UploadsDir) {
  $UploadsDir = Get-EnvValue 'UPLOAD_DIR'
  if (-not $UploadsDir) { $UploadsDir = Join-Path $root 'data\uploads' }
  elseif (-not [System.IO.Path]::IsPathRooted($UploadsDir)) {
    $UploadsDir = Join-Path $root $UploadsDir
  }
}

$dbFile = Join-Path $BackupDir $manifest.artifacts.db.file
$zipFile = Join-Path $BackupDir $manifest.artifacts.uploads.file
foreach ($pair in @(
  @{ Path = $dbFile; Expected = $manifest.artifacts.db.sha256; Label = 'base de datos' },
  @{ Path = $zipFile; Expected = $manifest.artifacts.uploads.sha256; Label = 'archivos de correo' }
)) {
  if (-not (Test-Path $pair.Path)) { throw "Falta el artefacto de $($pair.Label): $($pair.Path)" }
  $actual = (Get-FileHash -LiteralPath $pair.Path -Algorithm SHA256).Hash
  if ($actual -ne $pair.Expected) {
    throw "SHA-256 no coincide para $($pair.Label): esperado $($pair.Expected), actual $actual"
  }
  Write-Host "OK SHA-256 $($pair.Label): $($pair.Path)"
}

Write-Host "Respaldo: $($manifest.createdAt) | base: $($manifest.database) ($($manifest.counts.cases) casos) | archivos: $($manifest.uploads.fileCount)"
Write-Host "Destino base: $DatabaseName | Destino archivos: $UploadsDir"

if (-not $Apply) {
  Write-Host 'Dry-run: no se escribio nada. Usa -Apply (con la API detenida) para restaurar.'
  return
}

$client = Find-MariaTool 'mariadb.exe'
if (-not $client) { throw 'No se encontro mariadb.exe.' }

$databaseUrl = Get-EnvValue 'DATABASE_URL'
if (-not $databaseUrl) { throw 'DATABASE_URL no esta definida en .env ni en el entorno.' }
$uri = [Uri]$databaseUrl
$userInfo = $uri.UserInfo.Split(':', 2)
$dbUser = [Uri]::UnescapeDataString($userInfo[0])
$dbPassword = if ($userInfo.Count -gt 1) { [Uri]::UnescapeDataString($userInfo[1]) } else { '' }
$dbHost = $uri.Host
$dbPort = if ($uri.Port -gt 0) { $uri.Port } else { 3306 }

$cnfPath = Join-Path $env:TEMP ("pqr-restore-{0}.cnf" -f [Guid]::NewGuid().ToString('N'))
@"
[client]
host=$dbHost
port=$dbPort
user=$dbUser
password="$dbPassword"
"@ | Set-Content -LiteralPath $cnfPath -Encoding ASCII

try {
  # La base destino debe existir (el usuario de la app no siempre puede crearla).
  $exists = & $client "--defaults-extra-file=$cnfPath" '--batch' '--skip-column-names' `
    -e "SELECT SCHEMA_NAME FROM INFORMATION_SCHEMA.SCHEMATA WHERE SCHEMA_NAME='$DatabaseName'"
  if (-not ($exists -join '').Trim()) {
    throw "La base destino '$DatabaseName' no existe. Creala antes (CREATE DATABASE) o ajusta -DatabaseName."
  }

  # Descomprimir el dump a un .sql temporal.
  $sqlPath = Join-Path $env:TEMP ("pqr-restore-{0}.sql" -f [Guid]::NewGuid().ToString('N'))
  Add-Type -AssemblyName System.IO.Compression
  $input = [System.IO.File]::OpenRead($dbFile)
  $output = [System.IO.File]::Create($sqlPath)
  $gzip = New-Object System.IO.Compression.GZipStream($input, [System.IO.Compression.CompressionMode]::Decompress)
  try { $gzip.CopyTo($output) } finally {
    $gzip.Dispose(); $output.Dispose(); $input.Dispose()
  }

  try {
    $sqlForward = $sqlPath.Replace('\', '/')
    & $client "--defaults-extra-file=$cnfPath" "--database=$DatabaseName" "--execute=source $sqlForward"
    if ($LASTEXITCODE -ne 0) { throw "La restauracion SQL termino con codigo $LASTEXITCODE." }
  } finally {
    Remove-Item -LiteralPath $sqlPath -Force -ErrorAction SilentlyContinue
  }
} finally {
  if (Test-Path $cnfPath) { Remove-Item -LiteralPath $cnfPath -Force }
}

# Archivos: renombrar lo existente y expandir el ZIP.
if (Test-Path $UploadsDir) {
  $existing = @(Get-ChildItem -LiteralPath $UploadsDir -Recurse -File -ErrorAction SilentlyContinue)
  if ($existing.Count -gt 0) {
    $stamp = Get-Date -Format 'yyyyMMdd_HHmmss'
    $renamed = "$UploadsDir.pre-restore-$stamp"
    Write-Host "Respaldo previo de archivos movido a: $renamed"
    Move-Item -LiteralPath $UploadsDir -Destination $renamed
  }
}
New-Item -ItemType Directory -Path $UploadsDir -Force | Out-Null
Expand-Archive -LiteralPath $zipFile -DestinationPath $UploadsDir -Force

# Verificacion de conteos contra el manifiesto.
$cnfPath2 = Join-Path $env:TEMP ("pqr-restore-check-{0}.cnf" -f [Guid]::NewGuid().ToString('N'))
@"
[client]
host=$dbHost
port=$dbPort
user=$dbUser
password="$dbPassword"
"@ | Set-Content -LiteralPath $cnfPath2 -Encoding ASCII
try {
  $after = & $client "--defaults-extra-file=$cnfPath2" '--batch' '--skip-column-names' `
    -e "SELECT COUNT(*) FROM cases" $DatabaseName
  $restoredFiles = @(Get-ChildItem -LiteralPath $UploadsDir -Recurse -File)
  Write-Host "Restauracion aplicada: casos en base=$($after -join '') (manifiesto: $($manifest.counts.cases)); archivos restaurados=$($restoredFiles.Count) (manifiesto: $($manifest.uploads.fileCount))"
  if ([int]($after -join '') -ne [int]$manifest.counts.cases) {
    throw 'El conteo de casos restaurado no coincide con el manifiesto. Revisar antes de reiniciar la API.'
  }
} finally {
  if (Test-Path $cnfPath2) { Remove-Item -LiteralPath $cnfPath2 -Force }
}

Write-Host 'Listo. Reinicia la API y verifica GET /health/ready.'
