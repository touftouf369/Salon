// Installe Electron castLabs : la version d'Electron qui sait lire les vidéos
// protégées (Widevine), indispensable pour Netflix, Disney+, Prime Video et myCANAL.
// castLabs publie ses versions sur GitHub : on prend la plus récente.
import { execSync } from "node:child_process";

const API = "https://api.github.com/repos/castlabs/electron-releases/releases?per_page=40";

const res = await fetch(API, { headers: { "User-Agent": "salon-desktop-setup", Accept: "application/vnd.github+json" } });
if (!res.ok) {
  console.error(`GitHub a répondu ${res.status}. Réessaie dans quelques minutes.`);
  process.exit(1);
}
const releases = await res.json();
const tag = releases
  .filter((r) => !r.prerelease && !r.draft && /^v\d+\.\d+\.\d+\+wvcus$/.test(r.tag_name))
  .map((r) => r.tag_name)
  .sort((a, b) => {
    const pa = a.slice(1).split("+")[0].split(".").map(Number);
    const pb = b.slice(1).split("+")[0].split(".").map(Number);
    for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pb[i] - pa[i];
    return 0;
  })[0];

if (!tag) {
  console.error("Aucune version castLabs trouvée sur GitHub.");
  process.exit(1);
}
console.log(`Installation d'Electron castLabs ${tag}…`);
execSync(`npm install --save-dev --no-audit --no-fund "https://github.com/castlabs/electron-releases#${tag}"`, { stdio: "inherit" });
console.log("\nC'est prêt. Lance l'appli avec : npm start");
