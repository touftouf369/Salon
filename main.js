// Salon (appli de bureau) : la liste Salon + Netflix, Disney+, Prime Video et
// CANAL+ dans la même fenêtre, chacun connecté avec ton compte.
const electron = require("electron");
const { app, BrowserWindow, WebContentsView, ipcMain, session, shell, net, screen, Notification, globalShortcut, safeStorage } = electron;
// Touches multimédia : Salon les gère lui-même (voir watchMedia), sans le traitement de Chromium.
app.commandLine.appendSwitch("disable-features", "HardwareMediaKeyHandling");
// Lecture avec le son même après un clic fait par Salon (passer le récap, épisode suivant) : sinon
// Chromium impose un « geste » de l'utilisateur et les lecteurs relancent la vidéo en muet.
app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");
const components = electron.components; // présent seulement dans Electron castLabs (lecture protégée)
const path = require("node:path");
const fs = require("node:fs");
const crypto = require("node:crypto");
const { profilePick, SERVICES, LEAVING_LIST, LIST_SCAN, NETFLIX_CAPTURE, CARD_LINKS, CATALOG_PAGES, ficheUrl, LOGIN_DOM, HOME_SCAN, cssLogo, safeSvg, PAGE_LOGO, stylesheetLinks, route, loginState, probeState, urlState, chromeUserAgent, DRM_ERRORS } = require("./services");
const catalog = require("./catalog");
const availability = require("./availability");
const playback = require("./playback");
const diag = require("./diag");
const update = require("./update");
const player = require("./player");
const frdates = require("./frdates");
const leaving = require("./salon/leaving");

const BAR_H = 56, BANNER_H = 48;
let banner = null; // ex. { kind: "netflix-sign" }

/* ---------- Signature pour Netflix ---------- */
// Electron castLabs est livré avec une signature « développement » : Netflix la refuse.
// L'empreinte de cette signature d'origine est notée dans outils\signature-dev.sha256 ;
// si Salon.exe.sig a changé, la signature a été refaite avec un compte castLabs EVS.
function signatureState() {
  try {
    const dir = path.dirname(process.execPath);
    const sig = process.execPath + ".sig";
    const ref = path.join(dir, "outils", "signature-dev.sha256");
    if (!fs.existsSync(sig) || !fs.existsSync(ref)) return "unknown";
    const h = crypto.createHash("sha256").update(fs.readFileSync(sig)).digest("hex");
    return h === fs.readFileSync(ref, "utf8").trim() ? "dev" : "signed";
  } catch { return "unknown"; }
}
const signBanner = (title, text) => ({
  kind: "sign", title,
  text: text || "Les vidéos protégées exigent que Salon soit signé. C’est gratuit et ça prend 5 minutes, une seule fois (valable pour Netflix, Disney+ et Prime Video).",
  actions: canSign() ? ["guide", "sign"] : ["guide"],
});
const signerBat = () => path.join(path.dirname(process.execPath), "Signer Salon pour Netflix.bat");
const canSign = () => process.platform === "win32" && fs.existsSync(signerBat());

const TABS = ["salon", ...Object.keys(SERVICES)];
let win = null;
const views = {}; // clé → WebContentsView
let active = "salon";
let fullscreenKey = null;
let drm = { status: components ? "loading" : "missing", detail: "" };

/* ---------- Sessions des plateformes ---------- */
const sessionFor = (key) => session.fromPartition("persist:" + key);
function prepareSession(key) {
  const ses = sessionFor(key);
  if (ses.__salonReady) return ses;
  ses.__salonReady = true;
  ses.setUserAgent(chromeUserAgent(ses.getUserAgent(), app.getName()));
  if (key !== "salon") {
    // Même marque que Google Chrome dans les en-têtes (Prime Video : erreur 7132 sinon).
    const major = (process.versions.chrome || "").split(".")[0], full = process.versions.chrome || major;
    const ua = `"Chromium";v="${major}", "Google Chrome";v="${major}", "Not:A-Brand";v="24"`;
    const uaFull = `"Chromium";v="${full}", "Google Chrome";v="${full}", "Not:A-Brand";v="24.0.0.0"`;
    const platform = { win32: '"Windows"', darwin: '"macOS"' }[process.platform] || '"Linux"';
    ses.webRequest.onBeforeSendHeaders((d, cb) => {
      const h = d.requestHeaders;
      let has = false;
      for (const k of Object.keys(h)) {
        const l = k.toLowerCase();
        if (l === "sec-ch-ua") { h[k] = ua; has = true; }
        else if (l === "sec-ch-ua-full-version-list") h[k] = uaFull;
      }
      // Electron n'envoie pas ces en-têtes ; Chrome les envoie toujours en HTTPS.
      if (!has && d.url.startsWith("https://")) {
        h["sec-ch-ua"] = ua;
        h["sec-ch-ua-mobile"] = "?0";
        h["sec-ch-ua-platform"] = platform;
      }
      cb({ requestHeaders: h });
    });
  }
  const allowed = new Set(["fullscreen", "mediaKeySystem", "clipboard-sanitized-write", "pointerLock"]);
  ses.setPermissionRequestHandler((_wc, permission, cb) => cb(allowed.has(permission)));
  if (key !== "salon") {
    let t = null;
    const authNames = new Set((SERVICES[key] && SERVICES[key].authCookieNames) || []);
    ses.cookies.on("changed", (_e, cookie) => {
      // Les sites modifient leurs cookies sans arrêt : on ne revérifie la connexion
      // que si un cookie de connexion change.
      if (!SERVICES[key] || !authNames.has(cookie.name)) return;
      probeCache.delete(key);
      clearTimeout(t); t = setTimeout(() => refreshAccount(key), 800);
    });
  }
  return ses;
}

/* ---------- Vues ---------- */
function makeView(key) {
  if (views[key]) return views[key];
  const ses = prepareSession(key);
  const isSalon = key === "salon";
  const view = new WebContentsView({
    webPreferences: {
      session: ses,
      contextIsolation: true,
      sandbox: true,
      preload: path.join(__dirname, isSalon ? "preload-salon.js" : "preload-platform.js"),
      autoplayPolicy: "no-user-gesture-required",
    },
  });
  view.setBackgroundColor("#000000");
  const wc = view.webContents;

  wc.setWindowOpenHandler(({ url }) => {
    const r = route(url);
    if (isSalon || (r.action === "tab" && r.service !== key)) { openLink(url); return { action: "deny" }; }
    if (r.action === "ignore") return { action: "deny" };
    // Fenêtres de connexion (Apple, Google, Amazon…) : même session que la plateforme.
    return {
      action: "allow",
      overrideBrowserWindowOptions: {
        width: 520, height: 720, parent: win, autoHideMenuBar: true,
        webPreferences: { session: ses, contextIsolation: true, sandbox: true },
      },
    };
  });
  if (isSalon) {
    wc.on("will-navigate", (e, url) => { if (!url.startsWith("file:")) { e.preventDefault(); openLink(url); } });
  }
  // Disney+ : l'adresse de l'onglet dit si la session est connectée.
  const seen = (_e, url) => {
    const st = SERVICES[key] && urlState(key, url);
    if (st) { probeCache.set(key, { at: Date.now(), promise: Promise.resolve(st), fromView: true }); setAccount(key, st); }
    sendState();
  };
  wc.on("did-navigate", seen);
  wc.on("did-navigate-in-page", seen);
  if (key === "netflix" || key === "canal") {
    // « Qui est-ce ? » / « Qui regarde ? » : on choisit tout seul le profil réglé dans Comptes
    const pick = () => { if (!getPrefs().profileName) return; for (const ms of [1200, 3000, 6000]) setTimeout(() => { if (!wc.isDestroyed()) wc.executeJavaScript(profilePick(getPrefs().profileName, false)).catch(() => {}); }, ms); };
    wc.on("did-finish-load", pick);
    wc.on("did-navigate-in-page", pick);
  }
  if (SERVICES[key] && SERVICES[key].probeDom) {
    // CANAL+ : quand tu navigues dans son onglet (connexion, déconnexion), on revérifie en arrière-plan
    let tt = null;
    const again = () => { clearTimeout(tt); tt = setTimeout(() => { probeCache.delete(key); refreshAccount(key); }, 4000); };
    wc.on("did-navigate", again);
  }
  if (DRM_ERRORS[key]) {
    // Lecture refusée faute de signature : on le dit dans la barre.
    let t = null;
    const watch = () => {
      clearTimeout(t);
      let n = 0;
      const look = async () => {
        if (wc.isDestroyed()) return;
        const txt = await wc.executeJavaScript("document.body ? document.body.innerText.slice(-6000) : ''").catch(() => "");
        if (DRM_ERRORS[key].test(txt)) { diag.note(`${key} : erreur de lecture protégée`); if (signatureState() !== "signed") { banner = signBanner(`${SERVICES[key].name} refuse la lecture dans Salon.`); layout(); sendState(); } return; }
        if (++n < 12) t = setTimeout(look, 2500);
      };
      t = setTimeout(look, 2500);
    };
    wc.on("did-navigate", watch);
    wc.on("did-navigate-in-page", watch);
  }
  wc.on("page-title-updated", sendState);
  // Plein écran du lecteur = toute la fenêtre de Salon en plein écran Windows (barre des tâches masquée)
  wc.on("enter-html-full-screen", () => { fullscreenKey = key; if (win && !win.isFullScreen()) { win.__fullByPlayer = true; win.setFullScreen(true); } layout(); });
  wc.on("leave-html-full-screen", () => { fullscreenKey = null; if (win && win.__fullByPlayer && !couch) win.setFullScreen(false); if (win) win.__fullByPlayer = false; layout(); });

  if (SERVICES[key]) { watchPlayback(key, wc); watchAds(key, wc); watchMedia(key, wc); }
  couchKeys(wc);
  if (isSalon) wc.on("did-finish-load", () => { if (couch) { wc.setZoomFactor(1.3); wc.send("salon:couch", true); } if (active === "leaving") wc.send("salon:section", "leaving"); });
  wc.on("did-fail-load", (_e, code, desc, url, isMain) => { if (isMain && code !== -3) diag.note(`${key} : échec de chargement ${code} ${desc} ${diag.cleanUrl(url) || ""}`); });
  wc.on("render-process-gone", (_e, d) => diag.note(`${key} : page plantée (${d.reason})`));
  win.contentView.addChildView(view);
  views[key] = view;
  if (isSalon) view.webContents.loadFile(path.join(__dirname, "salon", "index.html"));
  return view;
}

function layout() {
  if (!win) return;
  const [w, h] = win.getContentSize();
  for (const [key, view] of Object.entries(views)) {
    if (floating[key]) continue; // dans le mini-lecteur
    const visible = key === active || (key === "salon" && active === "leaving");
    view.setVisible(visible);
    if (!visible) continue;
    const top = BAR_H + (banner ? BANNER_H : 0);
    if (fullscreenKey === key) view.setBounds({ x: 0, y: 0, width: w, height: h });
    else view.setBounds({ x: 0, y: top, width: w, height: Math.max(0, h - top) });
  }
}

function leaveDuringAd() {
  if (!getPrefs().miniAds) return;
  for (const k of Object.keys(adActive)) if (!floating[k] && userAway(k)) popOut(k);
}
// Onglet de plateforme quitté (Ma liste, autre plateforme…) : sa vidéo se met en pause et
// l'onglet devient muet, pour que l'épisode suivant ou la bande-annonce de la fiche ne
// joue pas en fond. Au retour : le son revient et le film/l'épisode en cours reprend.
// (Pendant une pub, c'est le mini-lecteur qui prend le relais, comme avant.)
const hiddenMuted = {}, resumeOnReturn = {};
const PAUSE_ALL = `(() => { let long = false;
  for (const v of document.querySelectorAll("video")) { if (!v.paused) { if (v.duration > 300) long = true; v.pause(); } }
  return long; })()`;
const RESUME = `(() => { const v = [...document.querySelectorAll("video")].filter((x) => x.duration > 300)
  .sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0];
  if (v && v.paused) v.play().catch(() => {}); return !!v; })()`;
function leavePlatform(prev, next) {
  if (!SERVICES[prev] || prev === next || floating[prev] || prev in adActive) return;
  const v = views[prev]; if (!v || v.webContents.isDestroyed()) return;
  const wc = v.webContents;
  wc.executeJavaScript(PAUSE_ALL).then((long) => { if (long) resumeOnReturn[prev] = true; }).catch(() => {});
  if (!wc.isAudioMuted()) { wc.setAudioMuted(true); hiddenMuted[prev] = true; }
}
function backToPlatform(key) {
  const v = views[key]; if (!v || v.webContents.isDestroyed()) return;
  if (hiddenMuted[key]) { delete hiddenMuted[key]; if (typeof adMuted[key] !== "number") v.webContents.setAudioMuted(false); }
  if (resumeOnReturn[key]) { delete resumeOnReturn[key]; v.webContents.executeJavaScript(RESUME).catch(() => {}); }
}
function showTab(key, url) {
  leavePlatform(active, key);
  if (floating[key]) dock(key); // tu reviens sur l'onglet : la vidéo reprend sa place
  if (key === "accounts") { active = "accounts"; layout(); sendState(); setTimeout(leaveDuringAd, 0); return; }
  if (key === "leaving") { // « Dernière chance » : une page de Salon, dans son propre onglet
    const v = makeView("salon");
    active = "leaving"; layout(); v.webContents.focus(); sendToSalon("salon:section", "leaving"); sendState();
    setTimeout(leaveDuringAd, 0); return;
  }
  if (!TABS.includes(key)) return;
  if (key === "salon") sendToSalon("salon:section", "home");
  const view = makeView(key);
  if (url) { delete resumeOnReturn[key]; view.webContents.loadURL(url); }
  else if (key !== "salon" && !view.webContents.getURL()) view.webContents.loadURL(SERVICES[key].home);
  active = key;
  if (SERVICES[key]) backToPlatform(key);
  layout();
  view.webContents.focus();
  sendState();
  setTimeout(leaveDuringAd, 0); // tu quittes un onglet pendant sa pub : mini-lecteur
}

function openLink(url) {
  const r = route(url);
  if (r.action === "tab") showTab(r.service, r.url);
  else if (r.action === "trailer") openTrailer(r.url);
  else if (r.action === "external") shell.openExternal(r.url);
}

// Bandes-annonces : petite fenêtre YouTube dans Salon, sans compte Google.
let trailerWin = null;
function openTrailer(url) {
  if (trailerWin && !trailerWin.isDestroyed()) { trailerWin.loadURL(url); trailerWin.focus(); return; }
  const ses = prepareSession("trailer");
  trailerWin = new BrowserWindow({
    width: 1120, height: 720, parent: win, title: "Bande-annonce", autoHideMenuBar: true, backgroundColor: "#000000",
    icon: path.join(__dirname, "icone.ico"),
    webPreferences: { session: ses, contextIsolation: true, sandbox: true },
  });
  trailerWin.webContents.setWindowOpenHandler(({ url: u }) => { const r = route(u); if (r.action === "trailer") trailerWin.loadURL(r.url); else openLink(u); return { action: "deny" }; });
  trailerWin.on("page-title-updated", (e) => { e.preventDefault(); });
  trailerWin.on("closed", () => { trailerWin = null; });
  trailerWin.loadURL(url);
}

