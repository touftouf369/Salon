const test = require("node:test");
const assert = require("node:assert");
const { route, loginState, chromeUserAgent } = require("../services");

test("liens des plateformes → leur onglet ; YouTube → fenêtre bande-annonce", () => {
  assert.deepStrictEqual(route("https://www.netflix.com/title/70153404"), { action: "tab", service: "netflix", url: "https://www.netflix.com/title/70153404" });
  assert.strictEqual(route("https://www.netflix.com/search?q=Friends").service, "netflix");
  assert.strictEqual(route("https://www.disneyplus.com/fr-fr/home").service, "disney");
  assert.strictEqual(route("https://www.primevideo.com/detail/0ABC").service, "prime");
  assert.strictEqual(route("https://www.amazon.fr/gp/video/detail/B0").service, "prime");
  assert.strictEqual(route("https://www.canalplus.com/").service, "canal");
  assert.deepStrictEqual(route("https://www.youtube.com/results?search_query=Friends+bande+annonce+VF"), { action: "trailer", url: "https://www.youtube.com/results?search_query=Friends+bande+annonce+VF" });
  assert.deepStrictEqual(route("https://youtu.be/hDNNmeeJs1Q"), { action: "trailer", url: "https://www.youtube.com/watch?v=hDNNmeeJs1Q" });
});
test("autres sites → navigateur, adresses douteuses ignorées", () => {
  assert.deepStrictEqual(route("https://www.justwatch.com/fr/recherche?q=x"), { action: "external", url: "https://www.justwatch.com/fr/recherche?q=x" });
  assert.deepStrictEqual(route("javascript:alert(1)"), { action: "ignore" });
  assert.deepStrictEqual(route("file:///etc/passwd"), { action: "ignore" });
  assert.deepStrictEqual(route("pas une url"), { action: "ignore" });
  assert.strictEqual(route("https://netflix.com.evil.example/").action, "external");
  assert.strictEqual(route("https://evilnetflix.com/").action, "external");
});
test("état de connexion d'après les cookies", () => {
  const future = Date.now() / 1000 + 3600, past = Date.now() / 1000 - 10;
  assert.strictEqual(loginState("netflix", [{ domain: ".netflix.com", name: "NetflixId", value: "v", expirationDate: future }]), "unknown");
  assert.strictEqual(loginState("netflix", [{ domain: ".netflix.com", name: "nfvdid", value: "v" }]), "unknown");
  assert.strictEqual(loginState("netflix", []), "disconnected");
  assert.strictEqual(loginState("netflix", [{ domain: ".evil.com", name: "NetflixId", value: "v" }]), "disconnected");
  assert.strictEqual(loginState("prime", [{ domain: ".amazon.fr", name: "at-acbfr", value: "v" }]), "connected");
  assert.strictEqual(loginState("disney", []), "disconnected");
  assert.strictEqual(loginState("disney", [{ domain: ".disneyplus.com", name: "x", value: "v" }]), "unknown");
});
test("agent utilisateur sans Electron ni nom de l'app", () => {
  const ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) salon-desktop/1.0.0 Chrome/140.0.7339.0 Electron/45.3.2 Safari/537.36";
  assert.strictEqual(chromeUserAgent(ua, "salon-desktop"), "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.7339.0 Safari/537.36");
  assert.strictEqual(chromeUserAgent(ua.replace("salon-desktop", "Salon"), "Salon"), "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.7339.0 Safari/537.36");
});
test("Netflix : connexion déduite de la page témoin, pas du cookie NetflixId", () => {
  const { probeState } = require("../services");
  assert.strictEqual(loginState("netflix", [{ domain: ".netflix.com", name: "NetflixId", value: "v" }]), "unknown");
  assert.strictEqual(probeState("netflix", { redirect: "https://www.netflix.com/login?nextpage=https%3A%2F%2Fwww.netflix.com%2Fbrowse" }), "disconnected");
  assert.strictEqual(probeState("netflix", { redirect: "/fr/" }), "disconnected");
  assert.strictEqual(probeState("netflix", { redirect: "https://www.netflix.com/browse?profile=1" }), "connected");
  assert.strictEqual(probeState("netflix", { status: 200 }), "connected");
  assert.strictEqual(probeState("netflix", null), null);
  assert.strictEqual(probeState("prime", { status: 200 }), null);
});

test("Disney+ : état d'après l'adresse", () => {
  const { urlState, SERVICES } = require("../services");
  assert.deepStrictEqual(Object.keys(SERVICES), ["netflix", "disney", "prime", "canal"]);
  assert.strictEqual(urlState("disney", "https://www.disneyplus.com/identity/login/enter-email"), "disconnected");
  assert.strictEqual(urlState("disney", "https://www.disneyplus.com/fr-fr/home"), "connected");
  assert.strictEqual(urlState("disney", "https://www.disneyplus.com/fr-fr/browse/entity-123"), "connected");
  assert.strictEqual(urlState("disney", "https://www.disneyplus.com/fr-fr/"), null);
  assert.strictEqual(urlState("netflix", "https://www.netflix.com/browse"), null);
});

test("erreur Netflix de signature reconnue", () => {
  const { NETFLIX_DRM_ERR } = require("../services");
  assert.ok(NETFLIX_DRM_ERR.test("Veuillez nous excuser pour cette interruption\nCe titre n'est pas disponible en accès instantané.\nCode d'erreur : E100"));
  assert.ok(NETFLIX_DRM_ERR.test("Code d’erreur : M7701-1003"));
  assert.ok(NETFLIX_DRM_ERR.test("Error Code: M7121-1331"));
  assert.ok(!NETFLIX_DRM_ERR.test("Fallout · Saison 1 · E10"));
});

test("erreurs Disney+ et Prime Video reconnues", () => {
  const { DRM_ERRORS } = require("../services");
  assert.ok(DRM_ERRORS.disney.test("Une erreur s'est produite. Veuillez réessayer. Si le problème persiste, consultez le Centre d'aide Disney+ (Code d'erreur 83)."));
  assert.ok(!DRM_ERRORS.disney.test("Code d'erreur 830"));
  assert.ok(DRM_ERRORS.prime.test("Code d'erreur : 7235"));
});

test("cssLogo : logo SVG officiel déclaré dans la feuille de style", () => {
  const { cssLogo, stylesheetLinks } = require("../services.js");
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 3"><path d="M0 0h1v1z" fill="#fff"/></svg>').toString("base64");
  const css = `.a{color:red}.pv-brand-logo{background-image:url(data:image/svg+xml;base64,${svg});background-size:contain}`;
  assert.equal(cssLogo(css, "pv-brand-logo"), `data:image/svg+xml;base64,${svg}`);
  assert.equal(cssLogo(css, "autre"), null);
  const bad = Buffer.from('<svg><script>alert(1)</script></svg>').toString("base64");
  assert.equal(cssLogo(`.pv-brand-logo{background-image:url(data:image/svg+xml;base64,${bad})}`, "pv-brand-logo"), null);
  const html = '<link rel="stylesheet" href="https://m.media-amazon.com/a.css?x=1&amp;y=2"><link rel="stylesheet" href="https://evil.example/b.css">';
  assert.deepEqual(stylesheetLinks(html, "https://www.primevideo.com/", /^m\.media-amazon\.com$/), ["https://m.media-amazon.com/a.css?x=1&y=2"]);
});

test("dernière chance : le script de lecture des pages d'accueil est du JavaScript valide", () => {
  const { HOME_SCAN } = require("../services.js");
  new Function(HOME_SCAN);
  assert.ok(/derni\[eè\]re chance/.test(HOME_SCAN));
});
