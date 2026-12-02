// All maths for the atlas. Pure functions only; tested in tests/calc.test.js.
// Works as an ES module in the browser and in node:test.

/** Amount per day at full staff: config amount per worker per day x $WORKERS_NEEDED.
 *  Evidence: buildings.json meta.per_worker_check (factories vs FactoryGuide). */
export function fullStaffPerDay(ratePerWorker, workers) {
  if (typeof ratePerWorker !== "number" || typeof workers !== "number") return null;
  return round(ratePerWorker * workers, 3);
}

/** Plan-view span of a set of axis-aligned boxes {min:[x,y,z], max:[x,y,z]}. */
export function boxSpan(nodes) {
  if (!nodes || !nodes.length) return null;
  const minX = Math.min(...nodes.map(n => n.min[0])), maxX = Math.max(...nodes.map(n => n.max[0]));
  const minZ = Math.min(...nodes.map(n => n.min[2])), maxZ = Math.max(...nodes.map(n => n.max[2]));
  return { minX, maxX, minZ, maxZ, width: round(maxX - minX, 1), length: round(maxZ - minZ, 1) };
}

/** Bounds of boxes plus [x, z] points, for fitting a plan drawing. */
export function planBounds(nodes, points) {
  const xs = [], zs = [];
  for (const n of nodes || []) { xs.push(n.min[0], n.max[0]); zs.push(n.min[2], n.max[2]); }
  for (const [x, z] of points || []) { xs.push(x); zs.push(z); }
  if (!xs.length) return null;
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) };
}

/** A "nice" scale-bar length (1, 2 or 5 x 10^n metres) no longer than maxMetres. */
export function scaleBarLength(maxMetres) {
  if (!(maxMetres > 0)) return null;
  const p = Math.pow(10, Math.floor(Math.log10(maxMetres)));
  for (const m of [5, 2, 1]) if (m * p <= maxMetres) return m * p;
  return p;
}

export function round(v, digits = 2) {
  const f = Math.pow(10, digits);
  return Math.round(v * f) / f;
}

/** Is a vehicle available in a given year? $AVAILABLE from to (both inclusive). */
export function availableIn(year, from, to) {
  if (typeof from !== "number") return null;
  return year >= from && (typeof to !== "number" || year <= to);
}

/** Service capacity (visitors, patients, students, orphans) = $CITIZEN_ABLE_SERVE x $WORKERS_NEEDED.
 *  Evidence: fact check.capacity_rule (10 of 10 buildings read in game). */
export function serviceCapacity(citizenAbleServe, workers) {
  if (typeof citizenAbleServe !== "number" || typeof workers !== "number") return null;
  return citizenAbleServe * workers;
}

/** Max daily water (m3): residents x 0.045 + staff x 0.02 (facts water.citizen_home, water.worker;
 *  checked in check.water_home_rule and check.service_water). */
export function maxWaterPerDay(residents, staff, perResident, perWorker) {
  return round((residents || 0) * perResident + (staff || 0) * perWorker, 3);
}

/** Plastic recovered by separation per day (t): workers/1000 x kg per 1,000 workers x share recovered.
 *  Facts: pop.waste.plastic (kg/day per 1,000 workers), waste.separation_general_pct (plastic %). */
export function plasticFromSeparationPerDay(workers, kgPer1000Workers, recoveredPct) {
  return (workers / 1000) * kgPer1000Workers * (recoveredPct / 100) / 1000;
}

/** Days to reach a target amount at a constant daily rate. */
export function daysToTarget(target, perDay) {
  return perDay > 0 ? Math.ceil(target / perDay) : null;
}

// ---------------------------------------------------------------- scaling the plan to a population
// Rules (all shown on the overview page):
//   microdistricts   = ceil(population / residents per microdistrict)
//   wells            = ceil(water per day / output of one big well)      (decision 1, decision 13)
//   water treatment  = ceil(population / citizens one big plant serves)   (water.wtp_big_pop)
//   sewage treatment = big plants for whole 44,000s, small ones for the rest (water.stp_*_pop)
//   other districts  = each building: ceil(count in the 50k plan x population / plan population)
//   yield-sized      = food chain, chemical plants, woodcutting posts, pumpjacks, fields: ceil((city need + plant use) / yield)
//   one-off districts (centre, customs, export point, airport, transfer) = 1 copy

