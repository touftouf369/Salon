# Assemble le dossier « Salon » prêt à lancer : Salon.exe + l'appli + les outils.
#   -ElectronDist : dossier d'Electron castLabs pour Windows (electron.exe, electron.exe.sig…)
#   -Output       : dossier à créer (ex. dist\Salon)
# Utilisé par « Installer Salon.bat » (version source) et pour fabriquer le zip Windows.
param(
  [Parameter(Mandatory = $true)][string]$ElectronDist,
  [Parameter(Mandatory = $true)][string]$Output
)
$ErrorActionPreference = 'Stop'
$src = Split-Path -Parent $PSScriptRoot

function Npm {
  $exe = Get-Command npm -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $exe) { throw 'npm est introuvable.' }
  $eap = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
  try { & $exe.Source @args } finally { $ErrorActionPreference = $eap }
}
function Ecrire([string]$path, [string]$text, [bool]$bom) {
  [IO.File]::WriteAllText($path, $text, (New-Object Text.UTF8Encoding $bom))
}

if (-not (Test-Path (Join-Path $ElectronDist 'electron.exe'))) { throw "electron.exe est introuvable dans $ElectronDist." }
if (Test-Path $Output) { Remove-Item $Output -Recurse -Force }
New-Item -ItemType Directory -Path $Output -Force | Out-Null

# 1. Electron castLabs → Salon.exe (sans le modifier : sa signature reste valable)
Copy-Item (Join-Path $ElectronDist '*') $Output -Recurse -Force
Rename-Item (Join-Path $Output 'electron.exe') 'Salon.exe'
if (Test-Path (Join-Path $Output 'electron.exe.sig')) { Rename-Item (Join-Path $Output 'electron.exe.sig') 'Salon.exe.sig' }
$defaultApp = Join-Path $Output 'resources\default_app.asar'
if (Test-Path $defaultApp) { Remove-Item $defaultApp -Force }

# 2. L'appli Salon dans resources\app (Electron la lance automatiquement)
$app = Join-Path $Output 'resources\app'
New-Item -ItemType Directory -Path $app -Force | Out-Null
foreach ($f in 'main.js', 'services.js', 'catalog.js', 'availability.js', 'playback.js', 'diag.js', 'update.js', 'frdates.js', 'player.js', 'preload-shell.js', 'preload-salon.js', 'preload-platform.js', 'shell.html', 'notifs.html', 'mini.html', 'icone.ico') {
  Copy-Item (Join-Path $src $f) $app
}
Copy-Item (Join-Path $src 'salon') $app -Recurse
$pkg = Get-Content (Join-Path $src 'package.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$pkg.PSObject.Properties.Remove('scripts')
$pkg.PSObject.Properties.Remove('devDependencies')
Ecrire (Join-Path $app 'package.json') ($pkg | ConvertTo-Json -Depth 10) $false

# Modules nécessaires au fonctionnement seulement (s'il y en a)
if ($pkg.dependencies -and (Test-Path (Join-Path $src 'node_modules'))) {
  $mods = Join-Path $app 'node_modules'
  New-Item -ItemType Directory -Path $mods -Force | Out-Null
  Push-Location $src
  try { $prod = Npm ls --omit=dev --all --parseable 2>$null } finally { Pop-Location }
  $root = (Resolve-Path (Join-Path $src 'node_modules')).Path
  foreach ($line in $prod) {
    if (-not $line -or -not $line.StartsWith($root)) { continue }
    $rel = $line.Substring($root.Length).TrimStart('\', '/')
    if ($rel -notmatch '^(@[^\\/]+[\\/])?[^\\/]+$') { continue }
    if ($rel -eq 'electron') { continue }
    $target = Join-Path $mods $rel
    New-Item -ItemType Directory -Path (Split-Path -Parent $target) -Force | Out-Null
    Copy-Item $line $target -Recurse -Force
  }
}

# 3. Outils : installation, désinstallation, signature
$outils = Join-Path $Output 'outils'
New-Item -ItemType Directory -Path $outils -Force | Out-Null
Copy-Item (Join-Path $PSScriptRoot 'installer-package.ps1') (Join-Path $outils 'Installer.ps1')
Copy-Item (Join-Path $PSScriptRoot 'uninstall-windows.ps1') (Join-Path $outils 'Desinstaller.ps1')
Copy-Item (Join-Path $PSScriptRoot 'sign-windows.ps1') (Join-Path $outils 'Signer.ps1')
Copy-Item (Join-Path $PSScriptRoot 'update-helper.ps1') (Join-Path $outils 'MettreAJour.ps1')
Copy-Item (Join-Path $src 'icone.ico') (Join-Path $outils 'icone.ico')
# Empreinte de la signature castLabs d'origine (« développement ») : Salon la compare
# pour savoir si la signature pour Netflix a été faite.
$sigFile = Join-Path $Output 'Salon.exe.sig'
if (Test-Path $sigFile) {
  $hash = (Get-FileHash $sigFile -Algorithm SHA256).Hash.ToLower()
  [IO.File]::WriteAllText((Join-Path $outils 'signature-dev.sha256'), $hash, (New-Object Text.UTF8Encoding $false))
}
$bat = "@echo off`r`ntitle {0}`r`npowershell -NoProfile -ExecutionPolicy Bypass -File `"%~dp0outils\{1}`"`r`necho.`r`npause`r`n"
[IO.File]::WriteAllText((Join-Path $Output 'Installer Salon.bat'), ($bat -f 'Installation de Salon', 'Installer.ps1'), [Text.Encoding]::ASCII)
[IO.File]::WriteAllText((Join-Path $Output 'Signer Salon pour Netflix.bat'), ($bat -f 'Signature de Salon pour Netflix', 'Signer.ps1'), [Text.Encoding]::ASCII)
Copy-Item (Join-Path $src 'LISEZMOI.txt') $Output

Write-Host "Dossier prêt : $Output"
