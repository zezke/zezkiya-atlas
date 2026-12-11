import { test } from "node:test";
import assert from "node:assert/strict";
import { fullStaffPerDay, boxSpan, planBounds, scaleBarLength, round } from "../site/js/calc.js";

test("fullStaffPerDay: food factory 0.12 x 170 = 20.4 (FactoryGuide: 20.4 t food)", () => {
  assert.equal(fullStaffPerDay(0.12, 170), 20.4);
  assert.equal(fullStaffPerDay(0.25, 170), 42.5);
});
test("fullStaffPerDay: missing inputs give null", () => {
  assert.equal(fullStaffPerDay(undefined, 10), null);
  assert.equal(fullStaffPerDay(1, undefined), null);
});
test("boxSpan: union of model boxes", () => {
  const s = boxSpan([{ min: [-2, 0, -1], max: [1, 5, 3] }, { min: [0, 0, -4], max: [6, 2, 0] }]);
  assert.deepEqual(s, { minX: -2, maxX: 6, minZ: -4, maxZ: 3, width: 8, length: 7 });
  assert.equal(boxSpan([]), null);
});
test("planBounds includes connection points", () => {
  assert.deepEqual(planBounds([{ min: [0, 0, 0], max: [1, 1, 1] }], [[5, -3]]), { minX: 0, maxX: 5, minZ: -3, maxZ: 1 });
  assert.equal(planBounds([], []), null);
});
test("scaleBarLength picks 1/2/5 x 10^n", () => {
  assert.equal(scaleBarLength(37), 20);
  assert.equal(scaleBarLength(60), 50);
  assert.equal(scaleBarLength(9.9), 5);
  assert.equal(scaleBarLength(100), 100);
  assert.equal(scaleBarLength(0), null);
});
test("round", () => assert.equal(round(1.005 * 100, 0), 100));
import { availableIn } from "../site/js/calc.js";
test("availableIn: $AVAILABLE 1972 2002", () => {
  assert.equal(availableIn(1970, 1972, 2002), false);
  assert.equal(availableIn(1972, 1972, 2002), true);
  assert.equal(availableIn(2002, 1972, 2002), true);
  assert.equal(availableIn(2003, 1972, 2002), false);
  assert.equal(availableIn(1970, undefined, undefined), null);
});
import { serviceCapacity, maxWaterPerDay, round as rnd } from "../site/js/calc.js";
import { readFileSync } from "node:fs";
const facts = JSON.parse(readFileSync(new URL("../site/data/facts.json", import.meta.url))).facts;
const fact = id => facts.find(f => f.id === id);
test("serviceCapacity reproduces every in-game capacity reading", () => {
  for (const r of fact("check.capacity_rule").derived_rows) assert.equal(serviceCapacity(r.citizen_able_serve, r.workers), r.ingame, r.building);
  assert.equal(serviceCapacity(undefined, 5), null);
});
test("maxWaterPerDay: brick flats 0.45, orphanage 8.0, big hospital 3.6", () => {
  const home = fact("water.citizen_home").value, work = fact("water.worker").value;
  assert.equal(maxWaterPerDay(10, 0, home, work), 0.45);
  assert.equal(maxWaterPerDay(160, 40, home, work), 8);
  assert.equal(maxWaterPerDay(0, 180, home, work), 3.6);
});
import { plasticFromSeparationPerDay, daysToTarget } from "../site/js/calc.js";
test("plastic from separation: 1,000 workers x 12 kg x 60% = 7.2 kg/day", () => {
  const kg = fact("pop.waste.plastic").value, pct = fact("waste.separation_general_pct").value.plastic;
  assert.equal(round(plasticFromSeparationPerDay(1000, kg, pct) * 1000, 3), 7.2);
  assert.equal(daysToTarget(1000, 0.25), 4000);
  assert.equal(daysToTarget(1000, 0), null);
});
import { scalePlan, groupBuildings, perWorkersPerDay, servedAt } from "../site/js/calc.js";
const districts = JSON.parse(readFileSync(new URL("../site/data/districts.json", import.meta.url))).districts;
const OURS = fact("wrcc.water").value, GUIDE = fact("water.per_100_citizens").value.m3_per_day / fact("water.per_100_citizens").value.citizens;
const P = { wellOutput: 215, wtpBigPop: servedAt(fact("water.wtp_big_pop").value, GUIDE, OURS), stpBigPop: servedAt(fact("water.stp_big_pop").value, GUIDE, OURS),
  stpSmallPop: servedAt(fact("water.stp_small_pop").value, GUIDE, OURS), waterPer100: OURS * 100,
  popPerWorker: fact("pop.ratio").value.population / fact("pop.ratio").value.workers, workersPerJob: fact("evid.workers_x3").value.factor };
