"""Extract text from every file in docs/ into tools/out/<name>.txt (one marker per page/sheet).

Usage: tools/.venv/bin/python tools/extract.py
Also writes tools/out/inventory.json: file, type, pages, chars of text, image count, title/metadata.
Pages with almost no text but images are flagged as likely image-only (need OCR / visual reading).
"""
import html, json, pathlib, re, sys
import fitz  # PyMuPDF
import openpyxl

ROOT = pathlib.Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"
OUT = ROOT / "tools" / "out"
OUT.mkdir(parents=True, exist_ok=True)
CLEAN = OUT / "clean"
CLEAN.mkdir(exist_ok=True)
# Steam page chrome repeated on every printed guide; stripped before reading.
BOILER = re.compile(r"^(Store Page|Guides|All|Discussions|Screenshots|Artwork|Broadcasts|Videos|Workshop|News|Reviews|STORE|COMMUNITY|About|SUPPORT|sign in ?| \| | language|Install Steam|STEAM|About Steam|Steam SSA|Steamworks|Steam Distribution|Gift Cards|VALVE|About Valve|Jobs|Hardware|Recycling|LEGAL|Privacy|Accessibility|Notices & Policies|Cookies|Refunds|MORE|Get Steam|Get Mobile Apps|Get Support|My Account|VAT included in all prices where applicable\.|owners in the US and other countries\.|All trademarks are property of their respective|© 2026 Valve Corporation\. All rights reserved\.)$")


def write(stem, text):
    (OUT / (stem + ".txt")).write_text(text)
    (CLEAN / (stem + ".txt")).write_text("\n".join(l for l in text.split("\n") if not BOILER.match(l)))


inventory = []
for f in sorted(DOCS.iterdir()):
    if f.name.startswith(".") or f.is_dir() or f.suffix == ".md":
        continue
    entry = {"file": f.name, "bytes": f.stat().st_size}
    if f.suffix.lower() == ".pdf":
        doc = fitz.open(f)
        entry.update(type="pdf", pages=doc.page_count, metadata={k: v for k, v in doc.metadata.items() if v})
        parts, img_only, total_imgs = [], [], 0
        for i, page in enumerate(doc, 1):
            t = page.get_text("text")
            n_img = len(page.get_images(full=True))
            total_imgs += n_img
            if len(t.strip()) < 40 and n_img:
                img_only.append(i)
            parts.append(f"\n===== PAGE {i} =====\n{t}")
        entry.update(text_chars=sum(len(p) for p in parts), images=total_imgs, image_only_pages=img_only)
        write(f.stem, "".join(parts))
    elif f.suffix.lower() == ".xlsx":
        parts = []
        sheets = []
        for formulas in (False, True):
            wb = openpyxl.load_workbook(f, data_only=not formulas)
            for ws in wb.worksheets:
                if not formulas:
                    sheets.append({"name": ws.title, "dims": ws.dimensions})
                parts.append(f"\n===== SHEET {ws.title} ({'formulas' if formulas else 'values'}) =====\n")
                for row in ws.iter_rows():
                    for c in row:
                        if c.value is not None:
                            parts.append(f"{c.coordinate}\t{c.value}\n")
        entry.update(type="xlsx", sheets=sheets, text_chars=sum(len(p) for p in parts))
        write(f.stem, "".join(parts))
    elif f.suffix.lower() == ".html":
        # A saved web page (a calculator). PAGE 1 = the text a visitor sees; PAGE 2 = its script,
        # where the calculator's default coefficients are written.
        raw = f.read_text()
        scripts = "\n".join(re.findall(r"<script[^>]*>(.*?)</script>", raw, flags=re.S))
        body = re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", raw, flags=re.S)
        body = re.sub(r"<input[^>]*\bvalue=\"([^\"]*)\"[^>]*>", r" \1 ", body)  # inline coefficients
        body = re.sub(r"<[^>]+>", " ", body)
        body = "\n".join(l.strip() for l in html.unescape(body).split("\n") if l.strip())
        entry.update(type="html", pages=2, text_chars=len(body) + len(scripts))
        write(f.stem, f"\n===== PAGE 1 =====\n{body}\n===== PAGE 2 =====\n{scripts}")
    else:
        entry.update(type=f.suffix.lstrip(".") or "unknown")
    inventory.append(entry)
    print(entry["file"], entry.get("pages", entry.get("sheets")), entry.get("text_chars"), "img-only pages:", len(entry.get("image_only_pages", [])), file=sys.stderr)

(OUT / "inventory.json").write_text(json.dumps(inventory, indent=2))
