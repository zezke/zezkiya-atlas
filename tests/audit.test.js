// Independent audit of the design (site/data/*.json + game data), written apart from tools/design_districts.py so that
// a mistake in the design script is not repeated here. Run with npm test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const J = f => JSON.parse(readFileSync(new URL(`../site/data/${f}`, import.meta.url)));
const D = J("districts.json"), F = new Map(J("facts.json").facts.map(f => [f.id, f])), B = new Map(J("buildings.json").buildings.map(b => [b.id, b]));
const fv = (id, k) => (k ? F.get(id).value[k] : F.get(id).value);
const tags = (ref, k) => B.get(ref).tags[k] || [];
const workers = ref => tags(ref, "$WORKERS_NEEDED")[0]?.[0] || 0;
const hit = (a, c) => a.x < c.x + c.w - 0.01 && c.x < a.x + a.w - 0.01 && a.y < c.y + c.h - 0.01 && c.y < a.y + a.h - 0.01;
const gap = (a, c) => Math.hypot(Math.max(c.x - a.x - a.w, a.x - c.x - c.w, 0), Math.max(c.y - a.y - a.h, a.y - c.y - c.h, 0));
const placed = [];          // every building on the map: {site, district, b, r}
for (const d of D.districts) for (const i of d.instances) for (const b of d.buildings)
  placed.push({ site: i.id, district: d.id, b, r: { x: i.origin[0] + b.x, y: i.origin[1] + b.y, w: b.w, h: b.h } });
const homes = placed.filter(p => p.district === "microdistrict" && ["home", "orphanage"].includes(p.b.role)).map(p => p.r);
const sites = D.districts.flatMap(d => d.instances.map(i => ({ id: i.id, r: { x: i.origin[0], y: i.origin[1], w: d.size[0], h: d.size[1] } })));

test("layout: every footprint is the game's size, inside its district, overlapping nothing", () => {
  const bad = [];
  for (const d of D.districts) {
    for (const b of d.buildings) {
      if (!b.ref) continue;
      const s = B.get(b.ref).size, [w, h] = [90, 270].includes(b.rot) ? [s.length_z, s.width_x] : [s.width_x, s.length_z];
      if (Math.abs(b.w - w) > 0.15 || Math.abs(b.h - h) > 0.15) bad.push(`${d.id}: ${b.name} ${b.w}×${b.h}, game ${w}×${h}`);
      if (b.x < -0.01 || b.y < -0.01 || b.x + b.w > d.size[0] + 0.01 || b.y + b.h > d.size[1] + 0.01) bad.push(`${d.id}: ${b.name} outside`);
    }
    d.buildings.forEach((a, i) => d.buildings.slice(i + 1).forEach(c => { if (hit(a, c)) bad.push(`${d.id}: ${a.name} on ${c.name}`); }));
  }
  assert.deepEqual(bad, []);
});

test("map: districts do not overlap, stay inside the border and off the river", () => {
  const bad = [], b = D.map.border, river = D.map.river;
  sites.forEach((a, i) => sites.slice(i + 1).forEach(c => { if (hit(a.r, c.r)) bad.push(`${a.id} on ${c.id}`); }));
  for (const s of sites) {
    if (s.r.x < b.x0 || s.r.y < b.y0 || s.r.x + s.r.w > b.x1 || s.r.y + s.r.h > b.y1) bad.push(`${s.id} outside the border`);
    for (let k = 1; k < river.length; k++) for (let t = 0; t <= 1; t += 1 / 400) {
      const x = river[k - 1][0] + (river[k][0] - river[k - 1][0]) * t, y = river[k - 1][1] + (river[k][1] - river[k - 1][1]) * t;
      if (x >= s.r.x && x <= s.r.x + s.r.w && y >= s.r.y && y <= s.r.y + s.r.h) { bad.push(`${s.id} on the river`); k = river.length; break; }
    }
  }
  assert.deepEqual(bad, []);
});

