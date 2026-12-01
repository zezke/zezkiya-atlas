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

/** Scale the 50k plan to `population`. p = {wellOutput, wtpBigPop, stpBigPop, stpSmallPop, waterPer100, popPerWorker, workersPerJob} */
export function scalePlan(population, districts, p) {
  const md = districts.find(d => d.id === "microdistrict");
  const mdRes = sumResidents(md);
  const planPop = mdRes * md.instances.length;
  const nMd = population > 0 ? Math.ceil(population / mdRes) : 0;
  const factor = planPop > 0 ? population / planPop : 0;
  const housed = nMd * mdRes;
  const water = housed / 100 * p.waterPer100;
  const out = [];
  for (const d of districts) {
    let groups = groupBuildings(d.buildings);
    let copies = 1;
    if (d.id === "microdistrict") copies = nMd;
    else if (ONE_OFF.has(d.id)) copies = population > 0 ? 1 : 0;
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
    const staff = groups.reduce((s, g) => s + g.count * g.staff, 0) * copies;
    out.push({ id: d.id, name: d.name, copies, groups, staff, residents: groups.reduce((s, g) => s + g.count * g.residents, 0) * copies });
  }
  const jobs = out.reduce((s, d) => s + d.staff, 0);
  const workers = housed / p.popPerWorker;
  const workersNeeded = jobs * p.workersPerJob;
  return {
    population, microdistricts: nMd, housed, planPop, factor, water, sewage: water, workers, jobs, workersNeeded,
    unemploymentPct: workers > 0 ? (workers - workersNeeded) / workers * 100 : null, districts: out,
  };
}

/** Daily use per 1,000 workers -> daily total in tonnes. */
export function perWorkersPerDay(workers, kgPer1000) {
  return workers / 1000 * kgPer1000 / 1000;
}
