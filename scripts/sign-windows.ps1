# Signe Salon pour les vidéos protégées avec le service gratuit de castLabs (EVS).
# Electron castLabs est livré avec une signature « développement » que Netflix et
# Disney+ refusent (erreurs E100 et 83). Ce script la remplace par une signature
# liée à TON compte EVS (gratuit). À refaire après chaque mise à jour de Salon.
param([string]$Destination, [switch]$Auto)
$ErrorActionPreference = 'Stop'
$installed = Join-Path $env:LOCALAPPDATA 'Programs\Salon'
if (-not $Destination) {
  # Le script est dans le dossier « outils » de Salon.
  $parent = Split-Path -Parent $PSScriptRoot
  if (Test-Path (Join-Path $parent 'Salon.exe')) { $Destination = $parent } else { $Destination = $installed }
}
function Etape([string]$t) { Write-Host ''; Write-Host "== $t" -ForegroundColor Cyan }
function Info([string]$t) { Write-Host $t -ForegroundColor Yellow }
function Oui([string]$q) { return (Read-Host "$q (O/N)") -match '^\s*[oOyY]' }
function Py { $eap = $ErrorActionPreference; $ErrorActionPreference = 'Continue'; try { & $script:py @script:pyArgs @args } finally { $ErrorActionPreference = $eap } }
function TrouverPython {
  foreach ($c in @(@('py', '-3'), @('python'), @('python3'))) {
    $cmd = Get-Command $c[0] -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $cmd) { continue }
    if ($cmd.Source -like '*WindowsApps*') { continue } # raccourci du Microsoft Store, pas un vrai Python
    $script:py = $cmd.Source; $script:pyArgs = @($c | Select-Object -Skip 1); return $true
  }
  return $false
}
function ConseilsCompte {
  Write-Host ''
  Info 'L''outil de castLabs va poser ces questions (en anglais) :'
  Info '  E-mail Address : ton e-mail (le code de confirmation y sera envoyé).'
  Info '  First Name / Last Name : ton prénom et ton nom.'
  Info '  Organization : mets un point  .'
  Info '  Account Name : UN SEUL MOT, SANS ESPACE (lettres, chiffres, - _ .), ex. SalonMaison'
  Info '  Password : 8 caractères ou plus, avec majuscule, minuscule, chiffre et symbole.'
  Info '             Rien ne s''affiche quand tu tapes, c''est normal.'
  Info '  Code : le code reçu par e-mail (regarde aussi les courriers indésirables).'
  Write-Host ''
}

# Mode automatique (lancé par Salon après une mise à jour) : aucune question, aucune
# fenêtre ; utilise le compte EVS déjà connecté. Codes de sortie : 0 signé, 3 pas de
# Python, 4 outil castLabs introuvable, 5 signature refusée (compte à reconnecter), 6 vérification.
if ($Auto) {
  if (-not (Test-Path (Join-Path $Destination 'Salon.exe'))) { exit 2 }
  if (-not (TrouverPython)) { Write-Output 'Python introuvable'; exit 3 }
  Py -m pip install --user --upgrade --quiet castlabs-evs
  if ($LASTEXITCODE) { Py -m pip install --upgrade --quiet castlabs-evs }
  if ($LASTEXITCODE) { Write-Output 'Outil castLabs introuvable'; exit 4 }
  Py -m castlabs_evs.vmp -n sign-pkg $Destination
  if ($LASTEXITCODE) { exit 5 }
  Py -m castlabs_evs.vmp -n verify-pkg $Destination
  if ($LASTEXITCODE) { exit 6 }
  exit 0
}

