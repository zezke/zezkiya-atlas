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
import { scalePlan, groupBuildings, perWorkersPerDay } from "../site/js/calc.js";
const districts = JSON.parse(readFileSync(new URL("../site/data/districts.json", import.meta.url))).districts;
const P = { wellOutput: 215, wtpBigPop: fact("water.wtp_big_pop").value, stpBigPop: fact("water.stp_big_pop").value,
  stpSmallPop: fact("water.stp_small_pop").value, waterPer100: fact("water.per_100_citizens").value.m3_per_day,
  popPerWorker: fact("pop.ratio").value.population / fact("pop.ratio").value.workers, workersPerJob: fact("evid.workers_x3").value.factor };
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
  assert.equal(w.find(g => g.ref === "water_well_big").count, Math.ceil(s.housed / 100 / 215));
  assert.equal(w.find(g => g.ref === "water_treatment_big").count, 2);
  const sw = s.districts.find(d => d.id === "sewage").groups;
  assert.equal(sw.find(g => g.ref === "sewage_treatment_big").count, 1);
  assert.equal(sw.find(g => g.ref === "sewage_treatment_small").count, 1);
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
