"""Check every fact in site/data/facts.json against the extracted source text.

For each fact:
  * the quote must appear (case/whitespace-insensitive) in tools/out/clean/<source file stem>.txt
    (or, for achievements.md, in that file);
  * the page it appears on is written to source.page (with --fix) or compared (without);
  * every number in `value` (when numeric) must appear in the quote.

Run tools/extract.py first. Usage: tools/.venv/bin/python tools/verify_facts.py [--fix]
Exit code 1 on any failure.
"""
import json, pathlib, re, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
FACTS = ROOT / "site" / "data" / "facts.json"
CLEAN = ROOT / "tools" / "out" / "clean"
fix = "--fix" in sys.argv


def norm(s):
    s = s.replace("’", "'").replace("‘", "'").replace("“", '"').replace("”", '"')
    s = s.replace(" ", " ")
    return re.sub(r"\s+", " ", s).strip().lower()


_cache = {}


def pages_of(file):
    if file in _cache:
        return _cache[file]
    p = pathlib.Path(file)
    if p.suffix in (".md", ".ini"):  # read directly (docs/*.md, docs/game-files/**/*.ini)
        txt = (ROOT / file).read_text()
        pages = {1: norm(txt)}
    else:
        txt = (CLEAN / (p.stem + ".txt")).read_text()
        pages = {}
        for chunk in re.split(r"\n===== (?:PAGE|SHEET) ", txt)[1:]:
            head, _, body = chunk.partition("=====\n")
            key = head.strip()
            k = int(key) if key.isdigit() else key
            pages[k] = norm(body)
    _cache[file] = pages
    return pages


def numbers_in(v):
    if isinstance(v, bool):
        return []
    if isinstance(v, (int, float)):
        return [v]
    if isinstance(v, list):
        out = []
        for x in v:
            out += numbers_in(x)
        return out
    if isinstance(v, dict):
        out = []
        for x in v.values():
            out += numbers_in(x)
        return out
    return []


def num_variants(n):
    if float(n).is_integer():
        i = int(n)
        return {str(i), f"{i:,}", f"{i:,}".replace(",", "."), f"{i:,}".replace(",", " ")}
    s = repr(float(n)).rstrip("0").rstrip(".")
    return {s, s.replace(".", ","), s.lstrip("0") if s.startswith("0.") else s}


data = json.loads(FACTS.read_text())
errors = 0
ids = set()
for f in data["facts"]:
    fid = f["id"]
    if fid in ids:
        print(f"DUPLICATE id {fid}"); errors += 1
    ids.add(fid)
    src = f["source"]
    quotes = f["quote"] if isinstance(f["quote"], list) else [f["quote"]]
    pages = pages_of(src["file"])
    page, missing = None, False
    for raw in quotes:
        hits = [k for k, body in pages.items() if norm(raw) in body]
        if not hits:
            print(f"NOT FOUND {fid}: {raw[:90]!r} in {src['file']}"); errors += 1; missing = True
        elif page is None:
            page = hits[0]
    if missing:
        continue
    q = " | ".join(norm(x) for x in quotes)
    if fix:
        src["page"] = page
    elif src.get("page") != page:
        print(f"PAGE {fid}: stored {src.get('page')} found {page}"); errors += 1
    if not f.get("value_is_derived_from_quote"):
        for n in numbers_in(f.get("value")):
            if not any(v in q for v in num_variants(n)):
                print(f"NUMBER {fid}: {n} not in quote"); errors += 1

if fix:
    FACTS.write_text(json.dumps(data, indent=1, ensure_ascii=False) + "\n")
print(f"{len(data['facts'])} facts checked, {errors} problems")
sys.exit(1 if errors else 0)
