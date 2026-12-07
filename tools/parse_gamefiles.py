"""Read the game's config files in docs/game-files/ into site/data/{buildings,layouts,vehicles,research}.json.

Inputs (copied from the Windows install, not committed):
  media_soviet/sovietEnglish.btf               English string table (names, descriptions)
  media_soviet/buildings_types/<id>.ini/.bbox  base-game buildings
  media_soviet/cwc/buildings/<id>/building.ini/.bbox   buildings shipped in the cwc folder
  media_soviet/{vehicles,trains,airplanes,ships,helicopters,cabins,containers,cwc/vehicles}/<id>/script.ini
  media_soviet/research/research.ini

Every value keeps the file it came from; its "section" is the config tag it was read from
(e.g. $WORKERS_NEEDED). Nothing is filled in: a tag that isn't in a file isn't in the output.
Usage: tools/.venv/bin/python tools/parse_gamefiles.py
"""
import json, pathlib, re, struct

ROOT = pathlib.Path(__file__).resolve().parent.parent
GF = ROOT / "docs" / "game-files"
MS = GF / "media_soviet"
OUT = ROOT / "site" / "data"
BUILD_ID = "26898154"  # Steam build ID, docs/my-game.md
NUM = re.compile(r"^-?\d+(\.\d+)?([eE][-+]?\d+)?$")


def rel(p):
    return str(p.relative_to(ROOT))


# ---------- string table ----------
def load_strings(path):
    """sovietEnglish.btf: u32 BE count, u32 file size, u32 (unused here), then count x
    (u32 id, u32 offset, u16 length) BE; strings are UTF-16 BE, offset/length in characters."""
    b = path.read_bytes()
    n = struct.unpack(">I", b[:4])[0]
    base = 12 + n * 10
    out = {}
    for i in range(n):
        sid, off, ln = struct.unpack(">IIH", b[12 + i * 10:22 + i * 10])
        out[sid] = b[base + off * 2: base + (off + ln) * 2].decode("utf-16-be")
    return out


S = load_strings(MS / "sovietEnglish.btf")


def text(sid):
    try:
        return S.get(int(sid))
    except (TypeError, ValueError):
        return None


# ---------- ini parser ----------
def num(t):
    if not NUM.match(t):
        return t
    return int(t) if re.match(r"^-?\d+$", t) else float(t)


def parse_ini(path):
    """Returns [{tag, args, rows, line}]. A line starting with '$' opens a tag; following
    lines without a tag (coordinate rows) belong to it. Lines starting with '-' before a tag,
    or rows under such a commented-out tag, are ignored. '//' starts a comment; 'end' stops."""
    items, cur = [], None
    for i, raw in enumerate(path.read_text(encoding="utf-8", errors="replace").splitlines(), 1):
        line = raw.split("//")[0].strip()
        if not line:
            continue
        if line.lower() == "end":
            break
        if line.startswith("$"):
            parts = line.split()
            cur = {"tag": parts[0], "args": [num(t) for t in parts[1:]], "rows": [], "line": i}
            items.append(cur)
        elif re.match(r"^-+\$", line) or re.match(r"^-+$", line) or re.match(r"^-+[a-zA-Z]", line):
            cur = None  # commented-out tag or separator
        elif cur is not None:
            toks = line.split()
            if line.startswith("--") or line.startswith("+"):
                continue
            cur["rows"].append([num(t) for t in toks])
    return items


# ---------- bbox ----------
def load_bbox(path):
    """Building .bbox: u32 LE count, then count x 540-byte records: node name (NUL-padded),
    last 24 bytes = 6 LE floats (min x, y, z, max x, y, z) of that model part."""
    if not path.exists():
        return None
    b = path.read_bytes()
    n = struct.unpack("<I", b[:4])[0]
    if not n or (len(b) - 4) % n:
        return None
    rl = (len(b) - 4) // n
    nodes = []
    for k in range(n):
        r = b[4 + k * rl: 4 + (k + 1) * rl]
        name = r.split(b"\0")[0].decode("latin-1")
        mn = struct.unpack("<6f", r[-24:])
        nodes.append({"node": name, "min": [round(v, 2) for v in mn[:3]], "max": [round(v, 2) for v in mn[3:]]})
    return nodes


