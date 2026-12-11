// Production: for the step you are at, every good the plan makes and uses a day, with what is left over or short;
// the yields (correctable), how each chain moves its goods, the food behind the city and the exports. Maths in calc.js.
import { $, esc, load, fmt, factLink, factHref, BASE } from "./common.js";
import { buildingYield, foodChain, pickYield, perWorkersPerDay, goodsBalance, plasticFromSeparationPerDay } from "./calc.js";
import { stepModel, YKEY } from "./step.js";

const [D, F, B, V] = await Promise.all([load("data/districts.json"), load("data/facts.json"), load("data/buildings.json"), load("data/vehicles.json")]);
const SM = stepModel({ D, F, B, V }), { PM, LM, MD, MD_RES, N_MAX } = SM;
const { amount, R, USE, YROWS, YDEF, follows } = PM;
const fact = new Map(F.facts.map(f => [f.id, f])), v = (id, k) => (k ? fact.get(id).value[k] : fact.get(id).value);
const bld = new Map(B.buildings.map(b => [b.id, b]));
const linesOf = s => SM.linesFor(s);

// the step, shared with the Next step page
const NKEY = "zezkiya-next-md", clamp = n => Math.min(N_MAX, Math.max(1, Math.round(n) || 1));
let n = clamp(+new URLSearchParams(location.search).get("md") || +localStorage.getItem(NKEY) || 1);
let corrected = {};
try { corrected = JSON.parse(localStorage.getItem(YKEY)) || {}; } catch { /* unreadable: use the defaults */ }
SM.setYields(corrected);
const Y = key => pickYield(corrected[key], YDEF.get(key));
function saveYields() {
  SM.setYields(corrected);
  try { localStorage.setItem(YKEY, JSON.stringify(corrected)); } catch { /* not kept */ }
  render();
}

// ---- the balance: what each building makes and uses a day at full staff (game files), with the corrected yields
const keep = res => !["water", "usagewater", "eletric"].includes(res) && !res.startsWith("waste");
const FLAT = new Set(["water_well_big", "oil_mine"]);
// inputs the plan buys at Somhasca even though it makes them: the chemical plants' gravel (decision 23, TRUCK GRAVEL 1)
const BOUGHT = { chemical_plant: ["gravel"] };
// recycling runs on what the separation recovers from the city's garbage (decision 51), not at full staff:
// t a day = workers ÷ 1,000 × kg per 1,000 workers × % recovered ÷ 1,000, × output per t of scrap (game files), shared over the plants.
// Gravel recycling runs on construction waste the plan does not count (decisions 51, 57): left out.
const RECYCLE = { waste_steelrecycling: ["steel", "waste_steel", "pop.waste.metal", "metal"], waste_plasticrecycling: ["plastics", "waste_plastic", "pop.waste.plastic", "plastic"] };
let city = { workers: 0, recyclers: {} };
function rates(ref) {
  if (ref === "farm_large" || ref === "waste_gravelrecycling") return null;     // crops are counted at the fields; gravel recycling: above
  if (RECYCLE[ref]) {
    const [out, scrap, kg, pct] = RECYCLE[ref], t = bld.get(ref).tags, k = city.recyclers[ref] || 1;
    const per = (t["$PRODUCTION"].find(x => x[0] === out)[1]) / (t["$CONSUMPTION"].find(x => x[0] === scrap)[1]);
    const full = buildingYield(t["$PRODUCTION"].find(x => x[0] === out)[1], t["$WORKERS_NEEDED"][0][0], false);
    return { made: [[out, Math.min(full, plasticFromSeparationPerDay(city.workers, v(kg), v("waste.separation_general_pct", pct)) * per / k)]] };
  }
  if (ref === "field_big") return { made: [["plants", Y("field_big:plants")]] };
  const t = bld.get(ref)?.tags;
  if (!t) return null;
  const prod = (t["$PRODUCTION"] || []).filter(([r]) => keep(r)), cons = (t["$CONSUMPTION"] || []).filter(([r]) => keep(r));
  if (ref === "production_vehicle") return { unknown: [...prod, ...cons].map(([r]) => r) };   // its rate is missing data (cars.plant_rate)
  const w = t["$WORKERS_NEEDED"]?.[0]?.[0], per = rate => buildingYield(rate, w, FLAT.has(ref) || !w);
  // a corrected yield scales what the building makes and what it uses alike
  const k0 = prod.length ? `${ref}:${prod[0][0]}` : null, k = k0 && YDEF.has(k0) ? Y(k0) / YDEF.get(k0) : 1;
  return { made: prod.map(([r, rate]) => [r, YDEF.has(`${ref}:${r}`) ? Y(`${ref}:${r}`) : per(rate) * k]), used: cons.map(([r, rate]) => [r, per(rate) * k]), bought: BOUGHT[ref] || [] };
}
const GROUPS = [["Food and drink", ["plants", "livestock", "food", "meat", "alcohol"]], ["Clothes", ["fabric", "clothes"]],
  ["Iron, coal and steel", ["rawiron", "iron", "rawcoal", "coal", "steel", "mcomponents"]], ["Oil and chemicals", ["oil", "fuel", "bitumen", "chemicals", "plastics"]],
  ["Electronics and cars", ["ecomponents", "eletronics", "vehicles"]], ["Building materials", ["wood", "boards", "rawgravel", "gravel", "bricks", "cement", "concrete", "prefabpanels", "asphalt"]]];
