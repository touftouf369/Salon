const test = require("node:test");
const assert = require("node:assert");
const { computeNews } = require("../salon/news");
const D = (s) => new Date(s + "T20:00:00Z").toISOString();
const ep = (s, n, d, title) => ({ s, n, title: title || null, airstamp: D(d) });
const fallout = { episodes: [
  ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => ep(1, n, "2024-04-10")),
  ep(2, 1, "2025-12-17", "The Innovator"), ep(2, 2, "2025-12-24", "The Golden Rule"), ep(2, 3, "2026-01-07"),
  ep(2, 4, "2026-01-14", "Le Ranch"),
] };
const NOW = Date.parse("2026-01-10T12:00:00Z");

test("1re vérification : saison 1 finie → nouvelle saison signalée", () => {
  const watched = Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8].map((n) => ["1-" + n, true]));
  const { update, note } = computeNews({ id: "a", title: "Fallout", watched, lastEp: { s: 1, n: 8 } }, fallout, NOW);
  assert.strictEqual(note.kind, "season");
  assert.match(note.message, /^Nouvelle saison : la saison 2 est disponible \(3 épisodes sur 4 pour l’instant\)\. Prochain : S2 É4 le 14 janvier\.$/);
  assert.strictEqual(update.epBaseline, Date.parse(D("2026-01-07")));
  assert.deepStrictEqual(update.nextAir.s + "-" + update.nextAir.n, "2-4");
  assert.strictEqual(update.seasons.length, 2);
});

test("1re vérification : saison en cours de visionnage → rien (pas de bruit)", () => {
  const { note } = computeNews({ id: "a", title: "Fallout", watched: { "1-1": true, "1-2": true }, lastEp: { s: 1, n: 2 } }, fallout, NOW);
  assert.strictEqual(note, null);
  assert.strictEqual(computeNews({ id: "a", title: "Fallout", watched: {} }, fallout, NOW).note, null);
});

test("vérifications suivantes : nouvel épisode hebdomadaire", () => {
  const base = Date.parse(D("2026-01-07"));
  const later = Date.parse("2026-01-15T08:00:00Z");
  const { note, update } = computeNews({ id: "a", title: "Fallout", watched: {}, epBaseline: base }, fallout, later);
  assert.strictEqual(note.kind, "episode");
  assert.strictEqual(note.message, "Nouvel épisode : S2 É4 « Le Ranch », sorti le 14 janvier.");
  assert.strictEqual(note.id, "a:" + Date.parse(D("2026-01-14")));
  assert.strictEqual(update.nextAir, null);
  // rien de neuf ensuite
  assert.strictEqual(computeNews({ id: "a", title: "Fallout", epBaseline: update.epBaseline }, fallout, later).note, null);
});

test("plusieurs épisodes d'un coup, et nouvelle saison après la référence", () => {
  const base = Date.parse(D("2024-04-10"));
  const r = computeNews({ id: "a", title: "Fallout", epBaseline: base }, fallout, NOW);
  assert.strictEqual(r.note.kind, "season");
  const r2 = computeNews({ id: "a", title: "Fallout", epBaseline: Date.parse(D("2025-12-17")) }, fallout, NOW);
  assert.strictEqual(r2.note.message, "2 nouveaux épisodes : S2 É2 à É3. Prochain : S2 É4 le 14 janvier.");
});

test("calendrier : épisodes à venir, saison entière regroupée, nouvelle saison marquée", () => {
  const { upcoming, dayLabel, dayKey } = require("../salon/news.js");
  const now = new Date(2026, 10, 26, 10, 0).getTime(); // jeudi 26 novembre 2026, 10 h
  const at = (d, h) => new Date(2026, 10, d, h).toISOString();
  const data = { episodes: [
    { s: 1, n: 8, title: "Vieux", airstamp: at(10, 21) },        // trop ancien
    { s: 1, n: 9, title: "Hier", airstamp: at(25, 21) },
    { s: 1, n: 10, title: "Ce soir", airstamp: at(26, 21) },
    { s: 2, n: 1, title: "Début", airstamp: at(28, 9) },
    { s: 2, n: 2, title: null, airstamp: at(28, 9) },
    { s: 2, n: 3, title: null, airstamp: at(28, 9) },
    { s: 3, n: 1, title: "Loin", airstamp: new Date(2027, 5, 1).toISOString() }, // au-delà de 60 jours
  ] };
  const u = upcoming(data, now, { pastDays: 1 });
  assert.deepEqual(u.map((e) => [e.day, e.s, e.n, e.last, e.premiere]), [
    ["2026-11-25", 1, 9, 9, false], ["2026-11-26", 1, 10, 10, false], ["2026-11-28", 2, 1, 3, true]]);
  assert.equal(u[2].count, 3);
  assert.equal(dayLabel("2026-11-26", now), "Aujourd’hui");
  assert.equal(dayLabel("2026-11-27", now), "Demain");
  assert.equal(dayLabel("2026-11-25", now), "Hier");
  assert.equal(dayLabel("2026-11-28", now), "Samedi 28 novembre");
  assert.equal(dayKey(now), "2026-11-26");
});