/* ---------- État des comptes ---------- */
// Page témoin (Netflix) : la plateforme dit elle-même si la session est connectée.
// Fenêtre témoin (Disney+) : on ouvre son accueil en arrière-plan et on regarde où il mène.
const probeCache = new Map(); // clé → { at, promise }
function probeWindow(key) {
  const p = SERVICES[key].probeWindow;
  return new Promise((resolve) => {
    const w = new BrowserWindow({ show: false, webPreferences: { session: prepareSession(key), contextIsolation: true, sandbox: true, backgroundThrottling: false } });
    w.webContents.setAudioMuted(true);
    let done = false, settle = null;
    const finish = (v) => { if (done) return; done = true; clearTimeout(timer); clearTimeout(settle); if (!w.isDestroyed()) w.destroy(); resolve(v); };
    const check = (_e, url) => {
      const st = urlState(key, url);
      if (st === "disconnected") return finish("disconnected");
      clearTimeout(settle);
      // L'accueil connecté reste en place ; la redirection vers la connexion arrive en quelques secondes.
      if (st === "connected") settle = setTimeout(() => finish("connected"), 2500);
    };
    w.webContents.on("did-navigate", check);
    w.webContents.on("did-navigate-in-page", check);
    const timer = setTimeout(() => finish(urlState(key, w.isDestroyed() ? "" : w.webContents.getURL())), 15000);
    w.loadURL(p.url).catch(() => {});
  });
}
// CANAL+ : on ouvre l'accueil en arrière-plan et on regarde la page (profil ou « Se connecter »)
function probeDom(key) {
  return new Promise((resolve) => {
    const w = new BrowserWindow({ show: false, width: 1280, height: 800, webPreferences: { session: prepareSession(key), contextIsolation: true, sandbox: true, backgroundThrottling: false, preload: path.join(__dirname, "preload-platform.js") } });
    w.webContents.setAudioMuted(true);
    let done = false, n = 0;
    const finish = (v) => { if (done) return; done = true; clearTimeout(timer); if (!w.isDestroyed()) w.destroy(); resolve(v); };
    const timer = setTimeout(() => finish(null), 30000);
    const look = async () => {
      if (done || w.isDestroyed()) return;
      const st = await w.webContents.executeJavaScript(LOGIN_DOM).catch(() => null);
      if (st) { diag.note(`${key} : état lu dans la page : ${st}`); return finish(st); }
      if (++n < 6) setTimeout(look, 2000); else finish(null);
    };
    w.webContents.once("did-finish-load", () => setTimeout(look, 3000));
    w.loadURL(SERVICES[key].probeDom.url).catch(() => finish(null));
  });
}
function probe(key) {
  const p = SERVICES[key].probe;
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; clearTimeout(timer); try { req.abort(); } catch {} resolve(v); } };
    const req = net.request({ url: p.url, session: prepareSession(key), useSessionCookies: true, redirect: "manual" });
    const timer = setTimeout(() => finish(null), 8000);
    req.on("redirect", (_status, _method, location) => { diag.record("probe", key, { redirect: location }); finish({ redirect: location }); });
    req.on("response", (res) => { res.on("data", () => {}); finish({ status: res.statusCode }); });
    req.on("error", () => finish(null));
    req.end();
  });
}
async function serviceState(key) {
  const cookies = await sessionFor(key).cookies.get({});
  const byCookie = loginState(key, cookies);
  const s = SERVICES[key];
  if (!s.probe && !s.probeWindow && !s.probeDom) return byCookie;
  if (byCookie === "disconnected") return "disconnected"; // aucun cookie : inutile de demander
  let c = probeCache.get(key);
  const ttl = s.probeWindow || s.probeDom ? 30 * 60 * 1000 : 5 * 60 * 1000;
  if (!c || Date.now() - c.at > ttl) {
    c = { at: Date.now(), promise: s.probe ? probe(key).then((r) => probeState(key, r)) : s.probeDom ? probeDom(key) : probeWindow(key) };
    probeCache.set(key, c);
  }
  return (await c.promise) || "unknown";
}
async function accountsState() {
  const out = {};
  await Promise.all(Object.keys(SERVICES).map(async (key) => {
    try { out[key] = await serviceState(key); } catch { out[key] = "unknown"; }
    setAccount(key, out[key]);
  }));
  return out;
}

// Dernier état connu de chaque compte, gardé d'une session à l'autre : Comptes
// s'affiche tout de suite, puis chaque plateforme se met à jour dès qu'elle est vérifiée.
const accountsFile = () => path.join(app.getPath("userData"), "comptes.json");
let known = null;
function knownAccounts() {
  if (!known) { try { known = JSON.parse(fs.readFileSync(accountsFile(), "utf8")) || {}; } catch { known = {}; } }
  return known;
}
let saveTimer = null;
function setAccount(key, st) {
  const k = knownAccounts();
  if (!st || k[key] === st) return;
  k[key] = st;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { try { fs.writeFileSync(accountsFile(), JSON.stringify(k)); } catch {} }, 500);
  sendState();
}
const checking = new Map(); // clé → promesse en cours
function refreshAccount(key) {
  if (checking.has(key)) return checking.get(key);
  const p = serviceState(key).catch(() => "unknown").then((st) => { checking.delete(key); setAccount(key, st); sendState(); return st; });
  checking.set(key, p);
  sendState();
  return p;
}
function refreshAccounts() { Object.keys(SERVICES).forEach(refreshAccount); }
function accountsSnapshot() {
  const k = knownAccounts();
  return Object.fromEntries(Object.keys(SERVICES).map((key) => [key, k[key] || (checking.has(key) ? "checking" : "unknown")]));
}

/* ---------- État envoyé à la barre du haut ---------- */
// Envoi groupé : plusieurs demandes rapprochées ne font qu'un envoi.
let sendQueued = false;
function sendState() {
  if (sendQueued) return;
  sendQueued = true;
  setImmediate(() => { sendQueued = false; sendStateNow(); });
}
// Plateformes cochées dans « Mes abonnements » (page Salon) : les autres disparaissent de la barre
ipcMain.on("salon:subs", (_e, subs) => {
  const clean = {};
  for (const k of Object.keys(SERVICES)) clean[k] = !(subs && subs[k] === false);
  const p = getPrefs();
  if (JSON.stringify(p.subs || {}) === JSON.stringify(clean)) return;
  p.subs = clean;
  try { fs.writeFileSync(prefsFile(), JSON.stringify(p)); } catch {}
  sendState();
});
const subscribed = (k) => !(getPrefs().subs && getPrefs().subs[k] === false);

function sendStateNow() {
  if (!win || win.isDestroyed()) return;
  const v = views[active];
  const hist = v && v.webContents.navigationHistory;
  win.webContents.send("state", {
    active,
    loaded: Object.keys(views),
    nav: v ? {
      canGoBack: hist ? hist.canGoBack() : false,
      canGoForward: hist ? hist.canGoForward() : false,
      url: v.webContents.getURL(),
      title: v.webContents.getTitle(),
    } : null,
    accounts: accountsSnapshot(),
    checking: [...checking.keys()],
    drm,
    signature: { state: signatureState(), canSign: canSign() },
    unread: getNotes().filter((n) => !n.read).length,
    icons: iconsMap(),
    muteAds: getPrefs().muteAds,
    miniAds: getPrefs().miniAds,
    skipIntro: getPrefs().skipIntro, skipCredits: getPrefs().skipCredits, preferVO: getPrefs().preferVO, autoStart: getPrefs().autoStart, autoFull: getPrefs().autoFull, autoUpdate: getPrefs().autoUpdate, profileName: getPrefs().profileName,
    hidden: Object.keys(SERVICES).filter((k) => !subscribed(k)),
    couch,
    maj: majPublic(),
    floating: Object.keys(floating),
    adMuted: adMutedNow().map((k) => SERVICES[k].name),
    notifOpen: !!notifView,
    banner,
  });
}

/* ---------- IPC ---------- */
ipcMain.handle("shell:services", () =>
  Object.fromEntries(Object.entries(SERVICES).map(([k, s]) => [k, { name: s.name, color: s.color }])));
ipcMain.on("shell:show", (_e, key) => showTab(key));
ipcMain.on("shell:nav", (_e, what) => {
  const v = views[active]; if (!v) return;
  const h = v.webContents.navigationHistory;
  if (what === "back" && h.canGoBack()) h.goBack();
  if (what === "forward" && h.canGoForward()) h.goForward();
  if (what === "reload") v.webContents.reload();
  if (what === "home" && SERVICES[active]) v.webContents.loadURL(SERVICES[active].home);
});
ipcMain.on("shell:refresh", () => { refreshAccounts(); sendState(); });
ipcMain.on("banner:close", () => { banner = null; layout(); sendState(); });
ipcMain.on("sign:start", () => { if (canSign()) shell.openPath(signerBat()); });
ipcMain.on("app:restart", () => { app.relaunch(); app.exit(0); });

/* ---------- Signature refaite automatiquement après une mise à jour ---------- */
// Une mise à jour remet la signature d'origine. Si tu as déjà signé une fois (compte EVS
// connu), Salon relance la signature tout seul, sans fenêtre, puis propose de redémarrer.
const sigFile = () => path.join(app.getPath("userData"), "signature.json");
function readSig() { try { return JSON.parse(fs.readFileSync(sigFile(), "utf8")) || {}; } catch { return {}; } }
function autoSign() {
  const st = signatureState();
  const mem = readSig();
  if (st === "signed") { if (!mem.signedOnce) { try { fs.writeFileSync(sigFile(), JSON.stringify({ signedOnce: true, at: Date.now() })); } catch {} } return; }
  if (st !== "dev" || !mem.signedOnce) return;
  const script = path.join(path.dirname(process.execPath), "outils", "Signer.ps1");
  if (!fs.existsSync(script)) return;
  const exe = process.platform === "win32" ? path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe") : "pwsh";
  banner = { kind: "info", title: "Signature en cours…", text: "Salon a été mis à jour : il refait la signature pour Netflix et Disney+ avec ton compte castLabs EVS.", actions: [] };
  layout(); sendState();
  const { spawn } = require("node:child_process");
  let out = "";
  const child = spawn(exe, ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script, "-Auto", "-Destination", path.dirname(process.execPath)], { windowsHide: true });
  child.stdout.on("data", (d) => { out += d; }); child.stderr.on("data", (d) => { out += d; });
  child.on("error", (e) => done(-1, String(e.message)));
  child.on("exit", (code) => done(code, out));
  function done(code, text) {
    diag.note(`Signature automatique : code ${code}. ${String(text).split(/\r?\n/).filter(Boolean).slice(-4).join(" / ")}`);
    banner = code === 0 && signatureState() === "signed"
      ? { kind: "ok", title: "Signature refaite.", text: "Redémarre Salon pour que Netflix et Disney+ la prennent en compte.", actions: ["restart"] }
      : signBanner("La signature n’a pas pu être refaite automatiquement.", "Ton compte castLabs EVS doit sans doute être reconnecté : lance l’assistant et choisis 2 (me reconnecter).");
    layout(); sendState();
  }
}

