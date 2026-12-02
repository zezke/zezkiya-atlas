// Overview: map of the republic + population control. All maths in calc.js (scalePlan, perWorkersPerDay).
import { $, esc, load, fmt, factLink, factHref } from "./common.js";
import { scalePlan, perWorkersPerDay, scaleBarLength, foodChain, buildingYield, fieldYield, pickYield, polylineLength, lineVehicles, pickBus } from "./calc.js";

const [D, F, B, V] = await Promise.all([load("data/districts.json"), load("data/facts.json"), load("data/buildings.json"), load("data/vehicles.json")]);
const fact = new Map(F.facts.map(f => [f.id, f]));
const v = (id, k) => (k ? fact.get(id).value[k] : fact.get(id).value);
const bld = new Map(B.buildings.map(b => [b.id, b]));
const wellOutput = bld.get("water_well_big").tags["$PRODUCTION"][0][1];
const P = {
  wellOutput, wtpBigPop: v("water.wtp_big_pop"), stpBigPop: v("water.stp_big_pop"), stpSmallPop: v("water.stp_small_pop"),
  waterPer100: v("water.per_100_citizens", "m3_per_day") / v("water.per_100_citizens", "citizens") * 100,
  popPerWorker: v("pop.ratio", "population") / v("pop.ratio", "workers"), workersPerJob: v("evid.workers_x3", "factor"),
};

// Population control: range and default from my goals (docs/my-game.md).
const GOAL = v("my.goal.population");
const SOCIETY = v("ach.soviet_society", "pop");
const STEP = 1000;
$("#control").innerHTML = `<label for="pop"><strong>Population</strong></label>
  <input type="range" id="pop" min="${STEP}" max="${GOAL}" step="${STEP}" value="${GOAL}" list="marks" aria-describedby="popnote">
  <datalist id="marks"><option value="${SOCIETY}" label="Soviet Society"></option><option value="${GOAL}" label="Soviet Paradise"></option></datalist>
  <output id="popout" for="pop"></output>
  <span class="sub" id="popnote">Range ${STEP.toLocaleString("en-GB")}–${GOAL.toLocaleString("en-GB")}: up to my target population ${factLink("my.goal.population", "(goal)")};
    mark at ${fmt(SOCIETY)} for Soviet Society ${factLink("ach.soviet_society", "(achievement)")}.</span>`;

const KIND = { farm: "#cfe0a8", residential: "#d9c9a3", civic: "#c27b62", logistics: "#7d8fa3", utility: "#5aa0c8", waste: "#8d969b", industry: "#a86a52", transport: "#6b6b6b" };
const DEP = { coal: "#222", iron: "#b5523b", oil: "#c79a1f", bauxite: "#d26fa5" };

// Network layers (designed in tools/design_districts.py; drawn offset so they do not hide each other).
const LAYERS = [
  { id: "road", label: "trunk roads", colour: "#6b6b6b", w: 70, dx: 0 },
  { id: "rail", label: "railway", colour: "#1f1d1a", w: 60, dx: -90, dash: "200 120" },
  { id: "power", label: "power lines", colour: "#e09200", w: 50, dx: 90 },
  { id: "water", label: "water mains", colour: "#2b7bd6", w: 50, dx: 180 },
  { id: "sewage", label: "sewage mains", colour: "#7a5230", w: 50, dx: 270 },
  { id: "bus", label: "bus lines", colour: "#c0392b", w: 45, dx: -180, dash: "120 80" },
];
const shown = new Set(["road", "power", "water", "sewage", "bus", "rail"]);
const nodeDistrict = new Map(D.nodes.map(n => [n.id, n]));
function activeIds(s) {
  const act = new Set(["somhasca", "west_crossing"]);
  for (const d of D.districts) {
    const sd = s.districts.find(x => x.id === d.id);
    d.instances.forEach((inst, i) => { if (i < sd.copies) act.add(inst.id); });
  }
  return act;
}
function networks(s, k) {
  const act = activeIds(s);
  return LAYERS.filter(l => shown.has(l.id)).map(l => {
    const list = l.id === "bus" ? D.networks.bus.map(b => ({ ...b, from: b.stops[0] })) : D.networks[l.id];
    return `<g class="net net-${l.id}" transform="translate(${l.dx * k} ${l.dx * k})">${list.map(e => {
      const on = act.has(e.from) && act.has(e.to) && (!e.stops || e.stops.every(x => act.has(x)));
      return `<polyline points="${e.pts.map(p => p.join(",")).join(" ")}" fill="none" stroke="${l.colour}" stroke-width="${l.w * k}" stroke-linejoin="round"
        ${l.dash ? `stroke-dasharray="${l.dash.split(" ").map(x => x * k).join(" ")}"` : ""} opacity="${on ? 0.9 : 0.2}"><title>${esc(l.label)}: ${esc(e.from)} – ${esc(e.to)}</title></polyline>`;
    }).join("")}</g>`;
  }).join("");
}

