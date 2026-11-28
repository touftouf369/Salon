// Les plateformes intégrées à Salon. Chacune a sa propre session persistante :
// tu t'y connectes une fois, la connexion reste (comme dans un navigateur).
const SERVICES = {
  netflix: {
    name: "Netflix",
    color: "#E50914",
    home: "https://www.netflix.com/browse",
    login: "https://www.netflix.com/login",
    hosts: /(^|\.)(netflix\.com|nflxext\.com)$/,
    cookieDomain: /(^|\.)netflix\.com$/,
    // Netflix pose NetflixId même avant connexion : on lui demande plutôt
    // si /browse renvoie vers la page de connexion.
    authCookies: null,
    authCookieNames: ["NetflixId", "SecureNetflixId"],
    probe: { url: "https://www.netflix.com/browse", loggedOut: /\/(login|signup|[a-z]{2}(-[a-z]{2})?\/?$)/ },
  },
  disney: {
    name: "Disney+",
    color: "#3D6BFF",
    home: "https://www.disneyplus.com/fr-fr/home",
    login: "https://www.disneyplus.com/fr-fr/login",
    hosts: /(^|\.)(disneyplus\.com|disney-plus\.net|bamgrid\.com)$/,
    cookieDomain: /(^|\.)disneyplus\.com$/,
    authCookies: null, // Disney+ garde sa connexion hors des cookies :
    // on ouvre son accueil en arrière-plan ; déconnecté, il renvoie vers /identity/login.
    probeWindow: { url: "https://www.disneyplus.com/fr-fr/home", loggedOut: /\/identity\/|\/login|\/welcome|\/sign-up/, loggedIn: /\/(home|browse|search|play|video|series|movies|watchlist|originals)(\/|$)/ },
  },
  prime: {
    name: "Prime Video",
    color: "#1FB6E8",
    home: "https://www.primevideo.com/",
    login: "https://www.primevideo.com/",
    hosts: /(^|\.)(primevideo\.com|amazon\.(fr|com|de|co\.uk))$/,
    cookieDomain: /(^|\.)(primevideo\.com|amazon\.(fr|com))$/,
    authCookies: ["at-main", "at-acbfr", "at-acbde", "x-main"],
    authCookieNames: ["at-main", "at-acbfr", "at-acbde", "x-main", "sess-at-main", "sess-at-acbfr"],
    // Logo officiel (blanc) que le site déclare lui-même dans sa feuille de style
    logo: { cssClass: "pv-brand-logo", cssHost: /^m\.media-amazon\.com$/ },
  },
  canal: {
    name: "CANAL+",
    color: "#D9D9DD",
    home: "https://www.canalplus.com/",
    login: "https://www.canalplus.com/",
    hosts: /(^|\.)(canalplus\.com|canal-plus\.com|mycanal\.fr)$/,
    cookieDomain: /(^|\.)canalplus\.com$/,
    authCookies: null,
    // Logo officiel : celui affiché dans l'en-tête de canalplus.com (lu dans la page, avec ta session)
    logo: { dom: true },
    // Pas de cookie de connexion reconnaissable : Salon regarde la page (profil ou « Se connecter »)
    probeDom: { url: "https://www.canalplus.com/" }
  },
};

// Renvoie la clé du service qui doit afficher cette adresse, ou null.
function serviceFor(url) {
  let u;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  for (const [key, s] of Object.entries(SERVICES)) if (s.hosts.test(u.hostname)) return key;
  return null;
}

// Décide quoi faire d'un lien ouvert depuis Salon ou depuis une plateforme.
//  - { action: "tab", service, url } : ouvrir dans l'onglet de la plateforme
//  - { action: "external", url }     : navigateur du système (sites sans rapport)
//  - { action: "ignore" }            : adresse invalide ou dangereuse
// Bandes-annonces : YouTube s'ouvre dans une fenêtre de Salon, sans compte.
const TRAILER_HOSTS = /(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)$/;

function route(url) {
  try {
    const u = new URL(url);
    if ((u.protocol === "https:" || u.protocol === "http:") && TRAILER_HOSTS.test(u.hostname)) return { action: "trailer", url: normalizeYouTube(u) };
  } catch {}
  const key = serviceFor(url);
  if (key) return { action: "tab", service: key, url: normalize(key, url) };
  try {
    const u = new URL(url);
    if (u.protocol === "https:" || u.protocol === "http:") return { action: "external", url: u.href };
  } catch {}
  return { action: "ignore" };
}