test("map: every mine and pumpjack stands on its deposit (traced, or on a spot read in the game)", () => {
  const bad = [], read = { iron_mine: [[fv("ingame.iron_mine_90", "x"), fv("ingame.iron_mine_90", "y")]] };
  const covers = (r, [x, y]) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
  for (const [ref, kind] of [["coal_mine", "coal"], ["iron_mine", "iron"], ["oil_mine", "oil"]])
    for (const p of placed.filter(p => p.b.ref === ref)) {
      const c = [p.r.x + p.r.w / 2, p.r.y + p.r.h / 2];
      if ((read[ref] || []).some(q => covers(p.r, q))) continue;
      if (Math.min(...D.map.deposits[kind].map(([x, y, r]) => Math.hypot(c[0] - x, c[1] - y) - r)) > 0) bad.push(`${p.site}: ${p.b.name}`);
    }
  assert.deepEqual(bad, []);
});

test("distances: pollution sources far enough from every home, reserve microdistricts included", () => {
  const m = (id, k = "m") => fv(id, k);
  const STAND = { incinerator_big: m("poll.standoff.1800"), oil_mine: m("poll.standoff.500a"), sawmill: m("poll.standoff.300"), gravel_processing: m("poll.standoff.300"),
    eletronic_factory: m("poll.standoff.700"), eletronic_components_factory: m("poll.standoff.700"), oil_rafinery_v2: m("poll.standoff.1250"), chemical_plant: m("poll.standoff.1250"),
    iron_mine: m("poll.standoff.1250"), coal_mine: m("poll.standoff.1250"), waste_storage_basic_big: fv("poll.ash_bio_dumps", "ok"), containerstorage_big: fv("waste.transfer_200m"), sewage_discharge: 1000 };
  const bad = [];
  for (const p of placed) {
    const need = STAND[p.b.ref] ?? (/Hazardous/.test(p.b.name) ? fv("poll.hazard_incinerator") * 1000 : null);
    if (need === null || need === undefined) continue;
    const g = Math.min(...homes.map(h => gap(p.r, h)));
    if (g < need) bad.push(`${p.site}: ${p.b.name} ${Math.round(g)} m, needs ${need}`);
  }
  assert.deepEqual(bad, []);
});

test("distances: wells 200 m from any building, links and mains within their length limits, outlets on the river", () => {
  const bad = [];
  for (const w of placed.filter(p => p.b.ref === "water_well_big")) {
    const g = Math.min(...placed.filter(p => p !== w).map(p => gap(w.r, p.r)));
    if (g < fv("water.well_quality", "radius_m")) bad.push(`${w.site}: well ${Math.round(g)} m`);
  }
  const len = pts => pts.slice(1).reduce((t, p, i) => t + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0);
  // conveyors are built in segments of up to ~240 m (ind.conveyor_segment: a limit per segment), so a longer conveyor is fine;
  // liquid pipes are kept within one segment (ind.pipe_max)
  const LIM = { pipe: fv("ind.pipe_max") };
  for (const d of D.districts) for (const l of d.links || []) if (LIM[l.kind] && len(l.pts) > LIM[l.kind]) bad.push(`${d.id}: ${l.kind} ${Math.round(len(l.pts))} m`);
  for (const k of ["water", "sewage"]) for (const e of D.networks[k]) if (len(e.pts) > fv("water.pipe_segment")) bad.push(`${k} ${e.from}–${e.to}`);
  const river = D.map.river, seg = (p, a, b) => { const ax = b[0] - a[0], ay = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * ax + (p[1] - a[1]) * ay) / (ax * ax + ay * ay))); return Math.hypot(p[0] - a[0] - t * ax, p[1] - a[1] - t * ay); };
  for (const o of placed.filter(p => p.b.ref === "sewage_discharge")) {
    const c = [o.r.x + o.r.w / 2, o.r.y + o.r.h / 2];
    if (Math.min(...river.slice(1).map((q, i) => seg(c, river[i], q))) > 60) bad.push(`${o.site}: outlet off the river`);
  }
  assert.deepEqual(bad, []);
});

