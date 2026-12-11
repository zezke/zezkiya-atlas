// Bus and train lines, and which of them call at each station (maths in calc.js).
import { servedAt, fieldYield, roadGraph, busPlan, nameLines, pickBus, lineVehicles, rideSeconds, polylineLength, trainNeeds, cargoVehicles, passengerTrain, trainRoute, chainLength, availableIn, onSaleAtStart, neededBuildings, EAST_DISTRICTS } from "./calc.js";

export const RAIL_STATIONS = { rail_station_rumble_loading_v2: "loads", rail_station_rumble_unloading_v2: "unloads", steel_mill_v2: "loads", rail_pumping_station: "loads", spaceforvehicles_big: "loads", rail_station_cargo2: "", "cwc/rail_station_passenger_big": "", warehouse_covered_combined: "" };
export const isStation = ref => ref === "busstop" || ref === "chemical_plant" || ref === "farm_large" || ref === "food_factory" || ref === "fabric_factory" || ref === "cwc/BusStationLarge" || ref === "bus_endstation_big" || ref in RAIL_STATIONS;

/** The plan's parameters for scalePlan (calc.js), from the facts and the game files' buildings. */
export function planParams(F, B) {
  const fact = new Map(F.facts.map(f => [f.id, f])), v = (id, k) => (k ? fact.get(id).value[k] : fact.get(id).value);
  const band = Object.values(v("evid.unemployment_band")).filter(x => typeof x === "number");
  const ours = v("wrcc.water"), guide = v("water.per_100_citizens", "m3_per_day") / v("water.per_100_citizens", "citizens");
  return {
    wellOutput: B.buildings.find(b => b.id === "water_well_big").tags["$PRODUCTION"][0][1],
    wtpBigPop: servedAt(v("water.wtp_big_pop"), guide, ours), stpBigPop: servedAt(v("water.stp_big_pop"), guide, ours), stpSmallPop: servedAt(v("water.stp_small_pop"), guide, ours),
    waterPer100: ours * 100,   // decision 52: wrcc.water
    popPerWorker: v("pop.ratio", "population") / v("pop.ratio", "workers"), workersPerJob: v("evid.workers_x3", "factor"), maxUnemployment: Math.max(...band), minUnemployment: Math.min(...band),
    separationPeople: v("sirius.separation_region", "thousand_people")[0] * 1000,
  };
}