// Two views: the towns and industry (default) or the whole 20 km map.
let view = "towns";
function viewBox() {
  const [W, H] = D.map.size;
  if (view === "whole") return [0, 0, W, H];
  const rs = D.nodes.filter(n => n.district !== "west_export").map(n => n.rect);
  const x0 = Math.min(...rs.map(r => r.x)) - 700, y0 = Math.min(...rs.map(r => r.y)) - 700;
  const x1 = Math.max(...rs.map(r => r.x + r.w)) + 700, y1 = Math.max(D.map.customs.y + 600, ...rs.map(r => r.y + r.h + 700));
  return [x0, y0, x1 - x0, y1 - y0];
}
function map(s) {
  const M = D.map, [W, H] = M.size;
  const [vx, vy, vw, vh] = viewBox(), k = vw / W;
  const sw = 40 * Math.max(k, 0.45), fs = 330 * Math.max(k, 0.45);
  const river = pts => `<polyline points="${pts.map(p => p.join(",")).join(" ")}" fill="none" stroke="#6f9fd0" stroke-width="${sw * 3}" stroke-linejoin="round" stroke-linecap="round"/>`;
  const b = M.border;
  const border = ["west", "south", "north", "east"].map(side => {
    const soviet = b.soviet.includes(side);
    const [x1, y1, x2, y2] = { west: [b.x0, b.y0, b.x0, b.y1], south: [b.x0, b.y1, b.x1, b.y1], north: [b.x0, b.y0, b.x1, b.y0], east: [b.x1, b.y0, b.x1, b.y1] }[side];
    return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${soviet ? "#b3261e" : "#2457c5"}" stroke-width="${sw * 1.5}" stroke-dasharray="${sw * 8} ${sw * 4}"><title>${soviet ? "Soviet" : "western"} border (${side})</title></line>`;
  }).join("");
  const deps = Object.entries(M.deposits).map(([k, list]) => list.map(([x, y, r]) =>
    `<circle cx="${x}" cy="${y}" r="${r}" fill="${DEP[k]}" fill-opacity="0.22" stroke="${DEP[k]}" stroke-opacity="0.5" stroke-width="${sw * 0.6}"><title>${k} deposit (traced)</title></circle>`).join("")).join("");
  const legend = [];
  const shapes = D.districts.map(d => {
    const sd = s.districts.find(x => x.id === d.id);
    return d.instances.map((inst, i) => {
      const active = i < sd.copies;
      const [x, y] = inst.origin, [w, h] = d.size;
      if (i === 0) legend.push({ d, copies: sd.copies, total: d.instances.length });
      return `<a href="districts/${d.id}.html" class="dist${active ? "" : " inactive"}"><title>${esc(d.name)}${d.instances.length > 1 ? ` (${inst.id})` : ""}${active ? "" : " — not needed at this population"}</title>
        <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${active ? KIND[d.kind] || "#ccc" : "none"}" stroke="#1f1d1a" stroke-width="${sw * 0.8}" ${active ? "" : `stroke-dasharray="${sw * 3} ${sw * 2}"`}/>
        ${i === 0 || d.instances.length === 1 ? `<circle cx="${x + w / 2}" cy="${y + h / 2}" r="${fs * 0.75}" fill="#fff" stroke="#1f1d1a" stroke-width="${sw * 0.6}"/><text x="${x + w / 2}" y="${y + h / 2}" font-size="${fs}" text-anchor="middle" dominant-baseline="central">${legend.length}</text>` : ""}</a>`;
    }).join("");
  }).join("");
  const c = M.customs, wc = M.western_crossing;
  const t = fs * 1.27;
  const marks = `<g font-size="${fs * 0.9}"><path d="M${c.x} ${c.y - t} l${-t * 0.62} ${t} h${t * 1.24}z" fill="#b3261e"><title>${esc(c.name)} customs (Soviet)</title></path>
      <text x="${c.x + t * 0.85}" y="${c.y - t * 0.2}">${esc(c.name)}</text>
      <path d="M${wc.x} ${wc.y + t} l${-t * 0.62} ${-t} h${t * 1.24}z" fill="#2457c5"><title>western border crossing (approximate)</title></path>
      <text x="${wc.x - t * 0.85}" y="${wc.y + t * 0.8}" text-anchor="end">west (approx.)</text></g>`;
  const bar = scaleBarLength(vw * 0.3), bx = vx + vw * 0.03, by = vy + vh - vh * 0.045;
  const scale = `<g font-size="${fs}"><rect x="${bx - fs * 0.4}" y="${by - fs * 1.2}" width="${bar + fs * 0.8}" height="${fs * 2.9}" fill="#fff" fill-opacity="0.8"/>
      <rect x="${bx}" y="${by - fs * 0.9}" width="${bar / 2}" height="${fs * 0.5}" fill="#1f1d1a"/><rect x="${bx + bar / 2}" y="${by - fs * 0.9}" width="${bar / 2}" height="${fs * 0.5}" fill="#fff" stroke="#1f1d1a" stroke-width="${sw * 0.7}"/>
      <text x="${bx}" y="${by + fs * 0.9}">0</text><text x="${bx + bar}" y="${by + fs * 0.9}" text-anchor="end">${bar >= 1000 ? bar / 1000 + " km" : bar + " m"}</text></g>`;
  const nx = vx + vw - fs * 2.5, ny = vy + fs * 1.2;
  const north = `<g font-size="${fs * 1.1}"><path d="M${nx} ${ny} l${-fs * 0.85} ${fs * 2} h${fs * 1.7}z" fill="#1f1d1a"/><text x="${nx}" y="${ny + fs * 3.3}" text-anchor="middle">N</text></g>`;
  $("#map").innerHTML = `<div class="viewtoggle"><button type="button" data-view="towns" ${view === "towns" ? 'aria-pressed="true"' : ""}>Towns and industry</button><button type="button" data-view="whole" ${view === "whole" ? 'aria-pressed="true"' : ""}>Whole map</button></div>
    <svg viewBox="${vx} ${vy} ${vw} ${vh}" role="img" aria-label="Map of the republic">
      <rect width="${W}" height="${H}" fill="#eef0e4"/>${deps}${river(M.river)}${river(M.tributary)}${border}${shapes}${networks(s, Math.max(k, 0.4))}${marks}${scale}${north}</svg>
    <div class="legend">${Object.entries(DEP).map(([k, c]) => `<span><i style="background:${c};opacity:.5;height:10px"></i>${k}</span>`).join("")}
      <span><i style="background:#b3261e"></i>Soviet border</span><span><i style="background:#2457c5"></i>western border</span><span><i style="background:#6f9fd0"></i>river</span>
      <span>dashed box: not needed at this population</span></div>
    <fieldset class="layers"><legend>Show</legend>${LAYERS.map(l => `<label><input type="checkbox" data-layer="${l.id}" ${shown.has(l.id) ? "checked" : ""}>
      <i style="background:${l.colour}"></i>${l.label}</label>`).join("")}</fieldset>
    <figcaption>1 unit = 1 m, north up, 20 × 20 km ${factLink("gamefiles.world_size", "(map size)")}. River, deposits and borders traced from my screenshots (about ±300 m).
      Networks are a sketch: trees from the sources (Somhasca transformer and the coal power plant; the water works; the sewage works), drawn slightly apart. Faded: not needed at this population.</figcaption>
    <ol class="dlegend">${legend.map((l, k) => `<li value="${k + 1}"><a href="districts/${l.d.id}.html">${esc(l.d.name)}</a>${l.total > 1 ? ` <span class="sub">${l.copies} of ${l.total} needed</span>` : ""}</li>`).join("")}</ol>`;
}

