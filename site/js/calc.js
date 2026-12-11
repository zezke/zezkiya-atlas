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

/** On sale when the game starts in `year`: a model whose first year is the start year is not yet on sale then (in-game reading
 *  2026-12-07: the 060 DA diesel, 1970-1976, is not in the 1970 list; ingame.loco_list). Its last year is kept as in availableIn. */
export function onSaleAtStart(year, from, to) {
  const a = availableIn(year, from, to);
  return a === null ? null : a && from < year;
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

/** General separation plants for a population: one per `peoplePerPlant` people, rounded up.
 *  Fact: sirius.separation_region (one plant for 30-35 thousand people; the lower end is used). */
export function separationsNeeded(population, peoplePerPlant) {
  return population > 0 ? Math.ceil(population / peoplePerPlant - 1e-9) : 0;
}

/** Workers a recycling plant needs for the city's garbage, at least 1:
 *  (workers/1000 x kg per 1,000 workers x share recovered by separation / 1000) / t one worker processes a day.
 *  Facts: pop.waste.plastic or pop.waste.metal, waste.separation_general_pct; game file $CONSUMPTION per worker;
 *  sirius.recycling_staff (often 1 worker is enough). Factory scrap is not counted (not in docs/). */
export function recyclingWorkers(workers, kgPer1000Workers, recoveredPct, tPerWorker) {
  return Math.max(1, Math.ceil(plasticFromSeparationPerDay(workers, kgPer1000Workers, recoveredPct) / tPerWorker - 1e-9));
}

/** Citizens a treatment plant serves at our water use. The guide's figure assumes its own use per citizen:
 *  served = guide citizens × guide m³ per citizen ÷ our m³ per citizen (decision 52). */
export function servedAt(guideCitizens, guideM3PerCitizen, m3PerCitizen) {
  return m3PerCitizen > 0 ? guideCitizens * guideM3PerCitizen / m3PerCitizen : 0;
}

/** Days to reach a target amount at a constant daily rate. */
export function daysToTarget(target, perDay) {
  return perDay > 0 ? Math.ceil(target / perDay) : null;
}

// ---------------------------------------------------------------- scaling the plan to a population
// Rules (all shown on the overview page):
//   microdistricts   = ceil(population / residents per microdistrict)
//   wells            = ceil(water per day / output of one big well)      (decision 52, decision 13)
//   water treatment  = ceil(population / citizens one big plant serves)   (water.wtp_big_pop, rescaled: servedAt)
//   sewage treatment = big plants for whole multiples, small ones for the rest (water.stp_*_pop, rescaled: servedAt)
//   other districts  = each building: ceil(count in the 50k plan x population / plan population)
//   yield-sized      = food chain, chemical plants, woodcutting posts, pumpjacks, fields: ceil((city need + plant use) / yield)
//   one-off districts (centre, customs, export point, airport, transfer) = 1 copy

const ONE_OFF = new Set(["centre", "logistics", "west_export", "airport", "waste_transfer", "supply", "east_services"]);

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
const SUPPORT = new Set(["eletric_transformator", "eletric_switch_high_big", "eletric_substation", "water_substation", "sewage_substation", "busstop", "storage_rumble_big"]);   // + the aggregate storages of each mine and plant layout (decision 36)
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
    if (b.sites && !b.sites.includes(d.instances[i].id)) return false;      // a building only some sites have (e.g. the east town's dump with claw)
    if (perSite(d, b.ref)) return true;
    const k = b.ref || b.name, n = left.get(k) || 0;
    left.set(k, n - 1);
    return n > 0;
  }));
}

// ---------------------------------------------------------------- jobs follow the workers (both towns, see the rules on the overview)
// Main town, in this order (docs/my-game.md: food first, building materials last; the rest is Claude's design).
// Universities right after food (2026-12-03, "try to put the universities earlier"): research needs them, and secret police,
// distribution offices, chemicals, the refinery and the steel mill need research first. Party HQ first (distribution offices,
// needed from the start, and secret police; decision 31), then technical (chemistry from microdistrict 4 on), then medical.
const JOB_ORDER = [["food", "food_factory"], ["food", "animal_farm"], ["food", "slaughterhouse"], ["food", "distillery"],
  ["centre", "university_soviet_v2"], ["centre", "university_technical"], ["centre", "university_medical"], ["centre", "secretpolice"],
  ["waste", "waste_generalseparation"], ["waste", "incinerator_big"], ["light", "fabric_factory"], ["light", "clothing_factory"], ["materials", "woodcutting_post"], ["oil", "chemical_plant"],
  ["waste", "waste_plasticrecycling"], ["waste", "waste_steelrecycling"], ["waste", "waste_gravelrecycling"],
  ["oil", "oil_rafinery_v2"], ["oil", "plastics_factory"], ["light", "eletronic_components_factory"], ["light", "eletronic_factory"], ["light", "production_vehicle"],
  ["airport", "control_tower"], ["centre", "cardealer"],
  // building materials last: not needed with realistic mode off (woodcutting above feeds the chemical plants)
  ["materials", "brick_factory_v2"], ["materials", "sawmill"], ["materials", "gravel_processing"], ["materials", "cement_plant_v3"], ["materials", "concrete_plant_v2"],
  ["materials", "asphalt_plant"], ["materials", "panels_factory_v3"]];
const FOLLOWS_USE = new Set(["chemical_plant", "woodcutting_post", "gravel_processing"]);      // staffed, and sized by what other plants use
/** Districts whose workers live in the east town. */
export const EAST_DISTRICTS = new Set(["heavy", "coal"]);
const STEEL = "heavy|steel_mill_v2", MINE = "heavy|iron_mine", PROC = "heavy|iron_processing";
const LINE = [MINE, "coal|coal_mine", "coal|coal_processing", "heavy|powerplant_coal_v2", STEEL, "heavy|mechanical_components_factory"];   // a steel line, in chain order (components use the steel)

/** One growth step. caps = the sized list at this population; prev = the state after the previous step (or null).
 *  Nothing in prev is taken away. Main town: in order, as long as unemployment stays at or above p.minUnemployment (5%);
 *  a building that does not fit stops the list, unless unemployment would be above p.maxUnemployment (20%): then the next
 *  ones in the order may fill the gap (and are kept from then on). East town: steel lines one building at a time, in chain order (mines and processing first). */
