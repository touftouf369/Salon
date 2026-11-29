// « Continuer la lecture » alimenté par les plateformes :
//  1. ce qui joue dans un onglet de Salon (lecteur de la plateforme) ;
//  2. la rangée « Reprendre / Continuer à regarder » de l'accueil de chaque plateforme.

// Exécuté dans l'onglet : la vidéo principale en cours et ce que le lecteur annonce au
// système (Media Session : titre, épisode, image — ce qu'affichent les touches multimédia).
const PLAYING = `(() => {
  const vids = [...document.querySelectorAll("video")].filter((v) => isFinite(v.duration) && v.duration > 0);
  const v = vids.sort((a, b) => b.duration - a.duration)[0];
  if (!v || v.duration < 300) return null; // pas de film/épisode (bande-annonce, pub, aperçu)
  const md = navigator.mediaSession && navigator.mediaSession.metadata;
  const art = md && md.artwork && md.artwork.length ? md.artwork.slice().sort((a, b) => (parseInt((b.sizes || "0x0").split("x")[0]) || 0) - (parseInt((a.sizes || "0x0").split("x")[0]) || 0))[0].src : null;
  // D'abord les titres des lecteurs (Prime : titre + « S2 ép. 3 … », Netflix, Disney+), puis le reste
  const PLAYER_SEL = ".atvwebplayersdk-title-text, .atvwebplayersdk-subtitle-text, [data-uia=video-title], [data-testid*=title-field], [class*=title-bug], [class*=TitleBug]";
  const els = [...document.querySelectorAll(PLAYER_SEL), ...document.querySelectorAll("h1, h2, h3, h4, [data-uia*=title], [class*=title], [class*=Title], [class*=subtitle], [class*=Subtitle]")];
  const near = [...new Set(els.map((e) => (e.textContent || "").replace(/\\s+/g, " ").trim()))].filter((t) => t && t.length < 140).slice(0, 16);
  const og = document.querySelector("meta[property='og:image'], meta[name='twitter:image']");
  return {
    url: location.href,
    docTitle: document.title,
    meta: md ? { title: md.title || "", artist: md.artist || "", album: md.album || "" } : null,
    art: art || (og && og.content) || null,
    near,
    pos: Math.round(v.currentTime),
    dur: Math.round(v.duration),
    paused: v.paused,
  };
})()`;

// Exécuté sur l'accueil d'une plateforme : la rangée « Reprendre / Continuer à regarder ».
const CONTINUE_ROW = `(() => {
  const re = /(continuer (à|a) regarder|reprendre|poursuivre|continue watching|keep watching|reprenez)/i;
  const heads = [...document.querySelectorAll("h1, h2, h3, h4, [role=heading], [class*=rowHeader], [class*=row-header], [class*=RowHeader], [data-testid*=title], [class*=title]")]
    .filter((h) => re.test((h.textContent || "").trim()) && (h.textContent || "").trim().length < 80);
  const profileGate = !!document.querySelector(".profile-gate-container, [data-uia=profile-gate], .list-profiles") || /qui est-ce|who.s watching/i.test(document.body ? document.body.innerText.slice(0, 600) : "");
  const out = [];
  for (const h of heads) {
    // Remonter jusqu'au conteneur de la rangée (celui qui contient des liens avec image)
    let row = h.parentElement, hops = 0;
    while (row && hops < 6 && row.querySelectorAll("a[href] img, a[href] [style*=background]").length < 1) { row = row.parentElement; hops++; }
    if (!row) continue;
    for (const a of row.querySelectorAll("a[href]")) {
      const img = a.querySelector("img");
      const label = [a.getAttribute("aria-label"), a.getAttribute("title"), img && img.getAttribute("alt"), a.textContent]
        .map((t) => (t || "").replace(/\\s+/g, " ").trim()).find((t) => t && t.length < 160);
      if (!label) continue;
      let src = img && (img.currentSrc || img.src);
      if (!src) { const bg = a.querySelector("[style*=background]"); const m = bg && bg.getAttribute("style").match(/url\\(["']?([^"')]+)/); if (m) src = m[1]; }
      const bar = a.querySelector("[role=progressbar], progress, [class*=progress] [style*=width], [class*=Progress] [style*=width]");
      let progress = null;
      if (bar) {
        const now = bar.getAttribute("aria-valuenow"), max = bar.getAttribute("aria-valuemax") || 100;
        if (now != null) progress = Number(now) / Number(max);
        else { const w = (bar.getAttribute("style") || "").match(/width:\\s*([\\d.]+)%/); if (w) progress = Number(w[1]) / 100; }
      }
      out.push({ href: new URL(a.getAttribute("href"), location.href).href, label, img: src || null, progress: isFinite(progress) ? progress : null, text: (a.textContent || "").replace(/\\s+/g, " ").trim().slice(0, 200) });
    }
    if (out.length) break;
  }
  return { url: location.href, profileGate, items: out.slice(0, 20) };
})()`;