const ONE_OFF = new Set(["centre", "logistics", "west_export", "airport", "waste_transfer"]);

function sumResidents(d) { return d.buildings.reduce((s, b) => s + (b.residents || 0), 0); }

/** Group a district's buildings by ref: [{ref, name, count, staff, capacity, residents, role}] */
export function groupBuildings(buildings) {
  const m = new Map();
  for (const b of buildings) {
    const k = b.ref || "unknown:" + b.name;
    const g = m.get(k) || { ref: b.ref, name: b.name, role: b.role, count: 0, staff: b.staff || 0, capacity: b.capacity || 0, residents: b.residents || 0, unknown: !!b.unknown_size };
    g.count += 1;
    m.set(k, g);
  }
  return [...m.values()];
}

/** Buildings sized by a yield, worked through in the order of p.chain (users before producers):
 *  count = ceil((workers x perWorker + sum of use[ref] x buildings of ref) / yield).
 *  p.chain [{ref, yield, perWorker, use: {ref: amount per building per day}}]. Returns new districts. */
function sizeByYield(list, workers, p) {
  const total = use => list.reduce((t, d) => t + d.copies * d.groups.reduce((a, g) => a + (use?.[g.ref] || 0) * g.count, 0), 0);
  for (const c of p.chain || []) {
    if (!(c.yield > 0)) continue;
    const per = c.perWorkerBy ? Object.entries(c.perWorkerBy).reduce((t, [r, n]) => t + (total({ [r]: 1 }) > 0 ? n : 0), 0) : c.perWorker || 0;   // only for what is made here
    const count = Math.ceil((workers * per + total(c.use)) / c.yield - 1e-9);
    list = list.map(d => ({ ...d, groups: d.groups.map(g => g.ref === c.ref ? { ...g, count, rule: "yield" } : g) }));
  }
  return list;
}

/** Output per building per day: $PRODUCTION rate x $WORKERS_NEEDED; `flat` (wells, pumpjacks) is already per building. */
export function buildingYield(rate, workers, flat) {
  return flat ? rate : fullStaffPerDay(rate, workers);
}

/** Crops per big field per day, best case: t per ha per harvest x ha per field / days per harvest (decision 19). */
export function fieldYield(tPerHaHarvest, haPerField, growthDays) {
  return tPerHaHarvest * haPerField / growthDays;
}

/** A corrected yield if it is a positive number, otherwise the sourced default. */
export function pickYield(corrected, fallback) {
  return typeof corrected === "number" && isFinite(corrected) && corrected > 0 ? corrected : fallback;
}

// Support buildings stand on every site that is in use; they do not decide how many sites are needed.
const SUPPORT = new Set(["eletric_transformator", "eletric_switch_high_big", "eletric_substation", "water_substation", "sewage_substation", "busstop"]);
const perSite = (d, ref) => SUPPORT.has(ref) || ((d.id === "water" || d.id === "sewage") && !/well|treatment/.test(ref || ""));

/** How many sites of a district are in use: the second one when some building is needed more often than one site holds. */
export function sitesNeeded(d, scaled) {
  if (!scaled.copies) return 0;
  const one = new Map(groupBuildings(d.buildings).map(g => [g.ref || g.name, g.count]));
  const most = Math.max(1, ...scaled.groups.filter(g => !perSite(d, g.ref)).map(g => Math.ceil(g.count / one.get(g.ref || g.name))));
  return Math.min(d.instances.length, most);
}

/** For each site of a district, which of its buildings are needed (true) at the scaled counts: first come, first used. */
export function neededBuildings(d, scaled) {
  if (d.id === "microdistrict") return d.instances.map((_, i) => d.buildings.map(() => i < scaled.copies));
  const left = new Map(scaled.groups.map(g => [g.ref || g.name, g.count]));
  return d.instances.map((_, i) => d.buildings.map(b => {
    if (i >= scaled.drawn) return false;
    if (perSite(d, b.ref)) return true;
    const k = b.ref || b.name, n = left.get(k) || 0;
    left.set(k, n - 1);
    return n > 0;
  }));
}

