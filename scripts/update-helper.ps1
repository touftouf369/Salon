# Installe une mise à jour de Salon (lancé par Salon, fenêtre cachée) :
# attend que Salon soit fermé, remplace le dossier de l'appli par celui de l'archive,
# puis relance Salon. En cas de souci, l'ancienne version est remise en place.
param([string]$Zip, [string]$AppDir, [string]$Exe, [int]$WaitPid)
$ErrorActionPreference = 'Stop'
$log = Join-Path $env:LOCALAPPDATA 'Salon-mise-a-jour.log'
function Log([string]$t) { Add-Content -Path $log -Value ("{0:yyyy-MM-dd HH:mm:ss}  {1}" -f (Get-Date), $t) -Encoding UTF8 }
$new = $AppDir + '.nouveau'
$old = $AppDir + '.ancien'
try {
  if ($WaitPid) { Wait-Process -Id $WaitPid -Timeout 30 -ErrorAction SilentlyContinue }
  Start-Sleep -Milliseconds 700
  foreach ($d in $new, $old) { if (Test-Path $d) { Remove-Item $d -Recurse -Force } }
  Expand-Archive -LiteralPath $Zip -DestinationPath $new -Force
  if (-not (Test-Path (Join-Path $new 'main.js')) -or -not (Test-Path (Join-Path $new 'package.json'))) { throw 'archive incomplète' }
  Rename-Item -LiteralPath $AppDir -NewName (Split-Path $old -Leaf)
  try { Rename-Item -LiteralPath $new -NewName (Split-Path $AppDir -Leaf) }
  catch { Rename-Item -LiteralPath $old -NewName (Split-Path $AppDir -Leaf); throw }
  Remove-Item $old -Recurse -Force -ErrorAction SilentlyContinue
  Remove-Item $Zip -Force -ErrorAction SilentlyContinue
  Log "Mise à jour installée depuis $Zip"
} catch {
  Log "Échec : $($_.Exception.Message)"
  if (-not (Test-Path $AppDir) -and (Test-Path $old)) { Rename-Item -LiteralPath $old -NewName (Split-Path $AppDir -Leaf) }
  if (Test-Path $new) { Remove-Item $new -Recurse -Force -ErrorAction SilentlyContinue }
}
Start-Process -FilePath $Exe -WorkingDirectory (Split-Path -Parent $Exe)
