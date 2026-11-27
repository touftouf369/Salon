// Mises à jour de Salon depuis les « releases » d'un dépôt GitHub.
// Chaque version publie deux fichiers : salon-app.zip (le dossier resources\app) et
// manifest.json { version, electron, sha256 }. Si la version d'Electron change, il faut
// retélécharger Salon en entier (Salon.exe change, et sa signature castLabs avec).

// « 2.10.0 » > « 2.9.3 » ; préfixe v accepté
function newer(a, b) {
  const p = (v) => String(v || "").replace(/^v/i, "").split(/[.+-]/).slice(0, 3).map((x) => parseInt(x, 10) || 0);
  const x = p(a), y = p(b);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}
const sameElectron = (a, b) => String(a || "").split("+")[0] === String(b || "").split("+")[0];
const validRepo = (r) => /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(String(r || ""));

// Analyse la réponse de /releases/latest
function readRelease(rel, current) {
  if (!rel || typeof rel !== "object" || !rel.tag_name) return { state: "error", reason: "réponse inattendue de GitHub" };
  const version = String(rel.tag_name).replace(/^v/i, "");
  const find = (n) => (rel.assets || []).find((a) => a && a.name === n) || null;
  const info = { version, notes: String(rel.body || "").slice(0, 600), page: /^https:\/\/github\.com\//.test(rel.html_url || "") ? rel.html_url : null };
  if (!newer(version, current)) return { state: "uptodate", ...info };
  const manifest = find("manifest.json"), zip = find("salon-app.zip");
  if (!manifest || !zip) return { state: "full", ...info };
  return { state: "available", ...info, manifest, zip };
}

// Le manifeste doit correspondre à la version publiée
function checkManifest(m, version, electron) {
  if (!m || typeof m !== "object") return "manifeste illisible";
  if (String(m.version || "") !== version) return "manifeste d'une autre version";
  if (!/^[a-f0-9]{64}$/.test(String(m.sha256 || ""))) return "empreinte manquante";
  if (!sameElectron(m.electron, electron)) return "electron";
  return null;
}

// Lit maj/manifest.json du dépôt : { version, electron, sha256, notes? }
function readManifest(m, current, electron, page) {
  if (!m || typeof m !== "object" || !m.version) return { state: "error", reason: "manifeste illisible" };
  const version = String(m.version).replace(/^v/i, "");
  const info = { version, notes: String(m.notes || "").slice(0, 600), page: page || null };
  if (!newer(version, current)) return { state: "uptodate", ...info };
  const bad = checkManifest({ ...m, version }, version, electron);
  if (bad === "electron") return { state: "full", ...info };
  if (bad) return { state: "error", reason: bad, ...info };
  return { state: "available", ...info, sha256: m.sha256 };
}

module.exports = { readManifest, newer, sameElectron, validRepo, readRelease, checkManifest };