// ---------------------------------------------------------------- jobs follow the workers (both towns, see the rules on the overview)
// Main town, in this order (docs/my-game.md: food first, building materials last; the rest is Claude's design).
const JOB_ORDER = [["food", "food_factory"], ["food", "animal_farm"], ["food", "slaughterhouse"], ["food", "distillery"], ["centre", "secretpolice"],
  ["waste", "waste_generalseparation"], ["waste", "incinerator_big"], ["light", "fabric_factory"], ["light", "clothing_factory"], ["materials", "woodcutting_post"], ["oil", "chemical_plant"],
  ["centre", "university_technical"], ["centre", "university_medical"], ["centre", "university_soviet_v2"], ["waste", "waste_plasticrecycling"], ["waste", "waste_steelrecycling"],
  ["oil", "oil_rafinery_v2"], ["oil", "plastics_factory"], ["light", "eletronic_components_factory"], ["light", "eletronic_factory"], ["light", "production_vehicle"],
  ["airport", "control_tower"], ["centre", "cardealer"],
  // building materials last: not needed with realistic mode off (woodcutting above feeds the chemical plants)
  ["materials", "brick_factory_v2"], ["materials", "sawmill"], ["materials", "gravel_processing"], ["materials", "cement_plant_v3"], ["materials", "concrete_plant_v2"],
  ["materials", "asphalt_plant"], ["materials", "panels_factory_v3"]];
const FOLLOWS_USE = new Set(["chemical_plant", "woodcutting_post"]);      // staffed, and sized by what other plants use
const STEEL = "steel_mill_v2", EAST_EXTRA = ["iron_mine", "coal_mine"];   // extra mines: ore for export

/** Keep buildings only as far as each town has workers for them: unemployment stays at or above p.minUnemployment (5%).
 *  caps = the sized list; towns = {main: {workers, jobs}, east: ...} with the microdistricts' own jobs. */
