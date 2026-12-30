// « Dernière chance » : ce qui quitte bientôt le catalogue de tes plateformes en France.
// Source : JustWatch (gratuit, sans clé), rubrique « bientôt retiré » par plateforme.
// JustWatch couvre Disney+ et Prime Video ; pour Netflix et CANAL+, Salon lit la mention
// « Disponible jusqu'au… » sur les pages des titres de ta liste (frdates.js).

(function () {
const PACKAGES = { netflix: "nfx", disney: "dnp", prime: "prv", canal: "cpd" };
const IMG = "https://images.justwatch.com";
const QUERY = `query SalonLeaving($country: Country!, $language: Language!, $date: Date!, $packages: [String!], $after: String, $bucket: NewDateRangeBucket) {
  newTitles(country: $country, date: $date, first: 60, after: $after, pageType: LEAVING_SOON, bucketType: $bucket, filter: { packages: $packages }, priceDrops: false) {
    pageInfo { endCursor hasNextPage }
    edges { node { ... on MovieOrSeason { id objectType
      content(country: $country, language: $language) { title originalReleaseYear shortDescription posterUrl(profile: S332, format: JPG)
        backdrops(profile: S1440, format: JPG) { backdropUrl } genres { shortName translation(language: $language) }
        ... on SeasonContent { seasonNumber } }
      availableTo(country: $country, platform: WEB, packages: $packages) { availableToDate package { shortName } }
      ... on Season { show { id content(country: $country, language: $language) { title originalReleaseYear shortDescription
        backdrops(profile: S1440, format: JPG) { backdropUrl } genres { shortName translation(language: $language) } } } } } } }
  }
}`;
const isoDay = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
// JustWatch range les départs par période : aujourd'hui, demain, 7 jours, 30 jours
const BUCKETS = ["TODAY", "TOMORROW", "NEXT_7_DAYS", "NEXT_30_DAYS"];
const vars = (key, after, now, bucket) => ({ country: "FR", language: "fr", date: isoDay(now || Date.now()), packages: [PACKAGES[key]], after: after || null, bucket: bucket || "NEXT_30_DAYS" });
const img = (p) => (typeof p === "string" && /^\/[\w./-]+$/.test(p) ? IMG + p : null);
const str = (s, n) => String(s == null ? "" : s).slice(0, n);

// Une entrée JustWatch → un titre Salon
function normalize(edge, key) {
  const n = edge && edge.node; if (!n || !n.content) return null;
  const c = n.content, show = n.objectType === "SHOW_SEASON" && n.show && n.show.content;
  const base = show || c;
  const until = (n.availableTo || []).map((a) => a && a.availableToDate).filter(Boolean).sort()[0];
  if (!until || !/^\d{4}-\d{2}-\d{2}/.test(until)) return null;
  const [y, m, d] = until.slice(0, 10).split("-").map(Number);
  const genres = ((c.genres && c.genres.length ? c.genres : base.genres) || []).map((g) => ({ code: str(g.shortName, 6), name: str(g.translation, 40) }));
  const bd = (base.backdrops || c.backdrops || []).map((b) => img(b.backdropUrl)).filter(Boolean);
  return {
    id: `${key}:${str(n.id, 40)}`, platform: key, kind: show ? "serie" : "film",
    title: str(base.title, 140), season: show ? c.seasonNumber || null : null,
    year: base.originalReleaseYear || c.originalReleaseYear || null,
    summary: str(c.shortDescription || base.shortDescription, 500),
    genres, until: new Date(y, m - 1, d).getTime(), poster: img(c.posterUrl), backdrop: bd[0] || null,
  };
}

// Rangées façon Netflix : une rangée par genre (genre principal), départs les plus proches en tête
const ROWS = [
  { id: "action", label: "Action et aventure", codes: ["act", "war", "wsn"] },
  { id: "comedy", label: "Comédies", codes: ["cmy"] },
  { id: "thriller", label: "Thrillers et policiers", codes: ["crm", "trl"] },
  { id: "drama", label: "Drames", codes: ["drm", "hst"] },
  { id: "scifi", label: "Science-fiction et fantastique", codes: ["scf", "fnt"] },
  { id: "horror", label: "Horreur", codes: ["hrr"] },
  { id: "romance", label: "Romance", codes: ["rma"] },
  { id: "family", label: "Animation et famille", codes: ["ani", "fml"] },
  { id: "doc", label: "Documentaires et télé-réalité", codes: ["doc", "spt", "rly"] },
  { id: "music", label: "Musique et spectacles", codes: ["msc"] },
];
function primaryRow(t) {
  for (const g of t.genres || []) { const r = ROWS.find((x) => x.codes.includes(g.code)); if (r) return r.id; }
  return "other";
}
// Une seule tuile par titre et par plateforme : les saisons d'une série sont regroupées (date la plus
// proche, liste des saisons dans « seasons ») ; un film vu plusieurs fois n'apparaît qu'une fois.
const normTitle = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
function mergeSeries(list) {
  const out = [], byKey = new Map();
  for (const t of list) {
    if (!t) continue;
    const k = t.platform + "|" + (t.kind === "serie" ? "s" : "f") + "|" + normTitle(t.title);
    const g = byKey.get(k);
    if (!g) { const c = { ...t, seasons: t.kind === "serie" && t.season ? [t.season] : [] }; byKey.set(k, c); out.push(c); continue; }
    if (t.season && !g.seasons.includes(t.season)) g.seasons.push(t.season);
    if (t.until < g.until) { g.until = t.until; g.noDate = t.noDate; }
    if (t.mine) { g.mine = true; g.itemId = g.itemId || t.itemId; }
    if (!g.backdrop && t.backdrop) g.backdrop = t.backdrop;
    if (!g.summary && t.summary) g.summary = t.summary;
    for (const x of t.genres || []) if (!(g.genres || []).some((y) => y.code === x.code)) g.genres = [...(g.genres || []), x];
  }
  for (const t of byKey.values()) {
    if (t.kind !== "serie") { delete t.seasons; continue; }
    t.seasons.sort((a, b) => a - b); t.season = t.seasons.length === 1 ? t.seasons[0] : null;
  }
  return out;
}
function rowsFor(list, now) {
  now = now || Date.now();
  const d0 = new Date(now); d0.setHours(0, 0, 0, 0);
  const live = mergeSeries((list || []).filter((t) => t && t.until >= d0.getTime())).sort((a, b) => a.until - b.until || a.title.localeCompare(b.title, "fr"));
  const out = [];
  const mine = live.filter((t) => t.mine);
  if (mine.length) out.push({ id: "mine", label: "Dans ta liste", items: mine });
  for (const r of ROWS) { const items = live.filter((t) => primaryRow(t) === r.id); if (items.length) out.push({ id: r.id, label: r.label, items }); }
  const other = live.filter((t) => primaryRow(t) === "other");
  // Genre introuvable (rare : Salon le cherche sur la fiche, puis sur Wikipédia) : rangée par type
  const of = other.filter((t) => t.kind !== "serie"), os = other.filter((t) => t.kind === "serie");
  if (of.length) out.push({ id: "more-film", label: "Films à rattraper", items: of });
  if (os.length) out.push({ id: "more-serie", label: "Séries à rattraper", items: os });
  return out;
}
// « Dernier jour », « Plus que 3 jours », « Jusqu'au 18 déc. »
function untilLabel(until, now, noDate) {
  if (noDate) return { text: "Bientôt retiré", urgent: false };
  const d0 = new Date(now || Date.now()); d0.setHours(0, 0, 0, 0);
  const days = Math.round((until - d0.getTime()) / 864e5);
  if (days <= 0) return { text: "Dernier jour", urgent: true };
  if (days === 1) return { text: "Jusqu’à demain", urgent: true };
  if (days <= 7) return { text: `Plus que ${days} jours`, urgent: true };
  return { text: "Jusqu’au " + new Date(until).toLocaleDateString("fr-FR", { day: "numeric", month: "short" }), urgent: false };
}

// « Prochaines sorties » : les grosses sorties à venir sur tes plateformes en France (JustWatch,
// rubrique « bientôt disponible »), au-delà de ta liste. Une sortie compte si c'est une production
// récente (année de l'an dernier ou plus) : pas les vieilles séries simplement ajoutées au catalogue.
// Rangées par popularité (TMDB), une seule entrée par série (sa saison la plus récente).
const UPCOMING_QUERY = `query SalonUpcoming($country: Country!, $language: Language!, $date: Date!, $packages: [String!], $after: String) {
  newTitles(country: $country, date: $date, first: 100, after: $after, pageType: UPCOMING, filter: { packages: $packages }, priceDrops: false) {
    pageInfo { endCursor hasNextPage }
    edges { node { ... on MovieOrSeason { id objectType
      content(country: $country, language: $language) { title originalReleaseYear shortDescription
        backdrops(profile: S1440, format: JPG) { backdropUrl } scoring { tmdbPopularity }
        upcomingReleases { releaseDate package { shortName } }
        ... on SeasonContent { seasonNumber } }
      ... on Season { show { id content(country: $country, language: $language) { title shortDescription
        backdrops(profile: S1440, format: JPG) { backdropUrl } } } } } } }
  }
}`;
const upVars = (key, after, now) => ({ country: "FR", language: "fr", date: isoDay(now || Date.now()), packages: [PACKAGES[key]], after: after || null });
function normalizeUpcoming(edge, key) {
  const n = edge && edge.node; if (!n || !n.content) return null;
  const c = n.content, show = n.objectType === "SHOW_SEASON" && n.show && n.show.content;
  const rel = (c.upcomingReleases || []).filter((u) => u && u.package && u.package.shortName === PACKAGES[key] && /^\d{4}-\d{2}-\d{2}/.test(u.releaseDate || "")).map((u) => u.releaseDate).sort()[0];
  if (!rel) return null;
  const [y, m, d] = rel.slice(0, 10).split("-").map(Number);
  const bd = ((show && show.backdrops && show.backdrops.length ? show.backdrops : c.backdrops) || []).map((b) => img(b.backdropUrl)).filter(Boolean);
  return {
    id: `${key}:${str(show ? n.show.id : n.id, 40)}`, platform: key, kind: show ? "serie" : "film",
    title: str(show ? show.title : c.title, 140), season: show ? c.seasonNumber || null : null,
    year: c.originalReleaseYear || null, summary: str(c.shortDescription || (show && show.shortDescription), 500),
    at: new Date(y, m - 1, d).getTime(), popularity: (c.scoring && c.scoring.tmdbPopularity) || 0, backdrop: bd[0] || null,
  };
}
function pickBig(list, now, max) {
  now = now || Date.now(); max = max || 12;
  const d0 = new Date(now); d0.setHours(0, 0, 0, 0);
  const minYear = d0.getFullYear() - 1, end = d0.getTime() + 60 * 864e5;
  const best = new Map();
  for (const t of list || []) {
    if (!t || !t.year || t.year < minYear || t.at < d0.getTime() || t.at > end || !(t.popularity > 0)) continue;
    const k = t.platform + "|" + t.kind + "|" + normTitle(t.title);
    const o = best.get(k);
    if (!o || (t.season || 0) > (o.season || 0) || ((t.season || 0) === (o.season || 0) && t.at < o.at)) best.set(k, { ...t, popularity: Math.max(t.popularity, o ? o.popularity : 0) });
  }
  return [...best.values()].sort((a, b) => b.popularity - a.popularity).slice(0, max).sort((a, b) => a.at - b.at);
}

if (typeof module !== "undefined" && module.exports) module.exports = { PACKAGES, BUCKETS, QUERY, vars, normalize, rowsFor, untilLabel, ROWS, primaryRow, mergeSeries, UPCOMING_QUERY, upVars, normalizeUpcoming, pickBig };
if (typeof window !== "undefined") window.SalonLeaving = { rowsFor, untilLabel, ROWS, primaryRow };
})();
