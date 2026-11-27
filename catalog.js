// Catalogue gratuit, sans clé : Wikipédia (français) + Wikidata pour les titres,
// résumés, affiches, réalisateurs, acteurs ; TVmaze pour les saisons et épisodes.
const UA = "Salon/1.0 (application de bureau personnelle de suivi de films et series)";
const WP = "https://fr.wikipedia.org/w/api.php";
const WD = "https://www.wikidata.org/w/api.php";
const TVMAZE = "https://api.tvmaze.com";

// Types Wikidata (P31) : films et séries
const FILM = new Set(["Q11424", "Q506240", "Q202866", "Q24862", "Q17123180", "Q29168811", "Q24869", "Q229390", "Q20650540", "Q93204", "Q226730", "Q1054574", "Q130232", "Q157394", "Q188473", "Q319221", "Q1146335", "Q652256", "Q2321734", "Q622548", "Q959790", "Q1200678", "Q2484376", "Q17013749", "Q842256", "Q2143665", "Q645928", "Q1135802", "Q20667187", "Q7510990", "Q1257444", "Q471839", "Q1760864"]);
const SERIES = new Set(["Q5398426", "Q581714", "Q1259759", "Q526877", "Q63952888", "Q117467246", "Q15416", "Q1366112", "Q11086742", "Q21191270-x", "Q7724161", "Q1047299", "Q3297186", "Q2484376-x", "Q98526239", "Q1440873", "Q107354467", "Q61220733", "Q113687694", "Q100269041", "Q15711870", "Q20888743"]);

const cache = new Map();
let fetchImpl = (...a) => fetch(...a);
function setFetch(f) { fetchImpl = f; } // pour les tests

async function getJSON(url, { tries = 3, maxAge = Infinity } = {}) {
  const hit = cache.get(url);
  if (hit !== undefined && (hit === null || !hit.__at || Date.now() - hit.__at < maxAge)) return hit;
  let wait = 800;
  for (let i = 0; i < tries; i++) {
    const r = await fetchImpl(url, { headers: { "User-Agent": UA, "Api-User-Agent": UA, Accept: "application/json" } });
    if (r.status === 429 || r.status >= 500) {
      const ra = Number(r.headers && r.headers.get && r.headers.get("retry-after"));
      await new Promise((res) => setTimeout(res, ra > 0 && ra < 10 ? ra * 1000 : wait));
      wait *= 2; continue;
    }
    if (r.status === 404) { cache.set(url, null); return null; }
    if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { code: "http_" + r.status });
    const j = await r.json();
    if (j && typeof j === "object") Object.defineProperty(j, "__at", { value: Date.now(), enumerable: false });
    cache.set(url, j);
    return j;
  }
  throw Object.assign(new Error("Service saturé, réessaie dans un moment"), { code: "rate_limited" });
}
const qs = (o) => Object.entries(o).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");

/* ---------- Wikidata ---------- */
const claim = (e, p) => ((e && e.claims && e.claims[p]) || []).filter((c) => c.mainsnak && c.mainsnak.datavalue).map((c) => c.mainsnak.datavalue.value);
const ids = (e, p) => claim(e, p).map((v) => v && v.id).filter(Boolean);
function yearOf(e) {
  const t = [...claim(e, "P580"), ...claim(e, "P577")].map((v) => v && v.time).filter(Boolean).sort()[0];
  const m = t && t.match(/^[+-](\d{4})/);
  return m ? m[1] : null;
}
function kindOf(e) {
  const p31 = ids(e, "P31");
  if (p31.some((q) => SERIES.has(q))) return "serie";
  if (p31.some((q) => FILM.has(q))) return "film";
  return null;
}
async function entities(qids, props = "claims|labels|sitelinks") {
  const out = {};
  for (let i = 0; i < qids.length; i += 50) {
    const j = await getJSON(`${WD}?${qs({ action: "wbgetentities", ids: qids.slice(i, i + 50).join("|"), props, languages: "fr|en", sitefilter: "frwiki", format: "json" })}`);
    Object.assign(out, (j && j.entities) || {});
  }
  return out;
}
const label = (e) => e && e.labels && ((e.labels.fr && e.labels.fr.value) || (e.labels.en && e.labels.en.value)) || null;

