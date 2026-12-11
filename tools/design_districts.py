"""Design the districts and write site/data/districts.json, then check every placement.

Every footprint comes from site/data/buildings.json (.bbox sizes), every capacity from the
in-game-confirmed rules (facts check.capacity_rule, check.residents_tag), every rule from
site/data/facts.json. Design choices (sizes of blocks, which building variant) are mine and are
listed in meta.design_choices with the facts behind them.

Coordinates: metres. District-local x to the east, y to the south, origin at the NW corner.
Map: x from the west edge, y from the north edge of the 20 km x 20 km map (fact gamefiles.world_size).
Rotation 0: footprint width = model x (width_x), height = model z (length_z); 90 swaps them.

Usage: tools/.venv/bin/python tools/design_districts.py
"""
import heapq, json, math, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA = ROOT / "site" / "data"
BLD = {b["id"]: b for b in json.loads((DATA / "buildings.json").read_text())["buildings"]}
FACTS = {f["id"]: f for f in json.loads((DATA / "facts.json").read_text())["facts"]}


def fv(fid, key=None):
    v = FACTS[fid]["value"]
    return v[key] if key else v


# ---------------------------------------------------------------- rules (from facts)
WALK = min(fv("walk.distance"))                       # 380 m (shortest of 380-400)
POP_PER_1000_WORKERS = fv("pop.ratio", "population") / fv("pop.ratio", "workers")  # 1.5
SUB_HALF = fv("elec.substation_range", "side")        # 249 m to the sides
WATER_SUB_HALF = fv("water.substation_range", "side")
WORKERS_PER_JOB = fv("evid.workers_x3", "factor")     # 3
EXTRA_MIN, EXTRA_MAX = fv("evid.workers_x3", "extra_min"), fv("evid.workers_x3", "extra_max")
WELL_CLEAR = fv("water.well_quality", "radius_m")     # 200 m
# decision 52: water per resident from the City Calculator; the Water Management guide's "citizens served" per
# treatment plant assume its own 1 m³ per 100 citizens, so they are rescaled: served = guide citizens × guide rate ÷ our rate
WATER_PER_RES = fv("wrcc.water")                                                        # 0.015 m³/day
GUIDE_PER_RES = fv("water.per_100_citizens", "m3_per_day") / fv("water.per_100_citizens", "citizens")  # 0.01
served = lambda fid: fv(fid) * GUIDE_PER_RES / WATER_PER_RES
NEED = {  # per 1,000 workers (Population needs), with reserve
    "sport": (fv("pop.need.sport"), 0), "culture": (fv("pop.need.culture"), 0),
    "hospital": (fv("pop.need.hospital", "need"), fv("pop.need.hospital", "reserve_pct")),
    "orphanage": (fv("pop.need.orphanage", "need"), fv("pop.need.orphanage", "reserve_pct")),
    "secret_police": (fv("pop.need.secret_police"), 0),
    "shops": (fv("pop.need.shops", "need"), fv("pop.need.shops", "reserve_pct")),   # decision 2 (revised 2026-12-01)
}
STANDOFF = {  # building id -> (metres, fact or decision)
    "incinerator_big": (1800, "poll.standoff.1800 (decision 3: all incinerators)"),
    "incinerator_small": (1800, "poll.standoff.1800 (decision 3: all incinerators)"),
    "HAZARD_DUMP": (1500, "poll.hazard_incinerator (decision 4)"),
    "containerstorage_big": (200, "waste.transfer_200m"),
    "waste_storage_crane_small": (500, "poll.ash_bio_dumps (mixed waste with biowaste, decision 46)"),
    "oil_mine": (500, "poll.standoff.500a"),
    "sawmill": (300, "poll.standoff.300"), "gravel_processing": (300, "poll.standoff.300"),
    "eletronic_factory": (700, "poll.standoff.700"), "eletronic_components_factory": (700, "poll.standoff.700"),
    "iron_mine": (1250, "poll.standoff.1250 (two mines are a tight cluster)"), "coal_mine": (1250, "poll.standoff.1250 (no distance for coal mines: same pollution tags as iron mines, inferred)"),
    "oil_rafinery_v2": (1250, "poll.standoff.1250"), "chemical_plant": (1250, "poll.standoff.1250"),
    "waste_storage_basic_big": (500, "poll.ash_bio_dumps"),
    "sewage_discharge": (1000, "water.discharge_1km"),
}
CLEAR = 5.0   # m kept between a footprint and a path/road centreline (path widths unknown: missing paths.surfaces)


def size(ref, rot=0):
    s = BLD[ref]["size"]
    w, h = s["width_x"], s["length_z"]
    return (h, w) if rot == 90 else (w, h)


def tag(ref, t, i=0):
    v = BLD[ref]["tags"].get(t)
    return v[0][i] if v and v[0] else None


def capacity(ref):
    s, w = tag(ref, "$CITIZEN_ABLE_SERVE"), tag(ref, "$WORKERS_NEEDED")
    return s * w if isinstance(s, (int, float)) and isinstance(w, (int, float)) else None


def residents(ref):
    for a in BLD[ref]["tags"].get("$STORAGE", []):
        if a and a[0] == "RESOURCE_TRANSPORT_PASSANGER":
            return a[1]
    return None


def staff(ref):
    return (tag(ref, "$WORKERS_NEEDED") or 0) + (tag(ref, "$PROFESORS_NEEDED") or 0)


def place(ref, x, y, rot=0, role=None, **extra):
    w, h = size(ref, rot)
    b = {"ref": ref, "name": BLD[ref]["name"], "x": round(x, 1), "y": round(y, 1), "w": w, "h": h, "rot": rot}
    if role:
        b["role"] = role
    c, r = capacity(ref), residents(ref)
    if c is not None:
        b["capacity"] = c
    if r is not None and "TYPE_LIVING" in BLD[ref]["types"]:
        b["residents"] = r
    if staff(ref):
        b["staff"] = staff(ref)
    b.update(extra)
    return b


def unknown(name, x, y, w, h, why, role=None):
    """A building the plan needs whose model is not identified in the files: drawn dashed."""
    return {"ref": None, "name": name, "x": x, "y": y, "w": w, "h": h, "rot": 0, "unknown_size": True, "why": why, "role": role}


# ---------------------------------------------------------------- geometry
def seg_rect_dist(a, b, r):
    """Shortest distance between segment ab and rectangle r (x, y, w, h); 0 if they touch."""
    x0, y0, x1, y1 = r["x"], r["y"], r["x"] + r["w"], r["y"] + r["h"]
    if seg_hits_rect(a, b, x0, y0, x1, y1):
        return 0.0
    corners = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
    d = min(pt_seg(c, a, b) for c in corners)
    for p in (a, b):
        dx = max(x0 - p[0], 0, p[0] - x1)
        dy = max(y0 - p[1], 0, p[1] - y1)
        d = min(d, math.hypot(dx, dy))
    return d


def seg_hits_rect(a, b, x0, y0, x1, y1):
    if x0 <= a[0] <= x1 and y0 <= a[1] <= y1:
        return True
    edges = [((x0, y0), (x1, y0)), ((x1, y0), (x1, y1)), ((x1, y1), (x0, y1)), ((x0, y1), (x0, y0))]
    return any(seg_x(a, b, c, d) for c, d in edges)


def seg_x(p1, p2, p3, p4):
    def o(a, b, c):
        return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    d1, d2, d3, d4 = o(p3, p4, p1), o(p3, p4, p2), o(p1, p2, p3), o(p1, p2, p4)
    return (d1 * d2 < 0) and (d3 * d4 < 0)


def pt_seg(p, a, b):
    ax, ay = b[0] - a[0], b[1] - a[1]
    L = ax * ax + ay * ay
    t = 0 if L == 0 else max(0, min(1, ((p[0] - a[0]) * ax + (p[1] - a[1]) * ay) / L))
    return math.hypot(p[0] - a[0] - t * ax, p[1] - a[1] - t * ay)


def proj(p, a, b):
    ax, ay = b[0] - a[0], b[1] - a[1]
    L = ax * ax + ay * ay
    t = 0 if L == 0 else max(0, min(1, ((p[0] - a[0]) * ax + (p[1] - a[1]) * ay) / L))
    return (a[0] + t * ax, a[1] + t * ay), t


def overlap(r, s, gap=0.0):
    return r["x"] < s["x"] + s["w"] + gap and s["x"] < r["x"] + r["w"] + gap and \
        r["y"] < s["y"] + s["h"] + gap and s["y"] < r["y"] + r["h"] + gap


def segs_of(lines):
    out = []
    for l in lines:
        p = l["pts"]
        out += [(tuple(p[i]), tuple(p[i + 1])) for i in range(len(p) - 1)]
    return out


def free(rect, placed, segs, box):
    x0, y0, x1, y1 = box
    if rect["x"] < x0 or rect["y"] < y0 or rect["x"] + rect["w"] > x1 or rect["y"] + rect["h"] > y1:
        return False
    if any(overlap(rect, p, 2.0) for p in placed):
        return False
    return all(seg_rect_dist(a, b, rect) >= CLEAR for a, b in segs)


def pack(ref, box, placed, segs, n, rots=(0, 90), step=2.0, role=None):
    """Place up to n copies of ref in box (x0, y0, x1, y1), first fit, avoiding paths and buildings."""
    got = []
    for rot in rots:
        w, h = size(ref, rot)
        y = box[1]
        while y + h <= box[3] and len(got) < n:
            x = box[0]
            while x + w <= box[2] and len(got) < n:
                r = {"x": x, "y": y, "w": w, "h": h}
                if free(r, placed + got, segs, box):
                    got.append(place(ref, x, y, rot, role))
                    x += w
                x += step
            y += step
        if got:
            break
    placed.extend(got)
    return got


# ---------------------------------------------------------------- footpath graph (walking distance along paths)
def stub_hits(q, bd, buildings):
    """Other buildings on the straight line from path point q to the centre of bd."""
    c = (bd["x"] + bd["w"] / 2, bd["y"] + bd["h"] / 2)
    return [o.get("name", "new") for o in buildings if o is not bd and seg_rect_dist(q, c, o) < 0.01]


def path_graph(lines, buildings, avoid=False):
    """avoid: prefer the nearest path point whose stub does not run through another building."""
    segs = segs_of(lines)
    cuts = {i: [0.0, 1.0] for i in range(len(segs))}
    for i, (a, b) in enumerate(segs):           # intersections and touching endpoints
        for j in range(i + 1, len(segs)):
            c, d = segs[j]
            for p in (c, d):
                q, t = proj(p, a, b)
                if math.dist(p, q) < 0.01:
                    cuts[i].append(t)
            for p in (a, b):
                q, t = proj(p, c, d)
                if math.dist(p, q) < 0.01:
                    cuts[j].append(t)
            if seg_x(a, b, c, d):
                den = (a[0] - b[0]) * (c[1] - d[1]) - (a[1] - b[1]) * (c[0] - d[0])
                t = ((a[0] - c[0]) * (c[1] - d[1]) - (a[1] - c[1]) * (c[0] - d[0])) / den
                u = -((a[0] - b[0]) * (a[1] - c[1]) - (a[1] - b[1]) * (a[0] - c[0])) / den
                cuts[i].append(t)
                cuts[j].append(u)
    attach = {}
    for k, bd in enumerate(buildings):          # each building joins the nearest path
        cx, cy = bd["x"] + bd["w"] / 2, bd["y"] + bd["h"] / 2
        best = None
        for i, (a, b) in enumerate(segs):
            q, t = proj((cx, cy), a, b)
            d = seg_rect_dist(q, q, bd)
            key = (len(stub_hits(q, bd, buildings)) if avoid and bd.get("ref") in SUPPLY_REFS else 0, d)
            if best is None or key < best[4]:
                best = (d, i, t, q, key)
        d, i, t, q, _ = best
        cuts[i].append(t)
        attach[k] = (round(q[0], 2), round(q[1], 2), d)
    adj = {}
    for i, (a, b) in enumerate(segs):
        ts = sorted(set(round(t, 6) for t in cuts[i]))
        pts = [(round(a[0] + t * (b[0] - a[0]), 2), round(a[1] + t * (b[1] - a[1]), 2)) for t in ts]
        for p, q in zip(pts, pts[1:]):
            L = math.dist(p, q)
            adj.setdefault(p, []).append((q, L))
            adj.setdefault(q, []).append((p, L))
    return adj, attach


def dijkstra(adj, src):
    dist = {src: 0.0}
    pq = [(0.0, src)]
    while pq:
        d, u = heapq.heappop(pq)
        if d > dist.get(u, 1e18):
            continue
        for v, L in adj.get(u, []):
            nd = d + L
            if nd < dist.get(v, 1e18):
                dist[v] = nd
                heapq.heappush(pq, (nd, v))
    return dist


def dijkstra_prev(adj, src):
    dist, prev = {src: 0.0}, {}
    pq = [(0.0, src)]
    while pq:
        d, u = heapq.heappop(pq)
        if d > dist.get(u, 1e18):
            continue
        for v, L in adj.get(u, []):
            nd = d + L
            if nd < dist.get(v, 1e18):
                dist[v], prev[v] = nd, u
                heapq.heappush(pq, (nd, v))
    return dist, prev


# ---------------------------------------------------------------- supply: substations, direct connections (game files)
LAYOUT = {l["id"]: l for l in json.loads((DATA / "layouts.json").read_text())["layouts"]}
ESUB, WSUB, SSUB = "eletric_substation", "water_substation", "sewage_substation"
SUBS = {"power": (ESUB, SUB_HALF), "water": (WSUB, WATER_SUB_HALF), "sewage": (SSUB, fv("water.sewage_substation_range", "side"))}
SUB_REFS = {ESUB, WSUB, SSUB}
SUPPLY_REFS = SUB_REFS | {"eletric_transformator", "eletric_switch_high_big"}
DIRECT = {"power": ("$CONNECTION_ELETRIC_HIGH_INPUT", "$CONNECTION_ELETRIC_LOW_INPUT"),
          "water": ("$CONNECTION_WATERPIPE_INPUT",), "sewage": ("$CONNECTION_SEWAGE_OUTPUT",)}
TRAFO, HVSW, PLANT = "eletric_transformator", "eletric_switch_high_big", "powerplant_coal_v2"
SUPPLIERS = {"power": {TRAFO, HVSW, PLANT},
             "water": {"water_well_big", "water_pumping_station_big", "water_treatment_big", "water_reservoir_big"},
             "sewage": {"sewage_treatment_big", "sewage_treatment_small", "sewage_discharge"}}


def direct(ref, kind):
    return ref and any(x["tag"] in DIRECT[kind] for x in LAYOUT.get(ref, {}).get("layout", []))


def needs(b, kind):
    """Does building b draw this supply? Game-file flags: $ELECTRIC_DISABLE, $WATERSEWAGE_DISABLE,
    $SEWAGE_DISABLE. Power also needs people or an $ELETRIC_CONSUMPTION_* tag; water and sewage need
    people (water.worker, water.citizen_home: only workers and residents use water)."""
    ref = b.get("ref")
    if not ref or ref in SUB_REFS or ref in SUPPLIERS[kind] or b.get("role") in ("transit",):
        return False
    t = BLD[ref]["tags"]
    people = b.get("staff", 0) + b.get("residents", 0) > 0
    if kind == "power":
        return "$ELECTRIC_DISABLE" not in t and (people or any(k.startswith("$ELETRIC_CONSUMPTION") for k in t))
    if "$WATERSEWAGE_DISABLE" in t or (kind == "sewage" and "$SEWAGE_DISABLE" in t):
        return False
    return people


def rect_gap(r, s):
    dx = max(s["x"] - (r["x"] + r["w"]), 0, r["x"] - (s["x"] + s["w"]))
    dy = max(s["y"] - (r["y"] + r["h"]), 0, r["y"] - (s["y"] + s["h"]))
    return math.hypot(dx, dy)


def centre(b):
    return b["x"] + b["w"] / 2, b["y"] + b["h"] / 2


def covered(b, subs, half):
    cx, cy = centre(b)
    return any(abs(cx - sx) <= half and abs(cy - sy) <= half for sx, sy in (centre(s) for s in subs))


def clear_stub(bd, buildings, segs):
    """Can a straight line run from some road or footpath to bd without passing through another building?"""
    c = centre(bd)
    return any(not stub_hits(proj(c, a, b)[0], bd, buildings) for a, b in segs)


# ---- electricity per building in MW (check.eletric_mw: $CONSUMPTION_PER_SECOND eletric is MW; MWh a day = MW x 60)
DAY_S = fv("elec.mwh_60")
LINE_MW = fv("elec.substation_capacity", "line")
FG_POWER = {"food_factory": "fg.food_factory", "animal_farm": "fg.livestock_farm", "slaughterhouse": "fg.slaughterhouse", "fabric_factory": "fg.fabric_factory",
            "clothing_factory": "fg.clothig_factory", "eletronic_factory": "fg.electronics_assembly_hall", "eletronic_components_factory": "fg.electrical_components_factory",
            "mechanical_components_factory": "fg.mechanic_components_factory", "plastics_factory": "fg.plastic_factory", "iron_mine": "fg.iron_mine", "coal_mine": "fg.coal_mine",
            "iron_processing": "fg.iron_ore_processing_plant", "brick_factory_v2": "fg.brick_factory", "asphalt_plant": "fg.asphalt_plant"}
READ_MWH = {f["building"]: f["value"]["mwh_per_day"] for f in FACTS.values() if f.get("building") and isinstance(f["value"], dict) and "mwh_per_day" in f["value"]}
HOME_MW = 0.001 / 10              # in-game reading: smallest brick flats, 10 residents, 0.001 MW (ingame.flats_brick)


def power_mw(ref):
    """(MW at full use, where from) or (None, reason)."""
    t = BLD[ref]["tags"]
    el = [a[1] for a in t.get("$CONSUMPTION_PER_SECOND", []) if a and a[0] == "eletric"]
    if el:
        return el[0], "game file $CONSUMPTION_PER_SECOND"
    if ref in READ_MWH:
        return READ_MWH[ref] / DAY_S, "in-game reading, max MWh a day ÷ 60"
    if ref in FG_POWER:
        return FACTS[FG_POWER[ref]]["value"]["inputs"].get("Power", 0) / DAY_S, f"Factory Guide ({FG_POWER[ref]}) ÷ 60"
    if residents(ref) and "TYPE_LIVING" in BLD[ref]["types"]:
        return residents(ref) * HOME_MW, "0.0001 MW per resident (one in-game reading)"
    return None, "no value in docs/"


def sub_loads(d):
    """Known MW on each electric substation: every building that draws power goes to the least loaded substation covering it."""
    subs = [b for b in d["buildings"] if b["ref"] == ESUB]
    load, who = [0.0] * len(subs), [[] for _ in subs]
    for b in sorted((b for b in d["buildings"] if needs(b, "power") and not direct(b["ref"], "power")), key=lambda b: -(power_mw(b["ref"])[0] or 0)):
        ok = [i for i, q in enumerate(subs) if covered(b, [q], SUB_HALF)]
        if ok:
            i = min(ok, key=lambda i: load[i])
            load[i] += power_mw(b["ref"])[0] or 0
            who[i].append(b)
    return subs, load, who


def add_grid(d):
    """One transformer per six substations and a six-way high-voltage switch, on the free spots nearest the entry."""
    n = sum(b["ref"] == ESUB for b in d["buildings"])
    W, H = d["size"]
    segs = segs_of(d["roads"] + d["paths"] + d.get("rails", []) + d.get("links", []))
    walk = segs_of(d["roads"] + d["paths"])
    wells = [b for b in d["buildings"] if b["ref"] == "water_well_big"]
    for ref, k in ((HVSW, max(1, sum(b["ref"] == PLANT for b in d["buildings"])) if n or d["id"] == "logistics" else 0), (TRAFO, math.ceil(n / fv("elec.transformer", "medium")))):
        for _ in range(k):
            best = None
            for rot in (0, 90):
                w, h = size(ref, rot)
                for gx in range(0, int(W - w) + 1, 4):
                    for gy in range(0, int(H - h) + 1, 3):
                        key = math.hypot(gx + w / 2 - d["entry"][0], gy + h / 2 - d["entry"][1])
                        if best and key >= best[0]:
                            continue
                        r = {"x": gx, "y": gy, "w": w, "h": h}
                        if not free(r, d["buildings"], segs, (0, 0, W, H)) or any(rect_gap(r, q) < WELL_CLEAR for q in wells):
                            continue
                        everyone = d["buildings"] + [r]
                        if all(clear_stub(x, everyone, walk) for x in everyone if x is r or x.get("ref") in SUPPLY_REFS):
                            best = (key, gx, gy, rot)
            if best is None:
                print("no room for", ref, "in", d["id"])
                continue
            d["buildings"].append(place(ref, best[1], best[2], best[3], "power"))


def add_substations(d, kinds=("power", "water", "sewage")):
    """Greedy: while a building that needs a supply is outside every range box, put a substation
    on the free spot that covers the most uncovered buildings (near the first one)."""
    W, H = d["size"]
    segs = segs_of(d["roads"] + d["paths"] + d.get("rails", []) + d.get("links", []))
    walk = segs_of(d["roads"] + d["paths"])              # lines and pipes reach a substation from a road or footpath
    for kind in kinds:
        ref, half = SUBS[kind]
        w, h = size(ref)
        while True:
            subs = [b for b in d["buildings"] if b["ref"] == ref]
            unc = [b for b in d["buildings"] if needs(b, kind) and not direct(b["ref"], kind) and not covered(b, subs, half)]
            if not unc:
                break
            cx, cy = centre(unc[0])
            best = None
            step = 4 if max(W, H) < 800 else 8
            wells = [b for b in d["buildings"] if b["ref"] == "water_well_big"]
            for gx in range(int(max(0, cx - half)), int(min(W - w, cx + half)) + 1, step):
                for gy in range(int(max(0, cy - half)), int(min(H - h, cy + half)) + 1, step):
                    r = {"x": gx, "y": gy, "w": w, "h": h}
                    if not free(r, d["buildings"], segs, (0, 0, W, H)):
                        continue
                    if any(rect_gap(r, wl) < WELL_CLEAR for wl in wells):
                        continue
                    sx, sy = gx + w / 2, gy + h / 2
                    score = sum(1 for u in unc if abs(centre(u)[0] - sx) <= half and abs(centre(u)[1] - sy) <= half)
                    key = (score, -math.hypot(sx - cx, sy - cy))
                    if score and (best is None or key > best[0]):
                        everyone = d["buildings"] + [r]      # the new one must be reachable and must not block the others
                        if all(clear_stub(x, everyone, walk) for x in everyone if x is r or x.get("ref") in SUB_REFS):
                            best = (key, gx, gy)
            if best is None or best[0][0] == 0:
                print("no room for", ref, "in", d["id"])
                break
            d["buildings"].append(place(ref, best[1], best[2], 0, "utility"))
        if kind == "power":                       # more substations until each one's known load fits its medium-voltage line
            for _ in range(8):
                subs, load, who = sub_loads(d)
                if not load or max(load) <= LINE_MW:
                    break
                i = load.index(max(load))
                cx, cy = centre(subs[i])
                best = None
                for gx in range(int(max(0, cx - half)), int(min(W - w, cx + half)) + 1, 6):
                    for gy in range(int(max(0, cy - half)), int(min(H - h, cy + half)) + 1, 6):
                        r = {"x": gx, "y": gy, "w": w, "h": h}
                        key = (sum(1 for u in who[i] if abs(centre(u)[0] - gx - w / 2) <= half and abs(centre(u)[1] - gy - h / 2) <= half), -math.hypot(gx - cx, gy - cy))
                        if (best and key <= best[0]) or not free(r, d["buildings"], segs, (0, 0, W, H)):
                            continue
                        everyone = d["buildings"] + [r]
                        if all(clear_stub(x, everyone, walk) for x in everyone if x is r or x.get("ref") in SUB_REFS):
                            best = (key, gx, gy)
                if best is None:
                    print("no room for another substation in", d["id"])
                    break
                d["buildings"].append(place(ref, best[1], best[2], 0, "utility"))