# ---------- buildings ----------
GEOM_PREFIX = ("$CONNECTION", "$CONNECTIONS", "$VEHICLE_STATION", "$VEHICLE_PARKING", "$STATION_NOT_BLOCK",
               "$PARKING_NOT_BLOCK", "$HELIPORT_STATION", "$SHIP_STATION", "$WORKER_RENDERING_AREA",
               "$OFFSET_CONNECTION")
SKIP_PREFIX = ("$PARTICLE", "$TEXT_CAPTION", "$AMBIENT_SFX", "$MENU_SFX", "$WORKING_SFX", "$SOUND",
               "$RESOURCE_VISUALIZATION", "$MOVEABLE_DOOR", "$COST_WORK_BUILDING_NODE", "$COST_WORK_VEHICLE_STATION",
               "$COST_WORK_BUILDING_KEYWORD", "$COST_WORK_BUILDING_ALL", "$UNDERGROUND_MESH", "$WATER_STORAGE_POSITION",
               "$RESOURCE_INCREASE")
LAYOUT_KIND = [  # (tag prefix, layer shown on the plan)
    ("$CONNECTION_ROAD", "road"), ("$CONNECTIONS_ROAD", "road"), ("$CONNECTION_MUDROAD", "road"),
    ("$CONNECTION_PEDESTRIAN", "path"), ("$CONNECTION_RAIL", "rail"), ("$CONNECTION_TRAM", "tram"),
    ("$CONNECTION_AIRPORT", "air"), ("$CONNECTIONS_AIRPORT", "air"), ("$CONNECTION_WATER", "water"),
    ("$CONNECTIONS_WATER", "water"), ("$CONNECTION_ELETRIC", "power"), ("$CONNECTION_HEATING", "heat"),
    ("$CONNECTION_PIPE", "pipe"), ("$CONNECTION_WATERPIPE", "pipe"), ("$CONNECTION_SEWAGE", "pipe"),
    ("$CONNECTION_CONVEYOR", "conveyor"), ("$CONNECTION_BULK", "conveyor"), ("$CONNECTION_CABLEWAY", "conveyor"),
    ("$VEHICLE_STATION", "station"), ("$HELIPORT_STATION", "station"), ("$SHIP_STATION", "station"),
    ("$VEHICLE_PARKING", "parking"),
]


def layer_of(tag):
    for p, k in LAYOUT_KIND:
        if tag.startswith(p):
            return k
    return None


def points_of(item):
    """Coordinates (x, z) of a geometry tag: on the tag line and/or in the following rows."""
    vals = [v for v in item["args"] if isinstance(v, (int, float))]
    rows = [[v for v in r if isinstance(v, (int, float))] for r in item["rows"]]
    pts = []
    for seq in [vals] + rows:
        if len(seq) == 2:  # *_SQUARE corners are x z pairs
            pts.append([seq[0], seq[1]])
        else:
            for j in range(0, len(seq) - 2, 3):
                pts.append([seq[j], seq[j + 2]])
    return pts