/* ---------- Recherche (Wikipédia seul : une requête) ---------- */
function cleanTitle(t) {
  return String(t || "").replace(/\s*\((série|film|feuilleton|mini-série|série télévisée|série d'animation|téléfilm|émission)[^)]*\)\s*$/i, "").trim();
}
const enTitle = (t) => String(t || "").replace(/\s*\((TV series|film|miniseries|American TV series|British TV series|[^)]*series|[0-9]{4} film)[^)]*\)\s*$/i, "").trim();

// Film ou série d'après les catégories et la première phrase de l'article.
function kindFromPage(p) {
  const cats = (p.categories || []).map((c) => c.title.replace(/^Catégorie:/, ""));
  const first = String(p.extract || "").split(/(?<=\.)\s/)[0];
  if (/\best une (série|saga) cinématographique|\best une franchise/i.test(first)) return null; // ensemble de films
  if (cats.some((c) => /^(Série télévisée|Mini-série|Série d'animation|Série web|Feuilleton télévisé|Sitcom)/i.test(c)) || /\best une (mini-)?série (télévisée|d'animation|web)|\best un feuilleton télévisé|\best une sitcom/i.test(first)) return "serie";
  if (cats.some((c) => /^(Film|Téléfilm)\b/i.test(c)) || /\best un (long-métrage|film|téléfilm)\b/i.test(first)) return "film";
  return null;
}
// Genres d'après les catégories Wikipédia (« Film dramatique américain », « Série télévisée policière »…)
const CAT_GENRES = [
  [/com[ée]die (dramatique)/i, "Comédie"], [/dramatique|\bdrame\b|film biographique|film historique|s[ée]rie t[ée]l[ée]vis[ée]e historique/i, "Drame"],
  [/comique|com[ée]die|humoristique|sitcom/i, "Comédie"], [/policier|polici[eè]re|thriller|criminel|criminelle|\bpolar\b|suspense|espionnage|judiciaire|mafia/i, "Thriller"],
  [/d'action\b|film d'arts martiaux|super-h[ée]ros/i, "Action"], [/d'aventure/i, "Aventure"], [/science-fiction|post-apocalyptique|dystopi/i, "Science-fiction"],
  [/fantastique|fantasy|surnaturel/i, "Fantastique"], [/d'horreur|horrifique|[ée]pouvante|de zombies|slasher/i, "Horreur"], [/romantique|d'amour|romance/i, "Romance"],
  [/d'animation|anime\b|manga/i, "Animation"], [/documentaire|t[ée]l[ée]-r[ée]alit[ée]/i, "Documentaire"], [/musical|musicale/i, "Musique"], [/de guerre|guerre (mondiale|du vi[eê]tnam)/i, "Guerre"],
  [/western/i, "Western"], [/familial|pour enfants|jeunesse|de no[eë]l/i, "Famille"],
];
function genresFromPage(p) {
  const cats = (p.categories || []).map((c) => c.title.replace(/^Catégorie:/, "")).filter((c) => /^(Film|Série|Mini-série|Téléfilm|Feuilleton|Sitcom|Comédie|Documentaire|Anime)/i.test(c));
  const out = [];
  for (const c of cats) for (const [re, g] of CAT_GENRES) if (re.test(c) && !out.includes(g)) { out.push(g); break; }
  return out.slice(0, 3);
}
function yearFromPage(p, kind) {
  const cats = (p.categories || []).map((c) => c.title);
  const re = kind === "serie" ? /(?:créée|débutée|diffusée) en (\d{4})|Série télévisée (?:créée )?en (\d{4})/i : /sorti en (\d{4})|Film (?:de|en) (\d{4})/i;
  for (const c of cats) { const m = c.match(re); if (m) return m[1] || m[2]; }
  const m = String(p.extract || "").match(/\b(19[2-9]\d|20[0-4]\d)\b/);
  return m ? m[1] : null;
}

// Renvoie jusqu'à `limit` films ou séries, du plus pertinent au moins pertinent.
async function search(query, limit = 5) {
  query = String(query || "").trim();
  if (!query) return [];
  const j = await getJSON(`${WP}?${qs({
    action: "query", format: "json", formatversion: 2, generator: "search", gsrsearch: query, gsrlimit: 15, gsrnamespace: 0,
    prop: "pageprops|pageimages|extracts|categories|langlinks", ppprop: "wikibase_item", piprop: "thumbnail", pithumbsize: 600,
    exintro: 1, explaintext: 1, exsentences: 3, exlimit: "max", clshow: "!hidden", cllimit: "max", lllang: "en", lllimit: "max",
  })}`);
  const pages = ((j && j.query && j.query.pages) || []).sort((a, b) => a.index - b.index);
  const out = [];
  for (const p of pages) {
    const kind = kindFromPage(p);
    if (!kind) continue;
    const en = p.langlinks && p.langlinks[0] && enTitle(p.langlinks[0].title);
    const title = cleanTitle(p.title);
    out.push({
      title,
      original_title: null,
      kind,
      year: yearFromPage(p, kind),
      genres: genresFromPage(p),
      summary: p.extract ? p.extract.replace(/\s*\([^)]*\)/, "").trim() : null,
      poster: p.thumbnail ? p.thumbnail.source : null,
      catalog: { wikidata: (p.pageprops && p.pageprops.wikibase_item) || null, wiki: p.title, en: en && en !== title ? en : null, tvmaze: null },
      availability: [],
    });
  }
  // Titres exacts d'abord, puis l'ordre de pertinence de Wikipédia
  const n = normTitle(query);
  const exact = (r) => normTitle(r.title) === n || normTitle(r.catalog.en) === n;
  out.sort((a, b) => exact(b) - exact(a));
  return out.slice(0, limit);
}

/* ---------- Fiche ---------- */
const GENRE_FR = { Drama: "Drame", Comedy: "Comédie", "Science-Fiction": "Science-fiction", Action: "Action", Adventure: "Aventure", Thriller: "Thriller", Crime: "Policier", Horror: "Horreur", Fantasy: "Fantastique", Romance: "Romance", Mystery: "Mystère", Family: "Famille", Anime: "Anime", War: "Guerre", Western: "Western", History: "Histoire", Music: "Musique", Sports: "Sport", Documentary: "Documentaire", Supernatural: "Surnaturel", Legal: "Judiciaire", Medical: "Médical", Espionage: "Espionnage" };
const LANG_FR = { English: "anglais", French: "français", Spanish: "espagnol", German: "allemand", Italian: "italien", Japanese: "japonais", Korean: "coréen", Danish: "danois", Swedish: "suédois", Norwegian: "norvégien", Portuguese: "portugais", Hindi: "hindi", Turkish: "turc", Dutch: "néerlandais", Polish: "polonais", Hebrew: "hébreu", Russian: "russe", Chinese: "chinois", Mandarin: "mandarin" };

async function tvmazeFor(item, e) {
  let id = (item.catalog && item.catalog.tvmaze) || claim(e, "P8600")[0] || null;
  if (!id) {
    const names = [item.original_title, item.catalog && item.catalog.en, item.title].filter(Boolean);
    for (const n of names) {
      const r = await getJSON(`${TVMAZE}/search/shows?${qs({ q: n })}`).catch(() => null);
      const hit = (r || []).find((x) => normTitle(x.show.name) === normTitle(n) && (!item.year || !x.show.premiered || Math.abs(Number(x.show.premiered.slice(0, 4)) - Number(item.year)) <= 1));
      if (hit) { id = hit.show.id; break; }
    }
  }
  return id ? String(id) : null;
}

// Renvoie la fiche au format attendu par Salon.
async function details(item) {
  const qid = item.catalog && item.catalog.wikidata;
  let e = null, lab = {};
  // Wikidata : réalisateur, acteurs, genres… en bonus (la fiche se fait sans).
  try {
    if (qid) e = (await entities([qid], "claims|labels"))[qid] || null;
    const refs = e ? [...ids(e, "P57"), ...ids(e, "P161").slice(0, 4), ...ids(e, "P170"), ...ids(e, "P136").slice(0, 4), ...ids(e, "P364")] : [];
    if (refs.length) lab = await entities([...new Set(refs)], "labels");
  } catch { e = null; lab = {}; }
  const names = (p, n) => (e ? ids(e, p).slice(0, n).map((q) => label(lab[q])).filter(Boolean) : []);
  const info = {
    year: item.year || (e && yearOf(e)) || null,
    genres: names("P136", 6).filter((g) => !/ ou /.test(g)).map((g) => g.replace(/^(série télévisée|série|film|téléfilm) (de |d')?/i, "").trim()).filter(Boolean)
      .map((g) => g.charAt(0).toUpperCase() + g.slice(1)).filter((g, i, a) => a.indexOf(g) === i).slice(0, 3),
    cast: names("P161", 3),
    summary: item.summary || null,
    original_language: names("P364", 1)[0] || null,
    original_title: (e && claim(e, "P1476").map((v) => v.text)[0]) || null,
    page_url: null,
    source: e ? "Wikipédia, Wikidata" : "Wikipédia",
  };
  if (item.kind === "serie") {
    info.creators = names("P170", 3);
    const tv = await tvmazeFor(item, e);
    if (tv) {
      const [show, eps, imgs] = await Promise.all([getJSON(`${TVMAZE}/shows/${tv}`), getJSON(`${TVMAZE}/shows/${tv}/episodes`), getJSON(`${TVMAZE}/shows/${tv}/images`).catch(() => null)]);
      // Image large (16:9) pour « Continuer la lecture » et la fiche
      const bg = (imgs || []).filter((i) => i.type === "background").sort((a, b) => (b.main === true) - (a.main === true))[0];
      const res = bg && bg.resolutions && (bg.resolutions.original || bg.resolutions.medium);
      if (res && res.url) info.backdrop = res.url;
      const seasons = new Map();
      for (const ep of eps || []) {
        if (ep.season == null || ep.number == null) continue; // épisodes spéciaux
        if (!seasons.has(ep.season)) seasons.set(ep.season, { number: ep.season, year: ep.airdate ? Number(ep.airdate.slice(0, 4)) : null, episodes: [] });
        seasons.get(ep.season).episodes.push({ n: ep.number, title: ep.name || null, minutes: ep.runtime || (show && show.averageRuntime) || null });
      }
      info.seasons = [...seasons.values()].sort((a, b) => a.number - b.number);
      if (show) {
        if (!info.genres.length) info.genres = (show.genres || []).map((g) => GENRE_FR[g] || g).slice(0, 3);
        if (!info.original_language && show.language) info.original_language = LANG_FR[show.language] || show.language;
        if (!info.summary && show.summary) info.summary = show.summary.replace(/<[^>]+>/g, "");
      }
      info.source = (e ? "Wikipédia, Wikidata" : "Wikipédia") + ", TVmaze";
      info.episode_titles_lang = "en";
    } else info.seasons = [];
  } else {
    info.director = names("P57", 1)[0] || null;
    const d = claim(e, "P2047")[0];
    if (d && d.amount) info.minutes = Math.round(Math.abs(Number(d.amount)) * (d.unit && /Q7727$/.test(d.unit) ? 1 : d.unit && /Q25235$/.test(d.unit) ? 60 : 1));
  }
  return info;
}

/* ---------- Correspondance de titres ---------- */
function normTitle(s) {
  return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/&/g, " et ").replace(/[^a-z0-9]+/g, " ").replace(/^(the|le|la|les|l) /, "").trim();
}

/* ---------- Épisodes et dates de sortie (nouveautés) ---------- */
// Liste à jour des épisodes d'une série, avec leur date de sortie (passés et à venir).
async function episodes(item, { fresh = false } = {}) {
  const tv = await tvmazeFor(item || {}, null);
  if (!tv) return null;
  const [show, eps] = await Promise.all([
    getJSON(`${TVMAZE}/shows/${tv}`, { maxAge: 6 * 3600e3 }).catch(() => null),
    getJSON(`${TVMAZE}/shows/${tv}/episodes`, { maxAge: fresh ? 0 : 30 * 60e3 }),
  ]);
  return {
    tvmaze: tv,
    status: show && show.status, // Running, Ended…
    image: show && show.image && (show.image.original || show.image.medium) || null,
    episodes: (eps || []).filter((e) => e.season != null && e.number != null).map((e) => ({
      s: e.season, n: e.number, title: e.name || null, minutes: e.runtime || null,
      airstamp: e.airstamp || (e.airdate ? e.airdate + "T20:00:00Z" : null),
      image: e.image && (e.image.original || e.image.medium) || null,
    })),
  };
}

/* ---------- Programme des plateformes (« Quoi regarder ce soir ? ») ---------- */
// Épisodes sortis ces derniers jours sur les plateformes de streaming (TVmaze).
async function webSchedule(days = 7) {
  const out = [];
  const today = new Date();
  const dates = Array.from({ length: days }, (_, i) => new Date(today.getTime() - i * 864e5).toISOString().slice(0, 10));
  const lists = await Promise.all(dates.map((d) => getJSON(`${TVMAZE}/schedule/web?date=${d}`, { maxAge: 6 * 3600e3 }).catch(() => [])));
  for (const list of lists) for (const e of list || []) {
    const sh = (e._embedded && e._embedded.show) || null;
    if (!sh) continue;
    const ch = (sh.webChannel && sh.webChannel.name) || (sh.network && sh.network.name) || "";
    out.push({
      showId: sh.id, title: sh.name, channel: ch, season: e.season, number: e.number, episodeTitle: e.name || null,
      airstamp: e.airstamp || (e.airdate ? e.airdate + "T20:00:00Z" : null), rating: (sh.rating && sh.rating.average) || null,
      image: (sh.image && (sh.image.original || sh.image.medium)) || null, premiered: sh.premiered || null, genres: (sh.genres || []).slice(0, 3),
      language: sh.language || null, type: sh.type || null,
    });
  }
  return out;
}

module.exports = { genresFromPage, webSchedule, episodes, search, details, normTitle, kindOf, kindFromPage, yearFromPage, cleanTitle, setFetch, _cache: cache };
