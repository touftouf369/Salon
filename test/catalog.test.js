const test = require("node:test");
const assert = require("node:assert");
const c = require("../catalog");
const a = require("../availability");

test("film ou série d'après Wikipédia", () => {
  const page = (extract, cats) => ({ extract, categories: cats.map((t) => ({ title: "Catégorie:" + t })) });
  assert.strictEqual(c.kindFromPage(page("Fallout est une série télévisée dramatique post-apocalyptique américaine.", ["Série télévisée créée en 2024"])), "serie");
  assert.strictEqual(c.kindFromPage(page("Friends est une sitcom américaine.", [])), "serie");
  assert.strictEqual(c.kindFromPage(page("Intouchables est une comédie dramatique française.", ["Film français sorti en 2011"])), "film");
  assert.strictEqual(c.kindFromPage(page("Mission impossible est une série cinématographique américaine.", ["Film américain"])), null);
  assert.strictEqual(c.kindFromPage(page("Fallout est une série de jeux vidéo.", ["Série de jeux vidéo"])), null);
  assert.strictEqual(c.yearFromPage(page("…", ["Film français sorti en 2011"]), "film"), "2011");
  assert.strictEqual(c.yearFromPage(page("…", ["Série télévisée créée en 2024"]), "serie"), "2024");
  assert.strictEqual(c.cleanTitle("Fallout (série télévisée)"), "Fallout");
  assert.strictEqual(c.normTitle("Le Bureau des Légendes"), "bureau des legendes");
});

test("où regarder : lecture des cartes de recherche", () => {
  const results = [{ title: "Fallout", original_title: null }, { title: "Mission impossible : Fallout", original_title: "Mission: Impossible - Fallout" }, { title: "Absent" }];
  const prime = { url: "https://www.primevideo.com/search/ref=atv_nb_sug?phrase=fallout", cards: [
    { path: "/detail/0HAQ", href: "https://www.primevideo.com/detail/0HAQ/ref=x", labels: ["Fallout"], text: "Fallout TOP ACTION" },
    { path: "/detail/0OWW", href: "https://www.primevideo.com/detail/0OWW", labels: ["Fallout"], text: "Fallout Store Filled" },
    { path: "/detail/0PTH", href: "https://www.primevideo.com/detail/0PTH", labels: ["Mission: Impossible - Fallout"], text: "Mission: Impossible - Fallout DEAL Store Filled" },
    { path: "/storefront", href: "https://www.primevideo.com/storefront", labels: ["Fallout"], text: "" },
  ] };
  const r = a.analyse("prime", prime, results);
  assert.strictEqual(r.status, "ok");
  assert.deepStrictEqual(r.matches[0], { url: "https://www.primevideo.com/detail/0HAQ/ref=x", type: "abonnement" }); // incluse préférée à l'achat
  assert.strictEqual(r.matches[1].type, "location");
  assert.strictEqual(r.matches[2], null);
  const nf = a.analyse("netflix", { url: "https://www.netflix.com/search?q=fallout", cards: [{ path: "/watch/81234567", href: "https://www.netflix.com/watch/81234567?tctx=1", labels: ["Fallout"], text: "" }] }, results);
  assert.deepStrictEqual(nf.matches[0], { url: "https://www.netflix.com/title/81234567", type: "abonnement" });
  assert.strictEqual(a.analyse("netflix", { url: "https://www.netflix.com/login?nextpage=x", cards: [] }, results).status, "logged_out");
  assert.strictEqual(a.analyse("disney", { url: "https://www.disneyplus.com/identity/login", cards: [] }, results).status, "logged_out");
  assert.strictEqual(a.analyse("canal", { url: "https://www.canalplus.com/recherche/?q=x", cards: [] }, results).status, "empty");
  // « Fallout Shelter » ne doit pas passer pour « Fallout »
  assert.strictEqual(a.analyse("prime", { url: prime.url, cards: [{ path: "/detail/1", href: "https://www.primevideo.com/detail/1", labels: ["Fallout Shelter"], text: "" }] }, results).matches[0], null);
});

test("genres d'après les catégories Wikipédia", () => {
  const { genresFromPage } = require("../catalog");
  const p = (cats) => ({ categories: cats.map((t) => ({ title: "Catégorie:" + t })) });
  assert.deepEqual(genresFromPage(p(["Film américain sorti en 2004", "Film dramatique américain", "Film biographique américain", "Film sur l'aviation"])), ["Drame"]);
  assert.deepEqual(genresFromPage(p(["Série télévisée policière américaine", "Série télévisée dramatique"])), ["Thriller", "Drame"]);
  assert.deepEqual(genresFromPage(p(["Comédie romantique américaine", "Film de Noël"])), ["Comédie", "Famille"]);
  assert.deepEqual(genresFromPage(p(["Film d'animation américain", "Film de science-fiction"])), ["Animation", "Science-fiction"]);
  assert.deepEqual(genresFromPage(p(["Naissance en 1950"])), []);
});