function summary(s) {
  const workers = s.workers;
  const goods = [["Food", "pop.use.food"], ["Meat", "pop.use.meat"], ["Clothes", "pop.use.clothes"], ["Electronics", "pop.use.electronics"], ["Alcohol", "pop.use.alcohol"]];
  const row = (label, val, unit, href, note = "") => `<tr><th>${label}</th><td class="num"><a href="${href}">${val}</a></td><td>${unit}${note ? `<span class="sub">${note}</span>` : ""}</td></tr>`;
  $("#summary").innerHTML = `<table class="data summary"><tbody>
    ${row("Population housed", fmt(s.housed, 0), "citizens", "districts/microdistrict.html", `${s.microdistricts} microdistricts × ${fmt(s.housed / Math.max(1, s.microdistricts), 0)} residents`)}
    ${row("Workers", fmt(workers, 0), "", factHref("pop.ratio"), "population ÷ 1.5")}
    ${row("Jobs per shift", fmt(s.jobs, 0), "", "#counts", "sum of staff of all buildings")}
    ${row("Workers needed", fmt(s.workersNeeded, 0), "", factHref("evid.workers_x3"), "jobs × 3")}
    ${row("Unemployment", s.unemploymentPct === null ? "—" : fmt(s.unemploymentPct, 1) + " %", "", factHref("evid.unemployment_band"), "aim for 5–20 %")}
    ${goods.map(([l, id]) => row(l, fmt(perWorkersPerDay(workers, v(id)), 2), "t/day", factHref(id), `${v(id)} kg per 1,000 workers`)).join("")}
    ${row("Water", fmt(s.water, 0), "m³/day", factHref("water.per_100_citizens"), "1 m³ per 100 citizens (decision 1)")}
    ${row("Sewage", fmt(s.sewage, 0), "m³/day", factHref("pop.wastewater"), "same as water used")}
    ${row("Garbage", fmt(perWorkersPerDay(workers, v("pop.waste.all")), 1), "t/day", factHref("pop.waste.all"), "265 kg per 1,000 workers")}
    ${row("Electricity", "not totalled", "", "missing.html#m-utility.per_building", "network and substations drawn; use per building has no unit in docs/")}
  </tbody></table>
  <p class="sub">${s.unemploymentPct !== null && (s.unemploymentPct < 5 || s.unemploymentPct > 20) ? `<strong class="warn">Unemployment is outside 5–20 %.</strong> Industry is scaled in whole buildings, so small populations get relatively many jobs.` : ""}</p>`;
}

