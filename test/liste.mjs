// Ma liste éditable + reprise à l'épisode suivant. Usage : node test/liste.mjs [fichier.html]
import { createRequire } from "node:module";
import path from "node:path"; import { fileURLToPath } from "node:url";
const { chromium } = createRequire(import.meta.url)(path.join(process.env.GLOBAL_NODE || "", "playwright"));
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const file = process.argv[2] || path.join(root, "salon/index.html");
const mode = process.argv[3] || "desktop"; // desktop | artifact
let failed = 0;
const check = (n, c, x = "") => { console.log(`${c ? "ok  " : "FAIL"} ${n}${x ? "  " + x : ""}`); if (!c) failed++; };

const b = await chromium.launch();
const ctx = await b.newContext();
await ctx.addInitScript((mode) => {
  window.__opened = [];
  const fiche = (t) => ({ year: "1994", genres: ["Comédie"], creators: ["X"], cast: ["Y"], summary: "Résumé de " + t, original_language: "anglais", page_url: null,
    seasons: [{ number: 1, year: 1994, episodes: [1, 2, 3, 4, 5].map((n) => ({ n, title: n === 4 ? "Celui avec George" : null, minutes: 22 })) }, { number: 2, year: 1995, episodes: [1, 2].map((n) => ({ n, title: null, minutes: 22 })) }] });
  const answer = (prompt) => {
    const q = (prompt.match(/Requête : "([^"]+)"/) || [])[1];
    if (q) return [{ title: q, original_title: q, kind: "serie", year: "2000", summary: "…", availability: [{ platform: "Netflix", type: "abonnement", price_eur: null, note: null, url: "https://www.netflix.com/title/70153404" }] }];
    return fiche((prompt.match(/Titre : "([^"]+)"/) || [])[1]);
  };
  if (mode === "desktop") {
    window.salonDesktop = { hasKey: async () => true, ask: async (p) => ({ ok: true, text: JSON.stringify(answer(p)) }), open: (u) => window.__opened.push(u) };
  } else {
    const sample = async () => ({ text: "" }); sample.json = async (p) => answer(p);
    window.claude = { use: async (n) => (n === "sample" ? sample : null) };
    window.open = (u) => { window.__opened.push(u); return null; };
  }
}, mode);
const p = await ctx.newPage();
const errs = []; p.on("pageerror", (e) => errs.push(e.message));
await p.goto("file://" + file);
const add = async (q) => {
  await p.fill("#q", q); await p.press("#q", "Enter"); await p.waitForSelector(".res h3");
  await p.click(".ractions .btn"); await p.click(".rhead .hbtn");
};
await add("Friends"); await add("Dark"); await add("Lupin");
check("3 titres dans Ma liste", (await p.locator("#mylist .card").count()) === 3);
check("bouton Modifier visible", await p.isVisible("#editBtn"));

// Lancer S1 É3 depuis la fiche
await p.locator("#mylist .card", { hasText: "Friends" }).click();
await p.waitForSelector("#fiche.open .synopsis");
await p.locator("ol.eps li").nth(2).locator("button").click();
await p.click("#pPlay"); await p.waitForTimeout(1700);
check("Lecture S1 É3 → plateforme ouverte", (await p.evaluate(() => window.__opened.length)) === 1);
check("S1 É3 marqué vu au lancement", (await p.textContent("#pSeen")) === "✓ Vu");
await p.click('[data-close="player"]'); await p.click('[data-close="fiche"]');
const meta = () => p.locator("#resume .card .cm").first().textContent();
check("Reprendre propose S1 É4", (await meta()) === "Lancer S1 É4 · vu S1 É3", await meta());

// Clic sur la carte Reprendre → lance directement l'épisode suivant
await p.locator("#resume .card").first().click();
await p.waitForTimeout(200);
check("clic carte → plateforme ouverte directement", (await p.evaluate(() => window.__opened.length)) === 2 && !(await p.evaluate(() => document.getElementById("fiche").classList.contains("open"))));
check("bandeau indique l'épisode lancé", (await p.textContent("#toast")).includes("S1 É4 · Celui avec George sur Netflix"), await p.textContent("#toast"));
check("Reprendre passe à S1 É5", (await meta()) === "Lancer S1 É5 · vu S1 É4", await meta());
await p.locator("#resume .card").first().click(); await p.waitForTimeout(100);
check("fin de saison → saison suivante", (await meta()) === "Lancer S2 É1 · vu S1 É5", await meta());

// Mémoire après rechargement
await p.reload(); await p.waitForSelector("#resume .card");
check("dernier vu gardé après rechargement", (await meta()) === "Lancer S2 É1 · vu S1 É5", await meta());

// Voir la fiche depuis Reprendre ; décocher l'épisode vu
await p.click("#resume .cw .sub"); await p.waitForSelector("#fiche.open");
check("lien « Voir la fiche »", await p.isVisible("#fiche.open"));
await p.selectOption(".eps-head select", "1");
await p.locator("ol.eps li").nth(4).locator("button").click(); // S1 É5
await p.click("#pSeen"); // décoche
await p.click('[data-close="player"]'); await p.click('[data-close="fiche"]');
check("épisode décoché → reprend à S1 É5", (await meta()) === "Lancer S1 É5 · vu S1 É4", await meta());

// Mode Modifier : réordonner
const order = async () => (await p.locator("#mylist .ct").allTextContents()).join(",");
check("ordre initial (récent d'abord)", (await order()) === "Lupin,Dark", await order());
await p.click("#editBtn");
check("mode Modifier : bouton Terminer", (await p.textContent("#editBtn")) === "Terminer");
await p.locator("#mylist .cw").nth(1).getByRole("button", { name: /Avancer/ }).click();
check("Dark avancé en tête", (await order()) === "Dark,Lupin", await order());
await p.reload(); await p.waitForSelector("#mylist .card");
check("ordre gardé après rechargement", (await order()) === "Dark,Lupin", await order());
await p.click("#editBtn");
// Retirer + annuler
await p.locator("#mylist .cw").nth(0).getByRole("button", { name: /Retirer/ }).click();
check("Dark retiré", (await order()) === "Lupin", await order());
await p.locator("#toast").getByText("Annuler").click();
check("Annuler le rétablit à sa place", (await order()) === "Dark,Lupin", await order());
// Marquer vu depuis le mode Modifier
await p.locator("#mylist .cw").nth(1).getByRole("button", { name: /Marquer comme vu/ }).click();
check("Lupin passe dans Déjà vus", (await p.locator("#seen .ct").allTextContents()).join() === "Lupin");
// En mode Modifier, un clic sur une carte Reprendre ouvre la fiche (pas de lancement)
const before = await p.evaluate(() => window.__opened.length);
await p.locator("#resume .card").first().click();
check("mode Modifier : pas de lancement involontaire", (await p.evaluate(() => window.__opened.length)) === before && await p.isVisible("#fiche.open"));
check("aucune erreur JS", errs.length === 0, errs.join(" | "));
await b.close();
console.log(failed ? `\n${failed} échec(s)` : "\nTout est passé.");
process.exit(failed ? 1 : 0);
