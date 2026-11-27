// Dates de sortie en France lues sur les pages des plateformes (texte affiché en français).
// Exemples reconnus : « Nouvel épisode le vendredi », « Nouveaux épisodes tous les mercredis »,
// « Disponible le 4 décembre », « Bientôt disponible : 12 déc. », « Nouvelle saison le 3 janvier »,
// « Prochain épisode : vendredi 4 décembre », « Saison 3 disponible le 12 décembre 2026 ».
// Prime Video : dates de sortie des épisodes déjà sortis → rythme hebdomadaire probable.

const MONTHS = { janv: 0, janvier: 0, fevr: 1, fevrier: 1, fev: 1, mars: 2, avr: 3, avril: 3, mai: 4, juin: 5, juil: 6, juillet: 6, aout: 7,
  sept: 8, septembre: 8, oct: 9, octobre: 9, nov: 10, novembre: 10, dec: 11, decembre: 11 };
const DAYS = { dimanche: 0, lundi: 1, mardi: 2, mercredi: 3, jeudi: 4, vendredi: 5, samedi: 6 };
const fold = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, " ");
const midnight = (y, m, d) => new Date(y, m, d).getTime();
const dayStart = (ms) => { const d = new Date(ms); return midnight(d.getFullYear(), d.getMonth(), d.getDate()); };

const DATE_RE = /(\d{1,2})(?:er)? (janv(?:ier)?|fevr(?:ier)?|fev|mars|avr(?:il)?|mai|juin|juil(?:let)?|aout|sept(?:embre)?|oct(?:obre)?|nov(?:embre)?|dec(?:embre)?)\.?(?: (\d{4}))?/;
const WEEKDAY_RE = /(?:tous les |chaque |le |ce |des le )?(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)(s?)\b/;

// « 4 décembre » sans année : la prochaine occurrence (une date passée de plus d'une semaine = l'an prochain)
function dateFrom(m, now) {
  const d = +m[1], mo = MONTHS[m[2]], today = dayStart(now);
  if (mo == null || d < 1 || d > 31) return null;
  if (m[3]) return midnight(+m[3], mo, d);
  const y = new Date(now).getFullYear();
  let t = midnight(y, mo, d);
  if (t < today - 7 * 864e5) t = midnight(y + 1, mo, d);
  return t;
}
function nextWeekday(wd, now) {
  const t = dayStart(now), cur = new Date(t).getDay();
  return t + ((wd - cur + 7) % 7) * 864e5;
}

const TRIGGERS = [
  // Départ du catalogue : « Disponible jusqu'au 31 décembre », « Dernier jour pour regarder : 4 déc. »
  { kind: "expiry", re: /(jusqu'au|jusqu'a |plus que \d+ jours? pour|dernier jour|derniers jours|expire le|expire au|fin de disponibilite|fin de diffusion|quitte (?:netflix|le catalogue|mycanal|canal\+|disney\+|prime video) le|plus disponible (?:apres|a partir) du|retire le)/ },
  { kind: "episode", re: /(nouvel episode|nouveaux episodes|prochain episode|episode \d+ (?:disponible|le|:)|nouvel ep\b)/ },
  { kind: "season", re: /(nouvelle saison|saison (\d+) (?:disponible|le|:|des le|a partir du|arrive))/ },
  { kind: "release", re: /(bientot disponible|bientot sur|disponible (?:le|des le|a partir du|:)|a partir du|sortie le|en ligne le|arrive le)/ },
];

