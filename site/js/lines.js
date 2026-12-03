// Bus and train lines, and which of them call at each station (maths in calc.js).
import { roadGraph, busPlan, nameLines, pickBus, lineVehicles, rideSeconds, polylineLength, trainNeeds, cargoVehicles, passengerTrain, trainRoute, chainLength, availableIn, neededBuildings, EAST_DISTRICTS } from "./calc.js";

export const RAIL_STATIONS = { rail_station_rumble_loading_v2: "loads", rail_station_rumble_unloading_v2: "unloads", steel_mill_v2: "loads", rail_pumping_station: "loads", spaceforvehicles_big: "loads", rail_station_cargo2: "", "cwc/rail_station_passenger_big": "" };
export const isStation = ref => ref === "busstop" || ref === "chemical_plant" || ref === "cwc/BusStationLarge" || ref === "bus_endstation_big" || ref in RAIL_STATIONS;

/** The plan's parameters for scalePlan (calc.js), from the facts and the game files' buildings. */
export function planParams(F, B) {
  const fact = new Map(F.facts.map(f => [f.id, f])), v = (id, k) => (k ? fact.get(id).value[k] : fact.get(id).value);
  const band = Object.values(v("evid.unemployment_band")).filter(x => typeof x === "number");
  return {
    wellOutput: B.buildings.find(b => b.id === "water_well_big").tags["$PRODUCTION"][0][1], wtpBigPop: v("water.wtp_big_pop"), stpBigPop: v("water.stp_big_pop"), stpSmallPop: v("water.stp_small_pop"),
    waterPer100: v("water.per_100_citizens", "m3_per_day") / v("water.per_100_citizens", "citizens") * 100,
    popPerWorker: v("pop.ratio", "population") / v("pop.ratio", "workers"), workersPerJob: v("evid.workers_x3", "factor"), maxUnemployment: Math.max(...band), minUnemployment: Math.min(...band),
  };
}