function balanceJobs(caps, workers, towns, districts, p) {
  const limit = t => towns[t].workers * (1 - (p.minUnemployment ?? 5) / 100);
  const flexible = new Set([...JOB_ORDER.map(x => x.join("|"))]);
  const state = new Map([...flexible].map(k => [k, 0]));
  const followers = (p.chain || []).filter(c => c.use);
  const follows = new Set(followers.map(c => c.ref));
  const build = heavy => {
    const l = caps.map(d => ({ ...d, groups: d.groups.map(g => {
      if (d.id === "heavy") return { ...g, count: heavy ? heavy(g) : 0 };
      const k = d.id + "|" + g.ref;
      return state.has(k) ? { ...g, count: state.get(k) } : g;
    }) }));
    return sizeByYield(l, workers, { chain: followers.filter(c => !FOLLOWS_USE.has(c.ref) || state.get(`${c.ref === "chemical_plant" ? "oil" : "materials"}|${c.ref}`) > 0) });
  };
  const jobs = (l, east) => l.filter(d => d.id !== "microdistrict" && (d.id === "heavy") === east).reduce((t, d) => t + d.copies * d.groups.reduce((a, g) => a + g.count * g.staff, 0), 0);
  const fits = () => (towns.main.jobs + jobs(build(null), false)) * p.workersPerJob <= limit("main") + 1e-6;
  for (const [did, ref] of JOB_ORDER) {
    const key = did + "|" + ref, cap = caps.find(d => d.id === did)?.groups.find(g => g.ref === ref)?.count || 0;
    const step = follows.has(ref) ? 1 : cap;        // a follower is switched on once; its count then follows the use
    for (let n = 0; n < step; n++) {
      state.set(key, state.get(key) + 1);
      if (!fits()) { state.set(key, state.get(key) - 1); break; }
    }
  }
  // East town: whole steel lines (a steel mill with its share of the plan's mines and plants), then extra ore mines for export.
  const hd = districts.find(d => d.id === "heavy"), plan = new Map(groupBuildings(hd.buildings).map(g => [g.ref, g.count]));
  const per = plan.get(STEEL), sites = hd.instances.length;
  let best = null;
  for (let level = per * sites; level >= 0 && !best; level--) {
    const extra = new Map(EAST_EXTRA.map(r => [r, 0]));
    const count = g => { const base = level ? Math.ceil(plan.get(g.ref) * level / per) : 0; return extra.has(g.ref) ? Math.min(plan.get(g.ref) * sites, base + extra.get(g.ref)) : base; };
    const ok = () => (towns.east.jobs + jobs(build(count), true)) * p.workersPerJob <= limit("east") + 1e-6;
    if (!ok()) continue;
    for (let site = 1; site <= sites; site++) for (const r of EAST_EXTRA) for (;;) {      // fill one site before opening the next
      const before = count({ ref: r });
      if (before >= plan.get(r) * site) break;
      extra.set(r, extra.get(r) + 1);
      if (count({ ref: r }) === before || !ok()) { extra.set(r, extra.get(r) - 1); break; }
    }
    best = { level, extra: new Map(extra) };
  }
  const any = best && (best.level || [...best.extra.values()].some(n => n));
  const heavyCount = g => {
    if (!any) return 0;
    const base = best.level ? Math.ceil(plan.get(g.ref) * best.level / per) : 0;
    if (best.extra.has(g.ref)) return Math.min(plan.get(g.ref) * sites, base + best.extra.get(g.ref));
    return base || (g.staff ? 0 : 1);                  // an ore-only start still has its station, stop and substations
  };
  const done = build(heavyCount).map(d => {
    const staffed = d.groups.some(g => g.staff > 0), used = d.groups.some(g => g.staff > 0 && g.count > 0);
    const closed = staffed && !used && d.id !== "microdistrict" && d.id !== "centre";
    return closed ? { ...d, copies: 0 } : d;
  });
  const missing = [];
  for (const d of caps) for (const g of d.groups) {
    const got = done.find(x => x.id === d.id).groups.find(x => x.ref === g.ref && x.name === g.name)?.count ?? 0;
    if (follows.has(g.ref) && state.get(d.id + "|" + g.ref) > 0) continue;       // switched on: fewer only because less is used
    if (g.staff > 0 && d.id !== "microdistrict" && d.id !== "heavy" && got < g.count) missing.push({ district: d.name, name: g.name, ref: g.ref, count: g.count - got });
  }
  const tj = { main: towns.main.jobs + jobs(done, false), east: towns.east.jobs + jobs(done, true) };
  return { list: done, missing, towns: Object.fromEntries(Object.entries(towns).map(([t, v]) => [t, { workers: v.workers, jobs: tj[t],
    unemploymentPct: v.workers > 0 ? (v.workers - tj[t] * p.workersPerJob) / v.workers * 100 : null }])) };
}