function growStep(caps, towns, districts, p, prev, ahead = []) {
  const lo = (p.minUnemployment ?? 5) / 100, hi = (p.maxUnemployment ?? 20) / 100;
  const groupOf = new Map(caps.flatMap(d => d.groups.map(g => [d.id + "|" + g.ref, g])));
  const keyOf = (d, g) => d.id + "|" + (g.ref || g.name);
  const prevN = k => prev?.counts.get(k) || 0;
  const order = JOB_ORDER.map(x => x.join("|")), inOrder = new Set(order);
  const followers = (p.chain || []).filter(c => c.use && FOLLOWS_USE.has(c.ref)).map(c => ({ ...c, key: `${c.ref === "chemical_plant" ? "oil" : "materials"}|${c.ref}` }));
  const followKey = new Set(followers.map(c => c.key));
  const on = new Set(prev?.on || []);
  // fixed groups: everything that is not decided here (water, sewage, stations ...)
  const fixed = new Map();
  for (const d of caps) if (d.id !== "microdistrict" && !EAST_DISTRICTS.has(d.id)) for (const g of d.groups) if (!inOrder.has(d.id + "|" + g.ref)) fixed.set(keyOf(d, g), { n: Math.max(g.count * d.copies, prevN(keyOf(d, g))), staff: g.staff, ref: g.ref });
  // jobs the fixed buildings (water, sewage) will need before the main town's next microdistrict are kept free
  const later = new Map([...fixed].map(([k, f]) => [k, f.n]));
  for (const c of ahead) for (const d of c) for (const g of d.groups) if (later.has(keyOf(d, g))) later.set(keyOf(d, g), Math.max(later.get(keyOf(d, g)), g.count * d.copies));
  const state = new Map(order.map(k => [k, followKey.has(k) ? 0 : prevN(k)]));
  const heavy = new Map(prev?.heavy || []);
  const md = caps.find(d => d.id === "microdistrict");
  const derive = (st, look = false) => {                  // followers: what the plants built here use / yield
    const n = new Map(st);
    for (const c of followers) {
      if (!on.has(c.key)) { n.set(c.key, 0); continue; }
      let use = 0;
      for (const [ref, u] of Object.entries(c.use)) {
        for (const [k, v] of n) if (k.split("|")[1] === ref) use += u * v;
        for (const [k, f] of fixed) if (f.ref === ref) use += u * (look ? later.get(k) : f.n);
      }
      n.set(c.key, Math.max(prevN(c.key), Math.ceil(use / c.yield - 1e-9)));
    }
    return n;
  };
  const mainJobs = (look = false) => {
    let t = towns.main.jobs;
    for (const [k, f] of fixed) t += (look ? later.get(k) : f.n) * (f.staff || 0);
    for (const [k, v] of derive(state, look)) t += v * (groupOf.get(k)?.staff || 0);
    return t;
  };
  const free = (t, jobs) => t.workers > 0 ? 1 - jobs * p.workersPerJob / t.workers : 0;
  for (const key of order) {
    const cap = Math.max(groupOf.get(key)?.count || 0, prevN(key));
    let blocked = false;
    if (followKey.has(key)) {
      if (!on.has(key) && groupOf.has(key)) { on.add(key); if (free(towns.main, mainJobs(true)) < lo - 1e-9) { on.delete(key); blocked = true; } }
    } else for (let n = state.get(key); n < cap; n++) {
      state.set(key, n + 1);
      if (free(towns.main, mainJobs(true)) < lo - 1e-9) { state.set(key, n); blocked = true; break; }
    }
    if (blocked && free(towns.main, mainJobs()) <= hi) break;           // in order, no skipping, unless too many are unemployed
  }
  // East town
  const eastGroups = districts.filter(d => EAST_DISTRICTS.has(d.id)).flatMap(d => groupBuildings(d.buildings).map(g => ({ ...g, key: d.id + "|" + g.ref })));
  const plan = new Map(eastGroups.map(g => [g.key, g.count])), staffOf = new Map(eastGroups.map(g => [g.key, g.staff]));
  const per = plan.get(STEEL), sites = districts.find(d => d.id === "heavy").instances.length;
  // decision 26: all ore is processed, so the processing plants follow the mines (the plan's ratio per site)
  const withProc = m => plan.has(PROC) ? m.set(PROC, Math.min(plan.get(PROC) * sites, Math.max(m.get(PROC) || 0, Math.ceil((m.get(MINE) || 0) * plan.get(PROC) / plan.get(MINE) - 1e-9)))) : m;
  const eastJobs = m => { let t = towns.east.jobs; for (const [r, n] of m) t += n * (staffOf.get(r) || 0); return t; };
  const eastFits = m => free(towns.east, eastJobs(m)) >= lo - 1e-9;
  // Steel lines one building at a time, in chain order, site by site (decision 26): mines and processing first (iron for
  // export until the steel research is done), then coal, power, components and the steel mills. When the next building
  // does not fit, the line waits for the next microdistrict.
  const lineOrder = [...LINE.filter(r => plan.has(r)), ...[...plan.keys()].filter(r => !LINE.includes(r) && r !== PROC && staffOf.get(r) > 0)];   // processing follows the mines
  let cur = withProc(new Map([...plan.keys()].map(r => [r, heavy.get(r) || 0])));
  if (towns.east.workers > 0) {
    let waiting = false;
    // from the second site on, the mines come last (2026-12-03, "B"): the first site's spare iron feeds the new steel mills,
    // so no mine digs only for export before its site's mills are there
    for (let site = 1; site <= sites; site++) for (const r of site === 1 ? lineOrder : [...lineOrder.filter(x => x !== MINE), MINE]) for (;;) {
      if ((cur.get(r) || 0) >= plan.get(r) * site) break;
      const next = withProc(new Map(cur).set(r, (cur.get(r) || 0) + 1));
      if (waiting || !eastFits(next)) { waiting = true; break; }
      cur = next;
    }
  }
  const any = [...cur].some(([r, n]) => n > 0 && staffOf.get(r) > 0);
  for (const r of plan.keys()) if (any && !cur.get(r) && !staffOf.get(r)) cur.set(r, 1);     // an ore-only start still has its station and stop
  const all = derive(state);
  for (const [k, f] of fixed) all.set(k, f.n);
  return { counts: all, on, heavy: cur, main: mainJobs(), east: eastJobs(cur) };
}

const GROWTH = new Map();
/** Growth states per 1,000 citizens up to `population` (kept between calls with the same inputs). */
function growth(population, districts, p) {
  const key = JSON.stringify(p);
  const aheadOf = (pop, at) => {          // the sized lists up to the main town's next microdistrict
    const out = [];
    const last = districts.find(d => d.id === "microdistrict").instances.length;
    for (let q = pop + 1000; q < pop + 20000; q += 1000) {
      const x = sizedList(q, districts, p);
      if (x.towns.main.workers > at.towns.main.workers || x.nMd > last) break;
      out.push(x.caps);
    }
    return out;
  };
  let cache = GROWTH.get(key);
  if (!cache || cache.districts !== districts) { cache = { districts, states: [] }; GROWTH.clear(); GROWTH.set(key, cache); }
  const whole = Math.floor(population / 1000);
  for (let i = cache.states.length; i < whole; i++) {
    const at = sizedList((i + 1) * 1000, districts, p);
    cache.states.push(growStep(at.caps, at.towns, districts, p, cache.states[i - 1] || null, aheadOf((i + 1) * 1000, at)));
  }
  if (population % 1000 === 0 && whole) return cache.states[whole - 1];
  const at = sizedList(population, districts, p);
  return growStep(at.caps, at.towns, districts, p, cache.states[whole - 1] || null, aheadOf(population, at));
}