const HOME = {
  netflix: "https://www.netflix.com/browse",
  disney: "https://www.disneyplus.com/fr-fr/home",
  prime: "https://www.primevideo.com/",
  canal: "https://www.canalplus.com/",
};

// Saison / épisode dans un texte : « S1:E3 », « S1 É3 », « Saison 1 Épisode 3 », « S. 2 Ép. 2 »…
function parseEpisode(text) {
  const t = String(text || "");
  let m = t.match(/\bS(?:aison|eason)?\s*\.?\s*(\d{1,2})\s*[:,.\-–|/ ]*\s*(?:[ÉEé]p?(?:isode)?|Ep)\s*\.?\s*(\d{1,3})\b/i);
  if (m) return { s: Number(m[1]), n: Number(m[2]) };
  m = t.match(/\b(?:Saison|Season)\s*(\d{1,2})\b.*?\b(?:[ÉE]pisode|Ép\.?|Ep\.?)\s*(\d{1,3})\b/i);
  if (m) return { s: Number(m[1]), n: Number(m[2]) };
  return null;
}
// Titre d'épisode après « S1:E3 » : « S1:E3 « Le titre » », « S1 É3 · Le titre », « Épisode 3 : Le titre »
function episodeTitle(text) {
  const m = String(text || "").match(/(?:S\s*\d+\s*[:.\- ]*\s*[ÉEé]p?\s*\.?\s*\d+|[ÉE]pisode\s*\d+)\s*[:·\-–«"“]*\s*(.+?)\s*[»"”]?$/i);
  const t = m && m[1].trim();
  return t && !/^\d+$/.test(t) && t.length < 120 ? t.replace(/^[«"“]\s*|\s*[»"”]$/g, "") : null;
}
const SUFFIX = /\s*[|\-–:]\s*(Netflix|Disney\+|Disney Plus|Prime Video|Amazon|myCANAL|CANAL\+)\s*$/i;
const PREFIX = /^\s*(Netflix|Disney\+|Disney Plus|Prime Video|Amazon(\.\w+)?|myCANAL|CANAL\+)\s*[:|\-–]\s*/i;
function cleanShowTitle(t) {
  return String(t || "").replace(SUFFIX, "").replace(PREFIX, "").replace(/^(Regarder|Watch)\s+/i, "").replace(/\s*[|\-–]\s*(Saison|Season)\s*\d+.*$/i, "").trim();
}