// ---- getting to work: one bus line per workplace (route from districts.json, maths in calc.js)
const YEAR = v("my.setting.year");
const INTERVAL = v("transit.interval_start", "start");
const BUSES = V.vehicles.filter(x => x.id.startsWith("bus") && x.tags["$RESOURCE_TRANSPORT_TYPE"]?.[0]?.[0] === "RESOURCE_TRANSPORT_PASSANGER")
  .map(x => ({ id: x.id, name: x.name, capacity: x.tags["$RESOURCE_CAPACITY"]?.[0]?.[0], speed: x.tags["$MOVEMENT_SPEED"]?.[0]?.[0],
    from: x.tags["$AVAILABLE"]?.[0]?.[0], to: x.tags["$AVAILABLE"]?.[0]?.[1] }));
function busLines(s) {
  const act = activeIds(s);
  const rows = D.networks.bus.filter(l => act.has(l.to)).map(l => {
    const len = polylineLength(l.pts), circuit = 2 * len / 1000;
    const bus = pickBus(BUSES, YEAR, l.jobs_per_shift);
    const n = bus ? lineVehicles(circuit, bus.speed, INTERVAL) : null;
    const d = D.districts.find(x => x.id === l.district);
    const serves = l.serves.map(x => D.districts.find(y => y.id === x));
    return `<tr><td>${serves.map(x => `<a href="districts/${x.id}.html">${esc(x.name)}</a>`).join(", ")}</td><td>${esc(l.town)} town · ${l.stops.length} stops</td>
      <td class="num">${fmt(l.jobs_per_shift, 0)}</td><td class="num">${fmt(circuit, 1)} km</td>
      <td>${bus ? `${esc(bus.name)} <span class="sub">${bus.capacity} seats, ${bus.speed} km/h</span>` : "—"}</td><td class="num">${n ?? "—"}</td></tr>`;
  }).join("");
  $("#buses").innerHTML = `<div class="table-wrap"><table class="data"><thead><tr><th>Workplaces on the line</th><th>Line starts in</th><th class="num">Jobs/shift</th><th class="num">Circuit</th><th>Bus (${YEAR})</th><th class="num">Buses</th></tr></thead>
    <tbody>${rows}</tbody></table></div>
    <p class="sub">Each microdistrict has two bus stops: every home is within ${fmt(Math.min(...v("walk.distance")), 0)} m walk of one ${factLink("walk.distance")}. A line calls at every microdistrict of its town, farthest first, then at its workplaces; workplaces with fewer than 150 jobs per shift share the line of the nearest bigger one.
    Bus: available in ${YEAR}, capacity nearest jobs ÷ 3.5 ${factLink("transit.capacity_fraction", "(1/3–1/4 of the jobs)")}. Buses = 3600 × circuit km ÷ (speed × ${INTERVAL} s interval) ${factLink("transit.vehicles_formula", "(formula)")} ${factLink("transit.interval_start", "(interval)")}, rounded up; the circuit is twice the route.
    Routes are a sketch: two straight legs between stops; speed is the bus's top speed, so these are minimums.</p>`;
}