test("every microdistrict count gives whole numbers: sites in use, jobs, unemployment", () => {
  const md = districts.find(d => d.id === "microdistrict"), res = md.buildings.reduce((t, b) => t + (b.residents || 0), 0);
  for (let n = 1; n <= md.instances.length; n++) {
    const s = scalePlan(n * res, districts, P);
    assert.ok(Number.isFinite(s.jobs) && Number.isFinite(s.unemploymentPct), `jobs at ${n} microdistricts: ${s.jobs}`);
    for (const d of s.districts) assert.ok(Number.isInteger(d.drawn), `${d.id} sites at ${n}: ${d.drawn}`);
  }
  const sw = scalePlan(res, districts, P).districts.find(d => d.id === "sewage");
  assert.deepEqual([sw.groups.find(g => g.ref === "sewage_treatment_big").count, sw.groups.find(g => g.ref === "sewage_treatment_small")], [1, undefined]);
  assert.equal(sw.drawn, 1);
});
test("scalePlan at the plan population reproduces districts.json", () => {
  const D = JSON.parse(readFileSync(new URL("../site/data/districts.json", import.meta.url)));
  const s = scalePlan(50000, districts, P);
  assert.equal(s.microdistricts, D.summary.microdistricts);
  assert.equal(s.housed, D.summary.residents);
  assert.equal(s.jobs, D.summary.jobs_per_shift);
  assert.equal(Math.round(s.workers), D.summary.workers);
});
test("scalePlan: water, wells and treatment for 50,000", () => {
  const s = scalePlan(50000, districts, P);
  const w = s.districts.find(d => d.id === "water").groups;
  assert.equal(w.find(g => g.ref === "water_well_big").count, Math.ceil(s.housed * 0.015 / 215));
  assert.equal(w.find(g => g.ref === "water_treatment_big").count, 3);   // 52,030 ÷ 20,000
  const sw = s.districts.find(d => d.id === "sewage").groups;
  assert.equal(sw.find(g => g.ref === "sewage_treatment_big").count, 2);   // 52,030: 1 × 29,333 + 22,697 left = 3 small, so a second big one
  assert.equal(sw.find(g => g.ref === "sewage_treatment_small"), undefined);
  const sw2 = scalePlan(35000, districts, P).districts.find(d => d.id === "sewage").groups;   // 37,840 housed: no small plant on the layout, so 2 big
  assert.deepEqual([sw2.find(g => g.ref === "sewage_treatment_big").count, sw2.find(g => g.ref === "sewage_treatment_small")], [2, undefined]);
});
test("scalePlan: zero population builds nothing; small towns get one microdistrict", () => {
  const z = scalePlan(0, districts, P);
  assert.equal(z.jobs, 0); assert.equal(z.microdistricts, 0);
  assert.equal(scalePlan(1000, districts, P).microdistricts, 1);
});
test("groupBuildings counts by ref; perWorkersPerDay", () => {
  const g = groupBuildings([{ ref: "a", name: "A" }, { ref: "a", name: "A" }, { ref: "b", name: "B" }]);
  assert.deepEqual(g.map(x => [x.ref, x.count]), [["a", 2], ["b", 1]]);
  assert.equal(perWorkersPerDay(2000, fact("pop.use.food").value), 0.88);
});
import { foodChain, buildingYield, fieldYield, pickYield, polylineLength, lineVehicles, pickBus } from "../site/js/calc.js";
const BLD = new Map(JSON.parse(readFileSync(new URL("../site/data/buildings.json", import.meta.url))).buildings.map(b => [b.id, b]));
const amount = (ref, tag, res) => { const b = BLD.get(ref); return buildingYield(b.tags[tag].find(a => a[0] === res)[1], b.tags["$WORKERS_NEEDED"][0][0], false); };
const rec = (ref, out, inp, name) => ({ output: amount(ref, "$PRODUCTION", out), inputs: { [name]: amount(ref, "$CONSUMPTION", inp) } });
const R = { food_factory: rec("food_factory", "food", "plants", "Crops"), slaughterhouse: rec("slaughterhouse", "meat", "livestock", "Livestock"),
  livestock_farm: rec("animal_farm", "livestock", "plants", "Crops"), distillery: rec("distillery", "alcohol", "plants", "Crops"),
  fabric_factory: rec("fabric_factory", "fabric", "plants", "Crops"), clothing_factory: rec("clothing_factory", "clothes", "fabric", "Fabric"), field_big: fact("fg.field_big").value };
