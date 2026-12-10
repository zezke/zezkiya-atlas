"""Write one page per district: site/districts/<id>.html (all share js/district.js).
Usage: tools/.venv/bin/python tools/make_pages.py
"""
import json, pathlib, html, re

ROOT = pathlib.Path(__file__).resolve().parent.parent
SITE = ROOT / "site"
D = json.loads((SITE / "data" / "districts.json").read_text())["districts"]
MENU = [("index.html", "Next step"), ("map.html", "Map"), ("production.html", "Production"), ("districts.html", "Districts"), ("reference.html", "Reference")]
REFERENCE = ["wiki.html", "research.html", "achievements.html", "sources.html", "missing.html"]


def nav(page, base=""):
    """The menu; the reference pages light up Reference."""
    cur = "reference.html" if page in REFERENCE else page
    here = ' aria-current="page"'
    return "<nav>" + "".join(f'<a href="{base}{h}"{here if h == cur else ""}>{t}</a>' for h, t in MENU) + "</nav>"


NAV = nav("districts.html", "../")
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
  <p class="crumb"><a href="../districts.html">Districts</a> › {name}</p>
  <h1>{name}</h1>
  <div id="content"><p class="none">Loading…</p></div>
</main>
<footer>Data: <code>site/data/districts.json</code> (made by <code>tools/design_districts.py</code>), <code>buildings.json</code>, <code>facts.json</code>.</footer>
<script type="module" src="../js/district.js"></script>
</body>
</html>
""")
print(len(D), "district pages")

# the menu on the hand-written pages
for f in SITE.glob("*.html"):
    t = f.read_text()
    f.write_text(re.sub(r"<nav>.*?</nav>", nav(f.name), t, count=1, flags=re.S))

# Districts: every district, by kind, with its size and sites
KINDS = [("residential", "Homes"), ("civic", "Town centre"), ("industry", "Industry"), ("farm", "Farms"), ("logistics", "Logistics"),
         ("utility", "Water and sewage"), ("waste", "Waste"), ("transport", "Transport")]
rows = ""
for k, title in KINDS:
    ds = [d for d in D if d["kind"] == k]
    if not ds:
        continue
    rows += f"<h2>{title}</h2><ul class=\"hub\">" + "".join(
        f'<li><a href="districts/{d["id"]}.html">{html.escape(d["name"])}</a><p>{d["size"][0]:.0f} × {d["size"][1]:.0f} m'
        + (f' · {len(d["instances"])} sites' if len(d["instances"]) > 1 else "") + "</p></li>" for d in ds) + "</ul>"
(SITE / "districts.html").write_text(f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Districts — Zezkiya Republic Atlas</title>
<link rel="stylesheet" href="css/atlas.css">
</head>
<body>
<header class="site-head"><div class="inner">
  <a class="brand" href="index.html">ZEZKIYA <span>REPUBLIC ATLAS</span></a>
  {nav("districts.html")}
</div></header>
<main>
  <h1>Districts</h1>
  {rows}
</main>
</body>
</html>
""")
