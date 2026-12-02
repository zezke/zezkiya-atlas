import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cargoOf, modelsOf, vehiclesFor } from "../site/js/calc.js";
const read = f => JSON.parse(readFileSync(new URL(`../site/data/${f}.json`, import.meta.url)));
const R = read("vehicle_roles"), B = new Map(read("buildings").buildings.map(b => [b.id, b])), V = read("vehicles").vehicles;
const D = read("districts"), facts = new Set(read("facts").facts.map(f => f.id));
test("hospital keeps ambulances, 8 slots; fire station fire trucks, 4", () => {
  const h = vehiclesFor(B.get("hospital_v2"), R).add, f = vehiclesFor(B.get("firestation"), R).add;
  assert.deepEqual([h.kinds, h.slots, f.kinds, f.slots], [["ambulance"], 8, ["fire"], 4]);
});
test("goods follow the storage tags: shop takes covered and refrigerated, refinery collects by tanker", () => {
  assert.deepEqual(vehiclesFor(B.get("shop_prior"), R).calls.map(c => [c.kind, c.brings, c.collects]), [["covered", true, false], ["cooler", true, false]]);
  assert.ok(vehiclesFor(B.get("oil_rafinery_v2"), R).calls.some(c => c.kind === "tanker" && c.brings && c.collects));
  assert.equal(vehiclesFor(B.get("residental_brick_5"), R).calls.length, 0);
  assert.equal(vehiclesFor(B.get("bigcontainerstand_big"), R).calls[0].kind, "garbage_big");
  assert.equal(vehiclesFor(B.get("coal_mine"), R).calls.length, 0);          // its stations take passenger vehicles only
  assert.equal(vehiclesFor(B.get("water_well_big"), R).calls.length, 0);      // no vehicle stop
  assert.deepEqual(vehiclesFor(B.get("pub"), R).calls.map(c => [c.kind, c.brings, c.collects]), [["covered", false, false]]);
  assert.deepEqual(cargoOf({ "$STORAGE_FUEL": [["RESOURCE_TRANSPORT_OIL", 4]] }), []);
});
test("models are limited to the year", () => {
  const m = modelsOf(R.kinds.ambulance, V, 1970);
  assert.ok(m.includes("S1203 ambulance") && !m.includes("R2203 ambulance"));       // R2203 from 1976
});
test("every planned building with vehicle slots has a vehicle kind; every role fact and kind exists", () => {
  const refs = new Set(D.districts.flatMap(d => d.buildings.map(b => b.ref)).filter(Boolean));
  for (const r of refs) if (B.get(r).tags["$WORKING_VEHICLES_NEEDED"]) assert.ok(vehiclesFor(B.get(r), R).add, r);
  for (const s of Object.values(R.stationed)) { s.kinds.forEach(k => assert.ok(R.kinds[k], k)); s.facts.forEach(f => assert.ok(facts.has(f), f)); }
  for (const s of Object.values(R.lines)) s.forEach(k => assert.ok(R.kinds[k], k));
});
test("every kind added to a planned building can be bought in the start year", () => {
  const year = 1970, kinds = new Set(Object.values(R.stationed).flatMap(s => s.kinds));
  for (const k of kinds) assert.ok(modelsOf(R.kinds[k], V, year).length, k);
});
