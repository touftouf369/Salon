// Test des écrans dans Chromium (Playwright), avec un faux pont vers le
// processus principal. Usage : node test/ui.mjs [dossier-captures]
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
import path from "node:path";
import { fileURLToPath } from "node:url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const shots = process.argv[2] || null;
let failed = 0;
const check = (name, cond, extra = "") => { console.log(`${cond ? "ok  " : "FAIL"} ${name}${extra ? "  " + extra : ""}`); if (!cond) failed++; };

const b = await chromium.launch();

/* ---- Salon ---- */
{
  const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
  const errs = []; p.on("pageerror", (e) => errs.push(e.message));
  await p.addInitScript(() => {
    window.__opened = []; window.__asked = [];
    const search = [{ title: "Friends", original_title: "Friends", kind: "serie", year: "1994", summary: "Six amis à New York.", availability: [{ platform: "Netflix", type: "abonnement", price_eur: null, note: null, url: "https://www.netflix.com/title/70153404" }, { platform: "Prime Video", type: "achat", price_eur: 19.99, note: null, url: null }] }];
    const fiche = { year: "1994–2004", genres: ["Comédie"], creators: ["David Crane", "Marta Kauffman"], cast: ["Jennifer Aniston"], summary: "Six amis.", original_language: "anglais", page_url: null, seasons: [{ number: 1, year: 1994, episodes: [{ n: 1, title: "Celui qui déménage", minutes: 22 }, { n: 2, title: null, minutes: 22 }] }] };
    window.salonDesktop = {
      hasKey: async () => true,
      ask: async (prompt) => { window.__asked.push(prompt); await new Promise((r) => setTimeout(r, 50));
        return { ok: true, text: prompt.includes("moteur de recherche") ? "```json\n" + JSON.stringify(search) + "\n```" : "Voici : " + JSON.stringify(fiche) }; },
      open: (url) => window.__opened.push(url),
    };
  });
  await p.goto("file://" + root + "/salon/index.html");
  await p.fill("#q", "Friends"); await p.press("#q", "Enter");
  await p.waitForSelector(".res h3");
  check("recherche via la clé API", (await p.textContent(".res h3")) === "Friends");
  check("lien direct Netflix dans les résultats", (await p.getAttribute(".res a.go", "href")) === "https://www.netflix.com/title/70153404");
  if (shots) await p.screenshot({ path: path.join(shots, "salon-recherche.png") });
  await p.click(".ractions .btn"); // Ajouter à ma liste
  await p.click(".ractions .btn"); // Voir la fiche
  await p.waitForSelector("#fiche.open .synopsis");
  check("fiche remplie (JSON entouré de texte accepté)", (await p.textContent(".synopsis")) === "Six amis.");
  check("épisodes affichés", (await p.locator("ol.eps li").count()) === 2);
  await p.click("#fTrailer");
  check("bande-annonce → onglet YouTube", (await p.evaluate(() => window.__opened.at(-1))) === "https://www.youtube.com/results?search_query=Friends%20bande%20annonce%20VF");
  check("pas de lecteur de fichier dans l'appli", !(await p.evaluate(() => document.getElementById("trailer").classList.contains("open"))));
  await p.click("#fPlay"); await p.click("#pPlay");
  check("message d'ouverture", (await p.textContent("#pLaunch")) === "Ouverture de Netflix…");
  await p.waitForTimeout(2400);
  check("lecture → onglet Netflix sur la page du titre", (await p.evaluate(() => window.__opened.at(-1))) === "https://www.netflix.com/title/70153404");
  check("lecteur Salon remis au repos", !(await p.evaluate(() => document.getElementById("frame").classList.contains("launching"))));
  check("aucune erreur JS (Salon)", errs.length === 0, errs.join(" | "));
  await p.close();
}
/* ---- Salon sans clé ---- */
{
  const p = await b.newPage();
  await p.addInitScript(() => { window.salonDesktop = { hasKey: async () => false, ask: async () => ({ ok: false, code: "not_granted" }), open: () => {} }; });
  await p.goto("file://" + root + "/salon/index.html");
  await p.fill("#q", "Friends"); await p.press("#q", "Enter");
  await p.waitForTimeout(300);
  check("sans clé : renvoie vers Comptes", (await p.textContent("#results")).includes("ajoute-la dans Comptes"));
  await p.close();
}
/* ---- Barre et Comptes ---- */
{
  const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
  const errs = []; p.on("pageerror", (e) => errs.push(e.message));
  await p.addInitScript(() => {
    window.__calls = []; let cb;
    const st = { active: "salon", loaded: ["salon"], nav: { canGoBack: false, canGoForward: false, url: "", title: "Salon" }, accounts: { netflix: "connected", disney: "unknown", prime: "disconnected", canal: "disconnected", youtube: "disconnected" }, hasKey: false, drm: { status: "ready" } };
    window.__push = (patch) => { Object.assign(st, patch); cb && cb(JSON.parse(JSON.stringify(st))); };
    window.salonShell = {
      services: async () => ({ netflix: { name: "Netflix", color: "#E50914" }, disney: { name: "Disney+", color: "#3D6BFF" }, prime: { name: "Prime Video", color: "#1FB6E8" }, canal: { name: "myCANAL", color: "#D9D9DD" }, youtube: { name: "YouTube", color: "#FF3B30" } }),
      show: (k) => { window.__calls.push(["show", k]); window.__push({ active: k }); },
      nav: (w) => window.__calls.push(["nav", w]),
      refresh: () => window.__push({}),
      connect: (k) => window.__calls.push(["connect", k]),
      disconnect: async (k) => { window.__calls.push(["disconnect", k]); window.__push({ accounts: { ...st.accounts, [k]: "disconnected" } }); return true; },
      setKey: async (k) => k === "sk-ant-api03-goodgoodgoodgoodgoodgood" ? (window.__push({ hasKey: true }), { ok: true }) : k.startsWith("sk-ant-") ? { ok: false, code: "bad_key" } : { ok: false, code: "format" },
      clearKey: async () => { window.__push({ hasKey: false }); return { ok: true }; },
      onState: (fn) => { cb = fn; },
    };
  });
  await p.goto("file://" + root + "/shell.html");
  await p.waitForSelector(".tab");
  check("6 onglets", (await p.locator(".tab").count()) === 6);
  check("pastille verte sur Netflix connecté", (await p.locator('.tab[data-k="netflix"] .st.connected').count()) === 1);
  await p.click('.tab[data-k="disney"]');
  check("clic onglet → affiche Disney+", JSON.stringify(await p.evaluate(() => window.__calls.at(-1))) === '["show","disney"]');
  await p.click("#accBtn");
  check("panneau Comptes visible", await p.isVisible("#accounts"));
  const rows = await p.locator(".svc").allTextContents();
  check("états des comptes", rows[0].includes("Connecté") && rows[1].includes("À vérifier") && rows[2].includes("Non connecté"), rows.join(" / "));
  if (shots) await p.screenshot({ path: path.join(shots, "comptes.png") });
  await p.locator(".svc").nth(2).getByText("Se connecter").click();
  check("Se connecter → page de connexion Prime Video", JSON.stringify(await p.evaluate(() => window.__calls.at(-1))) === '["connect","prime"]');
  await p.locator(".svc").nth(0).getByText("Se déconnecter").click();
  await p.waitForTimeout(50);
  check("Se déconnecter Netflix", (await p.locator(".svc").nth(0).textContent()).includes("Non connecté"));
  await p.fill("#keyInput", "abc"); await p.click("#keyForm button");
  await p.waitForTimeout(50);
  check("clé au mauvais format refusée", (await p.textContent("#keyMsg")).includes("commence par sk-ant-"));
  await p.fill("#keyInput", "sk-ant-api03-badbadbadbadbadbadbadbad"); await p.click("#keyForm button"); await p.waitForTimeout(50);
  check("clé refusée par Anthropic", (await p.textContent("#keyMsg")).includes("refuse cette clé"));
  await p.fill("#keyInput", "sk-ant-api03-goodgoodgoodgoodgoodgood"); await p.click("#keyForm button"); await p.waitForTimeout(50);
  check("clé acceptée", (await p.textContent("#keyMsg")).includes("Clé enregistrée") && await p.isVisible("#keyClear"));
  check("aucune erreur JS (barre)", errs.length === 0, errs.join(" | "));
  await p.close();
}
await b.close();
console.log(failed ? `\n${failed} échec(s)` : "\nTout est passé.");
process.exit(failed ? 1 : 0);