// ---- food: crops behind the city's food, meat, alcohol and clothes (recipes from the game files)
const amount = (ref, tag, res) => { const b = bld.get(ref), a = b.tags[tag].find(x => x[0] === res); return buildingYield(a[1], b.tags["$WORKERS_NEEDED"][0][0], false); };
const rec = (ref, out, inp, name) => ({ output: amount(ref, "$PRODUCTION", out), inputs: { [name]: amount(ref, "$CONSUMPTION", inp) } });
const R = { food_factory: rec("food_factory", "food", "plants", "Crops"), slaughterhouse: rec("slaughterhouse", "meat", "livestock", "Livestock"),
  livestock_farm: rec("animal_farm", "livestock", "plants", "Crops"), distillery: rec("distillery", "alcohol", "plants", "Crops"),
  fabric_factory: rec("fabric_factory", "fabric", "plants", "Crops"), clothing_factory: rec("clothing_factory", "clothes", "fabric", "Fabric"), field_big: v("fg.field_big") };
const USE = Object.fromEntries(["food", "meat", "alcohol", "clothes"].map(k => [k, v(`pop.use.${k}`)]));
function food(s) {
  const f = foodChain(s.workers, USE, R);
  const fields = s.districts.find(d => d.id === "farmland").groups.find(g => g.ref === "field_big")?.count ?? 0;
  const chem = s.districts.find(d => d.id === "oil").groups.find(g => g.ref === "chemical_plant")?.count ?? 0;
  const chemCrops = chem * amount("chemical_plant", "$CONSUMPTION", "plants");
  const row = (l, amt, crops, ids) => `<tr><td>${l}</td><td class="num">${fmt(amt, 2)} t</td><td class="num">${fmt(crops, 1)} t</td><td>${ids.map(id => factLink(id)).join(" ")}</td></tr>`;
  $("#food").innerHTML = `<div class="table-wrap"><table class="data"><thead><tr><th>Need</th><th class="num">Per day</th><th class="num">Crops per day</th><th>Sources</th></tr></thead><tbody>
    ${row("Food", f.food, f.crops.food, ["pop.use.food"])}
    ${row("Meat (via livestock)", f.meat, f.crops.meat, ["pop.use.meat"])}
    ${row("Alcohol", f.alcohol, f.crops.alcohol, ["pop.use.alcohol"])}
    ${row("Clothes (via fabric)", f.clothes, f.crops.clothes, ["pop.use.clothes"])}
    <tr><td>Chemicals (${chem} plants, full staff)</td><td class="num">—</td><td class="num">${fmt(chemCrops, 1)} t</td><td><a href="#yields">yields</a></td></tr>
    </tbody><tfoot><tr><th>Crops</th><th></th><th class="num">${fmt(f.cropsTotal + chemCrops, 1)} t</th><th></th></tr></tfoot></table></div>
    <p><strong>${fields} big fields</strong> at ${fmt(Y("field_big:plants"), 2)} t per field a day (see <a href="#yields">yields</a>). Stats Handbook (decision 19): ${v("farm.yield_noseasons")} t/ha per harvest × ${v("farm.field_sizes", "big")} ha ÷ ${v("farm.xls_constants", "growth_days")} days
    ${factLink("farm.yield_noseasons")} ${factLink("farm.field_sizes")} ${factLink("farm.xls_constants")}. Best case: 100% fertility, machines, no days lost between harvests.
    The Factory Guide's 300 t a year per big field would need ${Math.ceil((f.cropsTotal + chemCrops) / R.field_big.output)} ${factLink("fg.field_big")}. Fields worked with machines need no workers ${factLink("ind.farms_no_workers")}.</p>
    <p class="sub">Crops = need ÷ recipe output × crops in the recipe, game files (meat: livestock first, clothes: fabric first). Fields = crops per day ÷ yield per field, rounded up.</p>`;
}