function normalize(_key, url) { return new URL(url).href; }
// youtu.be/ID → page YouTube complète
function normalizeYouTube(u) {
  if (u.hostname === "youtu.be") {
    const id = u.pathname.slice(1).split("/")[0];
    if (/^[\w-]{11}$/.test(id)) return "https://www.youtube.com/watch?v=" + id;
  }
  return u.href;
}

// État de connexion à partir des cookies de la session du service.
//  "connected" : un cookie de connexion connu est présent
//  "disconnected" : aucun cookie de connexion connu
//  "unknown" : le service ne se détecte pas par cookies (vérifier dans l'onglet)
function loginState(key, cookies) {
  const s = SERVICES[key];
  const mine = cookies.filter((c) => s.cookieDomain.test(String(c.domain || "").replace(/^\./, "")));
  if (!s.authCookies) return mine.length ? "unknown" : "disconnected";
  const now = Date.now() / 1000;
  const ok = mine.some((c) => s.authCookies.includes(c.name) && c.value && (!c.expirationDate || c.expirationDate > now));
  return ok ? "connected" : "disconnected";
}

// État d'après une adresse vue dans l'onglet ou la fenêtre témoin (Disney+).
function urlState(key, url) {
  const p = SERVICES[key].probeWindow;
  if (!p) return null;
  let path = "";
  try { path = new URL(url).pathname; } catch { return null; }
  if (p.loggedOut.test(path)) return "disconnected";
  if (p.loggedIn.test(path)) return "connected";
  return null;
}

// Interprète la réponse de la page témoin d'un service (voir probe ci-dessus).
//  result : { redirect: "https://…" } ou { status: 200 } ou null (pas de réponse)
function probeState(key, result) {
  const p = SERVICES[key].probe;
  if (!p || !result) return null;
  if (result.redirect) {
    let path = "";
    try { path = new URL(result.redirect, p.url).pathname; } catch { return null; }
    return p.loggedOut.test(path) ? "disconnected" : "connected";
  }
  if (result.status >= 200 && result.status < 300) return "connected";
  return null;
}

