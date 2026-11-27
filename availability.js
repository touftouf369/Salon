// « Où regarder » : Salon ouvre la page de recherche de chaque plateforme, en
// arrière-plan, avec TA session (celle de l'onglet), et lit les titres trouvés.
// Rien n'est envoyé ailleurs : c'est comme si tu cherchais toi-même sur le site.
const { normTitle } = require("./catalog");

const SEARCH = {
  netflix: { url: (q) => "https://www.netflix.com/search?q=" + encodeURIComponent(q), link: /^\/(title|watch)\/\d+/, loggedOut: /\/login/ },
  disney: { url: (q) => "https://www.disneyplus.com/search?q=" + encodeURIComponent(q), link: /\/(browse\/entity-|series\/|movies\/|video\/)/, loggedOut: /\/identity\/|\/login/ },
  prime: { url: (q) => "https://www.primevideo.com/search/ref=atv_nb_sug?phrase=" + encodeURIComponent(q), link: /\/detail\//, loggedOut: null },
  canal: { url: (q) => "https://www.canalplus.com/recherche/?q=" + encodeURIComponent(q), link: /\/(cinema|series|jeunesse|documentaires|programme|[a-z-]+\/[a-z0-9-]+\/h\/)/, loggedOut: null },
};

// Exécuté dans la page de recherche : liste les cartes de résultats.
const EXTRACT = `(() => {
  const out = [];
  for (const a of document.querySelectorAll("a[href]")) {
    let href; try { href = new URL(a.getAttribute("href"), location.href); } catch { continue; }
    if (href.host !== location.host) continue;
    const img = a.querySelector("img");
    const labels = [a.getAttribute("aria-label"), a.getAttribute("title"), img && img.getAttribute("alt"), a.textContent]
      .map((t) => (t || "").replace(/\\s+/g, " ").trim()).filter((t) => t && t.length < 200);
    const card = a.closest("article, li, [data-card-title], [class*=card], [class*=Card]") || a;
    out.push({ path: href.pathname, href: href.href, labels, text: (card.textContent || "").replace(/\\s+/g, " ").slice(0, 300) });
  }
  return { url: location.href, cards: out };
})()`;

// Si la page n'a pas lu la recherche dans son adresse : on la tape dans son champ.
const FILL = (q) => `(() => {
  const i = document.querySelector('input[type=search], input[name=q], input[name=query], input[placeholder*="echerch"], input[aria-label*="echerch"], input[placeholder*="earch"], input[aria-label*="earch"]');
  if (!i || i.value) return false;
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
  i.focus(); set.call(i, ${JSON.stringify(String(q))});
  i.dispatchEvent(new Event("input", { bubbles: true })); i.dispatchEvent(new Event("change", { bubbles: true }));
  return true;
})()`;

// Une carte correspond à un titre si l'un de ses libellés est exactement ce titre
// (ou commence par « titre - », « titre : », « titre, saison… »).
function cardMatches(card, names) {
  return card.labels.some((l) => {
    const n = normTitle(l);
    return names.some((t) => n === t || n.startsWith(t + " saison") || n.startsWith(t + " season") || n.startsWith(t + " regarder") || n.startsWith(t + " watch"));
  });
}

// Type d'offre lu sur la carte (Prime mélange inclus et location/achat).
function offerType(key, card) {
  if (key !== "prime") return "abonnement";
  if (/store|boutique|magasin|louer|acheter|location|achat|rent|buy/i.test(card.text)) return "location";
  if (/channel|cha[iî]ne|abonnez-vous|essai gratuit|free trial/i.test(card.text)) return "chaine";
  return "abonnement";
}

// Analyse le résultat d'une page de recherche → { status, matches: [index → {url,type}] }
function analyse(key, page, results) {
  const s = SEARCH[key];
  let path = "";
  try { path = new URL(page.url).pathname; } catch {}
  if (s.loggedOut && s.loggedOut.test(path)) return { status: "logged_out", matches: [] };
  const cards = page.cards.filter((c) => s.link.test(c.path));
  const matches = results.map((r) => {
    const names = [r.title, r.original_title].filter(Boolean).map(normTitle).filter((n) => n.length >= 2);
    const hits = cards.filter((c) => cardMatches(c, names));
    if (!hits.length) return null;
    // Prime : préférer une offre incluse à une location
    const best = hits.map((c) => ({ c, t: offerType(key, c) })).sort((a, b) => (a.t === "abonnement" ? 0 : 1) - (b.t === "abonnement" ? 0 : 1))[0];
    let url = best.c.href;
    if (key === "netflix") { const m = best.c.path.match(/\/(title|watch)\/(\d+)/); if (m) url = "https://www.netflix.com/title/" + m[2]; }
    return { url: url.split("?")[0].split("#")[0] === url ? url : url, type: best.t };
  });
  return { status: cards.length ? "ok" : "empty", matches };
}

module.exports = { SEARCH, EXTRACT, FILL, analyse, cardMatches, offerType };