function sizedList(population, districts, p) {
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
      // big plants only when the layout has no small one (decision 52: two big plants); a small one would be torn down again
      // as the town grows, and the plan never loses a building
      const hasSmall = groups.some(g => g.ref === "sewage_treatment_small");
      const big = Math.floor(housed / p.stpBigPop), rest = housed - big * p.stpBigPop;
      let small = hasSmall && rest > 0 ? Math.ceil(rest / p.stpSmallPop) : 0, bigN = hasSmall ? big : Math.ceil(housed / p.stpBigPop);
      if (small > 1) { bigN += 1; small = 0; }
      groups = groups.map(g => g.ref === "sewage_treatment_big" ? { ...g, count: bigN, rule: "stp" }
        : g.ref === "sewage_treatment_small" ? { ...g, count: small, rule: "stp" } : g);
    } else {
      groups = groups.map(g => d.id === "waste" && g.ref === "waste_generalseparation" && p.separationPeople
        ? { ...g, count: separationsNeeded(population, p.separationPeople), rule: "separation" }
        : { ...g, count: population > 0 ? Math.ceil(g.count * factor) : 0, rule: "proportional" });
    }
    if (population <= 0) copies = 0;
    list.push({ id: d.id, name: d.name, copies, groups });
  }
  const mdStaff = md.buildings.reduce((t, b) => t + (b.staff || 0), 0);
  const inTown = t => md.instances.slice(0, nMd).filter(i => (i.town || "main") === t).length;
  const towns = Object.fromEntries(["main", "east"].map(t => [t, { workers: inTown(t) * mdRes / p.popPerWorker, jobs: inTown(t) * mdStaff }]));
  return { caps: sizeByYield(list, workersHoused, p), towns, nMd, mdRes, planPop, factor, housed, water, workersHoused };
}