const FIELD_T = fieldYield(fact("farm.yield_noseasons").value, fact("farm.field_sizes").value.big, fact("farm.xls_constants").value.growth_days);
const USE = Object.fromEntries(["food", "meat", "alcohol", "clothes"].map(k => [k, fact(`pop.use.${k}`).value]));
test("foodChain reproduces the plan's food and field count (districts.json summary)", () => {
  const D = JSON.parse(readFileSync(new URL("../site/data/districts.json", import.meta.url)));
  const f = foodChain(D.summary.residents / P.popPerWorker, USE, R);
  assert.equal(round(f.cropsTotal, 3), D.summary.food.crops_total);
  assert.equal(f.fieldsFactoryGuide, D.summary.food.fields_factoryguide);
  const farm = D.districts.find(d => d.id === "farmland");
  assert.equal(farm.buildings.filter(b => b.ref === "field_big").length, Math.ceil((f.cropsTotal + D.summary.food.crops_chemicals) / FIELD_T));
});
test("foodChain: 1,000 workers eat 0.44 t food = 0.917 t crops (game files: 42.5 t crops per 20.4 t food)", () => {
  const f = foodChain(1000, USE, R);
  assert.equal(round(f.food, 3), 0.44);
  assert.equal(round(f.crops.food, 3), 0.917);
});
test("yields: field 25 x 4.81 / 53, flat and per-worker buildings, bad corrections ignored", () => {
  assert.equal(round(FIELD_T, 3), 2.269);
  assert.equal(buildingYield(7, undefined, true), 7);
  assert.equal(buildingYield(0.25, 500, false), 125);
  for (const bad of [0, -1, NaN, undefined, "5"]) assert.equal(pickYield(bad, 7), 7);
  assert.equal(pickYield(5, 7), 5);
});
test("scalePlan: yields give the drawn plan's counts; corrected yields cascade chemicals -> wood, oil, crops", () => {
  const D = JSON.parse(readFileSync(new URL("../site/data/districts.json", import.meta.url)));
  const usedBy = res => Object.fromEntries(D.districts.flatMap(d => d.buildings.map(b => b.ref)).filter(r => r && r !== "production_vehicle" && BLD.get(r).tags["$WORKERS_NEEDED"]
    && (BLD.get(r).tags["$CONSUMPTION"] || []).some(x => x[0] === res)).map(r => [r, amount(r, "$CONSUMPTION", res)]));
  const refs = { chemical_plant: "oil", woodcutting_post: "materials", oil_mine: "oilfield", field_big: "farmland" };
  const run = y => {
    const chain = [{ ref: "chemical_plant", yield: y.chem, use: usedBy("chemicals") }, { ref: "woodcutting_post", yield: 62.5, use: usedBy("wood") },
      { ref: "oil_mine", yield: y.oil, use: usedBy("oil") },
      { ref: "field_big", yield: FIELD_T, perWorker: foodChain(1, USE, R).cropsTotal, use: { chemical_plant: amount("chemical_plant", "$CONSUMPTION", "plants") } }];
    const s = scalePlan(50000, D.districts, { ...P, chain });
    return Object.entries(refs).map(([r, d]) => s.districts.find(x => x.id === d).groups.find(g => g.ref === r).count);
  };
  const drawn = Object.entries(refs).map(([r, d]) => D.districts.find(x => x.id === d).buildings.filter(b => b.ref === r).length);
  const base = run({ chem: 0.81, oil: 7 });
  assert.deepEqual(base, drawn);
  const half = run({ chem: 0.405, oil: 3.5 });
  assert.equal(half[0], Math.ceil(7.31 / 0.405));      // chemicals used at full staff: 7.31 t/day (decision 52: 3 water treatment, 2 big sewage plants)
  // 19 chemical plants; with the extra water and sewage staff (decision 52) the workers left no longer fit the sawmill
  // (building materials come last in the growth order), so the posts feed only the chemical plants: 19 x 0.84 t -> 1 post
  assert.equal(half[1], Math.ceil(19 * amount("chemical_plant", "$CONSUMPTION", "wood") / 62.5));
  assert.ok(half[2] > 2 * base[2] && half[3] > base[3]);
});
test("polylineLength and lineVehicles (N = 3600 D / (S i))", () => {
  assert.equal(polylineLength([[0, 0], [300, 0], [300, 400]]), 700);
  assert.equal(lineVehicles(10, 70, 40), 13);            // 3600*10/(70*40) = 12.86
  assert.equal(lineVehicles(0, 70, 40), null);
});
test("pickBus: available in 1970, capacity nearest jobs / 3.5", () => {
  const buses = [{ id: "a", capacity: 45, from: 1974, to: 2002 }, { id: "b", capacity: 80, from: 1967, to: 1994 }, { id: "c", capacity: 135, from: 1970, to: 1980 }];
  assert.equal(pickBus(buses, 1970, 300).id, "b");      // 300/3.5 = 86
  assert.equal(pickBus(buses, 1970, 2000).id, "c");
  assert.equal(pickBus([], 1970, 10), null);
});
test("scalePlan: 100,000 fits in the plan's microdistrict positions", () => {
  const s = scalePlan(100000, districts, P), md = districts.find(d => d.id === "microdistrict");
  assert.ok(s.housed >= 100000 && s.microdistricts <= md.instances.length);
});
import { neededBuildings } from "../site/js/calc.js";
test("every scaled building has a place on the map at every population up to 100,000", () => {
  const D = JSON.parse(readFileSync(new URL("../site/data/districts.json", import.meta.url)));
  const missing = [];
  for (let pop = 1000; pop <= 100000; pop += 1000) {
    const s = scalePlan(pop, D.districts, P);
    for (const d of D.districts) {
      const sd = s.districts.find(x => x.id === d.id), need = neededBuildings(d, sd);
      for (const g of sd.groups) {
        const drawn = need.reduce((t, row) => t + row.filter((on, i) => on && (d.buildings[i].ref || d.buildings[i].name) === (g.ref || g.name)).length, 0);
        if (d.id !== "microdistrict" && sd.copies && drawn < g.count && !/substation|busstop/.test(g.ref || "")) missing.push(`${pop} ${d.id} ${g.ref}: ${drawn} of ${g.count}`);
      }
    }
  }
  assert.deepEqual(missing, []);
});
const growthCheck = () => {
  const out = [];
  for (let pop = 1000; pop <= 100000; pop += 1000) out.push([pop, scalePlan(pop, districts, P)]);
  return out;
};
test("jobs follow the workers: unemployment is never below 5%, and the town jobs add up", () => {
  const bad = [];
  for (const [pop, s] of growthCheck()) {
    for (const [n, t] of Object.entries(s.towns)) if (t.workers && t.unemploymentPct < 5 - 1e-9) bad.push(`${pop} ${n} ${t.unemploymentPct.toFixed(1)}`);
    assert.ok(Math.abs(s.towns.main.jobs + s.towns.east.jobs - s.jobs) < 1e-6, `${pop}: town jobs do not add up`);
  }
  assert.deepEqual(bad, []);
});
test("growing never removes a staffed building or a district", () => {
  let prev = null; const drops = [];
  for (const [pop, s] of growthCheck()) {
    const now = new Map(s.districts.flatMap(d => [[d.id, d.drawn], ...d.groups.filter(g => g.staff).map(g => [d.id + "|" + g.ref, d.copies * g.count])]));
    if (prev) for (const [k, n] of prev) if ((now.get(k) ?? 0) < n) drops.push(`${pop} ${k}: ${n} -> ${now.get(k)}`);
    prev = now;
  }
  assert.deepEqual(drops, []);
});
import { powerLoad, mwhPerDay } from "../site/js/calc.js";
test("electricity: game-file MW x 60 matches the Factory Guide, and the plan's load is summed", () => {
  const D = JSON.parse(readFileSync(new URL("../site/data/districts.json", import.meta.url))), day = fact("elec.mwh_60").value;
  for (const [ref, id, tol] of [["steel_mill_v2", "fg.steel_mill", 0], ["water_well_big", "fg.waterbig", 0.01], ["chemical_plant", "fg.chemical_plant_small", 0.5], ["distillery", "fg.distillery", 0.3]])
    assert.ok(Math.abs(mwhPerDay(D.power_mw[ref].mw, day) - fact(id).value.inputs.Power) <= tol + 1e-6, ref);
  const s = scalePlan(50000, D.districts, P), e = powerLoad(s, D.power_mw, D.districts);
  assert.ok(e.total > 15 && e.total < D.power_sources.coal_plant_mw + D.power_sources.foreign_mw);
});
test("grid: every powered district has a switch and one transformer per six substations", () => {
  const D = JSON.parse(readFileSync(new URL("../site/data/districts.json", import.meta.url)));
  for (const d of D.districts) {
    const n = r => d.buildings.filter(b => b.ref === r).length;
    if (n("eletric_substation")) assert.ok(n("eletric_switch_high_big") >= 1 && n("eletric_transformator") * fact("elec.transformer").value.medium >= n("eletric_substation"), d.id);
  }
});