// Libellés des tuiles : « Badge Nouveau film Le Rêve Américain Il reste 1 h 20 min » → « Le Rêve Américain »
function cleanBadges(t) {
  return String(t || "")
    .replace(/^\s*(?:badge\s+)?(?:(?:(?:nouveau|nouvel|nouvelle|nouveaux|nouvelles|new)\s+(?:films?|séries?|épisodes?|saisons?)|nouveaut[ée]s?|exclusivit[ée]|inédit|top\s*10)\s+)+/i, "")
    .replace(/\s+(?:il\s+reste|plus\s+que|reste|remaining|\d+\s*(?:h|min)\s+restantes?).*$/i, "")
    .trim();
}
// Ce qui joue → { title, season, episode, episodeTitle, url, art, pos, dur }
function interpretPlaying(key, p) {
  if (!p) return null;
  const meta = p.meta || { title: "", artist: "", album: "" };
  const strings = [meta.title, meta.artist, meta.album, p.docTitle, ...(p.near || [])].filter(Boolean);
  let ep = null, epText = null;
  for (const s of strings) { const e = parseEpisode(s); if (e) { ep = e; epText = s; break; } }
  // Titre de la série/du film : celui qui ne contient pas l'épisode
  let title = null;
  const candidates = [meta.album, meta.title, meta.artist, p.docTitle, ...(p.near || [])].map(cleanShowTitle)
    .filter((t) => t && t.length >= 2 && t.length < 100 && !parseEpisode(t) && !/^(netflix|disney\+|prime video|mycanal|canal\+|lecture|player|lecteur)$/i.test(t));
  if (ep) title = candidates.find((t) => t !== epText) || null;
  else title = candidates[0] || null;
  if (!title) return null;
  let epTitle = ep ? episodeTitle(epText) : null;
  if (ep && !epTitle && meta.title && meta.title !== title && !parseEpisode(meta.title)) epTitle = meta.title;
  if (epTitle && epTitle === title) epTitle = null;
  return {
    platform: key, title, season: ep ? ep.s : null, episode: ep ? ep.n : null, episodeTitle: epTitle,
    url: resumeUrl(key, p.url), art: safeHttps(p.art), pos: p.pos, dur: p.dur, at: Date.now(),
  };
}

// Rangée « Reprendre » → [{ title, season, episode, url, art, progress }]
function interpretRow(key, row) {
  if (!row || !Array.isArray(row.items)) return [];
  const seen = new Set();
  return row.items.map((it) => {
    const ep = parseEpisode(it.label) || parseEpisode(it.text);
    const title = cleanShowTitle(cleanBadges(String(it.label)).replace(/\s*[,·\-–:]\s*(S(?:aison|eason)?\s*\d+.*|[ÉE]p(?:isode)?\.?\s*\d+.*)$/i, "").replace(/\s*\d+\s*%\s*$/, ""));
    return { platform: key, title, season: ep ? ep.s : null, episode: ep ? ep.n : null, url: safeHttps(resumeUrl(key, it.href)), art: safeHttps(it.img), progress: it.progress, at: Date.now(), imported: true };
  }).filter((x) => x.title && x.title.length >= 2 && x.url && !seen.has(x.title.toLowerCase()) && seen.add(x.title.toLowerCase()));
}

// Image d'un titre : la page de sa fiche sur la plateforme (balise og:image)
function artPage(key, url) {
  try {
    const u = new URL(url);
    if (key === "netflix") { const m = u.pathname.match(/\/(?:watch|title)\/(\d+)/); return m ? "https://www.netflix.com/title/" + m[1] : null; }
    return u.protocol === "https:" ? u.href : null;
  } catch { return null; }
}
function ogImage(html) {
  const h = String(html || "");
  const m = h.match(/<meta[^>]+(?:property|name)=["'](?:og:image|twitter:image)["'][^>]*content=["']([^"']+)/i)
    || h.match(/<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["'](?:og:image|twitter:image)["']/i);
  return m ? safeHttps(m[1].replace(/&amp;/g, "&")) : null;
}

// Adresse pour reprendre la lecture directement (sans paramètres de suivi)
function resumeUrl(key, url) {
  try {
    const u = new URL(url);
    if (key === "netflix") { const m = u.pathname.match(/\/watch\/(\d+)/); if (m) return "https://www.netflix.com/watch/" + m[1]; }
    u.hash = "";
    u.pathname = u.pathname.replace(/\/ref=[^/]*$/, ""); // Amazon : suivi dans le chemin
    for (const k of [...u.searchParams.keys()]) if (/^(ref|ref_|trackId|tctx|utm_|t)$/.test(k) || k.startsWith("utm_")) u.searchParams.delete(k);
    return u.href;
  } catch { return null; }
}
function safeHttps(u) { try { const x = new URL(String(u)); return x.protocol === "https:" ? x.href : null; } catch { return null; } }

module.exports = { PLAYING, CONTINUE_ROW, HOME, parseEpisode, episodeTitle, cleanShowTitle, interpretPlaying, interpretRow, resumeUrl, artPage, ogImage, cleanBadges };
