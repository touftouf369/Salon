const test = require("node:test");
const assert = require("node:assert");
const { normalize, rowsFor, untilLabel } = require("../salon/leaving");
const now = new Date(2026, 10, 26, 10).getTime();

test("dernière chance : lecture JustWatch, rangées par genre, libellés", () => {
  const movie = { node: { id: "tm1", objectType: "MOVIE", content: { title: "Paddington 2", originalReleaseYear: 2017, shortDescription: "Ours.", posterUrl: "/poster/1/s332/p.jpg",
    backdrops: [{ backdropUrl: "/backdrop/2/s1440/p.jpg" }], genres: [{ shortName: "eur", translation: "Réalisé en Europe" }, { shortName: "cmy", translation: "Comédie" }] },
    availableTo: [{ availableToDate: "2026-12-04", package: { shortName: "dnp" } }] } };
  const season = { node: { id: "ts9", objectType: "SHOW_SEASON", content: { title: "Saison 2", seasonNumber: 2, genres: [{ shortName: "hrr", translation: "Horreur" }] },
    availableTo: [{ availableToDate: "2026-11-28" }], show: { id: "ts1", content: { title: "World Beyond", originalReleaseYear: 2020, backdrops: [] } } } };
  const a = normalize(movie, "disney"), b = normalize(season, "prime");
  assert.equal(a.title, "Paddington 2"); assert.equal(a.kind, "film"); assert.equal(a.backdrop, "https://images.justwatch.com/backdrop/2/s1440/p.jpg");
  assert.equal(b.title, "World Beyond"); assert.equal(b.kind, "serie"); assert.equal(b.season, 2);
  assert.equal(normalize({ node: { id: "x", objectType: "MOVIE", content: { title: "Sans date" }, availableTo: [] } }, "prime"), null);
  const rows = rowsFor([a, b, { ...a, id: "m", title: "À moi", mine: true, genres: [] }], now);
  assert.deepEqual(rows.map((r) => [r.label, r.items.map((t) => t.title)]), [
    ["Dans ta liste", ["À moi"]], ["Comédies", ["À moi", "Paddington 2"].filter((x) => x !== "À moi")], ["Horreur", ["World Beyond"]], ["Films à rattraper", ["À moi"]]]);
  assert.deepEqual(untilLabel(new Date(2026, 10, 26).getTime(), now), { text: "Dernier jour", urgent: true });
  assert.equal(untilLabel(new Date(2026, 10, 29).getTime(), now).text, "Plus que 3 jours");
  assert.equal(untilLabel(new Date(2026, 11, 18).getTime(), now).text, "Jusqu’au 18 déc.");
});

test("dernière chance : une seule tuile par série (saisons regroupées)", () => {
  const d = (n) => new Date(2026, 10, 26 + n).getTime();
  const s = (season, until, extra) => ({ id: "bb" + season, platform: "prime", kind: "serie", title: "Blue Bloods", season, until, genres: [{ code: "crm", name: "Policier" }], ...extra });
  const rows = rowsFor([s(5, d(3)), s(3, d(2), { backdrop: "https://x/b.jpg" }), s(7, d(4)), { ...s(1, d(1)), platform: "netflix" },
    { id: "f", platform: "prime", kind: "film", title: "Blue Bloods", until: d(1), genres: [{ code: "crm" }] }], now);
  const items = rows.find((r) => r.id === "thriller").items;
  const bb = items.filter((t) => t.kind === "serie" && t.platform === "prime");
  assert.equal(bb.length, 1);
  assert.deepEqual(bb[0].seasons, [3, 5, 7]);
  assert.equal(bb[0].season, null);
  assert.equal(bb[0].until, d(2));
  assert.equal(items.filter((t) => t.kind === "serie" && t.platform === "netflix")[0].season, 1);
  assert.equal(items.filter((t) => t.kind === "film").length, 1);
});

test("dernière chance : un film vu plusieurs fois n'apparaît qu'une fois", () => {
  const d = (n) => new Date(2026, 10, 26 + n).getTime();
  const f = (id, until) => ({ id, platform: "netflix", kind: "film", title: "Bill Burr: I'm Sorry You Feel That Way", until, genres: [{ code: "cmy" }] });
  const items = rowsFor([f("a", d(3)), f("b", d(2)), { ...f("c", d(2)), platform: "prime" }], now).flatMap((r) => r.items);
  assert.equal(items.filter((t) => t.platform === "netflix").length, 1);
  assert.equal(items.find((t) => t.platform === "netflix").until, d(2));
  assert.equal(items.filter((t) => t.platform === "prime").length, 1);
  assert.equal(items[0].seasons, undefined);
});

test("prochaines sorties : grosses sorties à venir (récentes, une par série, par popularité)", () => {
  const { normalizeUpcoming, pickBig } = require("../salon/leaving");
  const season = (id, n, year, date, pop) => ({ node: { id, objectType: "SHOW_SEASON", content: { title: "Saison " + n, seasonNumber: n, originalReleaseYear: year,
    scoring: { tmdbPopularity: pop }, upcomingReleases: [{ releaseDate: date, package: { shortName: "nfx" } }] }, show: { id: "ts1", content: { title: "The Witcher", backdrops: [{ backdropUrl: "/backdrop/1/s1440/w.jpg" }] } } } });
  const t = normalizeUpcoming(season("tss5", 5, 2026, "2026-12-01", 50), "netflix");
  assert.equal(t.title, "The Witcher"); assert.equal(t.season, 5); assert.equal(t.kind, "serie");
  assert.equal(t.backdrop, "https://images.justwatch.com/backdrop/1/s1440/w.jpg");
  const old = normalizeUpcoming({ node: { id: "tss9", objectType: "SHOW_SEASON", content: { title: "Saison 9", seasonNumber: 9, originalReleaseYear: 1989, scoring: { tmdbPopularity: 70 },
    upcomingReleases: [{ releaseDate: "2026-11-27", package: { shortName: "nfx" } }] }, show: { id: "ts2", content: { title: "Dynastie" } } } }, "netflix");
  const film = (title, pop, date) => normalizeUpcoming({ node: { id: "tm" + title, objectType: "MOVIE", content: { title, originalReleaseYear: 2026, scoring: { tmdbPopularity: pop },
    upcomingReleases: [{ releaseDate: date, package: { shortName: "nfx" } }] } } }, "netflix");
  const list = [t, normalizeUpcoming(season("tss4", 4, 2026, "2026-11-28", 50), "netflix"), old, film("Petit", 1, "2026-11-29"), film("Gros", 40, "2026-12-10"), film("Loin", 99, "2027-06-01")];
  const big = pickBig(list, now, 2);
  assert.deepEqual(big.map((x) => [x.title, x.season]), [["The Witcher", 5], ["Gros", null]]);
  assert.equal(normalizeUpcoming(season("x", 1, 2026, "2026-12-01", 5), "disney"), null); // autre plateforme
});