/* ---------- Réglages ---------- */
const prefsFile = () => path.join(app.getPath("userData"), "reglages.json");
let prefs = null;
const PREF_DEFAULTS = { muteAds: true, miniAds: true, skipIntro: true, skipCredits: true, preferVO: true, autoStart: true, autoUpdate: true, autoFull: true };
const TEXT_PREFS = { profileName: "" }; // réglages texte (Comptes)
// Lancement à l'ouverture de la session Windows, réduit dans la barre des tâches (« --au-demarrage »)
const AT_LOGIN = process.argv.includes("--au-demarrage");
function applyAutoStart() {
  if (process.platform !== "win32" || !app.isPackaged && !/Salon\.exe$/i.test(process.execPath)) return;
  // Lancé depuis le zip sans l'extraire : dossier temporaire qui va disparaître, on ne s'inscrit pas
  if (/\\(Temp|Tmp)\\|\\Temporary Internet Files\\|\.zip\\/i.test(process.execPath)) { diag.note("démarrage avec Windows : Salon lancé depuis un dossier temporaire, pas d'inscription"); return; }
  try { app.setLoginItemSettings({ openAtLogin: !!getPrefs().autoStart, path: process.execPath, args: ["--au-demarrage"], name: "Salon" }); } catch (e) { diag.note(`démarrage avec Windows : ${e.message}`); }
}
const playerCfg = () => ({ skipIntro: getPrefs().skipIntro, skipCredits: getPrefs().skipCredits, preferVO: getPrefs().preferVO, keepSound: true });
// Passer l'intro, le générique, VO : installé dans le lecteur de la plateforme dès qu'une vidéo démarre
function installPlayer(wc) { if (wc && !wc.isDestroyed()) wc.executeJavaScript(player.script(playerCfg())).catch(() => {}); }
function getPrefs() { if (!prefs) { try { prefs = { ...PREF_DEFAULTS, ...TEXT_PREFS, ...JSON.parse(fs.readFileSync(prefsFile(), "utf8")) }; } catch { prefs = { ...PREF_DEFAULTS, ...TEXT_PREFS }; } } return prefs; }
ipcMain.on("prefs:setText", (_e, k, v) => {
  if (!(k in TEXT_PREFS)) return;
  getPrefs()[k] = String(v || "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, 40);
  try { fs.writeFileSync(prefsFile(), JSON.stringify(prefs)); } catch {}
  sendState();
});
ipcMain.on("prefs:set", (_e, k, v) => {
  if (!(k in PREF_DEFAULTS)) return;
  getPrefs()[k] = !!v;
  try { fs.writeFileSync(prefsFile(), JSON.stringify(prefs)); } catch {}
  if (!prefs.muteAds) for (const key of Object.keys(adMuted)) unmuteAd(key);
  if (k === "autoStart") applyAutoStart();
  for (const k of Object.keys(SERVICES)) if (views[k] && views[k].webContents.getURL()) installPlayer(views[k].webContents);
  sendState();
});

/* ---------- Son coupé pendant les pubs (Disney+, Prime Video) ---------- */
// Salon repère le badge « Pub » du lecteur et coupe le son de l'onglet le temps de la
// pub, puis le remet. La vidéo n'est pas touchée : la pub défile normalement.
const AD_CHECK = `(() => {
  const v = [...document.querySelectorAll("video")].find((x) => !x.paused && x.duration > 0);
  if (!v) return null;
  // Une vraie pub (Prime Video, Disney+) affiche un compte à rebours visible : « Pub · 0:15 »,
  // « Publicité 1 sur 2 · 0:30 », « Annonce 0:20 ». Un mot ou une étiquette « publicité » seuls ne
  // suffisent plus (repères sur la barre, conteneurs cachés, audiodescription « AD »…).
  const WORD = /(^|[^a-zà-ÿ])(pub|publicit[ée]s?|annonces?|advertisement|ad)(?![a-zà-ÿ])/i;
  const TIME = /\\b\\d{1,2}:\\d{2}\\b/;
  const onBar = (e) => !!e.closest('[role=slider],[role=progressbar],[class*=seek i],[class*=progress i],[class*=timeline i],[class*=scrub i],[class*=marker i],[class*=cue i]');
  const shown = (e) => { if (e.offsetParent === null) return false; const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width >= 16 && r.height >= 8 && cs.opacity !== "0" && cs.visibility !== "hidden"; };
  for (const e of document.querySelectorAll("span, div, p, b, strong, label")) {
    if (e.childElementCount > 4) continue;
    const t = (e.innerText || "").replace(/\\s+/g, " ").trim();
    if (!t || t.length > 40 || !WORD.test(t) || /^ad$/i.test(t)) continue;
    // le mot « pub » et un compte à rebours, dans le même petit bloc (lui ou son parent)
    const box = TIME.test(t) ? t : (e.parentElement && (e.parentElement.innerText || "").replace(/\\s+/g, " ").trim()) || "";
    if (box.length > 60 || !TIME.test(box)) continue;
    if (shown(e) && !onBar(e)) return box.slice(0, 40); // le texte vu (pour le rapport)
  }
  return false;
})()`;
const adMuted = {}; // clé → true quand Salon a coupé le son
const AD_KEYS = new Set(["disney", "prime"]);
function unmuteAd(key) { const v = views[key]; if (v && !v.webContents.isDestroyed() && !hiddenMuted[key]) v.webContents.setAudioMuted(false); delete adMuted[key]; sendState(); }
const adMutedNow = () => Object.keys(adMuted).filter((k) => typeof adMuted[k] === "number");
// Clic sur « son coupé » : Salon s'est trompé, on rend le son et on ne recoupe pas tant que ce signal reste affiché
ipcMain.on("ads:unmute", () => { for (const k of adMutedNow()) { diag.note(`${k} : son rendu par toi (fausse alerte pub)`); unmuteAd(k); adMuted[k] = "ignoré"; } sendState(); });
const adActive = {}; // clé → nombre de vérifications sans pub depuis la dernière pub vue
const adSeen = {}, adIgnored = {}; // dernier texte de pub vu (et depuis quand) ; texte reconnu comme fausse alerte
function watchAds(key, wc) {
  if (!AD_KEYS.has(key)) return;
  const timer = setInterval(async () => {
    if (wc.isDestroyed()) return clearInterval(timer);
    const p = getPrefs();
    if (!p.muteAds && !p.miniAds && !adActive[key]) return;
    let ad = await wc.executeJavaScript(AD_CHECK).catch(() => null);
    // Fausse alerte, réglée toute seule : une vraie pub décompte chaque seconde. Un texte « pub » figé
    // plus de 15 s n'en est pas une : son rendu, vidéo remise en grand, et ce texte est ignoré ensuite.
    if (ad) {
      const seen = adSeen[key];
      if (adIgnored[key] === ad) ad = false;
      else if (!seen || seen.text !== ad) adSeen[key] = { text: ad, since: Date.now() };
      else if (Date.now() - seen.since > 15000) {
        diag.note(`${key} : fausse alerte pub (« ${diag.cleanText(String(ad), 40)} » figé), son rendu automatiquement`);
        adIgnored[key] = ad; delete adSeen[key]; ad = false;
        if (adMuted[key]) unmuteAd(key);
        delete adActive[key];
        if (floating[key]) dock(key, { notify: false });
      }
    } else delete adSeen[key];
    if (ad) {
      if (!(key in adActive)) diag.note(`${key} : pub`);
      adActive[key] = 0;
      if (p.muteAds && !adMuted[key] && !wc.isAudioMuted()) { wc.setAudioMuted(true); adMuted[key] = Date.now(); diag.note(`${key} : pub (« ${diag.cleanText(String(ad), 40)} »), son coupé`); sendState(); }
      // Sécurité : une coupure pub ne dure pas plus de 4 min ; au-delà, c'est une fausse alerte
      else if (typeof adMuted[key] === "number" && Date.now() - adMuted[key] > 4 * 60e3) { diag.note(`${key} : son rendu après 4 min (fausse alerte : « ${diag.cleanText(String(ad), 40)} »)`); unmuteAd(key); adMuted[key] = "ignoré"; }
      if (p.miniAds && !floating[key] && userAway(key)) popOut(key);
    } else if (key in adActive) {
      // Fin de pub : deux vérifications de suite sans badge (évite les clignotements)
      if (++adActive[key] < 2) return;
      delete adActive[key];
      if (adMuted[key]) unmuteAd(key);
      if (floating[key]) dock(key, { notify: true });
    } else if (adMuted[key]) unmuteAd(key);
  }, 1200);
}

/* ---------- Mini-lecteur pendant les pubs ---------- */
// Si tu passes à autre chose pendant une pub (autre onglet, autre appli, Salon réduit),
// l'onglet se détache dans une petite fenêtre au premier plan : la pub y défile pour de
// vrai, sous tes yeux. À la fin, il revient dans Salon et une notification te prévient.
const floating = {}; // clé → { mini }
const MINI_W = 420, MINI_HEAD = 28;
function userAway(key) {
  if (!win || win.isDestroyed()) return false;
  return active !== key || win.isMinimized() || !win.isFocused() || !win.isVisible();
}
function popOut(key) {
  const v = views[key];
  if (!v || floating[key] || !win) return;
  const area = screen.getDisplayMatching(win.getBounds()).workArea;
  const h = Math.round(MINI_W * 9 / 16) + MINI_HEAD;
  const mini = new BrowserWindow({
    width: MINI_W, height: h, x: area.x + area.width - MINI_W - 16, y: area.y + area.height - h - 16,
    frame: false, alwaysOnTop: true, resizable: true, minimizable: false, maximizable: false, fullscreenable: false,
    skipTaskbar: false, focusable: true, show: false, backgroundColor: "#000000", title: "Salon · pub en cours",
    icon: path.join(__dirname, "icone.ico"),
    webPreferences: { preload: path.join(__dirname, "preload-shell.js"), contextIsolation: true, sandbox: true },
  });
  mini.setAlwaysOnTop(true, "floating");
  floating[key] = { mini };
  try { win.contentView.removeChildView(v); } catch {}
  mini.contentView.addChildView(v);
  v.setVisible(true);
  const fit = () => { if (mini.isDestroyed()) return; const [w, hh] = mini.getContentSize(); v.setBounds({ x: 0, y: MINI_HEAD, width: w, height: Math.max(0, hh - MINI_HEAD) }); };
  fit();
  mini.on("resize", fit);
  mini.on("closed", () => { if (floating[key] && floating[key].mini === mini) dock(key, { closed: true }); });
  mini.loadFile(path.join(__dirname, "mini.html"), { query: { name: SERVICES[key].name, muted: adMuted[key] ? "1" : "0" } });
  mini.once("ready-to-show", () => mini.showInactive()); // ne vole pas le clavier à ce que tu fais
  diag.note(`${key} : pub dans le mini-lecteur`);
  layout(); sendState();
}
function dock(key, { notify = false, focus = false, closed = false } = {}) {
  const f = floating[key];
  if (!f) return;
  delete floating[key];
  const v = views[key];
  if (v && !closed && !f.mini.isDestroyed()) { try { f.mini.contentView.removeChildView(v); } catch {} }
  if (!f.mini.isDestroyed()) f.mini.destroy();
  if (v && win && !win.isDestroyed()) win.contentView.addChildView(v);
  if (notifView && win) { try { win.contentView.removeChildView(notifView); win.contentView.addChildView(notifView); } catch {} } // menu des nouveautés toujours au-dessus
  layout(); sendState();
  diag.note(`${key} : retour dans Salon${notify ? " (fin de pub)" : ""}`);
  if (!focus && key !== active) leavePlatform(key, active); // onglet pas affiché : en pause, muet, jusqu'à ton retour
  if (focus) { showTab(key); win.show(); win.focus(); }
  if (notify) {
    const title = v && !v.webContents.isDestroyed() ? playback.cleanShowTitle(v.webContents.getTitle()) : "";
    if (Notification.isSupported()) {
      const n = new Notification({ title: `${SERVICES[key].name} : la pub est finie`, body: title && !/^(disney\+|prime video)$/i.test(title) ? `${title} t’attend : clique pour reprendre.` : "Ton programme t’attend : clique pour reprendre.", icon: path.join(__dirname, "icone.ico"), silent: false });
      n.on("click", () => { showTab(key); win.show(); win.focus(); });
      n.show();
    }
    if (win && !win.isFocused()) win.flashFrame(true);
  }
}
ipcMain.on("mini:dock", (e, focus) => {
  const key = Object.keys(floating).find((k) => floating[k].mini.webContents === e.sender);
  if (key) dock(key, { focus: !!focus });
});

/* ---------- Icônes officielles des plateformes ---------- */
// Comme un navigateur pour ses onglets : Salon récupère l'icône que chaque site déclare
// (apple-touch-icon, icon, favicon), avec la session de la plateforme, et la garde 14 jours.
const iconsFile = () => path.join(app.getPath("userData"), "icones.json");
let iconsMem = null, iconsJob = null;
function readIcons() { if (!iconsMem) { try { iconsMem = JSON.parse(fs.readFileSync(iconsFile(), "utf8")) || {}; } catch { iconsMem = {}; } } return iconsMem; }
function pickIcon(html, base) {
  const links = [...String(html).matchAll(/<link\b[^>]*>/gi)].map((m) => {
    const tag = m[0], attr = (n) => { const x = tag.match(new RegExp(`\\b${n}\\s*=\\s*["']([^"']+)["']`, "i")); return x ? x[1] : null; };
    const rel = (attr("rel") || "").toLowerCase(), href = attr("href"), sizes = attr("sizes") || "";
    const size = Math.max(0, ...sizes.split(/\s+/).map((x) => parseInt(x, 10) || 0));
    let score = rel.includes("apple-touch-icon") ? 1000 + size : /(^|\s)icon(\s|$)/.test(rel) ? 500 + size : -1;
    if (href && /\.svg(\?|$)/i.test(href)) score -= 400; // les SVG « mask-icon » sont monochromes
    try { return { score, url: href ? new URL(href, base).href : null }; } catch { return { score: -1 }; }
  }).filter((l) => l.score >= 0 && l.url && /^https:/.test(l.url)).sort((a, b) => b.score - a.score);
  return links.map((l) => l.url).concat(new URL("/favicon.ico", base).href);
}
async function fetchIcon(key) {
  const ses = prepareSession(key), svc = SERVICES[key], home = svc.home;
  let candidates = [new URL("/favicon.ico", home).href], html = "", base = home, data = null, logo = null;
  try {
    const r = await ses.fetch(home, { headers: { Accept: "text/html" } });
    html = await r.text(); base = r.url || home;
    candidates = pickIcon(html, base);
  } catch {}
  for (const url of candidates.slice(0, 4)) {
    try {
      const r = await ses.fetch(url);
      const type = (r.headers.get("content-type") || "").split(";")[0].trim();
      if (!r.ok || !/^image\//.test(type)) continue;
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length < 100 || buf.length > 400000) continue;
      data = `data:${type};base64,${buf.toString("base64")}`;
      break;
    } catch {}
  }
  // Logo officiel affiché dans l'en-tête du site (ex. CANAL+) : lu dans la page, avec la session
  if (svc.logo && svc.logo.dom) logo = await pageLogo(key, ses).catch(() => null);
  // Logo officiel déclaré par le site dans sa feuille de style (ex. Prime Video)
  if (svc.logo && svc.logo.cssClass && html) {
    for (const css of stylesheetLinks(html, base, svc.logo.cssHost).slice(0, 6)) {
      try {
        const r = await ses.fetch(css);
        if (!r.ok) continue;
        logo = cssLogo(await r.text(), svc.logo.cssClass);
        if (logo) break;
      } catch {}
    }
  }
  return { data, logo };
}
function pageLogo(key, ses) {
  return new Promise((resolve) => {
    const w = new BrowserWindow({ show: false, width: 1280, height: 800, webPreferences: { session: ses, contextIsolation: true, sandbox: true, backgroundThrottling: false, preload: path.join(__dirname, "preload-platform.js") } });
    w.webContents.setAudioMuted(true);
    let done = false, n = 0;
    const finish = (v) => { if (done) return; done = true; clearTimeout(t); try { w.destroy(); } catch {} resolve(v || null); };
    const t = setTimeout(() => finish(null), 30000);
    const look = async () => {
      if (done || w.isDestroyed()) return;
      const r = await w.webContents.executeJavaScript(PAGE_LOGO).catch(() => null);
      if (r && r.svg) return finish(safeSvg(r.svg));
      if (r && r.src && /^https:\/\//.test(r.src)) {
        try {
          const res = await ses.fetch(r.src);
          const type = (res.headers.get("content-type") || "").split(";")[0].trim();
          if (res.ok && /svg/.test(type)) return finish(safeSvg(await res.text()));
          if (res.ok && /^image\/(png|webp)$/.test(type)) { const buf = Buffer.from(await res.arrayBuffer()); if (buf.length < 400000) return finish(`data:${type};base64,${buf.toString("base64")}`); }
        } catch {}
      }
      if (++n < 5) setTimeout(look, 2000); else finish(null);
    };
    w.webContents.once("did-finish-load", () => setTimeout(look, 2500));
    w.loadURL(SERVICES[key].home).catch(() => finish(null));
  });
}
function brandIcons() {
  const mem = readIcons();
  const fresh = Object.keys(SERVICES).every((k) => mem[k] && Date.now() - mem[k].at < 14 * 864e5 && (!SERVICES[k].logo || "logo" in mem[k]));
  if (!fresh && !iconsJob) {
    iconsJob = Promise.all(Object.keys(SERVICES).map(async (k) => {
      const d = await fetchIcon(k).catch(() => ({}));
      const prev = mem[k] || {};
      mem[k] = { data: d.data || prev.data || null, logo: d.logo || prev.logo || null, at: Date.now() };
    }))
      .then(() => { try { fs.writeFileSync(iconsFile(), JSON.stringify(mem)); } catch {} sendState(); sendToSalon("salon:icons", iconsMap()); })
      .finally(() => { iconsJob = null; });
  }
  return iconsMap();
}
// { netflix: icône, …, "prime:logo": logo officiel }
const iconsMap = () => {
  const out = {};
  for (const [k, v] of Object.entries(readIcons())) { out[k] = v && v.data; if (v && v.logo) out[k + ":logo"] = v.logo; }
  // CANAL+ : logo officiel (thumb.canalplus.pro) fourni avec Salon si celui du site n'a pas pu être lu
  if (!out["canal:logo"]) { try { out["canal:logo"] = safeSvg(fs.readFileSync(path.join(__dirname, "salon", "canal-logo.svg"), "utf8")); } catch {} }
  return out;
};
ipcMain.handle("brand:icons", () => brandIcons());

/* ---------- Quoi regarder ce soir ? ---------- */
ipcMain.handle("salon:tonight", async () => {
  try { return { ok: true, items: await catalog.webSchedule(7) }; } catch (e) { return fail(e); }
});

/* ---------- Signaler un problème ---------- */
ipcMain.handle("diag:report", async () => {
  // État du son de chaque plateforme ouverte (Salon a-t-il coupé l'onglet ? la vidéo est-elle muette ?)
  const son = {};
  for (const k of Object.keys(SERVICES)) {
    const v = views[k]; if (!v || v.webContents.isDestroyed()) continue;
    const page = await v.webContents.executeJavaScript(`({ videos: [...document.querySelectorAll("video")].map((x) => ({ muet: x.muted, volume: Math.round(x.volume * 100) / 100, enPause: x.paused, duree: Math.round(x.duration || 0) })), sonRenduParSalon: window.__salonSonRendu || 0 })`).catch(() => null);
    son[k] = { ongletCoupeParSalon: v.webContents.isAudioMuted(), pub: adMuted[k] === undefined ? null : String(adMuted[k]), ...(page || {}) };
  }
  const data = diag.report({
    son,
    version: app.getVersion(),
    electron: process.versions.electron, chrome: process.versions.chrome, systeme: `${process.platform} ${require("node:os").release()}`,
    comptes: accountsSnapshot(), signature: signatureState(), lectureProtegee: drm.status,
    // Dernière lecture des pages d'accueil (Netflix, CANAL+) pour « Dernière chance », gardée sur le disque
    derniereChance: (() => { try { const m = leavingMem || JSON.parse(fs.readFileSync(leavingFile(), "utf8")); return m ? { le: new Date(m.at).toISOString(), sources: m.sources, accueils: m.debug || null } : null; } catch { return null; } })(),
  });
  const d = new Date(), pad = (n) => String(n).padStart(2, "0");
  const file = path.join(app.getPath("downloads"), `Salon-rapport-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.json`);
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
  shell.showItemInFolder(file);
  return { ok: true, file };
});
process.on("uncaughtException", (e) => diag.note(`Erreur : ${e && e.message}`));
ipcMain.on("accounts:connect", (_e, key) => { if (SERVICES[key]) showTab(key, SERVICES[key].login); });
ipcMain.handle("accounts:disconnect", async (_e, key) => {
  if (!SERVICES[key]) return false;
  const ses = sessionFor(key);
  probeCache.delete(key);
  setAccount(key, "disconnected");
  await ses.clearStorageData();
  await ses.clearCache();
  if (views[key]) views[key].webContents.loadURL(SERVICES[key].home);
  sendState();
  return true;
});
// Côté Salon : catalogue gratuit et « où regarder » dans tes comptes
const fail = (e) => ({ ok: false, code: (e && e.code) || "error", message: String((e && e.message) || e).slice(0, 200) });
ipcMain.handle("salon:search", async (_e, q) => {
  try { return { ok: true, results: await catalog.search(String(q || "").slice(0, 200)) }; } catch (e) { return fail(e); }
});
ipcMain.handle("salon:details", async (_e, item) => {
  try { return { ok: true, info: await catalog.details(item || {}) }; } catch (e) { return fail(e); }
});
// « Où regarder » : une fenêtre cachée par plateforme, gardée ouverte entre deux
// recherches (le site reste chargé) et préparée dès que tu cliques dans la recherche.
const searchWins = {}; // clé → { w, idle }
function searchWindow(key) {
  let e = searchWins[key];
  if (!e || e.w.isDestroyed()) {
    const w = new BrowserWindow({ show: false, width: 1280, height: 900, webPreferences: { session: prepareSession(key), contextIsolation: true, sandbox: true, backgroundThrottling: false, preload: path.join(__dirname, "preload-platform.js") } });
    w.webContents.setAudioMuted(true);
    e = searchWins[key] = { w, idle: null };
  }
  clearTimeout(e.idle);
  e.idle = setTimeout(() => { if (!e.w.isDestroyed()) e.w.destroy(); delete searchWins[key]; }, 10 * 60 * 1000);
  return e.w;
}
const toCheck = () => { const acc = accountsSnapshot(); return Object.keys(availability.SEARCH).filter((k) => acc[k] !== "disconnected" || k === "prime"); };
ipcMain.on("salon:prewarm", () => {
  for (const k of toCheck()) { const w = searchWindow(k); if (!w.webContents.getURL()) w.loadURL(availability.SEARCH[k].url("")).catch(() => {}); }
});
const pageCache = new Map(); // « clé|recherche » → { at, page }

/* ---------- Dernière chance (JustWatch : bientôt retiré, par plateforme) ---------- */
const leavingFile = () => path.join(app.getPath("userData"), "derniere-chance.json");
let leavingMem = null, leavingJob = null;
async function leavingFor(key) {
  const out = [];
  for (const bucket of leaving.BUCKETS) await leavingBucket(key, bucket, out);
  return out;
}
async function leavingBucket(key, bucket, out) {
  let after = null;
  for (let page = 0; page < 3; page++) {
    const r = await net.fetch("https://apis.justwatch.com/graphql", { method: "POST", headers: { "content-type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ query: leaving.QUERY, variables: leaving.vars(key, after, Date.now(), bucket) }) });
    if (!r.ok) throw new Error(`JustWatch ${r.status}`);
    const d = await r.json();
    const nt = d && d.data && d.data.newTitles;
    if (!nt) throw new Error((d && d.errors && d.errors[0] && d.errors[0].message) || "réponse inattendue");
    for (const e of nt.edges || []) { const t = leaving.normalize(e, key); if (t && !out.some((x) => x.id === t.id)) out.push(t); }
    if (!nt.pageInfo || !nt.pageInfo.hasNextPage) break;
    after = nt.pageInfo.endCursor;
  }
}
// Netflix et CANAL+ n'annoncent rien sur JustWatch : Salon lit leur page d'accueil (avec ta
// session) et cherche une rangée « Dernière chance », « Derniers jours », « Bientôt retiré »…
// puis la date de départ sur la page de chaque titre (« Disponible jusqu'au… »).

// Une page de la plateforme, dans une fenêtre cachée avec ta session : on la fait défiler
// pour charger les rangées, puis on relève les cartes de titres et le nom des rangées.
function scanPage(key, url) {
  return new Promise((resolve) => {
    const w = new BrowserWindow({ show: false, width: 1440, height: 900, webPreferences: { session: prepareSession(key), contextIsolation: true, sandbox: true, backgroundThrottling: false, preload: path.join(__dirname, "preload-platform.js") } });
    w.webContents.setAudioMuted(true);
    let done = false, n = 0;
    const cards = new Map(); let rows = [], depart = [], cap = null;
    const finish = () => { if (done) return; done = true; clearTimeout(t); try { w.destroy(); } catch {} resolve({ cards: [...cards.values()], rows, depart, cap }); };
    if (key === "netflix") w.webContents.on("dom-ready", () => w.webContents.executeJavaScript(NETFLIX_CAPTURE).catch(() => {}));
    const t = setTimeout(finish, 45000);
    let picked = false;
    const step = async () => {
      if (done || w.isDestroyed()) return;
      // « Qui regarde ? » → profil réglé dans Comptes (CANAL+ : sinon le premier), puis on recharge la page voulue
      if ((key === "canal" || key === "netflix") && !picked && await w.webContents.executeJavaScript(profilePick(getPrefs().profileName, key === "canal")).catch(() => false)) {
        picked = true; diag.note(`dernière chance ${key} : profil choisi sur « Qui regarde ? »`);
        setTimeout(() => { if (!done && !w.isDestroyed()) { w.webContents.once("did-finish-load", () => setTimeout(step, 2500)); w.loadURL(url).catch(finish); } }, 3000);
        return;
      }
      const c = await w.webContents.executeJavaScript(CARD_LINKS).catch(() => []);
      for (const x of c || []) { const f = ficheUrl(key, x.href); if (f && !cards.has(f)) cards.set(f, { url: f, title: x.title, img: x.img }); }
      const h = await w.webContents.executeJavaScript(HOME_SCAN).catch(() => null);
      if (h) { if (h.rowsSeen.length > rows.length) rows = h.rowsSeen; for (const it of h.items) { const f = ficheUrl(key, it.href); if (f && !depart.includes(f)) depart.push(f); } }
      if (key === "netflix") cap = await w.webContents.executeJavaScript("window.__salonCap ? JSON.parse(JSON.stringify(window.__salonCap)) : null").catch(() => cap);
      if (++n >= 6) return finish();
      await w.webContents.executeJavaScript("window.scrollBy(0, window.innerHeight * 0.9)").catch(() => {});
      setTimeout(step, 900);
    };
    w.webContents.once("did-finish-load", () => setTimeout(step, 2000));
    w.loadURL(url).catch(finish);
  });
}
// Dates de fin déjà lues (7 jours) : %APPDATA%\Salon\fins-catalogue.json
const endsFile = () => path.join(app.getPath("userData"), "fins-catalogue.json");
let endsMem = null;
function ends() { if (!endsMem) { try { endsMem = JSON.parse(fs.readFileSync(endsFile(), "utf8")) || {}; } catch { endsMem = {}; } } return endsMem; }
async function ficheEnd(key, url) {
  const mem = ends(), c = mem[url];
  // CANAL+ : une fiche lue sans date avant la 2.2.10 (code seul, pas la page affichée) est relue
  if (c && Date.now() - c.at < 7 * 864e5 && !(key === "canal" && !c.end && !(c.marks && c.marks.page))) return c;
  const r = await sessionFor(key).fetch(url, { headers: { Accept: "text/html" } });
  const html = r.ok ? await r.text() : "";
  const e = frdates.endFromHtml(html);
  const title = ((html.match(/"meta":\{"title":"([^"]{1,140})"/) || html.match(/<meta property="og:title" content="([^"]{1,200})"/) || [])[1] || "")
    .replace(/\\u([0-9a-f]{4})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/ en streaming.*$| \| (Netflix|CANAL\+).*$/i, "").replace(/&amp;/g, "&").replace(/&#39;|&#x27;/g, "'");
  const img = (html.match(/"URLImageD2G":"([^"]+)"/) || html.match(/<meta property="og:image" content="([^"]+)"/) || [])[1] || null;
  const res = { at: Date.now(), end: e ? e.at : null, how: e ? e.how : null, title, genres: genresFromHtml(html), img: img ? img.replace(/\\u002F/gi, "/").replace("{resolutionXY}", "1280x720").replace("{imageQualityPercentage}", "80") : null,
    serie: key === "canal" ? /\/series\//.test(url) : /"(type|videoType)":"show"|\bsaisons?\b/i.test(html.slice(0, 60000)), status: r.status, marks: { jusqu: /jusqu/i.test(html), avail: /availab/i.test(html) } };
  // Netflix et CANAL+ : la date n'est pas toujours dans le code de la fiche ; on lit la fiche affichée
  // (« Dernier jour sur Netflix : 30 novembre », « Disponible jusqu'au 31/12/2026 », « Expire le… ») ;
  // 120 fiches au plus par lecture et par plateforme
  if (!e && (key === "netflix" || key === "canal") && ((ficheEnd.pages[key] = (ficheEnd.pages[key] || 0) + 1) <= 120)) {
    const p = await readTitlePage(key, url, { first: 1800, tries: 3, every: 1500 }).catch(() => null);
    const ex = p ? (frdates.endFromHtml((p.ends || []).join("\n")) || frdates.parse(p.txt).find((x) => x.kind === "expiry")) : null;
    if (ex) { res.end = ex.at; res.how = ex.how && ex.how !== "texte" ? ex.how + " (page affichée)" : "page affichée"; }
    if (p && !res.genres.length) res.genres = genresFromHtml(p.txt);
    res.marks.page = !!p; res.marks.pageJusqu = !!(p && /jusqu|dernier jour/i.test(p.txt));
  }
  mem[url] = res;
  return res;
}
ficheEnd.pages = {};
const homeDebug = {};
const dayStartMs = (ms) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };
// Genres écrits en français (« Drame », « Comédie »…) → codes des rangées de Dernière chance
const FR_GENRES = [[/action|aventure|guerre|western/i, "act", "Action & Aventure"], [/com[ée]die|humour/i, "cmy", "Comédie"], [/thriller|policier|crime|suspense|myst[eè]re/i, "trl", "Thriller"],
  [/drame|historique|biopic/i, "drm", "Drame"], [/science.fiction|sf\b/i, "scf", "Science-fiction"], [/fantastique|fantasy/i, "fnt", "Fantastique"], [/horreur|[ée]pouvante/i, "hrr", "Horreur"],
  [/romance|romantique/i, "rma", "Romance"], [/animation|anim[ée]|famille|enfants|jeunesse/i, "ani", "Animation"], [/documentaire|t[ée]l[ée].r[ée]alit[ée]|sport/i, "doc", "Documentaire"], [/musique|com[ée]die musicale/i, "msc", "Musique"]];
function frGenres(list) {
  const out = [];
  for (const g of list || []) { const m = FR_GENRES.find(([re]) => re.test(g)); if (m && !out.some((x) => x.code === m[1])) out.push({ code: m[1], name: String(g).slice(0, 40) }); }
  return out;
}
// Genre d'un titre d'après Wikipédia (catégories « Film dramatique… ») quand la plateforme ne le donne pas.
// Titre identique exigé (et année proche si connue) ; gardé 30 jours : %APPDATA%\Salon\genres.json
const genresFile = () => path.join(app.getPath("userData"), "genres.json");
let genresMem = null, genreQ = Promise.resolve();
function genresCache() { if (!genresMem) { try { genresMem = JSON.parse(fs.readFileSync(genresFile(), "utf8")) || {}; } catch { genresMem = {}; } } return genresMem; }
function genreLookup(title, kind, year) {
  const k = catalog.normTitle(title) + "|" + (kind || "");
  const c = genresCache()[k];
  if (c && Date.now() - c.at < 30 * 864e5) return Promise.resolve(c.g);
  const job = genreQ.then(async () => {
    let g = [];
    try {
      const r = await catalog.search(title, 6);
      const n = catalog.normTitle(title);
      const hit = r.find((x) => (catalog.normTitle(x.title) === n || catalog.normTitle(x.catalog && x.catalog.en) === n) && (!kind || x.kind === kind) && (!year || !x.year || Math.abs(+x.year - +year) <= 1))
        || r.find((x) => catalog.normTitle(x.title) === n || catalog.normTitle(x.catalog && x.catalog.en) === n);
      g = (hit && hit.genres) || [];
    } catch { return null; } // Wikipédia indisponible : on réessaiera
    genresCache()[k] = { at: Date.now(), g };
    await new Promise((r) => setTimeout(r, 300));
    return g;
  });
  genreQ = job.catch(() => {});
  return job;
}
function saveGenres() { try { fs.writeFileSync(genresFile(), JSON.stringify(Object.fromEntries(Object.entries(genresCache()).filter(([, v]) => Date.now() - v.at < 30 * 864e5)))); } catch {} }
// Complète les titres sans genre (80 au plus par lecture)
async function fillGenres(items) {
  let n = 0;
  for (const t of items) {
    if ((t.genres || []).some((g) => leaving.ROWS.some((r) => r.codes.includes(g.code))) || n >= 80) continue;
    n++;
    const g = await genreLookup(t.title, t.kind, t.year).catch(() => null);
    if (g && g.length) t.genres = frGenres(g);
  }
  saveGenres();
  return items;
}
// Genre écrit dans le code d'une fiche (champs « genre », « catégorie ») ou sa ligne « Genres : … »
function genresFromHtml(html) {
  const found = [];
  for (const m of String(html).matchAll(/"(?:genres?|mainGenre|subGenre|genreLabel|categor(?:y|ies)|thematics?)"\s*:\s*("[^"]{2,60}"|\[[^\]]{0,400}\])/gi)) {
    for (const s of m[1].match(/"[^"]{2,60}"/g) || []) found.push(s.replace(/"/g, ""));
    if (found.length > 12) break;
  }
  const line = String(html).match(/Genres?\s*:\s*([^<\n]{3,120})/);
  if (line) found.push(...line[1].split(/,\s*/));
  return frGenres(found);
}
// Netflix : d'abord la liste publique (une seule page, rapide) ; les fiches une par une seulement si elle ne donne rien
function scanLeavingList() {
  return new Promise((resolve) => {
    const w = new BrowserWindow({ show: false, width: 1440, height: 900, webPreferences: { partition: "persist:listes", contextIsolation: true, sandbox: true, backgroundThrottling: false } });
    w.webContents.setAudioMuted(true);
    w.webContents.setUserAgent(chromeUserAgent(app.userAgentFallback, app.getName()));
    let done = false, n = 0, best = null;
    const finish = () => { if (done) return; done = true; clearTimeout(t); try { w.destroy(); } catch {} resolve(best); };
    const t = setTimeout(finish, 40000);
    const step = async () => {
      if (done || w.isDestroyed()) return;
      const r = await w.webContents.executeJavaScript(LIST_SCAN).catch(() => null);
      if (r && (!best || r.items.length >= best.items.length)) best = r;
      if (++n >= 5) return finish();
      await w.webContents.executeJavaScript("window.scrollBy(0, window.innerHeight * 1.5)").catch(() => {});
      setTimeout(step, 1200);
    };
    w.webContents.once("did-finish-load", () => setTimeout(step, 2500));
    w.loadURL(LEAVING_LIST.url).catch(finish);
  });
}
async function leavingFromList(key) {
  const r = await scanLeavingList();
  const d0 = new Date(); d0.setHours(0, 0, 0, 0);
  const out = [];
  for (const it of (r && r.items) || []) {
    const ex = frdates.parse("jusqu'au " + it.date).find((x) => x.kind === "expiry") || (/aujourd/i.test(it.date) ? { at: d0.getTime() } : /demain/i.test(it.date) ? { at: d0.getTime() + 864e5 } : null);
    if (!ex || ex.at < d0.getTime() || ex.at > d0.getTime() + 45 * 864e5) continue;
    out.push({ id: `${key}:liste:${it.href || it.title}`, platform: key, kind: /s[ée]rie|saisons?\b|\/tv\//i.test((it.href || "") + " " + it.text) ? "serie" : "film", title: it.title, season: null, year: it.year || null,
      summary: it.summary || "", genres: frGenres(it.genres), until: ex.at, poster: null, backdrop: it.img && /^https:/.test(it.img) ? it.img : null });
  }
  homeDebug.liste = { page: r ? diag.cleanText(r.title, 80) : "illisible", liens: r ? r.links : 0, lignesDatees: r ? r.items.length : 0, retenus: out.length,
    exemples: r ? r.items.slice(0, 6).map((x) => diag.cleanText(x.text, 120)) : [], debutPage: r ? diag.cleanText(r.sample, 300) : null };
  await fillGenres(out);
  diag.note(`dernière chance netflix (liste flixboss) : ${r ? r.items.length : 0} lignes datées, ${out.length} retenues`);
  return out;
}
async function leavingFromHome(key, progress) {
  if (key === "netflix") { const fromList = await leavingFromList(key).catch(() => []); if (fromList.length) return fromList; }
  ficheEnd.pages[key] = 0;
  const pages = CATALOG_PAGES[key] || [SERVICES[key].home];
  const cards = new Map(), depart = []; let rows = [];
  // Les pages en même temps (une fenêtre cachée chacune)
  const scanned = await Promise.all(pages.map((u) => scanPage(key, u)));
  const capKeys = {}, capHits = [];
  scanned.forEach((p, i) => {
    for (const c of p.cards) if (!cards.has(c.url)) cards.set(c.url, c);
    depart.push(...p.depart.filter((d) => !depart.includes(d)));
    if (i === 0) rows = p.rows;
    if (p.cap) { for (const [k, v] of Object.entries(p.cap.keys || {})) capKeys[k] = (capKeys[k] || 0) + v; capHits.push(...(p.cap.hits || [])); }
  });
  // Netflix : tous les résultats de la recherche « Dernière chance » partent bientôt
  if (key === "netflix") for (const u of cards.keys()) if (!depart.includes(u)) depart.push(u);
  // Netflix : dates de départ trouvées dans les données chargées par la page
  const capDated = new Map();
  const d00 = new Date(); d00.setHours(0, 0, 0, 0);
  for (const h of capHits) {
    let at = null;
    if (/^\d{10,13}$/.test(h.v)) at = +h.v * (h.v.length === 10 ? 1000 : 1);
    else if (/^\d{4}-\d{2}-\d{2}/.test(h.v)) at = Date.parse(h.v);
    else { const ex = frdates.parse(String(h.v)).find((x) => x.kind === "expiry"); if (ex) at = ex.at; }
    if (!at || at < d00.getTime() - 864e5 || at > d00.getTime() + 400 * 864e5) continue;
    const url = h.id && /^\d+$/.test(String(h.id)) ? "https://www.netflix.com/title/" + h.id : null;
    const k = url || h.t; if (!k) continue;
    if (!capDated.has(k) || capDated.get(k).at > at) capDated.set(k, { at, t: h.t, url, key: h.k });
  }
  // Les titres des rangées « Dernière chance » d'abord, puis les autres (150 au plus)
  // Cinéma, séries, docs, jeunesse d'abord (pas le sport ni les replays) ; 200 fiches au plus
  const rank = (u) => (/\/(cinema|series|documentaires|jeunesse)\//.test(u) ? 0 : /\/sport\/|\/h\/dl\//.test(u) ? 2 : 1);
  const list = [...new Set([...depart, ...[...cards.keys()].sort((a, b) => rank(a) - rank(b))])].slice(0, 200);
  const d0 = new Date(); d0.setHours(0, 0, 0, 0);
  const out = [], how = {}; let dated = 0, read = 0;
  const queue = list.slice();
  const worker = async () => {
    while (queue.length) {
      const url = queue.shift();
      if (progress && read && read % 15 === 0) progress(out.slice());
      const cached = ends()[url] && Date.now() - ends()[url].at < 7 * 864e5;
      const f = await ficheEnd(key, url).catch(() => null);
      if (!cached) await new Promise((r) => setTimeout(r, 250)); // sans brusquer le site
      if (!f) continue;
      read++;
      if (f.end) { dated++; how[f.how] = (how[f.how] || 0) + 1; }
      const c = cards.get(url) || {};
      // Pas les replays d'émissions ni le sport (ils expirent en permanence)
      let tl = f.title || c.title || "";
      if (/\bemission du\b|émission du|\/sport\/|\/h\/dl\//i.test(tl + " " + url)) continue;
      // Un épisode : on le range sous sa série (« Loups garous : Episode 3 - … » → « Loups garous »)
      const ep = tl.match(/^(.{2,80}?)\s*[:\-–]\s*(?:saison \d+\s*[,:\-–]?\s*)?[ée]pisode \d+/i);
      if (ep) { tl = ep[1].trim(); f.serie = true; }
      if (ep && out.some((o) => o.title === tl && o.platform === key)) { const o = out.find((x) => x.title === tl && x.platform === key); if (f.end && f.end < o.until) o.until = f.end; continue; }
      f.title = tl;
      if (f.end && f.end >= d0.getTime() && f.end <= d0.getTime() + 31 * 864e5) {
        out.push({ id: `${key}:${url}`, platform: key, kind: f.serie ? "serie" : "film", title: (f.title || c.title || "").slice(0, 140), season: null, year: null,
          summary: "", genres: f.genres || [], until: f.end, poster: null, backdrop: (f.img && /^https:/.test(f.img) ? f.img : null) || (c.img && /^https:/.test(c.img) && !/\/48x36\//.test(c.img) ? c.img : null), url });
      } else if (!f.end && depart.includes(url)) {
        out.push({ id: `${key}:${url}`, platform: key, kind: f.serie ? "serie" : "film", title: (f.title || c.title || "").slice(0, 140), season: null, year: null,
          summary: "", genres: f.genres || [], until: d0.getTime() + 30 * 864e5, noDate: true, poster: null, backdrop: c.img && /^https:/.test(c.img) ? c.img : null, url });
      }
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  for (const [k, v] of capDated) {
    if (v.at > d0.getTime() + 31 * 864e5) continue;
    const c = (v.url && cards.get(v.url)) || {};
    const title = (v.t || c.title || "").slice(0, 140);
    if (!title || out.some((o) => (v.url && o.url === v.url) || o.title === title)) continue;
    out.push({ id: `${key}:${k}`, platform: key, kind: "film", title, season: null, year: null, summary: "", genres: [], until: dayStartMs(v.at), poster: null,
      backdrop: c.img && /^https:/.test(c.img) ? c.img : null, url: v.url || undefined });
  }
  try { fs.writeFileSync(endsFile(), JSON.stringify(Object.fromEntries(Object.entries(ends()).filter(([, v]) => Date.now() - v.at < 7 * 864e5)))); } catch {}
  const sample = list.slice(0, 4).map((u) => { const f = ends()[u]; return f ? { http: f.status, ...(f.marks || {}), date: f.end ? new Date(f.end).toISOString().slice(0, 10) : null, how: f.how } : null; });
  homeDebug[key] = { donneesLues: Object.keys(capKeys).length ? { champs: capKeys, datesTrouvees: capDated.size } : undefined, pages: pages.length, rangees: rows.slice(0, 60).map((t) => diag.cleanText(t, 60)), titresVus: cards.size, fichesLues: read, avecDate: dated, partentSous30j: out.length, lecture: how, exemples: sample };
  await fillGenres(out);
  diag.note(`dernière chance ${key} : ${cards.size} titres vus, ${read} fiches lues, ${dated} avec date, ${out.length} partent sous 30 jours`);
  return out;
}
// En deux temps : JustWatch tout de suite ; Netflix et CANAL+ (lecture des fiches, quelques minutes)
// s'ajoutent ensuite, envoyés à la page dès qu'ils sont prêts.
let homeJob = null;
function saveLeaving(res) { leavingMem = res; try { fs.writeFileSync(leavingFile(), JSON.stringify(res)); } catch {} }
ipcMain.handle("salon:leaving", (_e, fresh) => leavingHandler(fresh));
// Prochaines sorties : les grosses sorties à venir sur tes plateformes (JustWatch « bientôt disponible »),
// gardées 12 h (%APPDATA%\Salon\sorties-a-venir.json)
const bigFile = () => path.join(app.getPath("userData"), "sorties-a-venir.json");
let bigMem = null, bigJob = null;
async function upcomingFor(key) {
  const out = []; let after = null;
  for (let page = 0; page < 3; page++) {
    const r = await net.fetch("https://apis.justwatch.com/graphql", { method: "POST", headers: { "content-type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ query: leaving.UPCOMING_QUERY, variables: leaving.upVars(key, after, Date.now()) }) });
    if (!r.ok) throw new Error(`JustWatch ${r.status}`);
    const d = await r.json();
    const nt = d && d.data && d.data.newTitles;
    if (!nt) throw new Error((d && d.errors && d.errors[0] && d.errors[0].message) || "réponse inattendue");
    for (const e of nt.edges || []) { const t = leaving.normalizeUpcoming(e, key); if (t) out.push(t); }
    if (!nt.pageInfo || !nt.pageInfo.hasNextPage) break;
    after = nt.pageInfo.endCursor;
  }
  return out;
}
ipcMain.handle("salon:big-releases", async (_e, fresh) => {
  if (!bigMem) { try { bigMem = JSON.parse(fs.readFileSync(bigFile(), "utf8")); } catch { bigMem = null; } }
  const keys = Object.keys(leaving.PACKAGES).filter(subscribed);
  if (!fresh && bigMem && Date.now() - bigMem.at < 12 * 3600e3 && String(bigMem.keys) === String(keys)) return bigMem;
  if (!bigJob) bigJob = Promise.all(keys.map((k) => upcomingFor(k).catch((e) => { diag.note(`sorties à venir ${k} : ${e.message || e}`); return []; })))
    .then((parts) => {
      const items = leaving.pickBig(parts.flat(), Date.now(), 15);
      bigMem = { at: Date.now(), keys, items };
      try { fs.writeFileSync(bigFile(), JSON.stringify(bigMem)); } catch {}
      diag.note(`sorties à venir : ${parts.flat().length} annoncées, ${items.length} retenues`);
      return bigMem;
    }).finally(() => { bigJob = null; });
  return bigJob;
});
function leavingHandler(fresh) {
  if (!leavingMem) { try { leavingMem = JSON.parse(fs.readFileSync(leavingFile(), "utf8")); } catch { leavingMem = null; } }
  if (!fresh && leavingMem && leavingMem.v === 4 && Date.now() - leavingMem.at < 6 * 3600e3) return { ...leavingMem, pending: homeJob ? leavingMem.pending || [] : [] };
  if (leavingJob) return leavingJob;
  const keys = Object.keys(leaving.PACKAGES).filter(subscribed);
  leavingJob = Promise.all(keys.map((k) => leavingFor(k).then((items) => ({ key: k, items, via: "JustWatch" }), (e) => ({ key: k, items: [], error: String(e.message || e) }))))
    .then((parts) => {
      if (parts.length && parts.every((p) => p.error)) return { ok: false, reason: parts[0].error, ...(leavingMem || {}) };
      // Rien sur JustWatch (Netflix, CANAL+) et connecté : lecture de leurs fiches, en arrière-plan
      const home = parts.filter((p) => !p.items.length && (p.key === "netflix" || p.key === "canal") && accountsSnapshot()[p.key] !== "disconnected");
      for (const p of home) p.via = "page d'accueil";
      const build = () => ({ ok: true, v: 4, appV: app.getVersion(), debug: { ...homeDebug }, at: Date.now(), items: parts.flatMap((p) => p.items),
        sources: parts.map((p) => ({ key: p.key, name: SERVICES[p.key].name, count: p.items.length, via: p.via || null, error: p.error || null })),
        pending: home.filter((p) => !p.done).map((p) => SERVICES[p.key].name) });
      const res = build(); saveLeaving(res);
      // Titres JustWatch sans genre utile : complétés en arrière-plan d'après Wikipédia
      const jwMissing = parts.flatMap((p) => p.items).filter((t) => !(t.genres || []).some((g) => leaving.ROWS.some((r) => r.codes.includes(g.code))));
      if (jwMissing.length) fillGenres(jwMissing).then(() => { const r = build(); saveLeaving(r); sendToSalon("salon:leaving-more", r); }).catch(() => {});
      if (home.length && !homeJob) {
        // Netflix et CANAL+ en même temps ; les titres trouvés sont envoyés au fur et à mesure
        homeJob = Promise.all(home.map(async (p) => {
          p.items = await leavingFromHome(p.key, (partial) => { p.items = partial; sendToSalon("salon:leaving-more", build()); })
            .catch((e) => { diag.note(`dernière chance ${p.key} : ${e.message || e}`); homeDebug[p.key] = homeDebug[p.key] || { erreur: String(e.message || e) }; return []; });
          p.done = true;
          const r = build(); saveLeaving(r); sendToSalon("salon:leaving-more", r);
        })).finally(() => { homeJob = null; });
      }
      return res;
    }).finally(() => { leavingJob = null; });
  return leavingJob;
}

/* ---------- Dates de sortie en France (pages des plateformes) ---------- */
// Pour une série : Salon ouvre sa page sur la plateforme (fenêtre cachée, ta session, en
// France) et lit les mentions comme « Nouvel épisode le vendredi » ou « Disponible le 4 décembre ».
// Prime Video : dates des épisodes déjà sortis → rythme hebdomadaire probable.
const frCache = new Map(); // « clé|titre » → { at, result }
let frQueue = Promise.resolve();
const READ_PAGE = `(() => {
  const txt = (document.body ? document.body.innerText : "").slice(0, 40000);
  const html = document.documentElement ? document.documentElement.innerHTML : "";
  const dates = [...html.matchAll(/"releaseDate":"([^"]{4,24})"/g)].map((m) => m[1]).slice(0, 200);
  // Dates de fin dans les données chargées par la page (CANAL+ : availabilityEndDate…)
  const ends = (html.match(/"(?:availabilityEndDate|availabilityEndDateNear|availableUntil|availabilityEnd|endOfAvailability|rightsEndDate)"\\s*:\\s*"?[0-9T:.+\\-Z]{10,30}"?/g) || []).slice(0, 5);
  return { url: location.href, txt, dates, ends };
})()`;
function readTitlePage(key, url, opts) {
  const o = Object.assign({ first: 2500, tries: 6, every: 2000 }, opts || {});
  return new Promise((resolve) => {
    const w = new BrowserWindow({ show: false, width: 1280, height: 900, webPreferences: { session: prepareSession(key), contextIsolation: true, sandbox: true, backgroundThrottling: false, preload: path.join(__dirname, "preload-platform.js") } });
    w.webContents.setAudioMuted(true);
    let done = false, best = null;
    const finish = () => { if (done) return; done = true; clearTimeout(t1); try { w.destroy(); } catch {} resolve(best); };
    const t1 = setTimeout(finish, 25000);
    // Les pages se remplissent après le chargement : on relit plusieurs fois et on garde la plus riche
    let n = 0, picked = false;
    const look = async () => {
      if (done || w.isDestroyed()) return;
      // « Qui regarde ? » → profil réglé dans Comptes (CANAL+ : sinon le premier), puis on recharge la fiche
      if ((key === "canal" || key === "netflix") && !picked && await w.webContents.executeJavaScript(profilePick(getPrefs().profileName, key === "canal")).catch(() => false)) {
        picked = true;
        setTimeout(() => { if (!done && !w.isDestroyed()) { w.webContents.once("did-finish-load", () => setTimeout(look, o.first)); w.loadURL(url).catch(finish); } }, 2500);
        return;
      }
      const r = await w.webContents.executeJavaScript(READ_PAGE).catch(() => null);
      if (r && (!best || r.txt.length > best.txt.length)) best = r;
      if (best && frdates.parse(best.txt).length) return finish();
      if (++n < o.tries) setTimeout(look, o.every); else finish();
    };
    w.webContents.once("did-finish-load", () => setTimeout(look, o.first));
    w.loadURL(url).catch(finish);
  });
}
async function frDatesFor(item) {
  const key = item.platform;
  if (!SERVICES[key] || !availability.SEARCH[key]) return { ok: false, reason: "plateforme non prise en charge" };
  const ck = key + "|" + String(item.title).toLowerCase();
  const c = frCache.get(ck);
  if (!item.fresh && c && Date.now() - c.at < 12 * 3600e3) return c.result;
  let url = item.url && route(item.url).service === key ? item.url : null;
  // Une page de lecture (Disney+ /play/, /video/) n'affiche pas les dates : on cherche la fiche
  if (url && /\/(play|video)\//i.test(url)) url = null;
  if (!url) {
    const page = await searchOn(key, item.title);
    const a = page ? availability.analyse(key, page, [{ title: item.title, original_title: item.original_title || null }]) : null;
    if (!a || a.status === "logged_out") return { ok: false, reason: "pas connecté" };
    url = a.matches && a.matches[0] && a.matches[0].url;
    if (!url) return { ok: false, reason: "série introuvable sur la plateforme" };
  }
  const r = await readTitlePage(key, url);
  if (!r) return { ok: false, reason: "page illisible" };
  const found = frdates.parse(r.txt);
  if (key === "prime" && !found.some((f) => f.kind === "episode")) { const c2 = frdates.primeCadence(r.dates); if (c2) found.push(c2); }
  diag.note(`dates France ${key} : ${found.length} trouvée(s) sur ${diag.cleanUrl(r.url) || "?"}`);
  const result = { ok: true, platform: SERVICES[key].name, url: diag.cleanUrl(r.url) || url, dates: found };
  frCache.set(ck, { at: Date.now(), result });
  return result;
}
ipcMain.handle("salon:frdates", (_e, item) => {
  item = { title: String((item && item.title) || "").slice(0, 200), original_title: item && item.original_title ? String(item.original_title).slice(0, 200) : null,
    platform: String((item && item.platform) || ""), url: item && typeof item.url === "string" ? item.url : null, fresh: !!(item && item.fresh) };
  if (!item.title) return { ok: false, reason: "titre manquant" };
  const job = frQueue.then(() => frDatesFor(item)).catch((e) => ({ ok: false, reason: String((e && e.message) || e) }));
  frQueue = job.then(() => {}, () => {});
  return job;
});
ipcMain.handle("salon:availability-plan", () => {
  const acc = accountsSnapshot();
  const check = toCheck();
  const unchecked = Object.keys(availability.SEARCH).filter((k) => !check.includes(k)).map((k) => ({ key: k, name: SERVICES[k].name, reason: acc[k] === "disconnected" ? "pas connecté" : "non vérifié" }));
  return { check: check.map((k) => ({ key: k, name: SERVICES[k].name })), unchecked };
});
ipcMain.handle("salon:availability-one", async (_e, key, query, results) => {
  if (!availability.SEARCH[key]) return { key, status: "error" };
  query = String(query || "").slice(0, 200);
  results = (Array.isArray(results) ? results : []).slice(0, 8).map((r) => ({ title: String(r.title || ""), original_title: r.original_title ? String(r.original_title) : null }));
  const ck = key + "|" + query.toLowerCase();
  let c = pageCache.get(ck);
  if (!c || Date.now() - c.at > 10 * 60 * 1000) {
    const page = await searchOn(key, query);
    c = { at: Date.now(), page };
    if (page && page.cards && page.cards.length) pageCache.set(ck, c);
  }
  const name = SERVICES[key].name;
  if (!c.page) return { key, name, status: "unchecked", reason: "pas de réponse", matches: [] };
  const a = availability.analyse(key, c.page, results);
  if (a.status === "logged_out") return { key, name, status: "unchecked", reason: "pas connecté", matches: [] };
  if (a.status === "empty") return { key, name, status: "unchecked", reason: "aucun résultat lisible", matches: [] };
  return { key, name, status: "ok", matches: a.matches.map((m) => m && { platform: name, type: m.type, price_eur: null, note: "Trouvé dans ton compte", url: m.url }) };
});
// Charge la recherche de la plateforme dans sa fenêtre cachée et lit les cartes.
const searchSeq = {};
function searchOn(key, query) {
  const s = availability.SEARCH[key];
  const seq = (searchSeq[key] = (searchSeq[key] || 0) + 1);
  const w = searchWindow(key);
  return new Promise((resolve) => {
    let done = false, ready = false, last = -1, ticks = 0, filled = false;
    const finish = (v) => { if (done) return; done = true; clearInterval(poll); clearTimeout(timer); w.webContents.removeListener("did-navigate", onNav); w.webContents.removeListener("did-navigate-in-page", onNav); if (v) diag.record("search", key, v); else diag.note(`Recherche ${key} : pas de réponse`); resolve(v); };
    const onNav = () => { ready = true; };
    w.webContents.on("did-navigate", onNav);
    w.webContents.on("did-navigate-in-page", onNav);
    const read = () => w.isDestroyed() ? null : w.webContents.executeJavaScript(availability.EXTRACT).catch(() => null);
    const timer = setTimeout(async () => finish(ready ? await read() : null), 8000);
    const poll = setInterval(async () => {
      if (searchSeq[key] !== seq) return finish(null); // une recherche plus récente a pris la fenêtre
      if (!ready) return;
      const page = await read(); if (!page || done) return;
      let p = ""; try { p = new URL(page.url).pathname; } catch {}
      if (s.loggedOut && s.loggedOut.test(p)) return finish(page);
      const n = page.cards.filter((c) => s.link.test(c.path)).length;
      if (n > 0 && n === last) return finish(page); // résultats stables
      if (!n && !filled && ++ticks >= 8) { filled = true; w.webContents.executeJavaScript(availability.FILL(query)).catch(() => {}); }
      last = n;
    }, 350);
    w.loadURL(s.url(query)).catch(() => {});
  });
}
ipcMain.on("salon:open", (_e, url) => openLink(String(url || "")));

/* ---------- Nouveautés (nouvelle saison, nouvel épisode) ---------- */
const notesFile = () => path.join(app.getPath("userData"), "nouveautes.json");
let notes = null;
function getNotes() { if (!notes) { try { notes = JSON.parse(fs.readFileSync(notesFile(), "utf8")) || []; } catch { notes = []; } } return notes; }
let notifUnread = [];
const notifState = () => ({ notes: getNotes(), unreadIds: notifUnread, upcoming: getUpcoming() });
function saveNotes() { try { fs.writeFileSync(notesFile(), JSON.stringify(notes)); } catch {} sendState(); if (notifView) notifView.webContents.send("state", notifState()); }
// Prochaines sorties en France (envoyées par la page Salon), en tête du menu de la cloche
const upcomingFile = () => path.join(app.getPath("userData"), "a-venir.json");
let upcoming = null;
function getUpcoming() {
  if (!upcoming) { try { upcoming = JSON.parse(fs.readFileSync(upcomingFile(), "utf8")) || []; } catch { upcoming = []; } }
  const now = Date.now();
  return upcoming.filter((u) => u.at >= now - 864e5);
}
ipcMain.on("salon:upcoming", (_e, list) => {
  upcoming = (Array.isArray(list) ? list : []).slice(0, 30).map((u) => ({
    itemId: String(u.itemId || ""), title: String(u.title || "").slice(0, 120), what: String(u.what || "").slice(0, 80),
    platform: String(u.platform || "").slice(0, 40), at: Number(u.at) || 0, probable: !!u.probable,
    img: typeof u.img === "string" && /^https:\/\//.test(u.img) ? u.img : null,
  })).filter((u) => u.at);
  try { fs.writeFileSync(upcomingFile(), JSON.stringify(upcoming)); } catch {}
  if (notifView) notifView.webContents.send("state", notifState());
});
ipcMain.handle("salon:episodes", async (_e, item, fresh) => {
  try { const r = await catalog.episodes(item || {}, { fresh: !!fresh }); return r ? { ok: true, ...r } : { ok: false, code: "not_found" }; } catch (e) { return fail(e); }
});
ipcMain.on("salon:notify", (_e, list) => {
  const cur = getNotes();
  for (const n of Array.isArray(list) ? list : []) {
    if (!n || !n.id || cur.some((x) => x.id === n.id)) continue;
    const img = typeof n.img === "string" && /^https:\/\//.test(n.img) ? n.img : null;
    cur.unshift({ id: String(n.id), itemId: String(n.itemId || ""), title: String(n.title || "").slice(0, 120), message: String(n.message || "").slice(0, 300), kind: n.kind === "season" ? "season" : n.kind === "date" ? "date" : "episode", img, at: Number(n.at) || Date.now(), read: false });
  }
  notes = cur.sort((a, b) => b.at - a.at).slice(0, 40);
  saveNotes();
});
// Menu déroulant : petite vue au premier plan, sous la cloche.
let notifView = null;
const NOTIF_W = 400, NOTIF_H = 480;
function closeNotifs() {
  if (!notifView) return;
  try { win.contentView.removeChildView(notifView); } catch {}
  notifView.webContents.close();
  notifView = null;
  sendState();
}
function openNotifs(anchorRight) {
  if (notifView) return closeNotifs();
  notifView = new WebContentsView({ webPreferences: { preload: path.join(__dirname, "preload-shell.js"), contextIsolation: true, sandbox: true, transparent: true } });
  notifView.setBackgroundColor("#00000000");
  const [w] = win.getContentSize();
  const x = Math.max(8, Math.min(w - NOTIF_W - 8, Math.round(anchorRight) - NOTIF_W));
  notifView.setBounds({ x, y: BAR_H - 6, width: NOTIF_W, height: NOTIF_H });
  win.contentView.addChildView(notifView);
  notifView.webContents.loadFile(path.join(__dirname, "notifs.html"));
  notifUnread = getNotes().filter((n) => !n.read).map((n) => n.id);
  notifView.webContents.on("did-finish-load", () => { notifView && notifView.webContents.send("state", notifState()); notifView && notifView.webContents.focus(); });
  notifView.webContents.on("blur", () => setTimeout(() => { if (notifView && !notifView.webContents.isFocused()) closeNotifs(); }, 150));
  // Ouvrir le menu marque tout comme lu
  getNotes().forEach((n) => { n.read = true; });
  saveNotes();
}
ipcMain.on("notifs:toggle", (_e, anchorRight) => openNotifs(Number(anchorRight) || 0));
ipcMain.on("notifs:close", closeNotifs);
ipcMain.on("notifs:clear", () => { notes = []; saveNotes(); });
ipcMain.on("notifs:check", () => sendToSalon("salon:check-news"));
ipcMain.on("notifs:open", (_e, itemId) => { closeNotifs(); showTab("salon"); sendToSalon("salon:open-fiche", String(itemId || "")); });

/* ---------- Continuer la lecture : ce qui joue dans les onglets ---------- */
// Toutes les 10 s, Salon regarde si un épisode ou un film joue dans l'onglet et
// transmet titre, épisode, image et position à la page Salon.
function watchPlayback(key, wc) {
  let last = null;
  const check = async () => {
    if (wc.isDestroyed()) return clearInterval(timer);
    const raw = await wc.executeJavaScript(playback.PLAYING).catch(() => null);
    if (raw) diag.record("playing", key, raw);
    const info = playback.interpretPlaying(key, raw);
    if (!info) return;
    const sig = `${info.title}|${info.season}|${info.episode}`;
    if (last && last.sig === sig && Math.abs(last.pos - info.pos) < 5) return; // rien de neuf (pause)
    last = { sig, pos: info.pos };
    if (!info.art) info.art = await titleArt(key, info.url);
    sendToSalon("salon:playing", info);
  };
  const timer = setInterval(check, 10000);
  wc.on("did-start-navigation", (_e, _url, inPage, isMain) => { if (isMain && !inPage) check(); }); // position finale avant de quitter
}
// Pas d'image fournie par le lecteur : celle de la fiche du titre sur la plateforme (og:image),
// lue avec ta session (une fois par titre). Jamais de fond flou à la place.
const artCache = new Map();
function titleArt(key, url) {
  const page = url && playback.artPage(key, url);
  if (!page || !SERVICES[key]) return Promise.resolve(null);
  try { if (!SERVICES[key].hosts.test(new URL(page).hostname)) return Promise.resolve(null); } catch { return Promise.resolve(null); }
  if (artCache.has(page)) return artCache.get(page);
  const p = (async () => {
    try {
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 8000);
      const r = await prepareSession(key).fetch(page, { signal: ctl.signal }); clearTimeout(t);
      return r.ok ? playback.ogImage(await r.text()) : null;
    } catch { return null; }
  })();
  artCache.set(page, p);
  return p;
}
function sendToSalon(channel, data) {
  const v = views.salon;
  if (v && !v.webContents.isDestroyed()) v.webContents.send(channel, data);
}

/* ---------- Continuer la lecture : rangées « Reprendre » des plateformes ---------- */
// Ouvre en arrière-plan l'accueil de chaque plateforme connectée et lit sa rangée
// « Reprendre / Continuer à regarder » (ce que tu as commencé sur la télé, le téléphone…).
function readContinueRow(key) {
  return new Promise((resolve) => {
    const w = new BrowserWindow({ show: false, width: 1400, height: 1000, webPreferences: { session: prepareSession(key), contextIsolation: true, sandbox: true, backgroundThrottling: false, preload: path.join(__dirname, "preload-platform.js") } });
    w.webContents.setAudioMuted(true);
    let done = false, last = -1, stable = 0, scrolled = 0;
    const finish = (v) => { if (done) return; done = true; clearInterval(poll); clearTimeout(timer); if (!w.isDestroyed()) w.destroy(); if (v) diag.record("continue", key, v); else diag.note(`Reprendre ${key} : pas de réponse`); resolve(v); };
    const read = () => w.isDestroyed() ? null : w.webContents.executeJavaScript(playback.CONTINUE_ROW).catch(() => null);
    const timer = setTimeout(async () => finish(await read()), 20000);
    const poll = setInterval(async () => {
      const r = await read(); if (!r) return;
      if (r.profileGate) return finish(r);
      let p = ""; try { p = new URL(r.url).pathname; } catch {}
      if (/\/login|\/identity\//.test(p)) return finish({ ...r, loggedOut: true });
      const n = r.items.length;
      if (n > 0 && n === last) { if (++stable >= 2) return finish(r); } else stable = 0;
      // La rangée est souvent plus bas : on fait défiler pour la charger
      if (!n && scrolled < 6) { scrolled++; w.webContents.executeJavaScript("window.scrollBy(0, 900)").catch(() => {}); }
      last = n;
    }, 1000);
    w.loadURL(playback.HOME[key]).catch(() => {});
  });
}
// Historique de visionnage : ce que tu as vu, même fini depuis longtemps (CANAL+), pour que la
// cloche te prévienne des nouvelles saisons. Pages « Mes vidéos / Historique », lues avec ta session.
function scanHistoryPage(key, url) {
  return new Promise((resolve) => {
    const w = new BrowserWindow({ show: false, width: 1400, height: 1000, webPreferences: { session: prepareSession(key), contextIsolation: true, sandbox: true, backgroundThrottling: false, preload: path.join(__dirname, "preload-platform.js") } });
    w.webContents.setAudioMuted(true);
    let done = false, last = -1, stable = 0, scrolls = 0;
    const read = () => w.isDestroyed() ? null : w.webContents.executeJavaScript(playback.HISTORY_SCAN).catch(() => null);
    const finish = (v) => { if (done) return; done = true; clearInterval(poll); clearTimeout(timer); if (!w.isDestroyed()) w.destroy(); resolve(v); };
    const timer = setTimeout(async () => finish(await read()), 25000);
    const poll = setInterval(async () => {
      const r = await read(); if (!r) return;
      const n = r.cards.length + r.nav.length;
      // Faire défiler jusqu'en bas : les vignettes se chargent au fur et à mesure
      if (scrolls < 40) { scrolls++; w.webContents.executeJavaScript(`window.scrollBy(0, 1400); ${playback.HISTORY_MORE}`).catch(() => {}); }
      if (n === last) { if (++stable >= 3) finish(r); } else stable = 0;
      last = n;
    }, 900);
    w.loadURL(url).catch(() => {});
  });
}
const historyFile = () => path.join(app.getPath("userData"), "historique.json");
let historyJob = null;
function readHistory(fresh) {
  if (historyJob) return historyJob;
  historyJob = (async () => {
    if (!fresh) { try { const c = JSON.parse(fs.readFileSync(historyFile(), "utf8")); if (Date.now() - c.at < 20 * 3600e3) return c; } catch {} }
    const acc = accountsSnapshot(), items = [], pages = [];
    // Les plateformes en parallèle ; leurs pages l'une après l'autre (pas de rafale chez elles)
    await Promise.all(Object.keys(playback.HISTORY_START).filter((key) => acc[key] !== "disconnected").map(async (key) => {
      const queue = [...playback.HISTORY_START[key]], seen = new Set();
      while (queue.length && seen.size < 6) {
        const url = queue.shift(); if (seen.has(url)) continue; seen.add(url);
        const r = await scanHistoryPage(key, url);
        if (!r) { pages.push({ key, url, rien: true }); continue; }
        pages.push({ key, url: r.url, h1: r.h1, page: r.whole, rangees: r.sections, vignettes: r.cards.length, liens: r.nav.length + r.more.length, exemples: r.cards.slice(0, 12).map((c) => c.label) });
        items.push(...playback.interpretRow(key, { items: r.cards }).map((x) => ({ ...x, history: true })));
        if (r.full && r.cards.length) break; // la vraie page d'historique est lue : inutile d'aller plus loin
        for (const u of [...r.more, ...r.nav]) if (!seen.has(u) && SERVICES[key].hosts.test(new URL(u).hostname)) queue.push(u);
      }
    }));
    // Un titre vu sur plusieurs plateformes ou plusieurs fois : on garde le plus avancé
    const later = (a, b) => (a.season || 0) > (b.season || 0) || ((a.season || 0) === (b.season || 0) && (a.episode || 0) > (b.episode || 0));
    const uniq = new Map();
    for (const x of items) { const k = x.title.toLowerCase(), o = uniq.get(k); if (!o || later(x, o)) uniq.set(k, x); }
    const list = [...uniq.values()];
    const res = { ok: true, at: Date.now(), items: list, pages };
    diag.record("historique", "plateformes", { pages, titres: list.map((x) => `${x.platform} : ${x.title}${x.season ? ` S${x.season}${x.episode ? "E" + x.episode : ""}` : ""}`) });
    try { fs.writeFileSync(historyFile(), JSON.stringify(res)); } catch {}
    return res;
  })().catch((e) => ({ ok: false, items: [], error: String(e && e.message || e) })).finally(() => { historyJob = null; });
  return historyJob;
}
ipcMain.handle("salon:history", (_e, fresh) => readHistory(!!fresh));
let importing = null;
ipcMain.handle("salon:import", () => {
  if (importing) return importing;
  importing = (async () => {
    const acc = accountsSnapshot();
    const keys = Object.keys(playback.HOME).filter((k) => acc[k] !== "disconnected");
    if (!keys.length) return { ok: true, items: [], notes: [], none: true, at: Date.now() };
    const rows = await Promise.all(keys.map((k) => readContinueRow(k)));
    const items = [], notes = [];
    keys.forEach((k, i) => {
      const r = rows[i];
      if (!r) notes.push({ key: k, name: SERVICES[k].name, reason: "pas de réponse" });
      else if (r.profileGate) notes.push({ key: k, name: SERVICES[k].name, reason: "choisis ton profil dans l’onglet " + SERVICES[k].name });
      else if (r.loggedOut) notes.push({ key: k, name: SERVICES[k].name, reason: "pas connecté" });
      else if (!r.items.length) notes.push({ key: k, name: SERVICES[k].name, reason: "rangée « Reprendre » introuvable" });
      else items.push(...playback.interpretRow(k, r));
    });
    await Promise.all(items.filter((x) => !x.art).map(async (x) => { x.art = await titleArt(x.platform, x.url); }));
    return { ok: true, items, notes, at: Date.now() };
  })().finally(() => { importing = null; });
  return importing;
});

/* ---------- Touches multimédia, manette et mode canapé ---------- */
// La vidéo visée : celle de la plateforme qui a joué en dernier (ou l'onglet ouvert).
let mediaKey = null, mediaKeysOn = false, mediaOffTimer = null;
const MEDIA_KEYS = ["MediaPlayPause", "MediaNextTrack", "MediaPreviousTrack", "MediaStop"];
function mediaTarget() {
  const k = mediaKey && views[mediaKey] ? mediaKey : SERVICES[active] && views[active] ? active : null;
  return k ? { key: k, wc: views[k].webContents } : null;
}
// Lecture/pause directement sur la vidéo ; avance et recul avec les flèches du lecteur
// de la plateforme (± 10 s sur Netflix, Disney+ et Prime Video).
const TOGGLE = `(() => { const v = [...document.querySelectorAll("video")].filter((x) => x.readyState > 0)
  .sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0];
  if (!v) return null; if (v.paused) v.play().catch(() => {}); else v.pause(); return !v.paused; })()`;
const PAUSE = `(() => { for (const v of document.querySelectorAll("video")) v.pause(); return true; })()`;
function pressKey(wc, keyCode) {
  wc.sendInputEvent({ type: "keyDown", keyCode });
  wc.sendInputEvent({ type: "keyUp", keyCode });
}
function mediaCommand(cmd) {
  const t = mediaTarget(); if (!t || t.wc.isDestroyed()) return false;
  if (cmd === "toggle") t.wc.executeJavaScript(TOGGLE).catch(() => {});
  else if (cmd === "stop") t.wc.executeJavaScript(PAUSE).catch(() => {});
  else if (cmd === "forward") pressKey(t.wc, "Right");
  else if (cmd === "back") pressKey(t.wc, "Left");
  return true;
}
// Les touches ne sont prises à Windows que pendant qu'une vidéo joue dans Salon (et 30 min
// après la pause), pour laisser Spotify & co. les utiliser le reste du temps.
function mediaKeys(on) {
  clearTimeout(mediaOffTimer);
  if (on === mediaKeysOn) return;
  mediaKeysOn = on;
  const map = { MediaPlayPause: "toggle", MediaNextTrack: "forward", MediaPreviousTrack: "back", MediaStop: "stop" };
  for (const k of MEDIA_KEYS) {
    try { if (on) globalShortcut.register(k, () => mediaCommand(map[k])); else globalShortcut.unregister(k); } catch {}
  }
}
// Plein écran automatique au lancement d'un film ou d'un épisode (toutes les plateformes) :
// une vidéo de plus de 5 min (pas une bande-annonce d'accueil), en lecture et affichée en grand.
// Une fois par vidéo : si tu sors du plein écran (Échap), Salon n'y revient pas.
const FULL_CHECK = `(() => {
  if (document.fullscreenElement) return "deja";
  const v = [...document.querySelectorAll("video")].find((x) => !x.paused && x.readyState > 1);
  if (!v) return null;
  const r = v.getBoundingClientRect();
  if (r.width * r.height < innerWidth * innerHeight * 0.5) return null;
  if (!(v.duration > 300)) return null;
  return location.pathname;
})()`;
const fullDone = {}; // clé → adresse de la vidéo déjà passée en plein écran
function autoFullscreen(key, wc, tries = 0) {
  if (!getPrefs().autoFull || floating[key] || wc.isDestroyed() || key !== active) return;
  wc.executeJavaScript(FULL_CHECK).then((r) => {
    if (r === "deja") return;
    if (!r) { if (tries < 6) setTimeout(() => autoFullscreen(key, wc, tries + 1), 2000); return; }
    if (fullDone[key] === r) return;
    fullDone[key] = r;
    // Demande faite « comme un clic » (geste utilisateur), sinon le navigateur la refuse
    wc.executeJavaScript("document.documentElement.requestFullscreen().then(() => true, () => false)", true)
      .then((ok) => diag.note(`${key} : plein écran automatique ${ok ? "" : "refusé"}`)).catch(() => {});
  }).catch(() => {});
}
function watchMedia(key, wc) {
  wc.on("media-started-playing", () => { mediaKey = key; mediaKeys(true); installPlayer(wc); setTimeout(() => autoFullscreen(key, wc), 1500); });
  wc.on("media-paused", () => { if (mediaKey === key) { clearTimeout(mediaOffTimer); mediaOffTimer = setTimeout(() => mediaKeys(false), 30 * 60e3); } });
  wc.on("destroyed", () => { if (mediaKey === key) { mediaKey = null; mediaKeys(false); } });
}
app.on("will-quit", () => { try { globalShortcut.unregisterAll(); } catch {} });

// Onglets visibles dans la barre (plateformes cochées dans « Mes abonnements »)
const visibleTabs = () => ["salon", "leaving", ...TABS.slice(1)].filter((k) => k === "salon" || k === "leaving" || subscribed(k) || k === active);
function cycleTab(dir) {
  const list = visibleTabs(), i = Math.max(0, list.indexOf(active));
  showTab(list[(i + dir + list.length) % list.length]);
}
// Manette (Xbox ou autre) dans les onglets des plateformes
ipcMain.on("pad", (e, btn) => {
  const key = Object.keys(views).find((k) => views[k].webContents === e.sender);
  if (!key || (key !== active && !floating[key])) return; // seulement l'onglet affiché
  if (btn === "a") { mediaKey = key; mediaCommand("toggle"); }
  else if (btn === "left") { mediaKey = key; mediaCommand("back"); }
  else if (btn === "right") { mediaKey = key; mediaCommand("forward"); }
  else if (btn === "b") showTab("salon");
  else if (btn === "lb") cycleTab(-1);
  else if (btn === "rb") cycleTab(1);
  else if (btn === "start") toggleCouch();
});
ipcMain.on("salon:pad", (_e, btn) => {
  if (btn === "lb") cycleTab(-1);
  else if (btn === "rb") cycleTab(1);
  else if (btn === "start") toggleCouch();
});

// Mode canapé : plein écran et page Salon agrandie, pour un PC branché sur la télé.
let couch = false;
function setCouch(on) {
  couch = !!on;
  if (win && win.isFullScreen() !== couch) win.setFullScreen(couch);
  const s = views.salon;
  if (s && !s.webContents.isDestroyed()) { s.webContents.setZoomFactor(couch ? 1.3 : 1); s.webContents.send("salon:couch", couch); }
  sendState();
}
const toggleCouch = () => setCouch(!couch);
ipcMain.on("couch:toggle", () => toggleCouch());
function couchKeys(wc) {
  wc.on("before-input-event", (e, input) => {
    if (input.type !== "keyDown") return;
    if (input.key === "F11") { e.preventDefault(); toggleCouch(); }
  });
}

/* ---------- Mises à jour (GitHub) ---------- */
// Le dépôt est noté dans package.json (salonMaj.depot). Salon regarde la dernière
// version publiée au démarrage puis toutes les heures, la télécharge, vérifie son empreinte
// et propose « Installer et redémarrer ». Seul le dossier de l'appli est remplacé :
// Salon.exe et sa signature castLabs restent tels quels.
const majDir = () => path.join(app.getPath("userData"), "maj");
const tokenFile = () => path.join(app.getPath("userData"), "maj-jeton.bin");
let maj = { state: "idle" }, majJob = null;
function majRepo() {
  try { const r = JSON.parse(fs.readFileSync(path.join(__dirname, "package.json"), "utf8")).salonMaj; return r && update.validRepo(r.depot) ? r.depot : null; } catch { return null; }
}
function majToken() {
  try { const b = fs.readFileSync(tokenFile()); return safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(b) : null; } catch { return null; }
}
async function ghFetch(url, accept) {
  const headers = { Accept: accept || "application/vnd.github+json", "User-Agent": "Salon", "X-GitHub-Api-Version": "2022-11-28" };
  const tok = majToken(); if (tok) headers.Authorization = `Bearer ${tok}`;
  const r = await net.fetch(url, { headers, cache: "no-store" });
  if (!r.ok) { const e = new Error(`GitHub ${r.status}`); e.status = r.status; throw e; }
  return r;
}
function setMaj(next) { maj = { ...next, at: Date.now() }; majBanner(); sendState(); }
function majBanner() {
  const mine = banner && banner.kind === "maj";
  if (maj.state === "ready") banner = { kind: "maj", title: `Salon ${maj.version} est prête.`, text: "Installe-la maintenant : Salon redémarre tout seul en quelques secondes.", actions: ["install"] };
  else if (maj.state === "full") banner = { kind: "maj", title: `Salon ${maj.version} est disponible.`, text: "Cette version se réinstalle en entier : télécharge-la, lance « Installer Salon », puis refais la signature (choix 2).", actions: maj.page ? ["release"] : [] };
  else if (mine) banner = null;
  layout();
}
// Quand tu ramènes Salon à l'écran : nouvelle vérification si la dernière a plus de 30 min
function majOnFocus() { if (!maj.at || Date.now() - maj.at > 30 * 60e3) checkMaj(false); }
function checkMaj(manual) {
  if (majJob) return majJob;
  const repo = majRepo();
  if (!repo) { setMaj({ state: "off" }); return Promise.resolve(); }
  if (manual) setMaj({ state: "checking" });
  majJob = (async () => {
    // Dossier « maj » du dépôt : manifest.json (version, Electron, empreinte) + salon-app.zip
    const get = (name) => majToken()
      ? ghFetch(`https://api.github.com/repos/${repo}/contents/maj/${name}?ref=main`, "application/vnd.github.raw")
      : ghFetch(`https://raw.githubusercontent.com/${repo}/main/maj/${name}?t=${Date.now()}`, "*/*");
    // La fiche de version par l'API (pas de cache de 5 min comme raw.githubusercontent.com), sinon en secours
    const m = await (majToken() ? get("manifest.json")
      : ghFetch(`https://api.github.com/repos/${repo}/contents/maj/manifest.json?ref=main`, "application/vnd.github.raw").catch(() => get("manifest.json"))).then((r) => r.json());
    const r = update.readManifest(m, app.getVersion(), process.versions.electron, `https://github.com/${repo}`);
    if (r.state !== "available") return setMaj(r);
    const ready = path.join(majDir(), `salon-app-${r.version}.zip`);
    const sum = (buf) => crypto.createHash("sha256").update(buf).digest("hex");
    if (!fs.existsSync(ready) || sum(fs.readFileSync(ready)) !== m.sha256) {
      setMaj({ state: "downloading", version: r.version });
      const buf = Buffer.from(await (await get("salon-app.zip")).arrayBuffer());
      if (sum(buf) !== m.sha256) throw new Error("fichier abîmé pendant le téléchargement");
      fs.mkdirSync(majDir(), { recursive: true });
      for (const f of fs.readdirSync(majDir())) if (f !== path.basename(ready)) fs.rmSync(path.join(majDir(), f), { force: true, recursive: true });
      fs.writeFileSync(ready, buf);
    }
    try { fs.writeFileSync(readyFile(), JSON.stringify({ version: r.version, sha256: m.sha256, file: ready })); } catch {}
    setMaj({ state: "ready", version: r.version, notes: r.notes, page: r.page, file: ready });
  })().catch((e) => {
    const why = e.status === 404 ? (majToken() ? "dépôt introuvable ou jeton refusé" : "dépôt introuvable (s'il est privé, ajoute un jeton)") : e.status === 401 || e.status === 403 ? "accès refusé par GitHub (jeton ?)" : String(e.message || e);
    diag.note(`mise à jour : ${why}`);
    setMaj({ state: "error", reason: why });
  }).finally(() => { majJob = null; });
  return majJob;
}
ipcMain.on("maj:check", () => checkMaj(true));
ipcMain.on("maj:release", () => { if (maj.page) shell.openExternal(maj.page); });
ipcMain.handle("maj:token", (_e, tok) => {
  tok = String(tok || "").trim();
  try {
    if (!tok) fs.rmSync(tokenFile(), { force: true });
    else if (/^(github_pat_|ghp_)[A-Za-z0-9_]{20,}$/.test(tok) && safeStorage.isEncryptionAvailable()) fs.writeFileSync(tokenFile(), safeStorage.encryptString(tok));
    else return { ok: false };
  } catch { return { ok: false }; }
  checkMaj(true);
  return { ok: true };
});
// Lance outils\MettreAJour.ps1 (fenêtre cachée) : il attend la fermeture de Salon, remplace l'appli
// par l'archive, puis relance Salon. Lancé directement par Salon, le script était arrêté par Windows en
// même temps que Salon (aucune ligne dans le journal) : on le fait donc démarrer par l'Explorateur
// Windows, via un petit script VBS (fenêtre cachée), qui laisse une marque quand il a démarré.
// Sans marque au bout de 8 s : ancien lancement direct, en dernier recours.
function launchUpdater(file, onFail, onStart) {
  const helper = path.join(path.dirname(process.execPath), "outils", "MettreAJour.ps1");
  if (process.platform !== "win32" || !fs.existsSync(helper)) return onFail("outils\\MettreAJour.ps1 introuvable");
  const { spawn } = require("node:child_process");
  const win32 = process.env.SystemRoot || "C:\\Windows";
  const psPath = path.join(win32, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  const ps = fs.existsSync(psPath) ? psPath : "powershell.exe";
  const args = ["-NoProfile", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File", helper,
    "-Zip", file, "-AppDir", __dirname, "-Exe", process.execPath, "-WaitPid", String(process.pid)];
  const started = () => { if (onStart) onStart(); setTimeout(() => app.quit(), 300); };
  const direct = () => {
    let p;
    try { p = spawn(ps, args, { detached: true, stdio: "ignore", windowsHide: true }); } catch (e) { return onFail(`lancement impossible : ${e.message}`); }
    p.once("error", (e) => onFail(e.message));
    p.once("spawn", () => { p.unref(); started(); });
  };
  try {
    const dir = app.getPath("temp"), vbs = path.join(dir, "salon-mise-a-jour.vbs"), mark = path.join(dir, "salon-mise-a-jour.ok");
    fs.rmSync(mark, { force: true });
    const q = (t) => String(t).replace(/"/g, '""');
    const cmd = [ps, ...args].map((x) => (/[\s"]/.test(x) ? `"${x}"` : x)).join(" ");
    const code = `Set fso = CreateObject("Scripting.FileSystemObject")\r\nfso.CreateTextFile("${q(mark)}", True).Close\r\nCreateObject("WScript.Shell").Run "${q(cmd)}", 0, False\r\n`;
    fs.writeFileSync(vbs, "\ufeff" + code, "utf16le"); // UTF-16 : chemins avec accents
    const e = spawn(path.join(win32, "explorer.exe"), [vbs], { detached: true, stdio: "ignore" });
    e.on("error", () => {});
    e.unref();
    let n = 0;
    const wait = setInterval(() => {
      if (fs.existsSync(mark)) { clearInterval(wait); diag.note("mise à jour : script lancé par l'Explorateur"); return started(); }
      if (++n >= 40) { clearInterval(wait); diag.note("mise à jour : l'Explorateur n'a pas lancé le script, lancement direct"); direct(); }
    }, 200);
  } catch (err) { diag.note(`mise à jour : ${err.message}, lancement direct`); direct(); }
}
ipcMain.on("maj:install", () => {
  if (maj.state !== "ready" || !fs.existsSync(maj.file || "")) return;
  const helper = path.join(path.dirname(process.execPath), "outils", "MettreAJour.ps1");
  if (process.platform !== "win32" || !fs.existsSync(helper)) { if (maj.page) shell.openExternal(maj.page); return; }
  launchUpdater(maj.file, (msg) => { diag.note(`mise à jour : ${msg}`); setMaj({ ...maj, state: "error", reason: "le script de mise à jour n'a pas démarré" }); });
});
// Installation automatique (Comptes → Mises à jour, activée par défaut) : une version téléchargée et
// vérifiée pendant une session s'installe au lancement suivant de Salon, avant l'ouverture de la fenêtre
// (jamais pendant que tu regardes, ni au lancement avec Windows). Renvoie true si l'installation démarre.
const readyFile = () => path.join(majDir(), "pret.json");
function autoInstallAtStart() {
  if (!getPrefs().autoUpdate || AT_LOGIN || process.platform !== "win32") return Promise.resolve(false);
  try {
    const r = JSON.parse(fs.readFileSync(readyFile(), "utf8"));
    if (!r || !update.newer(r.version, app.getVersion()) || !fs.existsSync(r.file)) return Promise.resolve(false);
    if (crypto.createHash("sha256").update(fs.readFileSync(r.file)).digest("hex") !== r.sha256) return Promise.resolve(false);
    fs.rmSync(readyFile(), { force: true }); // une seule tentative : en cas d'échec, Salon démarre normalement
    return new Promise((resolve) => {
      const t = setTimeout(() => resolve(false), 15000);
      launchUpdater(r.file, (msg) => { clearTimeout(t); diag.note(`mise à jour automatique : ${msg}`); resolve(false); }, () => { clearTimeout(t); resolve(true); });
    });
  } catch { return Promise.resolve(false); }
}
const majPublic = () => ({ state: maj.state, version: maj.version || null, reason: maj.reason || null, at: maj.at || null, repo: majRepo(), token: fs.existsSync(tokenFile()), current: app.getVersion() });

/* ---------- Démarrage ---------- */
app.userAgentFallback = chromeUserAgent(app.userAgentFallback, app.getName());

async function start() {
  win = new BrowserWindow({
    width: 1360, height: 860, minWidth: 760, minHeight: 520,
    backgroundColor: "#000000", title: "Salon", autoHideMenuBar: true,
    icon: path.join(__dirname, "icone.ico"),
    show: !AT_LOGIN,
    webPreferences: { preload: path.join(__dirname, "preload-shell.js"), contextIsolation: true, sandbox: true },
  });
  // Salon s'ouvre en plein écran (fenêtre agrandie) ; à l'ouverture de session il se prépare réduit
  // dans la barre des tâches, et s'agrandit la première fois qu'on l'affiche.
  if (AT_LOGIN) { win.minimize(); win.once("restore", () => win.maximize()); } else win.maximize();
  win.loadFile(path.join(__dirname, "shell.html"));
  win.on("resize", () => { layout(); closeNotifs(); });
  win.on("minimize", () => setTimeout(leaveDuringAd, 50));
  win.on("blur", () => setTimeout(leaveDuringAd, 300));
  win.on("focus", () => { win.flashFrame(false); majOnFocus(); });
  win.on("leave-full-screen", () => { fullscreenKey = null; layout(); if (couch) setCouch(false); });
  couchKeys(win.webContents);
  win.webContents.setWindowOpenHandler(({ url }) => { openLink(url); return { action: "deny" }; });
  win.webContents.on("did-finish-load", () => { showTab("salon"); });
  win.on("closed", () => {
    win = null;
    if (trailerWin && !trailerWin.isDestroyed()) trailerWin.destroy();
    for (const e of Object.values(searchWins)) if (!e.w.isDestroyed()) e.w.destroy();
    for (const f of Object.values(floating)) if (!f.mini.isDestroyed()) f.mini.destroy();
  });
}

// Une seule fenêtre Salon : relancer le raccourci ramène la fenêtre existante.
if (!app.requestSingleInstanceLock()) app.quit();
app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); if (!win.isVisible()) win.show(); win.focus(); } });
if (process.platform === "win32") app.setAppUserModelId("Salon");

app.whenReady().then(async () => {
  catalog.setFetch((url, opts) => net.fetch(url, opts)); // réseau de Chromium (proxy du système)
  Object.keys(SERVICES).forEach(prepareSession); // surveille les connexions même onglet fermé
  if (await autoInstallAtStart()) return; // mise à jour prête : installée tout de suite, Salon se relance tout seul
  start();
  setTimeout(() => checkMaj(false), 20000);
  applyAutoStart();
  // Dernière chance prête d'avance : lecture en arrière-plan dès le démarrage (quelques secondes, le temps
  // que l'accueil s'affiche), puis toutes les heures si la dernière lecture a plus de 20 h. Relue aussi tout
  // de suite après une mise à jour de Salon, et si Netflix ou CANAL+ n'avaient rien donné (lecture de plus de 2 h).
  const preloadLeaving = () => {
    try {
      const m = leavingMem || JSON.parse(fs.readFileSync(leavingFile(), "utf8"));
      const age = m ? Date.now() - m.at : Infinity;
      const emptyHome = m && (m.sources || []).some((x) => /accueil/.test(x.via || "") && !x.count);
      if (m && m.v === 4 && m.appV === app.getVersion() && age < 20 * 3600e3 && !(emptyHome && age > 2 * 3600e3)) return;
    } catch {}
    leavingHandler(true);
  };
  setTimeout(preloadLeaving, AT_LOGIN ? 1000 : 4000);
  setInterval(preloadLeaving, 6 * 3600e3);
  setInterval(() => checkMaj(false), 3600e3); // toutes les heures
  if (components) {
    try {
      await components.whenReady();
      drm = { status: "ready", detail: JSON.stringify(components.status()) };
      setTimeout(autoSign, 3000);
    } catch (e) {
      drm = { status: "error", detail: String((e && e.message) || e) };
    }
    sendState();
  }
});
app.on("window-all-closed", () => app.quit());
