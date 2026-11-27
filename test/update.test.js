const test = require("node:test");
const assert = require("node:assert");
const { newer, sameElectron, validRepo, readRelease, checkManifest } = require("../update");

test("mises à jour : comparaison de versions et lecture d'une release", () => {
  assert.equal(newer("2.2.0", "2.1.4"), true);
  assert.equal(newer("v2.10.0", "2.9.3"), true);
  assert.equal(newer("2.1.4", "2.1.4"), false);
  assert.equal(newer("2.1.3", "2.1.4"), false);
  assert.equal(sameElectron("45.2.1+wvcus", "45.2.1"), true);
  assert.equal(sameElectron("46.0.0", "45.2.1"), false);
  assert.equal(validRepo("exemple/salon"), true);
  assert.equal(validRepo("https://github.com/exemple/salon"), false);
  const assets = [{ name: "manifest.json", url: "m" }, { name: "salon-app.zip", url: "z" }];
  const r = readRelease({ tag_name: "v2.2.0", body: "Nouveautés", html_url: "https://github.com/x/y/releases/tag/v2.2.0", assets }, "2.1.4");
  assert.equal(r.state, "available"); assert.equal(r.version, "2.2.0"); assert.equal(r.zip.url, "z");
  assert.equal(readRelease({ tag_name: "v2.1.4", assets }, "2.1.4").state, "uptodate");
  assert.equal(readRelease({ tag_name: "v3.0.0", assets: [] }, "2.1.4").state, "full");
  const sha = "a".repeat(64);
  assert.equal(checkManifest({ version: "2.2.0", sha256: sha, electron: "45.2.1+wvcus" }, "2.2.0", "45.2.1"), null);
  assert.equal(checkManifest({ version: "2.2.0", sha256: sha, electron: "46.0.0" }, "2.2.0", "45.2.1"), "electron");
  assert.equal(checkManifest({ version: "2.1.0", sha256: sha, electron: "45.2.1" }, "2.2.0", "45.2.1"), "manifeste d'une autre version");
});

test("mises à jour : manifeste du dossier maj du dépôt", () => {
  const { readManifest } = require("../update");
  const sha = "b".repeat(64);
  assert.equal(readManifest({ version: "2.3.0", electron: "45.2.1+wvcus", sha256: sha }, "2.2.9", "45.2.1", "https://github.com/x/y").state, "available");
  assert.equal(readManifest({ version: "2.2.9", electron: "45.2.1", sha256: sha }, "2.2.9", "45.2.1").state, "uptodate");
  assert.equal(readManifest({ version: "3.0.0", electron: "46.0.0", sha256: sha }, "2.2.9", "45.2.1").state, "full");
  assert.equal(readManifest({ version: "2.3.0", electron: "45.2.1" }, "2.2.9", "45.2.1").state, "error");
  assert.equal(readManifest(null, "2.2.9", "45.2.1").state, "error");
});