/** Scale the 50k plan to `population`. p = {wellOutput, wtpBigPop, stpBigPop, stpSmallPop, waterPer100, popPerWorker, workersPerJob} */
export function scalePlan(population, districts, p) {
  const md = districts.find(d => d.id === "microdistrict");
  const mdRes = sumResidents(md);
  const planPop = mdRes * md.instances.filter(i => !i.reserve).length;      // reserve copies are room to grow beyond the plan
  const nMd = population > 0 ? Math.ceil(population / mdRes) : 0;
  const factor = planPop > 0 ? population / planPop : 0;
  const housed = nMd * mdRes;
  const water = housed / 100 * p.waterPer100;
  const workersHoused = housed / p.popPerWorker;
  const list = [];
  for (const d of districts) {
    let groups = groupBuildings(d.buildings);
    let copies = 1;
    if (d.id === "microdistrict") copies = nMd;
    else if (ONE_OFF.has(d.id)) {
      copies = population > 0 ? 1 : 0;
      groups = groups.map(g => g.role === "secret_police" ? { ...g, count: Math.ceil(g.count * factor), rule: "proportional" } : g);
    }
    else if (d.id === "water") {
      groups = groups.map(g => g.ref === "water_well_big" ? { ...g, count: Math.ceil(water / p.wellOutput), rule: "wells" }
        : g.ref === "water_treatment_big" ? { ...g, count: Math.ceil(housed / p.wtpBigPop), rule: "wtp" } : g);
    } else if (d.id === "sewage") {
      const big = Math.floor(housed / p.stpBigPop), rest = housed - big * p.stpBigPop;
      let small = rest > 0 ? Math.ceil(rest / p.stpSmallPop) : 0, bigN = big;
      if (small > 1) { bigN += 1; small = 0; }
      groups = groups.map(g => g.ref === "sewage_treatment_big" ? { ...g, count: bigN, rule: "stp" }
        : g.ref === "sewage_treatment_small" ? { ...g, count: small, rule: "stp" } : g);
    } else {
      groups = groups.map(g => ({ ...g, count: population > 0 ? Math.ceil(g.count * factor) : 0, rule: "proportional" }));
    }
    if (population <= 0) copies = 0;
    list.push({ id: d.id, name: d.name, copies, groups });
  }
  const mdStaff = md.buildings.reduce((t, b) => t + (b.staff || 0), 0);
  const inTown = t => md.instances.slice(0, nMd).filter(i => (i.town || "main") === t).length;
  const towns = Object.fromEntries(["main", "east"].map(t => [t, { workers: inTown(t) * mdRes / p.popPerWorker, jobs: inTown(t) * mdStaff }]));
  const balanced = balanceJobs(sizeByYield(list, workersHoused, p), workersHoused, towns, districts, p);
  const sum = (d, k) => d.groups.reduce((t, g) => t + g.count * g[k], 0) * d.copies;
  const out = balanced.list.map(x => {
    const d = districts.find(y => y.id === x.id), drawn = d.id === "microdistrict" ? x.copies : sitesNeeded(d, x);
    // water and sewage: pumps, towers, outlets and the like come once per site
    const groups = drawn > 1 && (d.id === "water" || d.id === "sewage") ? x.groups.map(g => g.rule ? g : { ...g, count: g.count * drawn }) : x.groups;
    return { ...x, groups, drawn };
  }).map(d => ({ ...d, staff: sum(d, "staff"), residents: sum(d, "residents") }));
  const jobs = out.reduce((s, d) => s + d.staff, 0);
  const workers = housed / p.popPerWorker;
  const workersNeeded = jobs * p.workersPerJob;
  return {
    population, microdistricts: nMd, housed, planPop, factor, water, sewage: water, workers, jobs, workersNeeded,
    unemploymentPct: workers > 0 ? (workers - workersNeeded) / workers * 100 : null, districts: out, towns: balanced.towns, missing: balanced.missing,
  };
}

/** Daily use per 1,000 workers -> daily total in tonnes. */
export function perWorkersPerDay(workers, kgPer1000) {
  return workers / 1000 * kgPer1000 / 1000;
}

// ---------------------------------------------------------------- food chain
/** Daily food, meat, alcohol and clothes for `workers`, and the crops behind them.
 *  use = {food, meat, alcohol, clothes} kg/day per 1,000 workers (pop.use.*);
 *  r = game-file recipes per day at full staff {food_factory, slaughterhouse, livestock_farm, distillery, fabric_factory, clothing_factory, field_big}
 *  each {output, inputs}. Mirrors food_chain() in tools/design_districts.py. */
export function foodChain(workers, use, r) {
  const t = kg => workers / 1000 * kg / 1000;
  const food = t(use.food), meat = t(use.meat), alcohol = t(use.alcohol), clothes = t(use.clothes);
  const livestock = meat / r.slaughterhouse.output * r.slaughterhouse.inputs.Livestock;
  const fabric = clothes / r.clothing_factory.output * r.clothing_factory.inputs.Fabric;
  const crops = {
    food: food / r.food_factory.output * r.food_factory.inputs.Crops,
    meat: livestock / r.livestock_farm.output * r.livestock_farm.inputs.Crops,
    alcohol: alcohol / r.distillery.output * r.distillery.inputs.Crops,
    clothes: fabric / r.fabric_factory.output * r.fabric_factory.inputs.Crops,
  };
  const total = crops.food + crops.meat + crops.alcohol + crops.clothes;
  return { food, meat, alcohol, clothes, livestock, fabric, crops, cropsTotal: total, fieldsFactoryGuide: Math.ceil(total / r.field_big.output) };
}

