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
import { serviceCapacity, maxWaterPerDay } from "../site/js/calc.js";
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
