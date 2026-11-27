const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { parse, primeCadence } = require("../frdates");
const now = new Date(2026, 10, 26, 10, 0).getTime(); // jeudi 26 novembre 2026
const day = (ms) => new Date(ms).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

test("dates France : phrases des plateformes", () => {
  const txt = [
    "Percy Jackson et les Olympiens", "Nouvel épisode le vendredi", "Saison 3 · 2026 · Aventure",
    "Bientôt disponible : 12 déc.", "Nouvelle saison le 3 janvier", "Prochain épisode : mercredi 2 décembre à 9 h",
    "Nouveaux épisodes tous les mardis", "Disponible le 4 décembre 2027",
    "Bientôt la ville se retrouve envahie par des insectes", // pas de date : ignoré
    "Sortie le 14 septembre 2020", // passé : ignoré
  ].join("\n");
  const r = parse(txt, now);
  assert.deepEqual(r.map((x) => [x.kind, day(x.at), x.weekly]), [
    ["episode", "vendredi 27 novembre 2026", true],
    ["episode", "mardi 1 décembre 2026", true],
    ["episode", "mercredi 2 décembre 2026", false],
    ["release", "samedi 12 décembre 2026", false],
    ["season", "dimanche 3 janvier 2027", false],
    ["release", "samedi 4 décembre 2027", false],
  ]);
});

test("dates France : rythme hebdomadaire Prime Video", () => {
  const c = primeCadence(["5 nov. 2026", "5 nov. 2026", "12 nov. 2026", "19 nov. 2026"], now);
  assert.equal(day(c.at), "jeudi 26 novembre 2026");
  assert.equal(c.probable, true);
  assert.equal(primeCadence(["26 oct. 2022", "26 oct. 2022"], now), null); // saison entière d'un coup
  assert.equal(primeCadence(["1 oct. 2026", "8 oct. 2026", "15 oct. 2026"], now), null); // terminée
  // Page réelle (Devils' Crest, primevideo.com)
  const f = path.join(__dirname, "fixtures", "prime-detail-dates.json");
  if (fs.existsSync(f)) assert.equal(day(primeCadence(JSON.parse(fs.readFileSync(f, "utf8")), now).at), "jeudi 26 novembre 2026");
});

test("dates France : départ du catalogue", () => {
  const r = parse(["Disponible jusqu'au 31 décembre", "Dernier jour pour regarder : aujourd'hui", "Quitte Netflix le 4 déc.", "Plus que 3 jours pour regarder"].join("\n"), now);
  assert.deepEqual(r.filter((x) => x.kind === "expiry").map((x) => day(x.at)), ["jeudi 26 novembre 2026", "dimanche 29 novembre 2026", "vendredi 4 décembre 2026", "jeudi 31 décembre 2026"]);
});

test("dates France : date de départ dans le code d'une fiche (CANAL+, texte)", () => {
  const { endFromHtml } = require("../frdates");
  const r = endFromHtml(`,"URLImageD2G":"a","availabilityEndDate":1801004340000},"meta":{"title":"Derrière les palmiers"`, now);
  assert.equal(r.how, "availabilityEndDate"); assert.equal(day(r.at), "mardi 26 janvier 2027");
  assert.equal(day(endFromHtml(`<script>{"supplementalMessage":"Dernier jour pour regarder : 30 nov."}</script>`, now).at), "lundi 30 novembre 2026");
  assert.equal(endFromHtml("<p>Rien ici</p>", now), null);
});

test("dates France : « Dernier jour sur Netflix » (mois en lettres ou en chiffres)", () => {
  const ex = (t) => { const r = parse(t, now).find((x) => x.kind === "expiry"); return r && day(r.at); };
  assert.equal(ex("Dernier jour sur Netflix : 30 novembre"), "lundi 30 novembre 2026");
  assert.equal(ex("Dernier jour sur Netflix : 31/12"), "jeudi 31 décembre 2026");
  assert.equal(ex("Dernier jour sur Netflix : 05/01/2027"), "mardi 5 janvier 2027");
});

test("dates France : fiches CANAL+ affichées (« Expire le », « Fin de disponibilité », « jusqu'à »)", () => {
  const ex = (t) => { const r = parse(t, now).find((x) => x.kind === "expiry"); return r && day(r.at); };
  assert.equal(ex("Expire le 15/12/2026"), "mardi 15 décembre 2026");
  assert.equal(ex("Fin de disponibilité : 3 décembre"), "jeudi 3 décembre 2026");
  assert.equal(ex("À voir jusqu’à mercredi 9 déc."), "mercredi 9 décembre 2026");
});