// ---------------------------------------------------------------- transit
/** Length of a polyline [[x, y], ...] in metres. */
export function polylineLength(pts) {
  let s = 0;
  for (let i = 1; i < pts.length; i++) s += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return s;
}

/** Minimum vehicles on a line: N = 3600 x D / (S x i); D circuit km, S km/h, i interval in s (transit.vehicles_formula). */
export function lineVehicles(circuitKm, speedKmh, intervalS) {
  if (!(circuitKm > 0 && speedKmh > 0 && intervalS > 0)) return null;
  return Math.ceil(3600 * circuitKm / (speedKmh * intervalS));
}

/** Pick a bus for a line: available in `year`, capacity closest to jobs / 3.5 (transit.capacity_fraction: 1/3 to 1/4 of the jobs).
 *  buses: [{id, name, capacity, speed, from, to}] */
export function pickBus(buses, year, jobs) {
  const ok = buses.filter(b => availableIn(year, b.from, b.to) && b.capacity > 0);
  if (!ok.length) return null;
  const target = jobs / 3.5;
  return ok.reduce((best, b) => Math.abs(b.capacity - target) < Math.abs(best.capacity - target) ? b : best);
}

// ---------------------------------------------------------------- zoomable drawings and labels
/** Smallest box [x, y, w, h] with height/width = aspect that contains `box`, same centre. */
export function fitBox([x, y, w, h], aspect) {
  const nw = Math.max(w, h / aspect), nh = nw * aspect;
  return [x + w / 2 - nw / 2, y + h / 2 - nh / 2, nw, nh];
}

/** Zoom a view box by `factor` (<1 = in) keeping (cx, cy) in place; width stays in [minW, maxW], the box inside bounds. */
export function zoomBox([x, y, w, h], factor, cx, cy, [bx, by, bw, bh], minW, maxW) {
  const nw = Math.max(minW, Math.min(maxW, w * factor)), f = nw / w, nh = h * f;
  const keep = (p, n, b0, bn) => n >= bn ? b0 + (bn - n) / 2 : Math.max(b0, Math.min(b0 + bn - n, p));
  return [keep(cx - (cx - x) * f, nw, bx, bw), keep(cy - (cy - y) * f, nh, by, bh), nw, nh];
}

const LABEL_CHAR = 0.58;              // average letter width / font size (system sans)
export const LABEL_LINE = 1.15;       // line height / font size

/** Do two boxes {x, y, w, h} overlap? */
export function boxesHit(a, b) { return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h; }

/** Box of one line of text whose baseline starts at (x, y). */
export function textBox(text, x, y, fs) { return { x, y: y - fs, w: text.length * fs * LABEL_CHAR, h: fs * 1.25 }; }

/** Keep entries whose box touches neither a reserved box nor an entry kept before it. */
export function dropOverlaps(list, reserved = []) {
  const kept = [];
  for (const e of list) if (![...reserved, ...kept.map(k => k.box)].some(o => boxesHit(e.box, o))) kept.push(e);
  return kept;
}

/** Wrap text into lines that fit maxW x maxH at font size fs, or null. */
export function wrapText(text, maxW, maxH, fs) {
  const lines = [];
  for (const word of String(text).trim().split(/\s+/)) {
    if (word.length * fs * LABEL_CHAR > maxW) return null;
    const last = lines.length - 1;
    if (last >= 0 && (lines[last].length + 1 + word.length) * fs * LABEL_CHAR <= maxW) lines[last] += " " + word;
    else lines.push(word);
  }
  const kept = lines.filter(t => t !== "-");            // a dash alone on a line ("Flats - brick") is dropped
  return kept.length && kept.length * fs * LABEL_LINE <= maxH ? kept : null;
}