// Texte d'une page → [{ kind, at, weekly, text, season }]
function parse(text, now) {
  now = now || Date.now();
  const today = dayStart(now), out = [], seen = new Set();
  const lines = String(text || "").split(/\n|·|\||•/).map((l) => l.trim()).filter((l) => l && l.length <= 240);
  for (const raw of lines) {
    const l = fold(raw);
    for (const t of TRIGGERS) {
      const tm = l.match(t.re); if (!tm) continue;
      const after = l.slice(tm.index, tm.index + 90);
      const dm = after.match(DATE_RE), wm = after.match(WEEKDAY_RE);
      let at = null, weekly = false;
      const nm = !dm && after.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?\b/);
      if (dm) at = dateFrom(dm, now);
      else if (nm && +nm[2] >= 1 && +nm[2] <= 12) { // « 31/12 » ou « 31/12/2026 »
        const y0 = new Date(now).getFullYear(), y = nm[3] ? (nm[3].length === 2 ? 2000 + +nm[3] : +nm[3]) : y0;
        at = midnight(y, +nm[2] - 1, +nm[1]);
        if (!nm[3] && at < today - 7 * 864e5) at = midnight(y0 + 1, +nm[2] - 1, +nm[1]);
      }
      else if (t.kind === "expiry" && /aujourd'hui/.test(after)) at = today;
      else if (t.kind === "expiry" && /demain/.test(after)) at = today + 864e5;
      else if (t.kind === "expiry" && /plus que (\d+) jours?/.test(l)) at = today + +l.match(/plus que (\d+) jours?/)[1] * 864e5;
      else if (wm) { at = nextWeekday(DAYS[wm[1]], now); weekly = /tous les|chaque/.test(wm[0]) || wm[2] === "s" || t.kind === "episode"; }
      if (at == null || at < today - 864e5 || at > today + 400 * 864e5) continue;
      if (t.kind === "expiry") weekly = false;
      const sm = l.match(/saison (\d+)/);
      const key = t.kind + at;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ kind: t.kind, at, weekly, season: sm ? +sm[1] : null, text: raw.slice(0, 120) });
      break;
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

// Prime Video : « 19 nov. 2026 » de chaque épisode sorti. Sorties espacées de 7 jours et la
// dernière il y a moins de 10 jours → prochain épisode probable une semaine après.
function primeCadence(dates, now) {
  now = now || Date.now();
  const list = [...new Set((dates || []).map((s) => { const m = fold(s).match(DATE_RE); return m && m[3] ? dateFrom(m, now) : null; }).filter((x) => x != null))].sort((a, b) => a - b);
  if (list.length < 3) return null;
  const n = list.length, last = list[n - 1], g1 = Math.round((last - list[n - 2]) / 864e5), g2 = Math.round((list[n - 2] - list[n - 3]) / 864e5);
  if (g1 !== 7 || g2 !== 7) return null;
  if (dayStart(now) - last > 10 * 864e5) return null;
  let next = last + 7 * 864e5;
  while (next < dayStart(now)) next += 7 * 864e5;
  return { kind: "episode", at: next, weekly: true, probable: true, season: null, text: "Rythme hebdomadaire sur Prime Video" };
}

// Date de départ dans le code d'une fiche (données de la page) : champs comme
// "availabilityEndDate":1802732340000 (CANAL+) ou une ISO ; sinon le texte (« Disponible jusqu'au… »).
const END_KEYS = /"(availabilityEndDate|availabilityEndDateNear|availableUntil|availabilityEnd|endOfAvailability|expirationDate|expiresAt|rightsEndDate)"\s*:\s*"?([0-9]{10,13}|\d{4}-\d{2}-\d{2}[^"]{0,20})"?/;
function endFromHtml(html, now) {
  now = now || Date.now();
  const today = dayStart(now);
  const s = String(html || "");
  const m = s.match(END_KEYS);
  if (m) {
    let at = /^\d+$/.test(m[2]) ? +m[2] * (m[2].length === 10 ? 1000 : 1) : Date.parse(m[2]);
    if (at && at >= today - 864e5 && at < today + 5 * 365 * 864e5) return { at: dayStart(at), how: m[1] };
  }
  // Texte visible ou chaînes JSON : « Disponible jusqu'au 31 décembre », « Dernier jour… »
  const txt = s.replace(/\\u([0-9a-f]{4})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/<script[\s\S]*?<\/script>/gi, (x) => x.replace(/["{},\[\]]/g, "\n")).replace(/<[^>]+>/g, "\n");
  const ex = parse(txt, now).find((x) => x.kind === "expiry");
  return ex ? { at: ex.at, how: "texte" } : null;
}

module.exports = { parse, primeCadence, fold, endFromHtml };
