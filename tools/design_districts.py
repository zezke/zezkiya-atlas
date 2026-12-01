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
COMMUTE = fv("evid.commute_2km") * 1000
WELL_CLEAR = fv("water.well_quality", "radius_m")     # 200 m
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
    "oil_mine": (500, "poll.standoff.500a"),
    "sawmill": (300, "poll.standoff.300"), "gravel_processing": (300, "poll.standoff.300"),
    "eletronic_factory": (700, "poll.standoff.700"), "eletronic_components_factory": (700, "poll.standoff.700"),
    "iron_mine": (1000, "poll.standoff.1000"),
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
def path_graph(lines, buildings):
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
            if best is None or d < best[0]:
                best = (d, i, t, q)
        d, i, t, q = best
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


# ---------------------------------------------------------------- A. microdistrict template
HOME = "panelakl4_dlhyC"          # 157 residents, 54 x 21 m, quality of living 0.93 (best of the large prefabs)
SHOP = "shop_prior"               # 405 visitors
CINEMA, SPORT, PUB = "cwc/amphitheatre", "cwc/Playground2", "pub"
SPORT_SMALL = "cwc/Playground1"
ORPH, HOSP, FIRE = "orphanage", "hospital_v2", "firestation"
HELI, SPOL, BUS, CABLE = "passengerheliport", "secretpolice", "busstop", "cableway_station_small"
GARB, ESUB, WSUB, SSUB = "bigcontainerstand_big", "eletric_substation", "water_substation", "sewage_substation"

MD_W, MD_RES, MD_H = 500, 500, 640
WALK_ROLES = ("shop", "culture", "sport", "pub")
CELL = 100


def microdistrict():
    paths = []
    for k in range(0, MD_RES + 1, CELL):
        paths.append({"surface": "asphalt footpath with lamps", "pts": [[k, 0], [k, MD_RES]]})
        paths.append({"surface": "asphalt footpath with lamps", "pts": [[0, k], [MD_RES, k]]})
    for a, b in [((0, 0), (200, 200)), ((500, 0), (300, 200)), ((500, 500), (300, 300)), ((0, 500), (200, 300))]:
        paths.append({"surface": "asphalt footpath with lamps", "pts": [list(a), list(b)]})
    paths.append({"surface": "asphalt footpath with lamps", "pts": [[250, 500], [250, 572]]})   # to the bus stop
    road_y = 575
    roads = [{"surface": "asphalt road", "pts": [[0, road_y], [MD_W, road_y]]}]
    segs = segs_of(paths) + segs_of(roads)
    placed = []
    # core cell (2,2): culture, sport, pub
    # two venue sets: one along the north edge of the core (reached from the N corners), one along
    # the south edge (reached from the S corners); each has culture, sport and a pub near x = 250
    for y, top in [(205, True), (295, False)]:
        for ref, x, rot, role in [(PUB, 206, 0, "pub"), (CINEMA, 228, 0, "culture"), (SPORT_SMALL, 264, 90, "sport")]:
            w, h = size(ref, rot)
            placed.append(place(ref, x, y if top else y - h, rot, role))
    # north and south arms (2,1) (2,3): one shopping centre each, next to the core edge the corners reach
    for cx, cy in [(200, 100), (200, 300)]:
        pack(SHOP, (cx, cy, cx + CELL, cy + CELL), placed, segs, 1, rots=(0,), role="shop")
    # utilities first (two of each substation, sewage tanks), then homes in the 20 residential cells
    for ref, cell in [(ESUB, (1, 1)), (WSUB, (1, 1)), (ESUB, (3, 1)), (WSUB, (3, 1)), (SSUB, (3, 1)),
                      (ESUB, (1, 3)), (WSUB, (1, 3)), (SSUB, (1, 3)), (ESUB, (3, 3)), (WSUB, (3, 3))]:
        x0, y0 = cell[0] * CELL, cell[1] * CELL
        pack(ref, (x0, y0, x0 + CELL, y0 + CELL), placed, segs, 1, rots=(0,), role="utility")
    core = {(2, 2)}
    for j in range(5):
        for i in range(5):
            if (i, j) in core:
                continue
            x0, y0 = i * CELL, j * CELL
            pack(HOME, (x0, y0, x0 + CELL, y0 + CELL), placed, segs, 2, role="home")
            if (i, j) in ((2, 1), (2, 3)):    # arm cells next to a shop take one more home turned 90 degrees
                pack(HOME, (x0, y0, x0 + CELL, y0 + CELL), placed, segs, 1, rots=(90,), role="home")
    # two larger sport fields in the spare space of the west and east middle cells (core sets hold small ones)
    for i, j in [(0, 2), (4, 2), (1, 2), (3, 2)]:
        x0, y0 = i * CELL, j * CELL
        pack(SPORT, (x0, y0, x0 + CELL, y0 + CELL), placed, segs, 1, role="sport")
    # service strip along the road (south); bus stop on the footpath at x = 250
    placed.append(place(BUS, 250 + CLEAR + 1, MD_RES + 6, 0, "transit"))
    strip_n, strip_s = (0, MD_RES + 4, MD_W, road_y - 2), (0, road_y + 2, MD_W, MD_H)
    for ref, box, role in [(HOSP, strip_n, "hospital"), (HOSP, strip_n, "hospital"), (ORPH, strip_n, "orphanage"),
                           (FIRE, strip_n, "fire"), (GARB, strip_n, "garbage"), (GARB, strip_n, "garbage"),
                           (HELI, strip_s, "heliport"), (SPOL, strip_s, "secret_police"), (CABLE, strip_s, "cableway"),
                           (ESUB, strip_s, "utility"), (WSUB, strip_s, "utility")]:
        if not pack(ref, box, placed, segs, 1, role=role):
            print("did not fit:", ref)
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
    return {"paths": paths, "roads": roads, "buildings": placed,
            "dropped": [{"ref": d["ref"], "x": d["x"], "y": d["y"], "why": f"farther than {WALK} m walk from a service"} for d in dropped]}


