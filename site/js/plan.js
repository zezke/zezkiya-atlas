// The plan's inputs for scalePlan (calc.js), shared by the overview and the district pages: parameters, the food recipes,
// the yield of every producing building (from the game files and facts) and the chains whose counts follow a yield.
import { esc } from "./common.js";
import { buildingYield, fieldYield, foodChain } from "./calc.js";
import { planParams } from "./lines.js";

export function planModel({ D, F, B }) {
  const fact = new Map(F.facts.map(f => [f.id, f])), v = (id, k) => (k ? fact.get(id).value[k] : fact.get(id).value);
  const bld = new Map(B.buildings.map(b => [b.id, b])), P = planParams(F, B);
  const amount = (ref, tag, res) => { const b = bld.get(ref), a = b.tags[tag].find(x => x[0] === res); return buildingYield(a[1], b.tags["$WORKERS_NEEDED"][0][0], false); };
  const rec = (ref, out, inp, name) => ({ output: amount(ref, "$PRODUCTION", out), inputs: { [name]: amount(ref, "$CONSUMPTION", inp) } });
  const R = { food_factory: rec("food_factory", "food", "plants", "Crops"), slaughterhouse: rec("slaughterhouse", "meat", "livestock", "Livestock"),
    livestock_farm: rec("animal_farm", "livestock", "plants", "Crops"), distillery: rec("distillery", "alcohol", "plants", "Crops"),
    fabric_factory: rec("fabric_factory", "fabric", "plants", "Crops"), clothing_factory: rec("clothing_factory", "clothes", "fabric", "Fabric"), field_big: v("fg.field_big") };
  const USE = Object.fromEntries(["food", "meat", "alcohol", "clothes"].map(k => [k, v(`pop.use.${k}`)]));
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
  // Buildings whose count follows a yield: [row key, city need per worker]
  const one = foodChain(1, USE, R);
  const SIZED = { "field_big:plants": one.cropsTotal, "food_factory:food": one.food, "slaughterhouse:meat": one.meat, "animal_farm:livestock": one.livestock,
    "distillery:alcohol": one.alcohol, "fabric_factory:fabric": one.fabric, "clothing_factory:clothes": one.clothes };
  // Plants whose output follows what other plants use (game files, full staff), users before producers.
  const usedBy = res => Object.fromEntries([...new Set(D.districts.flatMap(d => d.buildings.map(b => b.ref)))].filter(r => r && r !== "production_vehicle" && bld.get(r).tags["$WORKERS_NEEDED"]
    && (bld.get(r).tags["$CONSUMPTION"] || []).some(x => x[0] === res)).map(r => [r, amount(r, "$CONSUMPTION", res)]));
    // gravel processing: for the building materials plants only, the chemical plants buy theirs (decisions 23 and 57)
  const gravelUse = Object.fromEntries(Object.entries(usedBy("gravel")).filter(([r]) => r !== "chemical_plant"));
  const FED = [["chemical_plant:chemicals", usedBy("chemicals")], ["woodcutting_post:wood", usedBy("wood")], ["gravel_processing:gravel", gravelUse], ["oil_mine:oil", usedBy("oil")],
    ["field_big:plants", { chemical_plant: amount("chemical_plant", "$CONSUMPTION", "plants") }]];
  const follows = new Set([...Object.keys(SIZED), ...FED.map(f => f[0]), "water_well_big:water"]);
  const ref = key => key.split(":")[0];
  function params(Y) {
    const city = Object.keys(SIZED).filter(k => k !== "field_big:plants").map(k => ({ ref: ref(k), yield: Y(k), perWorker: SIZED[k] }));
    return { ...P, wellOutput: Y("water_well_big:water"), chain: [...city, ...FED.map(([k, use]) => ({ ref: ref(k), yield: Y(k), use,
      ...(k === "field_big:plants" ? { perWorkerBy: { food_factory: one.crops.food, animal_farm: one.crops.meat, distillery: one.crops.alcohol, fabric_factory: one.crops.clothes } } : {}) }))] };
  }
  /** Defaults: every yield as in the game files and facts. */
  const defaults = () => params(key => YDEF.get(key));
  return { P, amount, R, USE, YROWS, YDEF, one, SIZED, FED, follows, ref, params, defaults };
}