def building(ini, bbox, bid):
    items = parse_ini(ini)
    src = rel(ini)
    tags, layout = {}, []
    for it in items:
        t = it["tag"]
        lay = layer_of(t)
        if lay:
            pts = points_of(it)
            if pts:
                layout.append({"tag": t, "layer": lay, "pts": [[round(x, 2), round(z, 2)] for x, z in pts], "line": it["line"]})
            continue
        if t.startswith(GEOM_PREFIX) or t.startswith(SKIP_PREFIX):
            continue
        tags.setdefault(t, []).append(it["args"])
    b = {"id": bid, "file": src, "tags": tags}
    nm = tags.get("$NAME_STR") or tags.get("$NAME")
    if "$NAME_STR" in tags:
        b["name"] = " ".join(str(a) for a in tags["$NAME_STR"][0])
    elif "$NAME" in tags and tags["$NAME"][0]:
        b["name_id"] = int(tags["$NAME"][0][0])
        b["name"] = text(tags["$NAME"][0][0])
    b["types"] = sorted(t[1:] for t in tags if t.startswith("$TYPE_"))
    b["subtypes"] = sorted(t[1:] for t in tags if t.startswith("$SUBTYPE_"))
    nodes = load_bbox(bbox)
    size = None
    if nodes:
        xs = [n["min"][0] for n in nodes] + [n["max"][0] for n in nodes]
        zs = [n["min"][2] for n in nodes] + [n["max"][2] for n in nodes]
        ys = [n["max"][1] for n in nodes]
        size = {"file": rel(bbox), "min_x": min(xs), "max_x": max(xs), "min_z": min(zs), "max_z": max(zs),
                "width_x": round(max(xs) - min(xs), 1), "length_z": round(max(zs) - min(zs), 1),
                "height": round(max(ys), 1),
                "formula": "width = max(node max x) − min(node min x); length = same on z; height = max(node max y)"}
    b["size"] = size
    if layout:
        ax = [p[0] for l in layout for p in l["pts"]]
        az = [p[1] for l in layout for p in l["pts"]]
        if size:
            ax += [size["min_x"], size["max_x"]]
            az += [size["min_z"], size["max_z"]]
        b["extent_with_connections"] = {"width_x": round(max(ax) - min(ax), 1), "length_z": round(max(az) - min(az), 1),
                                        "formula": "span of model boxes plus every connection/station point in the .ini"}
    b["vehicle_stations"] = sum(1 for l in layout if l["tag"] == "$VEHICLE_STATION")   # road vehicle stops on the building
    lay = {"id": bid, "nodes": nodes or [], "layout": layout}
    return b, lay


buildings, layouts = [], []
for ini in sorted((MS / "buildings_types").glob("*.ini")):
    b, l = building(ini, ini.with_suffix(".bbox"), ini.stem)
    buildings.append(b); layouts.append(l)
for ini in sorted((MS / "cwc" / "buildings").glob("*/building.ini")):
    bid = "cwc/" + ini.parent.name
    b, l = building(ini, ini.parent / "building.bbox", bid)
    b["cwc"] = True
    buildings.append(b); layouts.append(l)


# ---------- research ----------
def parse_research(path):
    out, cur = [], None
    for it in parse_ini(path):
        t, a = it["tag"], it["args"]
        if t == "$RESEARCH":
            cur = {"id": str(a[0]), "line": it["line"], "tags": {}}
            out.append(cur)
            continue
        if cur is not None:
            cur["tags"].setdefault(t, []).append(a)
    for r in out:
        tg = r["tags"]
        if "$NAME" in tg:
            r["name"] = text(tg["$NAME"][0][0])
        if "$DESC" in tg:
            r["desc"] = text(tg["$DESC"][0][0])
        r["category"] = [t[6:] for t in tg if t.startswith("$TYPE_")]
    return out


research = parse_research(MS / "research" / "research.ini")
RFILE = rel(MS / "research" / "research.ini")
# research lines keep their own '//' comments (e.g. "//space university"); read them for display
rlines = (MS / "research" / "research.ini").read_text(encoding="utf-8", errors="replace").splitlines()
by_id = {b["id"]: b for b in buildings}


def produces(b, extraction=False):
    """What a building makes: $PRODUCTION; with extraction=True also the waste kinds a separation plant pulls out
    ($WASTE_EXTRACTION), used for $UNLOCK_BUILDING_PRODUCTION_3, the three kinds the general separation separates."""
    return {str(a[0]) for a in b["tags"].get("$PRODUCTION", []) + (b["tags"].get("$WASTE_EXTRACTION", []) if extraction else []) if a}