// ---- yields per resource: defaults from the game files and facts, correctable (kept in this browser only)
const YKEY = "zezkiya-yields";
let corrected = {};
try { corrected = JSON.parse(localStorage.getItem(YKEY)) || {}; } catch { /* unreadable: use the defaults */ }
const RES = { rawcoal: "Coal ore", rawiron: "Iron ore", coal: "Coal", iron: "Iron", plants: "Crops", mcomponents: "Mechanical components",
  ecomponents: "Electronic components", eletronics: "Electronics", prefabpanels: "Prefab panels" };
const SKIP = new Set(["water_treatment_big", "sewage_treatment_big", "sewage_treatment_small", "powerplant_coal_v2", "production_vehicle", "farm_large"]);
const FLAT = new Set(["water_well_big", "oil_mine"]);
const MINES = new Set(["coal_mine", "iron_mine"]);
const YROWS = [...new Set(D.districts.flatMap(d => d.buildings.map(b => b.ref)))].filter(r => r && !SKIP.has(r) && bld.get(r).tags["$PRODUCTION"]).flatMap(ref => {
  const b = bld.get(ref), w = b.tags["$WORKERS_NEEDED"]?.[0]?.[0];
  return b.tags["$PRODUCTION"].map(([res, rate]) => ({ key: `${ref}:${res}`, ref, name: b.name, res: RES[res] || res[0].toUpperCase() + res.slice(1), unit: res === "water" ? "m³" : "t",
    def: buildingYield(rate, w, FLAT.has(ref)), how: (FLAT.has(ref) ? `$PRODUCTION ${rate}` : `${rate} × ${w} workers`) + `, ${esc(ref)}.ini` + (MINES.has(ref) ? "; full deposit quality" : ""),
    facts: ref === "oil_mine" ? ["ingame.pumpjack_best"] : MINES.has(ref) ? ["ind.mines_100pct"] : [] }));
});
YROWS.push({ key: "field_big:plants", ref: "field_big", name: bld.get("field_big").name, res: "Crops", unit: "t",
  def: fieldYield(v("farm.yield_noseasons"), v("farm.field_sizes", "big"), v("farm.xls_constants", "growth_days")), how: "t/ha × ha ÷ days per harvest; best case",
  facts: ["farm.yield_noseasons", "farm.field_sizes", "farm.xls_constants"] });
YROWS.sort((a, b) => a.res.localeCompare(b.res));
const YDEF = new Map(YROWS.map(r => [r.key, r.def]));
const Y = key => pickYield(corrected[key], YDEF.get(key));
// Buildings whose count follows a yield: [row key, city need per worker]
const one = foodChain(1, USE, R);
const SIZED = { "field_big:plants": one.cropsTotal, "food_factory:food": one.food, "slaughterhouse:meat": one.meat, "animal_farm:livestock": one.livestock,
  "distillery:alcohol": one.alcohol, "fabric_factory:fabric": one.fabric, "clothing_factory:clothes": one.clothes };
