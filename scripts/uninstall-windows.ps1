# Désinstalle Salon (copié dans le dossier de Salon sous le nom Desinstaller.ps1).
param([string]$Destination, [switch]$NoPrompt, [switch]$RemoveData)
$ErrorActionPreference = 'Stop'
$onWindows = ($PSVersionTable.PSEdition -eq 'Desktop') -or $IsWindows
if (-not $Destination) {
  # Le script est dans le dossier « outils » de Salon.
  $parent = Split-Path -Parent $PSScriptRoot
  if (Test-Path (Join-Path $parent 'Salon.exe')) { $Destination = $parent }
  else { $Destination = Join-Path $env:LOCALAPPDATA 'Programs\Salon' }
}

if (-not (Test-Path (Join-Path $Destination 'Salon.exe'))) {
  Write-Host "Salon n'est pas installé dans $Destination." -ForegroundColor Red
  exit 1
}
if (-not $NoPrompt) {
  $r = Read-Host 'Désinstaller Salon ? (O/N)'
  if ($r -notmatch '^\s*[oOyY]') { exit 0 }
}

Get-Process -Name 'Salon' -ErrorAction SilentlyContinue |
  Where-Object { $_.Path -and $_.Path.StartsWith($Destination, [StringComparison]::OrdinalIgnoreCase) } |
  Stop-Process -Force
Start-Sleep -Milliseconds 500

if ($onWindows) {
  $desktopLink = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Salon.lnk'
  if (Test-Path $desktopLink) { Remove-Item $desktopLink -Force }
  $menu = Join-Path ([Environment]::GetFolderPath('Programs')) 'Salon'
  if (Test-Path $menu) { Remove-Item $menu -Recurse -Force }
  # Lancement à l'ouverture de Windows
  Remove-ItemProperty -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -Name 'Salon' -ErrorAction SilentlyContinue
  $key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Salon'
  if (Test-Path $key) { Remove-Item $key -Recurse -Force }
}

# Données : ta liste, tes connexions aux plateformes.
$data = if ($env:APPDATA) { Join-Path $env:APPDATA 'Salon' } else { $null }
$wipe = $RemoveData
if (-not $NoPrompt -and $data -and (Test-Path $data)) {
  $r = Read-Host 'Effacer aussi ta liste et tes connexions ? (O/N, N les garde pour une réinstallation)'
  $wipe = $r -match '^\s*[oOyY]'
}
if ($wipe -and $data -and (Test-Path $data)) { Remove-Item $data -Recurse -Force }

# Ce script est dans le dossier à supprimer : on le supprime juste après sa fin.
if ($onWindows) {
  Start-Process -FilePath "$env:SystemRoot\System32\cmd.exe" -ArgumentList "/c timeout /t 2 /nobreak >nul & rmdir /s /q `"$Destination`"" -WindowStyle Hidden
} else {
  Remove-Item $Destination -Recurse -Force
}
Write-Host 'Salon est désinstallé.' -ForegroundColor Green