export function lineMaker({ D, F, V, B }) {
  const fact = id => F.facts.find(f => f.id === id).value;
  const YEAR = fact("my.setting.year"), INTERVAL = fact("transit.interval_start").start;
  const tag = (x, k) => x.tags[k]?.[0] || [];
  const BUSES = V.vehicles.filter(x => x.id.startsWith("bus") && tag(x, "$RESOURCE_TRANSPORT_TYPE")[0] === "RESOURCE_TRANSPORT_PASSANGER")
    .map(x => ({ id: x.id, name: x.name.replace(/"/g, ""), capacity: tag(x, "$RESOURCE_CAPACITY")[0], speed: tag(x, "$MOVEMENT_SPEED")[0], from: tag(x, "$AVAILABLE")[0], to: tag(x, "$AVAILABLE")[1] }));
  const maxJobs = Math.max(...fact("transit.capacity_fraction")) * Math.max(...BUSES.filter(b => availableIn(YEAR, b.from, b.to)).map(b => b.capacity));
  const roads = roadGraph(D.networks.road, D.nodes), nodes = new Map(D.nodes.map(n => [n.id, n]));
  const md = D.districts.find(d => d.id === "microdistrict"), stops = md.buildings.filter(b => b.ref === "busstop").map(b => b.y);
  const north = Math.max(...stops) - Math.min(...stops);

  const within = id => D.districts.find(d => d.id === nodes.get(id).district).bus_m || 0;       // metres from a workplace's entry to its farthest stop

  /** mds: [{id, jobs}] in use; jobsAt: Map instance id -> jobs; prev: the previous step's lines (kept where they still fit); taken: names used before. */
  function busLines(mds, jobsAt, prev = [], taken = []) {
    const works = [...jobsAt].filter(([, j]) => j > 0).map(([id, jobs]) => ({ ...nodes.get(id), town: EAST_DISTRICTS.has(nodes.get(id).district) ? "east" : "main", jobs }));
    const keep = prev.map(l => ({ town: l.town, name: l.name, mds: l.mds, works: l.works, stopAt: l.stopAt, jobs: l.jobs, pairs: l.pairs }));
    return nameLines(busPlan(mds.map(m => ({ ...nodes.get(m.id), jobs: m.jobs })), works, roads, { maxJobs, within, prev: keep }), north, taken).map(l => {
      const was = prev.find(p => p.name === l.name)?.bus;          // keep the line's buses while they still seat a quarter of its jobs
      const bus = was && was.capacity >= l.jobs / 4 ? was : pickBus(BUSES, YEAR, l.jobs), circuit = 2 * l.length / 1000;
      return { ...l, kind: "bus", bus, circuit, n: bus && lineVehicles(circuit, bus.speed, INTERVAL), sec: bus && rideSeconds(l.longest, bus.speed, INTERVAL) };
    });
  }

  /** What the bus lines of plan s (scalePlan) serve: the microdistricts in use with the jobs their workers fill outside
   *  them, and the jobs of each workplace site (heavy industry: by train). P: popPerWorker, workersPerJob. */
  function busInputs(s, P) {
    const spare = s.housed / s.microdistricts / P.popPerWorker / P.workersPerJob - md.buildings.reduce((t, b) => t + (b.staff || 0), 0);
    const jobsAt = new Map(), needAt = new Map();
    for (const d of D.districts) neededBuildings(d, s.districts.find(x => x.id === d.id)).forEach((row, i) => {
      needAt.set(d.instances[i].id, row);
      if (d.id !== "microdistrict") jobsAt.set(d.instances[i].id, row.reduce((t, on, k) => t + (on ? d.buildings[k].staff || 0 : 0), 0));
    });
    const inUse = md.instances.slice(0, s.microdistricts), east = inUse.filter(i => i.town === "east").length;
    const byTrain = [...jobsAt].filter(([id]) => isTrainWork(id)).reduce((t, [, j]) => t + j, 0);
    return { mds: inUse.map(i => ({ id: i.id, jobs: spare - (i.town === "east" ? byTrain / east : 0) })), busJobs: new Map([...jobsAt].filter(([id]) => !isTrainWork(id))), jobsAt, needAt };
  }
  /** Bus lines that grow with the plan, one microdistrict at a time: step n keeps step n-1's lines where they still fit.
   *  planAt(k) = the plan with k microdistricts; key: changes when the plan's inputs change (e.g. corrected yields). */
  let series = null;
  function busSeries(n, planAt, P, key = "") {
    if (series?.key !== key) series = { key, seq: [[]], taken: [[]] };
    for (let k = series.seq.length; k <= n; k++) {
      const { mds, busJobs } = busInputs(planAt(k), P), lines = busLines(mds, busJobs, series.seq[k - 1], series.taken[k - 1]);
      series.seq.push(lines);
      series.taken.push([...new Set([...series.taken[k - 1], ...lines.map(l => l.name)])]);
    }
    return series.seq[n];
  }

  // ---- freight trains. Soviet (rouble) models on sale that year; the fastest diesel and the biggest wagon of each kind.
  const rail = V.vehicles.filter(x => x.length_m && x.tags["$COST_RUB"] && availableIn(YEAR, tag(x, "$AVAILABLE")[0], tag(x, "$AVAILABLE")[1]));
  const loco = rail.filter(x => tag(x, "$TYPE")[0] === "VEHICLETYPE_RAIL_LOCOMOTIVE" && / diesel$/.test(x.name || "")).sort((a, b) => tag(b, "$MOVEMENT_SPEED")[0] - tag(a, "$MOVEMENT_SPEED")[0])[0];
  const wagon = type => rail.filter(x => tag(x, "$TYPE")[0] === "VEHICLETYPE_RAIL_VAGON" && tag(x, "$RESOURCE_TRANSPORT_TYPE")[0] === type).sort((a, b) => tag(b, "$RESOURCE_CAPACITY")[0] - tag(a, "$RESOURCE_CAPACITY")[0])[0];
  const bld = new Map(B.buildings.map(b => [b.id, b]));
  const perDay = (ref, key, res) => (bld.get(ref)?.tags[key] || []).filter(x => x[0] === res).reduce((t, x) => t + x[1], 0) * (bld.get(ref)?.tags["$WORKERS_NEEDED"]?.[0]?.[0] || 0);
  const CUSTOMS = fact("stats.customs_length").large;
  // Stations each line calls at, with the length a train can use there: the station's length along its track as placed in the
  // district (game model; they match the Stats Handbook's station lengths, gamefiles.station_length_check), Somhasca: the large customs house.
  const placed = (district, ref) => D.districts.find(d => d.id === district)?.buildings.find(b => b.ref === ref)?.w;
  // A train may stick out of a station whose loading factor is 1 (pumping stations): its wagons outside only miss a bonus there is not
  // (rail.long_train_enters, rail.outside_no_factor, stats.rail_loading_factors). A train is put together in a building at least as
  // long (rail.bought_length, rail.assembly_length): the longest in the plan is the train distribution office in the logistics district.
  const ASSEMBLY = Math.round(placed("logistics", "distribution_office_rail") * 10) / 10;
  const NO_BONUS = new Set(["rail_pumping_station"]);
  const st = (where, ref) => where === "somhasca" ? { where, name: "Somhasca customs house (large)", len: CUSTOMS, limits: true }
    : { where, ref, name: bld.get(ref).name.trim(), len: Math.round(placed(where, ref) * 10) / 10, limits: !NO_BONUS.has(ref) };
  const LINES = [
    { name: "TRAIN COAL 1", from: "coal", to: "heavy", goods: "coal", type: "RESOURCE_TRANSPORT_GRAVEL", ends: [st("coal", "rail_station_rumble_loading_v2"), st("heavy", "rail_station_rumble_unloading_v2")],
      t: c => Math.min(c("coal_processing", "$PRODUCTION", "coal"), c("steel_mill_v2", "$CONSUMPTION", "coal") + c("powerplant_coal_v2", "$CONSUMPTION", "coal")) },
    { name: "TRAIN ORE 1", from: "heavy", to: "somhasca", goods: "iron ore", type: "RESOURCE_TRANSPORT_GRAVEL", ends: [st("heavy", "rail_station_rumble_loading_v2"), st("somhasca")],
      t: c => c("iron_mine", "$PRODUCTION", "rawiron") - c("iron_processing", "$CONSUMPTION", "rawiron") },
    { name: "TRAIN IRON 1", from: "heavy", to: "somhasca", goods: "iron", type: "RESOURCE_TRANSPORT_GRAVEL", ends: [st("heavy", "rail_station_rumble_loading_v2"), st("somhasca")],
      t: c => Math.min(c("iron_processing", "$PRODUCTION", "iron"), c("iron_processing", "$PRODUCTION", "iron") * Math.min(1, c("iron_mine", "$PRODUCTION", "rawiron") / (c("iron_processing", "$CONSUMPTION", "rawiron") || 1))) - c("steel_mill_v2", "$CONSUMPTION", "iron") },
    { name: "TRAIN STEEL 1", from: "heavy", to: "somhasca", goods: "steel", type: "RESOURCE_TRANSPORT_OPEN", ends: [st("heavy", "steel_mill_v2"), st("somhasca")],
      t: c => c("steel_mill_v2", "$PRODUCTION", "steel") - c("mechanical_components_factory", "$CONSUMPTION", "steel") },
    { name: "TRAIN OIL 1", from: "oilfield", to: "oil", goods: "crude oil", type: "RESOURCE_TRANSPORT_OIL", ends: [st("oilfield", "rail_pumping_station"), st("oil", "rail_pumping_station")],
      t: c => c("oil_rafinery_v2", "$CONSUMPTION", "oil") + c("plastics_factory", "$CONSUMPTION", "oil") + c("chemical_plant", "$CONSUMPTION", "oil") },
    { name: "TRAIN FUEL 1", from: "oil", to: "somhasca", goods: "fuel", type: "RESOURCE_TRANSPORT_OIL", ends: [st("oil", "rail_pumping_station"), st("somhasca")], t: c => c("oil_rafinery_v2", "$PRODUCTION", "fuel") },
    { name: "TRAIN BITUMEN 1", from: "oil", to: "somhasca", goods: "bitumen", type: "RESOURCE_TRANSPORT_OIL", ends: [st("oil", "rail_pumping_station"), st("somhasca")], t: c => c("oil_rafinery_v2", "$PRODUCTION", "bitumen") },
    { name: "TRAIN CARS 1", from: "light", to: "west_export", goods: "new cars", type: "RESOURCE_TRANSPORT_OPEN", ends: [st("light", "spaceforvehicles_big"), st("west_export", "rail_station_cargo2")], t: () => null, when: "production_vehicle" },
  ].map(l => ({ ...l, at: Object.fromEntries(l.ends.filter(e => e.ref).map(e => [e.where, e.ref])), maxLen: Math.min(ASSEMBLY, ...l.ends.filter(e => e.limits).map(e => e.len)) }));
  /** countOf(ref): buildings in the plan; used: ids of districts' sites in use. */
  function trainLines(countOf, used) {
    const c = (ref, key, res) => countOf(ref) * perDay(ref, key, res);
    return LINES.filter(l => !l.when || countOf(l.when) > 0).flatMap(l => {
      const t = l.t(c), site = id => used.has(id + "2") ? id + "2" : id, m = chainLength(D.networks.rail, site(l.from), l.to === "heavy" ? "heavy" : l.to);
      if (t !== null && !(t > 0)) return [];
      const w = wagon(l.type), circuit = m === null ? null : 2 * m / 1000;
      const need = t === null ? null : trainNeeds({ tonnes: t, circuitKm: circuit, speed: tag(loco, "$MOVEMENT_SPEED")[0], wagonCap: tag(w, "$RESOURCE_CAPACITY")[0], wagonLen: w.length_m, locoLen: loco.length_m, maxLen: l.maxLen });
      const length = need ? Math.round((loco.length_m + need.perTrain * w.length_m) * 10) / 10 : null;
      return [{ ...l, kind: "train", tonnes: t, circuit, need, loco, wagon: w, length, fits: length === null || length <= l.maxLen + 1e-9, outside: length === null ? [] : l.ends.filter(e => !e.limits && length > e.len + 1e-9) }];
    });
  }

  // ---- passenger trains to the heavy industry: one line per heavy site, along the platforms in track order
  const coach = wagon("RESOURCE_TRANSPORT_PASSANGER"), PLATFORM = bld.get("cwc/rail_station_passenger_big").size.width_x;
  const isTrainWork = id => nodes.get(id)?.district === "heavy";
  /** jobsAt: Map heavy site -> jobs; used: ids of sites in use. */
  function passengerLines(jobsAt, used) {
    const P = D.networks.passenger, at = i => nodes.get(i).rect.x + nodes.get(i).rect.w / 2;
    const here = D.districts.find(d => d.id === "east_station").instances.map(i => i.id).filter(i => used.has(i));
    const mids = here.filter(i => i.includes("mid")).sort((a, b) => at(b) - at(a)), souths = here.filter(i => i.includes("south")).sort((a, b) => at(a) - at(b));
    return P.sites.flatMap(p => {
      const jobs = jobsAt.get(p.site) || 0;
      if (!jobs || !mids.length) return [];
      const pts = trainRoute(P, p, mids.map(at)), m = polylineLength(pts), circuit = 2 * m / 1000, speed = tag(loco, "$MOVEMENT_SPEED")[0];
      const t = passengerTrain({ jobs, circuitKm: circuit, speed, wagonCap: tag(coach, "$RESOURCE_CAPACITY")[0], wagonLen: coach.length_m, locoLen: loco.length_m, platform: PLATFORM, intervalS: INTERVAL });
      const length = Math.round((loco.length_m + t.wagons * coach.length_m) * 10) / 10, ends = [{ name: "Train platform", len: Math.round(PLATFORM * 10) / 10 }];
      return Array.from({ length: t.lines }, (_, k) => ({ kind: "ptrain", name: `TRAIN ${p.site.toUpperCase()} ${k + 1}`, site: p.site, to: p.stations, stations: [...mids, ...souths], pts, circuit, jobs: t.jobs, t, loco, wagon: coach, longest: m, sec: rideSeconds(m, speed, INTERVAL),
        ends, maxLen: Math.min(ends[0].len, ASSEMBLY), length, fits: length <= Math.min(ends[0].len, ASSEMBLY) + 1e-9 }));
    });
  }

  // ---- imports by truck: gravel for the chemical plants (decision 23), from Somhasca by road
  const dumper = V.vehicles.filter(x => tag(x, "$TYPE")[0] === "VEHICLETYPE_ROAD" && tag(x, "$RESOURCE_TRANSPORT_TYPE")[0] === "RESOURCE_TRANSPORT_GRAVEL" && x.tags["$COST_RUB"] && availableIn(YEAR, tag(x, "$AVAILABLE")[0], tag(x, "$AVAILABLE")[1]))
    .sort((a, b) => tag(b, "$MOVEMENT_SPEED")[0] * tag(b, "$RESOURCE_CAPACITY")[0] - tag(a, "$MOVEMENT_SPEED")[0] * tag(a, "$RESOURCE_CAPACITY")[0])[0];
  function truckLines(countOf) {
    const t = countOf("chemical_plant") * perDay("chemical_plant", "$CONSUMPTION", "gravel");
    if (!(t > 0)) return [];
    const m = chainLength(D.networks.road, "somhasca", "oil"), circuit = m === null ? null : 2 * m / 1000;
    const n = cargoVehicles(t, circuit, tag(dumper, "$MOVEMENT_SPEED")[0], tag(dumper, "$RESOURCE_CAPACITY")[0]);
    return [{ kind: "truck", name: "TRUCK GRAVEL 1", from: "somhasca", to: "oil", goods: "gravel (import)", tonnes: t, circuit, n, truck: dumper, at: { oil: "chemical_plant" } }];
  }

  const vehicles = l => l.kind === "truck" ? `${l.n} × ${l.truck.name.trim()}` : l.kind === "ptrain" ? `${l.t.trains} × train (${l.loco.name.trim()} + ${l.t.wagons} × ${l.wagon.name.trim()})` : l.kind === "bus" ? `${l.n} × ${l.bus.name}` :
    l.need ? `${l.need.trains} × train (${l.loco.name.trim()} + ${l.need.perTrain} × ${l.wagon.name.replace(/"/g, "").trim()})` : "number unknown";
  const fmt1 = x => String(Math.round(x * 10) / 10);
  /** Where a train line stops, with each station's usable length, and whether the train fits. */
  const stationsText = l => (l.ends || []).map(e => `${e.name} ${fmt1(e.len)} m${l.outside?.includes(e) ? " (sticks out; loading factor 1, so no loss)" : ""}`).join(", ");
  /** Vehicles in full: buses by model; trains with locomotive, wagons (type and number) and length (game models). */
  const spec = l => {
    if (l.kind === "bus") return `${l.n} × ${l.bus.name} (${l.bus.capacity} seats)`;
    if (l.kind === "truck") return `${l.n} × ${l.truck.name.trim()}`;
    const t = l.kind === "ptrain" ? { trains: l.t.trains, k: l.t.wagons } : l.need ? { trains: l.need.trains, k: l.need.perTrain } : null;
    if (!t) return "number unknown";
    return `${t.trains} × train: ${l.loco.name.trim()} + ${t.k} × ${l.wagon.name.replace(/"/g, "").trim()}, ${fmt1(l.length)} m (up to ${fmt1(l.maxLen)} m)`;
  };
  const route = l => l.kind === "truck" ? `Somhasca → ${l.to} (by road)` : l.kind === "ptrain" ? `${[...l.stations, ...l.to].join(" → ")}` : l.kind === "bus" ? `${l.mds.map(m => `${m} (${l.stopAt[m]} stop)`).join(" → ")} → ${l.works.join(" → ")}` : `${l.from} → ${l.to === "somhasca" ? "Somhasca" : l.to}`;
  /** Lines that call at building b of site `inst` (district d). Microdistrict stops: "south" or "north". */
  function linesAt(d, inst, b, all) {
    if (b.ref === "busstop") {
      if (d.id !== "microdistrict") return all.filter(l => l.kind === "bus" && l.works.includes(inst));
      const which = b.y === Math.max(...stops) ? "south" : "north";
      return all.filter(l => l.kind === "bus" && l.stopAt[inst] === which);
    }
    if (b.ref === "cwc/rail_station_passenger_big") return all.filter(l => l.kind === "ptrain" && [...l.stations, ...l.to].includes(inst));
    return all.filter(l => (l.kind === "train" || l.kind === "truck") && l.at[d.id] === b.ref);
  }
  const stationName = (d, b) => d.id === "microdistrict" && b.ref === "busstop" ? `Bus stop (${b.y === Math.max(...stops) ? "south" : "north"})` : b.name.trim();
  return { busLines, busInputs, busSeries, spec, stationsText, ASSEMBLY, trainLines, truckLines, passengerLines, isTrainWork, linesAt, vehicles, route, stationName, maxJobs, YEAR, INTERVAL, loco, polylineLength };
}
