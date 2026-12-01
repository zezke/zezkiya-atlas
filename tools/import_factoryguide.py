"""Import factory recipes from docs/FactoryGuide_v2.0.xlsx (sheet 'Factory Guide') into site/data/facts.json.

One fact per factory: output, workers (educated, graduated), max waste, inputs.
Each fact quotes the exact cells, so tools/verify_facts.py can check it.
Re-running replaces the earlier fg.* facts. Units: the sheet gives no unit row;
amounts are per day as in the game's building cards (power unit not stated in the sheet).
Usage: tools/.venv/bin/python tools/import_factoryguide.py
"""
import json, pathlib, re
import openpyxl

ROOT = pathlib.Path(__file__).resolve().parent.parent
XLSX = ROOT / "docs" / "FactoryGuide_v2.0.xlsx"
FACTS = ROOT / "site" / "data" / "facts.json"
FILE = "docs/FactoryGuide_v2.0.xlsx"

vals = openpyxl.load_workbook(XLSX, data_only=True)["Factory Guide"]
forms = openpyxl.load_workbook(XLSX, data_only=False)["Factory Guide"]


def cell(c):
    return f"{c.coordinate} {c.value}"


def slug(s):
    return re.sub(r"[^a-z0-9]+", "_", s.lower()).strip("_")


facts, cur = [], None
for r in range(4, vals.max_row + 1):
    row = {c.column_letter: c for c in vals[r]}
    name = row["B"].value
    if name:
        if cur:
            facts.append(cur)
        out_formula = forms[f"C{r}"].value
        cur = {
            "id": f"fg.{slug(name)}",
            "topic": "industry",
            "subject": name,
            "property": "recipe per day at 100% production: output, workers, inputs, max waste",
            "value": {"produces": row["A"].value, "output": row["C"].value,
                      "workers_educated": row["I"].value, "workers_graduated": row["J"].value,
                      "waste_max": row["Q"].value, "inputs": {}},
            "unit": "per day (sheet has no unit row; power unit not stated)",
            "kind": "spreadsheet (DocMartn & PhilippErbauer, v2.0; prices 1960 from v0.8.9.12)",
            "source": {"file": FILE, "section": f"Factory Guide!A{r}:Q{r}"},
            "quote": [f"{cell(row['A'])} {cell(row['B'])} {cell(row['C'])}", f"{cell(row['I'])} {cell(row['J'])}"],
        }
        if isinstance(out_formula, str) and out_formula.startswith("="):
            cur["notes"] = f"Output is a formula in the sheet: {out_formula}"
        if row["Q"].value is not None:
            cur["quote"].append(cell(row["Q"]))
    if cur and row.get("D") is not None and row["D"].value not in (None, "-"):
        res, amt = row["D"].value, row["G"].value
        cur["value"]["inputs"][res] = amt
        cur["quote"].append(f"{cell(row['D'])} {cell(row['E'])} {cell(row['F'])} {cell(row['G'])}")
if cur:
    facts.append(cur)

data = json.loads(FACTS.read_text())
data["facts"] = [f for f in data["facts"] if not f["id"].startswith("fg.")] + facts
if not any(s["id"] == "fguide" for s in data["sources"]):
    data["sources"].append({"id": "fguide", "file": FILE, "title": "Factory Guide v2.0 (spreadsheet for the Factory Profitability Guide)",
                            "author": "DocMartn & PhilippErbauer", "kind": "Spreadsheet — values entered manually by the authors",
                            "evidence": "Sheet 'Auto Cost Mode' says prices are 1960 from v0.8.9.12. Mine outputs are formulas with an assumed deposit quality."})
FACTS.write_text(json.dumps(data, indent=1, ensure_ascii=False) + "\n")
print(len(facts), "factory facts")