/** Scale the 50k plan to `population`. p = {wellOutput, wtpBigPop, stpBigPop, stpSmallPop, waterPer100, popPerWorker, workersPerJob, separationPeople} */
export function scalePlan(population, districts, p) {
  const at = sizedList(population, districts, p), { nMd, planPop, factor, housed, water, workersHoused } = at;
  const st = population > 0 ? growth(population, districts, p) : null;
  const keyOf = (d, g) => d.id + "|" + (g.ref || g.name);
  let list = at.caps.map(d => {
    if (d.id === "microdistrict" || !st) return d;
    const groups = d.groups.map(g => ({ ...g, count: EAST_DISTRICTS.has(d.id) ? st.heavy.get(d.id + "|" + g.ref) || 0 : st.counts.has(keyOf(d, g)) ? st.counts.get(keyOf(d, g)) : st.counts.get(d.id + "|" + g.ref) ?? g.count }));
    const staffed = groups.some(g => g.staff > 0), used = groups.some(g => g.staff > 0 && g.count > 0);
    return { ...d, groups, copies: staffed && !used && d.id !== "centre" ? 0 : d.copies };
  });
  list = sizeByYield(list, workersHoused, { chain: (p.chain || []).filter(c => c.use && !FOLLOWS_USE.has(c.ref)) });
  list = list.map(d => d.id === "oilfield" && !d.groups.some(g => g.ref === "oil_mine" && g.count > 0) ? { ...d, copies: 0 } : d);
  // the western export point only sells the new cars (decision 40): built with the car plant, not before
  const carPlant = list.some(d => d.id === "light" && d.copies > 0 && d.groups.some(g => g.ref === "production_vehicle" && g.count > 0));
  list = list.map(d => d.id === "west_export" && !carPlant ? { ...d, copies: 0, groups: d.groups.map(g => ({ ...g, count: 0 })) } : d);
  // the hospitals' hazardous waste needs its dump from the first microdistrict (decision 42): until separation and the incinerator
  // are needed, the waste processing site holds only the hazardous waste dump
  list = list.map(d => d.id === "waste" && !d.copies && population > 0 ? { ...d, copies: 1, groups: d.groups.map(g => ({ ...g, count: g.role === "hazard dump" || g.role === "collection" ? 1 : 0 })) } : d);
  // the dumps without workers follow the plants they serve (decision 46): the residual dump the separation, the ash dumps the incinerator
  list = list.map(d => {
    if (d.id !== "waste") return d;
    const n = ref => d.groups.filter(g => g.ref === ref).reduce((t, g) => t + g.count, 0), src = districts.find(x => x.id === "waste").buildings;
    const one = role => src.filter(b => b.role === role).length;
    // all are medium dumps (one group): the input and residual dumps first in the layout, then the ash dumps
    return { ...d, groups: d.groups.map(g => g.ref === "waste_storage_basic_big" ? { ...g, count: (n("waste_generalseparation") ? one("input dump") + one("residual dump") : 0) + (n("incinerator_big") ? one("ash dump") : 0) } : g) };
  });
  // passenger stations follow the east town and the heavy industry: two corridors per column of microdistricts, platforms per heavy site
  const heavy = list.find(d => d.id === "heavy"), heavySites = heavy ? sitesNeeded(districts.find(d => d.id === "heavy"), heavy) : 0;
  const md0 = districts.find(d => d.id === "microdistrict"), columns = new Set(md0.instances.slice(0, nMd).filter(i => i.town === "east").map(i => i.origin[0])).size;
  list = list.map(d => {
    // the east waste transfer and the east technical services (decision 49): with the first east microdistrict
    const n = d.id === "east_station" ? (heavySites ? 2 * columns : 0) : d.id === "heavy_station" || d.id === "mine_station" ? heavySites
      : (d.id === "waste_transfer" || d.id === "east_services") && d.copies ? (md0.instances.slice(0, nMd).some(i => i.town === "east") ? 1 : 0) : null;
    if (n === null) return d;
    const src = districts.find(x => x.id === d.id), one = new Map(groupBuildings(src.buildings).map(g => [g.ref, g.count]));
    const count = g => n * one.get(g.ref);
    return { ...d, copies: n ? 1 : 0, groups: d.groups.map(g => ({ ...g, count: count(g) })) };
  });
  const sum = (d, k) => d.groups.reduce((t, g) => t + g.count * g[k], 0) * d.copies;
  const out = list.map(x => {
    const d = districts.find(y => y.id === x.id), drawn = d.id === "microdistrict" ? x.copies : sitesNeeded(d, x);
    // once per site in use: bus stops, substations and the like; in water and sewage also pumps, towers and outlets
    const one = new Map(groupBuildings(d.buildings).map(g => [g.ref || g.name, g.count]));
    const groups = d.id === "microdistrict" ? x.groups : x.groups.map(g => perSite(d, g.ref) && !(g.rule && g.rule !== "proportional") ? { ...g, count: (one.get(g.ref || g.name) || 0) * drawn } : g);
    return { ...x, groups, drawn };
  }).map(d => ({ ...d, staff: sum(d, "staff"), residents: sum(d, "residents") }));
  const missing = [];
  for (const d of at.caps) for (const g of d.groups) {
    if (!(g.staff > 0) || d.id === "microdistrict" || EAST_DISTRICTS.has(d.id)) continue;
    const got = out.find(x => x.id === d.id).groups.find(x => x.ref === g.ref && x.name === g.name)?.count ?? 0;
    if (got < g.count && !(FOLLOWS_USE.has(g.ref) && st?.on.has(`${d.id}|${g.ref}`))) missing.push({ district: d.name, name: g.name, ref: g.ref, count: g.count - got });
  }
  const jobsIn = { main: 0, east: 0 };
  for (const d of out) if (d.id !== "microdistrict") jobsIn[EAST_DISTRICTS.has(d.id) ? "east" : "main"] += d.staff;
  const towns = Object.fromEntries(Object.entries(at.towns).map(([t, v]) => {
    const jobs = v.jobs + jobsIn[t];
    return [t, { workers: v.workers, jobs, unemploymentPct: v.workers > 0 ? (v.workers - jobs * p.workersPerJob) / v.workers * 100 : null }];
  }));
  const jobs = out.reduce((s, d) => s + d.staff, 0);
  const workers = housed / p.popPerWorker;
  const workersNeeded = jobs * p.workersPerJob;
  return {
    population, microdistricts: nMd, housed, planPop, factor, water, sewage: water, workers, jobs, workersNeeded,
    unemploymentPct: workers > 0 ? (workers - workersNeeded) / workers * 100 : null, districts: out, towns, missing,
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

/** Pick a bus for a line: available in `year`, capacity closest to jobs / 3.5 and, if any bus is that big, at least jobs / 4 (transit.capacity_fraction: 1/3 to 1/4 of the jobs).
 *  buses: [{id, name, capacity, speed, from, to}] */
export function pickBus(buses, year, jobs) {
  const ok = buses.filter(b => availableIn(year, b.from, b.to) && b.capacity > 0);
  if (!ok.length) return null;
  const target = jobs / 3.5, enough = ok.filter(b => b.capacity >= jobs / 4);
  return (enough.length ? enough : ok).reduce((best, b) => Math.abs(b.capacity - target) < Math.abs(best.capacity - target) ? b : best);
}

/** Road graph from trunk edges [{from, to, pts}] and nodes [{id, pt, port}] (every stop is joined to its district's port). */
export function roadGraph(edges, nodes) {
  const key = p => p[0] + "," + p[1], adj = new Map(), at = new Map();
  const join = (a, b) => {
    const d = Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);
    if (!d) return;
    for (const [x, y] of [[a, b], [b, a]]) { at.set(key(x), x); if (!adj.has(key(x))) adj.set(key(x), new Map()); adj.get(key(x)).set(key(y), d); }
  };
  const stops = nodes.map(n => n.pt);
  for (const e of edges) for (let i = 1; i < e.pts.length; i++) {
    const a = e.pts[i - 1], b = e.pts[i];
    const on = stops.filter(p => Math.min(a[0], b[0]) <= p[0] && p[0] <= Math.max(a[0], b[0]) && Math.min(a[1], b[1]) <= p[1] && p[1] <= Math.max(a[1], b[1]) && (a[0] === b[0] || a[1] === b[1]));
    const run = [a, ...on.sort((p, q) => Math.abs(p[0] - a[0]) + Math.abs(p[1] - a[1]) - Math.abs(q[0] - a[0]) - Math.abs(q[1] - a[1])), b];
    for (let k = 1; k < run.length; k++) join(run[k - 1], run[k]);
  }
  for (const n of nodes) if (n.port) join(n.pt, n.port);
  return { adj, at, key };
}

/** Shortest road distances from a point: {dist: Map key -> m, prev}. */
export function roadFrom(g, pt) {
  const s = g.key(pt), dist = new Map([[s, 0]]), prev = new Map(), open = new Set([s]);
  while (open.size) {
    let u = null;
    for (const k of open) if (u === null || dist.get(k) < dist.get(u)) u = k;
    open.delete(u);
    for (const [v, d] of g.adj.get(u) || []) if (dist.get(u) + d < (dist.get(v) ?? Infinity)) { dist.set(v, dist.get(u) + d); prev.set(v, u); open.add(v); }
  }
  return { dist, prev };
}

/** Which microdistrict works where: minimum-cost flow in jobs, cost = distance cubed (long rides weigh most).
 *  supply: jobs each microdistrict can fill; demand: jobs per workplace; dist[m][w] in metres. Returns flow[m][w]. */
export function assignJobs(supply, demand, dist) {
  const M = supply.length, W = demand.length, flow = supply.map(() => Array(W).fill(0));
  const s = [...supply], d = [...demand], cost = dist.map(r => r.map(x => (x / 1000) ** 3));
  for (let guard = 0; guard < 1000; guard++) {
    // Bellman-Ford from all microdistricts with jobs left to a workplace still short
    const dm = s.map(x => x > 1e-6 ? 0 : Infinity), dw = Array(W).fill(Infinity), pm = Array(M).fill(-1), pw = Array(W).fill(-1);
    for (let ch = true, n = 0; ch && n < M + W + 2; n++) {
      ch = false;
      for (let m = 0; m < M; m++) for (let w = 0; w < W; w++) {
        if (dm[m] + cost[m][w] < dw[w] - 1e-9) { dw[w] = dm[m] + cost[m][w]; pw[w] = m; ch = true; }
        if (flow[m][w] > 1e-6 && dw[w] - cost[m][w] < dm[m] - 1e-9) { dm[m] = dw[w] - cost[m][w]; pm[m] = w; ch = true; }
      }
    }
    let t = -1;
    for (let w = 0; w < W; w++) if (d[w] > 1e-6 && dw[w] < Infinity && (t < 0 || dw[w] < dw[t])) t = w;
    if (t < 0) break;
    const path = [];
    let w = t, m = pw[w], amount = d[t];
    for (;;) { path.push([m, w, 1]); if (pm[m] < 0) break; path.push([m, pm[m], -1]); amount = Math.min(amount, flow[m][pm[m]]); w = pm[m]; m = pw[w]; }
    amount = Math.min(amount, s[m]);
    s[m] -= amount; d[t] -= amount;
    for (const [a, b, sign] of path) flow[a][b] += sign * amount;
  }
  return flow;
}

/** Bus lines for one population. mds: [{id, pt, town, jobs}] (jobs = workers it can send ÷ workers per job); works: [{id, pt, town, jobs}].
 *  A line calls at microdistricts, farthest first, then at its workplaces. Stops share a line only while every ride stays under
 *  `detour` × its own road distance and the line serves at most `maxJobs`; workplaces under `small` jobs may join another line
 *  under the same rule. A microdistrict sending more than `maxJobs` to one workplace gets several lines. */
export function busPlan(mds, works, g, { detour = 1.2, small = 150, maxJobs = Infinity, within = () => 0, prev = [] } = {}) {
  const trees = new Map(), tree = n => { if (!trees.has(n.id)) trees.set(n.id, roadFrom(g, n.pt)); return trees.get(n.id); };
  const len = (a, b) => tree(a).dist.get(g.key(b.pt)) ?? Infinity;
  const route = (a, b) => { const { prev } = tree(a), out = []; for (let k = g.key(b.pt); k !== undefined; k = prev.get(k)) out.push(g.at.get(k)); return out.reverse(); };
  const ridesOf = (stops, ws) => {                    // metres from each microdistrict to each workplace on the line
    const seq = [...stops, ...ws], cum = [0];
    for (let i = 1; i < seq.length; i++) cum.push(cum[i - 1] + len(seq[i - 1], seq[i]));
    const inside = ws.map((w, k) => ws.slice(0, k).reduce((t, x) => t + 2 * within(x.id), 0) + within(w.id));     // through the stops of earlier workplaces and back
    return stops.flatMap((m, i) => ws.map((w, k) => ({ m, w, metres: cum[stops.length + k] - cum[i] + inside[k] })));
  };
  const ok = (stops, ws) => ridesOf(stops, ws).every(r => r.metres <= detour * (len(r.m, r.w) + within(r.w.id)) + 1);
  const lines = [];
  for (const town of new Set(works.map(w => w.town))) {
    const ms = mds.filter(m => m.town === town), ws = works.filter(w => w.town === town && w.jobs > 0);
    // riders stay where they rode the step before: each previous line first gets back its riders (as far as the microdistricts
    // and workplaces still have them), then the jobs left over are assigned anew (assignJobs)
    const sup = ms.map(m => m.jobs), dem = ws.map(w => w.jobs), fixed = ms.map(() => ws.map(() => 0));
    for (const p of prev.filter(p => p.town === town)) for (const [mid, id, j] of p.pairs || []) {      // riders per microdistrict and workplace
      const i = ms.findIndex(m => m.id === mid), k = ws.findIndex(w => w.id === id);
      if (i < 0 || k < 0) continue;
      const t = Math.min(j, sup[i], dem[k]);
      if (t > 1e-6) { fixed[i][k] += t; sup[i] -= t; dem[k] -= t; }
    }
    const rest = assignJobs(sup, dem, ms.map(m => ws.map(w => len(m, w))));
    const flow = fixed.map((row, i) => row.map((x, k) => x + rest[i][k]));
    // the previous step's lines first (prev): each takes back its own riders (fixed above), then tops up between its own stops
    // to a full line; stops left without riders drop off
    const kept = [];
    for (const p of prev.filter(p => p.town === town)) {
      const pm = p.mds.map(id => ms.findIndex(m => m.id === id)).filter(i => i >= 0), pw = p.works.map(id => ws.findIndex(w => w.id === id)).filter(k => k >= 0);
      kept.push({ p, pm, pw, jobs: 0, useM: new Set(), useW: new Set(), pairs: [] });
    }
    for (const pass of [0, 1]) for (const x of kept) {
      let room = (pass ? maxJobs : Math.min(maxJobs, x.p.jobs || 0)) - x.jobs;
      for (const k of x.pw) for (const i of x.pm) {
        const take = Math.min(flow[i][k], room);
        if (take > 1e-6) { flow[i][k] -= take; room -= take; x.jobs += take; x.useM.add(i); x.useW.add(k); x.pairs.push([ms[i].id, ws[k].id, take]); }
      }
    }
    for (const x of kept) if (x.jobs > 1e-6)     // fewer stops on the same road never makes a ride longer, so a kept line stays within the detour
      lines.push({ town, mds: x.pm.filter(i => x.useM.has(i)).map(i => ms[i]), works: x.pw.filter(k => x.useW.has(k)).map(k => ws[k]), jobs: x.jobs, name: x.p.name, stopAt: x.p.stopAt, pairs: x.pairs });
    const order = ws.map((w, k) => ({ w, k })).sort((a, b) => b.w.jobs - a.w.jobs);
    for (const { w, k } of order) {
      const from = ms.map((m, i) => ({ m, jobs: flow[i][k] })).filter(x => x.jobs >= 0.5).sort((a, b) => len(b.m, w) - len(a.m, w));
      for (const x of from) {
        const joined = w.jobs < small && lines.find(l => l.town === town && l.mds.some(m => m.id === x.m.id) && !l.works.includes(w) && l.jobs + x.jobs <= maxJobs + 1e-6 && ok(l.mds, [...l.works, w]));
        if (joined) { joined.works.push(w); joined.jobs += x.jobs; joined.pairs.push([x.m.id, w.id, x.jobs]); continue; }
        const same = lines.find(l => l.works.length === 1 && l.works[0] === w && l.jobs + x.jobs <= maxJobs + 1e-6 && ok([...l.mds, x.m], l.works));
        if (same) { if (!same.mds.includes(x.m)) same.mds.push(x.m); same.jobs += x.jobs; same.pairs.push([x.m.id, w.id, x.jobs]); }
        else for (let n = Math.max(1, Math.ceil(x.jobs / maxJobs - 1e-9)), q = n; q > 0; q--) lines.push({ town, mds: [x.m], works: [w], jobs: x.jobs / n, pairs: [[x.m.id, w.id, x.jobs / n]] });
      }
    }
  }
  return lines.map(l => {
    const seq = [...l.mds, ...l.works], pts = [];
    for (let i = 1; i < seq.length; i++) pts.push(...route(seq[i - 1], seq[i]).slice(i > 1 ? 1 : 0));
    const rides = ridesOf(l.mds, l.works);
    return { town: l.town, stops: seq.map(x => x.id), mds: l.mds.map(m => m.id), works: l.works.map(w => w.id), jobs: Math.round(l.jobs), pts, longest: Math.max(...rides.map(r => r.metres)), inside: l.works.reduce((t, w, i) => t + within(w.id) * (i < l.works.length - 1 ? 2 : 1), 0),
      pairs: l.pairs, ...(l.name ? { name: l.name, stopAt: l.stopAt } : {}) };
  });
}

/** Cargo line: wagons and trains for `tonnes` a day. Vehicles N = 60 x T x D / (S x C) (cargo.vehicles_formula), here for single wagons;
 *  a train is one locomotive and as many wagons as fit in `maxLen` metres. */
export function trainNeeds({ tonnes, circuitKm, speed, wagonCap, wagonLen, locoLen, maxLen }) {
  if (!(tonnes > 0 && circuitKm > 0 && speed > 0 && wagonCap > 0)) return null;
  const wagons = Math.ceil(60 * tonnes * circuitKm / (speed * wagonCap) - 1e-9);
  const perTrain = Math.max(1, Math.min(wagons, Math.floor((maxLen - locoLen) / wagonLen)));
  return { wagons, perTrain, trains: Math.ceil(wagons / perTrain) };
}

/** Passenger train for a line serving `jobs`: wagons so that the seats are nearest jobs / 3.5 without passing the platform (transit.capacity_fraction),
 *  several lines if a full train is less than a quarter of the jobs, and the trains that keep the interval (transit.vehicles_formula). */
export function passengerTrain({ jobs, circuitKm, speed, wagonCap, wagonLen, locoLen, platform, intervalS }) {
  if (!(jobs > 0 && circuitKm > 0)) return null;
  const fit = Math.max(1, Math.floor((platform - locoLen) / wagonLen)), lines = Math.ceil(jobs / (4 * fit * wagonCap) - 1e-9), each = jobs / lines;
  const wagons = Math.min(fit, Math.max(1, Math.round(each / 3.5 / wagonCap), Math.ceil(each / 4 / wagonCap - 1e-9)));
  return { lines, jobs: each, wagons, seats: wagons * wagonCap, trains: lineVehicles(circuitKm, speed, intervalS) };
}

/** Track of a heavy site's train line (P = networks.passenger) when the stations centred on `columns` are in use: the middle corridor
 *  westwards, round the west side, the south corridor eastwards, then down to the site's platforms. */
export function trainRoute(P, site, columns) {
  const xe = Math.max(Math.max(...columns) + P.half_column, site.x_min);
  return [[Math.max(...columns), P.y_mid], [P.x_west, P.y_mid], [P.x_west, P.y_south], [xe, P.y_south], [xe, site.tail[0][1]], ...site.tail];
}

/** Road or rail vehicles for a cargo line: N = 60 x T x D / (S x C), rounded up (cargo.vehicles_formula). T t a day, D circuit km, S km/h, C t. */
export function cargoVehicles(tonnes, circuitKm, speed, capacity) {
  if (!(tonnes > 0 && circuitKm > 0 && speed > 0 && capacity > 0)) return null;
  return Math.ceil(60 * tonnes * circuitKm / (speed * capacity) - 1e-9);
}

/** The edges of a network [{from, to}] that are needed to join the active nodes: every edge, minus those that only lead to sites
 *  not in use (leaves that are not active are pruned until none is left). A road past an empty plot to a site beyond it stays.
 *  base(id) maps an edge end to its node (e.g. "logistics~1" -> "logistics"). Returns a Set of edge indices. */
export function neededEdges(edges, active, base = x => x) {
  const live = new Set(edges.map((_, i) => i)), deg = new Map();
  const ends = e => [base(e.from), base(e.to)];
  edges.forEach(e => ends(e).forEach(n => deg.set(n, (deg.get(n) || 0) + 1)));
  for (let changed = true; changed;) {
    changed = false;
    for (const i of live) {
      const leaf = ends(edges[i]).find(n => deg.get(n) === 1 && !active.has(n));
      if (leaf === undefined) continue;
      live.delete(i); ends(edges[i]).forEach(n => deg.set(n, deg.get(n) - 1)); changed = true;
    }
  }
  return live;
}

/** Length of the shortest chain of edges [{from, to, pts}] between two nodes, in metres (null if not connected). */
export function chainLength(edges, from, to) {
  const dist = new Map([[from, 0]]), open = new Set([from]);
  while (open.size) {
    let u = null;
    for (const k of open) if (u === null || dist.get(k) < dist.get(u)) u = k;
    if (u === to) return dist.get(u);
    open.delete(u);
    for (const e of edges) for (const [a, b] of [[e.from, e.to], [e.to, e.from]]) if (a === u) {
      const d = dist.get(u) + polylineLength(e.pts);
      if (d < (dist.get(b) ?? Infinity)) { dist.set(b, d); open.add(b); }
    }
  }
  return null;
}

/** Give bus lines a logical name (workplace and number) and one of the microdistricts' two stops, in turn. `north` = extra metres from the north stop. */
export function nameLines(lines, north = 0, taken = []) {
  // lines kept from the previous step (with a name) keep it and their stops; new ones take the next free number for their workplaces
  const count = new Map(), used = new Map(), all = new Set([...taken, ...lines.filter(l => l.name).map(l => l.name)]);
  for (const name of all) { const m = /^(.*) (\d+)$/.exec(name); if (m) count.set(m[1], Math.max(count.get(m[1]) || 0, +m[2])); }
  for (const l of lines) if (l.stopAt) for (const m of l.mds) if (l.stopAt[m]) used.set(m, (used.get(m) || 0) + 1);
  return lines.map(l => {
    let name = l.name;
    if (!name) { const base = l.works.map(w => w.toUpperCase()).join("-"), n = (count.get(base) || 0) + 1; count.set(base, n); name = `${base} ${n}`; }
    const stopAt = Object.fromEntries(l.mds.map(m => {
      if (l.stopAt?.[m]) return [m, l.stopAt[m]];
      const k = used.get(m) || 0; used.set(m, k + 1); return [m, k % 2 ? "north" : "south"];
    }));
    const first = l.mds[0], extra = stopAt[first] === "north" ? north : 0;
    return { ...l, name, stopAt, longest: l.longest + extra, length: polylineLength(l.pts) + (l.inside || 0) + extra };
  });
}

/** Seconds from bus stop to bus stop at slow speed: the wait plus the ride at the bus's top speed (km/h ÷ 3.6 = m/s). */
export function rideSeconds(metres, speedKmh, waitS) { return waitS + metres / (speedKmh / 3.6); }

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
  const clear = (l, w, h) => !taken.some(o => boxesHit({ x: l.x - w / 2, y: l.y - h / 2, w, h }, o));      // labels already placed too: built buildings lie over planned ones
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
    if (!av || !onSaleAtStart(year, av[0], av[1])) return false;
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

/** What a plan adds over the previous one: per district, sites newly in use and buildings added (copies × count per building type).
 *  cur, prev = scalePlan results. Returns [{id, name, sites, groups: [{ref, name, add}]}], only districts with something new. */
export function stepDiff(cur, prev) {
  const total = (s, id) => {
    const d = s?.districts.find(x => x.id === id), m = new Map();
    if (d) for (const g of d.groups) { const k = g.ref || g.name; m.set(k, { name: g.name, n: (m.get(k)?.n || 0) + g.count * d.copies }); }
    return { m, drawn: d?.drawn || 0 };
  };
  return cur.districts.map(d => {
    const a = total(cur, d.id), b = total(prev, d.id);
    const groups = [...a.m].map(([ref, x]) => ({ ref, name: x.name, add: x.n - (b.m.get(ref)?.n || 0) })).filter(g => g.add !== 0);
    return { id: d.id, name: d.name, sites: a.drawn - b.drawn, groups };
  }).filter(d => d.sites || d.groups.length);
}

/** Research order for the plan. research: research.json rows; goals: [{research, what, at}] where `at` is the first
 *  microdistrict count that needs it (null: not in the plan yet). Each goal brings its prerequisites (every research that
 *  unlocks it, $UNLOCK_RESEARCH, recursively) first. Goals go by `at`, then by total workdays.
 *  Returns {TECHNICAL|SOVIET|MEDICAL: [{id, name, cost, for: [what], at}]} in the order to research. */
export function researchOrder(research, goals) {
  const byId = new Map(research.map(r => [r.id, r])), parents = new Map();
  for (const r of research) for (const [t, list] of Object.entries(r.tags)) if (t.startsWith("$UNLOCK_RESEARCH")) for (const [c] of list) {
    if (!parents.has(c)) parents.set(c, []);
    parents.get(c).push(r.id);
  }
  const cost = id => byId.get(id)?.tags["$COST"]?.[0]?.[0] || 0;
  const chain = (id, out = []) => { for (const p of parents.get(id) || []) chain(p, out); if (!out.includes(id)) out.push(id); return out; };
  const total = id => chain(id).reduce((t, x) => t + cost(x), 0);
  const order = [...goals].sort((a, b) => (a.at ?? Infinity) - (b.at ?? Infinity) || total(a.research) - total(b.research));
  const out = {}, seen = new Map();
  for (const g of order) for (const id of chain(g.research)) {
    if (seen.has(id)) { if (id === g.research) seen.get(id).for.push(g.what); continue; }
    const r = byId.get(id), cat = r.category[0], row = { id, name: r.name, cost: cost(id), for: id === g.research ? [g.what] : [], at: g.at, before: id === g.research ? null : g.research };
    seen.set(id, row);
    (out[cat] ||= []).push(row);
  }
  return out;
}

// ---------------------------------------------------------------- finding a site in the game (no coordinates: measure from landmarks)
/** x of the river (polyline [[x, y]...]) at height y nearest to x0, or null if the river does not pass that height. */
export function riverXAt(river, y, x0) {
  let best = null;
  for (let i = 1; i < river.length; i++) {
    const [ax, ay] = river[i - 1], [bx, by] = river[i];
    if ((y < Math.min(ay, by)) || (y > Math.max(ay, by)) || ay === by) continue;
    const x = ax + (bx - ax) * (y - ay) / (by - ay);
    if (best === null || Math.abs(x - x0) < Math.abs(best - x0)) best = x;
  }
  return best;
}
/** Where a site lies, for finding it with the in-game measurement tool. rect {x, y, w, h} in metres (north up, y grows southwards).
 *  customs [x, y]; river polyline; deposits {kind: [[x, y, r]...]}; others [{id, rect}] (other sites).
 *  Returns the north-west corner from the customs house, the river east-west at the site's middle, deposits under it and the nearest site. */
export function findSite(rect, { customs, river, deposits = {}, others = [] }) {
  const corner = { east: Math.round(rect.x - customs[0]), north: Math.round(customs[1] - rect.y) };
  const ym = rect.y + rect.h / 2, rx = river ? riverXAt(river, ym, rect.x + rect.w / 2) : null;
  const riv = rx === null ? null : rx <= rect.x ? { side: "east", m: Math.round(rect.x - rx), edge: "west" } : rx >= rect.x + rect.w ? { side: "west", m: Math.round(rx - rect.x - rect.w), edge: "east" } : { side: "across", m: 0, edge: null };
  const on = Object.entries(deposits).filter(([, list]) => list.some(([x, y, r]) => Math.max(rect.x - x, 0, x - rect.x - rect.w) ** 2 + Math.max(rect.y - y, 0, y - rect.y - rect.h) ** 2 <= r * r)).map(([k]) => k);
  let near = null;
  for (const o of others) {
    const r = o.rect, gx = Math.max(r.x - rect.x - rect.w, rect.x - r.x - r.w, 0), gy = Math.max(r.y - rect.y - rect.h, rect.y - r.y - r.h, 0), gap = Math.hypot(gx, gy);
    if (!near || gap < near.gap) near = { id: o.id, gap: Math.round(gap), side: gx >= gy ? (r.x > rect.x ? "east" : "west") : (r.y > rect.y ? "south" : "north") };
  }
  return { corner, river: riv, on, near };
}
/** The same as words: "NW corner 1,200 m north and 800 m west of the customs house; west edge 400 m east of the river; ..." */
export function findText(f, fmtM = m => `${m.toLocaleString("en-GB")} m`) {
  const ns = f.corner.north > 0 ? `${fmtM(f.corner.north)} north` : f.corner.north < 0 ? `${fmtM(-f.corner.north)} south` : "", ew = f.corner.east > 0 ? `${fmtM(f.corner.east)} east` : f.corner.east < 0 ? `${fmtM(-f.corner.east)} west` : "";
  const parts = [`north-west corner ${ns && ew ? `${ns} and ${ew}` : ns ? `${ns} (due north or south)` : ew ? `${ew} (due east or west)` : "at"} of the Somhasca customs house`];
  if (f.river) parts.push(f.river.side === "across" ? "the river runs through it" : `${f.river.edge} edge ${fmtM(f.river.m)} ${f.river.side} of the river`);
  if (f.on.length) parts.push(`on the ${f.on.join(" and ")} deposit`);
  if (f.near) parts.push(f.near.gap ? `${fmtM(f.near.gap)} from ${f.near.id} (to its ${f.near.side === "east" ? "west" : f.near.side === "west" ? "east" : f.near.side === "north" ? "south" : "north"})` : `touching ${f.near.id}`);
  return parts.join("; ");
}

/** Water or sewage switches each site needs (Water Management guide: a switch splits one pipe into three; sewage tanks join the
 *  sewer main through sewage switches). edges: the network [{from, to}], need: indices of the edges in use (neededEdges), root: the
 *  source (water) or sink (sewage), local: Map site -> its substations of that kind. At a site the main comes in and k pipes go on
 *  (mains to the sites beyond it + its own substations); one switch turns one pipe into three, so ceil((k - 1) / 2) switches. */
export function pipeSwitches(edges, need, root, local, base = x => x) {
  const adj = new Map();
  [...need].forEach(i => { const a = base(edges[i].from), b = base(edges[i].to);
    for (const [p, q] of [[a, b], [b, a]]) { if (!adj.has(p)) adj.set(p, []); adj.get(p).push(q); } });
  const out = new Map(), seen = new Set([root]), queue = [root];
  for (const s of local.keys()) if (!adj.has(s)) adj.set(s, []);
  while (queue.length) {
    const s = queue.shift(), kids = (adj.get(s) || []).filter(q => !seen.has(q));
    kids.forEach(q => { seen.add(q); queue.push(q); });
    const k = kids.length + (local.get(s) || 0);
    if (k > 1) out.set(s, Math.ceil((k - 1) / 2));
  }
  return out;
}

// ---------------------------------------------------------------- production: goods made and used a day
/** What the plan makes and uses a day. plan: [{ref, n}]; rates: ref -> {made: [[res, t]], used: [[res, t]], unknown: [res]}
 *  per building a day at full staff, bought: [res] inputs it gets from imports instead (null: left out); city: {res: t a day}
 *  the citizens use; sold: goods whose makers always run flat out (exports). Three steps, repeated until nothing moves:
 *  1. need: a factory works only as hard as its output is needed (citizens, the factories it feeds); a sold good is made
 *     flat out, and one nobody in the plan uses is not made at all (its storage fills and the factory stops). need = the share of full staff that is needed (0..1).
 *  2. want: what a user asks of one input = its need, cut to what its other inputs allow (a factory short of iron
 *     cannot burn all the coal it would at full staff, so the coal mine needs to make less).
 *  3. supply: a good not made in the plan is imported in full; one that is made is shared over its users in proportion to
 *     what each wants, and a factory runs at the share of its scarcest input (u ≤ need).
 *  Returns per good {res, made, capacity, used (what the users burn, at u), demand (what they want), balance (made − used),
 *  short (demand − what they get), imported, makers: [{ref, n, t, cap, u, need}], users: [{ref, n, t, full, want, got, u}], unknown: [ref]}. */
export function goodsBalance(plan, rates, city = {}, sold = new Set()) {
  const items = plan.filter(p => p.n > 0).map(p => ({ ...p, r: rates(p.ref) })).filter(p => p.r);
  const amt = (list, res) => (list || []).filter(x => x[0] === res).reduce((t, x) => t + x[1], 0);
  const goods = new Set(Object.keys(city));
  for (const it of items) for (const [res] of [...(it.r.made || []), ...(it.r.used || []), ...(it.r.unknown || []).map(x => [x])]) goods.add(res);
  const buys = (it, res) => (it.r.bought || []).includes(res);
  const makers = res => items.filter(it => amt(it.r.made, res) > 0), users = res => items.filter(it => amt(it.r.used, res) > 0 && !buys(it, res));
  const buyers = res => items.filter(it => amt(it.r.used, res) > 0 && buys(it, res));
  const need = new Map(items.map(it => [it, 1]));
  let ratio = new Map(), u = new Map();
  // how hard `it` can run on `res`: its need, cut by every other input that is short (from the last pass)
  const lim = (it, res) => Math.min(need.get(it), ...(it.r.used || []).filter(([r]) => r !== res && !buys(it, r)).map(([r]) => (ratio.get(r) ?? 1) * need.get(it)));
  const want = res => users(res).reduce((t, x) => t + x.n * amt(x.r.used, res) * lim(x, res), 0) + (city[res] || 0);
  for (let pass = 0; pass < 50; pass++) {
    // 1. need, from the citizens back to the raw goods (only falls, so it settles)
    for (let k = 0, moved = true; moved && k < 100; k++) {
      moved = false;
      for (const it of items) {
        const outs = (it.r.made || []).map(([res]) => res);
        if (!outs.length) continue;                                                 // makes nothing counted here (treatment plants): runs
        const level = Math.max(...outs.map(res => {
          if (sold.has(res)) return 1;
          if (!users(res).length && !(city[res] > 0)) return 0;
          const cap = makers(res).reduce((t, x) => t + x.n * amt(x.r.made, res), 0);
          return Math.min(1, want(res) / cap);
        }));
        if (level < need.get(it) - 1e-12) { need.set(it, level); moved = true; }
      }
    }
    // 2 and 3. supply, from the raw goods up
    const next = new Map();
    u = new Map();
    for (let progress = true; progress;) {
      progress = false;
      for (const it of items) if (!u.has(it) && (it.r.used || []).every(([res]) => buys(it, res) || next.has(res))) {
        u.set(it, Math.min(need.get(it), ...(it.r.used || []).map(([res]) => (buys(it, res) ? 1 : next.get(res)) * need.get(it)))); progress = true;
      }
      for (const res of goods) if (!next.has(res) && makers(res).every(it => u.has(it))) {
        const ms = makers(res), supply = ms.reduce((t, it) => t + it.n * amt(it.r.made, res) * u.get(it), 0), demand = want(res);
        next.set(res, !ms.length || demand <= 0 ? 1 : Math.min(1, supply / demand)); progress = true;
      }
    }
    for (const it of items) if (!u.has(it)) u.set(it, need.get(it));
    const settled = [...goods].every(res => Math.abs((next.get(res) ?? 1) - (ratio.get(res) ?? 1)) < 1e-9);
    ratio = next;
    if (settled) break;
  }
  return [...goods].map(res => {
    const r = ratio.get(res) ?? 1, ms = makers(res);
    const mk = ms.map(it => ({ ref: it.ref, n: it.n, cap: it.n * amt(it.r.made, res), t: it.n * amt(it.r.made, res) * u.get(it), u: u.get(it), need: need.get(it) }));
    const us = users(res).map(it => { const one = it.n * amt(it.r.used, res), w = one * lim(it, res);
      return { ref: it.ref, n: it.n, full: one * need.get(it), want: w, got: w * r, t: one * u.get(it), u: u.get(it), need: need.get(it) }; });
    if (city[res] > 0) us.push({ ref: "citizens", n: 0, full: city[res], want: city[res], got: city[res] * r, t: city[res] * r, u: r });
    const bought = buyers(res).map(it => { const one = it.n * amt(it.r.used, res);
      return { ref: it.ref, n: it.n, full: one * need.get(it), want: one * need.get(it), got: one * u.get(it), t: one * u.get(it), u: u.get(it), need: need.get(it), bought: true }; });
    const made = mk.reduce((t, x) => t + x.t, 0), used = us.reduce((t, x) => t + x.t, 0), demand = us.reduce((t, x) => t + x.want, 0), got = us.reduce((t, x) => t + x.got, 0);
    const unknown = items.filter(it => (it.r.unknown || []).includes(res)).map(it => it.ref);
    return { res, made, capacity: mk.reduce((t, x) => t + x.cap, 0), used, demand, balance: ms.length ? made - used : 0, short: demand - got,
      imported: (ms.length ? 0 : demand) + bought.reduce((t, x) => t + x.t, 0), makers: mk, users: [...us, ...bought], unknown };
  });
}