export function lineMaker({ D, F, V, B }) {
  const fact = id => F.facts.find(f => f.id === id).value;
  const YEAR = fact("my.setting.year"), INTERVAL = fact("transit.interval_start").start;
  const tag = (x, k) => x.tags[k]?.[0] || [];
  // buses: motor buses only ("bus_"; "bust_" are trolleybuses, which need trolley wires the plan does not have) for roubles
  // ($COST_RUB; dollar models come through the western border). Matches the game's Bus list (ingame.bus_list, 2026-12-07).
  const BUSES = V.vehicles.filter(x => x.id.startsWith("bus_") && x.tags["$COST_RUB"] && tag(x, "$RESOURCE_TRANSPORT_TYPE")[0] === "RESOURCE_TRANSPORT_PASSANGER")
    .map(x => ({ id: x.id, name: x.name.replace(/"/g, ""), capacity: tag(x, "$RESOURCE_CAPACITY")[0], speed: tag(x, "$MOVEMENT_SPEED")[0], from: tag(x, "$AVAILABLE")[0], to: tag(x, "$AVAILABLE")[1] }));
  const maxJobs = Math.max(...fact("transit.capacity_fraction")) * Math.max(...BUSES.filter(b => onSaleAtStart(YEAR, b.from, b.to)).map(b => b.capacity));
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
      const bus = was && was.capacity >= l.jobs / 4 ? was : pickBus(BUSES.filter(b => b.from < YEAR), YEAR, l.jobs), circuit = 2 * l.length / 1000;
      const nStops = l.mds.length + l.works.length;            // + 1 bus for each stop (cargo.extra_per_stop)
      // when the bus goes out of sale: the bus picked the same way in the year after
      const next = [];
      for (let b = bus; b && b.to < 3000 && next.length < 1;) {
        b = pickBus(BUSES, b.to + 1, l.jobs);
        if (b) next.push({ bus: b, from: next.length ? next[next.length - 1].bus.to + 1 : bus.to + 1, n: lineVehicles(circuit, b.speed, INTERVAL) + nStops });
      }
      return { ...l, kind: "bus", bus, next, circuit, nStops, n: bus && lineVehicles(circuit, bus.speed, INTERVAL) + nStops, sec: bus && rideSeconds(l.longest, bus.speed, INTERVAL) };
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
  const rail = V.vehicles.filter(x => x.length_m && x.tags["$COST_RUB"] && onSaleAtStart(YEAR, tag(x, "$AVAILABLE")[0], tag(x, "$AVAILABLE")[1]));
  // the fastest diesel; of equally fast ones the most powerful (whether it can pull the train is not checked; my choice)
  const loco = rail.filter(x => tag(x, "$TYPE")[0] === "VEHICLETYPE_RAIL_LOCOMOTIVE" && / diesel$/.test(x.name || ""))
    .sort((a, b) => tag(b, "$MOVEMENT_SPEED")[0] - tag(a, "$MOVEMENT_SPEED")[0] || tag(b, "$MOVEMENT_POWER_KW")[0] - tag(a, "$MOVEMENT_POWER_KW")[0])[0];
  const wagon = type => rail.filter(x => tag(x, "$TYPE")[0] === "VEHICLETYPE_RAIL_VAGON" && tag(x, "$RESOURCE_TRANSPORT_TYPE")[0] === type).sort((a, b) => tag(b, "$RESOURCE_CAPACITY")[0] - tag(a, "$RESOURCE_CAPACITY")[0])[0];
  const bld = new Map(B.buildings.map(b => [b.id, b]));
  // speed on the line: the locomotive's top speed, no more than the track allows (concrete tied, decision 35; cargo.track_speed)
  const TRACK = fact("rail.track_speeds")[fact("my.track_type")], trainSpeed = Math.min(tag(loco, "$MOVEMENT_SPEED")[0], TRACK);
  // true capacity = generic tonnage x the cargo's density (cargo.true_capacity): crops 80 %, the rest of the plan's cargo 100 %
  const cov = fact("density.covered"), DENSITY = Object.fromEntries(Object.entries({ crops: fact("density.crops"), food: cov.food, alcohol: cov.alcohol, clothes: cov.clothes, electronics: cov.electronics, ...fact("density.goods") }).map(([k, x]) => [k, x / 100]));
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
      t: c => c("steel_mill_v2", "$PRODUCTION", "steel") - c("mechanical_components_factory", "$CONSUMPTION", "steel") - c("eletronic_components_factory", "$CONSUMPTION", "steel") },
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

  // ---- trucks: every road transport in the plan (decision 36). Each line moves what its source makes or its users take at full
  // staff (the smaller); a good whose plant is not built yet is imported at Somhasca and comes from the logistics district.
  const best = type => V.vehicles.filter(x => tag(x, "$TYPE")[0] === "VEHICLETYPE_ROAD" && tag(x, "$RESOURCE_TRANSPORT_TYPE")[0] === type && x.tags["$COST_RUB"] && onSaleAtStart(YEAR, tag(x, "$AVAILABLE")[0], tag(x, "$AVAILABLE")[1]))
    .sort((a, b) => tag(b, "$MOVEMENT_SPEED")[0] * tag(b, "$RESOURCE_CAPACITY")[0] - tag(a, "$MOVEMENT_SPEED")[0] * tag(a, "$RESOURCE_CAPACITY")[0])[0];
  const TRUCK = { gravel: best("RESOURCE_TRANSPORT_GRAVEL"), covered: best("RESOURCE_TRANSPORT_COVERED"), open: best("RESOURCE_TRANSPORT_OPEN"), cement: best("RESOURCE_TRANSPORT_CEMENT"), cooler: best("RESOURCE_TRANSPORT_COOLER"), oil: best("RESOURCE_TRANSPORT_OIL") };
  // garbage: big garbage container trucks, the only ones that empty the big (industrial) stands and load quickly at a transfer station
  // (waste.big_truck, waste.stand_compare, evid.industry_stands_residential); the rouble model of the start year that moves the most
  TRUCK.garbageBig = V.vehicles.filter(x => "$SKILL_WASTE_CONTAINER_BIG" in x.tags && x.tags["$COST_RUB"] && onSaleAtStart(YEAR, tag(x, "$AVAILABLE")[0], tag(x, "$AVAILABLE")[1]))
    .sort((a, b) => tag(b, "$MOVEMENT_SPEED")[0] * tag(b, "$RESOURCE_CAPACITY")[0] - tag(a, "$MOVEMENT_SPEED")[0] * tag(a, "$RESOURCE_CAPACITY")[0])[0];
  TRUCK.garbage = V.vehicles.filter(x => "$SKILL_WASTE_CONTAINER_SMALL" in x.tags && x.tags["$COST_RUB"] && onSaleAtStart(YEAR, tag(x, "$AVAILABLE")[0], tag(x, "$AVAILABLE")[1]))
    .sort((a, b) => tag(b, "$MOVEMENT_SPEED")[0] * tag(b, "$RESOURCE_CAPACITY")[0] - tag(a, "$MOVEMENT_SPEED")[0] * tag(a, "$RESOURCE_CAPACITY")[0])[0];
  const dumper = TRUCK.gravel, covered = TRUCK.covered;
  const bOf = (did, refs) => (D.districts.find(x => x.id === did)?.buildings || []).filter(b => refs.includes(b.ref));
  const cen = b => [b.x + b.w / 2, b.y + b.h / 2];
  /** Inside a district: the longest way (along the axes) between a building of one group and one of the other, in metres. */
  const between = (did, from, to) => {
    const A = bOf(did, from), Bs = bOf(did, to);
    return A.length && Bs.length ? Math.max(...A.flatMap(a => Bs.map(b => Math.abs(cen(a)[0] - cen(b)[0]) + Math.abs(cen(a)[1] - cen(b)[1])))) : null;
  };
  const inside = (did, refs) => between(did, ["warehouse_covered_combined"], refs);
  const road = (a, b) => chainLength(D.networks.road, a, b);
  function truckLines(countOf, ctx = {}) {
    const prod = (r, res) => countOf(r) * perDay(r, "$PRODUCTION", res), use = (r, res) => countOf(r) * perDay(r, "$CONSUMPTION", res);
    const n = refs => refs.reduce((a, r) => a + countOf(r), 0);
    // consumer goods follow what the citizens use (pop.use.*), no more than the plants make; their inputs follow from the recipes
    const kg = k => ctx.workers > 0 ? ctx.workers / 1000 * fact(`pop.use.${k}`) / 1000 : Infinity;
    const made = (r, res, need) => Math.min(prod(r, res), need);
    const per = (r, inRes, outRes) => perDay(r, "$CONSUMPTION", inRes) / perDay(r, "$PRODUCTION", outRes);     // t of input per t of output
    const foodT = made("food_factory", "food", kg("food")), alcT = made("distillery", "alcohol", kg("alcohol")), meatT = made("slaughterhouse", "meat", kg("meat"));
    const clothesT = made("clothing_factory", "clothes", kg("clothes")), elT = made("eletronic_factory", "eletronics", kg("electronics"));
    const fabricT = clothesT * per("clothing_factory", "fabric", "clothes"), ecompT = elT * per("eletronic_factory", "ecomponents", "eletronics");
    const out = [];
    /** One line. key: the good's density; stops: places it calls at (+ 1 truck each, cargo.extra_per_stop). */
    const add = (name, goods, key, kind, from, to, tonnes, m, at, stops, what) => {
      if (!(tonnes > 0) || m === null || m === undefined) return;
      const v = TRUCK[kind], circuit = 2 * m / 1000;
      out.push({ kind: "truck", name, from, to, goods, tonnes, circuit, stops, n: cargoVehicles(tonnes, circuit, tag(v, "$MOVEMENT_SPEED")[0], capOf(v, key)) + stops, truck: v, at, inside: what });
    };
    /** From the plant's district, or while it is not built, bought at the Somhasca customs house and taken straight to its users:
     *  the customs house keeps no stock (1 t of each cargo, gamefiles.customs_goods), a truck buys as it loads (decision 38). */
    const src = (refs, did) => n(refs) > 0 ? did : "somhasca";
    const go = (from, to, tonnes, name, goods, key, kind, at, stops, fromRefs, toRefs) => from === to
      ? add(name, goods, key, kind, from, to, tonnes, between(from, fromRefs, toRefs), at, stops, `${fromRefs.map(r => bld.get(r).name.trim().toLowerCase()).join(", ")} → ${toRefs.map(r => bld.get(r).name.trim().toLowerCase()).join(", ")}`)
      : add(name, from === "somhasca" ? `${goods} (import)` : goods, key, kind, from, to, tonnes, road(from, to), at, stops);

    // gravel for the chemical plants (decision 23), from Somhasca
    const chem = countOf("chemical_plant");
    { const t = use("chemical_plant", "gravel"), m = road("somhasca", "oil");
      if (t > 0) add("TRUCK GRAVEL 1", "gravel (import)", "gravel", "gravel", "somhasca", "oil", t, m, { oil: "chemical_plant" }, 1 + chem); }
    // crops (decision 34): farms -> warehouse on the track, train, warehouse -> the factories (road connections only, gamefiles.crops_road_only)
    const want = CROP_USERS.reduce((a, r) => a + use(r, "plants"), 0), share = want > 0 ? Math.min(1, grown(countOf) / want) : 0;
    const crops = r => use(r, "plants") * share, foodRefs = ["food_factory", "animal_farm", "distillery"];
    const farms = countOf("farm_large") ? bOf("farmland", ["farm_large"]).length : 0;
    add("TRUCK CROPS 1", "crops", "crops", "covered", "farmland", "farmland", want * share, inside("farmland", ["farm_large"]), { farmland: "farm_large" }, farms + 1, "farms → warehouse");
    add("TRUCK CROPS 2", "crops", "crops", "covered", "food", "food", foodRefs.reduce((a, r) => a + crops(r), 0), inside("food", foodRefs), { food: foodRefs }, 1 + n(foodRefs), "warehouse → food factory, livestock farm, distillery");
    add("TRUCK CROPS 3", "crops", "crops", "covered", "food", "light", crops("fabric_factory"), road("food", "light"), { light: "fabric_factory" }, 1 + countOf("fabric_factory"));
    add("TRUCK CROPS 4", "crops", "crops", "covered", "food", "oil", crops("chemical_plant"), road("food", "oil"), { oil: "chemical_plant" }, 1 + chem);
    // food processing
    go("food", "food", Math.min(prod("animal_farm", "livestock"), meatT * per("slaughterhouse", "livestock", "meat")), "TRUCK LIVESTOCK 1", "livestock", "livestock_covered", "covered", { food: ["animal_farm", "slaughterhouse"] }, 1 + n(["animal_farm", "slaughterhouse"]), ["animal_farm"], ["slaughterhouse"]);
    go("food", "supply", meatT, "TRUCK MEAT 1", "meat", "meat", "cooler", { food: "slaughterhouse", supply: "storage_meat" }, 1 + countOf("slaughterhouse"));
    go("food", "supply", foodT + alcT, "TRUCK FOOD 1", "food and alcohol", "food", "covered", { food: ["food_factory", "distillery"], supply: "warehouse_covered_combined" }, 1 + n(["food_factory", "distillery"]));
    // oil and chemicals
    go("oil", "oil", use("chemical_plant", "oil") + use("plastics_factory", "oil"), "TRUCK CRUDE 1", "crude oil", "oil", "oil", { oil: "oil_storage" }, 1 + chem + countOf("plastics_factory"), ["oil_storage"], ["chemical_plant", "plastics_factory"]);
    go(src(["chemical_plant"], "oil"), "oil", use("plastics_factory", "chemicals"), "TRUCK CHEMICALS 1", "chemicals", "chemicals", "covered", { oil: "plastics_factory" }, 1 + chem + countOf("plastics_factory"), ["chemical_plant"], ["plastics_factory"]);
    go(src(["chemical_plant"], "oil"), "light", fabricT * per("fabric_factory", "chemicals", "fabric") + ecompT * per("eletronic_components_factory", "chemicals", "ecomponents"), "TRUCK CHEMICALS 2", "chemicals", "chemicals", "covered", { light: ["fabric_factory", "eletronic_components_factory"] }, 1 + n(["fabric_factory", "eletronic_components_factory"]));
    go(src(["chemical_plant"], "oil"), "water", use("water_treatment_big", "chemicals"), "TRUCK CHEMICALS 3", "chemicals", "chemicals", "covered", { water: "water_treatment_big" }, 1 + countOf("water_treatment_big"));
    go(src(["chemical_plant"], "oil"), "sewage", use("sewage_treatment_big", "chemicals"), "TRUCK CHEMICALS 4", "chemicals", "chemicals", "covered", { sewage: "sewage_treatment_big" }, 1 + countOf("sewage_treatment_big"));
    // exports at Somhasca (decisions 56 and 58): what the plants make at full staff, less what the plan's own lines take
    const chemHome = use("plastics_factory", "chemicals") + fabricT * per("fabric_factory", "chemicals", "fabric") + ecompT * per("eletronic_components_factory", "chemicals", "ecomponents")
      + use("water_treatment_big", "chemicals") + use("sewage_treatment_big", "chemicals");
    if (chem) add("TRUCK CHEMICALS 5", "chemicals (export)", "chemicals", "covered", "oil", "somhasca", prod("chemical_plant", "chemicals") - chemHome, road("oil", "somhasca"), { oil: "chemical_plant" }, 1 + chem);
    // building materials (decision 58): exported until construction uses them; concrete cannot be (no customs house takes it)
    go(src(["oil_rafinery_v2"], "oil"), "materials", use("asphalt_plant", "bitumen"), "TRUCK BITUMEN 1", "bitumen", "bitumen", "oil", { materials: "asphalt_plant", oil: "oil_rafinery_v2" }, 1 + countOf("asphalt_plant"));
    const exportOf = (name, ref, res, kind, home = 0) => { if (countOf(ref)) add(name, `${res === "prefabpanels" ? "prefab panels" : res} (export)`, res, kind, "materials", "somhasca", prod(ref, res) - home, road("materials", "somhasca"), { materials: ref }, 1 + countOf(ref)); };
    exportOf("TRUCK CEMENT 1", "cement_plant_v3", "cement", "cement", use("concrete_plant_v2", "cement") + use("panels_factory_v3", "cement"));
    exportOf("TRUCK BRICKS 1", "brick_factory_v2", "bricks", "open");
    exportOf("TRUCK BOARDS 1", "sawmill", "boards", "open");
    exportOf("TRUCK PANELS 1", "panels_factory_v3", "prefabpanels", "open");
    exportOf("TRUCK ASPHALT 1", "asphalt_plant", "asphalt", "gravel");
    go(src(["woodcutting_post"], "materials"), "oil", use("chemical_plant", "wood"), "TRUCK WOOD 1", "wood", "wood", "open", { oil: "chemical_plant", materials: "woodcutting_post" }, 1 + chem);
    go(src(["plastics_factory"], "oil"), "light", ecompT * per("eletronic_components_factory", "plastics", "ecomponents") + elT * per("eletronic_factory", "plastics", "eletronics"), "TRUCK PLASTICS 1", "plastics", "plastics", "covered", { light: ["eletronic_components_factory", "eletronic_factory"], oil: "plastics_factory" }, 1 + n(["eletronic_components_factory", "eletronic_factory"]));
    // light industry
    go("light", "light", Math.min(prod("fabric_factory", "fabric"), fabricT), "TRUCK FABRIC 1", "fabric", "fabric", "covered", { light: "clothing_factory" }, 1 + n(["fabric_factory", "clothing_factory"]), ["fabric_factory"], ["clothing_factory"]);
    go(src(["steel_mill_v2"], "heavy"), "light", ecompT * per("eletronic_components_factory", "steel", "ecomponents"), "TRUCK STEEL 1", "steel", "steel", "open", { light: "eletronic_components_factory" }, 1 + countOf("eletronic_components_factory"));
    go(src(["mechanical_components_factory"], "heavy"), "light", elT * per("eletronic_factory", "mcomponents", "eletronics"), "TRUCK MCOMP 1", "mechanical components", "mcomponents", "covered", { light: "eletronic_factory", heavy: "mechanical_components_factory" }, 1 + countOf("eletronic_factory"));
    go("light", "light", Math.min(prod("eletronic_components_factory", "ecomponents"), ecompT), "TRUCK PARTS 1", "electrical components", "ecomponents", "covered", { light: "eletronic_factory" }, 1 + n(["eletronic_components_factory", "eletronic_factory"]), ["eletronic_components_factory"], ["eletronic_factory"]);
    go("light", "supply", clothesT, "TRUCK CLOTHES 1", "clothes", "clothes", "covered", { light: "clothing_factory", supply: "warehouse_covered_combined" }, 1 + countOf("clothing_factory"));
    go("light", "supply", elT, "TRUCK ELECTRONICS 1", "electronics", "electronics", "covered", { light: "eletronic_factory", supply: "warehouse_covered_combined" }, 1 + countOf("eletronic_factory"));
    // the shops: what the citizens use (pop.use.*), from the town supply hub (decision 48), one line round the microdistricts in use
    if (ctx.workers > 0 && ctx.mds?.length) {
      const legs = ctx.mds.map(m => road("supply", m)).filter(x => x !== null);
      const m = legs.length ? legs.reduce((a, b) => a + b, 0) / legs.length : null, stops = 1 + ctx.mds.length;
      const PLANT = { food: "food_factory", alcohol: "distillery", clothes: "clothing_factory", electronics: "eletronic_factory", meat: "slaughterhouse" };
      // goods whose plant is not built yet: bought at the Somhasca customs house, which keeps no stock (decision 38), and taken to the hub
      const bought = { covered: ["food", "alcohol", "clothes", "electronics"].filter(g => !countOf(PLANT[g])), cooler: ["meat"].filter(g => !countOf(PLANT[g])) };
      if (bought.covered.length) go("somhasca", "supply", bought.covered.reduce((a, g) => a + kg(g), 0), "TRUCK IMPORTS 1", bought.covered.join(", "), "food", "covered", { supply: "warehouse_covered_combined" }, 2);
      if (bought.cooler.length) go("somhasca", "supply", kg("meat"), "TRUCK IMPORTS 2", "meat", "meat", "cooler", { supply: "storage_meat" }, 2);
      // the pubs store alcohol too (game files: $STORAGE_SPECIAL covered alcohol), so the alcohol line also calls at each pub
      const pubs = md.buildings.filter(b => b.ref === "pub").length * ctx.mds.length;
      const shop = (name, goods, list, key, kind, at, extra = 0) =>
        add(name, `${goods} to the shops${extra ? " and pubs" : ""}`, key, kind, "supply", "shops", list.reduce((a, g) => a + kg(g), 0), m, at, stops + extra);
      shop("TRUCK SHOPS 1", "food, alcohol and clothes", ["food", "alcohol", "clothes"], "food", "covered", { supply: "warehouse_covered_combined" }, pubs);
      shop("TRUCK SHOPS 2", "electronics", ["electronics"], "electronics", "covered", { supply: "warehouse_covered_combined" });
      shop("TRUCK SHOPS 3", "meat", ["meat"], "meat", "cooler", { supply: "storage_meat" });
    }
    // garbage (decisions 42, 43, 46): workers carry their waste to the small stands on the footpaths (wiki.stand_walk); the technical
    // services' small garbage trucks empty them on rounds and unload at the dump with claw of their town's waste transfer site, and
    // take the hospitals' hazardous waste to the hazardous waste dump. Trucks from the dump take the mixed waste on to separation.
    // Tonnes a day: pop.waste.all per 1,000 workers. Office trucks: formula + 1 spare, no extra truck per stop (reddit.small_trucks).
    if (ctx.workers > 0 && ctx.mds?.length) {
      const sep = countOf("waste_generalseparation") + countOf("incinerator_big");
      [["main", "waste_transfer", 1], ["east", "waste_transfer", 2]].forEach(([town, site, k]) => {
        const mine = ctx.mds.filter(m => (nodes.get(m)?.town || "main") === town);
        if (!mine.length) return;
        const share = mine.length / ctx.mds.length;
        const all = share * ctx.workers / 1000 * fact("pop.waste.all") / 1000, hazard = share * ctx.workers / 1000 * fact("pop.waste.hazardous") / 1000;
        // where the office trucks unload (decision 47): the main town's in waste processing, the east town's on its own site
        const to = town === "main" ? "waste" : site;
        const legs = mine.map(m => road(to, m)).filter(x => x !== null);
        const m = legs.length ? legs.reduce((a, b) => a + b, 0) / legs.length : null;
        add(`TRUCK GARBAGE ${k}`, "garbage", "waste", "garbage", `${town} town microdistricts`, to, all, m, town === "main" ? { microdistrict: "containerstand_big_pede", waste: ["waste_storage_crane_small", null] } : { microdistrict: "containerstand_big_pede", waste_transfer: ["waste_storage_crane_small", "technical_services_big"] }, 1);
        if (sep && town === "east") add(`TRUCK WASTE ${k}`, "mixed waste", "waste", "garbage", site, "waste", all - hazard, road(site, "waste"), { waste_transfer: "waste_storage_crane_small", waste: ["waste_generalseparation"] }, 2);
      });
      // industrial buildings (decision 49): only big container trucks empty them, and a factory whose waste is not collected stops
      // (ingame.garbage_stops_production). Waste a day at full staff: factories (input − output) × 5 % (waste.production_rule), mines
      // 1.75 % of their output (waste.extraction_rule), not counting water and power; the workers' own garbage is not counted (how
      // many shifts a day is not in docs/). Big trucks of the town's offices take it to the town's dump; formula + 1 spare.
      const NOT_GOODS = new Set(["water", "eletric", "usagewater", "heat"]);
      const sumOf = (ref, key) => (bld.get(ref)?.tags[key] || []).filter(x => !NOT_GOODS.has(x[0])).reduce((t, x) => t + x[1], 0) * (bld.get(ref)?.tags["$WORKERS_NEEDED"]?.[0]?.[0] || 0);
      // the plants sized to the citizens' need run below full staff: scale them by what they make (as the goods trucks above)
      const made_ = { food_factory: foodT, distillery: alcT, slaughterhouse: meatT, animal_farm: meatT * per("slaughterhouse", "livestock", "meat"),
        clothing_factory: clothesT, fabric_factory: fabricT, eletronic_factory: elT, eletronic_components_factory: ecompT };
      const share = ref => ref in made_ ? Math.min(1, made_[ref] / (prod(ref, (bld.get(ref).tags["$PRODUCTION"] || [[]])[0][0]) || Infinity)) : 1;
      // mines are left out: the Waste Management guide gives them a transfer station of their own on a factory connection,
      // because technical offices struggle with them (waste.mines_transfer)
      const wasteOf = ref => { const b = bld.get(ref); if (!b || !b.types.includes("TYPE_FACTORY")) return 0;
        return Math.max(0, sumOf(ref, "$CONSUMPTION") - sumOf(ref, "$PRODUCTION")) * fact("waste.production_rule") / 100; };
      [["main", "waste", 1], ["east", "waste_transfer", 2]].forEach(([town, dump, k]) => {
        const ds = D.districts.filter(d => d.id !== "microdistrict" && (EAST_DISTRICTS.has(d.id) ? "east" : "main") === town);
        const refs = [...new Set(ds.flatMap(d => d.buildings.map(b => b.ref)).filter(r => r && wasteOf(r) > 0))];
        const t = refs.reduce((a, r) => a + countOf(r) * wasteOf(r) * (countOf(r) ? share(r) * 1 : 0), 0);
        const used = ds.filter(d => d.buildings.some(b => refs.includes(b.ref) && countOf(b.ref) > 0)).map(d => d.instances[0].id);
        const legs = used.map(id => road(dump, id)).filter(x => x !== null && x > 0);
        if (!(t > 0) || !legs.length) return;
        const v = TRUCK.garbageBig, circuit = 2 * legs.reduce((a, b) => a + b, 0) / legs.length / 1000;
        out.push({ kind: "truck", name: `TRUCK INDUSTRY ${k}`, from: `${town} town industry`, to: dump, goods: "industrial waste (big containers)", tonnes: t, circuit, stops: 1,
          n: cargoVehicles(t, circuit, tag(v, "$MOVEMENT_SPEED")[0], tag(v, "$RESOURCE_CAPACITY")[0]) + 1, truck: v, at: {} });
      });
    }
    return out;
  }

  const vehicles = l => l.kind === "truck" ? `${l.n} × ${l.truck.name.trim()}` : l.kind === "ptrain" ? `${l.t.trains} × train (${l.loco.name.trim()} + ${l.t.wagons} × ${l.wagon.name.trim()})` : l.kind === "bus" ? `${l.n} × ${l.bus.name}` :
    l.need ? `${l.need.trains} × train (${l.loco.name.trim()} + ${l.need.perTrain} × ${l.wagon.name.replace(/"/g, "").trim()})` : "number unknown";
  /** A bus line's later buses: "on sale until 1972; from 1973: 7 × LZ677 bus (until 1994)". */
  const busNext = l => l.kind !== "bus" || !l.bus || l.bus.to >= 3000 ? "" : `on sale until ${l.bus.to}` + (l.next.length
    ? "; " + l.next.map(x => `from ${x.from}: ${x.n} × ${x.bus.name} (${x.bus.capacity} seats${x.bus.to < 3000 ? `, until ${x.bus.to}` : ""})`).join("; ") : "; no rouble bus on sale after it");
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
  const route = l => l.kind === "truck" ? (l.inside ? `inside ${l.from}: ${l.inside}` : / town microdistricts$/.test(l.from) ? `the garbage stands of the ${l.from} in use → ${l.to} (by road)` : / town industry$/.test(l.from) ? `the industrial buildings of the ${l.from.replace(" industry", "")} → ${l.to} (by road)` : l.to === "shops" ? `town supply hub → the shops${l.goods.includes("pubs") ? " and pubs" : ""} in the microdistricts in use (by road)` : `${l.from === "somhasca" ? "Somhasca" : l.from} → ${l.to} (by road)`) : l.kind === "ptrain" ? `${[...l.stations, ...l.to].join(" → ")}` : l.kind === "bus" ? `${l.mds.map(m => `${m} (${l.stopAt[m]} stop)`).join(" → ")} → ${l.works.join(" → ")}` : `${l.from} → ${l.to === "somhasca" ? "Somhasca" : l.to}`;
  /** Lines that call at building b of site `inst` (district d). Microdistrict stops: "south" or "north". */
  function linesAt(d, inst, b, all) {
    if (b.ref === "busstop") {
      if (d.id !== "microdistrict") return all.filter(l => l.kind === "bus" && l.works.includes(inst));
      const which = b.y === Math.max(...stops) ? "south" : "north";
      return all.filter(l => l.kind === "bus" && l.stopAt[inst] === which);
    }
    if (b.ref === "cwc/rail_station_passenger_big") return all.filter(l => l.kind === "ptrain" && [...l.stations, ...l.to].includes(inst));
    return all.filter(l => (l.kind === "train" || l.kind === "truck") && [].concat(l.at[d.id] ?? []).includes(b.ref));
  }
  /** Passenger stops: how many people the stop holds (game file: $STORAGE RESOURCE_TRANSPORT_PASSANGER, gamefiles.stop_waiting) and
   *  how many workers a shift use it in the plan. ls: linesAt(d, inst, b, all). Microdistrict stop: the workers who board there (the
   *  lines' riders from this microdistrict); workplace stop: the site's arriving workers shared evenly over its bus stops (every line
   *  calls at all of them; even share is my assumption); train platform: the riders of the lines calling there (at most, when the
   *  line calls at several). null for cargo stations. */
  const WIKI_STOPS = fact("wiki.stop_capacity");
  function stopLoad(d, inst, b, ls) {
    const holds = (bld.get(b.ref)?.tags["$STORAGE"] || []).find(x => x[0] === "RESOURCE_TRANSPORT_PASSANGER")?.[1] ?? null;
    if (holds === null) return null;
    const w = WIKI_STOPS[b.ref.replace(/^cwc\//, "")], alt = w !== undefined && w !== holds ? w : null;     // conflict bus_stop_capacity: game file wins
    let workers = 0, how = "";
    if (b.ref === "busstop" && d.id === "microdistrict") {
      for (const l of ls) for (const [m, , j] of l.pairs || []) if (m === inst) workers += j;
      how = "board here";
    } else if (b.ref === "busstop") {
      const n = d.buildings.filter(x => x.ref === "busstop").length;
      for (const l of ls) for (const [, w, j] of l.pairs || []) if (w === inst) workers += j / n;
      how = n > 1 ? `the site's workers ÷ ${n} stops` : "get off here";
    } else {
      // train platforms: a line's riders board at its town platforms and get off at its workplace platforms, shared evenly over
      // them (my assumption, as for the bus stops at a workplace)
      let n = 0;
      for (const l of ls) { const side = (l.to || []).includes(inst) ? l.to : l.stations || []; workers += (l.jobs || 0) / Math.max(1, side.length); n = Math.max(n, side.length); }
      how = n > 1 ? `the lines' riders ÷ ${n} platforms` : "";
    }
    return { holds, alt, workers: Math.round(workers), how };
  }
  const stopLoadText = x => !x ? "—" : `holds ${x.holds}${x.alt ? ` (wiki: ${x.alt})` : ""}; ${x.workers ? `${x.workers} workers a shift${x.how ? ` (${x.how})` : ""}` : "no workers in the plan"}${x.workers > x.holds ? " — more than it holds at once" : ""}`;
  /** Rail stations: the station's length along its track (game model, as placed) against the longest train of the lines calling
   *  there. A train longer than a station with a loading bonus is too long; at a station with loading factor 1 it may stick out
   *  (rail.long_train_enters, rail.outside_no_factor). null where no train calls. */
  function trackFit(d, b, ls) {
    const ts = ls.filter(l => l.kind === "train" || l.kind === "ptrain");
    if (!ts.length || !(b.ref in RAIL_STATIONS)) return null;
    const len = Math.round(placed(d.id, b.ref) * 10) / 10, known = ts.map(l => l.length).filter(x => x !== null && x !== undefined);
    const longest = known.length ? Math.max(...known) : null, limits = !NO_BONUS.has(b.ref);
    return { len, longest, unknown: known.length < ts.length, limits, over: longest !== null && longest > len + 1e-9 && limits, out: longest !== null && longest > len + 1e-9 && !limits };
  }
  const trackFitText = x => !x ? "" : `${fmt1(x.len)} m station; longest train ${x.longest === null ? "unknown" : fmt1(x.longest) + " m"}${x.unknown && x.longest !== null ? " (one train's length unknown)" : ""}${x.over ? " — too long for it" : x.out ? " — sticks out (loading factor 1, no loss)" : ""}`;
  /** A site's short name for its stops (my naming): md1 -> "MD1", east2 -> "East 2", water -> "Water", water2 -> "Water 2",
   *  waste_transfer -> "Waste transfer". */
  const siteLabel = id => /^md\d+$/.test(id) ? id.toUpperCase() : (s => s[0].toUpperCase() + s.slice(1))(id.replace(/_/g, " ").replace(/([a-z])(\d+)$/, "$1 $2"));
  /** A bus stop's name (my naming): "MD1 North", "MD1 South" in a microdistrict; elsewhere the site's name, numbered west to east
   *  (then north to south) when the site has more than one stop: "Water 1", "Water 2" — on a second site "Water 2-1". */
  function stopName(d, inst, b) {
    const site = siteLabel(inst);
    if (d.id === "microdistrict") return `${site} ${b.y === Math.max(...stops) ? "South" : "North"}`;
    const all = d.buildings.filter(x => x.ref === "busstop").sort((p, q) => p.x - q.x || p.y - q.y);
    return all.length > 1 ? `${site}${/\d$/.test(site) ? "-" : " "}${all.indexOf(b) + 1}` : site;
  }
  /** Name of a station in the tables: bus stops by stopName (with the site), the rest by their building name. */
  const stationName = (d, b, inst = d.instances[0].id) => b.ref === "busstop" ? `Bus stop ${stopName(d, inst, b)}` : b.name.trim();
  return { trainSpeed, TRACK, capOf, busLines, busInputs, busSeries, spec, stationsText, ASSEMBLY, trainLines, truckLines, passengerLines, isTrainWork, linesAt, stopLoad, stopLoadText, trackFit, trackFitText, vehicles, busNext, route, stationName, stopName, maxJobs, YEAR, INTERVAL, loco, polylineLength };
}