import { roadGraph, busPlan, assignJobs, rideSeconds, EAST_DISTRICTS, pickBus as pick, neededBuildings as needed } from "../site/js/calc.js";
test("assignJobs: nearest first, reroutes when that shortens the long rides, never more than a supply", () => {
  assert.deepEqual(assignJobs([10], [4, 6], [[1000, 2000]]), [[4, 6]]);
  const f = assignJobs([5, 5], [5, 5], [[1000, 2000], [1000, 9000]]);
  assert.deepEqual(f, [[0, 5], [5, 0]]);
});
test("rideSeconds: 40 s wait + 1 km at 60 km/h (60 s)", () => assert.equal(Math.round(rideSeconds(1000, 60, 40)), 100));
test("bus lines: every job is served, along roads, within the 450 s travel limit and with a quarter of its jobs in seats, at every population", () => {
  const D = JSON.parse(readFileSync(new URL("../site/data/districts.json", import.meta.url)));
  const V = JSON.parse(readFileSync(new URL("../site/data/vehicles.json", import.meta.url)));
  const buses = V.vehicles.filter(x => x.id.startsWith("bus") && x.tags["$RESOURCE_TRANSPORT_TYPE"]?.[0]?.[0] === "RESOURCE_TRANSPORT_PASSANGER")
    .map(x => ({ capacity: x.tags["$RESOURCE_CAPACITY"]?.[0]?.[0], speed: x.tags["$MOVEMENT_SPEED"]?.[0]?.[0], from: x.tags["$AVAILABLE"]?.[0]?.[0], to: x.tags["$AVAILABLE"]?.[0]?.[1] }));
  const g = roadGraph(D.networks.road, D.nodes), N = new Map(D.nodes.map(n => [n.id, n])), md = D.districts.find(d => d.id === "microdistrict");
  const own = md.buildings.reduce((t, b) => t + (b.staff || 0), 0), bad = [];
  for (let n = 1000; n <= 100000; n += 1000) {
    const s = scalePlan(n, D.districts, { ...P, minUnemployment: 5, maxUnemployment: 20 });
    const mds = md.instances.slice(0, s.microdistricts).map(i => ({ ...N.get(i.id), jobs: s.housed / s.microdistricts / P.popPerWorker / P.workersPerJob - own }));
    const works = [];
    let heavyJobs = 0;
    for (const d of D.districts) if (d.id !== "microdistrict") needed(d, s.districts.find(x => x.id === d.id)).forEach((row, i) => {
      const jobs = row.reduce((t, on, k) => t + (on ? d.buildings[k].staff || 0 : 0), 0);
      if (jobs && d.id === "heavy") { heavyJobs += jobs; return; }
      if (jobs) works.push({ ...N.get(d.instances[i].id), town: EAST_DISTRICTS.has(d.id) ? "east" : "main", jobs });
    });
    const eastMds = mds.filter(m => m.town === "east");
    for (const m of eastMds) m.jobs -= heavyJobs / eastMds.length;
    const reach = D.networks.passenger.reach, y0 = Math.min(...md.instances.filter(i => i.town === "east").map(i => i.origin[1]));
    const canWalk = md.instances.slice(0, s.microdistricts).filter(i => i.town === "east").reduce((t, i) => t + (i.origin[1] === y0 ? reach.row0 : reach.row1) * s.housed / s.microdistricts / P.popPerWorker, 0);
    if (canWalk < heavyJobs * P.workersPerJob) bad.push(`${n}: ${Math.round(canWalk)} workers can walk to a train, ${heavyJobs * P.workersPerJob} needed`);
    const lines = busPlan(mds, works, g, { maxJobs: 600, within: id => D.districts.find(d => d.id === N.get(id).district).bus_m || 0 }), want = works.reduce((t, w) => t + w.jobs, 0), got = lines.reduce((t, l) => t + l.jobs, 0);
    if (Math.abs(want - got) > lines.length) bad.push(`${n}: ${got} of ${want} jobs`);
    for (const l of lines) {
      const sec = rideSeconds(l.longest + 535, pick(buses, 1970, l.jobs).speed, fact("transit.interval_start").value.start);
      if (l.jobs > 4 * pick(buses, 1970, l.jobs).capacity + 1) bad.push(`${n} ${l.stops.join(">")}: ${l.jobs} jobs for ${pick(buses, 1970, l.jobs).capacity} seats`);
      if (!(sec <= fact("jobs.travel_5h").value.seconds)) bad.push(`${n} ${l.stops.join(">")}: ${Math.round(sec)} s`);
    }
  }
  assert.deepEqual(bad, []);
});