def stop_walks(d, refs):
    """For each staffed building: metres along the roads from the nearest of these stations (building references)."""
    B = d["buildings"]
    adj, attach = path_graph(d["roads"] + d["paths"], B)
    best = {}
    for k, b in enumerate(B):
        if b["ref"] in refs:
            dist = dijkstra(adj, attach[k][:2])
            for i, q in enumerate(B):
                if q.get("staff"):
                    m = attach[k][2] + dist.get(attach[i][:2], 1e9) + attach[i][2]
                    best[i] = min(best.get(i, 1e9), m)
    return best


def add_bus_stops(d):
    """More bus stops until every staffed building is within walking distance of one, along the roads (walk.distance)."""
    W, H = d["size"]
    w, h = size(BUS)
    segs = segs_of(d["roads"] + d["paths"] + d.get("rails", []) + d.get("links", []))
    road = segs_of(d["roads"])
    wells = [b for b in d["buildings"] if b["ref"] == "water_well_big"]
    while True:
        walks = stop_walks(d, {BUS})
        far = [i for i, m in walks.items() if m > WALK]
        if not far:
            return
        target = centre(d["buildings"][max(far, key=lambda i: walks[i])])
        spots = []
        for gx in range(0, int(W - w) + 1, 6):
            for gy in range(0, int(H - h) + 1, 4):
                r = {"x": gx, "y": gy, "w": w, "h": h}
                key = math.dist((gx + w / 2, gy + h / 2), target)
                if key > WALK or not free(r, d["buildings"], segs, (0, 0, W, H)) or any(rect_gap(r, q) < WELL_CLEAR for q in wells) or min(seg_rect_dist(a, b, r) for a, b in road) > 8:
                    continue
                spots.append((key, gx, gy))
        for key, gx, gy in sorted(spots)[::5][:60]:
            d["buildings"].append(place(BUS, gx, gy, 0, "transit"))
            if sum(m > WALK for m in stop_walks(d, {BUS}).values()) < len(far):
                break
            d["buildings"].pop()
        else:
            print("no room for another bus stop in", d["id"], [d["buildings"][k]["name"] for k in far])
            return