test("production: every chain of the 50,000 plan makes what is used (full staff; sized plants at the citizens' need)", () => {
  const plan = new Map();
  for (const d of D.districts) for (const b of d.buildings) if (b.ref) plan.set(b.ref, (plan.get(b.ref) || 0) + d.instances.filter(i => !i.reserve).length);
  const out = (ref, res) => (tags(ref, "$PRODUCTION").find(x => x[0] === res)?.[1] || 0) * (ref === "oil_mine" ? 1 : workers(ref));
  const use = (ref, res) => (tags(ref, "$CONSUMPTION").find(x => x[0] === res)?.[1] || 0) * workers(ref);
  const w = D.summary.workers / 1e6;
  const need = new Map([["food", w * fv("pop.use.food")], ["meat", w * fv("pop.use.meat")], ["alcohol", w * fv("pop.use.alcohol")], ["clothes", w * fv("pop.use.clothes")], ["eletronics", w * fv("pop.use.electronics")]]);
  const SIZED = ["clothing_factory", "fabric_factory", "slaughterhouse", "animal_farm", "food_factory", "distillery"];     // sized to the citizens' need, in chain order
  const SKIP = new Set(["production_vehicle"]);                         // what its amounts mean is missing data (industry.recipes)
  const FROM_OUTSIDE = new Set(["usagewater", "waste", "waste_mixed", "waste_plastic", "waste_steel", "waste_gravel"]);    // pipes, garbage collection and what separation pulls out of it
  const BUILDING_MATERIALS = new Set(["gravel_processing", "cement_plant_v3", "concrete_plant_v2", "brick_factory_v2", "panels_factory_v3", "asphalt_plant"]);   // realistic mode off; no quarry yet
  const IMPORTED = new Set(["gravel"]);                                 // decision 23
  const demand = new Map(need), add = (r, v) => demand.set(r, (demand.get(r) || 0) + v);
  for (const [ref, n] of plan) if (!SIZED.includes(ref) && !SKIP.has(ref) && !BUILDING_MATERIALS.has(ref) && ref !== "field_big") for (const [r] of tags(ref, "$CONSUMPTION")) add(r, use(ref, r) * n);
  for (const ref of SIZED) {
    const [res] = tags(ref, "$PRODUCTION")[0], frac = (demand.get(res) || 0) / (out(ref, res) * plan.get(ref));
    for (const [r] of tags(ref, "$CONSUMPTION")) add(r, use(ref, r) * plan.get(ref) * frac);
  }
  const supply = new Map();
  for (const [ref, n] of plan) if (!SKIP.has(ref)) for (const [r] of tags(ref, "$PRODUCTION")) supply.set(r, (supply.get(r) || 0) + out(ref, r) * n);
  supply.set("plants", plan.get("field_big") * fv("farm.yield_noseasons") * fv("farm.field_sizes", "big") / fv("farm.xls_constants", "growth_days"));
  const PART_TIME = new Map([["rawiron", use("iron_processing", "rawiron")]]);   // decision 26: all ore is processed; the last plant may run part-time
  const bad = [...demand].filter(([r, v]) => v > 1e-9 && !FROM_OUTSIDE.has(r) && !IMPORTED.has(r) && (supply.get(r) || 0) < v - (PART_TIME.get(r) || 0) - 1e-6).map(([r, v]) => `${r}: need ${v.toFixed(2)}, make ${(supply.get(r) || 0).toFixed(2)}`);
  assert.deepEqual(bad, []);
});

test("numbers: residents and jobs of the plan agree with the game files", () => {
  const md = D.districts.find(d => d.id === "microdistrict"), plan = md.instances.filter(i => !i.reserve).length;
  assert.equal(md.buildings.reduce((t, b) => t + (b.residents || 0), 0) * plan, D.summary.residents);
  let jobs = 0;
  for (const d of D.districts) for (const b of d.buildings) if (b.ref && !b.later) jobs += (b.staff || 0) * d.instances.filter(i => !i.reserve).length;   // later: drawn, in use after the plan (decision 26)
  assert.equal(jobs, D.summary.jobs_per_shift);
  // field_big (worked by machines) and the plastic and steel recycling (staffed for the city's garbage, decision 51) carry a staff_note instead
  for (const d of D.districts) for (const b of d.buildings) if (b.ref && b.staff && b.ref !== "field_big" && !b.staff_note)
    assert.equal(b.staff, workers(b.ref) + (tags(b.ref, "$PROFESORS_NEEDED")[0]?.[0] || 0), `${d.id}: ${b.name}`);
});