import { trainNeeds, chainLength, nameLines } from "../site/js/calc.js";
test("trainNeeds: 60 x 100 t x 10 km / (100 km/h x 60 t) = 10 wagons, 4 per train, 3 trains", () => {
  assert.deepEqual(trainNeeds({ tonnes: 100, circuitKm: 10, speed: 100, wagonCap: 60, wagonLen: 20, locoLen: 17, maxLen: 100 }), { wagons: 10, perTrain: 4, trains: 3 });
  assert.equal(trainNeeds({ tonnes: 0, circuitKm: 10, speed: 100, wagonCap: 60, wagonLen: 20, locoLen: 17, maxLen: 100 }), null);
});
test("chainLength: along the edges, null when not connected", () => {
  const e = [{ from: "a", to: "b", pts: [[0, 0], [3, 4]] }, { from: "b", to: "c", pts: [[0, 0], [0, 10]] }];
  assert.equal(chainLength(e, "a", "c"), 15);
  assert.equal(chainLength(e, "a", "z"), null);
});
test("nameLines: numbered per workplace, stops in turn, the north stop adds its way", () => {
  const l = nameLines([{ works: ["oil"], mds: ["md1"], longest: 100, pts: [[0, 0], [100, 0]] }, { works: ["oil"], mds: ["md1"], longest: 100, pts: [[0, 0], [100, 0]] }], 500);
  assert.deepEqual(l.map(x => [x.name, x.stopAt.md1, x.longest, x.length]), [["OIL 1", "south", 100, 100], ["OIL 2", "north", 600, 600]]);
});

import { passengerTrain } from "../site/js/calc.js";
test("passengerTrain: 1,250 jobs / 3.5 = 357 seats = 3 wagons of 125; 3600 x 9 / (115 x 40) = 8 trains", () => {
  assert.deepEqual(passengerTrain({ jobs: 1250, circuitKm: 9, speed: 115, wagonCap: 125, wagonLen: 25, locoLen: 17, platform: 160, intervalS: 40 }), { lines: 1, jobs: 1250, wagons: 3, seats: 375, trains: 8 });
  assert.equal(passengerTrain({ jobs: 3000, circuitKm: 9, speed: 115, wagonCap: 125, wagonLen: 25, locoLen: 17, platform: 160, intervalS: 40 }).lines, 2);
});

import { trainRoute, polylineLength as plen } from "../site/js/calc.js";
test("trainRoute: west along the middle corridor, round, east along the south corridor, down to the platforms", () => {
  const P = { y_mid: 0, y_south: 100, x_west: 0, half_column: 10 };
  const pts = trainRoute(P, { x_min: 60, tail: [[50, 200], [40, 200]] }, [20, 80]);
  assert.deepEqual(pts, [[80, 0], [0, 0], [0, 100], [90, 100], [90, 200], [50, 200], [40, 200]]);
  assert.equal(plen(pts), 80 + 100 + 90 + 100 + 40 + 10);
});

