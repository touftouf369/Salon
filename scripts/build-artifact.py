# Fabrique la page de l'artefact (version web) à partir de salon/index.html :
# news.js intégré, et les icônes que l'appli a récupérées sur les sites (icones.json).
import json, re, sys
src, icons_file, out = sys.argv[1:4]
s = open(src + "/salon/index.html", encoding="utf8").read()
news = open(src + "/salon/news.js", encoding="utf8").read()
s = s.replace('<script src="news.js"></script>', "<script>\n" + news + "\n</script>")
lv = open(src + "/salon/leaving.js", encoding="utf8").read()
s = s.replace('<script src="leaving.js"></script>', "<script>\n" + lv + "\n</script>")
ok = re.compile(r"^data:image/(png|x-icon|vnd\.microsoft\.icon|svg\+xml);base64,[A-Za-z0-9+/=]+$")
m = {}
for k, v in json.load(open(icons_file, encoding="utf8")).items():
    if v.get("data") and ok.match(v["data"]): m[k] = v["data"]
    if v.get("logo") and ok.match(v["logo"]): m[k + ":logo"] = v["logo"]
import base64, os
cl = src + "/salon/canal-logo.svg"
if "canal:logo" not in m and os.path.exists(cl):
    m["canal:logo"] = "data:image/svg+xml;base64," + base64.b64encode(open(cl, "rb").read()).decode()
s = s.replace("/*EMBED_ICONS*/null", json.dumps(m))
open(out, "w", encoding="utf8").write(s)
print("icônes intégrées :", ", ".join(sorted(m)))
