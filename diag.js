// « Signaler un problème » : Salon garde ce qu'il a lu en dernier sur chaque plateforme
// (recherche, rangée « Reprendre », lecteur) et les dernières erreurs, pour en faire un
// rapport à envoyer. Jamais de cookies, d'identifiants ni de paramètres d'adresse.
const MAX_LOG = 80;
const last = {};   // « type:plateforme » → { at, data }
const log = [];    // dernières erreurs / événements

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
function cleanUrl(u) {
  try { const x = new URL(String(u)); return x.host + x.pathname; } catch { return null; }
}
function cleanText(t, max = 160) {
  return String(t == null ? "" : t).replace(EMAIL, "[e-mail]").replace(/\s+/g, " ").trim().slice(0, max);
}
// Résumé d'une page de recherche / d'une rangée / du lecteur, sans données sensibles
function summarize(kind, data) {
  if (!data) return null;
  if (kind === "search") return {
    url: cleanUrl(data.url),
    cards: (data.cards || []).length,
    sample: (data.cards || []).slice(0, 25).map((c) => ({ path: cleanUrl("https://x" + (c.path || "")).replace(/^x/, ""), labels: (c.labels || []).slice(0, 3).map((l) => cleanText(l, 80)), text: cleanText(c.text, 120) })),
  };
  if (kind === "continue") return {
    url: cleanUrl(data.url), profileGate: !!data.profileGate, loggedOut: !!data.loggedOut,
    items: (data.items || []).slice(0, 20).map((i) => ({ href: cleanUrl(i.href), label: cleanText(i.label, 80), text: cleanText(i.text, 120), progress: i.progress, img: !!i.img })),
  };
  if (kind === "playing") return {
    url: cleanUrl(data.url), docTitle: cleanText(data.docTitle, 120),
    meta: data.meta ? { title: cleanText(data.meta.title, 120), artist: cleanText(data.meta.artist, 120), album: cleanText(data.meta.album, 120) } : null,
    near: (data.near || []).slice(0, 12).map((t) => cleanText(t, 100)), art: !!data.art, pos: data.pos, dur: data.dur,
  };
  if (kind === "historique") return {
    pages: (data.pages || []).slice(0, 16).map((p) => ({ plateforme: p.key, url: cleanUrl(p.url), titre: cleanText(p.h1 || "", 60), pageHistorique: !!p.page, rangees: (p.rangees || []).slice(0, 6).map((t) => cleanText(t, 60)), vignettes: p.vignettes || 0, liens: p.liens || 0, exemples: (p.exemples || []).slice(0, 12).map((t) => cleanText(t, 100)), rien: !!p.rien })),
    titres: (data.titres || []).slice(0, 200).map((t) => cleanText(t, 80)),
  };
  if (kind === "probe") return { result: data.redirect ? { redirect: cleanUrl(data.redirect) } : data };
  return null;
}
function record(kind, key, data) {
  const s = summarize(kind, data);
  if (s) last[`${kind}:${key}`] = { at: new Date().toISOString(), data: s };
}
function note(message) {
  log.push({ at: new Date().toISOString(), message: cleanText(message, 300) });
  if (log.length > MAX_LOG) log.shift();
}
function report(context) {
  return {
    rapport: "Salon — rapport de diagnostic",
    cree: new Date().toISOString(),
    note: "Ce fichier ne contient ni cookies, ni identifiants, ni mots de passe. Il contient les titres lus sur les pages des plateformes.",
    ...context,
    dernieresLectures: last,
    journal: log,
  };
}
module.exports = { record, note, report, cleanUrl, cleanText, summarize };
