const test = require("node:test");
const assert = require("node:assert");
const p = require("../playback");

test("saison / épisode reconnus", () => {
  assert.deepStrictEqual(p.parseEpisode("S1:E3 « Le chant des sirènes »"), { s: 1, n: 3 });
  assert.deepStrictEqual(p.parseEpisode("Reprendre S. 2 Ép. 2"), { s: 2, n: 2 });
  assert.deepStrictEqual(p.parseEpisode("Saison 3 Épisode 7 : Les liens qui nous unissent"), { s: 3, n: 7 });
  assert.deepStrictEqual(p.parseEpisode("S2 E10"), { s: 2, n: 10 });
  assert.deepStrictEqual(p.parseEpisode("Season 1, Episode 4"), { s: 1, n: 4 });
  assert.strictEqual(p.parseEpisode("Mission impossible : Fallout"), null);
  assert.strictEqual(p.parseEpisode("Les Sims 4"), null);
  assert.strictEqual(p.episodeTitle("S1:E3 « Le chant des sirènes »"), "Le chant des sirènes");
  assert.strictEqual(p.episodeTitle("Épisode 2 : Demi-boucle"), "Demi-boucle");
});

test("lecture en cours : Netflix (Media Session)", () => {
  const r = p.interpretPlaying("netflix", { url: "https://www.netflix.com/watch/80117542?trackId=1&tctx=x", docTitle: "Netflix",
    meta: { title: "Mindhunter", artist: "S1:E3 Épisode 3", album: "" }, art: "https://occ-0.nflxso.net/art.jpg", near: [], pos: 600, dur: 3000 });
  assert.strictEqual(r.title, "Mindhunter");
  assert.strictEqual(r.season, 1); assert.strictEqual(r.episode, 3);
  assert.strictEqual(r.url, "https://www.netflix.com/watch/80117542");
  assert.strictEqual(r.art, "https://occ-0.nflxso.net/art.jpg");
});

test("lecture en cours : épisode dans le titre de la page, film sans épisode", () => {
  const d = p.interpretPlaying("disney", { url: "https://www.disneyplus.com/fr-fr/play/abc", docTitle: "Regarder Andor | Disney+",
    meta: { title: "Andor", artist: "S2:E4 Bienvenue dans la rébellion", album: "" }, near: [], pos: 10, dur: 2800 });
  assert.deepStrictEqual([d.title, d.season, d.episode, d.episodeTitle], ["Andor", 2, 4, "Bienvenue dans la rébellion"]);
  const f = p.interpretPlaying("prime", { url: "https://www.primevideo.com/detail/0ABC/ref=atv_dp?autoplay=1", docTitle: "Prime Video: Le Rêve américain",
    meta: null, near: ["Le Rêve américain"], pos: 100, dur: 7500 });
  assert.deepStrictEqual([f.title, f.season, f.episode], ["Le Rêve américain", null, null]);
  assert.ok(!/ref_?=/.test(f.url));
  assert.strictEqual(p.interpretPlaying("netflix", null), null);
});

test("rangée « Reprendre » d'une plateforme", () => {
  const items = p.interpretRow("prime", { items: [
    { href: "https://www.primevideo.com/detail/0HAQ/ref=x", label: "Fallout", img: "https://m.media-amazon.com/a.jpg", progress: 0.4, text: "Fallout S. 2 Ép. 2" },
    { href: "https://www.primevideo.com/detail/0B", label: "The Boys - Saison 4", img: null, progress: null, text: "" },
    { href: "https://www.primevideo.com/detail/0HAQ/ref=y", label: "Fallout", img: null, progress: null, text: "" },
    { href: "javascript:void(0)", label: "Piège", img: null, progress: null, text: "" },
  ] });
  assert.strictEqual(items.length, 2);
  assert.deepStrictEqual([items[0].title, items[0].season, items[0].episode, items[0].progress], ["Fallout", 2, 2, 0.4]);
  assert.strictEqual(items[1].title, "The Boys");
  assert.strictEqual(items[0].url, "https://www.primevideo.com/detail/0HAQ");
});

test("Prime : titre et « S2 ép. 3 » lus dans le lecteur, image de la fiche", () => {
  const info = p.interpretPlaying("prime", { url: "https://www.primevideo.com/detail/0ABC/ref=atv_dp", docTitle: "Prime Video", meta: null, art: null,
    near: ["Fallout", "S2 ép. 3 Le Taureau", "Prime Video"], pos: 600, dur: 3600 });
  assert.strictEqual(info.title, "Fallout");
  assert.strictEqual(info.season, 2);
  assert.strictEqual(info.episode, 3);
  assert.strictEqual(info.episodeTitle, "Le Taureau");
  assert.strictEqual(p.artPage("prime", info.url), "https://www.primevideo.com/detail/0ABC");
  assert.strictEqual(p.artPage("netflix", "https://www.netflix.com/watch/81234?t=1"), "https://www.netflix.com/title/81234");
  assert.strictEqual(p.ogImage(`<meta content="https://m.media-amazon.com/i.jpg" property="og:image">`), "https://m.media-amazon.com/i.jpg");
  assert.strictEqual(p.ogImage(`<meta property="og:image" content="http://x/i.jpg">`), null);
});

test("libellés des tuiles sans badges ni temps restant", () => {
  const items = p.interpretRow("disney", { items: [{ href: "https://www.disneyplus.com/fr-fr/browse/entity-1", label: "Badge Nouveau film Le Rêve Américain Il reste 1 h 20 min", img: null, progress: 0.2, text: "" }] });
  assert.strictEqual(items[0].title, "Le Rêve Américain");
  assert.strictEqual(p.cleanBadges("Nouvelle Star"), "Nouvelle Star");
  assert.strictEqual(p.cleanBadges("New Girl"), "New Girl");
});

test("historique : titres et saisons des lignes Netflix / CANAL+", () => {
  const r = p.interpretRow("netflix", { items: [
    { href: "https://www.netflix.com/title/81", label: "Stick : Saison 1 : « Le grand retour »", text: "" },
    { href: "https://www.netflix.com/title/84", label: "The Office S2 E5", text: "" },
    { href: "https://www.netflix.com/title/86", label: "Adolescence : Mini-série : Épisode 4", text: "" },
    { href: "https://www.netflix.com/title/87", label: "Mission: Impossible", text: "" },
  ] }).map((x) => [x.title, x.season, x.episode]);
  assert.deepStrictEqual(r, [["Stick", 1, null], ["The Office", 2, 5], ["Adolescence", null, null], ["Mission: Impossible", null, null]]);
});