# ---------------------------------------------------------------- simple row layout for other districts
def rows(items, width, road_every=None, gap=12.0, top=10.0):
    """Lay buildings out left to right in rows along a road. items: [(ref, count, role)]."""
    placed, roads, x, y, row_h = [], [], 10.0, top, 0.0
    flat = [(ref, role) for ref, n, role in items for _ in range(n)]
    for ref, role in flat:
        if ref.startswith("UNKNOWN:"):
            w, h = 60.0, 60.0
        else:
            w, h = size(ref)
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
    roads.append({"surface": "asphalt road", "pts": [[0, y + row_h + gap / 2], [width, y + row_h + gap / 2]]})
    height = y + row_h + gap + 10
    roads.insert(0, {"surface": "asphalt road", "pts": [[0, top - gap / 2], [width, top - gap / 2]]})
    return placed, roads, round(height, 1)


def district(did, name, kind, items, width, origin, flows, notes, **kw):
    b, r, h = rows(items, width)
    d = {"id": did, "name": name, "kind": kind, "size": [width, h], "instances": [{"id": did, "origin": origin}],
         "buildings": b, "roads": r, "paths": [], "flows": flows, "notes": notes}
    d.update(kw)
    return d


# ---------------------------------------------------------------- the republic
md = microdistrict()
MD_RESIDENTS = sum(b.get("residents", 0) for b in md["buildings"])
N_MD = math.ceil(FACTS["my.goal.population"]["value"] / MD_RESIDENTS) if "my.goal.population" in FACTS else 9
COLS = math.ceil(N_MD / 2)
MDS = [(12700 + (i % COLS) * MD_W, 15000 + (i // COLS) * MD_H) for i in range(N_MD)]
CITY_E = 12700 + COLS * MD_W                 # east edge of the microdistricts
WASTE_X = CITY_E + 1900                      # 1,800 m incinerator standoff, under the 2 km local-waste limit
DIST = []
DIST.append({"id": "microdistrict", "name": "Microdistrict", "kind": "residential", "size": [MD_W, MD_H],
             "instances": [{"id": f"md{i + 1}", "origin": list(o)} for i, o in enumerate(MDS)],
             **md,
             "flows": [{"in": "food, meat, clothes, electronics, alcohol", "from": "logistics (C) by truck to the shops"},
                       {"in": "water", "from": "water (D)"}, {"in": "electricity", "from": "customs transformer (C) and coal power plant (F3)"},
                       {"out": "sewage", "to": "sewage treatment (D)"}, {"out": "garbage", "to": "waste transfer (E1)"},
                       {"out": "workers", "to": "all workplaces (bus, train)"}],
             "notes": [{"text": "Services in the middle, homes around them, all within walking distance.", "facts": ["city.services_centre", "walk.distance", "evid.microrayon_all_services"]},
                       {"text": "Homes on footpaths only; the road runs along the service strip.", "facts": ["road.residential_no_road", "road.footpath_only_services"]},
                       {"text": "Footpaths are asphalt with lamps.", "facts": ["evid.asphalt_lamp_paths"]},
                       {"text": "Two electric and two water substations (never a single one).", "facts": ["evid.no_single_substation", "elec.substation_range", "water.substation_range"]},
                       {"text": "Big garbage stands by the road (big trucks cannot use footpaths).", "facts": ["evid.industry_stands_residential", "waste.stand_on_paths"]},
                       {"text": "No school or kindergarten: education is simple.", "facts": ["ingame.education_simple_rule"]},
                       {"text": "Heliport for the domestic helicopter lines (Very Important Soviets) and a cableway station (Cableway Lover).", "facts": ["ach.vip", "ach.cableway"]}]})

DIST.append(district("centre", "Town centre", "civic", [
    ("cwc/rail_station_passenger_big", 1, "transit"), ("cwc/BusStationLarge", 1, "transit"), ("bus_endstation_big", 1, "transit"),
    ("road_depo_big", 1, "transit"), ("university_technical", 1, "education"), ("university_medical", 1, "education"),
    ("university_soviet_v2", 1, "party"), (SPOL, 1, "secret_police"), (CABLE, 1, "cableway"), ("cardealer", 1, "car_shop (optional)"),
    (ESUB, 2, "utility"), (WSUB, 2, "utility")], 700, [12000, 15000],
    [{"in": "workers and students", "from": "microdistricts (footpaths, buses)"}, {"out": "highly educated workers", "to": "hospitals, universities"}],
    [{"text": "Main passenger station; the city is built around it.", "facts": ["city.transit_first"]},
     {"text": "Universities for highly educated workers (only universities with simple education).", "facts": ["city.university", "ingame.education_simple_rule"]},
     {"text": "Party headquarters (a Soviet-type university in the game files) and secret police (7 per 1,000 workers).", "facts": ["pop.need.secret_police"]},
     {"text": "Car dealer is optional: Population needs says car shops are not tested.", "facts": ["pop.need.shops"]}]))

DIST.append(district("logistics", "Customs and logistics (Somhasca)", "logistics", [
    ("UNKNOWN:Somhasca customs house (existing)|which customs model it is is not known", 1, "customs"),
    ("eletric_transformator", 1, "power"), ("distribution_office_medium", 2, "distribution"), ("distribution_office_rail", 1, "distribution"),
    ("warehouse_covered_combined", 4, "storage"), ("warehouse_open_combined_big", 2, "storage"), ("rail_station_cargo2", 1, "rail"),
    ("construction_office3", 2, "construction"), ("technical_services", 1, "technical")], 900, [11000, 17150],
    [{"in": "imports (rubles)", "from": "Somhasca customs"}, {"out": "consumer goods", "to": "microdistrict shops (trucks)"},
     {"in": "factory goods", "from": "F1, F3, F4, F5 (rail)"}, {"out": "exports", "to": "Somhasca customs"}],
    [{"text": "Distribution offices next to customs.", "facts": ["evid.do_at_customs"]},
     {"text": "Large warehouse on the city edge, fed by train; trucks only for the last mile.", "facts": ["evid.warehouse_periphery", "evid.trucks_last_mile", "dist.storage_to_storage"]},
     {"text": "Foreign power: transformer -> medium-voltage lines -> substations (max 18 MW from abroad).", "facts": ["infra.power_chain", "elec.foreign_connection"]},
     {"text": "Somhasca: the existing Soviet customs house on the south border.", "facts": ["ingame.customs_somhasca"]}]))

DIST.append(district("water", "Water supply", "utility", [
    ("water_well_big", 3, "well"), ("water_pumping_station_big", 1, "pump"), ("water_treatment_big", 2, "treatment"),
    ("water_reservoir_big", 2, "storage")], 1200, [12900, 14150],
    [{"in": "chemicals", "from": "F4"}, {"out": "drinking water", "to": "all districts"}],
    [{"text": "Wells -> pumping station -> water tower -> substations.", "facts": ["infra.water_chain"]},
     {"text": "Wells give ~95% water, below the 97% minimum, so it is treated.", "facts": ["water.well_quality", "evid.water_quality"]},
     {"text": "Wells kept 200 m from other buildings.", "facts": ["water.well_quality"]}],
    spread=True))

DIST.append(district("sewage", "Sewage", "utility", [
    ("sewage_treatment_big", 1, "treatment"), ("sewage_treatment_small", 1, "treatment"), ("sewage_discharge", 1, "discharge")], 400, [10500, 16300],
    [{"in": "sewage", "from": "microdistricts, centre"}, {"out": "treated water", "to": "river"}],
    [{"text": "Sewage treated and discharged into the river, downstream (south) of the city.", "facts": ["infra.sewage_chain", "water.discharge_1km"]}]))

DIST.append(district("waste_transfer", "Waste transfer", "waste", [
    ("containerstorage_big", 2, "transfer"), ("technical_services_small", 1, "technical")], 200, [CITY_E + 250, 16450],
    [{"in": "garbage", "from": "microdistrict stands"}, {"out": "garbage", "to": "waste processing (E2)"}],
    [{"text": "Transfer station at least 200 m from homes.", "facts": ["waste.transfer_200m"]}]))

DIST.append(district("waste", "Waste processing", "waste", [
    ("waste_generalseparation", 2, "separation"), ("waste_plasticrecycling", 1, "recycling"), ("waste_steelrecycling", 1, "recycling"),
    ("incinerator_big", 1, "incinerator"), ("waste_storage_basic_big", 2, "ash dump"),
    ("UNKNOWN:Hazardous waste dump|no building for hazardous waste storage identified in the files", 1, "hazard dump")], 600, [WASTE_X, 16300],
    [{"in": "garbage", "from": "waste transfer (E1)"}, {"out": "plastics, steel", "to": "F4, F5"}, {"out": "ash", "to": "ash dump"}],
    [{"text": "Separation for Nature Lover (1,000 t plastic) and an incinerator for Waste Incinerator (1,000 t ash).", "facts": ["ach.nature_lover", "ach.waste_incinerator"]},
     {"text": "Incinerator 1,800 m and hazardous dump 1.5 km from homes (decisions 3 and 4).", "facts": ["poll.standoff.1800", "poll.hazard_incinerator"]}]))

DIST.append(district("food", "Food and farming", "industry", [
    ("farm_large", 2, "farm"), ("field_big", 4, "field"), ("animal_farm", 2, "livestock"), ("slaughterhouse", 1, "meat"),
    ("food_factory", 2, "food"), ("distillery", 2, "alcohol")], 2400, [12300, 13000],
    [{"out": "food, meat, alcohol", "to": "logistics (C)"}, {"in": "water", "from": "D"}],
    [{"text": "Farmland is not affected by pollution: a filler between industry and homes.", "facts": ["poll.farmland_filler"]}]))

DIST.append(district("materials", "Building materials", "industry", [
    ("gravel_processing", 1, "gravel"), ("cement_plant_v3", 1, "cement"), ("concrete_plant_v2", 1, "concrete"),
    ("panels_factory_v3", 1, "prefab panels"), ("brick_factory_v2", 1, "bricks"), ("asphalt_plant", 1, "asphalt"),
    ("sawmill", 1, "boards"), ("woodcutting_post", 2, "wood")], 500, [CITY_E + 350, 15100],
    [{"out": "prefab panels, bricks, concrete, asphalt, boards", "to": "construction offices (C)"}],
    [{"text": "300 m standoff for sawmill and gravel.", "facts": ["poll.standoff.300"]},
     {"text": "Gravel deposits are not on the map screenshots yet; quarry position unknown.", "facts": []}]))

DIST.append(district("heavy", "Heavy industry (east hills)", "industry", [
    ("coal_mine", 2, "coal"), ("coal_processing", 1, "coal"), ("iron_mine", 2, "iron"), ("iron_processing", 1, "iron"),
    ("steel_mill_v2", 2, "steel"), ("mechanical_components_factory", 2, "components"), ("powerplant_coal_v2", 1, "power")], 900, [16200, 11300],
    [{"out": "steel, mechanical components, electricity", "to": "F5, logistics"}],
    [{"text": "On the east-hill coal and iron deposits; iron mine 1,000 m from homes.", "facts": ["poll.standoff.1000"]}]))

DIST.append(district("oil", "Oil and chemicals", "industry", [
    ("oil_mine", 6, "oil"), ("oil_rafinery_v2", 1, "refinery"), ("chemical_plant", 1, "chemicals"), ("plastics_factory", 1, "plastics")], 600, [11300, 13300],
    [{"out": "fuel, bitumen, chemicals, plastics", "to": "logistics, F2, F5, D"}],
    [{"text": "Refinery and chemicals 1,250 m from homes; pumpjacks 500 m.", "facts": ["poll.standoff.1250", "poll.standoff.500a"]}]))

DIST.append(district("light", "Light industry and vehicle production", "industry", [
    ("fabric_factory", 1, "fabric"), ("clothing_factory", 1, "clothes"), ("eletronic_components_factory", 1, "components"),
    ("eletronic_factory", 2, "electronics"), ("eletronic_components_factory", 1, "components"), ("production_vehicle", 1, "vehicles")], 700, [CITY_E + 400, 13700],
    [{"in": "steel, plastics, mechanical components", "from": "F3, F4"}, {"out": "clothes, electronics, Trabi cars", "to": "logistics (C), export"}],
    [{"text": "Electronics 700 m from homes.", "facts": ["poll.standoff.700"]},
     {"text": "Vehicle production line for Trabi Maker (needs Road Vehicle Production Line research).", "facts": ["ach.trabi"]}]))

DIST.append(district("west_export", "Western export (north border)", "logistics", [
    ("UNKNOWN:Western customs house|position and model of the north-border crossing not known yet", 1, "customs"),
    ("rail_station_cargo2", 1, "rail"), ("warehouse_covered_combined", 1, "storage"), ("distribution_office_small", 1, "distribution")], 500, [10700, 2150],
    [{"in": "new Trabi cars, export goods", "from": "light industry (F5) by rail, about 13 km"}, {"out": "exports", "to": "western countries"}],
    [{"text": "Western borders are at the north; needed to sell Trabis to western countries (Trabi Maker).", "facts": ["ingame.western_border_north", "ach.trabi"]},
     {"text": "Only new cars sell at the border for full price.", "facts": ["cars.new_full_price"]}]))

DIST.append(district("airport", "Airport", "transport", [
    ("airport_terminal_small", 1, "terminal"), ("control_tower", 1, "tower"), ("airplaneparking_50", 3, "parking"),
    ("airport_road_connection", 1, "connection"),
    ("UNKNOWN:Runway|runway length depends on the aircraft takeoff distance; not a building", 1, "runway")], 500, [CITY_E + 900, 17150],
    [{"in": "passengers", "from": "centre (bus)"}, {"out": "flights", "to": "Soviet and western countries"}],
    [{"text": "Soviet Airways: 5 airplanes to western or eastern countries; needs International Air Traffic Regulations.", "facts": ["ach.airways", "air.research"]},
     {"text": "Paved runways need an ATC tower.", "facts": ["air.dirt_runway"]}]))

# wells: spread 220 m apart so each is >= 200 m from other buildings
for d in DIST:
    if d.get("spread"):
        x = 10.0
        for b in d["buildings"]:
            b["x"] = x
            x += b["w"] + (WELL_CLEAR + 20 if b["ref"] == "water_well_big" else 40)
        d["size"][0] = round(max(d["size"][0], x + 10), 1)
        d.pop("spread")


# ---------------------------------------------------------------- checks
checks = []


def check(cid, rule, facts, status, detail, district=None):
    checks.append({"id": cid, "rule": rule, "facts": facts, "status": status, "detail": detail, "district": district})


def abs_rects(d):
    for inst in d["instances"]:
        ox, oy = inst["origin"]
        for b in d["buildings"]:
            yield inst["id"], b, {"x": ox + b["x"], "y": oy + b["y"], "w": b["w"], "h": b["h"]}


# 1. no overlapping footprints, everything inside the district
for d in DIST:
    bad = [(a["name"], b["name"]) for i, a in enumerate(d["buildings"]) for b in d["buildings"][i + 1:] if overlap(a, b)]
    out = [b["name"] for b in d["buildings"] if b["x"] < 0 or b["y"] < 0 or b["x"] + b["w"] > d["size"][0] + 0.01 or b["y"] + b["h"] > d["size"][1] + 0.01]
    check(f"overlap.{d['id']}", "no overlapping footprints; every building inside its district", [], "fail" if bad or out else "pass",
          f"{len(bad)} overlaps, {len(out)} outside" + (f": {bad[:3]} {out[:3]}" if bad or out else ""), d["id"])
    segs = segs_of(d["roads"] + d["paths"])
    crossed = [b["name"] for b in d["buildings"] if any(seg_rect_dist(a, c, b) < 0.01 for a, c in segs)]
    check(f"crossing.{d['id']}", "no road or footpath through a building", [], "fail" if crossed else "pass",
          f"{len(crossed)} buildings crossed" + (f": {crossed[:5]}" if crossed else ""), d["id"])

# 2. walking distance in the microdistrict, along the footpath graph
M = DIST[0]
adj, attach = path_graph(M["paths"], M["buildings"])
homes = [k for k, b in enumerate(M["buildings"]) if b.get("role") == "home"]
for role, fact in [("shop", "walk.distance"), ("culture", "walk.distance"), ("sport", "walk.distance"), ("pub", "walk.distance"), ("transit", "evid.services_near_stations")]:
    targets = [k for k, b in enumerate(M["buildings"]) if b.get("role") == role]
    best = {}
    for t in targets:
        qx, qy, dc = attach[t]
        dist = dijkstra(adj, (qx, qy))
        for h in homes:
            hx, hy, dh = attach[h]
            dd = dist.get((hx, hy), 1e9) + dh + dc
            best[h] = min(best.get(h, 1e9), dd)
    if role == "transit":    # services in range of the station: measure from the core services to the bus stop
        t = targets[0]
        qx, qy, dc = attach[t]
        dist = dijkstra(adj, (qx, qy))
        near = {}
        for k, b in enumerate(M["buildings"]):
            if b.get("role") in ("culture", "sport", "pub", "shop"):
                dd = dist.get(attach[k][:2], 1e9) + attach[k][2] + dc
                near[b["role"]] = min(near.get(b["role"], 1e9), dd)
        far = max(near.values())
        check("walk.services_to_station", f"one of each service (culture, sport, pub, shop) within {WALK} m walk of the passenger stop", [fact, "walk.distance"],
              "pass" if far <= WALK else "fail", "nearest of each: " + ", ".join(f"{r} {v:.0f} m" for r, v in near.items()), "microdistrict")
        continue
    worst = max(best.values())
    n_bad = sum(1 for v in best.values() if v > WALK)
    check(f"walk.{role}", f"every home within {WALK} m walk of a {role} building (along footpaths)", [fact],
          "pass" if n_bad == 0 else "fail", f"{len(homes)} homes; worst {worst:.0f} m; {n_bad} too far", "microdistrict")

# 3. capacities per microdistrict
res = sum(b.get("residents", 0) for b in M["buildings"])
workers = res / POP_PER_1000_WORKERS
cap = {}
for b in M["buildings"]:
    cap[b.get("role")] = cap.get(b.get("role"), 0) + (b.get("capacity") or 0)
n, reserve = NEED["shops"]
need_shop = workers / 1000 * n * (1 + reserve / 100)
check("cap.shops", f"shop capacity (Population needs: {n} per 1,000 workers, +{reserve}% reserve; decision 2 revised)", ["pop.need.shops", "pop.ratio"],
      "pass" if cap.get("shop", 0) >= need_shop else "fail", f"{cap.get('shop', 0)} visitors for {workers:.0f} workers (need {need_shop:.0f})", "microdistrict")
for role, key in [("sport", "sport"), ("culture", "culture"), ("hospital", "hospital"), ("orphanage", "orphanage")]:
    n, reserve = NEED[key]
    need = workers / 1000 * n * (1 + reserve / 100)
    check(f"cap.{role}", f"{role} capacity (Population needs: {n} per 1,000 workers, +{reserve}% reserve)", [f"pop.need.{key}", "pop.ratio"],
          "pass" if cap.get(role, 0) >= need else "fail", f"{cap.get(role, 0)} for {workers:.0f} workers (need {need:.0f})", "microdistrict")

# 4. substation coverage (498 m box, 249 m to the sides)
for ref, half, fact in [(ESUB, SUB_HALF, "elec.substation_range"), (WSUB, WATER_SUB_HALF, "water.substation_range")]:
    subs = [(b["x"] + b["w"] / 2, b["y"] + b["h"] / 2) for b in M["buildings"] if b["ref"] == ref]
    unc = [b["name"] for b in M["buildings"] if b["ref"] not in (ref,) and b.get("staff", 0) + b.get("residents", 0) > 0 and not any(
        abs(b["x"] + b["w"] / 2 - sx) <= half and abs(b["y"] + b["h"] / 2 - sy) <= half for sx, sy in subs)]
    check(f"range.{ref}", f"every building inside a {ref} range box ({2 * half} m)", [fact], "pass" if not unc else "fail",
          f"{len(subs)} substations; {len(unc)} buildings outside" + (f": {unc[:4]}" if unc else "") + " (F1-grid alignment not modelled)", "microdistrict")

# 5. pollution standoffs between districts (map positions)
home_rects = [r for _, b, r in abs_rects(M) if b.get("role") in ("home", "orphanage")]


def rect_gap(r, s):
    dx = max(s["x"] - (r["x"] + r["w"]), 0, r["x"] - (s["x"] + s["w"]))
    dy = max(s["y"] - (r["y"] + r["h"]), 0, r["y"] - (s["y"] + s["h"]))
    return math.hypot(dx, dy)


for d in DIST[1:]:
    for inst, b, r in abs_rects(d):
        key = b["ref"] or ("HAZARD_DUMP" if "Hazardous" in b["name"] else None)
        if key in STANDOFF:
            m, src = STANDOFF[key]
            gap = min(rect_gap(r, h) for h in home_rects)
            check(f"standoff.{d['id']}.{key}", f"{b['name']} at least {m} m from homes", [src.split(" ")[0]],
                  "pass" if gap >= m else "fail", f"{gap:.0f} m to the nearest home", d["id"])
unknown_poll = sorted({b["name"] for d in DIST[1:] if d["kind"] == "industry" for b in d["buildings"] if b["ref"] and b["ref"] not in STANDOFF})
check("standoff.unknown", "pollution distance known for every industrial building", ["poll.standoff.300"], "unknown",
      "no distance in docs/ for: " + ", ".join(unknown_poll), None)

# 6. wells 200 m from other buildings
W = next(d for d in DIST if d["id"] == "water")
all_rects = [(d["id"], b, r) for d in DIST for _, b, r in abs_rects(d)]
for _, b, r in abs_rects(W):
    if b["ref"] == "water_well_big":
        near = min(rect_gap(r, s) for did, bb, s in all_rects if s is not r and not (bb is b))
        check(f"well.{int(b['x'])}", "water well at least 200 m from other buildings", ["water.well_quality"],
              "pass" if near >= WELL_CLEAR else "fail", f"{near:.0f} m to the nearest building", "water")

# 7. commute: workplaces within 2 km of the microdistricts
city = {"x": MDS[0][0], "y": MDS[0][1], "w": COLS * MD_W, "h": 2 * MD_H}
for d in DIST[1:]:
    if d["kind"] in ("industry", "logistics", "waste", "utility", "transport", "civic") and any(b.get("staff") for b in d["buildings"]):
        o = d["instances"][0]["origin"]
        gap = rect_gap({"x": o[0], "y": o[1], "w": d["size"][0], "h": d["size"][1]}, city)
        check(f"commute.{d['id']}", "workplaces within 2 km of homes (direct commute)", ["evid.commute_2km"],
              "pass" if gap <= COMMUTE else "fail", f"{gap:.0f} m from the city edge", d["id"])

# 8. water and sewage quantities
total_res = res * len(MDS)
need_w = total_res / fv("water.per_100_citizens", "citizens") * fv("water.per_100_citizens", "m3_per_day")
wells = sum(1 for b in W["buildings"] if b["ref"] == "water_well_big")
well_out = tag("water_well_big", "$PRODUCTION", 1)
check("water.supply", "wells deliver the daily water (decision 1: 1 m³ per 100 citizens)", ["water.per_100_citizens"],
      "pass" if wells * well_out >= need_w else "fail", f"{wells} × {well_out} = {wells * well_out} m³/day for {need_w:.0f} m³/day", "water")
wtp = sum(1 for b in W["buildings"] if b["ref"] == "water_treatment_big") * fv("water.wtp_big_pop")
check("water.treatment", "water treatment covers the population", ["water.wtp_big_pop"], "pass" if wtp >= total_res else "fail",
      f"{wtp} citizens served for {total_res}", "water")
S = next(d for d in DIST if d["id"] == "sewage")
stp = sum(fv("water.stp_big_pop") if b["ref"] == "sewage_treatment_big" else fv("water.stp_small_pop") if b["ref"] == "sewage_treatment_small" else 0 for b in S["buildings"])
check("sewage.treatment", "sewage treatment covers the population", ["water.stp_big_pop", "water.stp_small_pop"],
      "pass" if stp >= total_res else "fail", f"{stp} citizens served for {total_res}", "sewage")

# 9. waste handled locally (within 2 km)
E2 = next(d for d in DIST if d["id"] == "waste")
o = E2["instances"][0]["origin"]
gap = rect_gap({"x": o[0], "y": o[1], "w": E2["size"][0], "h": E2["size"][1]}, city)
check("waste.local", "waste handled locally, within 2 km", ["waste.local_2km"], "pass" if gap <= 2000 else "fail",
      f"waste processing {gap:.0f} m from the city (the incinerator must also be 1,800 m from homes)", "waste")

# ---------------------------------------------------------------- totals and jobs
def staff_of(d):
    return sum(b.get("staff", 0) for b in d["buildings"]) * len(d["instances"])


for d in DIST:
    d["totals"] = {"buildings": len(d["buildings"]), "staff_per_shift": sum(b.get("staff", 0) for b in d["buildings"]),
                   "residents": sum(b.get("residents", 0) for b in d["buildings"])}
    caps = {}
    for b in d["buildings"]:
        if b.get("capacity"):
            caps[b.get("role")] = caps.get(b.get("role"), 0) + b["capacity"]
    if caps:
        d["totals"]["capacity_by_role"] = caps
jobs = sum(staff_of(d) for d in DIST)
workers_total = total_res / POP_PER_1000_WORKERS
need_workers = jobs * WORKERS_PER_JOB
unemp = (workers_total - need_workers) / workers_total * 100
check("jobs.balance", "unemployment between 5% and 20% with 3 workers per job", ["evid.workers_x3", "evid.unemployment_band", "pop.ratio"],
      "pass" if 5 <= unemp <= 20 else "fail", f"{jobs} jobs × 3 = {need_workers} workers needed; {workers_total:.0f} workers; unemployment {unemp:.1f}%", None)
sp = workers_total / 1000 * NEED["secret_police"][0]
sp_cap = sum(1 for d in DIST for b in d["buildings"] for _ in d["instances"] if b["ref"] == SPOL) * staff(SPOL)
check("cap.secret_police", "secret police staff (7 per 1,000 workers)", ["pop.need.secret_police"], "pass" if sp_cap >= sp else "fail",
      f"{sp_cap} for {sp:.0f} needed", None)

summary = {"residents": total_res, "workers": round(workers_total), "jobs_per_shift": jobs, "workers_needed": need_workers,
           "unemployment_pct": round(unemp, 1), "microdistricts": len(MDS),
           "formula": {"workers": "residents ÷ 1.5 (pop.ratio)", "workers_needed": "jobs × 3 (evid.workers_x3)",
                       "unemployment": "(workers − workers_needed) ÷ workers"}}

MAP = {
    "size": [20000, 20000], "size_fact": "gamefiles.world_size",
    "traced_from": "docs/ingame/map-*.png and minimap.png (screenshots, not committed); positions traced by Claude, about ±300 m",
    "border": {"x0": 2000, "y0": 2000, "x1": 18000, "y1": 18000, "soviet": ["west", "south"], "western": ["north", "east"], "fact": "ingame.soviet_border"},
    "river": [[10100, 100], [9600, 2200], [7900, 3300], [6300, 3300], [7100, 4900], [8200, 6300], [8400, 7300], [8900, 8500], [9800, 10100],
              [10100, 11100], [9200, 12500], [9000, 12800], [10400, 13300], [10300, 14900], [10100, 16500], [11400, 17600], [12000, 20000]],
    "tributary": [[15200, 7600], [13600, 7600], [12300, 8000], [11100, 6600], [10800, 6500], [8400, 6900]],
    "customs": {"name": "Somhasca", "x": 11500, "y": 18000, "fact": "ingame.customs_somhasca"},
    "western_crossing": {"x": 10700, "y": 2000, "approximate": "8.5–11 km from the west edge", "fact": "ingame.western_border_north"},
    "deposits": {
        "coal": [[4100, 15700, 1800], [16300, 7300, 1400], [16200, 3100, 1200], [8200, 10800, 300], [13000, 10800, 200], [13500, 13600, 200], [9500, 4100, 200], [4300, 4900, 500]],
        "iron": [[3100, 9600, 500], [2500, 5800, 300], [6100, 16200, 1200], [15200, 3100, 400], [16800, 11500, 500], [17800, 13100, 400], [11000, 5400, 300], [11600, 9600, 300], [12200, 15300, 150]],
        "oil": [[8800, 5600, 600], [9100, 9600, 400], [10600, 10300, 300], [11100, 13500, 300], [14200, 5600, 300], [7100, 8600, 300], [13200, 11400, 300]],
        "bauxite": [[6900, 5000, 300], [13100, 4300, 300], [15500, 6300, 200], [14700, 9100, 300], [5900, 9400, 300], [11500, 13300, 300], [14700, 14800, 200], [5900, 16000, 300]],
    },
}

meta = {
    "description": "Districts of the People's Republic of Zezkiya, made by tools/design_districts.py.",
    "coordinates": "metres; district-local x east, y south from the NW corner; map x from the west edge, y from the north edge",
    "design_choices": [
        {"choice": f"Home: {BLD[HOME]['name']} ({HOME}), {residents(HOME)} residents, {size(HOME)[0]} × {size(HOME)[1]} m", "why": "largest quality of living among the big prefab blocks (game files); needs Brutalism and panel research, so early homes are brick flats", "facts": ["check.residents_tag"]},
        {"choice": f"Microdistrict {MD_W} × {MD_RES} m of homes in 100 m cells, plus a {MD_H - MD_RES} m service strip with a road", "why": "every home within 380 m walk of the services in the middle; diagonal footpaths shorten corner walks", "facts": ["walk.distance", "city.services_centre"]},
        {"choice": f"Two shopping centres ({SHOP}) per microdistrict, one on each side of the core", "why": "decision 2 (revised): Population needs, 60 visitors per 1,000 workers + 25%; two so every home has one within walking distance", "facts": ["pop.need.shops", "check.capacity_rule"]},
        {"choice": f"Clearance of {CLEAR} m between footprints and path/road centrelines", "why": "path and road widths are not in docs/ (missing: paths.surfaces)", "facts": []},
        {"choice": "Eight microdistricts east of the river near Somhasca, industry in a ring by pollution distance", "why": "start near customs with power, near a river; expand homes only with industry", "facts": ["city.start_near_customs", "evid.expand_with_industry"]},
    ],
}
out = {"meta": meta, "map": MAP, "summary": summary, "districts": DIST, "checks": checks}
(DATA / "districts.json").write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
fails = [c for c in checks if c["status"] == "fail"]
print(f"{len(DIST)} districts; microdistrict: {len(M['buildings'])} buildings, {res} residents; republic {total_res} residents")
print(f"checks: {sum(c['status'] == 'pass' for c in checks)} pass, {len(fails)} fail, {sum(c['status'] == 'unknown' for c in checks)} unknown")
for c in fails:
    print("FAIL", c["id"], "-", c["detail"])
print(summary)
