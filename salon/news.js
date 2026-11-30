// Nouveautés : nouvelle saison ou nouvel épisode d'une série que tu as regardée.
// Utilisé par la page Salon (window.SalonNews) et par les tests (module.exports).
(function (root) {
  const t = (e) => Date.parse(e.airstamp || "") || 0;
  const day = (ms) => new Date(ms).toLocaleDateString("fr-FR", { day: "numeric", month: "long" });
  const quote = (title) => (title ? ` « ${title} »` : "");

  // item : la série dans Salon (watched, lastEp, epBaseline) ; data : épisodes TVmaze.
  // Renvoie { update, note } : update à enregistrer sur la série, note à afficher (ou null).
  function computeNews(item, data, now) {
    now = now || Date.now();
    const eps = (data && data.episodes || []).filter((e) => t(e));
    const aired = eps.filter((e) => t(e) <= now).sort((a, b) => t(a) - t(b) || a.s - b.s || a.n - b.n);
    const next = eps.filter((e) => t(e) > now).sort((a, b) => t(a) - t(b))[0] || null;
    const latest = aired.length ? t(aired[aired.length - 1]) : 0;
    const update = {
      epBaseline: latest || (item.epBaseline ?? null),
      nextAir: next ? { s: next.s, n: next.n, title: next.title, at: t(next) } : null,
      seasons: seasonsOf(aired),
    };
    const nextTxt = next ? ` Prochain : S${next.s} É${next.n} le ${day(t(next))}.` : "";
    if (!aired.length) return { update, note: null };

    let fresh, newSeason;
    if (item.epBaseline == null) {
      // Première vérification : seulement une saison sortie après la dernière que tu as finie.
      const watched = Object.keys(item.watched || {}).map((k) => k.split("-").map(Number)).filter((x) => x.length === 2 && x.every(isFinite));
      if (item.lastEp) watched.push([item.lastEp.s, item.lastEp.n]);
      if (!watched.length) {
        // Série de ton historique sans épisode connu : une saison (2 ou plus) sortie depuis moins
        // de 4 mois est sans doute nouvelle pour toi (ex. Stick, saison 1 vue sur CANAL+).
        if (!item.history) return { update, note: null };
        if (item.histSeason) { // saison vue connue : la suivante, si elle est sortie
          fresh = aired.filter((e) => e.s > item.histSeason);
          if (!fresh.length) return { update, note: null };
          fresh = fresh.filter((e) => e.s === fresh[0].s); newSeason = true;
        } else {
        const lastS = Math.max(...aired.map((e) => e.s));
        fresh = aired.filter((e) => e.s === lastS);
        if (!(lastS > 1) || now - t(fresh[0]) > 120 * 864e5) return { update, note: null };
        newSeason = true;
        }
      } else {
        const maxS = Math.max(...watched.map((x) => x[0]));
        const seasonEps = aired.filter((e) => e.s === maxS);
        const seen = new Set(watched.map((x) => x.join("-")));
        const finished = seasonEps.length > 0 && seasonEps.every((e) => seen.has(`${e.s}-${e.n}`)) || (item.lastEp && item.lastEp.s === maxS && seasonEps.length && item.lastEp.n >= Math.max(...seasonEps.map((e) => e.n)));
        fresh = finished ? aired.filter((e) => e.s > maxS) : [];
        newSeason = fresh.length > 0;
        if (!fresh.length) return { update, note: null };
        fresh = fresh.filter((e) => e.s === fresh[0].s); // la saison suivante seulement
      }
    } else {
      fresh = aired.filter((e) => t(e) > item.epBaseline);
      if (!fresh.length) return { update, note: null };
      const before = aired.filter((e) => t(e) <= item.epBaseline);
      const prevMax = before.length ? Math.max(...before.map((e) => e.s)) : 0;
      newSeason = fresh.some((e) => e.s > prevMax);
    }

    const first = fresh[0], last = fresh[fresh.length - 1];
    let kind, message;
    if (newSeason) {
      const season = fresh.find((e) => e.s > 0).s;
      const inSeason = aired.filter((e) => e.s === season).length;
      const total = eps.filter((e) => e.s === season).length;
      kind = "season";
      message = `Nouvelle saison : la saison ${season} est disponible` +
        (total > inSeason ? ` (${inSeason} épisode${inSeason > 1 ? "s" : ""} sur ${total} pour l’instant).` : ` (${inSeason} épisode${inSeason > 1 ? "s" : ""}).`) + nextTxt;
    } else if (fresh.length === 1) {
      kind = "episode";
      message = `Nouvel épisode : S${first.s} É${first.n}${quote(first.title)}, sorti le ${day(t(first))}.` + nextTxt;
    } else {
      kind = "episode";
      const range = first.s === last.s ? `S${first.s} É${first.n} à É${last.n}` : `S${first.s} É${first.n} à S${last.s} É${last.n}`;
      message = `${fresh.length} nouveaux épisodes : ${range}.` + nextTxt;
    }
    return {
      update,
      note: { id: `${item.id}:${latest}`, itemId: item.id, title: item.title, kind, message, at: t(last), s: first.s, n: first.n },
    };
  }

  // Saisons au format de la fiche Salon (épisodes déjà sortis)
  function seasonsOf(aired) {
    const map = new Map();
    for (const e of aired) {
      if (!map.has(e.s)) map.set(e.s, { number: e.s, year: new Date(t(e)).getFullYear(), episodes: [] });
      map.get(e.s).episodes.push({ n: e.n, title: e.title || null, minutes: e.minutes || null });
    }
    return [...map.values()].sort((a, b) => a.number - b.number).map((s) => ({ ...s, episodes: s.episodes.sort((a, b) => a.n - b.n) }));
  }

  // Calendrier des sorties : épisodes d'une série entre « hier » (pastDays) et
  // « dans aheadDays jours ». Le 1er épisode d'une saison est marqué « premiere ».
  // Plusieurs épisodes le même jour (saison entière d'un coup) : regroupés en un seul.
  function upcoming(data, now, opts) {
    now = now || Date.now();
    const o = Object.assign({ pastDays: 1, aheadDays: 60 }, opts || {});
    const d0 = new Date(now); d0.setHours(0, 0, 0, 0);
    const from = d0.getTime() - o.pastDays * 864e5, to = now + o.aheadDays * 864e5;
    const eps = (data && data.episodes || []).filter((e) => t(e) >= from && t(e) <= to)
      .sort((a, b) => t(a) - t(b) || a.s - b.s || a.n - b.n);
    const out = [];
    for (const e of eps) {
      const dk = dayKey(t(e)), last = out[out.length - 1];
      if (last && last.day === dk && last.s === e.s) { last.last = e.n; last.count++; continue; }
      out.push({ day: dk, at: t(e), s: e.s, n: e.n, last: e.n, count: 1, title: e.title || null, premiere: e.n === 1 });
    }
    return out;
  }
  // Jour local (AAAA-MM-JJ) d'un instant
  function dayKey(ms) {
    const d = new Date(ms);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }
  // « Aujourd'hui », « Demain », « Hier » ou « vendredi 28 novembre »
  function dayLabel(key, now) {
    const today = dayKey(now || Date.now());
    const [y, m, d] = key.split("-").map(Number);
    const ms = new Date(y, m - 1, d).getTime();
    const [ty, tm, td] = today.split("-").map(Number);
    const diff = Math.round((ms - new Date(ty, tm - 1, td).getTime()) / 864e5);
    if (diff === 0) return "Aujourd’hui";
    if (diff === 1) return "Demain";
    if (diff === -1) return "Hier";
    const txt = new Date(ms).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
    return txt.charAt(0).toUpperCase() + txt.slice(1);
  }

  // Fusionne les dates TVmaze (date d'origine) et les dates lues sur la plateforme en France.
  // Un rythme « chaque vendredi » en France décale les prochains épisodes TVmaze sur ce jour-là,
  // une semaine d'écart entre chaque ; une date précise ne s'applique qu'au prochain épisode.
  // Une nouvelle saison ou une sortie annoncée sans épisode connu devient une entrée à part.
  function mergeFr(list, fr, now) {
    now = now || Date.now();
    const today = dayKey(now);
    const out = (list || []).map((e) => ({ ...e, fr: false }));
    const dates = (fr && fr.dates) || [];
    const ep = dates.find((d) => d.kind === "episode");
    const coming = out.filter((e) => e.day >= today);
    if (ep) {
      if (coming.length) {
        coming.forEach((e, k) => {
          if (!ep.weekly && k > 0) return;
          const at = ep.at + k * 7 * 864e5;
          e.origAt = e.at; e.at = at; e.day = dayKey(at); e.fr = true; e.probable = !!ep.probable;
        });
      } else out.push({ day: dayKey(ep.at), at: ep.at, s: null, n: null, last: null, count: 1, title: null, premiere: false, fr: true, probable: !!ep.probable, label: "Nouvel épisode" });
    }
    for (const d of dates) {
      if (d.kind === "episode" || d.kind === "expiry") continue;
      const dk = dayKey(d.at);
      if (out.some((e) => e.day === dk)) { out.forEach((e) => { if (e.day === dk) e.fr = true; }); continue; }
      out.push({ day: dk, at: d.at, s: d.season, n: null, last: null, count: 1, title: null, premiere: d.kind === "season", fr: true, probable: false, label: d.kind === "season" ? (d.season ? `Saison ${d.season}` : "Nouvelle saison") : "Disponible" });
    }
    return out.sort((a, b) => a.at - b.at);
  }

  const api = { computeNews, seasonsOf, upcoming, dayKey, dayLabel, mergeFr };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.SalonNews = api;
})(typeof window !== "undefined" ? window : globalThis);
