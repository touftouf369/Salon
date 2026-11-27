const test = require("node:test");
const assert = require("node:assert");
const { isIntroButton, pickAudio, pickSubs, script } = require("../player");

test("lecture : boutons « passer l'intro » reconnus, jamais les pubs", () => {
  for (const ok of ["Passer l'intro", "PASSER LE RÉCAP", "Passer le générique", "Ignorer l’introduction", "Skip Intro", "Passer le résumé"]) assert.equal(isIntroButton(ok), true, ok);
  for (const no of ["Passer la pub", "Passer l'annonce", "Épisode suivant", "Lecture", "Passer le générique de la pub"]) assert.equal(isIntroButton(no), false, no);
});

test("lecture : VO et sous-titres français (pistes Netflix)", () => {
  const audio = [{ trackId: "a1", displayName: "Français", bcp47: "fr" }, { trackId: "a2", displayName: "Anglais [Original]", bcp47: "en" }];
  const subs = [{ trackId: "s0", displayName: "Désactivés", isNoneTrack: true }, { trackId: "s1", displayName: "Français (forcés)", bcp47: "fr", isForcedNarrative: true },
    { trackId: "s2", displayName: "Français", bcp47: "fr" }, { trackId: "s3", displayName: "Anglais", bcp47: "en" }];
  const a = pickAudio(audio);
  assert.equal(a.trackId, "a2");
  assert.equal(pickSubs(subs, a).trackId, "s2");
  // Film français : VO = audio français, sans sous-titres
  const fr = pickAudio([{ trackId: "b1", displayName: "Français [Original]", bcp47: "fr" }]);
  assert.equal(pickSubs(subs, fr).trackId, "s0");
  assert.equal(pickAudio([{ displayName: "Anglais" }]), null);
  // Le script injecté est du JavaScript valide
  new Function(script({ skipIntro: true, skipCredits: true, preferVO: true }));
});
