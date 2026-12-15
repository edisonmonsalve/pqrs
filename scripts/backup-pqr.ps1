# Respaldo diario completo de la plataforma PQR (RNF-06): dump logico de
# MariaDB + copia ZIP de los archivos de correo (data/uploads), con manifiesto
# (conteos, tamanos y SHA-256) y retencion por antiguedad.
# Uso: powershell -ExecutionPolicy Bypass -File .\scripts\backup-pqr.ps1 [-RetentionDays 14] [-OutRoot <ruta>]
# Recomendado: detener la API (o pausar la ingesta) durante la copia para que
# la base y los archivos queden en el mismo instante logico.
param(
  [int]$RetentionDays = 14,
  [string]$OutRoot = '',
  [string]$UploadsDirOverride = ''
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
if (-not $OutRoot) { $OutRoot = Join-Path $root 'data\backups' }

$dump = Find-MariaTool 'mariadb-dump.exe'
$client = Find-MariaTool 'mariadb.exe'
if (-not $dump) { throw 'No se encontro mariadb-dump.exe. Ajusta la ruta en scripts\backup-pqr.ps1.' }
if (-not $client) { throw 'No se encontro mariadb.exe para los conteos del manifiesto.' }

$databaseUrl = Get-EnvValue 'DATABASE_URL'
if (-not $databaseUrl) { throw 'DATABASE_URL no esta definida en .env ni en el entorno.' }
$uri = [Uri]$databaseUrl
$userInfo = $uri.UserInfo.Split(':', 2)
$dbUser = [Uri]::UnescapeDataString($userInfo[0])
$dbPassword = if ($userInfo.Count -gt 1) { [Uri]::UnescapeDataString($userInfo[1]) } else { '' }
$dbHost = $uri.Host
$dbPort = if ($uri.Port -gt 0) { $uri.Port } else { 3306 }
$dbName = $uri.AbsolutePath.Trim('/')
if (-not $dbName) { throw 'DATABASE_URL no incluye el nombre de la base.' }

$uploadsDir = $UploadsDirOverride
if (-not $uploadsDir) {
  $uploadsDir = Get-EnvValue 'UPLOAD_DIR'
  if (-not $uploadsDir) { $uploadsDir = Join-Path $root 'data\uploads' }
  elseif (-not [System.IO.Path]::IsPathRooted($uploadsDir)) {
    $uploadsDir = Join-Path $root $uploadsDir
  }
}
if (-not (Test-Path $uploadsDir)) { throw "No existe el directorio de archivos: $uploadsDir" }

New-Item -ItemType Directory -Path $OutRoot -Force | Out-Null
$stamp = Get-Date -Format 'yyyyMMdd_HHmmss'
$backupDir = Join-Path $OutRoot $stamp
New-Item -ItemType Directory -Path $backupDir -Force | Out-Null

$cnfPath = Join-Path $env:TEMP ("pqr-backup-{0}.cnf" -f [Guid]::NewGuid().ToString('N'))
@"
[client]
host=$dbHost
port=$dbPort
user=$dbUser
password="$dbPassword"
"@ | Set-Content -LiteralPath $cnfPath -Encoding ASCII

try {
  # Conteos para el manifiesto (antes del dump).
  $countsRaw = & $client "--defaults-extra-file=$cnfPath" '--batch' '--skip-column-names' `
    -e "SELECT (SELECT COUNT(*) FROM cases),(SELECT COUNT(*) FROM email_messages),(SELECT COUNT(*) FROM attachments),(SELECT COUNT(*) FROM users)" $dbName
  if ($LASTEXITCODE -ne 0) { throw 'No se pudieron obtener los conteos de la base.' }
  $countParts = ($countsRaw -join '').Split("`t")
  $counts = @{
    cases = [int]$countParts[0]
    email_messages = [int]$countParts[1]
    attachments = [int]$countParts[2]
    users = [int]$countParts[3]
  }

  # Dump logico -> .sql -> .sql.gz
  $sqlPath = Join-Path $backupDir 'db.sql'
  & $dump "--defaults-extra-file=$cnfPath" `
    '--single-transaction' `
    '--quick' `
    '--routines' `
    '--triggers' `
    '--events' `
    '--hex-blob' `
    '--default-character-set=utf8mb4' `
    "--result-file=$sqlPath" `
    $dbName
  if ($LASTEXITCODE -ne 0) { throw "mariadb-dump termino con codigo $LASTEXITCODE." }

  Add-Type -AssemblyName System.IO.Compression
  $gzipPath = Join-Path $backupDir 'db.sql.gz'
  $input = [System.IO.File]::OpenRead($sqlPath)
  $output = [System.IO.File]::Create($gzipPath)
  $gzip = New-Object System.IO.Compression.GZipStream(
    $output,
    [System.IO.Compression.CompressionLevel]::Optimal
  )
  try { $input.CopyTo($gzip) } finally {
    $gzip.Dispose(); $output.Dispose(); $input.Dispose()
  }
  Remove-Item -LiteralPath $sqlPath -Force
} finally {
  if (Test-Path $cnfPath) { Remove-Item -LiteralPath $cnfPath -Force }
}

# Copia de archivos de correo (ZIP del arbol completo).
$uploadFiles = @(Get-ChildItem -LiteralPath $uploadsDir -Recurse -File)
$uploadBytes = ($uploadFiles | Measure-Object -Property Length -Sum).Sum
$zipPath = Join-Path $backupDir 'uploads.zip'
Compress-Archive -Path (Join-Path $uploadsDir '*') -DestinationPath $zipPath -CompressionLevel Optimal

# Manifiesto con hashes.
$gitCommit = ''
try { $gitCommit = (git -C $root rev-parse HEAD 2>$null) } catch { $gitCommit = '' }
$dbHash = (Get-FileHash -LiteralPath (Join-Path $backupDir 'db.sql.gz') -Algorithm SHA256).Hash
$zipHash = (Get-FileHash -LiteralPath $zipPath -Algorithm SHA256).Hash
$manifest = @{
  createdAt = (Get-Date).ToUniversalTime().ToString('o')
  database = $dbName
  counts = $counts
  uploads = @{
    sourceDir = $uploadsDir
    fileCount = $uploadFiles.Count
    bytes = [long]$uploadBytes
  }
  artifacts = @{
    db = @{
      file = 'db.sql.gz'
      bytes = (Get-Item -LiteralPath (Join-Path $backupDir 'db.sql.gz')).Length
      sha256 = $dbHash
    }
    uploads = @{
      file = 'uploads.zip'
      bytes = (Get-Item -LiteralPath $zipPath).Length
      sha256 = $zipHash
    }
  }
  gitCommit = $gitCommit
  note = 'Restaurar con scripts\restore-pqr.ps1. Detener la API antes de restaurar.'
}
$manifest | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath (Join-Path $backupDir 'manifest.json') -Encoding UTF8

# Retencion: carpetas con formato de sello mas viejas que RetentionDays.
$cutoff = (Get-Date).AddDays(-$RetentionDays)
Get-ChildItem -LiteralPath $OutRoot -Directory |
  Where-Object { $_.Name -match '^\d{8}_\d{6}$' -and $_.LastWriteTime -lt $cutoff } |
  ForEach-Object {
    Write-Host "Retencion: eliminando respaldo viejo $($_.FullName)"
    Remove-Item -LiteralPath $_.FullName -Recurse -Force
  }

Write-Host "Respaldo completo creado: $backupDir"
Write-Host "  Base: $($counts.cases) casos, $($counts.email_messages) correos, $($counts.attachments) adjuntos"
Write-Host "  Archivos: $($uploadFiles.Count) ($([math]::Round($uploadBytes / 1MB, 1)) MB) -> uploads.zip"
Write-Host 'Verificacion posterior: powershell -ExecutionPolicy Bypass -File .\scripts\restore-pqr.ps1 -BackupDir <ruta> (dry-run)'
