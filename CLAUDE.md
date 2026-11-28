# Consignes pour Claude

## Publier une mise à jour de Salon

Le propriétaire du dépôt autorise Claude à **fusionner lui-même sur `main`** ses changements de Salon,
sans attendre de validation, **à condition que tous les tests passent** (`npm test`).

Avant de fusionner :
1. Augmenter `version` dans `package.json` (ex. 2.2.12 → 2.2.13). Salon ne voit une mise à jour que si
   la version de `maj/manifest.json` sur `main` est plus récente que la sienne.
2. Régénérer `maj/salon-app.zip` : mêmes fichiers que le zip actuel, copiés depuis le dépôt, avec un
   `package.json` sans `scripts`. Puis `maj/manifest.json` : `version`, `electron` inchangé
   (`45.2.1+wvcus`), `sha256` du zip et `notes` en français.
3. Vérifier que le zip correspond au dépôt et que `npm test` passe.

Salon télécharge la mise à jour tout seul et l'installe au lancement suivant (réglage « Installer les
mises à jour automatiquement »). Ne jamais changer la version d'Electron sans le dire : cela impose une
réinstallation complète et une nouvelle signature castLabs.
