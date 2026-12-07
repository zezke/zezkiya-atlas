// My game page: the buildings in my save (save.json, tools/parse_save.py) against the plan for the same number of microdistricts.
import { $, esc, load, fmt } from "./common.js";
import { scalePlan, neededBuildings, compareBuilt, neededEdges, pipeSwitches } from "./calc.js";
import { planModel } from "./plan.js";

const [D, F, B, S] = await Promise.all([load("data/districts.json"), load("data/facts.json"), load("data/buildings.json"), load("data/save.json")]);
const bld = new Map(B.buildings.map(b => [b.id, b])), nameOf = ref => (bld.get(ref)?.name || ref).trim();
const MD = D.districts.find(d => d.id === "microdistrict"), RES = MD.buildings.reduce((t, b) => t + (b.residents || 0), 0);
const HOME = MD.buildings.find(b => b.role === "home").ref, perMd = MD.buildings.filter(b => b.ref === HOME).length;
const mine = S.buildings.filter(b => !b.preplaced);
const homes = mine.filter(b => b.ref === HOME).length, n = Math.max(1, Math.round(homes / perMd));
const plan = scalePlan(n * RES, D.districts, planModel({ D, F, B }).defaults());
const nodes = new Map(D.nodes.map(x => [x.id, x]));
const sites = [];
for (const d of D.districts) {
  const x = plan.districts.find(y => y.id === d.id), need = neededBuildings(d, x);
  d.instances.forEach((inst, i) => {
    if (i >= x.drawn || !nodes.get(inst.id)) return;
    const planned = new Map();
    d.buildings.forEach((b, k) => { if (need[i][k] && b.ref) planned.set(b.ref, (planned.get(b.ref) || 0) + 1); });
    sites.push({ id: inst.id, district: d.id, name: d.name, rect: nodes.get(inst.id).rect, planned });
  });
}
// water and sewage switches at each site (pipeSwitches, as on the overview map): count them as planned buildings too
const act = new Set(["somhasca", ...sites.map(x => x.id)]), base = x => x.split("~")[0];
for (const [k, sub] of [["water", "water_substation"], ["sewage", "sewage_substation"]]) {
  const local = new Map(sites.map(x => [x.id, x.planned.get(sub) || 0]).filter(([, v]) => v));
  for (const [site, m] of pipeSwitches(D.networks[k], neededEdges(D.networks[k], act, base), k, local, base)) sites.find(x => x.id === site)?.planned.set(`${k}_switch`, m);
}
const MARGIN = 100;
const { rows, outside } = compareBuilt(sites, mine, MARGIN);
const missing = rows.filter(r => r.built < r.planned), extra = rows.filter(r => r.built > r.planned);
const sum = (l, f) => l.reduce((t, r) => t + f(r), 0);
const link = r => `<a href="districts/${r.district}.html">${esc(r.name)}</a> <span class="sub">${esc(r.site)}</span>`;
const table = (l, head, cell) => l.length ? `<div class="table-wrap"><table class="data"><thead><tr>${head}</tr></thead><tbody>${l.map(cell).join("")}</tbody></table></div>` : `<p class="none">None.</p>`;

$("#mygame").innerHTML = `
  <p><strong>Save of ${esc(S.meta.saved)}</strong> (<code>${esc(S.meta.file)}</code>): ${mine.length} buildings built by me, ${homes} of them homes (${esc(nameOf(HOME))}), so the plan for <strong>${n} microdistrict${n > 1 ? "s" : ""}</strong> (${perMd} homes each) is the one compared.
    ${sum(missing, r => r.planned - r.built)} planned buildings are not built yet, ${sum(extra, r => r.built - r.planned)} built ones are more than the plan has on their site, and ${outside.length} stand away from every site in use.</p>
  <h2>Still to build</h2>
  ${table(missing, "<th>Site</th><th>Building</th><th class=\"num\">Planned</th><th class=\"num\">Built</th><th class=\"num\">To build</th>",
    r => `<tr><td>${link(r)}</td><td>${esc(nameOf(r.ref))}</td><td class="num">${r.planned}</td><td class="num">${r.built}</td><td class="num">${r.planned - r.built}</td></tr>`)}
  <h2>More than the plan on a site</h2>
  ${table(extra, "<th>Site</th><th>Building</th><th class=\"num\">Planned</th><th class=\"num\">Built</th>",
    r => `<tr><td>${link(r)}</td><td>${esc(nameOf(r.ref))}</td><td class="num">${r.planned}</td><td class="num">${r.built}</td></tr>`)}
  <h2>Away from the plan's sites</h2>
  ${table(outside, "<th>Building</th><th>On the map (m from the north-west corner)</th><th>Nearest site in use</th>",
    o => `<tr><td>${esc(o.name || nameOf(o.ref))}</td><td>${fmt(o.x, 0)} east, ${fmt(o.y, 0)} south</td><td>${o.near ? `${esc(o.near)} <span class="sub">${fmt(o.m, 0)} m away</span>` : "—"}</td></tr>`)}
  <p class="sub">How it is read: the save's format is not documented; <code>tools/parse_save.py</code> reads each building's type, position and rotation (my reading, checked against the customs houses, the river and the sewage outlet). A building counts for a site when it stands within ${MARGIN} m of the site's outline on the map; the sites themselves were placed from my screenshots (about ±300 m), so a building just outside may still be the planned one. Customs houses and the foreign power connections are on the map from the start and are not counted. Roads, tracks, paths and lines are not read yet.</p>`;