test("stepDiff: one more microdistrict never removes a building", async () => {
  const { stepDiff, scalePlan } = await import("../site/js/calc.js");
  const D = JSON.parse(readFileSync(new URL("../site/data/districts.json", import.meta.url)));
  const md = D.districts.find(d => d.id === "microdistrict"), res = md.buildings.reduce((t, b) => t + (b.residents || 0), 0);
  let prev = null;
  for (let n = 1; n <= md.instances.length; n++) {
    const cur = scalePlan(n * res, D.districts, P), diff = stepDiff(cur, prev);
    const mdRow = diff.find(d => d.id === "microdistrict");
    assert.equal(mdRow.sites, 1, `step ${n}: one new microdistrict`);
    for (const d of diff) {
      if (d.id === "microdistrict") continue;
      for (const g of d.groups) assert.ok(g.add > 0, `step ${n}: ${d.id} ${g.ref} ${g.add}`);
    }
    prev = cur;
  }
});

test("researchOrder: prerequisites first, goals by when the plan needs them", async () => {
  const { researchOrder } = await import("../site/js/calc.js");
  const R = JSON.parse(readFileSync(new URL("../site/data/research.json", import.meta.url))).research;
  const o = researchOrder(R, [{ research: "refinery_project", what: "refinery", at: 6 }, { research: "steel_production", what: "steel mill", at: 2 },
    { research: "distribution_office", what: "distribution offices", at: 1 }, { research: "chemistry_init", what: "chemical plants", at: 4 }]);
  assert.deepEqual(o.TECHNICAL.map(r => r.id), ["metallurgy_study", "steel_production", "chemistry_init", "fuel_study", "bitumen_study", "refinery_project"]);
  assert.deepEqual(o.SOVIET.map(r => r.id), ["logistic_optimization", "distribution_office"]);
  assert.equal(o.TECHNICAL.find(r => r.id === "refinery_project").cost, 1900);
  assert.deepEqual(o.TECHNICAL.find(r => r.id === "steel_production").for, ["steel mill"]);
});

test("bus lines that grow step by step: at every microdistrict every job is served, within 450 s, a quarter of the jobs in seats", async () => {
  const { lineMaker } = await import("../site/js/lines.js");
  const json = f => JSON.parse(readFileSync(new URL(`../site/data/${f}.json`, import.meta.url)));
  const D = json("districts"), F = json("facts"), V = json("vehicles"), B = json("buildings");
  const LM = lineMaker({ D, F, V, B }), md = D.districts.find(d => d.id === "microdistrict"), res = md.buildings.reduce((t, b) => t + (b.residents || 0), 0);
  const limit = fact("jobs.travel_5h").value.seconds, bad = [];
  let kept = 0, total = 0;
  for (let n = 1; n <= md.instances.length; n++) {
    const s = scalePlan(n * res, D.districts, P), lines = LM.busSeries(n, k => scalePlan(k * res, D.districts, P), P, "test");
    const want = [...LM.busInputs(s, P).busJobs.values()].reduce((t, j) => t + j, 0), got = lines.reduce((t, l) => t + l.jobs, 0);
    if (Math.abs(want - got) > lines.length) bad.push(`${n}: ${got} of ${want} jobs`);
    for (const l of lines) {
      if (!(l.sec <= limit)) bad.push(`${n} ${l.name}: ${Math.round(l.sec)} s`);
      if (l.jobs > 4 * l.bus.capacity + 1) bad.push(`${n} ${l.name}: ${l.jobs} jobs, ${l.bus.capacity} seats`);
    }
    if (n > 1) { const before = new Set(LM.busSeries(n - 1, k => scalePlan(k * res, D.districts, P), P, "test").map(l => l.name)); kept += lines.filter(l => before.has(l.name)).length; total += before.size; }
  }
  assert.deepEqual(bad, []);
  assert.ok(kept / total > 0.8, `only ${kept} of ${total} lines kept from one step to the next`);
});

test("every train is as long as its locomotive and wagons, fits every station with a loading bonus and the 155 m limit, at every microdistrict", async () => {
  const { lineMaker } = await import("../site/js/lines.js");
  const json = f => JSON.parse(readFileSync(new URL(`../site/data/${f}.json`, import.meta.url)));
  const D = json("districts"), F = json("facts"), V = json("vehicles"), B = json("buildings");
  const LM = lineMaker({ D, F, V, B }), md = D.districts.find(d => d.id === "microdistrict"), res = md.buildings.reduce((t, b) => t + (b.residents || 0), 0);
  const used = new Set(D.districts.flatMap(d => d.instances.map(i => i.id))), bad = [];
  let seen = 0;
  for (let n = 1; n <= md.instances.length; n++) {
    const s = scalePlan(n * res, D.districts, P), count = ref => s.districts.reduce((t, d) => t + d.copies * d.groups.filter(g => g.ref === ref).reduce((a, g) => a + g.count, 0), 0);
    const { jobsAt } = LM.busInputs(s, P);
    for (const l of [...LM.trainLines(count, used), ...LM.passengerLines(jobsAt, used)]) {
      if (l.length === null) continue;
      seen++;
      const k = l.kind === "ptrain" ? l.t.wagons : l.need.perTrain, want = Math.round((l.loco.length_m + k * l.wagon.length_m) * 10) / 10;
      if (l.length !== want) bad.push(`${n} ${l.name}: length ${l.length}, loco + wagons ${want}`);
      for (const e of l.ends) if (e.limits !== false && l.length > e.len + 1e-9) bad.push(`${n} ${l.name}: ${l.length} m train, ${e.name} ${e.len} m`);
      if (l.length > LM.ASSEMBLY + 1e-9) bad.push(`${n} ${l.name}: ${l.length} m, longer than the ${LM.ASSEMBLY} m limit (decision 30)`);
      for (const e of l.ends) if (e.ref && !D.districts.find(d => d.id === e.where)?.buildings.some(b => b.ref === e.ref)) bad.push(`${l.name}: no ${e.ref} in ${e.where}`);
    }
  }
  assert.ok(seen > 50);
  assert.deepEqual(bad, []);
});

