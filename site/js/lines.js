// Bus and train lines, and which of them call at each station (maths in calc.js).
import { fieldYield, roadGraph, busPlan, nameLines, pickBus, lineVehicles, rideSeconds, polylineLength, trainNeeds, cargoVehicles, passengerTrain, trainRoute, chainLength, availableIn, neededBuildings, EAST_DISTRICTS } from "./calc.js";

export const RAIL_STATIONS = { rail_station_rumble_loading_v2: "loads", rail_station_rumble_unloading_v2: "unloads", steel_mill_v2: "loads", rail_pumping_station: "loads", spaceforvehicles_big: "loads", rail_station_cargo2: "", "cwc/rail_station_passenger_big": "", warehouse_covered_combined: "" };
export const isStation = ref => ref === "busstop" || ref === "chemical_plant" || ref === "farm_large" || ref === "food_factory" || ref === "fabric_factory" || ref === "cwc/BusStationLarge" || ref === "bus_endstation_big" || ref in RAIL_STATIONS;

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
      const nStops = l.mds.length + l.works.length;            // + 1 bus for each stop (cargo.extra_per_stop)
      return { ...l, kind: "bus", bus, circuit, nStops, n: bus && lineVehicles(circuit, bus.speed, INTERVAL) + nStops, sec: bus && rideSeconds(l.longest, bus.speed, INTERVAL) };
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
  // speed on the line: the locomotive's top speed, no more than the track allows (concrete tied, decision 35; cargo.track_speed)
  const TRACK = fact("rail.track_speeds")[fact("my.track_type")], trainSpeed = Math.min(tag(loco, "$MOVEMENT_SPEED")[0], TRACK);
  // true capacity = generic tonnage x the cargo's density (cargo.true_capacity): crops 80 %, the rest of the plan's cargo 100 %
  const DENSITY = { crops: fact("density.crops") / 100 };
  const capOf = (vehicle, goods) => tag(vehicle, "$RESOURCE_CAPACITY")[0] * (DENSITY[goods] ?? 1);
  const perDay = (ref, key, res) => (bld.get(ref)?.tags[key] || []).filter(x => x[0] === res).reduce((t, x) => t + x[1], 0) * (bld.get(ref)?.tags["$WORKERS_NEEDED"]?.[0]?.[0] || 0);
  const CUSTOMS = fact("stats.customs_length").large;
  // Stations each line calls at, with the length a train can use there: the station's length along its track as placed in the
  // district (game model; they match the Stats Handbook's station lengths, gamefiles.station_length_check), Somhasca: the large customs house.
  const placed = (district, ref) => D.districts.find(d => d.id === district)?.buildings.find(b => b.ref === ref)?.w;
  // A train may stick out of a station whose loading factor is 1 (pumping stations): its wagons outside only miss a bonus there is not
  // (rail.long_train_enters, rail.outside_no_factor, stats.rail_loading_factors). A train is put together in a building at least as
  // long (rail.bought_length, rail.assembly_length). My rule (decision 30): at most 155 m with the locomotive, to be tried in the game.
  const ASSEMBLY = fact("my.max_train_length");
  const NO_BONUS = new Set(["rail_pumping_station"]);
  const st = (where, ref) => where === "somhasca" ? { where, name: "Somhasca customs house (large)", len: CUSTOMS, limits: true }
    : { where, ref, name: bld.get(ref).name.trim(), len: Math.round(placed(where, ref) * 10) / 10, limits: !NO_BONUS.has(ref) };
  // crops a day: what the plants use at full staff, but no more than the fields grow (decision 19, default yield; my-game: Stats Handbook)
  const FIELD_T = fieldYield(fact("farm.yield_noseasons"), fact("farm.field_sizes").big, fact("farm.xls_constants").growth_days);
  const grown = countOf => countOf("field_big") * FIELD_T;
  const CROP_USERS = ["food_factory", "animal_farm", "distillery", "fabric_factory", "chemical_plant"];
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
    { name: "TRAIN CROPS 1", from: "farmland", to: "food", goods: "crops", type: "RESOURCE_TRANSPORT_COVERED", ends: [st("farmland", "warehouse_covered_combined"), st("food", "warehouse_covered_combined")],
      t: (c, countOf) => Math.min(CROP_USERS.reduce((t, r) => t + c(r, "$CONSUMPTION", "plants"), 0), grown(countOf)) },      // decision 34: all crops to food processing; some go on by truck
    { name: "TRAIN CARS 1", from: "light", to: "west_export", goods: "new cars", type: "RESOURCE_TRANSPORT_OPEN", ends: [st("light", "spaceforvehicles_big"), st("west_export", "rail_station_cargo2")], t: () => null, when: "production_vehicle" },
  ].map(l => ({ ...l, at: Object.fromEntries(l.ends.filter(e => e.ref).map(e => [e.where, e.ref])), maxLen: Math.min(ASSEMBLY, ...l.ends.filter(e => e.limits).map(e => e.len)) }));
  /** countOf(ref): buildings in the plan; used: ids of districts' sites in use. */
  function trainLines(countOf, used) {
    const c = (ref, key, res) => countOf(ref) * perDay(ref, key, res);
    return LINES.filter(l => !l.when || countOf(l.when) > 0).flatMap(l => {
      const t = l.t(c, countOf), site = id => used.has(id + "2") ? id + "2" : id, m = chainLength(D.networks.rail, site(l.from), l.to === "heavy" ? "heavy" : l.to);
      if (t !== null && !(t > 0)) return [];
      const w = wagon(l.type), circuit = m === null ? null : 2 * m / 1000;
      const need = t === null ? null : trainNeeds({ tonnes: t, circuitKm: circuit, speed: trainSpeed, wagonCap: capOf(w, l.goods), wagonLen: w.length_m, locoLen: loco.length_m, maxLen: l.maxLen });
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
      const pts = trainRoute(P, p, mids.map(at)), m = polylineLength(pts), circuit = 2 * m / 1000, speed = trainSpeed;
      const t = passengerTrain({ jobs, circuitKm: circuit, speed, wagonCap: tag(coach, "$RESOURCE_CAPACITY")[0], wagonLen: coach.length_m, locoLen: loco.length_m, platform: Math.min(PLATFORM, ASSEMBLY), intervalS: INTERVAL });
      const length = Math.round((loco.length_m + t.wagons * coach.length_m) * 10) / 10, ends = [{ name: "Train platform", len: Math.round(PLATFORM * 10) / 10 }];
      return Array.from({ length: t.lines }, (_, k) => ({ kind: "ptrain", name: `TRAIN ${p.site.toUpperCase()} ${k + 1}`, site: p.site, to: p.stations, stations: [...mids, ...souths], pts, circuit, jobs: t.jobs, t, loco, wagon: coach, longest: m, sec: rideSeconds(m, speed, INTERVAL),
        ends, maxLen: Math.min(ends[0].len, ASSEMBLY), length, fits: length <= Math.min(ends[0].len, ASSEMBLY) + 1e-9 }));
    });
  }

  // ---- imports by truck: gravel for the chemical plants (decision 23), from Somhasca by road
  const dumper = V.vehicles.filter(x => tag(x, "$TYPE")[0] === "VEHICLETYPE_ROAD" && tag(x, "$RESOURCE_TRANSPORT_TYPE")[0] === "RESOURCE_TRANSPORT_GRAVEL" && x.tags["$COST_RUB"] && availableIn(YEAR, tag(x, "$AVAILABLE")[0], tag(x, "$AVAILABLE")[1]))
    .sort((a, b) => tag(b, "$MOVEMENT_SPEED")[0] * tag(b, "$RESOURCE_CAPACITY")[0] - tag(a, "$MOVEMENT_SPEED")[0] * tag(a, "$RESOURCE_CAPACITY")[0])[0];
  const covered = V.vehicles.filter(x => tag(x, "$TYPE")[0] === "VEHICLETYPE_ROAD" && tag(x, "$RESOURCE_TRANSPORT_TYPE")[0] === "RESOURCE_TRANSPORT_COVERED" && x.tags["$COST_RUB"] && availableIn(YEAR, tag(x, "$AVAILABLE")[0], tag(x, "$AVAILABLE")[1]))
    .sort((a, b) => tag(b, "$MOVEMENT_SPEED")[0] * tag(b, "$RESOURCE_CAPACITY")[0] - tag(a, "$MOVEMENT_SPEED")[0] * tag(a, "$RESOURCE_CAPACITY")[0])[0];
  /** Inside a district: the longest way (along the axes) from its warehouse to one of these buildings, in metres. */
  const inside = (district, refs) => {
    const d = D.districts.find(x => x.id === district), w = d?.buildings.find(b => b.ref === "warehouse_covered_combined");
    const c = b => [b.x + b.w / 2, b.y + b.h / 2], ends = d ? d.buildings.filter(b => refs.includes(b.ref)) : [];
    return w && ends.length ? Math.max(...ends.map(b => Math.abs(c(b)[0] - c(w)[0]) + Math.abs(c(b)[1] - c(w)[1]))) : null;
  };
  function truckLines(countOf) {
    const t = countOf("chemical_plant") * perDay("chemical_plant", "$CONSUMPTION", "gravel");
    const m = chainLength(D.networks.road, "somhasca", "oil"), circuit = m === null ? null : 2 * m / 1000;
    const n = t > 0 ? cargoVehicles(t, circuit, tag(dumper, "$MOVEMENT_SPEED")[0], capOf(dumper, "gravel")) + 2 : 0;     // + 1 truck per stop (2 stops)
    const out = t > 0 ? [{ kind: "truck", name: "TRUCK GRAVEL 1", from: "somhasca", to: "oil", goods: "gravel (import)", tonnes: t, circuit, n, stops: 2, truck: dumper, at: { oil: "chemical_plant" } }] : [];
    // crops (decision 34): farms -> warehouse on the track, train, warehouse -> the factories (road connections only, gamefiles.crops_road_only)
    const use = r => countOf(r) * perDay(r, "$CONSUMPTION", "plants"), want = CROP_USERS.reduce((a, r) => a + use(r), 0);
    const share = want > 0 ? Math.min(1, grown(countOf) / want) : 0, crops = r => use(r) * share, all = want * share;     // short of crops: each plant gets its share
    const food = ["food_factory", "animal_farm", "distillery"].reduce((a, r) => a + crops(r), 0);
    const truck = (name, from, to, goods, tonnes, m, at, what, stops = 2) => {      // + 1 truck per stop (cargo.extra_per_stop)
      if (!(tonnes > 0) || m === null) return [];
      const circuit = 2 * m / 1000;
      return [{ kind: "truck", name, from, to, goods, tonnes, circuit, stops, n: cargoVehicles(tonnes, circuit, tag(covered, "$MOVEMENT_SPEED")[0], capOf(covered, "crops")) + stops, truck: covered, at, inside: what }];
    };
    const farms = countOf("farm_large") ? D.districts.find(d => d.id === "farmland").buildings.filter(b => b.ref === "farm_large").length : 0;
    return [...out,
      ...truck("TRUCK CROPS 1", "farmland", "farmland", "crops", all, inside("farmland", ["farm_large"]), { farmland: "farm_large" }, "farms → warehouse", farms + 1),
      ...truck("TRUCK CROPS 2", "food", "food", "crops", food, inside("food", ["food_factory", "animal_farm", "distillery"]), { food: "food_factory" }, "warehouse → food factory, livestock farm, distillery", 1 + ["food_factory", "animal_farm", "distillery"].filter(r => countOf(r) > 0).length),
      ...truck("TRUCK CROPS 3", "food", "light", "crops", crops("fabric_factory"), chainLength(D.networks.road, "food", "light"), { light: "fabric_factory" }),
      ...truck("TRUCK CROPS 4", "food", "oil", "crops", crops("chemical_plant"), chainLength(D.networks.road, "food", "oil"), { oil: "chemical_plant" })];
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
  const route = l => l.kind === "truck" ? (l.inside ? `inside ${l.from}: ${l.inside}` : `${l.from === "somhasca" ? "Somhasca" : l.from} → ${l.to} (by road)`) : l.kind === "ptrain" ? `${[...l.stations, ...l.to].join(" → ")}` : l.kind === "bus" ? `${l.mds.map(m => `${m} (${l.stopAt[m]} stop)`).join(" → ")} → ${l.works.join(" → ")}` : `${l.from} → ${l.to === "somhasca" ? "Somhasca" : l.to}`;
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
  return { trainSpeed, TRACK, capOf, busLines, busInputs, busSeries, spec, stationsText, ASSEMBLY, trainLines, truckLines, passengerLines, isTrainWork, linesAt, vehicles, route, stationName, maxJobs, YEAR, INTERVAL, loco, polylineLength };
}