const CITY = { food: "pop.use.food", meat: "pop.use.meat", alcohol: "pop.use.alcohol", clothes: "pop.use.clothes", eletronics: "pop.use.electronics" };
// sold flat out: the exports (decisions 18, 26, 56 and 58; see Exports below). A good nobody in the plan uses yet is not made.
const SOLD = new Set(["fuel", "bitumen", "iron", "steel", "chemicals", "cement", "bricks", "boards", "prefabpanels", "asphalt"]);
// a remark on a good's row
const NOTE = { gravel: "Gravel recycling not counted: it runs on construction waste the plan does not count (decisions 51, 57).",
  concrete: "No customs house takes concrete (game files), so the plant stands still until construction uses it." };
// goods a building with an unknown rate uses (the car plant): counted as 0, so their need is understated
const unknownUse = plan => plan.filter(p => p.n > 0 && rates(p.ref)?.unknown).flatMap(p => (bld.get(p.ref).tags["$CONSUMPTION"] || []).map(([r]) => r));
const bName = ref => ref === "citizens" ? "citizens" : (bld.get(ref)?.name || ref).trim();
function balance(s) {
  const plan = s.districts.flatMap(d => d.groups.map(g => ({ ref: g.ref, n: g.count * d.copies })));
  city = { workers: s.workers, recyclers: Object.fromEntries(Object.keys(RECYCLE).map(r => [r, plan.filter(p => p.ref === r).reduce((t, p) => t + p.n, 0)])) };
  const use = Object.fromEntries(Object.entries(CITY).map(([r, id]) => [r, perWorkersPerDay(s.workers, v(id))]));
  const rows = new Map(goodsBalance(plan, rates, use, SOLD).map(r => [r.res, r]));
  const pct = u => `${Math.round(u * 100)} %`;
  const madeBy = list => list.map(x => `${x.n} × ${esc(bName(x.ref))} <span class="t">${fmt(x.t, x.cap < 1 ? 2 : 1)}${x.u < 0.995 ? ` of ${fmt(x.cap, x.cap < 1 ? 2 : 1)}` : ""}</span>${x.u < x.need - 0.005 ? ` <span class="chip warn">short of input: ${pct(x.u)}</span>` : x.need < 0.005 ? "" : x.need < 0.95 ? ` <span class="chip">needed: ${pct(x.need)}</span>` : ""}`).join("<br>");
  const usedBy = list => list.filter(x => x.full > 1e-9 || x.bought).map(x => `${x.ref === "citizens" ? "" : `${x.n} × `}${esc(bName(x.ref))} <span class="t">${fmt(x.t, x.full < 1 ? 2 : 1)}${x.t < x.full - 0.05 ? ` of ${fmt(x.full, 1)}` : ""}</span>${x.bought ? ` <span class="chip">imported</span>` : ""}`).join("<br>");
  const note = res => NOTE[res] ? `<span class="sub">${NOTE[res]}</span>` : "";
  const cell = r => {
    if (r.unknown.length && !r.made && !r.used) return `<span class="sub">rate unknown <a href="missing.html#m-cars.plant_rate">(missing data)</a></span>`;
    if (r.imported > 0.05 && !r.makers.length) return `<span class="bal short">${fmt(r.imported, 1)}</span><span class="sub">not made in the plan: import</span>`;
    if (r.short > 0.05) return `<span class="bal short">−${fmt(r.short, 1)}</span><span class="sub">short: its users run below capacity</span>`;
    if (r.makers.length && !r.users.length && r.made < 0.05) return `<span class="bal even">0</span><span class="sub">no user yet: the plant stands still</span>`;
    if (r.balance > 0.05) return `<span class="bal more">+${fmt(r.balance, 1)}</span><span class="sub">${SOLD.has(r.res) ? "exported" : "left over"}</span>`;
    return `<span class="bal even">0</span>`;
  };
  // buildings short of input (the plan does not make enough of something), and buildings bigger than the need
  const by = new Map();
  for (const r of rows.values()) for (const x of r.makers) if (!by.has(x.ref)) by.set(x.ref, x);
  const short = new Map();
  for (const r of rows.values()) for (const x of r.users) if (x.ref !== "citizens" && !x.bought && x.want > 0 && x.got < x.want - 1e-6) {
    const was = short.get(x.ref);
    if (!was || x.got / x.want < was.share) short.set(x.ref, { n: x.n, share: x.got / x.want, res: r.res, u: x.u });
  }
  const lacking = [...short].filter(([, l]) => l.share < 0.995).sort((a, b) => a[1].share - b[1].share);
  const idle = [...by].filter(([ref, x]) => x.need < 0.95 && !short.has(ref) && !RECYCLE[ref]).sort((a, b) => a[1].need - b[1].need);
  const forCars = new Set(unknownUse(plan)), feedsCars = ref => (bld.get(ref)?.tags["$PRODUCTION"] || []).some(([r]) => forCars.has(r));
  $("#slow").innerHTML = lacking.length ? `<h2>Short of input</h2><ul class="slow">${lacking.map(([ref, l]) => `<li><strong>${l.n} × ${esc(bName(ref))}</strong> gets ${pct(l.share)} of the ${esc(goodsName(l.res))} it needs</li>`).join("")}</ul>` : "";
  $("#idle").innerHTML = idle.length ? `<div class="table-wrap"><table class="data"><thead><tr><th>Buildings</th><th class="num">Needed</th><th class="num">t a day</th></tr></thead><tbody>
    ${idle.map(([ref, x]) => `<tr><td>${x.n} × ${esc(bName(ref))}${feedsCars(ref) ? ` <span class="sub">and the car plant, amount unknown</span>` : ""}</td><td class="num">${x.need < 0.005 ? "no user yet" : pct(x.need)}</td><td class="num">${fmt(x.t, x.cap < 1 ? 2 : 1)} of ${fmt(x.cap, x.cap < 1 ? 2 : 1)}</td></tr>`).join("")}</tbody></table></div>
    <p class="sub">One factory makes more than the town uses. Give it fewer workers, or sell the rest.</p>` : `<p>None at this step.</p>`;
  $("#idle-n").textContent = idle.length ? `(${idle.length})` : "";
  $("#balance").innerHTML = GROUPS.map(([title, goods]) => {
    const list = goods.map(g => rows.get(g)).filter(r => r && (r.made || r.used || r.imported || r.unknown.length || r.makers.length));
    if (!list.length) return "";
    return `<h2>${title}</h2><div class="table-wrap"><table class="data bal-table"><thead><tr><th>Good</th><th class="num">Made</th><th class="num">Used</th><th class="num">Balance</th><th>Made by</th><th>Used by</th></tr></thead><tbody>
      ${list.map(r => `<tr><td><strong>${esc(goodsName(r.res))}</strong></td><td class="num">${r.made ? fmt(r.made, 1) : "—"}</td><td class="num">${r.used ? fmt(r.used, 1) : "—"}</td><td class="num">${cell(r)}</td>
        <td class="who">${madeBy(r.makers) || "—"}${note(r.res)}</td><td class="who">${usedBy(r.users) || "—"}${r.unknown.length ? `<span class="sub">and ${esc(r.unknown.map(bName).join(", "))}: amount unknown, not counted</span>` : ""}</td></tr>`).join("")}
      </tbody></table></div>`;
  }).join("");
}