test("findSite and findText: from the customs house, the river and the nearest site", async () => {
  const { findSite, findText, riverXAt } = await import("../site/js/calc.js");
  const river = [[1000, 0], [1000, 2000], [2000, 4000]];
  assert.equal(riverXAt(river, 3000, 0), 1500);
  const f = findSite({ x: 1400, y: 1000, w: 200, h: 100 }, { customs: [2000, 3000], river, deposits: { iron: [[1500, 1050, 10]] }, others: [{ id: "md1", rect: { x: 1700, y: 1000, w: 50, h: 50 } }] });
  assert.deepEqual(f.corner, { east: -600, north: 2000 });
  assert.deepEqual(f.river, { side: "east", m: 400, edge: "west" });
  assert.deepEqual(f.on, ["iron"]);
  assert.deepEqual(f.near, { id: "md1", gap: 100, side: "east" });
  assert.equal(findText(f), "north-west corner 2,000 m north and 600 m west of the Somhasca customs house; west edge 400 m east of the river; on the iron deposit; 100 m from md1 (to its west)");
});

test("neededEdges keeps the road through an empty plot to a site in use, and drops dead ends", async () => {
  const { neededEdges } = await import("../site/js/calc.js");
  // centre - md1 - md5 - sewage, and md5 - md6 (dead end); md5 and md6 not in use
  const edges = [{ from: "centre", to: "md1" }, { from: "md1", to: "md5" }, { from: "md5", to: "sewage" }, { from: "md5", to: "md6" }];
  const need = neededEdges(edges, new Set(["centre", "md1", "sewage"]));
  assert.deepEqual([...need].sort(), [0, 1, 2]);
  assert.deepEqual([...neededEdges(edges, new Set(["centre"]))], []);
});

test("onSaleAtStart: a model first sold in the start year is not on sale at the start (ingame.loco_list)", async () => {
  const { onSaleAtStart } = await import("../site/js/calc.js");
  assert.equal(onSaleAtStart(1970, 1970, 1976), false);
  assert.equal(onSaleAtStart(1970, 1968, 1977), true);
  assert.equal(onSaleAtStart(1970, undefined, undefined), null);
});

test("pipeSwitches: one switch turns one pipe into three", async () => {
  const { pipeSwitches } = await import("../site/js/calc.js");
  const edges = [{ from: "water", to: "centre" }, { from: "centre", to: "md1" }, { from: "md1", to: "md2" }, { from: "md1", to: "md5" }];
  const sw = pipeSwitches(edges, new Set([0, 1, 2, 3]), "water", new Map([["centre", 2], ["md1", 4], ["md2", 4], ["md5", 4], ["water", 1]]));
  assert.equal(sw.get("water"), 1);      // main to the centre + its own substation: 2 pipes
  assert.equal(sw.get("centre"), 1);     // main on + 2 substations: 3 pipes
  assert.equal(sw.get("md1"), 3);        // 2 mains on + 4 substations: 6 pipes -> ceil(5 / 2)
  assert.equal(sw.get("md2"), 2);        // 4 substations
});

import { separationsNeeded, recyclingWorkers } from "../site/js/calc.js";
test("separationsNeeded: one general separation per 30,000 people (sirius.separation_region, lower end)", () => {
  const per = fact("sirius.separation_region").value.thousand_people[0] * 1000;
  assert.equal(separationsNeeded(0, per), 0);
  assert.equal(separationsNeeded(30000, per), 1);
  assert.equal(separationsNeeded(30001, per), 2);
  assert.equal(separationsNeeded(52030, per), 2);
});
test("recyclingWorkers: the plan's plastic and steel recycling staff match the formula at the slider's maximum", () => {
  const D = JSON.parse(readFileSync(new URL("../site/data/districts.json", import.meta.url)));
  const B = JSON.parse(readFileSync(new URL("../site/data/buildings.json", import.meta.url)));
  const workers = Math.max(...fact("my.slider.range").value) / (fact("pop.ratio").value.population / fact("pop.ratio").value.workers);
  const waste = D.districts.find(d => d.id === "waste");
  for (const [ref, fid, key, res] of [["waste_plasticrecycling", "pop.waste.plastic", "plastic", "waste_plastic"], ["waste_steelrecycling", "pop.waste.metal", "metal", "waste_steel"]]) {
    const per = (B.buildings || Object.values(B)).find(b => b.id === ref).tags["$CONSUMPTION"].find(a => a[0] === res)[1];
    const want = recyclingWorkers(workers, fact(fid).value, fact("waste.separation_general_pct").value[key], per);
    assert.equal(waste.buildings.find(b => b.ref === ref).staff, want);
  }
  assert.equal(recyclingWorkers(1e6, 12, 60, 0.5), 15);   // 1e6/1000 x 12 kg x 60% = 7.2 t / 0.5 t = 14.4 -> 15
});
test("servedAt: the guide's citizens per treatment plant at our water use (decision 52)", () => {
  assert.equal(servedAt(30000, 0.01, 0.015), 20000);
  assert.equal(Math.round(servedAt(44000, 0.01, 0.015)), 29333);
  assert.equal(servedAt(30000, 0.01, 0), 0);
});

