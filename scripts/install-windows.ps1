# Version source : prépare Salon sur ton ordinateur, puis l'installe.
# (Le zip « Salon-Windows » contient déjà Salon.exe : pas besoin de ce script.)
# Lancé par « Installer Salon.bat » à la racine du projet.
param([switch]$NoPrompt)
$ErrorActionPreference = 'Stop'
$src = Split-Path -Parent $PSScriptRoot

function Etape([string]$t) { Write-Host ''; Write-Host "== $t" -ForegroundColor Cyan }
function Npm {
  $exe = Get-Command npm -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $exe) { throw 'npm est introuvable.' }
  $eap = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
  try { & $exe.Source @args } finally { $ErrorActionPreference = $eap }
}

try {
  Etape 'Vérification de Node.js'
  if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Host "Node.js n'est pas installé. Il sert seulement à préparer Salon."
    $ok = $false
    if (-not $NoPrompt -and (Get-Command winget -ErrorAction SilentlyContinue)) { $ok = (Read-Host "L'installer maintenant avec winget ? (O/N)") -match '^\s*[oOyY]' }
    if ($ok) {
      winget install --id OpenJS.NodeJS.LTS -e --accept-source-agreements --accept-package-agreements
      $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
    }
    if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
      throw "Node.js est introuvable. Installe la version LTS depuis https://nodejs.org, puis relance « Installer Salon »."
    }
  }
  $nodeVersion = (node -v).Trim()
  if ([int]($nodeVersion.TrimStart('v').Split('.')[0]) -lt 20) { throw "Node.js $nodeVersion est trop ancien : il faut la version 20 ou plus récente." }
  Write-Host "Node.js $nodeVersion"

  Push-Location $src
  try {
    Etape 'Installation des dépendances'
    Npm install --no-audit --no-fund
    if ($LASTEXITCODE) { throw 'npm install a échoué (voir les messages au-dessus).' }
    Etape 'Téléchargement d''Electron castLabs (lecture protégée, environ 150 Mo)'
    Npm run setup
    if ($LASTEXITCODE) { throw "L'installation d'Electron castLabs a échoué (voir les messages au-dessus)." }
  } finally { Pop-Location }

  Etape 'Assemblage de Salon'
  $out = Join-Path $src 'dist\Salon'
  & (Join-Path $PSScriptRoot 'build-package.ps1') -ElectronDist (Join-Path $src 'node_modules\electron\dist') -Output $out

  & (Join-Path $out 'outils\Installer.ps1')
  exit $LASTEXITCODE
} catch {
  Write-Host ''
  Write-Host "Installation interrompue : $($_.Exception.Message)" -ForegroundColor Red
  exit 1
}