function stepper() {
  const inst = MD.instances[n - 1];
  $("#stepper").innerHTML = `<button type="button" data-go="-1" ${n <= 1 ? "disabled" : ""} aria-label="One microdistrict fewer">‹</button>
    <div class="now"><span class="big">${n}</span> microdistrict${n === 1 ? "" : "s"}<span class="sub">${fmt(n * MD_RES, 0)} citizens · tonnes a day</span></div>
    <button type="button" data-go="1" ${n >= N_MAX ? "disabled" : ""} aria-label="One microdistrict more">›</button>`;
}
function render() {
  localStorage.setItem(NKEY, n);
  const url = new URL(location.href); url.searchParams.set("md", n); history.replaceState(null, "", url);
  const s = SM.planAt(n);
  stepper(); balance(s); yields(s); chains(s); food(s); exports_(s);
}

// ---- food: crops behind the city's food, meat, alcohol and clothes (recipes from the game files)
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


function yields(s) {
  const count = r => s.districts.reduce((n, d) => n + d.copies * d.groups.filter(g => g.ref === r).reduce((a, g) => a + g.count, 0), 0);
  $("#yields").innerHTML = `<div class="table-wrap"><table class="data"><thead><tr><th>Resource</th><th>Building</th><th class="num">Yield per building a day</th><th class="num">Default</th><th class="num">In plan</th><th class="num">Total a day</th><th>Where the default comes from</th></tr></thead><tbody>
    ${YROWS.map(r => { const n = count(r.ref), ch = Y(r.key) !== r.def; return `<tr class="${ch ? "changed" : ""}"><td>${esc(r.res)}</td><td>${esc(r.name)}<span class="sub">${follows.has(r.key) ? "count follows the yield" : RECYCLE[r.ref] || r.ref === "waste_gravelrecycling" ? "the balance counts the recovered garbage instead" : ""}</span></td>
      <td class="num"><input type="number" min="0" step="any" data-y="${esc(r.key)}" value="${+Y(r.key).toFixed(3)}" aria-label="${esc(r.res)} per ${esc(r.name)} a day"> ${r.unit}</td>
      <td class="num">${fmt(r.def, 2)}</td><td class="num">${n}</td><td class="num">${fmt(n * Y(r.key), 1)} ${r.unit}</td><td class="sub">${r.how} ${r.facts.map(f => factLink(f)).join(" ")}</td></tr>`; }).join("")}
    </tbody></table></div>
    <p><button type="button" id="yreset" ${Object.keys(corrected).length ? "" : "disabled"}>Reset all to defaults</button></p>
    <p class="sub">Type over a yield to correct it; empty or 0 restores the default. Kept in this browser. Where the count follows the yield, the plan's counts change on every page except the district pages.</p>`;
}
$("#yields").addEventListener("change", e => {
  const key = e.target.dataset.y;
  if (!key) return;
  const val = parseFloat(e.target.value);
  if (pickYield(val, null) === null || val === +YDEF.get(key).toFixed(3)) delete corrected[key]; else corrected[key] = val;
  saveYields();
});
$("#yields").addEventListener("click", e => { if (e.target.id === "yreset") { corrected = {}; saveYields(); } });