try {
  if (-not (Test-Path (Join-Path $Destination 'Salon.exe'))) { throw "Salon n'est pas installé dans $Destination." }
  # Salon installé : c'est toujours cette copie qu'on signe (celle du raccourci du Bureau),
  # même si l'assistant est lancé depuis un autre dossier (ex. Téléchargements).
  $full = [IO.Path]::GetFullPath($Destination).TrimEnd('\', '/')
  if ($full -ne [IO.Path]::GetFullPath($installed).TrimEnd('\', '/') -and (Test-Path (Join-Path $installed 'Salon.exe'))) {
    Info "Lancé depuis : $full"
    Info "Salon est installé : c'est la copie installée qui sera signée (celle de ton raccourci)."
    $Destination = $installed
  }
  Write-Host ''
  Write-Host "Signature de Salon : $Destination" -ForegroundColor Green
  Write-Host 'Étapes : Python (si besoin), compte castLabs EVS gratuit, signature, vérification.'

  Etape 'Python'
  if (-not (TrouverPython)) {
    Write-Host "Python n'est pas installé. Il sert seulement à lancer l'outil de signature de castLabs."
    if ((Get-Command winget -ErrorAction SilentlyContinue) -and (Oui "L'installer maintenant avec winget ?")) {
      winget install --id Python.Python.3.12 -e --scope user --accept-source-agreements --accept-package-agreements
      $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
    }
    if (-not (TrouverPython)) { throw "Python est introuvable. Installe-le depuis https://www.python.org (coche « Add python.exe to PATH »), puis relance « Signer Salon pour Netflix »." }
  }
  Write-Host "Python : $script:py"

  Etape 'Outil de signature castLabs'
  Py -m pip install --user --upgrade --quiet castlabs-evs
  if ($LASTEXITCODE) { Py -m pip install --upgrade --quiet castlabs-evs }
  if ($LASTEXITCODE) { throw "L'installation de l'outil castLabs a échoué (voir au-dessus)." }

  Etape 'Fermeture de Salon'
  Get-Process -Name 'Salon' -ErrorAction SilentlyContinue |
    Where-Object { $_.Path -and $_.Path.StartsWith($Destination, [StringComparison]::OrdinalIgnoreCase) } |
    Stop-Process -Force
  Start-Sleep -Milliseconds 800

  Etape 'Signature'
  Info 'Si un mot de passe est demandé, c''est celui de ton compte EVS. Pas encore de compte ? Appuie sur Entrée.'
  Py -m castlabs_evs.vmp sign-pkg $Destination
  $signed = ($LASTEXITCODE -eq 0)
  $essais = 0
  :menu while (-not $signed -and $essais -lt 8) {
    $essais++
    Write-Host ''
    Write-Host 'La signature demande un compte castLabs EVS valide. Que veux-tu faire ?' -ForegroundColor Cyan
    Write-Host '  1  Créer un compte (première fois)'
    Write-Host '  2  Me reconnecter à mon compte existant'
    Write-Host '  3  Saisir le code de confirmation reçu par e-mail'
    Write-Host '  4  Renvoyer le code de confirmation'
    Write-Host '  5  Mot de passe oublié'
    Write-Host '  6  Abandonner'
    $c = (Read-Host 'Ton choix (1-6)').Trim()
    switch ($c) {
      '1' { ConseilsCompte; Py -m castlabs_evs.account signup }
      '2' { Py -m castlabs_evs.account reauth }
      '3' { Py -m castlabs_evs.account confirm-signup }
      '4' { Py -m castlabs_evs.account resend }
      '5' { Py -m castlabs_evs.account reset; if ($LASTEXITCODE -eq 0) { Info 'Saisis maintenant le code reçu et ton nouveau mot de passe :'; Py -m castlabs_evs.account confirm-reset } }
      '6' { throw 'Abandon. Relance « Signer Salon pour Netflix » quand tu veux.' }
      default { Write-Host 'Choix inconnu : tape un chiffre de 1 à 6.'; continue menu }
    }
    if ($LASTEXITCODE) { Write-Host ''; Write-Host 'Cette étape a échoué (voir le message au-dessus). Tu peux réessayer.' -ForegroundColor Red; continue menu }
    Etape 'Signature'
    Py -m castlabs_evs.vmp sign-pkg $Destination
    $signed = ($LASTEXITCODE -eq 0)
  }
  if (-not $signed) { throw 'La signature a échoué (voir au-dessus).' }

  Etape 'Vérification'
  Py -m castlabs_evs.vmp verify-pkg $Destination
  if ($LASTEXITCODE) { throw "La signature n'est pas valide (voir au-dessus)." }

  Write-Host ''
  Write-Host 'Salon est signé pour Netflix et Disney+.' -ForegroundColor Green
  Start-Process (Join-Path $Destination 'Salon.exe') -WorkingDirectory $Destination
} catch {
  Write-Host ''
  Write-Host "Signature interrompue : $($_.Exception.Message)" -ForegroundColor Red
}
