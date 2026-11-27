// Onglets des plateformes : Salon se présente comme Google Chrome (même moteur).
// Prime Video refuse les navigateurs qui ne s'annoncent pas « Google Chrome »
// (erreur 7132), alors qu'Electron s'annonce seulement « Chromium ».
const { contextBridge, ipcRenderer } = require("electron");
const major = (process.versions.chrome || "").split(".")[0];
const full = process.versions.chrome || major;
const brands = [{ brand: "Chromium", version: major }, { brand: "Google Chrome", version: major }, { brand: "Not:A-Brand", version: "24" }];
const fullList = [{ brand: "Chromium", version: full }, { brand: "Google Chrome", version: full }, { brand: "Not:A-Brand", version: "24.0.0.0" }];
const patch = (brands, fullList) => {
  const uad = navigator.userAgentData;
  if (!uad) return;
  const proto = Object.getPrototypeOf(uad);
  const copy = (l) => l.map((b) => ({ brand: b.brand, version: b.version }));
  const high = proto.getHighEntropyValues;
  const json = proto.toJSON;
  Object.defineProperty(proto, "brands", { get: () => copy(brands), configurable: true });
  proto.getHighEntropyValues = function (hints) {
    return high.call(this, hints).then((v) => Object.assign({}, v, { brands: copy(brands) }, Array.isArray(hints) && hints.includes("fullVersionList") ? { fullVersionList: copy(fullList) } : {}));
  };
  proto.toJSON = function () { return Object.assign({}, json ? json.call(this) : {}, { brands: copy(brands) }); };
};
try {
  if (contextBridge.executeInMainWorld) contextBridge.executeInMainWorld({ func: patch, args: [brands, fullList] });
} catch {}

// Manette (Xbox ou autre) : A lecture/pause, ← → recul/avance de 10 s, B retour à Ma liste,
// LB/RB onglet précédent/suivant, Start mode canapé. Rien n'est envoyé si aucune manette.
const PAD = { 0: "a", 1: "b", 4: "lb", 5: "rb", 9: "start", 14: "left", 15: "right" };
let padTimer = null;
const padDown = {};
function pollPad() {
  if (document.visibilityState !== "visible") return;
  for (const gp of navigator.getGamepads ? navigator.getGamepads() : []) {
    if (!gp) continue;
    const pressed = {};
    for (const [i, name] of Object.entries(PAD)) if (gp.buttons[i] && gp.buttons[i].pressed) pressed[name] = true;
    const x = gp.axes[0] || 0;
    if (x < -0.6) pressed.left = true;
    if (x > 0.6) pressed.right = true;
    for (const name of new Set(Object.values(PAD))) {
      const id = gp.index + ":" + name;
      if (pressed[name] && !padDown[id]) ipcRenderer.send("pad", name);
      padDown[id] = !!pressed[name];
    }
  }
}
window.addEventListener("gamepadconnected", () => { if (!padTimer) padTimer = setInterval(pollPad, 60); });
window.addEventListener("gamepaddisconnected", () => {
  if (![...(navigator.getGamepads ? navigator.getGamepads() : [])].some(Boolean)) { clearInterval(padTimer); padTimer = null; }
});