// ---- exports (decision 18)
const EXPORTS = [["profit.bitumen", "oil_rafinery_v2", "Oil refinery: bitumen"], ["profit.fuel", "oil_rafinery_v2", "Oil refinery: fuel"],
  ["profit.iron_ore", "iron_mine", "Iron mine: iron ore"], ["profit.iron_processing", "iron_processing", "Iron processing: iron (from that ore)"], ["profit.steel", "steel_mill_v2", "Steel mill: steel"], ["profit.chemicals", "chemical_plant", "Chemical plant: chemicals (what the town does not use, decision 56)"],
  ["profit.cement", "cement_plant_v3", "Cement plant: cement (what concrete and panels do not use, decision 58)"], ["profit.bricks", "brick_factory_v2", "Brick factory: bricks"],
  ["profit.boards", "sawmill", "Sawmill: boards"], ["profit.prefab_panels", "panels_factory_v3", "Prefab panels factory: panels"], [null, "asphalt_plant", "Asphalt plant: asphalt"]];
function exports_(s) {
  const count = ref => s.districts.reduce((n, d) => n + d.copies * d.groups.filter(g => g.ref === ref).reduce((a, g) => a + g.count, 0), 0);
  const inPlan = ([id, ref]) => id ? count(ref) * v(id, "per_factory") : 0, total = EXPORTS.reduce((t, e) => t + inPlan(e), 0);
  const unknown = `<a href="missing.html#m-profit.asphalt">unknown</a>`;
  $("#exports").innerHTML = `<div class="table-wrap"><table class="data"><thead><tr><th>Export</th><th class="num">Factories in the plan</th><th class="num">Profit per factory a day</th><th class="num">Per worker</th><th class="num">Profit a day in the plan</th></tr></thead><tbody>
    ${EXPORTS.map(e => { const [id, ref, l] = e; return `<tr><td>${l}</td><td class="num">${count(ref)}</td><td class="num">${id ? `<a href="${factHref(id)}">${fmt(v(id, "per_factory"), 0)}</a>` : unknown}</td><td class="num">${id ? fmt(v(id, "per_worker"), 1) : "—"}</td><td class="num">${id ? fmt(inPlan(e), 0) : "—"}</td></tr>`; }).join("")}
    <tr><th colspan="4">Total</th><td class="num"><strong>${fmt(total, 0)}</strong></td></tr>
    </tbody></table></div>
    <p class="sub">Profit a day = factories × profit per factory (Factory Guide, 1960 prices, all inputs imported). It ranks the exports; it does not predict income. The two refinery rows are one refinery; the mine and processing rows are one chain (decision 26). How much to sell is open <a href="missing.html#m-export.amounts">(missing data)</a>.</p>`;
}


