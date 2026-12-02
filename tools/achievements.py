"""Write site/data/achievements.json: for each achievement, whether my settings allow it, which
districts, buildings and research it needs, and where it conflicts with the plan.

Every statement points at facts (site/data/facts.json), districts (districts.json), buildings
(buildings.json) or research (research.json). Calculations are done on the page with calc.js.
Usage: tools/.venv/bin/python tools/achievements.py
"""
import json, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA = ROOT / "site" / "data"
facts = {f["id"]: f for f in json.loads((DATA / "facts.json").read_text())["facts"]}
dist_ids = {d["id"] for d in json.loads((DATA / "districts.json").read_text())["districts"]}
bld = {b["id"] for b in json.loads((DATA / "buildings.json").read_text())["buildings"]}
res = {r["id"] for r in json.loads((DATA / "research.json").read_text())["research"]}

A = [
    {"id": "NoviceOfPlanedEconomy", "name": "Novice to Planned Economy", "fact": None, "status": "allowed",
     "needs": "Enter the gameplay.", "districts": [], "buildings": [], "research": [], "conflicts": []},
    {"id": "DiscipleOfPlannedEconomy", "name": "Disciple of Planned Economy", "fact": "ach.disciple", "status": "allowed",
     "needs": "Play this game for 2 game years.", "districts": [], "buildings": [], "research": [], "conflicts": []},
    {"id": "RepublicFounder", "name": "Republic Founder", "fact": "ach.campaigns", "status": "separate",
     "needs": "Complete the first campaign: played as separate missions, not in this republic.", "districts": [], "buildings": [], "research": [], "conflicts": []},
    {"id": "RevolutionaryOfTheRepublic", "name": "Revolutionary of the Republic", "fact": "ach.campaigns", "status": "separate",
     "needs": "Complete the second campaign: separate missions.", "districts": [], "buildings": [], "research": [], "conflicts": []},
    {"id": "SovietSociety", "name": "Soviet Society", "fact": "ach.soviet_society", "status": "planned",
     "needs": "25,000 citizens, ≥70% happiness, no immigrants invited in the last 2 years: reached on the way to Soviet Paradise.",
     "districts": ["microdistrict", "centre"], "buildings": [], "research": [],
     "conflicts": [{"text": "Without immigrants the population can only grow by births; birth mechanics are not in docs/.", "facts": ["ach.soviet_society"], "missing": "households"}]},
    {"id": "SovietParadise", "name": "Soviet Paradise", "fact": "ach.soviet_paradise", "status": "planned",
     "needs": "50,000 citizens, ≥80% happiness, no immigrants invited in the last 2 years: the plan's target.",
     "districts": ["microdistrict", "centre", "logistics", "water", "sewage", "waste_transfer", "waste", "food", "farmland", "materials", "heavy", "coal", "oilfield", "oil", "light"],
     "buildings": [], "research": ["panels_constructions", "brutalism"],
     "conflicts": [{"text": "Evidence-based guide: keep happiness above 80% and loyalty above 60%.", "facts": ["evid.happiness_loyalty"]},
                   {"text": "Grow by births only for the last 2 years (see Soviet Society).", "facts": ["ach.soviet_paradise"], "missing": "households"},
                   {"text": "Homes are brick flats until prefab flats are available (decision 16).", "facts": ["ingame.prefab_unavailable"]}]},
    {"id": "WasteIncinerator", "name": "Waste Incinerator", "fact": "ach.waste_incinerator", "status": "planned",
     "needs": "1,000 t of ash from incinerators in one game.", "districts": ["waste"], "buildings": ["incinerator_big"], "research": ["modern_industry"],
     "conflicts": [{"text": "Incinerator 1,800 m from homes (decision 3) but waste should be handled within 2 km: the waste district sits in that band.", "facts": ["poll.standoff.1800", "waste.local_2km"]},
                   {"text": "Ash per day of an incinerator is not in docs/, so the time to 1,000 t is unknown.", "facts": [], "missing": "ach.mechanics"}]},
    {"id": "NatureLover", "name": "Nature Lover", "fact": "ach.nature_lover", "status": "planned",
     "needs": "1,000 t of plastic waste from separation in one game.", "districts": ["waste", "waste_transfer"],
     "buildings": ["waste_generalseparation"], "research": ["waste_study", "waste_separation_1"],
     "calc": {"kind": "days_to_target", "target_t": 1000, "rate": "plastic_from_separation",
              "facts": ["pop.waste.plastic", "waste.separation_general_pct", "pop.ratio"]},
     "conflicts": [{"text": "Only citizens' plastic waste is counted here; factory plastic waste is not in docs/.", "facts": ["pop.waste.plastic"]}]},
    {"id": "SovietAirways", "name": "Soviet Airways", "fact": "ach.airways", "status": "planned",
     "needs": "Operate 5 airplanes to western or eastern countries.", "districts": ["airport", "centre"],
     "buildings": ["airport_terminal_small", "control_tower", "airplaneparking_50"], "research": ["air_traffic_study", "airport_study", "international_air_traffic"],
     "conflicts": [{"text": "Paved runways need an ATC tower; aircraft under 10 t can use dirt runways.", "facts": ["air.dirt_runway"]}]},
    {"id": "VeryImportantSoviets", "name": "Very Important Soviets", "fact": "ach.vip", "status": "later",
     "needs": "Operate 5 domestic passenger helicopter lines. Not in the plan for now (decision 17): add heliports later.", "districts": [],
     "buildings": ["passengerheliport"], "research": ["air_traffic_study"], "conflicts": []},
    {"id": "CablewayLover", "name": "Cableway Lover", "fact": "ach.cableway", "status": "later",
     "needs": "Operate at least 10 working cableways. Not in the plan for now (decision 17).",
     "districts": [], "buildings": ["cableway_station_small"], "research": ["steel_ropes"],
     "conflicts": [{"text": "docs/ does not say whether one 'cableway' is a line or a station.", "facts": ["ach.cableway"], "missing": "ach.mechanics"}]},
    {"id": "TrabiMaker", "name": "Trabi Maker", "fact": "ach.trabi", "status": "planned",
     "needs": "Make and sell 100 Trabi cars to western countries in one game.", "districts": ["light", "west_export"],
     "buildings": ["production_vehicle", "spaceforvehicles_big"], "research": ["road_production_line", "modern_industry"],
     "vehicle": "personal_trabi",
     "conflicts": [{"text": "The western border is in the north, about 13 km from the vehicle plant: cars go north by train from the large space for vehicles beside the plant; the exact crossing is not located yet.", "facts": ["ingame.western_border_north"], "missing": "map.western_crossing"},
                   {"text": "The Trabi 601 is only made 1964–1991, so the 100 cars must be sold by 1991.", "facts": []},
                   {"text": "Only new cars sell at the border for full price.", "facts": ["cars.new_full_price"]}]},
    {"id": "MasterOfResearch", "name": "Master of Research", "fact": "ach.research", "status": "planned",
     "needs": "Complete all possible research in one game.", "districts": ["centre"],
     "buildings": ["university_technical", "university_medical", "university_soviet_v2"], "research": [],
     "conflicts": [{"text": "Inference, not stated in docs/: research.ini has Technical, Soviet and Medical research and the game files have technical, Soviet (Party HQ) and medical universities; the plan builds one of each.", "facts": []},
                   {"text": "Four research entries carry $LOCK_AFTER_DAYS (advertising campaigns, birth rate); what that does is not in docs/.", "facts": [], "missing": "gamefiles.tag_meanings"},
                   {"text": "Space research is DLC (base game only for now).", "facts": ["my.dlc"]}]},
    {"id": "WrongCommunist", "name": "Wrong Communist", "fact": "ach.wrong_communist", "status": "unclear",
     "needs": "≥80% religious sympathy with ≥20,000 citizens.", "districts": [], "buildings": ["civ_kirche2"], "research": [],
     "conflicts": [{"text": "Churches are optional in the guides; how religious sympathy works is not in docs/.", "facts": ["city.church_optional"], "missing": "ach.mechanics"}]},
    {"id": "RightCommunist", "name": "Right Communist", "fact": "ach.right_communist", "status": "unclear",
     "needs": "≥80% alcohol addiction with ≥10,000 citizens.", "districts": ["microdistrict", "food"], "buildings": ["pub", "distillery"], "research": [],
     "conflicts": [{"text": "May clash with ≥80% happiness for Soviet Paradise; how addiction works is not in docs/.", "facts": ["ach.soviet_paradise"], "missing": "ach.mechanics"}]},
    {"id": "NuclearManufacturer", "name": "Nuclear Manufacturer", "fact": "ach.nuclear", "status": "out",
     "needs": "10 t nuclear fuel in realistic mode: realistic mode is off.", "districts": [], "buildings": [], "research": [],
     "conflicts": [{"text": "Accepted as out of reach (docs/my-game.md).", "facts": ["my.setting.realistic"] if "my.setting.realistic" in facts else []}]},
    {"id": "SovietRepublicExpert", "name": "Soviet Republic Expert", "fact": "ach.expert", "status": "out",
     "needs": "30,000 citizens on the hardest difficulty: not this game.", "districts": [], "buildings": [], "research": [],
     "conflicts": [{"text": "Accepted as out of reach (docs/my-game.md).", "facts": []}]},
    {"id": "SpaceLaika", "name": "Laika in Orbit", "fact": "ach.space", "status": "dlc", "needs": "Space Program DLC.", "districts": [], "buildings": [], "research": [], "conflicts": []},
    {"id": "SpaceMir", "name": "MIR Space Station", "fact": "ach.space", "status": "dlc", "needs": "Space Program DLC.", "districts": [], "buildings": [], "research": [], "conflicts": []},
    {"id": "SpaceSpy", "name": "Spy on America", "fact": "ach.space", "status": "dlc", "needs": "Space Program DLC.", "districts": [], "buildings": [], "research": [], "conflicts": []},
]
SETTINGS = {"WasteIncinerator": ["my.setting.waste"], "NatureLover": ["my.setting.waste"], "MasterOfResearch": ["my.setting.research"],
            "SovietParadise": ["my.goal.population"], "SovietSociety": ["my.goal.population"], "NuclearManufacturer": ["my.setting.realistic"],
            "SpaceLaika": ["my.dlc"], "SpaceMir": ["my.dlc"], "SpaceSpy": ["my.dlc"], "TrabiMaker": ["my.setting.vehicles", "my.setting.year"]}
for a in A:
    a["settings"] = SETTINGS.get(a["id"], [])
problems = []
for a in A:
    for k, pool in [("districts", dist_ids), ("buildings", bld), ("research", res)]:
        problems += [f"{a['id']}: unknown {k[:-1]} {x}" for x in a[k] if x not in pool]
    for c in a["conflicts"]:
        problems += [f"{a['id']}: unknown fact {f}" for f in c["facts"] if f not in facts]
    problems += [f"{a['id']}: unknown setting fact {f}" for f in a["settings"] if f not in facts]
    if a["fact"] and a["fact"] not in facts:
        problems.append(f"{a['id']}: unknown fact {a['fact']}")
(DATA / "achievements.json").write_text(json.dumps({"meta": {"source": "achievements.md (Steam list), docs/my-game.md, facts.json",
    "status_values": {"planned": "the plan serves it", "allowed": "settings allow it, nothing to build", "separate": "separate campaign missions",
                      "unclear": "allowed, but the mechanics are not in docs/", "later": "possible, but not in the plan for now", "out": "not possible with my settings", "dlc": "needs the Space Program DLC"}},
    "achievements": A}, ensure_ascii=False, indent=1) + "\n")
print(len(A), "achievements;", "problems:", problems or "none")