/** Place a label on each box [{x, y, w, h, text, code}] seen in `view` at `upp` metres per pixel.
 *  Order: full name inside (across, then upright); code inside; then beside the box, where it may not touch another
 *  box or label: the full name when zoomed in (upp <= 0.5), otherwise the code (further out: with `lead`, the point its leader line goes to). A box with no room gets none at this zoom. */
export function placeLabels(items, view, upp, reserved = []) {
  const [vx, vy, vw, vh] = view, out = [], taken = [...reserved], rest = [], pad = 2 * upp;
  const clear = (l, w, h) => !reserved.some(o => boxesHit({ x: l.x - w / 2, y: l.y - h / 2, w, h }, o));
  const put = (l, w, h) => { out.push(l); taken.push({ x: l.x - w / 2, y: l.y - h / 2, w, h }); };
  const size = (lines, fs) => [Math.max(...lines.map(t => t.length)) * fs * LABEL_CHAR, lines.length * fs * LABEL_LINE];
  const seen = items.map((b, i) => {
    const x = Math.max(b.x, vx), y = Math.max(b.y, vy);
    return { i, b, x, y, w: Math.min(b.x + b.w, vx + vw) - x, h: Math.min(b.y + b.h, vy + vh) - y };
  }).filter(s => s.w > 0 && s.h > 0);
  for (const s of seen) {
    const inside = text => {
      for (const p of [11, 9.5, 8.5]) {
        const fs = p * upp, W = s.w - 2 * pad, H = s.h - 2 * pad;
        const across = wrapText(text, W, H, fs);
        if (across) { const l = { i: s.i, lines: across, x: s.x + s.w / 2, y: s.y + s.h / 2, fs, rot: false }, z = size(across, fs); if (clear(l, ...z)) { put(l, ...z); return true; } }
        const up = s.h > s.w && wrapText(text, H, W, fs);
        if (up) { const [a, b] = size(up, fs), l = { i: s.i, lines: up, x: s.x + s.w / 2, y: s.y + s.h / 2, fs, rot: true }; if (clear(l, b, a)) { put(l, b, a); return true; } }
      }
      return false;
    };
    if (!inside(s.b.text) && !(s.b.code && inside(s.b.code))) rest.push(s);
  }
  for (const s of rest) {
    const { b } = s, fs = 8.5 * upp, cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    const texts = [...(upp <= 0.5 ? [b.text] : []), ...(b.code ? [b.code] : [])];
    beside: for (const t of texts) for (const lines of [[t], wrapText(t, 14 * fs * LABEL_CHAR, 1e9, fs)]) for (const far of [0, 1, 2]) {
      if (!lines) continue;
      const [w, h] = size(lines, fs), dx = b.w / 2 + w / 2 + pad + far * h, dy = b.h / 2 + h / 2 + pad + far * h;
      for (const [x, y] of [[cx + dx, cy], [cx - dx, cy], [cx, cy + dy], [cx, cy - dy], [cx + dx, cy + dy], [cx - dx, cy + dy], [cx + dx, cy - dy], [cx - dx, cy - dy],
        [cx + dx, cy + dy / 2], [cx + dx, cy - dy / 2], [cx - dx, cy + dy / 2], [cx - dx, cy - dy / 2], [cx + dx / 2, cy + dy], [cx - dx / 2, cy + dy], [cx + dx / 2, cy - dy], [cx - dx / 2, cy - dy]]) {
        const box = { x: x - w / 2, y: y - h / 2, w, h };
        if (box.x < vx || box.y < vy || box.x + w > vx + vw || box.y + h > vy + vh) continue;
        if (items.some(o => boxesHit(box, o)) || taken.some(o => boxesHit(box, o))) continue;
        put({ i: s.i, lines, x, y, fs, rot: false, ...(far ? { lead: [cx, cy] } : {}) }, w, h);
        break beside;
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------- vehicles
/** Goods vehicles a building loads or unloads, from its $STORAGE* tags: [{transport, brings, collects}]. Fuel tanks, residents and passengers are left out. */
export function cargoOf(tags) {
  const m = new Map();
  for (const [tag, lists] of Object.entries(tags)) {
    if (!tag.startsWith("$STORAGE") || tag === "$STORAGE_FUEL") continue;
    const brings = tag.includes("IMPORT") || tag.includes("DEMAND"), collects = tag.includes("EXPORT");   // a plain $STORAGE gives no direction
    for (const a of lists) if (a && a[0] && a[0] !== "RESOURCE_TRANSPORT_PASSANGER") {
      const c = m.get(a[0]) || { transport: a[0], brings: false, collects: false };
      m.set(a[0], { transport: a[0], brings: c.brings || brings, collects: c.collects || collects });
    }
  }
  return [...m.values()];
}

/** Vehicles of a kind {skill} or {type, transport, prefix} that can be bought in `year`, names without repeats. */
export function modelsOf(kind, vehicles, year) {
  const first = t => t?.[0]?.[0];
  return [...new Set(vehicles.filter(v => {
    const t = v.tags, av = t["$AVAILABLE"]?.[0];
    if (!av || !availableIn(year, av[0], av[1])) return false;
    if (kind.skill) return kind.skill in t;
    if (first(t["$TYPE"]) !== kind.type || (first(t["$RESOURCE_TRANSPORT_TYPE"]) ?? null) !== kind.transport) return false;
    return !kind.prefix || v.id.startsWith(kind.prefix);
  }).map(v => (v.name || v.id).replace(/["\r\n]/g, "").trim()))].sort();
}

/** What to add to a building and what calls there. roles = vehicle_roles.json, b = record from buildings.json. */
export function vehiclesFor(b, roles) {
  const type = b.types.find(t => roles.stationed[t]);
  const st = type ? roles.stationed[type] : null;
  const slots = b.tags["$WORKING_VEHICLES_NEEDED"]?.[0]?.[0] ?? null;
  const kindOf = t => Object.keys(roles.kinds).find(k => roles.kinds[k].type === "VEHICLETYPE_ROAD" && !roles.kinds[k].prefix && roles.kinds[k].transport === t);
  const trash = Object.keys(b.tags).some(t => t.startsWith("$STORAGE_TRASH") || t.includes("TRASH"));
  const reachable = b.vehicle_stations > 0 && !("$VEHICLE_PASSANGER_ONLY" in b.tags);      // no vehicle stop, or passengers only: no trucks
  const calls = (!reachable || b.types.some(t => t.startsWith("TYPE_DISTRIBUTION_OFFICE")) ? [] : cargoOf(b.tags)).map(c => ({ ...c, kind: c.transport === "RESOURCE_TRANSPORT_WASTE" && trash && b.types.includes("TYPE_TRASH_CONTAINER") ? (Object.keys(b.tags).some(t => t.startsWith("$STORAGE_TRASH_BIG")) ? "garbage_big" : "garbage_small") : kindOf(c.transport) })).filter(c => c.kind);
  return { add: st && !st.on_line ? { ...st, slots } : null, line: st?.on_line ? st.kinds : roles.lines[b.id] || [], lineNote: st?.on_line ? st.note : null,
    calls, depot: b.types.map(t => roles.depot[t]).find(Boolean) || null };
}

// ---------------------------------------------------------------- electricity
/** Known electricity use (MW, full use) of the scaled plan; mw = districts.json power_mw. Also counts buildings without a value. */
export function powerLoad(scaled, mw, districts) {
  let total = 0, unknown = 0;
  for (const x of scaled.districts) {
    const need = neededBuildings(districts.find(d => d.id === x.id), x), d = districts.find(y => y.id === x.id);
    need.forEach(row => row.forEach((on, i) => { if (!on || !d.buildings[i].ref) return; const v = mw[d.buildings[i].ref]; if (v?.mw != null) total += v.mw; else if (d.buildings[i].staff) unknown += 1; }));
  }
  return { total, unknown };
}

/** MWh a day = MW x seconds in a day (60: fact elec.mwh_60). */
export function mwhPerDay(mw, daySeconds) { return mw * daySeconds; }