// Agent utilisateur de Chrome, sans la mention Electron ni le nom de l'app
// (certaines plateformes refusent les navigateurs qu'elles ne reconnaissent pas).
function chromeUserAgent(ua, appName) {
  let out = String(ua).replace(/\sElectron\/\S+/, "");
  if (appName) out = out.replace(new RegExp("\\s" + appName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\/\\S+", "i"), "");
  return out.replace(/\s{2,}/g, " ").trim();
}

// Erreurs de lecture protégée qui viennent de la signature manquante de Salon.
//  Netflix : E100, M7701-1003, M7121…   Disney+ : 83   Prime Video : 7235, 1060
const DRM_ERRORS = {
  netflix: /(Code d.erreur|Error Code)\s*:?\s*(E100|M7701|M7121|M7111|M7357|M7363|M7703|M7053)\b/i,
  disney: /(Code d.erreur|Error Code)\s*:?\s*83\b/i,
  prime: /(Code d.erreur|Error Code)\s*:?\s*(7235|1060)\b/i,
};
const NETFLIX_DRM_ERR = DRM_ERRORS.netflix;

// Logo déclaré par le site dans sa feuille de style : .classe{background-image:url(data:image/svg+xml;base64,…)}
// Un SVG sûr (pas de script, pas de lien externe) → data:image/svg+xml;base64,…
function safeSvg(svg) {
  svg = String(svg || "");
  if (svg.length > 200000 || !/^\s*(<\?xml[^>]*>\s*)?<svg\b/i.test(svg) || /<script|\son\w+\s*=|javascript:|<foreignObject|href\s*=\s*["']?(?!#)/i.test(svg)) return null;
  return "data:image/svg+xml;base64," + Buffer.from(svg, "utf8").toString("base64");
}
function cssLogo(css, cssClass) {
  const esc = cssClass.replace(/[^\w-]/g, "");
  const rule = String(css).match(new RegExp(`\\.${esc}\\s*\\{[^}]*?background-image\\s*:\\s*url\\(\\s*["']?(data:image/svg\\+xml;base64,[A-Za-z0-9+/=]+)`));
  if (!rule) return null;
  return safeSvg(Buffer.from(rule[1].split(",")[1], "base64").toString("utf8")) ? rule[1] : null;
}
// Lu dans la page affichée : le logo de l'en-tête (SVG en ligne ou image), en blanc sur fond sombre
const PAGE_LOGO = `(() => {
  const ok = (el) => { const r = el.getBoundingClientRect(); return r.width >= 40 && r.height >= 12 && r.top < 200; };
  const sel = 'header a[href="/"] svg, header a[href^="/"][aria-label*="anal" i] svg, a[aria-label*="canal" i] svg, header svg[aria-label*="canal" i], header svg title, header img[alt*="canal" i], a[href="/"] img[alt*="canal" i], img[alt*="canal" i]';
  for (let el of document.querySelectorAll(sel)) {
    if (el.tagName.toLowerCase() === "title") el = el.closest("svg");
    if (!el || !ok(el)) continue;
    if (el.tagName.toLowerCase() === "svg") {
      const c = el.cloneNode(true);
      c.setAttribute("xmlns", "http://www.w3.org/2000/svg");
      const col = getComputedStyle(el).color || "#fff";
      if (!c.getAttribute("viewBox")) { const b = el.getBBox ? el.getBBox() : null; if (b && b.width) c.setAttribute("viewBox", [b.x, b.y, b.width, b.height].join(" ")); }
      c.removeAttribute("class"); c.removeAttribute("style");
      return { svg: c.outerHTML.replace(/currentColor/g, col) };
    }
    return { src: el.currentSrc || el.src };
  }
  return null;
})()`;
function stylesheetLinks(html, base, hostRe) {
  return [...String(html).matchAll(/<link\b[^>]*rel=["']stylesheet["'][^>]*>/gi)].map((m) => {
    const h = m[0].match(/\bhref\s*=\s*["']([^"']+)["']/i);
    try { return h ? new URL(h[1].replace(/&amp;/g, "&"), base) : null; } catch { return null; }
  }).filter((u) => u && u.protocol === "https:" && hostRe.test(u.hostname)).map((u) => u.href);
}

// Rangée « Dernière chance » sur la page d'accueil d'une plateforme (Netflix, CANAL+)
const HOME_SCAN = `(() => {
  const RE = /derni[eè]re chance|derniers jours|bient[oô]t (indisponible|retir)|quitte(nt)? bient[oô]t|partent bient[oô]t|plus que quelques jours|avant (qu'il|qu'ils|leur) (ne )?parte|last chance|leaving soon/i;
  const heads = [...document.querySelectorAll('h1,h2,h3,h4,[role=heading],[data-uia="row-title"],.row-header-title,.rowTitle')];
  const rowsSeen = [...new Set(heads.map((h) => (h.innerText || "").trim()).filter((t) => t && t.length < 80))].slice(0, 80);
  const out = [];
  for (const h of heads) {
    if (!RE.test(h.innerText || "")) continue;
    let row = h.parentElement;
    for (let i = 0; i < 6 && row && row.querySelectorAll("a[href]").length < 2; i++) row = row.parentElement;
    if (!row) continue;
    for (const a of row.querySelectorAll("a[href]")) {
      const img = a.querySelector("img");
      const title = (a.getAttribute("aria-label") || (img && img.alt) || a.innerText || "").trim().split("\\n")[0];
      if (!title || title.length > 120 || out.some((x) => x.href === a.href)) continue;
      out.push({ title, href: a.href, img: img ? img.currentSrc || img.src : null, row: (h.innerText || "").trim() });
    }
  }
  return { rowsSeen, items: out.slice(0, 40) };
})()`;

// Connecté ou pas, d'après la page (fenêtre cachée seulement) : CANAL+ met « Se connecter » ou
// « Se déconnecter » / les profils dans le menu « Menu, compte et connexion » de l'en-tête.
const LOGIN_DOM = `(async () => {
  const seen = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const label = (e) => ((e.innerText || "") + " " + (e.getAttribute("aria-label") || "")).trim().toLowerCase();
  const OUT = /^(se connecter|s'identifier|s’identifier|me connecter|identifiez-vous)$/;
  const IN = /^(se d[ée]connecter|d[ée]connexion|changer de profil|g[ée]rer les profils|mon compte|mon profil)$/;
  const decide = () => {
    // Écran de choix du profil (« Qui regarde ? ») : seul un compte connecté l'affiche
    if (/qui regarde|choisissez (un|votre) profil|choisir (un|votre) profil/i.test(document.body ? document.body.innerText.slice(0, 1500) : "")) return "connected";
    const t = [...document.querySelectorAll("a,button,[role=menuitem]")].filter(seen).map((e) => (e.innerText || e.getAttribute("aria-label") || "").trim().toLowerCase());
    if (t.some((x) => IN.test(x))) return "connected";
    if (t.some((x) => OUT.test(x))) return "disconnected";
    return null;
  };
  let st = decide();
  if (st) return st;
  const trig = [...document.querySelectorAll('[data-testid="dropdown-trigger"],button[aria-haspopup],header button')].find((e) => seen(e) && /compte|connexion|profil/.test(label(e)));
  if (!trig) return null;
  trig.click();
  await new Promise((r) => setTimeout(r, 1500));
  st = decide();
  trig.click();
  return st;
})()`;

// Écran de choix du profil (CANAL+ « Qui regarde ? », Netflix « Qui est-ce ? ») : on clique sur le
// profil réglé dans Comptes (« Alex »…). Sans nom réglé et si fallbackFirst : le premier profil
// (jamais « Ajouter », « Gérer », « Modifier » ni un profil Enfants). Renvoie true si on a cliqué.
const PROFILE_GATE_RE = "qui regarde|qui est-ce|who.s watching|choisissez (un|votre) profil|choisir (un|votre) profil";
function profilePick(name, fallbackFirst) {
  return `(() => {
  const want = ${JSON.stringify(String(name || "").trim())};
  const fold = (t) => String(t || "").normalize("NFD").replace(/[\\u0300-\\u036f]/g, "").toLowerCase().replace(/\\s+/g, " ").trim();
  const txt = document.body ? document.body.innerText.slice(0, 1500) : "";
  const gate = !!document.querySelector(".profile-gate-container, [data-uia=profile-gate], .list-profiles") || new RegExp(${JSON.stringify(PROFILE_GATE_RE)}, "i").test(txt);
  if (!gate) return false;
  const seen = (e) => { const r = e.getBoundingClientRect(); return r.width > 20 && r.height > 20; };
  const clickable = "a,button,[role=button],[role=link],li[tabindex],div[tabindex]";
  const label = (e) => fold(e.innerText || e.getAttribute("aria-label") || "");
  if (want) {
    const w = fold(want);
    const hit = [...document.querySelectorAll(clickable + ",.profile-name,[data-uia*=profile-name],span,p")].filter(seen).find((e) => label(e) === w);
    if (!hit) return false;
    (hit.closest(clickable) || hit).click();
    return true;
  }
  if (!${fallbackFirst ? "true" : "false"}) return false;
  const skip = /ajouter|gerer|modifier|creer|enfants?|kids|jeunesse/;
  const cands = [...document.querySelectorAll(clickable)].filter((e) => seen(e) && e.querySelector("img,svg,picture,[style*='background']") && !skip.test(label(e)) && label(e).length <= 40);
  const el = cands.find((e) => !cands.some((o) => o !== e && e.contains(o))) || cands[0];
  if (!el) return false;
  el.click();
  return true;
})()`;
}

// Toutes les cartes de titres d'une page (CANAL+ : …/h/123_456 ; Netflix : /title/123 ou /watch/123)
const CARD_LINKS = `(() => [...document.querySelectorAll("a[href]")].map((a) => {
  const img = a.querySelector("img");
  return { href: a.href, title: (a.getAttribute("aria-label") || (img && img.alt) || a.innerText || "").trim().split("\\n")[0].slice(0, 140), img: img ? img.currentSrc || img.src : null };
}).filter((x) => /\\/h\\/\\d+_\\d+|\\/(title|watch)\\/\\d+/.test(x.href)))()`;
// Pages parcourues pour « Dernière chance » quand JustWatch n'annonce rien
const CATALOG_PAGES = {
  canal: ["https://www.canalplus.com/", "https://www.canalplus.com/cinema/", "https://www.canalplus.com/series/"],
  // Netflix : la recherche « Dernière chance » liste tous les titres qui partent (astuce Netflix)
  netflix: ["https://www.netflix.com/search?q=Derni%C3%A8re%20chance"],
};
// Adresse de fiche à lire pour une carte (sans paramètres de suivi)
function ficheUrl(key, href) {
  try {
    const u = new URL(href);
    if (key === "netflix") { const m = u.pathname.match(/\/(?:title|watch)\/(\d+)/); return m ? "https://www.netflix.com/title/" + m[1] : null; }
    if (key === "canal") return /\/h\/\d+_\d+/.test(u.pathname) && /(^|\.)canalplus\.com$/.test(u.hostname) ? "https://www.canalplus.com" + u.pathname : null;
  } catch {}
  return null;
}

// Netflix : écoute des données que la page charge (fetch / XHR) pendant le défilement, pour y trouver
// la date de départ des titres (champs « fin de disponibilité », « dernier jour », messages…).
// Installé dans la page (monde principal) ; ne lit que les réponses JSON de netflix.com.
const NETFLIX_CAPTURE = `(() => {
  if (window.__salonCap) return true;
  const cap = window.__salonCap = { hits: [], keys: {}, n: 0 };
  const KEY = /(availab[a-z]*(end|until|expir)|leav|expir|lastday|last_day|enddate|end_date|untildate|supplemental|badge|offbeat)/i;
  const TITLE = ["title", "name", "titleName", "displayName"];
  const walk = (o, ctx, depth) => {
    if (!o || typeof o !== "object" || depth > 14 || cap.hits.length > 400) return;
    if (Array.isArray(o)) { for (const x of o.slice(0, 400)) walk(x, ctx, depth + 1); return; }
    let t = ctx.t, id = ctx.id;
    const sv = (x) => (typeof x === "string" ? x : x && typeof x === "object" && typeof x.value === "string" ? x.value : null); // falcor : { value: "…" }
    for (const k of TITLE) { const v = sv(o[k]); if (v && v.length < 140) { t = v; break; } }
    for (const k of ["videoId", "id", "unifiedEntityId"]) if ((typeof o[k] === "number" || typeof o[k] === "string") && String(o[k]).length < 40) { id = o[k]; break; }
    for (const [k, v] of Object.entries(o)) {
      // Le message lui-même, quel que soit le nom du champ : « Dernier jour sur Netflix : 30 novembre »
      if (typeof v === "string" && v.length < 200 && /dernier jour|disponible jusqu|last day/i.test(v)) { cap.keys["(texte) " + k] = (cap.keys["(texte) " + k] || 0) + 1; cap.hits.push({ t, id, k, v }); }
      else if (KEY.test(k)) {
        cap.keys[k] = (cap.keys[k] || 0) + 1;
        if (v != null && (typeof v !== "object" || Object.keys(v).length < 12)) cap.hits.push({ t, id, k, v: typeof v === "object" ? JSON.stringify(v).slice(0, 200) : String(v).slice(0, 200) });
      }
      // falcor : videos { "81000001": { … } } → la clé est le numéro du titre
      if (v && typeof v === "object") walk(v, { t: /^\\d{5,}$/.test(k) ? null : t, id: /^\\d{5,}$/.test(k) ? k : id }, depth + 1);
    }
  };
  const take = (txt) => { try { cap.n++; walk(JSON.parse(txt), {}, 0); } catch {} };
  const f = window.fetch;
  window.fetch = function (...a) { return f.apply(this, a).then((r) => { try { const ct = r.headers.get("content-type") || ""; if (/json/i.test(ct)) r.clone().text().then(take).catch(() => {}); } catch {} return r; }); };
  const o = XMLHttpRequest.prototype.open, s = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function (...a) { this.addEventListener("load", () => { try { if (/json/i.test(this.getResponseHeader("content-type") || "") && typeof this.responseText === "string") take(this.responseText); } catch {} }); return s.apply(this, a); };
  // Données déjà présentes dans la page au chargement
  try { if (window.netflix && window.netflix.falcorCache) walk(window.netflix.falcorCache, {}, 0); } catch {}
  return true;
})()`;

// Liste publique des titres qui quittent Netflix en France (fr.flixboss.com/partant) : chaque lien de
// titre avec la date écrite à côté (ou le dernier intertitre daté au-dessus).
const LEAVING_LIST = { url: "https://fr.flixboss.com/partant" };
const LIST_SCAN = `(() => {
  const DATE = /\\b(\\d{1,2})(?:er)?\\s+(janv|f[ée]vr|mars|avr|mai|juin|juil|ao[uû]t|sept|oct|nov|d[ée]c)[a-zéû]*\\.?(?:\\s+(\\d{4}))?|\\b(\\d{1,2})\\/(\\d{1,2})(?:\\/(\\d{2,4}))?\\b/i;
  const NAV = /^(accueil|connexion|s.inscrire|menu|rechercher|nouveaut|partant|top|films?|s[ée]ries?|plus|voir|tous|toutes|suivant|pr[ée]c[ée]dent|date|note imdb|trier par|\\d+ titres?)$/i;
  const own = (e) => [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(" ").replace(/\\s+/g, " ").trim();
  const out = [], seen = new Set(); let label = null;
  const all = [...document.body.querySelectorAll("*")];
  for (const e of all) {
    if (e.closest("header,nav,footer,script,style")) continue;
    const t = (e.innerText || "").replace(/\\s+/g, " ").trim();
    // Étiquette de date (« Aujourd'hui, 27 novembre », « Lundi 30 novembre ») : texte court daté, sans titre dedans
    if (t.length <= 40 && DATE.test(t) && !e.querySelector("h1,h2,h3,h4,h5,img") && own(e)) { label = t; continue; }
    // Titre d'une carte : intertitre ou élément « title »
    if (!/^H[2-5]$/.test(e.tagName) && !/title|name/i.test(e.className || "")) continue;
    const title = t.split(" • ")[0].slice(0, 140);
    if (!title || title.length > 100 || NAV.test(title) || DATE.test(title) || /supprimera|disparaissent|bient[oô]t|^\\d/i.test(title) || seen.has(title)) continue;
    let card = e.parentElement;
    for (let k = 0; k < 5 && card && !card.querySelector("img") && (card.innerText || "").length < 600; k++) card = card.parentElement;
    if (!card) continue;
    const ct = (card.innerText || "").replace(/\\s+/g, " ").trim();
    if (ct.length > 1500) continue;
    const inCard = (ct.match(DATE) || [])[0];
    const d = inCard || label || (/aujourd.hui/i.test(ct) ? "aujourd'hui" : /demain/i.test(ct) ? "demain" : null);
    if (!d) continue;
    seen.add(title);
    const img = card.querySelector("img"), a = e.closest("a") || card.querySelector("a[href]");
    const meta = (ct.match(/\\b(19|20)\\d{2}\\s*[•·]\\s*([^\\d]{2,80}?)(?=\\s\\d|$)/) || []);
    const p = card.querySelector("p");
    out.push({ title, date: d, href: a ? a.href : null, year: meta[0] ? +meta[0].slice(0, 4) : null, genres: meta[2] ? meta[2].split(/,\\s*/).map((g) => g.trim()).filter(Boolean).slice(0, 3) : [],
      summary: p ? (p.innerText || "").trim().slice(0, 400) : "", text: ct.slice(0, 400), img: img ? img.currentSrc || img.src : null });
  }
  return { title: document.title, links: all.length, items: out.slice(0, 400), sample: (document.body ? document.body.innerText : "").slice(0, 600) };
})()`;

module.exports = { profilePick, LEAVING_LIST, LIST_SCAN, NETFLIX_CAPTURE, CARD_LINKS, CATALOG_PAGES, ficheUrl, LOGIN_DOM, HOME_SCAN, cssLogo, safeSvg, PAGE_LOGO, stylesheetLinks, SERVICES, serviceFor, route, loginState, probeState, urlState, chromeUserAgent, NETFLIX_DRM_ERR, DRM_ERRORS };