test("calendrier : dates France prioritaires sur les dates d'origine", () => {
  const { upcoming, mergeFr, dayKey } = require("../salon/news.js");
  const now = new Date(2026, 10, 26, 10, 0).getTime();
  const at = (d, h) => new Date(2026, 10, d, h).toISOString();
  const list = upcoming({ episodes: [{ s: 1, n: 5, airstamp: at(27, 21) }, { s: 1, n: 6, airstamp: new Date(2026, 11, 4, 21).toISOString() }] }, now);
  const thu = new Date(2026, 10, 26).getTime(); // France : chaque jeudi (Prime Video)
  const m = mergeFr(list, { dates: [{ kind: "episode", at: thu, weekly: true, probable: true }] }, now);
  assert.deepEqual(m.map((e) => [e.n, e.day, e.fr]), [[5, "2026-11-26", true], [6, "2026-12-03", true]]);
  assert.equal(m[0].origAt > m[0].at, true);
  // Date précise : seulement le prochain épisode ; nouvelle saison annoncée : entrée à part
  const jan = new Date(2027, 0, 8).getTime();
  const m2 = mergeFr(list, { dates: [{ kind: "episode", at: new Date(2026, 10, 28).getTime(), weekly: false }, { kind: "season", at: jan, season: 2 }] }, now);
  assert.deepEqual(m2.map((e) => [e.n, e.day, e.fr, e.label || null]), [[5, "2026-11-28", true, null], [6, "2026-12-04", false, null], [null, dayKey(jan), true, "Saison 2"]]);
  // Sans données France : inchangé
  assert.deepEqual(mergeFr(list, null, now).map((e) => e.fr), [false, false]);
});

test("historique CANAL+ : série vue (Stick), saison 2 récente → signalée ; sinon rien", () => {
  const stick = { episodes: [
    ...[1, 2, 3].map((n) => ({ s: 1, n, airstamp: D("2025-06-0" + n) })),
    ...[1, 2].map((n) => ({ s: 2, n, airstamp: D("2025-12-1" + n) })),
  ] };
  const r = computeNews({ id: "s", title: "Stick", history: true, watched: {} }, stick, NOW);
  assert.strictEqual(r.note.kind, "season");
  assert.match(r.note.message, /saison 2/);
  // dernier épisode vu connu (S1 É3) : saison 2 signalée aussi
  assert.strictEqual(computeNews({ id: "s", title: "Stick", history: true, lastEp: { s: 1, n: 3 } }, stick, NOW).note.kind, "season");
  // pas dans l'historique, ou saison ancienne : rien
  assert.strictEqual(computeNews({ id: "s", title: "Stick", watched: {} }, stick, NOW).note, null);
  assert.strictEqual(computeNews({ id: "s", title: "Stick", history: true, watched: {} }, stick, NOW + 200 * 864e5).note, null);
});

test("historique Netflix : « saison 1 vue » → saison 2 signalée, même ancienne", () => {
  const show = { episodes: [ep(1, 1, "2023-01-01"), ep(1, 2, "2023-01-08"), ep(2, 1, "2024-03-01"), ep(2, 2, "2024-03-08")] };
  const r = computeNews({ id: "x", title: "X", history: true, histSeason: 1, watched: {} }, show, NOW);
  assert.strictEqual(r.note.kind, "season"); assert.match(r.note.message, /saison 2/);
  assert.strictEqual(computeNews({ id: "x", title: "X", history: true, histSeason: 2, watched: {} }, show, NOW).note, null);
});