def consumes(b):
    return {str(a[0]) for a in b["tags"].get("$CONSUMPTION", []) + b["tags"].get("$CONSUMPTION_PER_SECOND", []) if a}


for r in research:
    links = []  # (tag, args, matched building ids, how matched)
    for t, arglist in r["tags"].items():
        if not t.startswith("$UNLOCK_BUILDING"):
            continue
        for a in arglist:
            a = [str(x) for x in a]
            m, how = [], None
            if t == "$UNLOCK_BUILDING_PRODUCTION" and a:
                m = [b["id"] for b in buildings if a[0] in produces(b)]
                how = f"buildings whose $PRODUCTION is {a[0]}"
            elif t in ("$UNLOCK_BUILDING_PRODUCTION_CONSUMPTION", "$UNLOCK_BUILDING_PRODUCTION_1_CONSUMPTION") and len(a) >= 2:
                m = [b["id"] for b in buildings if a[0] in produces(b) and a[1] in consumes(b)]
                how = f"buildings with $PRODUCTION {a[0]} and $CONSUMPTION {a[1]}"
            elif t == "$UNLOCK_BUILDING_PRODUCTION_3" and a:
                m = [b["id"] for b in buildings if set(a) <= produces(b, extraction=True)]
                how = "buildings whose $PRODUCTION includes " + ", ".join(a)
            elif t == "$UNLOCK_BUILDING_STYLE_FLAG" and a:
                m = [b["id"] for b in buildings if any(str(x[0]) == a[0] for x in b["tags"].get("$STYLE_FLAG", []) if x)]
                how = f"buildings with $STYLE_FLAG {a[0]}"
            elif t == "$UNLOCK_BUILDING" and a:
                cid = "cwc/" + a[0][4:] if a[0].lower().startswith("cwc_") else a[0]
                m = [cid] if cid in by_id else []
                how = f"building {a[0]} (cwc_ prefix = cwc folder)" if m else None
            comment = None
            for ln in rlines:
                if ln.strip().startswith(t) and ln.split("//")[0].split()[1:] == a and "//" in ln:
                    comment = ln.split("//", 1)[1].strip()
            links.append({"tag": t, "args": a, "buildings": m, "match": how, "comment": comment})
    r["building_links"] = links
    for lk in links:
        for bid in lk["buildings"]:
            by_id[bid].setdefault("research", []).append({"research": r["id"], "name": r.get("name"), "tag": lk["tag"], "args": lk["args"]})


# ---------- vehicles ----------
VEH_DIRS = ["vehicles", "trains", "airplanes", "ships", "helicopters", "cabins", "containers", "cwc/vehicles"]
unlock_v = {}
for r in research:
    for a in r["tags"].get("$UNLOCK_VEHICLE_IDENT", []):
        unlock_v.setdefault(str(a[0]), []).append(r["id"])