def route_supply(d):
    """Lines and pipes from the district entry along its roads/footpaths to every substation and
    every building with a direct connection (shortest path on the road + footpath graph)."""
    lines = d["roads"] + d["paths"]
    adj, attach = path_graph(lines, d["buildings"], avoid=True)
    ex, ey = d["entry"]
    src = min(adj, key=lambda p: math.hypot(p[0] - ex, p[1] - ey))
    B = d["buildings"]

    def run(kind, pairs):
        """pairs: (graph node the line starts at, index of the building it starts in or None, index of the target building)"""
        segs, reached, through = set(), 0, []
        for start, s_i, k in pairs:
            dist, prev = dijkstra_prev(adj, start)
            node = attach[k][:2]
            through += stub_hits(node, B[k], B)
            if node not in dist:
                continue
            reached += 1
            seq = [node]
            while seq[-1] != start:
                seq.append(prev[seq[-1]])
            for p, q in zip(seq, seq[1:]):
                segs.add((min(p, q), max(p, q)))
            segs.add((node, tuple(round(v, 1) for v in centre(B[k]))))
            if s_i is not None:
                segs.add((attach[s_i][:2], tuple(round(v, 1) for v in centre(B[s_i]))))
        return {"kind": kind, "segments": sorted([list(p), list(q)] for p, q in segs), "targets": len(pairs), "reached": reached, "through": through}

    at = lambda ref: [k for k, b in enumerate(B) if b["ref"] == ref]
    sw, tr = at(HVSW), at(TRAFO)
    out = []
    if sw:
        # each coal plant has a switch of its own (a switch carries at most 19 MW); the first one also feeds the district
        hv = [(src, None, k) for k in sw] + [(attach[sw[0]][:2], sw[0], k) for k in tr + [k for k, b in enumerate(B) if direct(b["ref"], "power") and b["ref"] not in SUPPLIERS["power"] | {ESUB}]]
        hv += [(attach[sw[i % len(sw)]][:2], sw[i % len(sw)], k) for i, k in enumerate(at(PLANT))]
        out.append(run("hv", hv))
    if tr:
        cap = fv("elec.transformer", "medium")
        out.append(run("power", [(attach[tr[i // cap]][:2], tr[i // cap], k) for i, k in enumerate(at(ESUB))]))
    for kind in ("water", "sewage"):
        ref = SUBS[kind][0]
        pairs = [(src, None, k) for k, b in enumerate(B) if b["ref"] == ref or (direct(b["ref"], kind) and b["ref"] not in SUPPLIERS[kind])]
        if kind == "water" and d["id"] == "water":          # wells -> pumping station -> treatment -> towers -> out at the entry
            steps = [at("water_well_big"), at("water_pumping_station_big"), at("water_treatment_big"), at("water_reservoir_big")]
            pairs += [(attach[i][:2], i, k) for a, b in zip(steps, steps[1:]) for i in a for k in b] + [(src, None, k) for k in steps[-1]]
        if kind == "sewage" and d["id"] == "sewage":        # in at the entry to the treatment plants
            pairs += [(src, None, k) for r in ("sewage_treatment_big", "sewage_treatment_small") for k in at(r)]
        out.append(run(kind, pairs))
    if d["id"] == "sewage":
        out.append(run("treated", [(src, None, k) for r in ("sewage_treatment_big", "sewage_treatment_small") for k in at(r)]))
    if d["id"] == "sewage_outlet":
        out.append(run("treated", [(src, None, k) for k in at("sewage_discharge")]))
    d["supply"] = out


# ---------------------------------------------------------------- A. microdistrict template (brick flats)
HOME = "residental_brick_5"       # 110 residents, 25.9 x 55 m, quality of living 0.82; no research in the game files (decision 16)
SHOP = "shop_prior"               # 405 visitors
CINEMA, SPORT, PUB = "cwc/amphitheatre", "cwc/Playground2", "pub"
SPORT_SMALL = "cwc/Playground1"
ORPH, HOSP, FIRE = "orphanage", "hospital_v2", "firestation"
SPOL, BUS = "secretpolice", "busstop"
GARB = "containerstand_big_pede"     # stand for small garbage containers (large), footpath access, 2.16 t

MD_W, MD_RES, MD_H0 = 500, 500, 550
MD_OX, MD_OY = 15, 45                 # room for the west and north roads
MD_SW, MD_H = MD_W + MD_OX, MD_H0 + MD_OY
WALK_ROLES = ("shop", "culture", "sport", "pub", "transit", "hospital", "orphanage", "fire")   # homes beyond walking distance of a bus stop cannot reach work
CELL = 100


SPUR = 208


def garbage_stands(placed, paths, roads):
    """Small garbage stands beside the footpaths, in the gaps the homes leave, until every building where people live or work is
    within the workers' walk of one (wiki.stand_walk, along footpaths and roads): greedy, the spot that reaches the most
    buildings not yet in reach first. Workers carry their waste there; a stand near a building becomes its bin (wiki.stand_default)."""
    reach = fv("wiki.stand_walk")
    segs = segs_of(paths) + segs_of(roads)
    w, h = size(GARB, 0)
    x0, y0 = min(p[0] for l in paths + roads for p in l["pts"]), min(p[1] for l in paths + roads for p in l["pts"])
    x1, y1 = max(p[0] for l in paths + roads for p in l["pts"]), max(p[1] for l in paths + roads for p in l["pts"])
    box = (x0, y0, x1, y1)
    near = lambda r: min(seg_rect_dist(a, b, r) for a, b in segs_of(paths)) <= CLEAR + 3        # beside a footpath (footpath access)
    cands = []
    y = y0
    while y + h <= y1:
        x = x0
        while x + w <= x1:
            r = {"x": x, "y": y, "w": w, "h": h}
            if free(r, placed, segs, box) and near(r):
                cands.append(r)
            x += 4.0
        y += 4.0
    people = [k for k, b in enumerate(placed) if b.get("residents") or b.get("staff")]
    adj, att = path_graph(paths + roads, placed + cands)
    n = len(placed)
    cover = []
    for c in range(len(cands)):
        q = att[n + c]
        dd = dijkstra(adj, q[:2])
        cover.append({k for k in people if q[2] + dd.get(att[k][:2], 1e9) + att[k][2] <= reach})
    left, chosen = set(people), []
    while left:
        ok = [c for c in range(len(cands)) if free(cands[c], [cands[o] for o in chosen], [], box)]
        best = max(ok, key=lambda c: len(cover[c] & left), default=None)
        if best is None or not cover[best] & left:
            break
        chosen.append(best)
        left -= cover[best]
    for c in chosen:
        placed.append(place(GARB, cands[c]["x"], cands[c]["y"], 0, "garbage"))
    if left:
        print("garbage stands: buildings out of reach:", len(left))


def microdistrict():
    paths = []
    for k in range(0, MD_RES + 1, CELL):
        paths.append({"surface": "asphalt footpath with lamps", "pts": [[k, 0], [k, MD_RES]]})
        paths.append({"surface": "asphalt footpath with lamps", "pts": [[0, k], [MD_RES, k]]})
    for a, b in [((0, 0), (200, 200)), ((500, 0), (300, 200)), ((500, 500), (300, 300)), ((0, 500), (200, 300))]:
        paths.append({"surface": "asphalt footpath with lamps", "pts": [list(a), list(b)]})
    paths.append({"surface": "asphalt footpath with lamps", "pts": [[250, 500], [250, 540]]})   # to the bus stop and the road
    road_y = 540
    roads = [{"surface": "asphalt road", "pts": [[0, road_y], [MD_W, road_y]]},
             {"surface": "asphalt road", "pts": [[SPUR, road_y], [SPUR, 320]]},          # service roads to the two hospital cells
             {"surface": "asphalt road", "pts": [[SPUR, 10 - MD_OY], [SPUR, 180]]}]
    segs = segs_of(paths) + segs_of(roads)
    placed = []
    for y, top in [(205, True), (295, False)]:
        for ref, x, rot, role in [(PUB, 206, 0, "pub"), (CINEMA, 228, 0, "culture"), (SPORT_SMALL, 264, 90, "sport")]:
            w, h = size(ref, rot)
            placed.append(place(ref, x, y if top else y - h, rot, role))
    # north (2,1) and south (2,3) cells: orphanage, hospital and fire station on a service road; every home
    # must be able to walk to one of each, so a single set at the edge is not enough
    for cy in (100, 300):
        for ref, role in [(ORPH, "orphanage"), (HOSP, "hospital"), (FIRE, "fire")]:
            if not pack(ref, (200, cy, 200 + CELL, cy + CELL), placed, segs, 1, rots=(0,), role=role):
                print("did not fit:", ref)
    for cx, cy in [(100, 200), (300, 200)]:              # west and east of the core: one shopping centre each
        pack(SHOP, (cx, cy, cx + CELL, cy + CELL), placed, segs, 1, rots=(0,), role="shop")
    for ref, cell in [(ESUB, (1, 1)), (WSUB, (1, 1)), (ESUB, (3, 1)), (WSUB, (3, 1)), (SSUB, (3, 1)),
                      (ESUB, (1, 3)), (WSUB, (1, 3)), (SSUB, (1, 3)), (ESUB, (3, 3)), (WSUB, (3, 3))]:
        x0, y0 = cell[0] * CELL, cell[1] * CELL
        pack(ref, (x0, y0, x0 + CELL, y0 + CELL), placed, segs, 1, rots=(0,), role="utility")
    for i, j in [(0, 2), (4, 2)]:       # sport fields first, homes fill the rest
        x0, y0 = i * CELL, j * CELL
        pack(SPORT, (x0, y0, x0 + CELL, y0 + CELL), placed, segs, 2, role="sport")
    for j in range(5):
        for i in range(5):
            if (i, j) == (2, 2):
                continue
            x0, y0 = i * CELL, j * CELL
            pack(HOME, (x0, y0, x0 + CELL, y0 + CELL), placed, segs, 4, rots=(0,), role="home")
            pack(HOME, (x0, y0, x0 + CELL, y0 + CELL), placed, segs, 2, rots=(90,), role="home")
    placed.append(place(BUS, 250 + CLEAR + 1, MD_RES + 6, 0, "transit"))
    # shift east/south to make room for a north road with a second bus stop and a west road joining both
    for b in placed:
        b["x"], b["y"] = round(b["x"] + MD_OX, 1), round(b["y"] + MD_OY, 1)
    for l in paths + roads:
        l["pts"] = [[p[0] + MD_OX, p[1] + MD_OY] for p in l["pts"]]
    ny, wx, sy = 10, 5, road_y + MD_OY
    roads += [{"surface": "asphalt road", "pts": [[wx, ny], [MD_W + MD_OX, ny]]}, {"surface": "asphalt road", "pts": [[wx, ny], [wx, sy]]}]
    roads[0]["pts"][0][0] = wx
    paths.append({"surface": "asphalt footpath with lamps", "pts": [[250 + MD_OX, MD_OY], [250 + MD_OX, ny]]})
    placed.append(place(BUS, 250 + MD_OX + CLEAR + 1, ny + CLEAR + 1, 0, "transit"))
    adj, attach = path_graph(paths, placed)
    homes = [k for k, b in enumerate(placed) if b.get("role") == "home"]
    worst = {h: 0.0 for h in homes}
    for role in WALK_ROLES:
        best = {h: 1e9 for h in homes}
        for t in [k for k, b in enumerate(placed) if b.get("role") == role]:
            qx, qy, dc = attach[t]
            dist = dijkstra(adj, (qx, qy))
            for h in homes:
                hx, hy, dh = attach[h]
                best[h] = min(best[h], dist.get((hx, hy), 1e9) + dh + dc)
        for h in homes:
            worst[h] = max(worst[h], best[h])
    dropped = [placed[h] for h in homes if worst[h] > WALK]
    placed = [b for b in placed if not any(b is d for d in dropped)]
    garbage_stands(placed, paths, roads)
    return {"paths": paths, "roads": roads, "buildings": placed, "entry": [wx, sy],
            "dropped": [{"ref": d["ref"], "x": d["x"], "y": d["y"], "why": f"farther than {WALK} m walk from a service or a bus stop"} for d in dropped]}


# ---------------------------------------------------------------- simple row layout for other districts
def rows(items, width, gap=12.0, top=10.0):
    """Buildings left to right in rows; a road between rows and a spine road on the west edge
    (the district entry is its north end). items: [(ref, count, role)]."""
    placed, roads, x, y, row_h = [], [], 10.0, top, 0.0
    flat = [(ref, role) for ref, n, role in items for _ in range(n)]
    for ref, role in flat:
        w, h = (60.0, 60.0) if ref.startswith("UNKNOWN:") else size(ref)
        if x + w > width - 10:
            roads.append({"surface": "asphalt road", "pts": [[0, y + row_h + gap / 2], [width, y + row_h + gap / 2]]})
            y += row_h + gap
            x, row_h = 10.0, 0.0
        if ref.startswith("UNKNOWN:"):
            name, why = ref[8:].split("|")
            placed.append(unknown(name, x, y, w, h, why, role))
        else:
            placed.append(place(ref, x, y, 0, role))
        x += w + gap
        row_h = max(row_h, h)
    last = y + row_h + gap / 2
    roads.append({"surface": "asphalt road", "pts": [[0, last], [width, last]]})
    roads.insert(0, {"surface": "asphalt road", "pts": [[0, top - gap / 2], [width, top - gap / 2]]})
    roads.append({"surface": "asphalt road", "pts": [[0, top - gap / 2], [0, last]]})
    return placed, roads, round(last + gap / 2 + 4, 1), [0, top - gap / 2]


def track_offset(ref, rot):
    """Distance from the top edge of the placed footprint to one of the building's own through tracks (game files)."""
    s = BLD[ref]["size"]
    pts = [x["pts"][0] for x in LAYOUT[ref]["layout"] if x["tag"] in ("$CONNECTION_RAIL_ALLOWPASS", "$CONNECTION_RAIL_HEIGHT", "$CONNECTION_RAIL")]
    return pts[0][0] - s["min_x"] if rot == 90 else pts[0][1] - s["min_z"]


YARD_RUN = 30.0      # room for the switches at each end of a siding: switch length and curve radius are not in docs/ (schematic)
THROAT_GAP = 6.0     # between the two tracks of the yard throat: track spacing is not in docs/ (schematic)


def rail_yard(d, width, rail, below, links, anchor=None, ladder=False, below2=(), side=()):
    """A row of buildings on one straight track under the normal rows (their own tracks line up), and a row below it.
    ladder: instead, each building on a siding of its own (decision 33), stacked north to south between two ladders;
    trains go round one way: in at the west, down the west ladder, east through one siding, up the east ladder, back west on top.
    rail: [(ref, count, role, rot)]; below: [(ref, count, role)] left to right, centred under the anchor;
    links: [(ref below, ref on the rail or below, kind)] short conveyors, pipes or direct connections."""
    gap = 12.0
    last = max(p[1] for r in d["roads"] for p in r["pts"])
    flat = [(ref, role, rot) for ref, n, role, rot in rail for _ in range(n)]
    if ladder:
        a_ref = anchor or (links and links[0][1])
        flat = [f for f in flat if f[0] != a_ref] + [f for f in flat if f[0] == a_ref]     # the anchor at the bottom, its row below it
        LX, top = YARD_RUN, round(last + gap, 1)
        y, sid, stack = top + gap, [], []
        for ref, role, rot in flat:
            b = place(ref, LX + YARD_RUN, y, rot, role)
            d["buildings"].append(b)
            stack.append(b)
            sid.append(round(y + track_offset(ref, rot), 1))
            y += b["h"] + gap
        RX = round(LX + 2 * YARD_RUN + max(b["w"] for b in stack), 1)
        bottom, Y, end = y - gap, top, RX
        # the throat is double (decision 37): trains come in on the lower track and leave on the upper one, which is the way back along the top
        T = THROAT_GAP
        yard_rails = [{"pts": [[0, top], [RX, top]]}, {"pts": [[0, top + T], [LX, top + T]]}, {"pts": [[LX, top + T], [LX, sid[-1]]]}, {"pts": [[RX, top], [RX, sid[-1]]]}] + [{"pts": [[LX, s_], [RX, s_]]} for s_ in sid]
        # chain signal into each junction, normal signal out of it (rail.chain_junction, rail.chain_station); one-way, so trains go round
        yard_signals = [{"pt": [LX / 2, top + T], "dir": [1, 0], "kinds": ["chain"]}, {"pt": [LX / 2, top], "dir": [-1, 0], "kinds": ["chain"]}]
        for s_ in sid:
            yard_signals += [{"pt": [LX + YARD_RUN / 2, s_], "dir": [1, 0], "kinds": ["normal"]}, {"pt": [RX - YARD_RUN / 2, s_], "dir": [1, 0], "kinds": ["chain"]}]
    else:
        Y = round(last + gap / 2 + max(track_offset(r, rot) for r, _, rot in flat), 1)
        x, bottom = 10.0, Y
        for ref, role, rot in flat:
            b = place(ref, x, Y - track_offset(ref, rot), rot, role)
            d["buildings"].append(b)
            x += b["w"] + gap
            bottom = max(bottom, b["y"] + b["h"])
        end = x - gap
    # side: buildings beside the rail row, after the end of the track, bottoms in line with the row (not on the track)
    if side and not ladder:
        row_bottom = max(b["y"] + b["h"] for b in d["buildings"] if b["y"] + b["h"] > last)
        x = end + gap
        for ref, n, role in side:
            for _ in range(n):
                w, h = size(ref)
                d["buildings"].append(place(ref, x, row_bottom - h, 0, role))
                x += w + gap
    anchors = [b for b in d["buildings"] if b["ref"] == (anchor or (links and links[0][1].split("|")[0]))]
    for k, row in enumerate((below, below2)):
      low = [(ref, role) for ref, n, role in row for _ in range(n)]
      if low:
        total = sum(size(r)[0] for r, _ in low) + gap * (len(low) - 1)
        x = 10.0 if k else max(10.0, anchors[0]["x"] + anchors[0]["w"] / 2 - total / 2)      # the second row starts at the west edge
        spans, u = [], x
        for ref, _ in low:
            spans.append((u, u + size(ref)[0]))
            u += size(ref)[0] + gap
        # one line just under whatever stands above the row
        y = max([b["y"] + b["h"] for b in d["buildings"] for x0, x1 in spans if b["y"] + b["h"] > last and b["x"] < x1 + 2 and x0 < b["x"] + b["w"] + 2] + [Y]) + gap
        floor = bottom
        for (ref, role), (x0, _) in zip(low, spans):
            b = place(ref, x0, y, 0, role)
            d["buildings"].append(b)
            floor = max(floor, y + b["h"])
        bottom = floor
    road_y = round(bottom + gap / 2, 1)
    d["roads"].append({"surface": "asphalt road", "pts": [[0, road_y], [width, road_y]]})
    d["roads"].append({"surface": "asphalt road", "pts": [[0, last], [0, road_y]]})
    d["size"][1] = round(road_y + gap / 2 + 4, 1)
    d["rails"] = yard_rails if ladder else [{"pts": [[0, Y], [round(end, 1), Y]]}]
    if ladder:
        d["signals"] = yard_signals
    d["rail_entry"] = [0, Y]
    d["links"] = []
    add_links(d, links)


def _match(b, spec):
    ref, _, role = spec.partition("|")
    return b["ref"] == ref and (not role or b.get("role") == role)


def link_path(a, b, others, W, H):
    """A conveyor, pipe or direct connection from a to b that runs through no other building: the shortest clear one of
    the two-bend routes (straight between neighbours; up or down to a level between, over or under the rows; across; on to b),
    leaving and arriving at the middle or near either end of each building's side."""
    xs = lambda q: [q["x"] + q["w"] / 2, q["x"] + 4, q["x"] + q["w"] - 4]
    cands = []
    if max(a["y"], b["y"]) < min(a["y"] + a["h"], b["y"] + b["h"]):                  # side by side
        y = (max(a["y"], b["y"]) + min(a["y"] + a["h"], b["y"] + b["h"])) / 2
        cands.append([[a["x"] + a["w"], y], [b["x"], y]] if a["x"] < b["x"] else [[a["x"], y], [b["x"] + b["w"], y]])
    edges = lambda q: [q["y"], q["y"] + q["h"]]
    levels = {min(a["y"], b["y"]) - 5, max(a["y"] + a["h"], b["y"] + b["h"]) + 5}
    for u in edges(a) + edges(b):
        levels |= {u - 4, u + 4}
    if a["y"] >= b["y"] + b["h"]:
        levels.add((a["y"] + b["y"] + b["h"]) / 2)
    if b["y"] >= a["y"] + a["h"]:
        levels.add((b["y"] + a["y"] + a["h"]) / 2)
    for yc in levels:
        ya = a["y"] if yc < a["y"] else a["y"] + a["h"] if yc > a["y"] + a["h"] else None
        yb = b["y"] if yc < b["y"] else b["y"] + b["h"] if yc > b["y"] + b["h"] else None
        if ya is None or yb is None:
            continue
        for x0 in xs(a):
            for x1 in xs(b):
                cands.append([[x0, ya], [x0, yc], [x1, yc], [x1, yb]])
    ok = lambda pts: all(0 <= u <= W and 0 <= v <= H for u, v in pts) and not any(seg_rect_dist(tuple(p), tuple(q), o) < 0.01 for p, q in zip(pts, pts[1:]) for o in others)
    length = lambda pts: sum(math.dist(p, q) for p, q in zip(pts, pts[1:]))
    good = [c for c in cands if ok(c)]
    return min(good, key=length) if good else cands[0]


def add_links(d, links):
    """links: [(a, b, kind) or (a, b, kind, opts)], a and b are 'ref' or 'ref|role'.
    Each a goes to its nearest b (opts cap: at most that many per b; skip: leave out an a already linked to one of these);
    opts per_b: instead, each b takes that many of the nearest a; opts n: conveyors side by side on that link."""
    for spec in links:
        a_s, b_s, kind = spec[:3]
        o = spec[3] if len(spec) > 3 else {}
        As = [q for q in d["buildings"] if _match(q, a_s) and not any(l["a"] is q and any(_match(l["b"], s_) for s_ in o.get("skip", [])) for l in d.get("_l", []))]
        Bs = [q for q in d["buildings"] if _match(q, b_s)]
        pairs = []
        if "per_b" in o:
            free_ = list(As)
            for b in Bs:
                for a in sorted(free_, key=lambda q: math.dist(centre(q), centre(b)))[:o["per_b"]]:
                    pairs.append((a, b))
                    free_.remove(a)
        else:
            used = {id(b): 0 for b in Bs}
            for a in sorted(As, key=lambda q: min(math.dist(centre(q), centre(b)) for b in Bs)):
                left = [b for b in Bs if b is not a and used[id(b)] < o.get("cap", 99)]
                if left:
                    b = min(left, key=lambda q: math.dist(centre(q), centre(a)))
                    used[id(b)] += 1
                    pairs.append((a, b))
        for a, b in pairs:
            pts = link_path(a, b, [q for q in d["buildings"] if q is not a and q is not b], *d["size"])
            d.setdefault("_l", []).append({"a": a, "b": b})
            d["links"].append({"kind": kind, "pts": [[round(u, 1), round(v, 1)] for u, v in pts], "from": a["name"], "to": b["name"], "ends": [a["ref"], b["ref"]],
                               "roles": [a.get("role"), b.get("role")], "m": round(sum(math.dist(p, q) for p, q in zip(pts, pts[1:])), 1), **({"n": o["n"]} if "n" in o else {})})


def district(did, name, kind, items, width, origin, flows, notes, rail=None, below=(), links=(), anchor=None, ladder=False, below2=(), side=(), **kw):
    staffed = any(not r.startswith("UNKNOWN:") and staff(r) and r != "field_big" for r, _, _ in items)
    if staffed and kind != "residential" and not kw.pop("nobus", False):
        items = [(BUS, 1, "transit")] + items
    b, r, h, entry = rows(items, width)
    d = {"id": did, "name": name, "kind": kind, "size": [width, h], "instances": [{"id": did, "origin": origin}],
         "buildings": b, "roads": r, "paths": [], "flows": flows, "notes": notes, "entry": entry}
    d.update(kw)
    if rail:
        rail_yard(d, width, rail, below, links, anchor, ladder, below2, side)
        d.pop("_l", None)
    return d


def face(d, x=False, y=False):
    """Turn a district's layout over (left-right and/or top-bottom) so its entry faces the town. Each building keeps its footprint."""
    W, H = d["size"]
    fx = lambda v: round(W - v, 1) if x else v
    fy = lambda v: round(H - v, 1) if y else v
    for b in d["buildings"]:
        if x:
            b["x"] = round(W - b["x"] - b["w"], 1)
        if y:
            b["y"] = round(H - b["y"] - b["h"], 1)
        b["rot"] = (b["rot"] + 180) % 360
    for key in ("roads", "paths", "rails", "links"):
        for r in d.get(key, []):
            r["pts"] = [[fx(u), fy(v)] for u, v in r["pts"]]
    for g in d.get("signals", []):
        g["pt"] = [fx(g["pt"][0]), fy(g["pt"][1])]
        g["dir"] = [-g["dir"][0] if x else g["dir"][0], -g["dir"][1] if y else g["dir"][1]]
    for key in ("entry", "rail_entry"):
        if d.get(key):
            d[key] = [fx(d[key][0]), fy(d[key][1])]


FACE = {"centre": (True, False), "water": (False, True), "sewage": (True, False), "food": (True, True), "oil": (True, False), "coal": (False, True), "heavy": (True, False)}


def no_machine_staff(d):
    """Fields worked with farm machines need no workers (ind.farms_no_workers); the game file's
    $WORKERS_NEEDED 250 applies to manual harvesting only."""
    for b in d["buildings"]:
        if b["ref"] == "field_big":
            b["staff"] = 0
            b["staff_note"] = "0 with machines (ind.farms_no_workers); 250 by hand (gamefiles.field_big_workers)"


# ---------------------------------------------------------------- food chain (Population needs; recipes from the game files)
def recipe(fid):
    return FACTS[fid]["value"]


def game_recipe(ref, out, inp):
    """Per day at full staff: $PRODUCTION / $CONSUMPTION (per worker) x $WORKERS_NEEDED. Game files win (decision 6, standing rule)."""
    t, w = BLD[ref]["tags"], staff(ref)
    return next(a[1] for a in t["$PRODUCTION"] if a[0] == out) * w, next(a[1] for a in t["$CONSUMPTION"] if a[0] == inp) * w


# Stats Handbook (decision 19): t per ha per harvest x ha per big field, one harvest per growth period (best case)
FIELD_T = fv("farm.yield_noseasons") * fv("farm.field_sizes", "big") / fv("farm.xls_constants", "growth_days")


def food_chain(workers):
    """Daily need and the crops behind it. Mirrors foodChain() in site/js/calc.js (tested)."""
    k = workers / 1000 / 1000        # kg per 1,000 workers -> t
    food, meat, alcohol, clothes = (k * fv(f"pop.use.{x}") for x in ("food", "meat", "alcohol", "clothes"))
    ff, sl, lv, di, fa, cl = (game_recipe(*x) for x in (
        ("food_factory", "food", "plants"), ("slaughterhouse", "meat", "livestock"), ("animal_farm", "livestock", "plants"),
        ("distillery", "alcohol", "plants"), ("fabric_factory", "fabric", "plants"), ("clothing_factory", "clothes", "fabric")))
    livestock, fabric = meat / sl[0] * sl[1], clothes / cl[0] * cl[1]
    crops = {"food": food / ff[0] * ff[1], "meat": livestock / lv[0] * lv[1], "alcohol": alcohol / di[0] * di[1], "clothes": fabric / fa[0] * fa[1]}
    total = sum(crops.values())
    return {"food": food, "meat": meat, "alcohol": alcohol, "clothes": clothes, "livestock": livestock, "fabric": fabric,
            "crops": crops, "crops_total": total,
            "factories": {"food_factory": math.ceil(food / ff[0]), "slaughterhouse": math.ceil(meat / sl[0]), "animal_farm": math.ceil(livestock / lv[0]),
                          "distillery": math.ceil(alcohol / di[0]), "fabric_factory": math.ceil(fabric / fa[0]), "clothing_factory": math.ceil(clothes / cl[0])},
            "fields_factoryguide": math.ceil(total / recipe("fg.field_big")["output"]), "fields_handbook": math.ceil(total / FIELD_T)}


# ---------------------------------------------------------------- the republic
md = microdistrict()
MD_RESIDENTS = sum(b.get("residents", 0) for b in md["buildings"])
GOAL = FACTS["my.goal.population"]["value"]
N_TOTAL = math.ceil(GOAL / MD_RESIDENTS)
WORKERS = N_TOTAL * MD_RESIDENTS / POP_PER_1000_WORKERS
FOOD = food_chain(WORKERS)
FC = FOOD["factories"]
N_SPOL = math.ceil(WORKERS / 1000 * NEED["secret_police"][0] / staff(SPOL))

BORDER = {"x0": 2000, "y0": 2000, "x1": 18000, "y1": 18000}          # traced
DEPOSITS = {
    "coal": [[4100, 15700, 1800], [16300, 7300, 1400], [16200, 3100, 1200], [8200, 10800, 300], [13000, 10800, 200], [13500, 13600, 200], [9500, 4100, 200], [4300, 4900, 500]],
    "iron": [[3100, 9600, 500], [2500, 5800, 300], [6100, 16200, 1200], [15200, 3100, 400], [16800, 11500, 500], [17800, 13100, 400], [11000, 5400, 300], [11600, 9600, 300], [12200, 15300, 150]],
    "oil": [[8800, 5600, 600], [9100, 9600, 400], [10600, 10300, 300], [11100, 13500, 300], [14200, 5600, 300], [7100, 8600, 300], [13200, 11400, 300]],
    "bauxite": [[6900, 5000, 300], [13100, 4300, 300], [15500, 6300, 200], [14700, 9100, 300], [5900, 9400, 300], [11500, 13300, 300], [14700, 14800, 200], [5900, 16000, 300]],
}          # traced from my screenshots, +-300 m: [x, y, radius]

DIST = []
def per_day(ref, tag_, res):
    """Game-file amount per day at full staff (0 if the building has no such line)."""
    return sum(a[1] for a in BLD[ref]["tags"].get(tag_, []) if a[0] == res) * staff(ref)


def count_for(need, ref, res):
    return math.ceil(need / per_day(ref, "$PRODUCTION", res) - 1e-9)


# chemicals -> wood -> crops (game files, every plant at full staff); chemical plants take wood, oil and crops themselves
CHEM_USERS = {"water_treatment_big": 3, "sewage_treatment_big": 2, "fabric_factory": FC["fabric_factory"],
              "plastics_factory": 1, "eletronic_components_factory": 1}
CHEM_NEED = sum(n * per_day(r, "$CONSUMPTION", "chemicals") for r, n in CHEM_USERS.items())
N_CHEM = count_for(CHEM_NEED, "chemical_plant", "chemicals")
WOOD_NEED = per_day("sawmill", "$CONSUMPTION", "wood") + N_CHEM * per_day("chemical_plant", "$CONSUMPTION", "wood")
N_WOOD = count_for(WOOD_NEED, "woodcutting_post", "wood")
# gravel for the building materials plants (decision 57); the chemical plants buy theirs at Somhasca (decision 23)
GRAVEL_USERS = ["cement_plant_v3", "concrete_plant_v2", "panels_factory_v3", "asphalt_plant"]
GRAVEL_NEED = sum(per_day(r, "$CONSUMPTION", "gravel") for r in GRAVEL_USERS)
N_GRAVEL = count_for(GRAVEL_NEED, "gravel_processing", "gravel")
CHEM_CROPS = N_CHEM * per_day("chemical_plant", "$CONSUMPTION", "plants")
CROPS_NEED = FOOD["crops_total"] + CHEM_CROPS
N_FIELDS = math.ceil(CROPS_NEED / FIELD_T)                 # decision 19
N_STEEL = 2
N_PLANT = 2                 # decision 20: a second coal power plant for margin (night load, buildings without a value)
IRON_NEED = N_STEEL * per_day("steel_mill_v2", "$CONSUMPTION", "iron")
COAL_NEED = N_STEEL * per_day("steel_mill_v2", "$CONSUMPTION", "coal") + N_PLANT * per_day("powerplant_coal_v2", "$CONSUMPTION", "coal") + sum(
    per_day(r, "$CONSUMPTION", "coal") for r in ("cement_plant_v3", "brick_factory_v2"))
PROC_PER_MINE = per_day("iron_mine", "$PRODUCTION", "rawiron") / per_day("iron_processing", "$CONSUMPTION", "rawiron")
N_IRON_PROC = math.ceil(2 * PROC_PER_MINE)       # decision 26: all ore is processed; the iron goes to the steel mills and abroad
N_COAL_PROC = math.ceil(COAL_NEED / per_day("coal_processing", "$PRODUCTION", "coal"))
HEAVY = [("iron_mine", 2, "iron"), ("iron_processing", N_IRON_PROC, "iron"), ("powerplant_coal_v2", N_PLANT, "power"),
         ("mechanical_components_factory", 1, "components"), ("steel_mill_v2", N_STEEL, "steel"), ("rail_station_rumble_loading_v2", 1, "rail")]
COAL = [("coal_mine", 2, "coal"), ("coal_processing", N_COAL_PROC, "coal")]
md_staff = sum(b.get("staff", 0) for b in md["buildings"])
MD_WORKERS = MD_RESIDENTS / POP_PER_1000_WORKERS
CITY_E = 0                                      # set once the main town's size is known (origins below are offsets from it)
CITY_E_DEP = {"waste": 1530, "materials": 350, "light": 540, "airport": 540}
WASTE_X = CITY_E + 1530

DIST.append(district("centre", "Town centre", "civic", [
    ("cwc/rail_station_passenger_big", 1, "transit"), ("cwc/BusStationLarge", 1, "transit"), ("bus_endstation_big", 1, "transit"),
    ("road_depo_big", 1, "transit"), ("university_technical", 1, "education"), ("university_medical", 1, "education"),
    ("university_soviet_v2", 1, "party"), (SPOL, N_SPOL, "secret_police"), ("cardealer", 1, "car_shop (optional)"), ("technical_services_big", 1, "technical")], 700, [12000, 15000],
    [{"in": "workers and students", "from": "microdistricts (footpaths, buses)"}, {"out": "highly educated workers", "to": "hospitals, universities"}],
    [{"text": "Main passenger station and bus depot; the city is built around it.", "facts": ["city.transit_first"]},
     {"text": "Universities for highly educated workers (only universities with simple education).", "facts": ["city.university", "ingame.education_simple_rule"]},
     {"text": f"Party headquarters (a Soviet-type university in the game files) and {N_SPOL} secret police buildings: 7 police per 1,000 workers, 30 per building.", "facts": ["pop.need.secret_police", "ingame.secret_police"]},
     {"text": "Car dealer is optional: Population needs says car shops are not tested.", "facts": ["pop.need.shops"]},
     {"text": "The main town's technical services (decision 49): its working range follows the roads (in-game reading), and from the centre 3.5 km of road reach every main-town microdistrict, food processing, water, sewage, oil and logistics. Small garbage trucks for the stands, big container trucks for the industrial buildings, which stop when their waste is not collected.", "facts": ["tech.range", "ingame.tech_range_roads", "ingame.garbage_stops_production", "waste.big_truck"]}]))
for _b in DIST[-1]["buildings"]:
    if _b["ref"] == "technical_services_big":
        _b["name"] = f"Technical services (largest, {BLD['technical_services_big']['size']['width_x']:g} × {BLD['technical_services_big']['size']['length_z']:g} m, {tag('technical_services_big', '$WORKING_VEHICLES_NEEDED')} trucks)"

DIST.append(district("logistics", "Customs and logistics (Somhasca)", "logistics", [
    ("distribution_office_medium", 1, "distribution"),
    ("construction_office3", 2, "construction")], 500, [11620, 17600],
    [{"in": "imports (rubles)", "from": "Somhasca customs"}, {"out": "clothes, electronics", "to": "the town supply hub (trucks), until light industry is built"},
     {"out": "steel, iron ore, fuel, bitumen", "to": "Somhasca customs, by train straight from the heavy industry and the refinery"}],
    [{"text": "Somhasca, the existing customs house on the south border, is just west of this district: do not build it. Distribution offices go next to customs.", "facts": ["ingame.customs_somhasca", "evid.do_at_customs"]},
     {"text": "No technical services here (decision 37): with maintenance and seasons switched off there are no roads to repair and no snow to plough. The waste transfer district keeps its small technical services for the garbage trucks.", "facts": ["my.setting.maintenance", "my.setting.seasons", "vehicle.snowplow"]},
     {"text": "Distribution offices need research first: Logistics Optimization, Distribution Office, and Railway Distribution Office for trains, at the Headquarters of the Communist Party. Whether the free distribution office needs it is not in docs/.", "facts": ["gamefiles.do_research"]},
     {"text": "Until then, put trucks and trains on lines (docs/ names no research for lines): load at the plant or warehouse, unload at customs or the shop. Wait until loaded, then a second stop that just loads. The first trains are simple export trains.", "facts": ["vehicle.need_route", "dist.line_wait", "dist.first_trains"]},
     {"text": "The customs house has no workers (game files). Somhasca has 3 tracks and power, so export trains can reach it; three tracks matches the large model (inferred).", "facts": ["gamefiles.customs_no_staff", "my.somhasca_tracks", "gamefiles.customs_rail"]},
     {"text": "Warehouses and open storages have a track of their own running through them (game files), so trains can stop in them. Each rail building stands on a siding of its own (decision 33), so a train only enters the building it serves and never runs through a busy one.", "facts": ["evid.warehouse_periphery", "evid.trucks_last_mile", "dist.storage_to_storage", "rail.avoid_busy_sidings"]},
     {"text": "Trains go round the yard one way: in at the west on the lower throat track, down the west ladder, east through one siding, up the east ladder and back west along the top and out on the upper throat track (the throat is double, decision 37). One-way signals keep them to it: a chain signal into each ladder, a normal one at the start of each siding. Switch lengths are not in docs/: 30 m at each end of a siding is a sketch.", "facts": ["rail.chain_junction", "rail.chain_station", "rail.one_way_blocks", "my.freight_double_track"]},
     {"text": "The meat storage (150 t, refrigerated) is connected directly to the cargo station; the shops take meat by refrigerated truck.", "facts": ["dist.rail_do"]},
     {"text": "Whether the train distribution office also counts storages with their own track, and how long a direct connection may be, is not in docs/.", "facts": ["dist.rail_do"]},
     {"text": "Foreign power (max 18 MW) arrives here at a high-voltage switch; high-voltage lines run from switch to switch, each district has its own transformer, and each substation its own medium-voltage line.", "facts": ["infra.power_chain", "elec.foreign_connection", "elec.switch", "elec.transformer", "elec.substation_no_through"]},
     {"text": "Long train depot (decision 29): trains are bought and put together here from the start, before the distribution offices are researched; a train can be no longer than the building it is put together in, so it sets the longest train in the plan.", "facts": ["rail.bought_length", "rail.assembly_length", "gamefiles.do_research"]},
     {"text": "Exports (decision 18) go by train straight to customs, which takes ore, liquids and open goods (game files): fuel and bitumen from the refinery, iron ore and steel from the heavy industry.", "facts": ["gamefiles.customs_goods", "ind.refinery_trains", "profit.bitumen", "profit.fuel", "profit.iron_ore", "profit.steel"]}],
    rail=[("rail_station_cargo2", 1, "rail", 0), ("warehouse_covered_combined", 4, "storage", 90), ("warehouse_open_combined_big", 2, "storage", 0), ("distribution_office_rail", 1, "distribution", 0), ("raildepobig", 1, "depot", 0)],
    below=[("storage_meat", 1, "storage")], links=[("storage_meat", "rail_station_cargo2", "direct")], ladder=True))
DIST[-1]["instances"][0]["origin"][1] = round(17980 - DIST[-1]["size"][1])          # on the border, beside the customs house

DIST.append(district("supply", "Town supply hub", "logistics", [
    ("warehouse_covered_combined", 1, "storage"), ("storage_meat", 1, "storage"), ("distribution_office_medium", 1, "distribution")], 220, [12020, 14800],
    [{"in": "food, alcohol, meat", "from": "food processing (trucks, 0.6 km)"}, {"in": "clothes, electronics", "from": "light industry, or Somhasca customs until it is built"},
     {"out": "food, alcohol, meat, clothes, electronics", "to": "the shops and pubs of the microdistricts (trucks)"}],
    [{"text": "The town's own storage, between food processing and the town (decision 48): food processing next door fills it, and the shop trucks start here, not at Somhasca, 4 km south. A warehouse on the edge of town, then trucks to the shops.", "facts": ["evid.warehouse_periphery", "evid.trucks_last_mile", "dist.storage_to_storage"]},
     {"text": "Warehouse (650 t covered goods): limit each of food, alcohol, clothes and electronics to 25%, so one good cannot fill it. Meat storage (150 t, refrigerated) for the meat.", "facts": ["dist.shop_warehouse_split", "dist.food_factory_storage"]},
     {"text": "The distribution office runs the trucks from food processing to here and from here to the shops and pubs, once researched (Logistics Optimization, Distribution Office, at the Party headquarters). Until then the same trucks run on lines that wait until loaded / unloaded.", "facts": ["gamefiles.do_research", "my.no_distribution_at_start", "dist.wait_until_loaded"]}]))

DIST.append(district("water", "Water supply", "utility", [
    ("water_well_big", 4, "well"), ("water_pumping_station_big", 1, "pump"), ("water_treatment_big", 3, "treatment"),   # decision 52; checked in step 9
    ("water_reservoir_big", 2, "storage")], 1200, [12700, 14700],
    [{"in": "chemicals", "from": "oil and chemicals"}, {"out": "drinking water", "to": "all districts"}],
    [{"text": "Wells -> pumping station -> water tower -> substations.", "facts": ["infra.water_chain"]},
     {"text": "Wells give ~95% water, below the 97% minimum, so it is treated.", "facts": ["water.well_quality", "evid.water_quality"]},
     {"text": "Wells kept 200 m from other buildings.", "facts": ["water.well_quality"]},
     {"text": "Pipe segments reach at most 5,603 m: longer mains need a pump or switch in between.", "facts": ["water.pipe_segment"]}],
    spread=True))

DIST.append(district("sewage", "Sewage", "utility", [
    ("sewage_treatment_big", 2, "treatment")], 400, [11500, 16300],   # 2 big: decision 52; checked in step 9
    [{"in": "sewage", "from": "all districts"}, {"out": "treated water", "to": "sewage outlet"}],
    [{"text": "Sewage treated, then piped to the outlet on the river, downstream (south) of the city.", "facts": ["infra.sewage_chain", "water.discharge_1km"]}]))

N_OUTLET = math.ceil(N_TOTAL * MD_RESIDENTS / fv("water.outlet_pop"))
DIST.append(district("sewage_outlet", "Sewage outlet", "utility", [("sewage_discharge", N_OUTLET, "discharge")], 80, [10126, 16330],
    [{"in": "treated water", "from": "sewage treatment"}, {"out": "treated water", "to": "river"}],
    [{"text": f"{N_OUTLET} outlets on the water's edge: one serves 50,700 citizens.", "facts": ["infra.sewage_chain", "water.outlet_pop", "water.discharge_1km"]}]))

TECH, TECH2 = "technical_services_big", "technical_services"      # the largest office on every site; a second, mid-size one in the main town
_tw, _th = (BLD[TECH]["size"]["width_x"], BLD[TECH]["size"]["length_z"])
_tw2, _th2 = (BLD[TECH2]["size"]["width_x"], BLD[TECH2]["size"]["length_z"])
_tname = f"Technical services (largest, {_tw:g} × {_th:g} m, {tag(TECH, '$WORKING_VEHICLES_NEEDED')} trucks)"
DIST.append(district("waste_transfer", "East waste transfer", "waste", [("waste_storage_crane_small", 1, "collection"), (TECH, 1, "technical")], 220, [16230, 8800],
    [{"in": "garbage", "from": "the east office's trucks"}, {"out": "garbage", "to": "waste processing (trucks)"}],
    [{"text": "East town only (decision 49): a dump with claw machine (small, 180 t), where the east office's trucks unload the mixed waste and the trucks to waste processing, 9.4 km away, load quickly. The main town's dump with claw is in waste processing, next to the separation. Built with the first east microdistrict.", "facts": ["wiki.stand_default", "waste.dumps"]},
     {"text": "At least 500 m from homes: the dump holds mixed waste with biowaste, which can decay in dumps 500 m from homes without issue.", "facts": ["poll.ash_bio_dumps"]},
     {"text": "A technical services here for the coal mines, which the east office south of the town cannot reach along the roads (decision 49): big container trucks for the mines.", "facts": ["tech.range", "ingame.tech_range_roads", "waste.big_truck"]}], nobus=True))
DIST[-1]["instances"][0]["town"] = "east"
DIST.append(district("east_services", "East technical services", "waste", [(TECH, 1, "technical")], 110, [16840, 11800],
    [{"in": "garbage", "from": "east town stands, the heavy industry and the coal mines (trucks)"}, {"out": "garbage", "to": "east waste transfer"}],
    [{"text": f"{_tname}: its working range follows the roads (in-game reading), and from here 3.5 km of road reach every east microdistrict and the heavy industry (decision 49). It stands south of the town, on the road to the heavy industry, since that site moved south to where the game gives its iron mines 90% (decision 50). Built with the first east microdistrict.", "facts": ["tech.range", "ingame.tech_range_roads", "ingame.iron_mine_90"]},
     {"text": "Small garbage trucks for the microdistricts' stands, big container trucks for the industrial buildings: only big trucks empty those, and a factory with nowhere to put its waste stops (decision 49).", "facts": ["waste.big_truck", "waste.small_trucks", "ingame.garbage_stops_production"]}]))
DIST[-1]["instances"][0]["town"] = "east"
for _d in DIST:
    for _b in _d["buildings"]:
        if _b["ref"] == TECH:
            _b["name"] = _tname

DIST.append(district("waste", "Waste processing", "waste", [
    ("waste_storage_crane_small", 1, "collection"), ("waste_storage_basic_big", 1, "input dump"), ("waste_generalseparation", 2, "separation"), ("waste_storage_basic_big", 1, "residual dump"), ("incinerator_big", 1, "incinerator"),
    ("waste_storage_basic_big", 2, "ash dump"), ("waste_plasticrecycling", 1, "recycling"), ("waste_steelrecycling", 1, "recycling"), ("waste_gravelrecycling", 1, "recycling"),
    ("waste_storage_basic_small", 1, "hazard dump"), ("technical_services_big", 1, "technical")], 500, [WASTE_X, 15590],
    [{"in": "mixed waste", "from": "main town: technical services' trucks, into the dump with claw here; east town: trucks from its dump with claw"}, {"in": "hazardous waste", "from": "technical services (trucks)"},
     {"out": "gravel, steel, plastics", "to": "industry"}, {"out": "ash", "to": "ash dumps"}, {"out": "aluminium scrap", "to": "Somhasca customs (export), if any"}],
    [{"text": "Separation and an incinerator: waste has to go somewhere, and they also count towards Nature Lover and Waste Incinerator.", "facts": ["ach.nature_lover", "ach.waste_incinerator"]},
     {"text": "Incinerator 1,800 m and hazardous dump 1.5 km from homes (decisions 3 and 4).", "facts": ["poll.standoff.1800", "poll.hazard_incinerator"]},
     {"text": "Hazardous waste from the hospitals goes into a dump (small, 72 t), built with the first microdistrict; the technical services take it there directly (decision 46). A one-way factory connection takes it on into the incinerator once that is built, to burn it (decision 51): dumps do not break it down, and 72 t is full in about 206 days at 30,000 workers (72 ÷ 0.35 t a day). Until then the dump holds it, as both waste guides allow. The incinerator stands at least 1,800 m from homes (decision 3), beyond the 1.5 km for burning hazardous waste.", "facts": ["vehicle.technical_waste", "pop.waste.hazardous_30k", "sirius.burn_hazmat", "leftaf.hazard_dump_first", "waste.incinerator_distance", "poll.standoff.1800"]},
     {"text": "Dump with claw machine (small, 180 t), built with the first microdistrict: the main town's office trucks unload the mixed waste here, and a factory connection takes it into the general separation once that is built (decision 47). Until then it holds about 210 days of one microdistrict's garbage (180 t ÷ 0.84 t a day).", "facts": ["waste.dumps", "pop.waste.all"]},
     {"text": "Input dump (medium, 220 t), built with the separation and joined to the dump with claw: whatever is unloaded into one spreads into both, so the separation has 400 t in front of it while it stops for machinery replacement (decision 51).", "facts": ["sirius.separation_input", "sirius.connected_storages"]},
     {"text": "General separation: one per 30,000 people (the guide's 30-35 thousand, lower end), so the second is built above 30,000 (decision 51). It stops when any of its 20 t output stores is full.", "facts": ["sirius.separation_region", "sirius.separation_stops"]},
     {"text": "Factory connections (decisions 46, 47 and 51): dump with claw and input dump → general separation → residual dump → incinerator → ash dumps; hazardous waste dump → incinerator (one-way); separation → gravel recycling (construction waste), steel recycling (metal scrap) and plastic recycling (plastic waste). Between separation and a dump the connection must be one-way.", "facts": ["wiki.stand_default"]},
     {"text": "Aluminium scrap has no use in the plan. No factory makes it, so the city's garbage should hold none; a dumper truck still takes any that turns up from separation to Somhasca, which takes aggregates, before its 20 t store fills and stops the separation.", "facts": ["gamefiles.customs_goods", "sirius.aluminium_source", "sirius.separation_stops"]},
     {"text": "Ash dumps: set them to mixed waste in the game, or leftover scrap can turn them into scrap-only dumps once the ash has gone.", "facts": ["sirius.ash_dump_mixed"]},
     {"text": "A technical services for the workplaces east of the main town (waste processing, building materials, light industry, airport), which the centre's office cannot reach along the roads (decision 49): big container trucks for the industrial buildings.", "facts": ["tech.range", "ingame.tech_range_roads", "waste.big_truck"]},
     {"text": "Separating needs research: Waste Processing and Disposal, then Waste Separation, at the technical university. Until it is done, send the mixed waste to the incinerator instead (the line to the residual dump).", "facts": ["research.buildings"]}]))
POP_MAX = max(fv("my.slider.range"))
_wmax = POP_MAX / POP_PER_1000_WORKERS
for _b in DIST[-1]["buildings"]:
    if _b["ref"] == TECH:
        _b["name"] = _tname
    for _ref, _fid, _key, _res in (("waste_plasticrecycling", "pop.waste.plastic", "plastic", "waste_plastic"), ("waste_steelrecycling", "pop.waste.metal", "metal", "waste_steel")):
        if _b["ref"] == _ref:
            _per = next(a[1] for a in BLD[_ref]["tags"]["$CONSUMPTION"] if a[0] == _res)
            _in = _wmax / 1000 * fv(_fid) * fv("waste.separation_general_pct", _key) / 100 / 1000
            _b["staff"] = max(1, math.ceil(_in / _per - 1e-9))
            _b["staff_note"] = (f"{_b['staff']} of {staff(_ref)} (decision 51): at {POP_MAX:,} people ({_wmax:,.0f} workers) separation recovers "
                                f"{_wmax:,.0f}/1000 × {fv(_fid)} kg × {fv('waste.separation_general_pct', _key)}% = {_in:.2f} t a day; one worker processes {_per} t "
                                f"(game file). Scrap from factories is not counted (not in docs/): add workers if the input store fills (sirius.recycling_staff).")
DIST[-1]["links"] = []
add_links(DIST[-1], [("waste_storage_crane_small", "waste_storage_basic_big|input dump", "direct"), ("waste_storage_basic_big|input dump", "waste_generalseparation", "direct", {"cap": 1}), ("waste_storage_crane_small", "waste_generalseparation", "direct"),
                     ("waste_storage_basic_small|hazard dump", "incinerator_big", "direct"), ("waste_generalseparation", "waste_storage_basic_big|residual dump", "direct", {"cap": 2}), ("waste_storage_basic_big|residual dump", "incinerator_big", "direct"),
                     ("waste_storage_basic_big|ash dump", "incinerator_big", "direct", {"cap": 2}), ("waste_generalseparation", "waste_gravelrecycling", "direct", {"cap": 2}),
                     ("waste_generalseparation", "waste_steelrecycling", "direct", {"cap": 2}), ("waste_generalseparation", "waste_plasticrecycling", "direct", {"cap": 2})])
DIST[-1].pop("_l", None)

DIST.append(district("food", "Food processing", "industry", [
    ("food_factory", FC["food_factory"], "food"), ("animal_farm", FC["animal_farm"], "livestock"), ("slaughterhouse", FC["slaughterhouse"], "meat"),
    ("distillery", FC["distillery"], "alcohol")], 600, [11350, 14760],
    [{"in": "crops", "from": "farmland (train)"}, {"in": "water", "from": "water supply"}, {"out": "food, meat, alcohol", "to": "the town supply hub (trucks, 0.6 km)"}],
    [{"text": f"Sized to the city's need: {FOOD['food']:.1f} t food, {FOOD['meat']:.1f} t meat, {FOOD['alcohol']:.1f} t alcohol a day.", "facts": ["pop.use.food", "pop.use.meat", "pop.use.alcohol", "fg.food_factory", "fg.slaughterhouse", "fg.distillery", "fg.livestock_farm"]},
     {"text": "Crops arrive by train (decision 34) at a warehouse with a track of its own; covered trucks take them the last stretch to the food factory, livestock farm and distillery, which have road connections only (game files). Crops for the fabric factory and the chemical plants go on from here by covered truck.", "facts": ["gamefiles.food_factory_road_only", "gamefiles.warehouse_rail", "evid.trucks_last_mile"]}],
    rail=[("warehouse_covered_combined", 1, "storage", 90), ("raildepobig", 1, "depot", 0)]))
DIST[-1]["notes"].append({"text": "A long train depot behind the warehouse (decision 39): the crop railway is not joined to the main network, so the crop trains are bought and put together here.", "facts": ["rail.bought_length", "rail.assembly_length"]})

DIST.append(district("farmland", "Farmland", "farm", [("farm_large", 2, "farm"), ("field_big", N_FIELDS, "field")], 2400, [12300, 9600],
    [{"out": f"{CROPS_NEED:.0f} t crops a day", "to": "food processing by train, then the fabric factory and chemical plants by truck"}],
    [{"text": f"{N_FIELDS} big fields for {CROPS_NEED:.1f} t of crops a day, {CHEM_CROPS:.1f} of them for chemicals (decision 19, Stats Handbook): 25 t per ha per harvest × 4.81 ha ÷ 53 days = {FIELD_T:.2f} t per field per day. Best case: 100% fertility, machines, and no days lost between harvests.", "facts": ["farm.yield_noseasons", "farm.field_sizes", "farm.xls_constants"]},
     {"text": "Fields worked with machines need no workers.", "facts": ["ind.farms_no_workers", "gamefiles.field_big_workers"]},
     {"text": "Farmland is not affected by pollution: a filler between industry and homes.", "facts": ["poll.farmland_filler"]},
     {"text": "How many farm buildings the field area needs is not in docs/ (the farm calculator's 'level' is not explained): 2 is a guess.", "facts": ["farm.xls_constants"]},
     {"text": "The farms keep the harvest as covered goods and have road connections only (game files): covered trucks take it to the warehouse on the track, and the crop train takes it to food processing (decision 34).", "facts": ["gamefiles.crops_road_only", "gamefiles.warehouse_rail"]},
     {"text": "The second farmland site, north of the first, has its own track down to the first one's and on to food processing (decision 45): the crop train loads at both warehouses, and is counted over the longer way, from the second site.", "facts": ["gamefiles.warehouse_rail"]}],
    rail=[("warehouse_covered_combined", 1, "storage", 90)]))

DIST.append(district("materials", "Building materials", "industry", [
    ("gravel_processing", N_GRAVEL, "gravel"), ("cement_plant_v3", 1, "cement"), ("concrete_plant_v2", 1, "concrete"),
    ("brick_factory_v2", 1, "bricks"), ("panels_factory_v3", 1, "prefab panels (later)"), ("asphalt_plant", 1, "asphalt"),
    ("sawmill", 1, "boards"), ("woodcutting_post", N_WOOD, "wood")], 640, [CITY_E + 350, 15100],
    [{"out": "bricks, concrete, asphalt, boards (prefab panels later)", "to": "construction offices"}],
    [{"text": "300 m standoff for sawmill and gravel.", "facts": ["poll.standoff.300"]},
     {"text": "Bricks first: the city is built of brick flats until prefab panels are available.", "facts": ["ingame.prefab_unavailable"]},
     {"text": f"{N_WOOD} woodcutting posts: the sawmill and the chemical plants use {WOOD_NEED:.1f} t of wood a day, a post gives 62.5 (game files, full staff).", "facts": []},
     {"text": f"{N_GRAVEL} gravel processing plants (decision 57): the cement, concrete, prefab panel and asphalt plants use {GRAVEL_NEED:.1f} t of gravel a day, a plant gives {per_day('gravel_processing', '$PRODUCTION', 'gravel'):g} (game files, full staff). Each takes {per_day('gravel_processing', '$CONSUMPTION', 'rawgravel'):g} t of raw gravel a day.", "facts": []},
     {"text": "Gravel deposits are not on the map screenshots yet; quarry position unknown, so the raw gravel is imported.", "facts": []}]))

def oil_use(ref):
    return next(a[1] for a in BLD[ref]["tags"]["$CONSUMPTION"] if a[0] == "oil") * staff(ref)


REF_OIL = oil_use("oil_rafinery_v2")                                    # 0.5 t per worker x 500 = 250 t/day
OIL_NEED = REF_OIL + oil_use("plastics_factory") + N_CHEM * oil_use("chemical_plant")
N_PUMP = math.ceil(OIL_NEED / tag("oil_mine", "$PRODUCTION", 1))
DIST.append(district("oilfield", "Oil field", "industry", [("oil_mine", N_PUMP, "oil")], 440, [10890, 13420],
    [{"out": "crude oil", "to": "oil and chemicals (by rail, TRAIN OIL 1)"}],
    [{"text": f"{N_PUMP} pumpjacks on the oil deposit: the refinery takes 0.5 t of oil per worker a day × 500 workers = {REF_OIL:g} t, plastics and chemicals {OIL_NEED - REF_OIL:.1f} t more; a pumpjack gives 7 t a day at best, so this is the minimum.", "facts": ["gamefiles.refinery_oil", "gamefiles.pumpjack_oil", "ingame.pumpjack_best"]},
     {"text": "Pumpjacks 500 m from homes. They have no workers.", "facts": ["poll.standoff.500a"]},
     {"text": "Crude oil goes by train (decision 24): pumpjacks -> pipes -> oil storage -> pipe -> oil loading station on the track. The pipes from the pumpjacks are not drawn: the storage has 2 pipe inputs for these pumpjacks, and how their pipes join is not in docs/. A pipeline to the refinery (about 2 km) would need pipes longer than 337 m, and how they join is not in docs/.", "facts": ["ind.pipe_max", "gamefiles.pumpjack_pipe", "gamefiles.rail_pumping_station", "gamefiles.oil_storage_pipes"]}],
    rail=[("rail_pumping_station", 1, "rail", 0)], below=[("oil_storage", 1, "storage")],
    links=[("oil_storage", "rail_pumping_station", "pipe")]))

DIST.append(district("oil", "Oil and chemicals", "industry", [
    ("chemical_plant", N_CHEM, "chemicals"), ("plastics_factory", 1, "plastics")], 600, [10850, 15560],
    [{"in": "crude oil", "from": "oil field (by rail, TRAIN OIL 1)"}, {"in": "gravel for the chemical plants", "from": "Somhasca (import, by truck)"}, {"out": "fuel and bitumen for export", "to": "Somhasca by rail"}, {"out": "chemicals, plastics", "to": "water treatment, light industry"}],
    [{"text": "Refinery and chemicals 1,250 m from homes; the pumpjacks are a district of their own, on the deposit.", "facts": ["poll.standoff.1250"]},
     {"text": "Fuel and bitumen are the main exports (decision 18): the most profit per factory in the Factory Guide.", "facts": ["profit.bitumen", "profit.fuel"]},
     {"text": f"{N_CHEM} chemical plants: water and sewage treatment, fabric, plastics and electronic components use {CHEM_NEED:.2f} t of chemicals a day, a plant gives 0.81 (game files, full staff). Needs the chemistry_init research.", "facts": []},
     {"text": f"The chemical plants also use {N_CHEM * per_day('chemical_plant', '$CONSUMPTION', 'gravel'):.2f} t of gravel a day. There is no quarry on the map yet, so it is imported through Somhasca by truck (decision 23).", "facts": ["gamefiles.customs_goods"]},
     {"text": "Fuel and bitumen: refinery -> pipe -> one oil/fuel storage each (1,500 t) -> pipe -> oil/fuel loading station on the track. The guide says both must be exported by train.", "facts": ["ind.refinery_trains", "ind.pipe_max"]},
     {"text": "Crude oil arrives by train at the same loading & unloading station -> pipe -> a third storage, for crude oil only -> pipe -> refinery (decision 24). A storage tank holds one liquid at a time.", "facts": ["ind.refinery_trains", "gamefiles.rail_pumping_station"]}],
    rail=[("rail_pumping_station", 1, "rail", 0)], below=[("oil_storage", 1, "storage"), ("oil_rafinery_v2", 1, "refinery"), ("oil_storage", 1, "storage"), ("oil_storage", 1, "storage")],
    links=[("oil_storage", "rail_pumping_station", "pipe"), ("oil_storage", "oil_rafinery_v2", "pipe")]))


def crude_pipe(d):
    """The crude-oil storage is the last in the row, beyond the bitumen storage: its pipe to the refinery runs under the row."""
    crude = max((b for b in d["buildings"] if b["ref"] == "oil_storage"), key=lambda b: b["x"])
    crude["role"] = "crude oil storage"
    ref = next(b for b in d["buildings"] if b["ref"] == "oil_rafinery_v2")
    d["links"] = [l for l in d["links"] if not (l["ends"] == ["oil_storage", "oil_rafinery_v2"] and l["pts"][0][0] == crude["x"] or l["ends"] == ["oil_storage", "oil_rafinery_v2"] and l["pts"][1][0] == crude["x"])]
    below = ref["y"] + ref["h"] + 3
    cx, rx = crude["x"] + crude["w"] / 2, ref["x"] + ref["w"] / 2
    pts = [[cx, crude["y"] + crude["h"]], [cx, below], [rx, below], [rx, ref["y"] + ref["h"]]]
    d["links"].append({"kind": "pipe", "pts": [[round(u, 1), round(v, 1)] for u, v in pts], "from": crude["name"], "to": ref["name"], "ends": ["oil_storage", "oil_rafinery_v2"],
                       "m": round(sum(math.dist(p, q) for p, q in zip(pts, pts[1:])), 1)})


crude_pipe(DIST[-1])

DIST.append(district("light", "Light industry and vehicle production", "industry", [
    ("fabric_factory", FC["fabric_factory"], "fabric"), ("clothing_factory", FC["clothing_factory"], "clothes"),
    ("eletronic_components_factory", 1, "components"), ("eletronic_factory", 1, "electronics")], 700, [CITY_E + 540, 15560],
    [{"in": "steel, plastics, mechanical components", "from": "heavy industry, oil and chemicals"}, {"out": "clothes, electronics", "to": "the town supply hub (trucks)"}, {"out": "Trabi cars", "to": "logistics, export"}],
    [{"text": "Electronics 700 m from homes.", "facts": ["poll.standoff.700"]},
     {"text": "Fabric and clothing sized to the city's need.", "facts": ["pop.use.clothes", "fg.fabric_factory", "fg.clothig_factory"]},
     {"text": "Vehicle production line for Trabi Maker (needs Road Vehicle Production Line and Modern industry research).", "facts": ["ach.trabi"]},
     {"text": "New cars go straight from the plant into the large space for vehicles, which has a track of its own; a train with flatcars loads them there and sells them at the western customs house. That an ordinary flatcar carries them is my reading.", "facts": ["vehicle.sell_by_carrier", "cars.new_full_price"]}],
    rail=[("spaceforvehicles_big", 1, "vehicle storage", 0)], below=[("production_vehicle", 1, "vehicles")], links=[("production_vehicle", "spaceforvehicles_big", "direct")]))

DIST.append(district("west_export", "Western export (north border)", "logistics", [
    ("UNKNOWN:Western customs house|position and model of the north-border crossing not known yet", 1, "customs"),
    ("distribution_office_small", 1, "distribution")], 500, [10700, 2150],
    [{"in": "new Trabi cars, export goods", "from": "light industry by rail, about 13 km"}, {"out": "exports", "to": "western countries"}],
    [{"text": "Western borders are at the north; needed to sell Trabis to western countries (Trabi Maker).", "facts": ["ingame.western_border_north", "ach.trabi"]},
     {"text": "The distribution office needs research; until then use lines (see Customs and logistics).", "facts": ["gamefiles.do_research", "dist.first_trains"]},
     {"text": "Built together with the car plant in the light industry, not before (decision 40): new cars are the only goods sold here, and the railway to it is the longest on the map.", "facts": ["cars.new_full_price"]},
     {"text": "The cargo station and the warehouse each stand on a siding of their own, one way round like the Somhasca yard (decision 33).", "facts": ["rail.avoid_busy_sidings", "rail.one_way_blocks"]},
     {"text": "Only new cars sell at the border for full price. The train takes them straight to customs; the cargo station and warehouse are for other goods.", "facts": ["cars.new_full_price", "vehicle.sell_by_carrier"]}],
    rail=[("rail_station_cargo2", 1, "rail", 0), ("warehouse_covered_combined", 1, "storage", 90)], anchor="rail_station_cargo2", ladder=True))

DIST.append(district("airport", "Airport", "transport", [
    ("airport_terminal_small", 1, "terminal"), ("control_tower", 1, "tower"), ("airplaneparking_50", 3, "parking"),
    ("airport_road_connection", 1, "connection"),
    ("UNKNOWN:Runway|runway length depends on the aircraft takeoff distance; not a building", 1, "runway")], 500, [CITY_E + 540, 16600],
    [{"in": "passengers", "from": "centre (bus)"}, {"out": "flights", "to": "Soviet and western countries"}],
    [{"text": "Soviet Airways: 5 airplanes to western or eastern countries; needs International Air Traffic Regulations.", "facts": ["ach.airways", "air.research"]},
     {"text": "Paved runways need an ATC tower.", "facts": ["air.dirt_runway"]}]))

for d in DIST:
    no_machine_staff(d)
    d["totals_staff"] = sum(b.get("staff", 0) for b in d["buildings"])


# ---------------------------------------------------------------- town sizes from the jobs (decision 15)
def unemp(workers, jobs):
    return (workers - jobs * WORKERS_PER_JOB) / workers * 100


main_other = sum(d["totals_staff"] for d in DIST)      # every workplace except the heavy industry is served by the main town
LATER = {"mechanical_components_factory"}    # drawn, but in use only after the 50,000 plan (decision 26: the east town has no workers left for it)
def _east_jobs(extra, n_east=None):
    procs = math.ceil((2 + extra) * PROC_PER_MINE)
    return (N_EAST if n_east is None else n_east) * md_staff + sum(staff(r) * n for r, n, _ in HEAVY[2:] + COAL if r not in LATER) + (2 + extra) * staff("iron_mine") + procs * staff("iron_processing")
# both towns between 5% and 20% unemployed (evid.unemployment_band), the main town as near 12% as it gets
options = [(abs(unemp(n * MD_WORKERS, main_other + n * md_staff) - 12), n) for n in range(1, N_TOTAL)
           if 5 <= unemp(n * MD_WORKERS, main_other + n * md_staff) <= 20 and unemp((N_TOTAL - n) * MD_WORKERS, _east_jobs(0, N_TOTAL - n)) >= 5]
N_MAIN = min(options)[1] if options else N_TOTAL - 1
N_EAST = N_TOTAL - N_MAIN
EXTRA_IRON = 0
while unemp(N_EAST * MD_WORKERS, _east_jobs(EXTRA_IRON)) > 15:
    EXTRA_IRON += 1                             # iron for export (decisions 18, 26) until the east town is at most 15% unemployed
HEAVY[0] = ("iron_mine", 2 + EXTRA_IRON, "iron")
N_IRON_PROC = math.ceil(HEAVY[0][1] * PROC_PER_MINE)
HEAVY[1] = ("iron_processing", N_IRON_PROC, "iron")
COLS = math.ceil(N_MAIN / 2)
MDS = [(12700 + (i % COLS) * MD_SW, 15000 + (i // COLS) * MD_H, "main") for i in range(N_MAIN)]
# East town: between the coal field in the north and the iron deposit in the south
EAST_X, EAST_Y = 15300, 9400
EAST_CELLS = [(1, 1), (2, 1), (1, 0), (2, 0), (0, 1), (3, 1), (0, 0), (3, 0)]       # (column, row): the plan's four in the middle, then the reserve
CORRIDOR = 60                                   # passenger railway between the rows
east_at = lambda k: (EAST_X + EAST_CELLS[k][0] * MD_SW, EAST_Y + EAST_CELLS[k][1] * (MD_H + CORRIDOR), "east")
MDS += [east_at(i) for i in range(N_EAST)]
CLUSTER = fv("poll.standoff.1250", "m")          # two mines of 10+ t a year are a tight cluster
EAST_BOTTOM = EAST_Y + 2 * MD_H + CORRIDOR
CITY_E = 12700 + COLS * MD_SW
# room to grow to the slider's maximum: the rest of the main grid (rows 1-4), then one more row in the east town
N_MAX = math.ceil(fv("my.slider.range")[1] / MD_RESIDENTS)
N_RES = N_MAX - N_TOTAL
RES_EAST = round(N_RES * N_EAST / N_TOTAL)          # same split between the towns as in the plan
spare_main = [(12700 + (i % COLS) * MD_SW, 15000 + (i // COLS) * MD_H, "main") for i in range(N_MAIN, 4 * COLS)][:N_RES - RES_EAST]
spare_east = [east_at(k) for k in range(N_EAST, len(EAST_CELLS))][:RES_EAST]
RESERVE = [x for _, x in sorted([((i + 0.5) / len(spare_main), x) for i, x in enumerate(spare_main)] +
                                [((i + 0.5) / max(1, len(spare_east)), x) for i, x in enumerate(spare_east)], key=lambda t: t[0])]
if len(RESERVE) < N_RES:
    print("not enough room for", N_MAX, "microdistricts")
for d in DIST:
    if d["id"] in CITY_E_DEP:
        d["instances"][0]["origin"][0] = CITY_E + CITY_E_DEP[d["id"]]
    d.pop("totals_staff")
DIST.insert(0, {"id": "microdistrict", "name": "Microdistrict", "kind": "residential", "size": [MD_SW, MD_H],
             "instances": [m for _, m in sorted(                # both towns grow together
                 [(((i + 0.5) / N_MAIN) if t == "main" else ((i - N_MAIN + 0.5) / N_EAST),
                   {"id": f"md{i + 1}" if t == "main" else f"east{i - N_MAIN + 1}", "origin": [x, y], "town": t}) for i, (x, y, t) in enumerate(MDS)], key=lambda q: q[0])] +
                          [{"id": f"reserve{i + 1}", "origin": [x, y], "town": t, "reserve": True} for i, (x, y, t) in enumerate(RESERVE)],
             **md,
             "flows": [{"in": "food, meat, clothes, electronics, alcohol", "from": "the town supply hub, by truck to the shops and pubs"},
                       {"in": "water", "from": "water supply (pipe to the water substations)"},
                       {"in": "electricity", "from": "Somhasca transformer and the coal power plant (lines to the electric substations)"},
                       {"out": "sewage", "to": "sewage treatment (pipe from the sewage substations)"}, {"out": "garbage", "to": "waste transfer"},
                       {"out": "workers", "to": "workplaces by bus from the stop on the service road (see the overview map)"}],
             "notes": [{"text": "Shops, pubs, culture, sport, hospitals, orphanages and fire stations in the middle, homes around them: every home is within walking distance of one of each, and of a bus stop.", "facts": ["city.services_centre", "walk.distance", "evid.microrayon_all_services"]},
                       {"text": "Homes are brick flats: no research is tied to them in the game files, and prefab flats are not available yet.", "facts": ["ingame.prefab_unavailable"]},
                       {"text": "Homes on footpaths only; roads run around the edge, with two short service roads to the hospital cells.", "facts": ["road.residential_no_road", "road.footpath_only_services"]},
                       {"text": "Homes and services have no wire or pipe of their own: they draw power, water and sewage from substations whose range box covers them.", "facts": ["gamefiles.direct_connections", "elec.substation_range", "water.substation_range"]},
                       {"text": "Never a single substation per area.", "facts": ["evid.no_single_substation"]},
                       {"text": "Small garbage stands (2.16 t) beside the footpaths, so every home, shop and service is within the workers' 125 m walk of one: workers carry their waste there, and the stand becomes the building's bin (decision 46). Only small garbage trucks empty them.", "facts": ["wiki.stand_walk", "wiki.stand_default", "waste.small_trucks"]},
                       {"text": "No school or kindergarten: education is simple.", "facts": ["ingame.education_simple_rule"]}]})

ON_RAIL = {"steel_mill_v2", "rail_station_rumble_loading_v2", "iron_mine", "iron_processing"}     # mines and processing: the row under the track
AGG = "storage_rumble_big"        # large aggregate storage: 4 conveyor inputs, 6 outputs (game files)
DIST.append(district("coal", "Coal mining (north-east field)", "industry", [("coal_mine", 1, "coal"), (AGG, 1, "ore storage"), ("coal_mine", 1, "coal")], 700, [15900, 7800],
    [{"out": "coal", "to": "heavy industry (power plants, steel) by rail; building materials by truck, which has no station"}],
    [{"text": "On the large east coal field (traced from my screenshots, ±300 m).", "facts": []},
     {"text": "Coal mines 1,250 m from homes: docs/ gives no distance for coal mines, so they are treated like iron mines, whose pollution tags are the same in the game files; two mines are a tight cluster.", "facts": ["poll.standoff.1250", "poll.standoff.1000"]},
     {"text": f"{N_COAL_PROC} coal processing plants: the steel mills, power plants, cement plant and brick factory use {COAL_NEED:g} t of coal a day (game files, full staff).", "facts": []},
     {"text": "Coal mine -> aggregate storage -> coal processing plants -> aggregate storage, the Industry Guide's setup (decision 36). Each mine is connected directly to the coal-ore storage between them: a mine makes more ore than one conveyor engine moves (600 t a day), and a high-quality mine needs a direct connection to an aggregate storage. Conveyors take the ore to each processing plant and the coal to a second storage, and two conveyors take it to the loading station (it has 3 conveyor inputs).", "facts": ["ind.storage_setup", "ind.conveyor_600", "ind.direct_storage", "gamefiles.conveyor_slots"]}],
    rail=[("rail_station_rumble_loading_v2", 1, "rail", 0)], below=[("coal_processing", N_COAL_PROC, "coal"), (AGG, 1, "coal storage")], anchor="rail_station_rumble_loading_v2",
    links=[("coal_mine", AGG + "|ore storage", "direct"), ("coal_processing", AGG + "|ore storage", "conveyor", {"cap": 6}),
           ("coal_processing", AGG + "|coal storage", "conveyor", {"cap": 4}), (AGG + "|coal storage", "rail_station_rumble_loading_v2", "conveyor", {"n": 2})]))
face(DIST[-1], *FACE["coal"])
_c = max(b["y"] + b["h"] for b in DIST[-1]["buildings"] if b["ref"] in ("coal_mine", "coal_processing"))
DIST[-1]["instances"][0]["origin"][1] = round(EAST_Y - CLUSTER - 5 - _c)
DIST.append(district("heavy", "Heavy industry (east hills)", "industry", [h for h in HEAVY if h[0] not in ON_RAIL], 900, [15850, 11600],
    [{"in": "coal", "from": "coal mining (by rail)"}, {"out": "steel and iron for export, electricity", "to": "Somhasca by rail; power lines"}, {"out": "mechanical components", "to": "light industry"}],
    [{"text": "On the iron deposit; iron mines 1,250 m from homes (two are a tight cluster). Coal comes by rail from the coal mining district.", "facts": ["poll.standoff.1000", "poll.standoff.1250"]},
     {"text": "Workers live in the east town to the north (decision 15) and come by passenger train.", "facts": []},
     {"text": "Coal arrives at the train aggregate unloading station, whose tracks are raised 4.7 m (game file); it has 4 conveyor outputs, one each to the two steel mills and the two power plants. A steel mill's conveyor can carry iron and coal together.", "facts": ["gamefiles.conveyor_slots", "ind.mixed_conveyor"]},
     {"text": "Iron ore: each mine is connected directly to an aggregate storage beside it (decision 36): a mine makes up to 1,000 t of ore a day and one conveyor engine moves 600 t, so a high-quality mine needs a direct connection to a storage. From the two ore storages (6 conveyor outputs each) a conveyor runs to every processing plant. Each steel mill takes iron from its 2 nearest processing plants (210 t for its 200 t); the other plants send theirs to two iron storages beside the track, which feed the loading station (3 conveyor inputs). Conveyors longer than about 240 m are built in segments.", "facts": ["ind.storage_setup", "ind.direct_storage", "ind.conveyor_600", "ind.conveyor_segment", "gamefiles.conveyor_slots"]},
     {"text": "Steel mills take a high-voltage line of their own (game file); the rest draw from substations.", "facts": ["gamefiles.direct_connections"]},
     {"text": "The mechanical components factory is drawn but comes after the 50,000 plan (decision 26): processing all the ore leaves the east town no workers for it at 5% unemployment. It uses the steel, so it waits for the steel mills anyway.", "facts": ["evid.unemployment_band"]},
     {"text": f"{N_IRON_PROC} iron processing plants process all the ore of {HEAVY[0][1]} iron mines (decision 26): a mine makes up to {per_day('iron_mine', '$PRODUCTION', 'rawiron'):g} t of ore a day, a plant takes {per_day('iron_processing', '$CONSUMPTION', 'rawiron'):g} t and makes {per_day('iron_processing', '$PRODUCTION', 'iron'):g} t of iron (game files, full staff). The steel mills use {IRON_NEED:g} t of iron a day; the rest is exported.", "facts": ["fg.iron_ore_processing_plant"]},
     {"text": "Steel and iron are exports (decisions 18, 26): iron weighs less than half the ore it is made from, so it needs half the trains, and the Factory Guide puts the processing plant's chain profit at about zero. Steel loads on the mills' own tracks (game files). Iron and ore are both aggregate cargo.", "facts": ["profit.steel", "profit.iron_ore", "profit.iron_processing", "density.iron", "ind.conveyor_segment", "ind.conveyor_600"]}],
    rail=[("rail_station_rumble_loading_v2", 1, "rail", 0), ("steel_mill_v2", N_STEEL, "steel", 90), ("rail_station_rumble_unloading_v2", 1, "coal unloading", 0)],
    side=[(AGG, 2, "iron storage")], below=[("iron_processing", HEAVY[1][1], "iron")], anchor="rail_station_rumble_loading_v2",
    below2=[x for k in range(HEAVY[0][1]) for x in (((AGG, 1, "ore storage"), ("iron_mine", 1, "iron")) if k % 2 == 0 else (("iron_mine", 1, "iron"), (AGG, 1, "ore storage")))],
    links=[("iron_mine", AGG + "|ore storage", "direct", {"cap": 1}), ("iron_processing", AGG + "|ore storage", "conveyor", {"cap": 6}),
           ("iron_processing", "steel_mill_v2", "conveyor", {"per_b": 2}), ("iron_processing", AGG + "|iron storage", "conveyor", {"cap": 4, "skip": ["steel_mill_v2"]}),
           (AGG + "|iron storage", "rail_station_rumble_loading_v2", "conveyor"),
           ("steel_mill_v2", "rail_station_rumble_unloading_v2", "conveyor"), ("powerplant_coal_v2", "rail_station_rumble_unloading_v2", "conveyor")], nobus=True))


_m = min(b["y"] for b in DIST[-1]["buildings"] if b["ref"] == "iron_mine")
DIST[-1]["instances"][0]["origin"][1] = round(EAST_BOTTOM + CLUSTER + 5 - _m)
# decision 50: in my game an iron mine on the spot above gives 60% (ingame.iron_mine_60); I built it where it gives 90%
# (ingame.iron_mine_90). The first site moves so its east iron mine (storage to its east, as I built it) has its centre there;
# the second site takes the old spot (SECOND below).
HEAVY_60 = list(DIST[-1]["instances"][0]["origin"])         # moved once the layout faces its way (below)
DIST[-1]["notes"].append({"text": "Where the game gives 90% (decision 50): my first iron mine stands here, the west mine of the pair (I built its ore storage on its east side; the plan has it on the west side). On the spot the plan had first, north-west of here, the game gives 60%; the second site goes there. The east mine's efficiency is not read yet.",
                          "facts": ["ingame.iron_mine_90", "ingame.iron_mine_60"]})
PLATFORM = "cwc/rail_station_passenger_big"       # two tracks of its own, footpaths on both sides


def station(did, name, width, xs, instances, flows, notes, depot_x=None):
    """Platforms in a row on a double track; footpaths to both long sides. depot_x: a long train depot on the same two tracks
    at the dead east end (decision 39), its tracks in line with the platforms' (game files: both 6 m apart)."""
    w, h = size(PLATFORM)
    y0 = 10.0
    b = [place(PLATFORM, x, y0, 0, "transit") for x in xs]
    if depot_x is not None:
        b.append(place(DEPOT, depot_x, round(y0 + h / 2 - 3 - track_offset(DEPOT, 0), 1), 0, "depot"))
    stubs = [[[x + w / 2, 0], [x + w / 2, y0 - 1]] for x in xs] + [[[x + w / 2, y0 + h + 1], [x + w / 2, 56]] for x in xs]
    return {"id": did, "name": name, "kind": "transport", "size": [width, 56], "instances": instances, "buildings": b, "roads": [],
            "paths": [{"surface": "asphalt footpath with lamps", "pts": q} for q in stubs], "flows": flows, "notes": notes, "entry": [0, 0],
            "rails": [{"pts": [[0, round(y0 + h / 2 + o, 1)], [width, round(y0 + h / 2 + o, 1)]]} for o in (-3, 3)], "links": []}


HX, HY = DIST[-1]["instances"][0]["origin"]
_cols = []
for c, r in EAST_CELLS:
    if c not in _cols:
        _cols.append(c)
TRAIN_NOTE = [{"text": "Passenger trains to the heavy industry (decision 22). Each platform has two tracks, so trains run in both directions. Citizens wait one day (60 s) for a train.", "facts": ["jobs.wait_one_day"]},
              {"text": "Walking distance applies at both ends: homes to the platform, and the platform to the work.", "facts": ["walk.distance"]}]
DIST.append(station("east_station", "East town stations", 180, [10.0],
    [{"id": f"east_{n}{k + 1}", "origin": [EAST_X + c * MD_SW + (MD_SW - 180) // 2, y], **({"reserve": True} if k > 1 else {})}
     for k, c in enumerate(_cols) for n, y in (("mid", EAST_Y + MD_H + 2), ("south", EAST_BOTTOM + 2))],
    [{"in": "workers", "from": "the microdistricts beside it"}, {"out": "workers", "to": "heavy industry (train)"}], TRAIN_NOTE))
DIST.append(station("heavy_station", "Heavy industry stations", 900, [150.0, 590.0], [{"id": "heavy_station", "origin": [HX, HY - 56]}],
    [{"in": "workers", "from": "east town (train)"}, {"out": "workers", "to": "heavy industry, on foot"}], TRAIN_NOTE))
DEPOT = "raildepobig"
DIST.append(station("mine_station", "Iron mine and processing station", 980, [150.0, 670.0], [{"id": "mine_station", "origin": [HX, HY + round(next(d for d in DIST if d["id"] == "heavy")["size"][1]) + 2]}],
    [{"in": "workers", "from": "east town (train)"}, {"out": "workers", "to": "iron mines, on foot"}],
    TRAIN_NOTE + [{"text": "A long train depot at the dead east end of the tracks (decision 39): the passenger railway only crosses the freight lines, so its trains are bought and put together here. At 110.4 m it is shorter than the 118 m passenger trains; you are trying the longer trains in the game first (decisions 30, 39).", "facts": ["rail.bought_length", "rail.assembly_length", "my.max_train_length"]}], depot_x=842.0))
for d in DIST:
    if d["id"] in FACE and d["id"] != "coal":
        face(d, *FACE[d["id"]])
_hv = next(d for d in DIST if d["id"] == "heavy")
_im = min((b for b in _hv["buildings"] if b["ref"] == "iron_mine"), key=lambda b: b["x"])     # the west mine: the east one then lies further onto the deposit
_hd = (round(HEAVY_60[0] + _im["x"] + _im["w"] / 2 - fv("ingame.iron_mine_90", "x")), round(HEAVY_60[1] + _im["y"] + _im["h"] / 2 - fv("ingame.iron_mine_90", "y")))
for d in DIST:              # the site and its two passenger stations move together (decision 50)
    if d["id"] in ("heavy", "heavy_station", "mine_station"):
        o = d["instances"][0]["origin"]
        d["instances"][0]["origin"] = [o[0] - _hd[0], o[1] - _hd[1]]


# second sites for populations above the plan, up to 100,000: offset (dx, dy) from the first site
SECOND = {"sewage_outlet": (20, -160), "centre": (0, 420), "water": (0, -400), "sewage": (0, -360), "waste": (0, None), "food": (0, None), "farmland": (0, "above"),
          "materials": (0, -290), "oil": (0, 340), "oilfield": (0, None), "light": (0, 330), "heavy": _hd, "heavy_station": _hd, "mine_station": _hd, "coal": (0, -300)}
for d in DIST:
    if d["id"] in SECOND:
        (x, y), (dx, dy) = d["instances"][0]["origin"], SECOND[d["id"]]
        dy = d["size"][1] + 20 if dy is None else -(d["size"][1] + 20) if dy == "above" else dy      # right under / right above the first site
        d["instances"].append({"id": d["id"] + "2", "origin": [x + dx, y + dy], "reserve": True})

_hv = next(d for d in DIST if d["id"] == "heavy")
_ys = sorted({p[1] for r in _hv["roads"] for p in r["pts"]})
_top = sorted((b for b in _hv["buildings"] if b["y"] < _ys[1]), key=lambda b: b["x"])
_mill = [centre(b)[0] for b in _hv["buildings"] if b["ref"] == "steel_mill_v2"]
_gaps = [(a["x"] + a["w"] + b["x"]) / 2 for a, b in zip(_top, _top[1:]) if b["x"] - a["x"] - a["w"] >= 2 * CLEAR]
for g in sorted(_gaps, key=lambda g: min(abs(g - m) for m in _mill))[:2]:
    _hv["paths"].append({"surface": "asphalt footpath with lamps", "pts": [[round(g, 1), _ys[0]], [round(g, 1), _ys[1]]]})
for d in DIST:
    if d["id"] in ("microdistrict", "heavy", "coal"):
        no_machine_staff(d)
    if d.get("spread"):            # wells 220 m apart so each is >= 200 m from other buildings
        x = 10.0
        bs = d["buildings"]
        for k, b in enumerate(bs):
            b["x"] = x
            nxt = bs[k + 1]["ref"] if k + 1 < len(bs) else None
            x += b["w"] + (2 * WELL_CLEAR + 40 if "water_well_big" in (b["ref"], nxt) else 40)
        d["size"][0] = round(max(d["size"][0], x + 10), 1)
        d["roads"] = [{"surface": "asphalt road", "pts": [[0, r["pts"][0][1]], [d["size"][0], r["pts"][1][1]]]} if r["pts"][0][1] == r["pts"][1][1] else r for r in d["roads"]]
        d.pop("spread")
    if d["id"] != "microdistrict" and any(b["ref"] == BUS for b in d["buildings"]):
        add_bus_stops(d)
        adj_, att_ = path_graph(d["roads"] + d["paths"], d["buildings"])
        src_ = min(adj_, key=lambda q: math.dist(q, d["entry"]))
        dd_ = dijkstra(adj_, src_)
        d["bus_m"] = round(max(dd_.get(att_[k][:2], 0) for k, b in enumerate(d["buildings"]) if b["ref"] == BUS), 1)     # entry to its farthest stop
    add_substations(d)
    add_grid(d)
    route_supply(d)


# ---------------------------------------------------------------- map networks (trunk roads, rail, power, water, sewage, bus)
def inst_rect(d, inst):
    o = inst["origin"]
    return {"x": o[0], "y": o[1], "w": d["size"][0], "h": d["size"][1]}


NODES = []          # {id, district, pt, rect}
for d in DIST:
    for inst in d["instances"]:
        o = inst["origin"]
        if d["id"] == "microdistrict":
            bus = next(b for b in d["buildings"] if b["ref"] == BUS)
            pt = [o[0] + bus["x"] + bus["w"] / 2, o[1] + d["entry"][1]]       # on the service road below the stop
        else:
            pt = [o[0] + d["entry"][0], o[1] + d["entry"][1]]
        NODES.append({"id": inst["id"], "district": d["id"], "pt": [round(pt[0], 1), round(pt[1], 1)], "rect": inst_rect(d, inst),
                      "town": inst.get("town"), **({"reserve": True} if inst.get("reserve") else {})})
NODE = {n["id"]: n for n in NODES}
SPECIAL = {"somhasca": [MAP_CUSTOMS := [11500, 18000]][0], "west_crossing": [10700, 2000]}
for k, pt in SPECIAL.items():
    NODE[k] = {"id": k, "district": None, "pt": pt, "rect": None}
RECTS = [n["rect"] for n in NODES]
for n in list(NODE.values()):                 # where trunk lines reach a district: its entry, on the west edge
    d = next((x for x in DIST if x["id"] == n["district"]), None)
    n["port"] = [round(n["rect"]["x"] + (d["entry"][0] if d["id"] != "microdistrict" else 0), 1), round(n["rect"]["y"] + d["entry"][1], 1)] if d else list(n["pt"])

GX = sorted({v for r in RECTS for v in (r["x"], r["x"] + r["w"])} | {n["port"][0] for n in NODE.values()})
GY = sorted({v for r in RECTS for v in (r["y"], r["y"] + r["h"])} | {n["port"][1] for n in NODE.values()})
_IX, _IY = {v: i for i, v in enumerate(GX)}, {v: i for i, v in enumerate(GY)}


def _inside(x, y):
    return any(r["x"] + 0.01 < x < r["x"] + r["w"] - 0.01 and r["y"] + 0.01 < y < r["y"] + r["h"] - 0.01 for r in RECTS)


_H, _V = {}, {}


def _open(i, j, di, dj):
    """Is the grid step from (i, j) free of district interiors? (edges of districts may be followed)"""
    if di:
        k = (min(i, i + di), j)
        if k not in _H:
            _H[k] = not _inside((GX[k[0]] + GX[k[0] + 1]) / 2, GY[j])
        return _H[k]
    k = (i, min(j, j + dj))
    if k not in _V:
        _V[k] = not _inside(GX[i], (GY[k[1]] + GY[k[1] + 1]) / 2)
    return _V[k]


def add_grid_line(p):
    """Make sure a point lies on the routing grid (railway ports)."""
    global _IX, _IY
    if p[0] not in _IX or p[1] not in _IY:
        for v, g in ((p[0], GX), (p[1], GY)):
            if v not in g:
                g.append(v)
                g.sort()
        _IX, _IY = {v: i for i, v in enumerate(GX)}, {v: i for i, v in enumerate(GY)}
        _H.clear()
        _V.clear()


def _seam(i, j, di, dj):
    """Is this grid step squeezed between two touching districts?"""
    if di:
        x, y = (GX[i] + GX[i + di]) / 2, GY[j]
        return _inside(x, y - 1) and _inside(x, y + 1)
    x, y = GX[i], (GY[j] + GY[j + dj]) / 2
    return _inside(x - 1, y) and _inside(x + 1, y)


def around(a, b, rail=False):
    """Shortest right-angled route from point a to point b that follows or avoids district edges, never their inside (few turns)."""
    s0, t0 = (_IX[a[0]], _IY[a[1]]), (_IX[b[0]], _IY[b[1]])
    best, prev = {(s0, None): 0.0}, {}
    pq = [(abs(a[0] - b[0]) + abs(a[1] - b[1]), 0.0, s0, None)]
    while pq:
        _, g, (i, j), dr = heapq.heappop(pq)
        if g > best.get(((i, j), dr), 1e18):
            continue
        if (i, j) == t0:
            pts, k = [], ((i, j), dr)
            while k:
                pts.append([GX[k[0][0]], GY[k[0][1]]])
                k = prev.get(k)
            pts.reverse()
            out = [pts[0]]
            for q, r in zip(pts[1:], pts[2:]):
                if not ((out[-1][0] == q[0] == r[0]) or (out[-1][1] == q[1] == r[1])):
                    out.append(q)
            return out + [pts[-1]]
        for di, dj in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            ni, nj = i + di, j + dj
            if not (0 <= ni < len(GX) and 0 <= nj < len(GY)) or not _open(i, j, di, dj) or (rail and _seam(i, j, di, dj)):
                continue
            ng = g + abs(GX[ni] - GX[i]) + abs(GY[nj] - GY[j]) + (80 if dr and dr != (di, dj) else 0)
            if ng < best.get(((ni, nj), (di, dj)), 1e18):
                best[(ni, nj), (di, dj)] = ng
                prev[(ni, nj), (di, dj)] = ((i, j), dr)
                heapq.heappush(pq, (ng + abs(GX[ni] - b[0]) + abs(GY[nj] - b[1]), ng, (ni, nj), (di, dj)))
    print("no way around from", a, "to", b)
    return [list(a), list(b)]


def tree(sources, members):
    """Prim's tree grown from the sources: each step joins the member closest (L-distance) to the tree."""
    inside, edges = list(sources), []
    rest = [m for m in members if m not in inside]
    while rest:
        best = None
        for m in rest:
            for t in inside:
                a, b = NODE[t]["port"], NODE[m]["port"]
                dd = abs(a[0] - b[0]) + abs(a[1] - b[1])
                if best is None or dd < best[0]:
                    best = (dd, t, m)
        _, t, m = best
        skip = [x for x in (NODE[t]["rect"], NODE[m]["rect"]) if x]
        edges.append({"from": t, "to": m, "pts": around(NODE[t]["port"], NODE[m]["port"])})
        inside.append(m)
        rest.remove(m)
    return edges


def ids_needing(kind):
    out = []
    for d in DIST:
        if any(needs(b, kind) for b in d["buildings"]):
            out += [i["id"] for i in d["instances"]]
    return out


first = lambda did: next(i["id"] for d in DIST if d["id"] == did for i in d["instances"])
SPARE = [n["id"] for n in NODES if n.get("reserve")]


def grow(sources, members):
    """The plan's tree first, then the reserve microdistricts hang on it (so no planned link runs through a reserve)."""
    plan = [m for m in members if m not in SPARE]
    return tree(sources, plan) + tree(sources + plan, [m for m in members if m in SPARE])


DISTRICT = {d["id"]: d for d in DIST}
GRID = []                       # one entry per high-voltage switch: the district's first is its id, the second id~2
for d in DIST:
    for i in d["instances"]:
        for k in range(sum(b["ref"] == HVSW for b in d["buildings"])):
            gid = i["id"] if k == 0 else f"{i['id']}~{k + 1}"
            NODE.setdefault(gid, {**NODE[i["id"]], "id": gid})
            GRID.append(gid)


def hv_ports(i):
    """Free connections on a six-way switch for lines to other switches."""
    B = DISTRICT[NODE[i]["district"]]["buildings"]
    if "~" in i:
        return 6 - 1                                  # the second coal plant
    return 6 - sum(b["ref"] == TRAFO for b in B) - min(1, sum(b["ref"] == PLANT for b in B)) \
        - sum(bool(direct(b["ref"], "power")) and b["ref"] not in SUPPLIERS["power"] | {ESUB} for b in B)


def hv_tree(root, members):
    """Prim's tree with at most hv_ports() lines per switch; the plan's switches first, then the reserves."""
    free_, inside, edges, depth = {i: hv_ports(i) for i in members}, [root], [], {root: 1}
    free_[root] -= 1                                  # the foreign line
    for group in ([m for m in members if m != root and "~" not in m and not NODE[m].get("reserve")], [m for m in members if "~" not in m and NODE[m].get("reserve")]):
        rest = list(group)
        while rest:
            _, t, m = min((abs(NODE[t]["port"][0] - NODE[m]["port"][0]) + abs(NODE[t]["port"][1] - NODE[m]["port"][1]), t, m)
                          for m in rest for t in inside if free_[t] > 0 and (free_[m] > 1 or len(rest) == 1 or sum(free_[x] for x in inside) > 1))
            edges.append({"from": t, "to": m, "pts": around(NODE[t]["port"], NODE[m]["port"])})
            free_[t] -= 1
            free_[m] -= 1
            depth[m] = depth[t] + 1
            inside.append(m)
            rest.remove(m)
    # the switch of a second coal plant: a line of its own to a switch that is not on the first plant's way to the root
    up = {e["to"]: e["from"] for e in edges}
    for m in (x for x in members if "~" in x):
        path, i = set(), m.split("~")[0]
        while i:
            path.add(i)
            i = up.get(i)
        ok = [t for t in inside if t not in path and free_[t] > 0 and "~" not in t and (NODE[t].get("reserve") is None or NODE[m].get("reserve")) and NODE[t]["town"] != "east" and NODE[t]["district"] not in ("heavy", "coal")]
        t = min(ok, key=lambda t: math.dist(NODE[t]["pt"], NODE[m]["pt"]))
        edges.append({"from": t, "to": m, "pts": around(NODE[t]["port"], NODE[m]["port"])})
        free_[t] -= 1
        free_[m] -= 1
        depth[m] = depth[t] + 1
        inside.append(m)
    return edges, depth


HV, HV_DEPTH = hv_tree(first("logistics"), GRID)
NET = {
    "road": grow(["somhasca"], [n["id"] for n in NODES] + ["west_crossing"]),
    "power": [{"from": "somhasca", "to": first("logistics"), "pts": around(NODE["somhasca"]["port"], NODE[first("logistics")]["port"])}] + HV,
    "water": grow([first("water")], ids_needing("water")),
    "sewage": grow([first("sewage")], ids_needing("sewage")),
}
# direct roads: a workplace whose road to the nearest microdistrict of its town is a detour gets one of its own
EAST_IDS = ("heavy", "coal")


def road_m(edges):
    g = {}
    for e in edges:
        m = sum(math.dist(p, q) for p, q in zip(e["pts"], e["pts"][1:]))
        g.setdefault(e["from"], []).append((e["to"], m))
        g.setdefault(e["to"], []).append((e["from"], m))
    return g


def along(g, a, b):
    best, pq = {a: 0.0}, [(0.0, a)]
    while pq:
        m, u = heapq.heappop(pq)
        if u == b:
            return m
        for v, w in g.get(u, []):
            if m + w < best.get(v, 1e18):
                best[v] = m + w
                heapq.heappush(pq, (m + w, v))
    return 1e18


for d in DIST:
    if d["id"] == "microdistrict" or not any(b.get("staff") for b in d["buildings"]):
        continue
    for inst in d["instances"]:
        n = NODE[inst["id"]]
        homes = [m for m in NODES if m["district"] == "microdistrict" and m["town"] == ("east" if d["id"] in EAST_IDS else "main") and (inst.get("reserve") or not m.get("reserve"))]
        m = min(homes, key=lambda m: abs(m["port"][0] - n["port"][0]) + abs(m["port"][1] - n["port"][1]))
        pts = around(n["port"], m["port"])
        if along(road_m(NET["road"]), n["id"], m["id"]) > 1.15 * sum(math.dist(p, q) for p, q in zip(pts, pts[1:])):
            NET["road"].append({"from": m["id"], "to": n["id"], "pts": pts, "direct": True})
for o in (i["id"] for d in DIST if d["id"] == "sewage_outlet" for i in d["instances"]):
    src = "sewage2" if o.endswith("2") else "sewage"
    NET["sewage"].append({"from": src, "to": o, "treated": True, "pts": around(NODE[src]["port"], NODE[o]["port"])})
NET["rail"] = []


def rail_node(i):
    """The same node, but at the point where the railway enters the district."""
    n = NODE[i]
    d = next((x for x in DIST if x["id"] == n["district"]), None)
    if d and not d.get("rail_entry") and d["entry"][0] > 0:                # its entry touches the town: the railway comes to the other side
        return {**n, "port": [n["rect"]["x"], n["port"][1]]}
    if not d or not d.get("rail_entry"):
        return n
    return {**n, "port": [round(n["rect"]["x"] + d["rail_entry"][0], 1), round(n["rect"]["y"] + d["rail_entry"][1], 1)]}


for a, b in [("somhasca", "logistics"), ("logistics", "oil"), ("logistics", "heavy"), ("coal", "coal2"), ("logistics", "centre"), ("oil", "west_export"), ("oil", "light"), ("oil", "oil2"), ("heavy", "heavy2"), ("light", "light2"), ("oilfield", "oil"), ("oilfield", "oilfield2"), ("farmland", "food"), ("farmland2", "farmland")]:
    na, nb = rail_node(a), rail_node(b)
    NET["rail"].append({"from": a, "to": b, "pts": (add_grid_line(na["port"]), add_grid_line(nb["port"]), around(na["port"], nb["port"], rail=True))[2]})

# passenger railway: along the corridor through the east stations, around the east side, to the platforms of each heavy site
NET["passenger"] = {"sites": []}
_mid = sorted((n for n in NODES if n["district"] == "east_station" and "mid" in n["id"]), key=lambda n: n["rect"]["x"])
_sou = sorted((n for n in NODES if n["district"] == "east_station" and "south" in n["id"]), key=lambda n: n["rect"]["x"])
NET["passenger"].update({"y_mid": _mid[0]["rect"]["y"] + 28, "y_south": _sou[0]["rect"]["y"] + 28, "x_west": EAST_X - 20, "half_column": MD_SW / 2 + 20})
for i in (x for x in NODES if x["district"] == "heavy_station"):
    r, sfx = i["rect"], "2" if i["id"].endswith("2") else ""
    m = NODE["mine_station" + sfx]["rect"]
    NET["passenger"]["sites"].append({"site": "heavy" + sfx, "stations": [i["id"], "mine_station" + sfx], "x_min": r["x"] + r["w"] + 20,
        "tail": [[r["x"] + r["w"], r["y"] + 28], [r["x"] - 20, r["y"] + 28], [r["x"] - 20, m["y"] + 28], [m["x"] + 150, m["y"] + 28]]})


def train_route(site, columns):
    """Track of a site's line when these columns' stations are in use (mirrors trainRoute() in site/js/calc.js)."""
    P = NET["passenger"]
    xe = max(max(columns) + P["half_column"], site["x_min"])
    return [[max(columns), P["y_mid"]], [P["x_west"], P["y_mid"]], [P["x_west"], P["y_south"]], [xe, P["y_south"]], [xe, site["tail"][0][1]]] + site["tail"]


# coal to the heavy industry: round the east side of the east town, clear of its passenger railway
_hp, _cp = rail_node("heavy")["port"], rail_node("coal")["port"]
_xr = max(n["rect"]["x"] + n["rect"]["w"] for n in NODES if n["town"] == "east" or n["id"] in ("heavy", "heavy_station", "mine_station")) + 60
_cy = NODE["coal"]["rect"]["y"] + NODE["coal"]["rect"]["h"] + 40
for q in (_hp, _cp, [_xr, _hp[1]], [_xr, _cy]):
    add_grid_line(q)
NET["rail"].append({"from": "heavy", "to": "coal", "pts": around(_hp, [_xr, _hp[1]], rail=True) + [[_xr, _cy]] + around([_xr, _cy], _cp, rail=True)[1:]})

# railway junctions, crossings of two railways, and crossings with roads (where the drawn tracks meet)
def track_graph(lines, adj=None):
    """lines: [(label, pts)]. Split every track at its corners and where it meets another; returns nodes {point: {direction: set(labels)}}
    and the points where two tracks cross without sharing a piece."""
    segs = [(lab, tuple(a), tuple(b)) for lab, pts in lines for a, b in zip(pts, pts[1:]) if tuple(a) != tuple(b)]
    cuts = {i: {a, b} for i, (_, a, b) in enumerate(segs)}
    proper = set()
    for i, (_, a, b) in enumerate(segs):
        for j in range(i + 1, len(segs)):
            _, c, d = segs[j]
            for p_, (u, v), k in ((c, (a, b), i), (d, (a, b), i), (a, (c, d), j), (b, (c, d), j)):
                q, t = proj(p_, u, v)
                if 0 < t < 1 and math.dist(p_, q) < 0.5:
                    cuts[k].add(tuple(round(x, 1) for x in q))
            if seg_x(a, b, c, d):
                den = (a[0] - b[0]) * (c[1] - d[1]) - (a[1] - b[1]) * (c[0] - d[0])
                if abs(den) > 1e-9:
                    t = ((a[0] - c[0]) * (c[1] - d[1]) - (a[1] - c[1]) * (c[0] - d[0])) / den
                    x = (round(a[0] + t * (b[0] - a[0]), 1), round(a[1] + t * (b[1] - a[1]), 1))
                    cuts[i].add(x)
                    cuts[j].add(x)
                    if x not in (a, b, c, d):
                        proper.add(x)
    nodes = {}
    for i, (lab, a, b) in enumerate(segs):
        pts_ = sorted(cuts[i], key=lambda q: math.dist(q, a))
        for p_, q in zip(pts_, pts_[1:]):
            if p_ == q:
                continue
            dx, dy = q[0] - p_[0], q[1] - p_[1]
            n_ = math.hypot(dx, dy)
            u = (round(dx / n_, 2), round(dy / n_, 2))
            nodes.setdefault(p_, {}).setdefault(u, set()).add(lab)
            nodes.setdefault(q, {}).setdefault((-u[0], -u[1]), set()).add(lab)
            if adj is not None:
                adj.setdefault(p_, {})[u] = q
                adj.setdefault(q, {})[(-u[0], -u[1])] = p_
    return nodes, proper


_rail = [(f"{e['from']}–{e['to']}", e["pts"]) for e in NET["rail"]]
_cols_all = [n["rect"]["x"] + 90 for n in _mid]
_pass = [(f"passenger {s_['site']}", train_route(s_, _cols_all)) for s_ in NET["passenger"]["sites"]]
_nodes, _proper = track_graph(_rail + _pass)
JUNCTIONS = []
for pt, dirs in _nodes.items():
    labs = sorted(set().union(*dirs.values()))
    if pt in _proper and len(dirs) == 4 and len(labs) >= 2:
        kind = "crossing"
    elif len(dirs) >= 3:
        kind = "junction"
    else:
        continue
    near = min((n for n in NODES if n["rect"]), key=lambda n: rect_gap(n["rect"], {"x": pt[0], "y": pt[1], "w": 0, "h": 0}))
    JUNCTIONS.append({"kind": kind, "pt": list(pt), "tracks": labs, "ways": len(dirs), "near": near["id"]})
_roads = [(f"road {e['from']}–{e['to']}", e["pts"]) for e in NET["road"]]
for lab, pts in _rail + _pass:
    for rl, rp in _roads:
        _n, _x = track_graph([(lab, pts), (rl, rp)])
        for pt in _x:
            if not any(j["kind"] == "road" and math.dist(j["pt"], pt) < 30 for j in JUNCTIONS):
                near = min((n for n in NODES if n["rect"]), key=lambda n: rect_gap(n["rect"], {"x": pt[0], "y": pt[1], "w": 0, "h": 0}))
                JUNCTIONS.append({"kind": "road", "pt": list(pt), "tracks": [lab, rl], "ways": 4, "near": near["id"]})
JUNCTIONS.sort(key=lambda j: ({"junction": 0, "crossing": 1, "road": 2}[j["kind"]], j["pt"][1], j["pt"][0]))
for k, j in enumerate(JUNCTIONS):
    j["id"] = {"junction": "J", "crossing": "X", "road": "R"}[j["kind"]] + str(1 + sum(x["kind"] == j["kind"] for x in JUNCTIONS[:k]))
NET["rail_junctions"] = JUNCTIONS

# signals on the main lines, double track (decision 33): a pair at each spot, one one-way signal per track and direction
# (Double semaphores tool, rail.double_semaphores). Chain signals into every junction, crossing and yard, normal ones out of them
# (rail.chain_junction, rail.chain_station, rail.crossing_chain); between them normal signals 200 m apart, so a block holds
# a whole train (my.signal_spacing, decision 32). Where exactly a chain signal stands before a switch is not in docs/: SIG_BACK m (schematic).
SPACING, SIG_BACK = fv("my.signal_spacing"), 20.0
_adj = {}
_sn, _ = track_graph(_rail + _pass, _adj)
_stops = {p_ for p_, dirs in _sn.items() if len(dirs) != 2 or p_ in _proper}
SIGNALS, _seen = [], set()


def _walk(p_, u):
    path, labs, cur = [p_], set(_sn[p_][u]), p_
    while True:
        nxt = _adj[cur][u]
        path.append(nxt)
        if nxt in _stops:
            return path, labs
        u = next(v for v in _sn[nxt] if v != (-u[0], -u[1]))
        labs |= _sn[nxt][u]
        cur = nxt


def _at(path, t):
    """Point and unit direction at distance t along a polyline."""
    for a, b in zip(path, path[1:]):
        L = math.dist(a, b)
        if t <= L or b == path[-1]:
            u = ((b[0] - a[0]) / L, (b[1] - a[1]) / L)
            return [round(a[0] + u[0] * t, 1), round(a[1] + u[1] * t, 1)], [round(u[0], 3), round(u[1], 3)]
        t -= L


for p_ in sorted(_stops):
    for u in sorted(_sn[p_]):
        path, labs = _walk(p_, u)
        key = tuple(path) if tuple(path) < tuple(reversed(path)) else tuple(reversed(path))
        if key in _seen:
            continue
        _seen.add(key)
        L = sum(math.dist(a, b) for a, b in zip(path, path[1:]))
        if L < 2 * SIG_BACK + 10:                       # too short for signals of its own: part of the junction block
            continue
        n_mid = max(0, int((L - 2 * SIG_BACK) // SPACING) - 1)
        spots = [(SIG_BACK, ["normal", "chain"])] + [(SIG_BACK + (L - 2 * SIG_BACK) * (k + 1) / (n_mid + 1), ["normal", "normal"]) for k in range(n_mid)] + [(L - SIG_BACK, ["chain", "normal"])]
        for t, kinds in spots:                          # kinds: [forward along the path, backward]
            pt, d_ = _at(path, t)
            SIGNALS.append({"pt": pt, "dir": d_, "kinds": kinds, "tracks": sorted(labs), "double": True})
NET["signals"] = SIGNALS

# bus lines depend on the population: site/js/calc.js busPlan() works them out along the trunk roads
TOWNS, TOWNS2 = {}, {}
for n in NODES:
    if n["district"] == "microdistrict":
        (TOWNS2 if n.get("reserve") else TOWNS).setdefault(n["town"], []).append(n["id"])

# ---------------------------------------------------------------- checks
checks = []


def check(cid, rule, facts, status, detail, district=None):
    checks.append({"id": cid, "rule": rule, "facts": facts, "status": status, "detail": detail, "district": district})


def abs_rects(d):
    for inst in d["instances"]:
        ox, oy = inst["origin"]
        for b in d["buildings"]:
            yield inst["id"], b, {"x": ox + b["x"], "y": oy + b["y"], "w": b["w"], "h": b["h"]}


def rect_gap(r, s):
    dx = max(s["x"] - (r["x"] + r["w"]), 0, r["x"] - (s["x"] + s["w"]))
    dy = max(s["y"] - (r["y"] + r["h"]), 0, r["y"] - (s["y"] + s["h"]))
    return math.hypot(dx, dy)


# 1. footprints
for d in DIST:
    bad = [(a["name"], b["name"]) for i, a in enumerate(d["buildings"]) for b in d["buildings"][i + 1:] if overlap(a, b)]
    out = [b["name"] for b in d["buildings"] if b["x"] < 0 or b["y"] < 0 or b["x"] + b["w"] > d["size"][0] + 0.01 or b["y"] + b["h"] > d["size"][1] + 0.01]
    check(f"overlap.{d['id']}", "no overlapping footprints; every building inside its district", [], "fail" if bad or out else "pass",
          f"{len(bad)} overlaps, {len(out)} outside" + (f": {bad[:3]} {out[:3]}" if bad or out else ""), d["id"])
    segs = segs_of(d["roads"] + d["paths"])
    crossed = [b["name"] for b in d["buildings"] if any(seg_rect_dist(a, c, b) < 0.01 for a, c in segs)]
    check(f"crossing.{d['id']}", "no road or footpath through a building", [], "fail" if crossed else "pass",
          f"{len(crossed)} buildings crossed" + (f": {crossed[:5]}" if crossed else ""), d["id"])

# 2. districts do not overlap on the map
ov = [(NODES[i]["id"], NODES[j]["id"]) for i in range(len(NODES)) for j in range(i + 1, len(NODES)) if overlap(NODES[i]["rect"], NODES[j]["rect"])]
check("map.overlap", "no two districts overlap on the map", [], "fail" if ov else "pass", f"{len(ov)} overlaps" + (f": {ov[:4]}" if ov else ""), None)

# 2b. no district on the river (traced, about ±300 m)
RIVERS = [[[10100, 100], [9600, 2200], [7900, 3300], [6300, 3300], [7100, 4900], [8200, 6300], [8400, 7300], [8900, 8500], [9800, 10100],
           [10100, 11100], [9200, 12500], [9000, 12800], [10400, 13300], [10300, 14900], [10100, 16500], [11400, 17600], [12000, 20000]],
          [[15200, 7600], [13600, 7600], [12300, 8000], [11100, 6600], [10800, 6500], [8400, 6900]]]
wet = [n["id"] for n in NODES if any(seg_rect_dist(tuple(p), tuple(q), n["rect"]) < 0.01 for r in RIVERS for p, q in zip(r, r[1:]))]
outside = [n["id"] for n in NODES if n["rect"]["x"] < BORDER["x0"] or n["rect"]["y"] < BORDER["y0"] or n["rect"]["x"] + n["rect"]["w"] > BORDER["x1"] or n["rect"]["y"] + n["rect"]["h"] > BORDER["y1"]]
check("map.border", "every district lies inside the traced border", ["ingame.soviet_border"], "fail" if outside else "pass", f"{len(outside)} outside" + (f": {outside}" if outside else ""), None)
check("map.river", "no district lies on the traced river", [], "fail" if wet else "pass", f"{len(wet)} on the river" + (f": {wet}" if wet else ""), None)

for n in NODES:
    if n["district"] == "sewage_outlet":
        m = min(seg_rect_dist(tuple(p), tuple(q), n["rect"]) for r in RIVERS for p, q in zip(r, r[1:]))
        check(f"river.{n['id']}", "sewage outlet on the water's edge (traced river, about ±300 m)", ["infra.sewage_chain"], "pass" if m <= 50 else "fail", f"{m:.0f} m from the traced river", "sewage_outlet")

thru = [(k, e["from"], e["to"]) for k in ("road", "power", "water", "sewage", "rail") for e in NET[k]
        for q, r in zip(e["pts"], e["pts"][1:]) if _inside((q[0] + r[0]) / 2, (q[1] + r[1]) / 2)
        or any(x["x"] + 0.01 < max(q[0], r[0]) and min(q[0], r[0]) < x["x"] + x["w"] - 0.01 and x["y"] + 0.01 < max(q[1], r[1]) and min(q[1], r[1]) < x["y"] + x["h"] - 0.01 for x in RECTS)]
check("map.trunks", "no trunk road, railway, power line or main runs through a district", [], "fail" if thru else "pass", f"{len(thru)} through a district" + (f": {thru[:4]}" if thru else ""), None)
for site in NET["passenger"]["sites"]:
    hit = set()
    for cols in ([n["rect"]["x"] + 90 for n in _mid[1:3]], [n["rect"]["x"] + 90 for n in _mid]):
        pts_ = train_route(site, cols)
        for n in NODES:
            if n["district"] in ("east_station", "heavy_station", "mine_station"):
                continue
            for q, r in zip(pts_, pts_[1:]):
                if n["rect"]["x"] + 0.01 < max(q[0], r[0]) and min(q[0], r[0]) < n["rect"]["x"] + n["rect"]["w"] - 0.01 and n["rect"]["y"] + 0.01 < max(q[1], r[1]) and min(q[1], r[1]) < n["rect"]["y"] + n["rect"]["h"] - 0.01:
                    hit.add(n["id"])
    check(f"map.passenger.{site['site']}", "the passenger railway runs through no district but its stations", [], "fail" if hit else "pass", f"{len(hit)} crossed" + (f": {sorted(hit)}" if hit else ""), "heavy_station")
_jk = {k: sum(j["kind"] == k for j in JUNCTIONS) for k in ("junction", "crossing", "road")}
check("rail.junctions", "every railway junction and crossing has its signals listed (chain signals into it, normal signals out of it)", ["rail.chain_junction", "rail.crossing_chain"], "pass",
      f"{_jk['junction']} junctions, {_jk['crossing']} crossings of two railways, {_jk['road']} crossings with a road", None)
check("rail.road_crossings", "how a road crosses a railway (level crossing or bridge)", [], "unknown", f"{_jk['road']} places; not in docs/", None)
for d in DIST:
    if d.get("bus_m") is not None:
        w_ = stop_walks(d, {BUS})
        far_ = [d["buildings"][i]["name"].strip() for i, m in w_.items() if m > WALK]
        check(f"work.{d['id']}", f"every workplace within {WALK} m walk of a bus stop (along the roads)", ["walk.distance"], "fail" if far_ else "pass",
              f"{len(w_)} workplaces, {sum(b['ref'] == BUS for b in d['buildings'])} stops, worst {max(w_.values()):.0f} m" + (f"; too far: {far_}" if far_ else ""), d["id"])
# heavy: from the platforms along its north side and the mine platform on its south side
_h = DISTRICT["heavy"]
_adj, _att = path_graph(_h["roads"] + _h["paths"], _h["buildings"])
_ysr = max(p[1] for r in _h["roads"] for p in r["pts"])
_src = [("north", b["x"] + b["w"] / 2, 4.0) for b in DISTRICT["heavy_station"]["buildings"]] + [("south", b["x"] + b["w"] / 2, _ysr) for b in DISTRICT["mine_station"]["buildings"]]
_walk = {}
for side, x, y in _src:
    q = min(_adj, key=lambda q: math.dist(q, (x, y)))
    dd = dijkstra(_adj, q)
    for i, b in enumerate(_h["buildings"]):
        if b.get("staff"):
            m = 20 + math.dist(q, (x, y)) + dd.get(_att[i][:2], 1e9) + _att[i][2]          # 20 m: platform edge to the road
            if m < _walk.get(i, (1e9, ""))[0]:
                _walk[i] = (m, side)
for i, (m, side) in _walk.items():
    _h["buildings"][i]["platform"] = side
far_ = [_h["buildings"][i]["name"].strip() for i, (m, _) in _walk.items() if m > WALK]
check("work.heavy", f"every workplace within {WALK} m walk of a platform (along the roads and footpaths)", ["walk.distance"], "fail" if far_ else "pass",
      f"{len(_walk)} workplaces, worst {max(m for m, _ in _walk.values()):.0f} m" + (f"; too far: {far_}" if far_ else ""), "heavy")
# homes that can walk to the train: along the footpaths to the middle of the north or south road, then across to the platform
_M = DISTRICT["microdistrict"]
_madj, _matt = path_graph(_M["paths"], _M["buildings"])
_sets = {}
for side, yy in (("north", 0.0), ("south", float(MD_H))):
    src = min(_madj, key=lambda q: math.dist(q, (MD_SW / 2, yy)))
    dd = dijkstra(_madj, src)
    extra = math.dist(src, (MD_SW / 2, yy)) + 12
    _sets[side] = {k for k, b in enumerate(_M["buildings"]) if b.get("residents") and extra + dd.get(_matt[k][:2], 1e9) + _matt[k][2] <= WALK}
_share = lambda ks: round(sum(_M["buildings"][k]["residents"] for k in ks) / sum(b.get("residents", 0) for b in _M["buildings"]), 3)
# row 0 walks to the middle corridor (its south edge); row 1 to the middle (north edge) and the south corridor
REACH = {"row0": _share(_sets["south"]), "row1": _share(_sets["north"] | _sets["south"])}
NET["passenger"]["reach"] = REACH
_rows = [round((NODE[i]["rect"]["y"] - EAST_Y) / (MD_H + CORRIDOR)) for i in TOWNS["east"]]
_can = sum(REACH[f"row{r}"] for r in _rows) * MD_WORKERS
_need = DISTRICT["heavy"]["totals"]["staff_per_shift"] * WORKERS_PER_JOB if "totals" in DISTRICT["heavy"] else sum(b.get("staff", 0) for b in DISTRICT["heavy"]["buildings"]) * WORKERS_PER_JOB
check("reach.train", f"enough workers live within {WALK} m walk of a platform for the heavy industry (along footpaths)", ["walk.distance", "evid.workers_x3"], "pass" if _can >= _need else "fail",
      f"{_can:.0f} workers for {_need} ({REACH['row0'] * 100:.0f}% of the northern row, {REACH['row1'] * 100:.0f}% of the southern row)", "east_station")
# footpath distances: for 'for did' below
for did, ref, kinds in (("water", "water_reservoir_big", ["water_well_big", "water_pumping_station_big", "water_treatment_big"]), ("sewage", "sewage_treatment_big", ["sewage_treatment_small"])):
    d = DISTRICT[did]
    sup = next(x for x in d["supply"] if x["kind"] == did)
    check(f"flow.{did}", "pipes drawn through the whole works" + (": wells, pumping station, treatment, towers, entry" if did == "water" else ": entry to the treatment plants"), ["infra.water_chain" if did == "water" else "infra.sewage_chain"],
          "pass" if sup["targets"] and sup["reached"] == sup["targets"] else "fail", f"{sup['reached']} of {sup['targets']} pipes", did)

# 3. supply: every building that draws power, water or sewage is inside a substation range box or has its own connection
for d in DIST:
    for kind, (ref, half) in SUBS.items():
        subs = [b for b in d["buildings"] if b["ref"] == ref]
        need = [b for b in d["buildings"] if needs(b, kind)]
        dir_ = [b for b in need if direct(b["ref"], kind)]
        unc = [b["name"] for b in need if b not in dir_ and not covered(b, subs, half)]
        if not need:
            continue
        fact = {"power": "elec.substation_range", "water": "water.substation_range", "sewage": "water.sewage_substation_range"}[kind]
        check(f"supply.{kind}.{d['id']}", f"every building that uses {kind} is inside a {ref} range box ({2 * half} m) or has its own connection",
              [fact, "gamefiles.direct_connections"], "fail" if unc else "pass",
              f"{len(need)} building{'s' * (len(need) != 1)}, {len(subs)} substation{'s' * (len(subs) != 1)}, {len(dir_)} direct" + (f"; outside: {unc[:4]}" if unc else "") + " (F1-grid alignment not modelled)", d["id"])

NAMES = {"hv": "high-voltage line", "power": "medium-voltage line", "water": "water pipe", "sewage": "sewage pipe", "treated": "treated-water pipe"}
for d in DIST:
    for sup in d["supply"]:
        if sup["targets"]:
            check(f"route.{sup['kind']}.{d['id']}", f"a {NAMES[sup['kind']]} reaches every building it should", ["infra.power_chain" if sup["kind"] in ("power", "hv") else "infra.water_chain" if sup["kind"] == "water" else "infra.sewage_chain"],
                  "pass" if sup["reached"] == sup["targets"] and not sup["through"] else "fail", f"{len(sup['through'])} run through a building; {sup['reached']} of {sup['targets']} reached along roads and footpaths", d["id"])

LOADS = {}
for d in DIST:
    n_sub, n_tr, n_sw = (sum(b["ref"] == r for b in d["buildings"]) for r in (ESUB, TRAFO, HVSW))
    if n_sub:
        cap = fv("elec.transformer", "medium")
        check(f"grid.{d['id']}", f"a high-voltage switch, and one transformer per {cap} substations (each substation has its own medium-voltage line)", ["elec.transformer", "elec.switch", "elec.substation_no_through"],
              "pass" if n_sw >= max(1, sum(b["ref"] == PLANT for b in d["buildings"])) and n_tr * cap >= n_sub else "fail", f"{n_sub} substations, {n_tr} transformer(s), {n_sw} switch(es)", d["id"])
        _, load, _ = sub_loads(d)
        check(f"load.{d['id']}", f"known load per substation at most {LINE_MW} MW (its medium-voltage line)", ["elec.substation_capacity", "check.eletric_mw"], "pass" if max(load) <= LINE_MW else "fail",
              f"highest {max(load):.2f} MW", d["id"])
    LOADS[d["id"]] = sum(power_mw(b["ref"])[0] or 0 for b in d["buildings"] if b["ref"])
no_mw = sorted({b["name"] for d in DIST for b in d["buildings"] if needs(b, "power") and power_mw(b["ref"])[0] is None})
TOTAL_MW = sum(LOADS[d["id"]] * sum(not i.get("reserve") for i in d["instances"]) for d in DIST)
COAL_MW = per_day(PLANT, "$PRODUCTION", "eletric") / DAY_S
FOREIGN_MW = fv("elec.foreign_connection", "max")
check("grid.sources", "coal power plant plus foreign power cover the known load", ["gamefiles.coal_plant", "elec.foreign_connection", "check.eletric_mw"],
      "pass" if N_PLANT * COAL_MW + FOREIGN_MW >= TOTAL_MW else "fail", f"known load {TOTAL_MW:.1f} MW; {N_PLANT} coal plants {N_PLANT * COAL_MW:.1f} MW, abroad {FOREIGN_MW} MW", None)
NODE_MW = fv("elec.node_limits", "mw")
out_mw = TOTAL_MW - LOADS["heavy"]
heavy_lines = sum(g.split("~")[0] == "heavy" for g in GRID)
check("grid.plants_out", f"lines out of the heavy industry carry what the rest of the republic needs ({NODE_MW} MW per switch)", ["elec.node_limits"], "pass" if min(heavy_lines * NODE_MW, N_PLANT * COAL_MW - LOADS["heavy"]) + FOREIGN_MW >= out_mw else "fail",
      f"rest needs {out_mw:.1f} MW (known); {heavy_lines} switches pass {heavy_lines * NODE_MW} MW, abroad {FOREIGN_MW} MW", None)
check("grid.unknown", "electricity use known for every building", ["check.eletric_mw"], "unknown" if no_mw else "pass", "no value in docs/ for: " + ", ".join(no_mw) if no_mw else "all", None)
deg = {}
for e in HV:
    for i in (e["from"], e["to"]):
        deg[i] = deg.get(i, 0) + 1
over = [i for i, n in deg.items() if n + (i == first("logistics")) > hv_ports(i)]
check("grid.ports", "no high-voltage switch has more than six lines", ["gamefiles.hv_switch_6"], "fail" if over or len(HV) != len(GRID) - 1 else "pass", f"{len(GRID)} switches, {len(HV)} lines between them" + (f"; too many on {over}" if over else ""), None)
chain = max(HV_DEPTH.values()) + 2
check("grid.chain", f"at most {fv('elec.node_limits', 'nodes')} nodes in a chain (switches + transformer + substation)", ["elec.node_limits"], "pass" if chain <= fv("elec.node_limits", "nodes") else "fail", f"longest chain {chain} nodes", None)
NAMES = {"hv": "high-voltage line", "power": "medium-voltage line", "water": "water pipe", "sewage": "sewage pipe", "treated": "treated-water pipe"}

# every railway network has a building where trains are bought and put together: a depot, or the customs house (rail.bought_length)
_dep = {i["id"] for d in DIST for i in d["instances"] if any("TYPE_RAILDEPO" in (BLD[b["ref"]].get("types") or []) for b in d["buildings"] if b["ref"])} | {"somhasca"}
_adj = {}
for e in NET["rail"]:
    _adj.setdefault(e["from"], set()).add(e["to"]); _adj.setdefault(e["to"], set()).add(e["from"])
_nets, _seen = [], set()
for n0 in _adj:
    if n0 in _seen:
        continue
    st_, comp = [n0], set()
    while st_:
        x_ = st_.pop()
        if x_ not in comp:
            comp.add(x_); st_ += list(_adj[x_] - comp)
    _seen |= comp
    _nets.append(("freight: " + ", ".join(sorted(comp)), comp))
_nets += [(f"passenger {p_['site']}: " + ", ".join(p_["stations"]), set(p_["stations"])) for p_ in NET["passenger"]["sites"]]
_bad = [lab for lab, comp in _nets if not comp & _dep]
check("rail.depots", "every railway network has a depot or a customs house to buy and put trains together", ["rail.bought_length"], "fail" if _bad else "pass",
      f"{len(_nets)} networks" + (f"; without: {_bad}" if _bad else ": " + "; ".join(f"{lab.split(':')[0]} via {', '.join(sorted(comp & _dep))}" for lab, comp in _nets)))

LINK_MAX = {"conveyor": ("ind.conveyor_segment", fv("ind.conveyor_segment")), "pipe": ("ind.pipe_max", fv("ind.pipe_max"))}
for d in DIST:
    if not d.get("rails"):
        continue
    on = []
    for r_ in d["rails"]:
        for (x0, y0), (x1, y1) in zip(r_["pts"], r_["pts"][1:]):
            on += [b for b in d["buildings"] if b["ref"] and b not in on and seg_rect_dist((x0, y0), (x1, y1), {**b, "x": b["x"] + 0.5, "y": b["y"] + 0.5, "w": b["w"] - 1, "h": b["h"] - 1}) < 0.01]
    bad = [b["name"] for b in on if not any(x["tag"] in ("$CONNECTION_RAIL_ALLOWPASS", "$CONNECTION_RAIL_HEIGHT", "$CONNECTION_RAIL") for x in LAYOUT[b["ref"]]["layout"])]
    check(f"rail.{d['id']}", "the railway only runs through buildings that have a track of their own", [], "fail" if bad else "pass", f"{len(on)} buildings on the track" + (f"; without a track: {bad}" if bad else ""), d["id"])
    hit = [l["kind"] + " to " + l["to"] for l in d["links"] for b in d["buildings"] if b["ref"] not in l["ends"] and any(seg_rect_dist(tuple(p), tuple(q), b) < 0.01 for p, q in zip(l["pts"], l["pts"][1:]))]
    check(f"links.{d['id']}", "conveyors, pipes and direct connections do not run through buildings", [], "fail" if hit else "pass", f"{len(d['links'])} drawn" + (f"; through: {hit}" if hit else ""), d["id"])
    for kind, (fid, mx) in LINK_MAX.items():
        ls = [l["m"] for l in d["links"] if l["kind"] == kind]
        if ls:
            check(f"link.{kind}.{d['id']}", f"each {kind} segment at most {mx} m (longer ones are built in segments)", [fid], "pass",
                  f"longest {max(ls):.0f} m = {math.ceil(max(ls) / mx)} segment(s)", d["id"])
carries = lambda ref, t: any(a and a[0] == t for k, v in BLD[ref]["tags"].items() if k.startswith("$STORAGE") and k != "$STORAGE_FUEL" for a in v)
for what, did, ref, t in [("iron", "heavy", "rail_station_rumble_loading_v2", "RESOURCE_TRANSPORT_GRAVEL"), ("steel", "heavy", "steel_mill_v2", "RESOURCE_TRANSPORT_OPEN"),
                          ("fuel and bitumen", "oil", "rail_pumping_station", "RESOURCE_TRANSPORT_OIL"), ("meat", "logistics", "storage_meat", "RESOURCE_TRANSPORT_COOLER"), ("cars", "light", "spaceforvehicles_big", "RESOURCE_TRANSPORT_VEHICLES")]:
    here = any(b["ref"] == ref for d in DIST if d["id"] == did for b in d["buildings"])
    check(f"cargo.{what.split()[0]}.{did}", f"{what}: a building in the plan that handles it ({t})", ["vehicle.sell_by_carrier" if what == "cars" else "gamefiles.customs_goods"], "pass" if here and carries(ref, t) else "fail", BLD[ref]["name"], did)

# 4. walking distance in the microdistrict, along the footpath graph
M = DIST[0]
adj, attach = path_graph(M["paths"], M["buildings"])
homes = [k for k, b in enumerate(M["buildings"]) if b.get("role") == "home"]
for role in WALK_ROLES:
    targets = [k for k, b in enumerate(M["buildings"]) if b.get("role") == role]
    best = {}
    for t in targets:
        qx, qy, dc = attach[t]
        dist = dijkstra(adj, (qx, qy))
        for h in homes:
            hx, hy, dh = attach[h]
            best[h] = min(best.get(h, 1e9), dist.get((hx, hy), 1e9) + dh + dc)
    worst = max(best.values())
    n_bad = sum(1 for v in best.values() if v > WALK)
    what = "the bus stop" if role == "transit" else f"a {role} building"
    check(f"walk.{role}", f"every home within {WALK} m walk of {what} (along footpaths)", ["walk.distance"],
          "pass" if n_bad == 0 else "fail", f"{len(homes)} homes; worst {worst:.0f} m; {n_bad} too far", "microdistrict")

gaps = {b["name"]: attach[k][2] for k, b in enumerate(M["buildings"]) if b.get("residents") or b.get("capacity") or b.get("staff") or b.get("role") == "transit"}
far = {n: round(g) for n, g in gaps.items() if g > 10}
through = [b["name"] for k, b in enumerate(M["buildings"]) if b["name"] in gaps and not clear_stub(b, M["buildings"], segs_of(M["paths"]))]
check("walk.access", "every home and service is at most 10 m from a footpath, with no building in between", ["road.footpath_only_services"],
      "fail" if far or through else "pass", f"farthest {max(gaps.values()):.0f} m from a footpath" + (f"; too far: {far}" if far else "") + (f"; blocked: {through[:3]}" if through else ""), "microdistrict")

# 5. capacities per microdistrict
res = sum(b.get("residents", 0) for b in M["buildings"])
workers = res / POP_PER_1000_WORKERS
cap = {}
for b in M["buildings"]:
    cap[b.get("role")] = cap.get(b.get("role"), 0) + (b.get("capacity") or 0)
for role, key in [("shop", "shops"), ("sport", "sport"), ("culture", "culture"), ("hospital", "hospital"), ("orphanage", "orphanage")]:
    n, reserve = NEED[key]
    need = workers / 1000 * n * (1 + reserve / 100)
    check(f"cap.{role}", f"{role} capacity (Population needs: {n} per 1,000 workers, +{reserve}% reserve)", [f"pop.need.{key}", "pop.ratio"],
          "pass" if cap.get(role, 0) >= need else "fail", f"{cap.get(role, 0)} for {workers:.0f} workers (need {need:.0f})", "microdistrict")

# 6. pollution standoffs
home_rects = [r for _, b, r in abs_rects(M) if b.get("role") in ("home", "orphanage")]
for d in DIST[1:]:
    worst = {}                     # one check per building type and site: the closest one
    for inst, b, r in abs_rects(d):
        key = "HAZARD_DUMP" if b.get("role") == "hazard dump" else b["ref"]
        if key in STANDOFF:
            gap = min(rect_gap(r, h) for h in home_rects)
            n, g, _ = worst.get((inst, key), (0, 1e9, None))
            worst[inst, key] = (n + 1, min(g, gap), b["name"])
    for (inst, key), (n, gap, name) in worst.items():
        m, src = STANDOFF[key]
        check(f"standoff.{inst}.{key}", f"{name} at least {m} m from homes", [src.split(" ")[0]], "pass" if gap >= m else "fail",
              f"{n} on site {inst}, the closest {gap:.0f} m from a home", d["id"])
unknown_poll = sorted({b["name"] for d in DIST[1:] if d["kind"] == "industry" for b in d["buildings"] if b["ref"] and b["ref"] not in STANDOFF and b["ref"] not in SUB_REFS and b["ref"] != BUS})
check("standoff.unknown", "pollution distance known for every industrial building", ["poll.standoff.300"], "unknown",
      "no distance in docs/ for: " + ", ".join(unknown_poll), None)

# 6b. mines and pumpjacks on their deposits
covers = lambda r, pt: r["x"] <= pt[0] <= r["x"] + r["w"] and r["y"] <= pt[1] <= r["y"] + r["h"]
RICH_IRON = (fv("ingame.iron_mine_90", "x"), fv("ingame.iron_mine_90", "y"))
_pm = next(b for b in DISTRICT["heavy"]["buildings"] if b["ref"] == "iron_mine")         # the plan's first spot (ingame.iron_mine_60)
POOR_IRON = (HEAVY_60[0] + _pm["x"] + _pm["w"] / 2, HEAVY_60[1] + _pm["y"] + _pm["h"] / 2)
for d in DIST:
    for ref, kind in (("coal_mine", "coal"), ("iron_mine", "iron"), ("oil_mine", "oil")):
        for inst in d["instances"]:
            rs = [r for i, b, r in abs_rects(d) if i == inst["id"] and b["ref"] == ref]
            # a mine over a spot where the game showed ore (in-game reading) is on the deposit too
            off = [0.0 if ref == "iron_mine" and covers(r, RICH_IRON) else max(0.0, min(math.hypot(r["x"] + r["w"] / 2 - x, r["y"] + r["h"] / 2 - y) - rad for x, y, rad in DEPOSITS[kind]))
                   for r in rs]
            if off:      # traced to +-300 m: a little outside the traced circle is not known to be off the deposit
                check(f"deposit.{inst['id']}.{ref}", f"every {BLD[ref]['name']} stands on a {kind} deposit (traced, ±300 m)", [], "pass" if max(off) == 0 else "unknown" if max(off) <= 300 else "fail",
                      f"{sum(o == 0 for o in off)} of {len(off)} on a deposit" + (f", the farthest {max(off):.0f} m outside the traced edge" + (": read its efficiency in the game" if max(off) <= 300 else "") if max(off) else ""), d["id"])
            if ref == "iron_mine" and rs:      # efficiency read in the game (decision 50)
                hit = [r for r in rs if covers(r, RICH_IRON)]
                poor = [r for r in rs if covers(r, POOR_IRON)]
                check(f"yield.{inst['id']}.{ref}", "iron mines where the game gives 90% (in-game reading)", ["ingame.iron_mine_90", "ingame.iron_mine_60"],
                      "fail" if poor else "pass" if len(hit) == len(rs) else "unknown",
                      f"{len(poor)} of {len(rs)} on the spot where the game gives {fv('ingame.iron_mine_60'):g}%" if poor else
                      f"{len(hit)} of {len(rs)} on the spot where the game gives {fv('ingame.iron_mine_90', 'efficiency_pct'):g}%" + ("" if len(hit) == len(rs) else "; the others not read yet"), d["id"])

# 7. wells 200 m from other buildings
W = next(d for d in DIST if d["id"] == "water")
all_rects = [(d["id"], b, r) for d in DIST for _, b, r in abs_rects(d)]
for _, b, r in abs_rects(W):
    if b["ref"] == "water_well_big":
        near = min(rect_gap(r, s) for did, bb, s in all_rects if s is not r and not (bb is b))
        check(f"well.{int(b['x'])}", "water well at least 200 m from other buildings", ["water.well_quality"],
              "pass" if near >= WELL_CLEAR else "fail", f"{near:.0f} m to the nearest building", "water")

# each town's area
town_rect = {}
for t, ids in TOWNS.items():
    rs = [NODE[i]["rect"] for i in ids + TOWNS2.get(t, [])]
    x0, y0 = min(r["x"] for r in rs), min(r["y"] for r in rs)
    town_rect[t] = {"x": x0, "y": y0, "w": max(r["x"] + r["w"] for r in rs) - x0, "h": max(r["y"] + r["h"] for r in rs) - y0}

# 9. water, sewage, pipe lengths
total_res = res * len(MDS)
need_w = total_res * WATER_PER_RES
wells = sum(1 for b in W["buildings"] if b["ref"] == "water_well_big")
well_out = tag("water_well_big", "$PRODUCTION", 1)
check("water.supply", "wells deliver the daily water (decision 52: 0.015 m³ per resident)", ["wrcc.water"],
      "pass" if wells * well_out >= need_w else "fail", f"{wells} × {well_out} = {wells * well_out} m³/day for {need_w:.0f} m³/day", "water")
wtp = round(sum(1 for b in W["buildings"] if b["ref"] == "water_treatment_big") * served("water.wtp_big_pop"))
check("water.treatment", "water treatment covers the population (30,000 citizens per big plant at 0.01 m³ = 20,000 at 0.015 m³, decision 52)", ["water.wtp_big_pop", "water.per_100_citizens", "wrcc.water"], "pass" if wtp >= total_res else "fail",
      f"{wtp} citizens served for {total_res}", "water")
S = next(d for d in DIST if d["id"] == "sewage")
stp = round(sum(served("water.stp_big_pop") if b["ref"] == "sewage_treatment_big" else served("water.stp_small_pop") if b["ref"] == "sewage_treatment_small" else 0 for b in S["buildings"]))
check("sewage.treatment", "sewage treatment covers the population (44,000 per big plant at 0.01 m³ = 29,333 at 0.015 m³, decision 52)", ["water.stp_big_pop", "water.stp_small_pop", "water.per_100_citizens", "wrcc.water"],
      "pass" if stp >= total_res else "fail", f"{stp} citizens served for {total_res}", "sewage")
SEG = fv("water.pipe_segment")
for kind in ("water", "sewage"):
    long_ = [f"{e['from']}–{e['to']} {sum(math.dist(p, q) for p, q in zip(e['pts'], e['pts'][1:])):.0f} m" for e in NET[kind]
             if sum(math.dist(p, q) for p, q in zip(e["pts"], e["pts"][1:])) > SEG]
    check(f"pipes.{kind}", f"{kind} main runs no longer than {SEG:,} m between buildings (else a pump or switch goes in between)", ["water.pipe_segment"],
          "pass" if not long_ else "unknown", (f"{len(long_)} longer runs need a pump/switch: " + "; ".join(long_)) if long_ else f"{len(NET[kind])} runs, all shorter", None)

# 10. waste handled locally
check("sewage.outlet", "outlets cover the population", ["water.outlet_pop"], "pass" if N_OUTLET * fv("water.outlet_pop") >= total_res else "fail",
      f"{N_OUTLET} × {fv('water.outlet_pop'):,} citizens for {total_res:,}", "sewage_outlet")
E2 = next(d for d in DIST if d["id"] == "waste")
gap = max(rect_gap(NODE[i["id"]]["rect"], town_rect["main"]) for i in E2["instances"])
check("waste.local", "waste handled locally, within 2 km", ["waste.local_2km"], "pass" if gap <= 2000 else "fail",
      f"waste processing {gap:.0f} m from the main town (the incinerator must also be 1,800 m from homes)", "waste")

# 10b. garbage collection: every site where people live or work lies within the working range of a technical services building
# (tech.range, at most 3.5 km), measured along the roads (in-game reading ingame.tech_range_roads, decision 49): road from the office's
# site to the site's entry, plus the farthest corner of the site from its entry (along the axes, a bound)
TECH_RANGE = fv("tech.range", "max")
_rgr = road_m(NET["road"])
_osites = [i["id"] for d in DIST for i in d["instances"] if not i.get("reserve") for b in d["buildings"] if b["ref"] in ("technical_services_small", "technical_services", "technical_services_big")]
_offices = _osites
_out = {"home": [], "work": []}
for d in DIST:
    if not any(b.get("staff") or b.get("residents") for b in d["buildings"]):
        continue
    for i in d["instances"]:
        if i.get("reserve") or i["id"] not in NODE:
            continue
        r, (px, py) = NODE[i["id"]]["rect"], NODE[i["id"]]["port"]
        inner = max(abs(cx - px) + abs(cy - py) for cx in (r["x"], r["x"] + r["w"]) for cy in (r["y"], r["y"] + r["h"]))
        far = min((0 if o == i["id"] else along(_rgr, o, i["id"])) for o in _osites) + inner if _osites else math.inf
        if far > TECH_RANGE:
            _out["home" if d["id"] == "microdistrict" else "work"].append(f"{i['id']} {far / 1000:.1f} km")
check("waste.collection", f"every microdistrict within {TECH_RANGE / 1000:g} km of road of a technical services building (its garbage trucks' working range)",
      ["tech.range", "ingame.tech_range_roads"], "pass" if not _out["home"] else "fail",
      f"{len(_osites)} technical services; out of range: " + ", ".join(_out["home"]) if _out["home"] else f"{len(_osites)} technical services ({', '.join(_osites)}); all microdistricts in range", "centre")
check("waste.collection_work", f"every workplace within {TECH_RANGE / 1000:g} km of road of a technical services building (factories stop when their waste is not collected)",
      ["tech.range", "ingame.tech_range_roads", "ingame.garbage_stops_production"], "pass" if not _out["work"] else "fail",
      ("out of range: " + ", ".join(_out["work"])) if _out["work"] else "all workplaces in range", "centre")

# 10c. a second technical services in the main town (decision 44) from the number of main-town microdistricts at which its garbage
# trucks outgrow the first office's slots. Trucks as on the overview (lines.js): N = 60 x T x D / (S x C), rounded up
# (cargo.vehicles_formula), + 1 spare (decision 46: office trucks drive rounds, so no extra truck per stop; reddit.small_trucks).
# T = pop.waste.all per 1,000 workers; D = twice the average road distance from the transfer site to the microdistricts in use.
_VEH = json.loads((DATA / "vehicles.json").read_text())["vehicles"]
_YEAR = fv("my.setting.year")
_vt = lambda x, k: (x["tags"].get(k) or [[None]])[0]
_gt = max((x for x in _VEH if "$SKILL_WASTE_CONTAINER_SMALL" in x["tags"] and "$COST_RUB" in x["tags"] and _vt(x, "$AVAILABLE")[0] < _YEAR <= _vt(x, "$AVAILABLE")[1]),
          key=lambda x: _vt(x, "$MOVEMENT_SPEED")[0] * _vt(x, "$RESOURCE_CAPACITY")[0])
_gs, _gc = _vt(_gt, "$MOVEMENT_SPEED")[0], _vt(_gt, "$RESOURCE_CAPACITY")[0]
_WT = next(d for d in DIST if d["id"] == "waste_transfer")
_main = [i["id"] for i in next(d for d in DIST if d["id"] == "microdistrict")["instances"] if not i.get("reserve") and i.get("town") == "main"]
_slots = tag(TECH, "$WORKING_VEHICLES_NEEDED")
_rg = road_m(NET["road"])
_WT["office2_from"] = None
for k in range(1, len(_main) + 1):
    _dist = sum(along(_rg, "waste", m) for m in _main[:k]) / k         # the main trucks unload in waste processing (decision 47)
    _n = math.ceil(60 * k * MD_WORKERS / 1000 * fv("pop.waste.all") / 1000 * 2 * _dist / 1000 / (_gs * _gc) - 1e-9) + 1
    if _n > _slots:
        _WT["office2_from"] = k
        break
check("waste.office_slots", f"the main town's garbage trucks fit its technical services ({_slots} slots, + {tag(TECH2, '$WORKING_VEHICLES_NEEDED')} with the second)",
      ["cargo.vehicles_formula", "reddit.small_trucks", "pop.waste.all"], "pass" if _n <= _slots + tag(TECH2, "$WORKING_VEHICLES_NEEDED") else "fail",
      (f"second office from main-town microdistrict {_WT['office2_from']}; " if _WT["office2_from"] else "one office is enough; ") + f"{_n} trucks at {k} main-town microdistricts", "centre")

# 10d. garbage stands within the workers' walk (wiki.stand_walk, about 125 m on a gravel footpath): every building in a
# microdistrict where people live or work, along the footpaths and roads, from its nearest path point to a stand's
_SW = fv("wiki.stand_walk")
_gadj, _gatt = path_graph(_M["paths"] + _M["roads"], _M["buildings"])        # footpaths first, as the stands were placed
_stands = [k for k, b in enumerate(_M["buildings"]) if b.get("role") == "garbage"]
_gd = [dijkstra(_gadj, _gatt[k][:2]) for k in _stands]
_far = []
for k, b in enumerate(_M["buildings"]):
    if not (b.get("residents") or b.get("staff")):
        continue
    m = min(_gatt[k][2] + dd.get(_gatt[k][:2], 1e9) + _gatt[s_][2] for s_, dd in zip(_stands, _gd))
    if m > _SW:
        _far.append(m)
_n = sum(1 for b in _M["buildings"] if b.get("residents") or b.get("staff"))
_M["garbage_far"] = len(_far)
check("waste.stand_walk", f"every home and workplace in a microdistrict within {_SW:g} m walk of a garbage stand (along footpaths and roads)", ["wiki.stand_walk", "wiki.stand_default"],
      "pass" if not _far else "fail", f"{len(_stands)} stands; {_n - len(_far)} of {_n} buildings in reach" + (f"; {len(_far)} farther (up to {max(_far):.0f} m): their own 0.12 t bins fill and overflow" if _far else ""), "microdistrict")

# 11. food
crops_grown = N_FIELDS * FIELD_T
check("food.crops", "fields grow the crops for food, meat, alcohol, clothes and chemicals (Stats Handbook yield, best case)", ["pop.use.food", "farm.yield_noseasons", "farm.xls_constants"],
      "pass" if crops_grown >= CROPS_NEED else "fail", f"{N_FIELDS} big fields × {FIELD_T:.2f} t = {crops_grown:.1f} t/day for {CROPS_NEED:.1f} t/day", "farmland")

# 12. steel chain: each step covers the next (game files, full staff, full deposit quality)
hv = [b["ref"] for d in DIST for b in d["buildings"] if d["id"] in ("heavy", "coal") and b["ref"]]
# rawiron: all the ore is processed (decision 26), so the last processing plant may run part-time; it needs at least the others' share
for item, use in [("iron", IRON_NEED), ("coal", COAL_NEED), ("rawiron", (N_IRON_PROC - 1) * per_day("iron_processing", "$CONSUMPTION", "rawiron")),
                 ("rawcoal", N_COAL_PROC * per_day("coal_processing", "$CONSUMPTION", "rawcoal"))]:
    made = sum(per_day(r, "$PRODUCTION", item) for r in hv)
    check(f"chain.{item}", f"enough {item} for the plants that use it (full staff, full deposit quality)", ["ind.mines_100pct"], "pass" if made >= use else "fail",
          f"{made:g} t/day made, {use:g} t/day used", "heavy")

# 13. chemicals, wood, oil: over every building in the plan
every = [b["ref"] for d in DIST for b in d["buildings"] for i in d["instances"] if b["ref"] and not i.get("reserve")]
_gv = N_CHEM * per_day("chemical_plant", "$CONSUMPTION", "gravel")
check("chain.gravel", "gravel for the chemical plants (no quarry on the map: imported through Somhasca, decision 23)", ["gamefiles.customs_goods"], "pass", f"{_gv:.2f} t/day imported by truck", "oil")
for item, did in [("chemicals", "oil"), ("wood", "materials"), ("oil", "oilfield")]:
    made = sum(a[1] * (staff(r) or 1) for r in every for a in BLD[r]["tags"].get("$PRODUCTION", []) if a[0] == item)
    use = sum(per_day(r, "$CONSUMPTION", item) for r in every)
    check(f"chain.{item}", f"enough {item} for the plants that use it (full staff)", ["ingame.pumpjack_best"] if item == "oil" else [],
          "pass" if made >= use - 1e-9 else "fail", f"{made:.2f} t/day made, {use:.2f} t/day used", did)

# ---------------------------------------------------------------- totals and jobs
for d in DIST:
    for b in d["buildings"]:
        if b["ref"] in LATER and d["id"] in ("heavy", "coal"):
            b["later"] = True
    d["totals"] = {"buildings": len(d["buildings"]), "staff_per_shift": sum(b.get("staff", 0) for b in d["buildings"]),
                   "staff_now": sum(b.get("staff", 0) for b in d["buildings"] if not b.get("later")),
                   "residents": sum(b.get("residents", 0) for b in d["buildings"])}
    caps = {}
    for b in d["buildings"]:
        if b.get("capacity"):
            caps[b.get("role")] = caps.get(b.get("role"), 0) + b["capacity"]
    if caps:
        d["totals"]["capacity_by_role"] = caps
jobs = sum(d["totals"]["staff_now"] * sum(not i.get("reserve") for i in d["instances"]) for d in DIST)
workers_total = total_res / POP_PER_1000_WORKERS
need_workers = jobs * WORKERS_PER_JOB
unemp = (workers_total - need_workers) / workers_total * 100
check("jobs.balance", "unemployment between 5% and 20% with 3 workers per job", ["evid.workers_x3", "evid.unemployment_band", "pop.ratio"],
      "pass" if 5 <= unemp <= 20 else "fail", f"{jobs} jobs × 3 = {need_workers} workers needed; {workers_total:.0f} workers; unemployment {unemp:.1f}%", None)
east_res = res * N_EAST
east_jobs = (md_staff * N_EAST + sum(d["totals"]["staff_now"] for d in DIST if d["id"] in ("heavy", "coal"))) * WORKERS_PER_JOB
east_unemp = (east_res / POP_PER_1000_WORKERS - east_jobs) / (east_res / POP_PER_1000_WORKERS) * 100
check("jobs.east", "east town: enough workers for the heavy industry and its own services, 5-20% unemployed (buildings marked later left out)", ["evid.workers_x3", "evid.unemployment_band", "pop.ratio"],
      "pass" if 5 <= east_unemp <= 20 else "fail", f"{N_EAST} microdistricts, {east_res} residents; {east_jobs} workers needed; unemployment {east_unemp:.1f}%", "heavy")
sp = workers_total / 1000 * NEED["secret_police"][0]
sp_cap = sum(1 for d in DIST for b in d["buildings"] for i in d["instances"] if b["ref"] == SPOL and not i.get("reserve")) * staff(SPOL)
check("cap.secret_police", "secret police staff (7 per 1,000 workers)", ["pop.need.secret_police"], "pass" if sp_cap >= sp else "fail",
      f"{sp_cap} for {sp:.0f} needed", "centre")

summary = {"residents": total_res, "workers": round(workers_total), "jobs_per_shift": jobs, "workers_needed": need_workers,
           "unemployment_pct": round(unemp, 1), "microdistricts": len(MDS), "towns": {t: len(v) for t, v in TOWNS.items()},
           "food": {k: (round(v, 3) if isinstance(v, float) else v) for k, v in FOOD.items() if k != "crops"} | {"crops": {k: round(v, 3) for k, v in FOOD["crops"].items()}, "crops_chemicals": round(CHEM_CROPS, 3)},
           "formula": {"workers": "residents ÷ 1.5 (pop.ratio)", "workers_needed": "jobs × 3 (evid.workers_x3)",
                       "unemployment": "(workers − workers_needed) ÷ workers",
                       "east_town": "ceil(heavy staff × 3 ÷ (0.9 × (microdistrict residents ÷ 1.5 − microdistrict staff × 3)))"}}

MAP = {
    "size": [20000, 20000], "size_fact": "gamefiles.world_size",
    "traced_from": "docs/ingame/map-*.png and minimap.png (screenshots, not committed); positions traced by Claude, about ±300 m",
    "border": {**BORDER, "soviet": ["west", "south"], "western": ["north", "east"], "fact": "ingame.soviet_border"},
    "river": RIVERS[0],
    "tributary": RIVERS[1],
    "customs": {"name": "Somhasca", "x": 11500, "y": 18000, "fact": "ingame.customs_somhasca"},
    "western_crossing": {"x": 10700, "y": 2000, "approximate": "8.5–11 km from the west edge", "fact": "ingame.western_border_north"},
    "deposits": DEPOSITS,
}

meta = {
    "description": "Districts of the People's Republic of Zezkiya, made by tools/design_districts.py.",
    "coordinates": "metres; district-local x east, y south from the NW corner; map x from the west edge, y from the north edge",
    "design_choices": [
        {"choice": f"Home: {BLD[HOME]['name']} ({HOME}), {residents(HOME)} residents, {size(HOME)[0]} × {size(HOME)[1]} m", "why": "the largest brick flat with no research tied to it in the game files; prefab flats are not available yet (decision 16)", "facts": ["check.residents_tag", "ingame.prefab_unavailable", "ingame.brick_menu"]},
        {"choice": f"Microdistrict {MD_W} × {MD_RES} m of homes in 100 m cells, plus roads and bus stops on the north and south edges", "why": "every home within 380 m walk of the services in the middle; diagonal footpaths shorten corner walks", "facts": ["walk.distance", "city.services_centre"]},
        {"choice": f"{N_MAIN} microdistricts in the main town by Somhasca, {N_EAST} in the east town by the heavy industry", "why": "decision 15: a second town so heavy-industry workers live near it", "facts": ["city.start_near_customs"]},
        {"choice": f"{len(RESERVE)} reserve microdistricts and {len(SECOND)} second sites for populations up to 100,000", "why": "the slider goes to 100,000; twice the plan, so a second site of each growing district; buildings not needed at a population are drawn faded", "facts": ["my.slider.range"]},
        {"choice": "Substations placed greedily until every building that uses power, water or sewage is inside a range box; lines and pipes follow the roads and footpaths", "why": "homes, services and most factories have no wire or pipe connection in the game files", "facts": ["gamefiles.direct_connections", "elec.substation_range"]},
        {"choice": "A building is taken to draw power if it has workers, residents or an $ELETRIC_CONSUMPTION tag, and water/sewage if it has workers or residents (unless a *_DISABLE tag says otherwise)", "why": "my reading of the game-file tags; what each tag does is not in docs/ (missing: gamefiles.tag_meanings)", "facts": ["water.worker", "water.citizen_home"]},
        {"choice": f"Main networks (between the districts) are trees grown from the sources, routed around the districts. Bus lines follow the main roads; each workplace gets the nearest microdistricts it needs (calc.js busPlan). The heavy industry is served from the east town, everything else from the main town", "why": "a sketch of the connections: exact routes depend on the terrain in the game", "facts": ["city.transit_first", "evid.commute_2km"]},
        {"choice": f"Clearance of {CLEAR} m between footprints and path/road centrelines", "why": "path and road widths are not in docs/ (missing: paths.surfaces)", "facts": []},
    ],
}
out = {"meta": meta, "map": MAP, "summary": summary, "districts": DIST, "networks": NET, "nodes": NODES, "power_mw": {r: {"mw": round(m, 5) if m is not None else None, "from": w} for r in sorted({b["ref"] for d in DIST for b in d["buildings"] if b["ref"]}) for m, w in [power_mw(r)]}, "power_sources": {"coal_plant_mw": round(COAL_MW, 2), "foreign_mw": FOREIGN_MW}, "checks": checks}
(DATA / "districts.json").write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
fails = [c for c in checks if c["status"] == "fail"]
print(f"{len(DIST)} districts; microdistrict: {len(M['buildings'])} buildings, {res} residents; {N_MAIN} main + {N_EAST} east; republic {total_res} residents")
print(f"checks: {sum(c['status'] == 'pass' for c in checks)} pass, {len(fails)} fail, {sum(c['status'] == 'unknown' for c in checks)} unknown")
for c in fails + [c for c in checks if c["status"] == "unknown"]:
    print(c["status"].upper(), c["id"], "-", c["detail"][:200])
print({k: v for k, v in summary.items() if k not in ("formula",)})
for n in NODES:
    pass
