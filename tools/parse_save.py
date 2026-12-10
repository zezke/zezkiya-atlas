"""Read my save game (docs/game-save/*.zip). Publishes only the map: the terrain heightmap as site/data/terrain.png
(shaded relief) and site/data/terrain.json (its placement and the place names). The buildings I have built go to
tools/out/save.json (not published: my own progress, 2026-12-10).

The save format is not documented anywhere; this is my reading of it (2026-12-07), checked against the map:
- buildings_game.bin holds one record per building. Each starts with the building type name (the game file's name,
  "CWC_x" for the cwc folder's x), zero-terminated. 844 bytes after the start of the name come three floats
  x, height, z (metres, map centre = 0), repeated 80 bytes later. 48 bytes before them is the building's first axis
  (cos, 0, sin) of its rotation (a 3 x 4 matrix, rows padded to 4 floats).
- Atlas map: X = x + 10000, Y = 10000 - z (north up; the world is 20 x 20 km, gamefiles.world_size). Check: the large
  customs house nearest Somhasca is ~400 m from where I traced it from screenshots, the western crossing ~170 m.
- namepoints.bin: the map's place names (UTF-16), each after three floats x, height, z. A building's name in the game is its
  place's name and its type ("Prostělová Technical services"); its place is taken as the nearest name point (my inference:
  that technical services is nearest to Prostělová).
- heightmap.dds: 2048 x 2048 32-bit floats (DDS format 114 = R32F), row 0 = the south edge (checked against the river
  traced from my screenshots: its ends, its eastern branch and the sewage outlet match only this way round).
Records are found by their name: only names that are building types in the game files count.
"""
import json
import math
import re
import struct
import sys
import zipfile
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SAVES = sorted((ROOT / "docs" / "game-save").glob("*.zip"))
DATA = ROOT / "site" / "data"
POS, AXIS = 844, 796          # offsets from the start of the type name (bytes)
HALF = 10000.0                # half the world (m)
PREPLACED = re.compile(r"^(zoll_|eletric_transformator_customin)")   # customs houses and foreign power: on the map from the start


def ref_of(name, known):
    r = "cwc/" + name[4:] if name.startswith("CWC_") else name
    return r if r in known else None


def buildings(blob, known):
    out = []
    for m in re.finditer(rb"([A-Za-z][A-Za-z0-9_]{2,60})\x00", blob):
        i = m.start()
        ref = ref_of(m.group(1).decode(), known)
        if not ref or i + POS + 92 > len(blob):
            continue
        x, h, z = struct.unpack("<fff", blob[i + POS:i + POS + 12])
        if struct.unpack("<fff", blob[i + POS + 80:i + POS + 92]) != (x, h, z) or not (abs(x) <= HALF and abs(z) <= HALF):
            continue
        c, _, s = struct.unpack("<fff", blob[i + AXIS:i + AXIS + 12])          # first axis: (cos a, 0, sin a)
        rot = math.degrees(math.atan2(-s, c)) % 360                            # atlas: clockwise from east (Y points south)
        out.append({"ref": ref, "x": round(x + HALF, 1), "y": round(HALF - z, 1), "rot": round(rot, 1), "height": round(h, 1),
                    **({"preplaced": True} if PREPLACED.match(m.group(1).decode()) else {})})
    return out


def places(blob):
    """Place names with their positions (map coordinates before the Somhasca shift)."""
    out = []
    for i in range(12, len(blob) - 6, 2):
        x, h, z = struct.unpack("<fff", blob[i - 12:i])
        if not (abs(x) <= HALF and abs(z) <= HALF and -100 < h < 3000 and (abs(x) > 1 or abs(z) > 1)):
            continue
        j = blob.find(b"\x00\x00", i)
        while j >= 0 and (j - i) % 2:
            j = blob.find(b"\x00\x00", j + 1)
        try:
            name = blob[i:j].decode("utf-16-le")
        except UnicodeDecodeError:
            continue
        if 3 <= len(name) <= 30 and name[0].isupper() and all(c.isalpha() or c in " -'" for c in name):
            out.append({"name": name, "x": round(x + HALF, 1), "y": round(HALF - z, 1)})
    return out


