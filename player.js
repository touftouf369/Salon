// Pendant la lecture sur les plateformes :
// - passer l'intro et le résumé (« Passer l'intro », « Passer le récap ») ;
// - passer le générique de fin vers l'épisode suivant ;
// - privilégier la VO avec sous-titres français (Netflix, via son lecteur).
// Salon ne clique que sur les boutons que la plateforme affiche elle-même, jamais sur une pub.

const fold = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, " ").trim();

// Libellés des boutons (français et anglais), testés aussi dans test/player.test.js
const INTRO_RE = /^(passer|ignorer|sauter) (l'intro(duction)?|le generique( de debut| d'ouverture)?|le recap(itulatif)?|le resume|les rappels|precedemment)\b|^skip (intro|recap|opening)\b/;
const AD_RE = /\b(pub|publicite|annonce|ad|ads|sponsor)\b/;
function isIntroButton(label) { const l = fold(label); return INTRO_RE.test(l) && !AD_RE.test(l); }

// Pistes Netflix : VO = piste audio « [Original] » ; sous-titres français (pas les « forcés »)
function pickAudio(tracks) { return (tracks || []).find((t) => /original/i.test(t.displayName || "")) || null; }
function pickSubs(tracks, audio) {
  const fr = (t) => /^fr/i.test(t.bcp47 || "") || /^fran[cç]ais/i.test(t.displayName || "");
  if (audio && /^fran[cç]ais|^fr/i.test(audio.displayName || audio.bcp47 || "")) return (tracks || []).find((t) => t.isNoneTrack || /^(d[ée]sactiv|off|aucun)/i.test(t.displayName || "")) || null;
  return (tracks || []).find((t) => fr(t) && !t.isForcedNarrative && !/forc|cc|sdh|malentend/i.test(t.displayName || "")) || null;
}

// Script installé dans la page de la plateforme (monde principal), une fois ; cfg modifiable
function script(cfg) {
  return `(() => {
  window.__salonCfg = ${JSON.stringify(cfg)};
  if (window.__salonPlayer) return "ok";
  window.__salonPlayer = true;
  const fold = ${fold.toString()};
  const INTRO_RE = ${INTRO_RE.toString()}, AD_RE = ${AD_RE.toString()};
  const isIntroButton = ${isIntroButton.toString()};
  const pickAudio = ${pickAudio.toString()}, pickSubs = ${pickSubs.toString()};
  const INTRO_SEL = '[data-uia="player-skip-intro"],[data-uia="player-skip-recap"],[data-uia="player-skip-preplay"],.skip__button,.atvwebplayersdk-skipelement-button';
  const NEXT_SEL = '[data-uia="next-episode-seamless-button"],[data-testid="up-next-play-button"],.atvwebplayersdk-nextupcard-button';
  const done = new WeakSet();
  // Son gardé pendant toute la lecture : une vidéo mise en muet ou à volume 0 retrouve le son,
  // sauf si c'est toi qui viens d'agir (clic, touche, molette dans les 2 dernières secondes).
  let lastUser = 0;
  for (const ev of ["pointerdown", "keydown", "wheel"]) document.addEventListener(ev, (e) => { if (e.isTrusted) lastUser = Date.now(); }, true);
  const vol = new WeakMap();
  const guard = (v) => {
    if (!(window.__salonCfg || {}).keepSound || !v || v.tagName !== "VIDEO") return;
    if (!v.muted && v.volume > 0) { vol.set(v, v.volume); return; }
    if (Date.now() - lastUser < 2000) return; // c'est toi
    if (v.muted) v.muted = false;
    if (v.volume === 0) v.volume = vol.get(v) || 1;
    window.__salonSonRendu = (window.__salonSonRendu || 0) + 1;
    console.debug("[Salon] son rendu (vidéo mise en muet par le lecteur)");
  };
  for (const ev of ["volumechange", "playing", "loadeddata"]) document.addEventListener(ev, (e) => guard(e.target), true);
  // Après un clic de Salon : si le lecteur a remis la vidéo en muet (alors qu'elle avait le son), on rend le son
  const keepSound = () => {
    const before = [...document.querySelectorAll("video")].map((v) => [v, v.muted]);
    const fix = () => { for (const v of document.querySelectorAll("video")) { const b = before.find((x) => x[0] === v); if (v.muted && (!b || !b[1])) { v.muted = false; console.debug("[Salon] son rendu après le clic"); } } };
    setTimeout(fix, 800); setTimeout(fix, 2500);
  };
  const visible = (b) => b && b.offsetParent !== null && b.getClientRects().length > 0;
  const label = (b) => (b.getAttribute("aria-label") || "") + " " + (b.innerText || "");
  let voFor = "";
  setInterval(() => {
    const cfg = window.__salonCfg || {};
    if (!document.querySelector("video")) return;
    if (cfg.skipIntro) {
      const cands = [...document.querySelectorAll(INTRO_SEL)].concat([...document.querySelectorAll("button,[role=button]")].filter((b) => isIntroButton(label(b))));
      for (const b of cands) if (!done.has(b) && visible(b) && !AD_RE.test(fold(label(b)))) { done.add(b); keepSound(); b.click(); console.debug("[Salon] intro passée"); }
    }
    if (cfg.skipCredits) {
      for (const b of document.querySelectorAll(NEXT_SEL)) if (!done.has(b) && visible(b) && !AD_RE.test(fold(label(b)))) { done.add(b); keepSound(); b.click(); console.debug("[Salon] générique passé"); }
    }
    if (cfg.preferVO && location.hostname.endsWith("netflix.com") && voFor !== location.pathname) {
      try {
        const vp = window.netflix.appContext.state.playerApp.getAPI().videoPlayer;
        const id = vp.getAllPlayerSessionIds().find((s) => s.startsWith("watch")) || vp.getAllPlayerSessionIds()[0];
        const p = id && vp.getVideoPlayerBySessionId(id);
        if (p && p.getAudioTrackList().length) {
          voFor = location.pathname;
          const a = pickAudio(p.getAudioTrackList());
          if (a && p.getAudioTrack() && p.getAudioTrack().trackId !== a.trackId) p.setAudioTrack(a);
          const s = pickSubs(p.getTimedTextTrackList(), a || p.getAudioTrack());
          if (s && (!p.getTimedTextTrack() || p.getTimedTextTrack().trackId !== s.trackId)) p.setTimedTextTrack(s);
          console.debug("[Salon] VO :", a && a.displayName, "/", s && s.displayName);
        }
      } catch (e) {}
    }
  }, 900);
  return "installé";
})()`;
}

module.exports = { isIntroButton, pickAudio, pickSubs, script, fold };
