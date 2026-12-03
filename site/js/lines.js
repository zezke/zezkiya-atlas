// Bus and train lines, and which of them call at each station (maths in calc.js).
import { roadGraph, busPlan, nameLines, pickBus, lineVehicles, rideSeconds, polylineLength, trainNeeds, cargoVehicles, passengerTrain, trainRoute, chainLength, availableIn, EAST_DISTRICTS } from "./calc.js";

export const RAIL_STATIONS = { rail_station_rumble_loading_v2: "loads", rail_station_rumble_unloading_v2: "unloads", steel_mill_v2: "loads", rail_pumping_station: "loads", spaceforvehicles_big: "loads", rail_station_cargo2: "", "cwc/rail_station_passenger_big": "" };
export const isStation = ref => ref === "busstop" || ref === "chemical_plant" || ref === "cwc/BusStationLarge" || ref === "bus_endstation_big" || ref in RAIL_STATIONS;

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

  /** mds: [{id, jobs}] in use; jobsAt: Map instance id -> jobs. */
  function busLines(mds, jobsAt) {
    const works = [...jobsAt].filter(([, j]) => j > 0).map(([id, jobs]) => ({ ...nodes.get(id), town: EAST_DISTRICTS.has(nodes.get(id).district) ? "east" : "main", jobs }));
    return nameLines(busPlan(mds.map(m => ({ ...nodes.get(m.id), jobs: m.jobs })), works, roads, { maxJobs, within }), north).map(l => {
      const bus = pickBus(BUSES, YEAR, l.jobs), circuit = 2 * l.length / 1000;
      return { ...l, kind: "bus", bus, circuit, n: bus && lineVehicles(circuit, bus.speed, INTERVAL), sec: bus && rideSeconds(l.longest, bus.speed, INTERVAL) };
    });
  }

  // ---- freight trains. Soviet (rouble) models on sale that year; the fastest diesel and the biggest wagon of each kind.
  const rail = V.vehicles.filter(x => x.length_m && x.tags["$COST_RUB"] && availableIn(YEAR, tag(x, "$AVAILABLE")[0], tag(x, "$AVAILABLE")[1]));
  const loco = rail.filter(x => tag(x, "$TYPE")[0] === "VEHICLETYPE_RAIL_LOCOMOTIVE" && / diesel$/.test(x.name || "")).sort((a, b) => tag(b, "$MOVEMENT_SPEED")[0] - tag(a, "$MOVEMENT_SPEED")[0])[0];
  const wagon = type => rail.filter(x => tag(x, "$TYPE")[0] === "VEHICLETYPE_RAIL_VAGON" && tag(x, "$RESOURCE_TRANSPORT_TYPE")[0] === type).sort((a, b) => tag(b, "$RESOURCE_CAPACITY")[0] - tag(a, "$RESOURCE_CAPACITY")[0])[0];
  const bld = new Map(B.buildings.map(b => [b.id, b]));
  const perDay = (ref, key, res) => (bld.get(ref)?.tags[key] || []).filter(x => x[0] === res).reduce((t, x) => t + x[1], 0) * (bld.get(ref)?.tags["$WORKERS_NEEDED"]?.[0]?.[0] || 0);
  const CUSTOMS = fact("stats.customs_length").large, LOAD = Math.round(bld.get("rail_station_rumble_loading_v2").size.width_x),
    PUMP = Math.round(bld.get("rail_pumping_station").size.width_x);
  const LINES = [
    { name: "TRAIN COAL 1", from: "coal", to: "heavy", goods: "coal", type: "RESOURCE_TRANSPORT_GRAVEL", at: { coal: "rail_station_rumble_loading_v2", heavy: "rail_station_rumble_unloading_v2" }, maxLen: LOAD,
      t: c => Math.min(c("coal_processing", "$PRODUCTION", "coal"), c("steel_mill_v2", "$CONSUMPTION", "coal") + c("powerplant_coal_v2", "$CONSUMPTION", "coal")) },
    { name: "TRAIN ORE 1", from: "heavy", to: "somhasca", goods: "iron ore", type: "RESOURCE_TRANSPORT_GRAVEL", at: { heavy: "rail_station_rumble_loading_v2" }, maxLen: Math.min(CUSTOMS, LOAD),
      t: c => c("iron_mine", "$PRODUCTION", "rawiron") - c("iron_processing", "$CONSUMPTION", "rawiron") },
    { name: "TRAIN IRON 1", from: "heavy", to: "somhasca", goods: "iron", type: "RESOURCE_TRANSPORT_GRAVEL", at: { heavy: "rail_station_rumble_loading_v2" }, maxLen: Math.min(CUSTOMS, LOAD),
      t: c => Math.min(c("iron_processing", "$PRODUCTION", "iron"), c("iron_processing", "$PRODUCTION", "iron") * Math.min(1, c("iron_mine", "$PRODUCTION", "rawiron") / (c("iron_processing", "$CONSUMPTION", "rawiron") || 1))) - c("steel_mill_v2", "$CONSUMPTION", "iron") },
    { name: "TRAIN STEEL 1", from: "heavy", to: "somhasca", goods: "steel", type: "RESOURCE_TRANSPORT_OPEN", at: { heavy: "steel_mill_v2" }, maxLen: CUSTOMS,
      t: c => c("steel_mill_v2", "$PRODUCTION", "steel") - c("mechanical_components_factory", "$CONSUMPTION", "steel") },
    { name: "TRAIN OIL 1", from: "oilfield", to: "oil", goods: "crude oil", type: "RESOURCE_TRANSPORT_OIL", at: { oilfield: "rail_pumping_station", oil: "rail_pumping_station" }, maxLen: PUMP,
      t: c => c("oil_rafinery_v2", "$CONSUMPTION", "oil") + c("plastics_factory", "$CONSUMPTION", "oil") + c("chemical_plant", "$CONSUMPTION", "oil") },
    { name: "TRAIN FUEL 1", from: "oil", to: "somhasca", goods: "fuel", type: "RESOURCE_TRANSPORT_OIL", at: { oil: "rail_pumping_station" }, maxLen: Math.min(CUSTOMS, PUMP), t: c => c("oil_rafinery_v2", "$PRODUCTION", "fuel") },
    { name: "TRAIN BITUMEN 1", from: "oil", to: "somhasca", goods: "bitumen", type: "RESOURCE_TRANSPORT_OIL", at: { oil: "rail_pumping_station" }, maxLen: Math.min(CUSTOMS, PUMP), t: c => c("oil_rafinery_v2", "$PRODUCTION", "bitumen") },
    { name: "TRAIN CARS 1", from: "light", to: "west_export", goods: "new cars", type: "RESOURCE_TRANSPORT_OPEN", at: { light: "spaceforvehicles_big", west_export: "rail_station_cargo2" }, maxLen: CUSTOMS, t: () => null, when: "production_vehicle" },
  ];
  /** countOf(ref): buildings in the plan; used: ids of districts' sites in use. */
  function trainLines(countOf, used) {
    const c = (ref, key, res) => countOf(ref) * perDay(ref, key, res);
    return LINES.filter(l => !l.when || countOf(l.when) > 0).flatMap(l => {
      const t = l.t(c), site = id => used.has(id + "2") ? id + "2" : id, m = chainLength(D.networks.rail, site(l.from), l.to === "heavy" ? "heavy" : l.to);
      if (t !== null && !(t > 0)) return [];
      const w = wagon(l.type), circuit = m === null ? null : 2 * m / 1000;
      const need = t === null ? null : trainNeeds({ tonnes: t, circuitKm: circuit, speed: tag(loco, "$MOVEMENT_SPEED")[0], wagonCap: tag(w, "$RESOURCE_CAPACITY")[0], wagonLen: w.length_m, locoLen: loco.length_m, maxLen: l.maxLen });
      return [{ ...l, kind: "train", tonnes: t, circuit, need, loco, wagon: w }];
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
      return Array.from({ length: t.lines }, (_, k) => ({ kind: "ptrain", name: `TRAIN ${p.site.toUpperCase()} ${k + 1}`, site: p.site, to: p.stations, stations: [...mids, ...souths], pts, circuit, jobs: t.jobs, t, loco, wagon: coach, longest: m, sec: rideSeconds(m, speed, INTERVAL) }));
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
  return { busLines, trainLines, truckLines, passengerLines, isTrainWork, linesAt, vehicles, route, stationName, maxJobs, YEAR, INTERVAL, loco, polylineLength };
}
