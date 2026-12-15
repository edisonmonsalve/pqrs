# Respaldo lógico comprimido de la base local (mariadb-dump + gzip), con rotación.
# Uso: powershell -ExecutionPolicy Bypass -File .\scripts\backup-mariadb.ps1 [-Keep 7]
param(
  [int]$Keep = 7,
  [string]$OutDir = ''
)
$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
if (-not $OutDir) { $OutDir = Join-Path $root 'data\backups' }

$dump = @(
  'C:\Program Files\MariaDB 13.1\bin\mariadb-dump.exe',
  'C:\Program Files\MariaDB 11.4\bin\mariadb-dump.exe'
) | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $dump) {
  $command = Get-Command mariadb-dump.exe -ErrorAction SilentlyContinue
  if ($command) { $dump = $command.Source }
}
if (-not $dump) {
  throw 'No se encontró mariadb-dump.exe. Ajusta la ruta en scripts\backup-mariadb.ps1.'
}

$databaseUrl = $env:DATABASE_URL
if (-not $databaseUrl) {
  $envFile = Join-Path $root '.env'
  if (-not (Test-Path $envFile)) { throw 'No se encontró .env ni la variable DATABASE_URL.' }
  $line = Get-Content $envFile | Where-Object { $_ -match '^\s*DATABASE_URL\s*=' } | Select-Object -Last 1
  if (-not $line) { throw 'DATABASE_URL no está definida en .env.' }
  $databaseUrl = ($line -split '=', 2)[1].Trim().Trim('"').Trim("'")
}

$uri = [Uri]$databaseUrl
$userInfo = $uri.UserInfo.Split(':', 2)
$dbUser = [Uri]::UnescapeDataString($userInfo[0])
$dbPassword = if ($userInfo.Count -gt 1) { [Uri]::UnescapeDataString($userInfo[1]) } else { '' }
$dbHost = $uri.Host
$dbPort = if ($uri.Port -gt 0) { $uri.Port } else { 3306 }
$dbName = $uri.AbsolutePath.Trim('/')
if (-not $dbName) { throw 'DATABASE_URL no incluye el nombre de la base.' }

New-Item -ItemType Directory -Path $OutDir -Force | Out-Null
$stamp = Get-Date -Format 'yyyyMMdd_HHmmss'
$sqlPath = Join-Path $OutDir ("{0}_{1}.sql" -f $dbName, $stamp)
$gzPath = "$sqlPath.gz"
$cnfPath = Join-Path $env:TEMP ("pqr-mariadb-dump-{0}.cnf" -f [Guid]::NewGuid().ToString('N'))

@"
[client]
host=$dbHost
port=$dbPort
user=$dbUser
password="$dbPassword"
"@ | Set-Content -LiteralPath $cnfPath -Encoding ASCII

try {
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
  if ($LASTEXITCODE -ne 0) { throw "mariadb-dump terminó con código $LASTEXITCODE." }

  Add-Type -AssemblyName System.IO.Compression
  $input = [System.IO.File]::OpenRead($sqlPath)
  $output = [System.IO.File]::Create($gzPath)
  $gzip = New-Object System.IO.Compression.GZipStream(
    $output,
    [System.IO.Compression.CompressionLevel]::Optimal
  )
  try {
    $input.CopyTo($gzip)
  } finally {
    $gzip.Dispose()
    $output.Dispose()
    $input.Dispose()
  }
  Remove-Item -LiteralPath $sqlPath -Force
} finally {
  if (Test-Path $cnfPath) { Remove-Item -LiteralPath $cnfPath -Force }
  if (Test-Path $sqlPath) { Remove-Item -LiteralPath $sqlPath -Force }
}

$backups = @(
  Get-ChildItem -LiteralPath $OutDir -Filter ("{0}_*.sql.gz" -f $dbName) -File |
    Sort-Object LastWriteTime -Descending
)
if ($backups.Count -gt $Keep) {
  $backups | Select-Object -Skip $Keep | Remove-Item -Force
}

$sizeMb = [math]::Round((Get-Item -LiteralPath $gzPath).Length / 1MB, 2)
Write-Host "Respaldo creado: $gzPath ($sizeMb MB). Se conservan hasta $Keep respaldos."