// Plants whose output follows what other plants use (game files, full staff), users before producers.
const usedBy = res => Object.fromEntries([...new Set(D.districts.flatMap(d => d.buildings.map(b => b.ref)))].filter(r => r && r !== "production_vehicle" && bld.get(r).tags["$WORKERS_NEEDED"]
  && (bld.get(r).tags["$CONSUMPTION"] || []).some(x => x[0] === res)).map(r => [r, amount(r, "$CONSUMPTION", res)]));
const FED = [["chemical_plant:chemicals", usedBy("chemicals")], ["woodcutting_post:wood", usedBy("wood")], ["oil_mine:oil", usedBy("oil")],
  ["field_big:plants", { chemical_plant: amount("chemical_plant", "$CONSUMPTION", "plants") }]];
const follows = new Set([...Object.keys(SIZED), ...FED.map(f => f[0]), "water_well_big:water"]);
const ref = key => key.split(":")[0];
function params() {
  const city = Object.keys(SIZED).filter(k => k !== "field_big:plants").map(k => ({ ref: ref(k), yield: Y(k), perWorker: SIZED[k] }));
  return { ...P, wellOutput: Y("water_well_big:water"), chain: [...city, ...FED.map(([k, use]) => ({ ref: ref(k), yield: Y(k), perWorker: SIZED[k] || 0, use }))] };
}
function yields(s) {
  const count = r => s.districts.reduce((n, d) => n + d.copies * d.groups.filter(g => g.ref === r).reduce((a, g) => a + g.count, 0), 0);
  $("#yields").innerHTML = `<div class="table-wrap"><table class="data"><thead><tr><th>Resource</th><th>Building</th><th class="num">Yield per building a day</th><th class="num">Default</th><th class="num">In plan</th><th class="num">Total a day</th><th>Where the default comes from</th></tr></thead><tbody>
    ${YROWS.map(r => { const n = count(r.ref), ch = Y(r.key) !== r.def; return `<tr class="${ch ? "changed" : ""}"><td>${esc(r.res)}</td><td>${esc(r.name)}<span class="sub">${follows.has(r.key) ? "count follows the yield" : ""}</span></td>
      <td class="num"><input type="number" min="0" step="any" data-y="${esc(r.key)}" value="${+Y(r.key).toFixed(3)}" aria-label="${esc(r.res)} per ${esc(r.name)} a day"> ${r.unit}</td>
      <td class="num">${fmt(r.def, 2)}</td><td class="num">${n}</td><td class="num">${fmt(n * Y(r.key), 1)} ${r.unit}</td><td class="sub">${r.how} ${r.facts.map(f => factLink(f)).join(" ")}</td></tr>`; }).join("")}
    </tbody></table></div>
    <p><button type="button" id="yreset" ${Object.keys(corrected).length ? "" : "disabled"}>Reset all to defaults</button></p>
    <p class="sub">Type over a yield to correct it; an empty or zero value goes back to the default. Corrections stay in this browser. Where the count follows the yield (fields, food chain, chemical plants, woodcutting posts, pumpjacks, wells) the numbers on this page change;
    the drawn map and district plans keep the defaults. Everything is at full staff. Power and vehicles are left out: their units are not in docs/.</p>`;
}
$("#yields").addEventListener("change", e => {
  const key = e.target.dataset.y;
  if (!key) return;
  const val = parseFloat(e.target.value);
  if (pickYield(val, null) === null || val === +YDEF.get(key).toFixed(3)) delete corrected[key]; else corrected[key] = val;
  saveYields();
});
$("#yields").addEventListener("click", e => { if (e.target.id === "yreset") { corrected = {}; saveYields(); } });
function saveYields() {
  try { localStorage.setItem(YKEY, JSON.stringify(corrected)); } catch { /* not kept */ }
  update();
}

// ---- exports (decision 18)
const EXPORTS = [["profit.bitumen", "oil_rafinery_v2", "Oil refinery: bitumen"], ["profit.fuel", "oil_rafinery_v2", "Oil refinery: fuel"],
  ["profit.iron_ore", "iron_mine", "Iron mine: iron ore"], ["profit.steel", "steel_mill_v2", "Steel mill: steel"]];