import { goodsBalance } from "../site/js/calc.js";
test("goodsBalance: 2 mines × 10 t ore feed 3 plants (5 t ore → 2 t iron each); citizens use 1 t iron", () => {
  const rates = ref => ({ mine: { made: [["ore", 10]] }, plant: { made: [["iron", 2]], used: [["ore", 5]] }, car: { unknown: ["cars"] } })[ref] || null;
  const by = rows => Object.fromEntries(rows.map(r => [r.res, r]));
  // iron sold: the plants run flat out, the mines as far as the plants need (15 of 20 t)
  const a = by(goodsBalance([{ ref: "mine", n: 2 }, { ref: "plant", n: 3 }, { ref: "car", n: 1 }, { ref: "none", n: 0 }], rates, { iron: 1 }, new Set(["iron"])));
  assert.deepEqual([a.ore.made, a.ore.used, a.ore.balance, a.ore.makers[0].need], [15, 15, 0, 0.75]);
  assert.deepEqual([a.iron.made, a.iron.used, a.iron.balance], [6, 1, 5]);
  // iron not sold: only the citizens' 1 t is needed, so the plants work at 1/6 and the mines at 2.5 of 20 t
  const n = by(goodsBalance([{ ref: "mine", n: 2 }, { ref: "plant", n: 3 }], rates, { iron: 1 }));
  assert.ok(Math.abs(n.iron.made - 1) < 1e-9 && Math.abs(n.ore.made - 2.5) < 1e-9 && n.iron.balance < 1e-9);
  assert.deepEqual(a.cars.unknown, ["car"]);
  // one mine: 10 t for 15 t of demand, so the plants run at 2/3 and make 4 t iron
  const b = by(goodsBalance([{ ref: "mine", n: 1 }, { ref: "plant", n: 3 }], rates, { iron: 1 }, new Set(["iron"])));
  assert.equal(b.ore.short, 5);
  assert.ok(Math.abs(b.iron.made - 4) < 1e-9 && Math.abs(b.iron.makers[0].u - 2 / 3) < 1e-9 && Math.abs(b.iron.balance - 3) < 1e-9);
  // ore not made in the plan: imported in full, the plants run at full staff
  const c = by(goodsBalance([{ ref: "plant", n: 3 }], rates, {}, new Set(["iron"])));
  assert.deepEqual([c.ore.imported, c.iron.made], [15, 6]);
  // iron neither used nor sold: the plants stand still, and the mines with them
  const e = by(goodsBalance([{ ref: "mine", n: 2 }, { ref: "plant", n: 3 }], rates, {}));
  assert.deepEqual([e.iron.made, e.ore.made, e.iron.makers[0].need], [0, 0, 0]);
  // a plant that buys its ore (decision 23 for the chemical plants' gravel) leaves the mine's ore to the others
  const buy = ref => ref === "plant2" ? { made: [["steel", 1]], used: [["ore", 5]], bought: ["ore"] } : rates(ref);
  const d = by(goodsBalance([{ ref: "mine", n: 1 }, { ref: "plant", n: 2 }, { ref: "plant2", n: 1 }], buy, {}, new Set(["iron", "steel"])));
  assert.deepEqual([d.ore.used, d.ore.imported, d.iron.made, d.steel.made, d.ore.short], [10, 5, 4, 1, 0]);
});

test("goodsBalance: a mill short of iron burns only the coal it can use; the coal pit makes no more than that", () => {
  // 1 iron mine (100 t) for a mill that needs 200 t iron and 300 t coal; the coal pit could make 500 t; steel sold
  const R = { mine: { made: [["iron", 100]] }, pit: { made: [["coal", 500]] }, mill: { made: [["steel", 10]], used: [["iron", 200], ["coal", 300]] } };
  const by = Object.fromEntries(goodsBalance([{ ref: "mine", n: 1 }, { ref: "pit", n: 1 }, { ref: "mill", n: 1 }], x => R[x], {}, new Set(["steel"])).map(r => [r.res, r]));
  assert.ok(Math.abs(by.steel.made - 5) < 1e-9, "the mill runs at half");
  assert.ok(Math.abs(by.iron.short - 100) < 1e-9 && Math.abs(by.iron.used - 100) < 1e-9);
  assert.ok(Math.abs(by.coal.used - 150) < 1e-9 && Math.abs(by.coal.made - 150) < 1e-9 && by.coal.short < 1e-9 && Math.abs(by.coal.balance) < 1e-9);
  assert.ok(Math.abs(by.coal.makers[0].need - 0.3) < 1e-9);
});