vehicles = []
for d in VEH_DIRS:
    for ini in sorted((MS / d).glob("*/script.ini")):
        tg = {}
        for it in parse_ini(ini):
            if it["tag"].startswith(("$LIGHT", "$SOUND", "$PARTICLE", "$LOD", "$JOINT", "$PROPELER", "$WAVEPOINT",
                                     "$SIREN", "$DRIVER", "$CRANE", "$MIXER", "$DUMPER", "$RESOURCE_VISUALIZATION",
                                     "$CARGOVEHICLE_VISUALIZATION", "$GARBAGE_", "$LANDING", "$WORKING_ANIM", "$WATER_POINT")):
                continue
            tg.setdefault(it["tag"], []).append(it["args"])
        v = {"id": ini.parent.name, "folder": d, "file": rel(ini), "tags": tg}
        box = ini.parent / "bbox.bin"
        if box.exists() and box.stat().st_size == 24 and "RAIL" in str(tg.get("$TYPE")):      # six floats: min x y z, max x y z; length = z span
            b = struct.unpack("<6f", box.read_bytes())
            v["length_m"] = round(b[5] - b[2], 1)
        if "$NAME_STR" in tg:
            v["name"] = " ".join(str(a) for a in tg["$NAME_STR"][0])
        elif "$NAME" in tg and tg["$NAME"][0]:
            v["name"] = text(tg["$NAME"][0][0])
        if "$COUNTRY" in tg and tg["$COUNTRY"][0]:
            v["country"] = text(tg["$COUNTRY"][0][0])
        if "$DESCRIPTION" in tg and tg["$DESCRIPTION"][0]:
            v["desc"] = text(tg["$DESCRIPTION"][0][0])
        if v["id"] in unlock_v:
            v["research"] = unlock_v[v["id"]]
        vehicles.append(v)

# ---------- check: $PRODUCTION is per worker per day ----------
# Compare value x $WORKERS_NEEDED with the FactoryGuide recipes already in facts.json (fg.* facts).
facts = json.loads((OUT / "facts.json").read_text())["facts"]
names = {}
for b in buildings:
    if b.get("name"):
        names.setdefault(b["name"].lower(), b)
per_worker = []
for f in facts:
    if not f["id"].startswith("fg.") or not isinstance(f["value"].get("output"), (int, float)):
        continue
    b = names.get(f["subject"].lower().replace("clothig", "clothing"))
    if not b or "$WORKERS_NEEDED" not in b["tags"] or not b["tags"].get("$PRODUCTION"):
        continue
    w = b["tags"]["$WORKERS_NEEDED"][0][0]
    res, rate = b["tags"]["$PRODUCTION"][0][:2]
    calc = round(rate * w, 2)
    per_worker.append({"building": b["id"], "fact": f["id"], "config": f"{rate} {res} x {w} workers", "calc": calc,
                       "factoryguide": round(f["value"]["output"], 2), "match": abs(calc - f["value"]["output"]) <= 0.05 * max(1, calc)})

# ---------- write ----------
meta = {
    "game_build_id": BUILD_ID,
    "source_root": "docs/game-files/ (copied from the game install; not committed)",
    "kind": "game config file",
    "section_rule": "Each value's section is the config tag it was read from, in the record's 'file'.",
    "strings": rel(MS / "sovietEnglish.btf") + " (English string table; $NAME/$DESC/$COUNTRY ids are looked up here)",
    "units_note": "Coordinates and sizes are game units. 1 unit = 1 m: see fact gamefiles.unit_is_metre in facts.json.",
}
OUT.mkdir(parents=True, exist_ok=True)


def dump(name, obj):
    (OUT / name).write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")) + "\n")


dump("buildings.json", {"meta": {**meta, "per_worker_check": {
    "claim": "$PRODUCTION and $CONSUMPTION amounts of factories are per worker per day at 100% production",
    "formula": "full-staff amount per day = tag value x $WORKERS_NEEDED",
    "evidence": "compared with FactoryGuide_v2.0.xlsx output per day (fg.* facts); match = within 5%",
    "rows": per_worker}}, "buildings": buildings})
dump("layouts.json", {"meta": meta, "layouts": layouts})
dump("vehicles.json", {"meta": meta, "vehicles": vehicles})
dump("research.json", {"meta": {**meta, "file": RFILE}, "research": research})
print(len(buildings), "buildings,", sum(1 for b in buildings if b["size"]), "with size;",
      len(vehicles), "vehicles;", len(research), "research")
print("per-worker check:", sum(r["match"] for r in per_worker), "of", len(per_worker), "match")
print("unnamed buildings:", [b["id"] for b in buildings if not b.get("name")][:20])
print("unnamed vehicles:", [v["id"] for v in vehicles if not v.get("name")][:20])
