"""Write one page per district: site/districts/<id>.html (all share js/district.js).
Usage: tools/.venv/bin/python tools/make_pages.py
"""
import json, pathlib, html

ROOT = pathlib.Path(__file__).resolve().parent.parent
SITE = ROOT / "site"
D = json.loads((SITE / "data" / "districts.json").read_text())["districts"]
NAV = '<nav><a href="../index.html">Overview</a><a href="../wiki.html">Wiki</a><a href="../research.html">Research</a><a href="../mygame.html">My game</a><a href="../achievements.html">Achievements</a><a href="../sources.html">Sources</a><a href="../missing.html">Missing data</a></nav>'
out = SITE / "districts"
out.mkdir(exist_ok=True)
for old in out.glob("*.html"):
    old.unlink()
for d in D:
    name = html.escape(d["name"])
    (out / f"{d['id']}.html").write_text(f"""<!doctype html>
<html lang="en" data-base="../" data-district="{d['id']}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{name} — Zezkiya Republic Atlas</title>
<link rel="stylesheet" href="../css/atlas.css">
</head>
<body>
<header class="site-head"><div class="inner">
  <a class="brand" href="../index.html">ZEZKIYA <span>REPUBLIC ATLAS</span></a>
  {NAV}
</div></header>
<main id="district">
  <p class="crumb"><a href="../index.html">Overview</a> › {name}</p>
  <h1>{name}</h1>
  <div id="content"><p class="none">Loading…</p></div>
</main>
<footer>Data: <code>site/data/districts.json</code> (made by <code>tools/design_districts.py</code>), <code>buildings.json</code>, <code>facts.json</code>.</footer>
<script type="module" src="../js/district.js"></script>
</body>
</html>
""")
print(len(D), "district pages")