def terrain_png(dds, path, step=4):
    h, w = struct.unpack("<II", dds[12:20])
    assert struct.unpack("<I", dds[84:88])[0] == 114, "heightmap is not R32F"
    import array
    a = array.array("f")
    a.frombytes(dds[128:128 + w * h * 4])
    W, H = w // step, h // step
    g = [[a[(y * step) * w + x * step] for x in range(W)] for y in range(H)][::-1]      # row 0 of the file is south: north up
    lo, hi = min(min(r) for r in g), max(max(r) for r in g)
    cell = 2 * HALF / W
    scale = 1500.0              # the floats are not metres: relief is exaggerated to look like the map; only the shading is used
    rows = []
    for y in range(H):
        row = bytearray()
        for x in range(W):
            dx = (g[y][min(x + 1, W - 1)] - g[y][max(x - 1, 0)]) * scale / (2 * cell)
            dy = (g[min(y + 1, H - 1)][x] - g[max(y - 1, 0)][x]) * scale / (2 * cell)
            shade = (1 - dx + dy) / math.sqrt(1 + dx * dx + dy * dy) / math.sqrt(2)      # light from the north-west
            elev = (g[y][x] - lo) / (hi - lo + 1e-9)
            row.append(max(0, min(255, int(150 + 70 * shade + 30 * elev))))
        rows.append(row)
    raw = b"".join(b"\x00" + bytes(r) for r in rows)
    chunk = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
    path.write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", W, H, 8, 0, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))
    return W, H, lo, hi


def main():
    if not SAVES:
        sys.exit("no save in docs/game-save/")
    save = SAVES[-1]
    known = {b["id"] for b in json.loads((DATA / "buildings.json").read_text())["buildings"]}
    with zipfile.ZipFile(save) as z:
        blob = z.read("buildings_game.bin")
        names = places(z.read("namepoints.bin"))
        dds = z.read("heightmap.dds")
        info = z.getinfo("buildings_game.bin")
    bs = buildings(blob, known)
    # the atlas measures every site from the Somhasca customs house (where to build: "from the Somhasca customs house"), and its
    # map is traced from screenshots: shift the save so its Somhasca sits where the atlas has it, then sites and builds line up
    M = json.loads((DATA / "districts.json").read_text())["map"]
    som = min((b for b in bs if b["ref"].startswith("zoll_")), key=lambda b: math.hypot(b["x"] - M["customs"]["x"], b["y"] - M["customs"]["y"]))
    dx, dy = round(M["customs"]["x"] - som["x"], 1), round(M["customs"]["y"] - som["y"], 1)
    for b in bs + names:
        b["x"], b["y"] = round(b["x"] + dx, 1), round(b["y"] + dy, 1)
    typ = {b["id"]: (b["name"] or b["id"]).strip() for b in json.loads((DATA / "buildings.json").read_text())["buildings"]}
    for b in bs:              # the game's name: the nearest place and the building type
        p = min(names, key=lambda q: math.hypot(q["x"] - b["x"], q["y"] - b["y"]))
        b["place"], b["name"] = p["name"], f'{p["name"]} {typ.get(b["ref"], b["ref"])}'

    W, H, lo, hi = terrain_png(dds, DATA / "terrain.png")
    out = {"meta": {"file": f"docs/game-save/{save.name}", "saved": "%04d-%02d-%02d" % info.date_time[:3],
                    "how": "tools/parse_save.py: my reading of the save format (not documented); positions on the atlas map",
                    "shift": {"x": dx, "y": dy, "why": "the save's Somhasca customs house moved onto the atlas's (sites are measured from it)"},
                    "terrain": {"file": "data/terrain.png", "px": [W, H], "m_per_px": 2 * HALF / W, "raw_min": lo, "raw_max": hi}},
           "places": names, "buildings": bs}
    OUT = DATA.parent.parent / "tools" / "out"
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "save.json").write_text(json.dumps(out, indent=1) + "\n")
    pub = {"meta": {**{k: out["meta"][k] for k in ("file", "saved", "shift", "terrain")},
                    "how": "tools/parse_save.py: the map's terrain heightmap and place names from my save (my reading of the save format, not documented). My buildings are not published."},
           "places": names}
    (DATA / "terrain.json").write_text(json.dumps(pub, indent=1, ensure_ascii=False) + "\n")
    own = [b for b in bs if not b.get("preplaced")]
    print(f"{len(bs)} buildings ({len(own)} built by me), terrain {W}x{H} -> site/data/terrain.png")


if __name__ == "__main__":
    main()
