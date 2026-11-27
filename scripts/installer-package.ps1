# Installe Salon (dossier déjà prêt, avec Salon.exe) comme un programme Windows,
# sans droits administrateur :
#   %LOCALAPPDATA%\Programs\Salon\Salon.exe
#   + raccourcis Bureau et menu Démarrer, + entrée dans « Applications installées ».
# Relancer l'installation d'une version plus récente met Salon à jour (ta liste,
# tes connexions sont gardées : elles sont dans %APPDATA%\Salon).
param([string]$Destination, [switch]$NoShortcuts, [switch]$NoLaunch, [switch]$NoPrompt)
$ErrorActionPreference = 'Stop'
$onWindows = ($PSVersionTable.PSEdition -eq 'Desktop') -or $IsWindows
if (-not $Destination) { $Destination = Join-Path $env:LOCALAPPDATA 'Programs\Salon' }
$from = Split-Path -Parent $PSScriptRoot   # dossier qui contient Salon.exe
$dest = $Destination

try {
  if (-not (Test-Path (Join-Path $from 'Salon.exe'))) { throw "Salon.exe est introuvable dans $from." }
  $same = (Resolve-Path $from).Path.TrimEnd('\', '/') -eq ([IO.Path]::GetFullPath($dest)).TrimEnd('\', '/')

  if (-not $same) {
    Write-Host "== Installation dans $dest" -ForegroundColor Cyan
    Get-Process -Name 'Salon' -ErrorAction SilentlyContinue |
      Where-Object { $_.Path -and $_.Path.StartsWith($dest, [StringComparison]::OrdinalIgnoreCase) } |
      Stop-Process -Force
    Start-Sleep -Milliseconds 500
    if (Test-Path $dest) { Remove-Item $dest -Recurse -Force }
    New-Item -ItemType Directory -Path $dest -Force | Out-Null
    Copy-Item (Join-Path $from '*') $dest -Recurse -Force
  }

  $exe = Join-Path $dest 'Salon.exe'
  $icon = Join-Path $dest 'outils\icone.ico'
  if ($onWindows -and -not $NoShortcuts) {
    Write-Host '== Raccourcis' -ForegroundColor Cyan
    $ws = New-Object -ComObject WScript.Shell
    function Raccourci([string]$path, [string]$target, [string]$arguments, [string]$description) {
      $s = $ws.CreateShortcut($path)
      $s.TargetPath = $target
      $s.Arguments = $arguments
      $s.WorkingDirectory = $dest
      $s.IconLocation = "$icon,0"
      $s.Description = $description
      $s.Save()
    }
    $ps = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    $uninstall = Join-Path $dest 'outils\Desinstaller.ps1'
    $menu = Join-Path ([Environment]::GetFolderPath('Programs')) 'Salon'
    New-Item -ItemType Directory -Path $menu -Force | Out-Null
    Raccourci (Join-Path ([Environment]::GetFolderPath('Desktop')) 'Salon.lnk') $exe '' 'Salon'
    Raccourci (Join-Path $menu 'Salon.lnk') $exe '' 'Salon'
    Raccourci (Join-Path $menu 'Désinstaller Salon.lnk') $ps "-NoProfile -ExecutionPolicy Bypass -File `"$uninstall`"" 'Désinstaller Salon'
    Write-Host 'Bureau et menu Démarrer : Salon'

    $version = ''
    try { $version = [string]((Get-Content (Join-Path $dest 'resources\app\package.json') -Raw -Encoding UTF8 | ConvertFrom-Json).version) } catch {}
    $key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Salon'
    New-Item -Path $key -Force | Out-Null
    $size = [int]((Get-ChildItem $dest -Recurse -File | Measure-Object Length -Sum).Sum / 1KB)
    $values = @{
      DisplayName = 'Salon'; DisplayVersion = $version; Publisher = 'Salon'
      DisplayIcon = $icon; InstallLocation = $dest
      UninstallString = "`"$ps`" -NoProfile -ExecutionPolicy Bypass -File `"$uninstall`""
    }
    foreach ($k in $values.Keys) { New-ItemProperty -Path $key -Name $k -Value $values[$k] -PropertyType String -Force | Out-Null }
    New-ItemProperty -Path $key -Name 'EstimatedSize' -Value $size -PropertyType DWord -Force | Out-Null
    New-ItemProperty -Path $key -Name 'NoModify' -Value 1 -PropertyType DWord -Force | Out-Null
    New-ItemProperty -Path $key -Name 'NoRepair' -Value 1 -PropertyType DWord -Force | Out-Null
  }

  Write-Host ''
  Write-Host 'Salon est installé.' -ForegroundColor Green
  Write-Host "Programme : $exe"
  Write-Host 'Lance-le depuis le raccourci « Salon » du Bureau ou du menu Démarrer.'
  Write-Host 'Netflix refuse de lire ? Lance « Signer Salon pour Netflix » (menu Démarrer > Salon, ou le dossier de Salon).'

  if ($onWindows -and -not $NoLaunch) { Start-Process $exe -WorkingDirectory $dest }
  exit 0
} catch {
  Write-Host ''
  Write-Host "Installation interrompue : $($_.Exception.Message)" -ForegroundColor Red
  exit 1
}
