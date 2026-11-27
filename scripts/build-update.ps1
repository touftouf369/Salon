# Prépare les fichiers d'une version publiée sur GitHub, à partir d'un dossier Salon assemblé
# par build-package.ps1 : salon-app.zip (resources\app) et manifest.json.
param(
  [Parameter(Mandatory = $true)][string]$Package,   # ex. dist\Salon
  [Parameter(Mandatory = $true)][string]$ElectronVersion, # ex. 45.2.1+wvcus
  [Parameter(Mandatory = $true)][string]$Output
)
$ErrorActionPreference = 'Stop'
$app = Join-Path $Package 'resources\app'
if (-not (Test-Path (Join-Path $app 'main.js'))) { throw "Dossier de l'appli introuvable : $app" }
New-Item -ItemType Directory -Path $Output -Force | Out-Null
$zip = Join-Path $Output 'salon-app.zip'
if (Test-Path $zip) { Remove-Item $zip -Force }
Compress-Archive -Path (Join-Path $app '*') -DestinationPath $zip
$version = (Get-Content (Join-Path $app 'package.json') -Raw -Encoding UTF8 | ConvertFrom-Json).version
$sha = (Get-FileHash $zip -Algorithm SHA256).Hash.ToLower()
$m = [ordered]@{ version = $version; electron = $ElectronVersion; sha256 = $sha }
[IO.File]::WriteAllText((Join-Path $Output 'manifest.json'), ($m | ConvertTo-Json), (New-Object Text.UTF8Encoding $false))
Write-Host "Version $version prête : $zip ($sha)"