// ---- production chains: what each stage uses and makes (game files), and how it moves on (the plan's lines; gaps said plainly)
const GOODS = { rawcoal: "raw coal", plants: "crops", rawiron: "iron ore", rawgravel: "raw gravel", ecomponents: "electrical components", mcomponents: "mechanical components", eletronics: "electronics", eletric: "electricity", prefabpanels: "prefab panels", vehicles: "cars" };
const goodsName = id => GOODS[id] || id;
const LINE = n => ({ line: n }), CONV = (d, from, to, kind = "conveyor") => ({ link: kind, d, from, to }), UNKNOWN = (t, id = "cars.plant_rate") => ({ unknown: t, id });
const CHAINS = [
  { name: "Food, meat and alcohol", end: "the shops in the microdistricts", stages: [
    { d: "farmland", refs: ["field_big", "farm_large"], to: "food processing", via: [LINE("TRUCK CROPS 1"), LINE("TRAIN CROPS 1")] },
    { d: "food", refs: ["food_factory", "distillery"], to: "the warehouse in the town supply hub", via: [LINE("TRUCK CROPS 2"), LINE("TRUCK FOOD 1")] },
    { d: "food", refs: ["animal_farm"], to: "the slaughterhouse next door", via: [LINE("TRUCK CROPS 2"), LINE("TRUCK LIVESTOCK 1")] },
    { d: "food", refs: ["slaughterhouse"], to: "the meat storage in the town supply hub", via: [LINE("TRUCK MEAT 1")] },
    { d: "supply", refs: ["warehouse_covered_combined", "storage_meat"], to: "the shops and pubs", via: [LINE("TRUCK SHOPS 1"), LINE("TRUCK SHOPS 3")] }] },
  { name: "Clothes", end: "the shops in the microdistricts", stages: [
    { d: "light", refs: ["fabric_factory"], to: "the clothing factory next door", via: [LINE("TRUCK CROPS 3"), LINE("TRUCK CHEMICALS 2"), LINE("TRUCK FABRIC 1")] },
    { d: "light", refs: ["clothing_factory"], to: "the town supply hub, then the shops", via: [LINE("TRUCK CLOTHES 1"), LINE("TRUCK SHOPS 1")] }] },
  { name: "Electronics", end: "the shops and the car plant", stages: [
    { d: "light", refs: ["eletronic_components_factory"], to: "the electronics assembly hall", via: [LINE("TRUCK PLASTICS 1"), LINE("TRUCK CHEMICALS 2"), LINE("TRUCK STEEL 1"), LINE("TRUCK PARTS 1")] },
    { d: "light", refs: ["eletronic_factory"], to: "the town supply hub, then the shops", via: [LINE("TRUCK MCOMP 1"), LINE("TRUCK ELECTRONICS 1"), LINE("TRUCK SHOPS 2")] }] },
  { name: "Iron and steel", end: "Somhasca customs (export)", stages: [
    { d: "heavy", refs: ["iron_mine", "storage_rumble_big"], to: "the processing plants", via: [CONV("heavy", "iron_mine", "storage_rumble_big|ore storage", "direct"), CONV("heavy", "storage_rumble_big|ore storage", "iron_processing")] },
    { d: "heavy", refs: ["iron_processing"], to: "the steel mills and Somhasca", via: [CONV("heavy", "iron_processing", "steel_mill_v2"), CONV("heavy", "iron_processing", "storage_rumble_big|iron storage"), CONV("heavy", "storage_rumble_big|iron storage", "rail_station_rumble_loading_v2"), LINE("TRAIN IRON 1")] },
    { d: "coal", refs: ["coal_mine", "coal_processing"], to: "the heavy industry", via: [CONV("coal", "coal_mine", "storage_rumble_big|ore storage", "direct"), CONV("coal", "storage_rumble_big|ore storage", "coal_processing"), CONV("coal", "coal_processing", "storage_rumble_big|coal storage"), CONV("coal", "storage_rumble_big|coal storage", "rail_station_rumble_loading_v2"), LINE("TRAIN COAL 1")] },
    { d: "heavy", refs: ["powerplant_coal_v2"], to: "the power grid", via: [CONV("heavy", "powerplant_coal_v2", "rail_station_rumble_unloading_v2")] },
    { d: "heavy", refs: ["steel_mill_v2"], to: "Somhasca and the light industry", via: [CONV("heavy", "steel_mill_v2", "rail_station_rumble_unloading_v2"), LINE("TRAIN STEEL 1"), LINE("TRUCK STEEL 1")] },
    { d: "heavy", refs: ["mechanical_components_factory"], to: "the light industry", via: [LINE("TRUCK MCOMP 1")] }] },
  { name: "Oil: fuel, bitumen, plastics and chemicals", end: "Somhasca customs (fuel, bitumen, chemicals left over); the light industry, water and sewage treatment", stages: [
    { d: "oilfield", refs: ["oil_mine"], to: "the oil district", via: [CONV("oilfield", "oil_storage", "rail_pumping_station", "pipe"), LINE("TRAIN OIL 1")] },
    { d: "oil", refs: ["oil_rafinery_v2"], to: "Somhasca", via: [CONV("oil", "oil_storage", "oil_rafinery_v2", "pipe"), LINE("TRAIN FUEL 1"), LINE("TRAIN BITUMEN 1")] },
    { d: "oil", refs: ["chemical_plant"], to: "the fabric factory, plastics factory, water and sewage treatment, and Somhasca", via: [LINE("TRUCK CRUDE 1"), LINE("TRUCK GRAVEL 1"), LINE("TRUCK CROPS 4"), LINE("TRUCK WOOD 1"), LINE("TRUCK CHEMICALS 1"), LINE("TRUCK CHEMICALS 2"), LINE("TRUCK CHEMICALS 3"), LINE("TRUCK CHEMICALS 4"), LINE("TRUCK CHEMICALS 5")] },
    { d: "oil", refs: ["plastics_factory"], to: "the light industry", via: [LINE("TRUCK CRUDE 1"), LINE("TRUCK CHEMICALS 1"), LINE("TRUCK PLASTICS 1")] }] },
  { name: "Building materials", end: "Somhasca customs (export, decision 58)", stages: [
    { d: "materials", refs: ["woodcutting_post", "sawmill"], to: "the chemical plants and Somhasca", via: [LINE("TRUCK WOOD 1"), LINE("TRUCK BOARDS 1")] },
    { d: "materials", refs: ["gravel_processing"], to: "the cement, concrete, panel and asphalt plants", via: [UNKNOWN("raw gravel in and gravel on to the plants: waiting for a gravel deposit", "map.gravel")] },
    { d: "materials", refs: ["cement_plant_v3", "brick_factory_v2"], to: "the concrete and panel plants and Somhasca", via: [UNKNOWN("coal in: planned with the gravel", "map.gravel"), LINE("TRUCK CEMENT 1"), LINE("TRUCK BRICKS 1")] },
    { d: "materials", refs: ["panels_factory_v3", "asphalt_plant"], to: "Somhasca", via: [LINE("TRUCK BITUMEN 1"), LINE("TRUCK PANELS 1"), LINE("TRUCK ASPHALT 1")] },
    { d: "materials", refs: ["concrete_plant_v2"], to: "nowhere yet: no customs house takes concrete", via: [] }] },
  { name: "Cars (Trabi)", end: "the western border (export)", stages: [
    { d: "light", refs: ["production_vehicle"], to: "the western customs house", via: [UNKNOWN("steel, plastics, fabric, components and electronics in: trucks, number unknown"), CONV("light", "production_vehicle", "spaceforvehicles_big", "direct"), LINE("TRAIN CARS 1")] }] },
];
function chains(s) {
  const L = linesOf(s), lines = new Map([...L.train, ...L.truck].map(l => [l.name, l]));
  const count = (did, ref) => { const d = s.districts.find(x => x.id === did); return d ? d.copies * d.groups.filter(g => g.ref === ref).reduce((a, g) => a + g.count, 0) : 0; };
  const dName = id => D.districts.find(d => d.id === id)?.name || id;
  const tags = (ref, k) => (bld.get(ref)?.tags[k] || []).map(x => x[0]).filter(x => x !== "water" && (k === "$PRODUCTION" || x !== "eletric"));
  // a, b: "ref" or "ref|role" (the large aggregate storages are told apart by their role: ore, iron or coal storage)
  const end = (l, k, spec) => { const [r, role] = spec.split("|"); return l.ends[k] === r && (!role || l.roles?.[k] === role); };
  const linkCount = (did, a, b, kind) => (D.districts.find(d => d.id === did)?.links || []).filter(l => l.kind === kind && ((end(l, 0, a) && end(l, 1, b)) || (end(l, 0, b) && end(l, 1, a)))).reduce((t, l) => t + (l.n || 1), 0);
  const refName = x => { const [r, role] = x.split("|"); return role || (bld.get(r)?.name || r).trim().toLowerCase(); };
  const via = x => x.line ? (lines.has(x.line) ? `<strong>${esc(x.line)}</strong>: ${esc(LM.spec(lines.get(x.line)))}${lines.get(x.line).kind === "truck" ? ` <span class="sub">${esc(lines.get(x.line).goods)}, ${fmt(lines.get(x.line).tonnes, 1)} t a day</span>` : ""}` : `<span class="sub">${esc(x.line)}: not at this population</span>`)
    : x.link ? `${linkCount(x.d, x.from, x.to, x.link)} × ${x.link === "direct" ? "direct connection" : x.link}: ${esc(refName(x.from))} – ${esc(refName(x.to))} <span class="sub">(drawn in the district, per site)</span>`
    : `${esc(x.unknown)} <a href="missing.html#m-${x.id}">(missing data)</a>`;
  const out = CHAINS.map(c => {
    const rows = c.stages.map(st => {
      const n = st.refs.map(r => [r, count(st.d, r)]), on = n.some(([, k]) => k > 0);
      const uses = [...new Set(st.refs.flatMap(r => tags(r, "$CONSUMPTION")))].map(goodsName), makes = [...new Set(st.refs.flatMap(r => tags(r, "$PRODUCTION")))].map(goodsName);
      return `<tr class="${on ? "" : "off"}"><td><a href="districts/${st.d}.html">${esc(dName(st.d))}</a></td><td>${n.map(([r, k]) => `${k} × ${esc((bld.get(r)?.name || r).trim())}`).join("<br>")}</td>
        <td>${esc(uses.join(", ") || "—")}</td><td>${esc(makes.join(", ") || "stores")}</td><td>${on ? `${st.via.map(via).join("<br>")}<span class="sub">to ${esc(st.to)}</span>` : `<span class="sub">not built yet: imported</span>`}</td></tr>`;
    }).join("");
    return `<h3>${esc(c.name)} <span class="sub">ends at ${esc(c.end)}</span></h3><div class="table-wrap"><table class="data"><thead><tr><th>Where</th><th>Buildings</th><th>Uses</th><th>Makes</th><th>How it moves on</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }).join("");
  $("#chains").innerHTML = `<p class="sub">Each stage, what it uses and makes (game files), and the line, conveyor or pipe that moves it on. Faded: not built yet, so imported at Somhasca (decision 38). Truck lines run with "wait until loaded" ${factLink("dist.wait_until_loaded")}.</p>${out}`;
}

$("#how").innerHTML = `<ul>
  <li>Made and used: buildings in the plan × what one makes or uses a day at full staff (game files, <a href="#yields">yields</a>).</li>
  <li>Citizens: workers ÷ 1,000 × kg per 1,000 workers ${factLink("pop.use.food")}.</li>
  <li>Exports run at full staff: iron, steel, fuel, bitumen, chemicals and building materials (decisions 18, 26, 56, 58). Every other factory runs only as hard as its output is needed; one whose output nobody uses yet stands still (its storage fills).</li>
  <li>Short of input: a good the plan makes too little of is shared over its users; each runs at the share of its scarcest input and takes less of its other inputs. The chemical plants buy their gravel at Somhasca (decision 23).</li>
  <li>Recycling: steel and plastics from what the separation recovers of the city's garbage ${factLink("pop.waste.metal")} ${factLink("waste.separation_general_pct")}; gravel recycling is not counted (decisions 51, 57).</li>
  <li>The car plant's rate is <a href="missing.html#m-cars.plant_rate">missing data</a>: what it uses is counted as 0.</li>
  <li>Water, electricity and waste: see the Map page.</li></ul>`;
$("#stepper").addEventListener("click", e => { const g = e.target.closest("button[data-go]"); if (g) { n = clamp(n + +g.dataset.go); render(); } });
document.addEventListener("keydown", e => { if (e.target.matches("input, textarea")) return; if (e.key === "ArrowLeft" && n > 1) { n--; render(); } if (e.key === "ArrowRight" && n < N_MAX) { n++; render(); } });
function openTarget() {
  const t = location.hash ? document.getElementById(location.hash.slice(1)) : null, d = t?.closest("details.sec");
  if (d && !d.open) { d.open = true; t.scrollIntoView(); }
}
addEventListener("hashchange", openTarget);
render();
openTarget();
