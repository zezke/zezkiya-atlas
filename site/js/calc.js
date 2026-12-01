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