function exports_(s) {
  const count = ref => s.districts.reduce((n, d) => n + d.copies * d.groups.filter(g => g.ref === ref).reduce((a, g) => a + g.count, 0), 0);
  $("#exports").innerHTML = `<div class="table-wrap"><table class="data"><thead><tr><th>Export</th><th class="num">Factories in the plan</th><th class="num">Profit per factory a day</th><th class="num">Per worker</th></tr></thead><tbody>
    ${EXPORTS.map(([id, ref, l]) => `<tr><td>${l}</td><td class="num">${count(ref)}</td><td class="num"><a href="${factHref(id)}">${fmt(v(id, "per_factory"), 0)}</a></td><td class="num">${fmt(v(id, "per_worker"), 1)}</td></tr>`).join("")}
    </tbody></table></div>
    <p class="sub">Factory Guide, 1960 prices, all inputs imported; the plan also uses some of these itself, and prices in a 1970 game differ, so this ranks the options rather than predicting income.
    Fuel and bitumen come from the same refinery. Exports go by rail through Somhasca (decision 18). How much to sell is open ${`<a href="missing.html#m-export.amounts">(missing data)</a>`}.</p>`;
}

function counts(s) {
  $("#counts").innerHTML = `<div class="table-wrap"><table class="data"><thead><tr><th>District</th><th class="num">Copies</th><th>Buildings (per copy)</th><th class="num">Staff/shift</th></tr></thead><tbody>
    ${s.districts.map(d => `<tr class="${d.copies ? "" : "muted"}"><td><a href="districts/${d.id}.html">${esc(d.name)}</a></td><td class="num">${d.copies}</td>
      <td>${d.groups.filter(g => g.count > 0).map(g => `${g.count} × ${esc(g.name)}`).join(", ") || "—"}</td><td class="num">${fmt(d.staff, 0)}</td></tr>`).join("")}
    </tbody></table></div>`;
}

$("#rules").innerHTML = `<ul>
  <li>Microdistricts = population ÷ ${fmt(s0().housed / Math.max(1, s0().microdistricts), 0)} residents each, rounded up ${factLink("check.residents_tag", "(residents per block)")}.</li>
  <li>Water wells = water per day ÷ ${wellOutput} m³ per big well (or your corrected yield) ${factLink("water.per_100_citizens", "(decision 1)")}; water treatment = population ÷ ${fmt(P.wtpBigPop)} ${factLink("water.wtp_big_pop")}; sewage = big plants (${fmt(P.stpBigPop)}) plus a small one (${fmt(P.stpSmallPop)}) ${factLink("water.stp_big_pop")}.</li>
  <li>Industry and waste buildings = their count in the 50,000 plan × population ÷ ${fmt(D.summary.residents)}, rounded up.</li>
  <li>Food-chain factories = city need ÷ <a href="#yields">yield</a>; chemical plants, woodcutting posts and pumpjacks = what the plants use ÷ yield; fields = both ÷ yield; rounded up.</li>
  <li>Town centre, customs, export point, airport and waste transfer: one each; secret police in the centre scale with the population (7 per 1,000 workers ${factLink("pop.need.secret_police")}).</li>
  <li>Two towns (decision 15): ${D.summary.towns.main} microdistricts by Somhasca and ${D.summary.towns.east} by the heavy industry, so every workplace is within 2 km of homes ${factLink("evid.commute_2km")}. The slider fills the main town first.</li>
  <li>Workers = population ÷ 1.5 ${factLink("pop.ratio")}; workers needed = jobs × 3 ${factLink("evid.workers_x3")}.</li></ul>`;

function s0() { return scalePlan(GOAL, D.districts, P); }
function update() {
  const pop = +$("#pop").value;
  $("#popout").textContent = fmt(pop, 0);
  const s = scalePlan(pop, D.districts, params());
  map(s); summary(s); counts(s); busLines(s); food(s); yields(s); exports_(s);
}
$("#pop").addEventListener("input", update);
$("#map").addEventListener("click", e => {
  const b = e.target.closest("button[data-view]");
  if (b) { view = b.dataset.view; update(); }
});
$("#map").addEventListener("change", e => {
  const l = e.target.dataset.layer;
  if (!l) return;
  e.target.checked ? shown.add(l) : shown.delete(l);
  update();
});
update();
