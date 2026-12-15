# Registra la tarea diaria de respaldo completo (RNF-06) en el Programador de
# tareas de Windows. Ejecutar en PowerShell como administrador.
# Uso: powershell -ExecutionPolicy Bypass -File .\scripts\register-backup-task.ps1 [-At '02:00']
param(
  [string]$At = '02:00',
  [int]$RetentionDays = 14
)
$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$backupScript = Join-Path $root 'scripts\backup-pqr.ps1'
if (-not (Test-Path $backupScript)) { throw "No existe $backupScript" }

$action = New-ScheduledTaskAction `
  -Execute 'powershell.exe' `
  -Argument "-ExecutionPolicy Bypass -File `"$backupScript`" -RetentionDays $RetentionDays" `
  -WorkingDirectory $root
$trigger = New-ScheduledTaskTrigger -Daily -At $At
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -DontStopIfGoingOnBatteries

Register-ScheduledTask `
  -TaskName 'PQR Backup diario' `
  -Description 'Respaldo completo MariaDB + data/uploads (RNF-06)' `
  -Action $action `
  -Trigger $trigger `
  -Settings $settings `
  -Force | Out-Null

Write-Host "Tarea 'PQR Backup diario' registrada a las $At (retencion $RetentionDays dias)."
Write-Host 'Verifica con: Get-ScheduledTask -TaskName "PQR Backup diario"'
