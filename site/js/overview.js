// Overview: map of the republic + population control. All maths in calc.js (scalePlan, perWorkersPerDay).
import { $, esc, load, fmt, factLink, factHref } from "./common.js";
import { scalePlan, perWorkersPerDay, scaleBarLength } from "./calc.js";

const [D, F, B] = await Promise.all([load("data/districts.json"), load("data/facts.json"), load("data/buildings.json")]);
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

const KIND = { residential: "#d9c9a3", civic: "#c27b62", logistics: "#7d8fa3", utility: "#5aa0c8", waste: "#8d969b", industry: "#a86a52", transport: "#6b6b6b" };
const DEP = { coal: "#222", iron: "#b5523b", oil: "#c79a1f", bauxite: "#d26fa5" };

function map(s) {
  const M = D.map, [W, H] = M.size;
  const sw = 40, fs = 330;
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
  const marks = `<g font-size="${fs * 0.9}"><path d="M${c.x} ${c.y - 420} l-260 420 h520z" fill="#b3261e"><title>${esc(c.name)} customs (Soviet)</title></path>
      <text x="${c.x + 360}" y="${c.y - 80}">${esc(c.name)}</text>
      <path d="M${wc.x} ${wc.y + 420} l-260 -420 h520z" fill="#2457c5"><title>western border crossing (approximate)</title></path>
      <text x="${wc.x - 360}" y="${wc.y + 330}" text-anchor="end">west (approx.)</text></g>`;
  const bar = scaleBarLength(W * 0.3);
  const scale = `<g font-size="${fs}"><rect x="600" y="${H - 900}" width="${bar / 2}" height="160" fill="#1f1d1a"/><rect x="${600 + bar / 2}" y="${H - 900}" width="${bar / 2}" height="160" fill="#fff" stroke="#1f1d1a" stroke-width="30"/>
      <text x="600" y="${H - 380}">0</text><text x="${600 + bar}" y="${H - 380}" text-anchor="end">${bar / 1000} km</text></g>`;
  const north = `<g font-size="${fs * 1.1}"><path d="M${W - 900} ${400} l-280 650 h560z" fill="#1f1d1a"/><text x="${W - 900}" y="${1450}" text-anchor="middle">N</text></g>`;
  $("#map").innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Map of the republic">
      <rect width="${W}" height="${H}" fill="#eef0e4"/>${deps}${river(M.river)}${river(M.tributary)}${border}${shapes}${marks}${scale}${north}</svg>
    <div class="legend">${Object.entries(DEP).map(([k, c]) => `<span><i style="background:${c};opacity:.5;height:10px"></i>${k}</span>`).join("")}
      <span><i style="background:#b3261e"></i>Soviet border</span><span><i style="background:#2457c5"></i>western border</span><span><i style="background:#6f9fd0"></i>river</span>
      <span>dashed box: not needed at this population</span></div>
    <figcaption>1 unit = 1 m, north up, 20 × 20 km ${factLink("gamefiles.world_size", "(map size)")}. River, deposits and borders traced from my screenshots (about ±300 m).</figcaption>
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
    ${row("Electricity", "unknown", "", "missing.html", "base use per building not in docs/")}
  </tbody></table>
  <p class="sub">${s.unemploymentPct !== null && (s.unemploymentPct < 5 || s.unemploymentPct > 20) ? `<strong class="warn">Unemployment is outside 5–20 %.</strong> Industry is scaled in whole buildings, so small populations get relatively many jobs.` : ""}</p>`;
}

function counts(s) {
  $("#counts").innerHTML = `<div class="table-wrap"><table class="data"><thead><tr><th>District</th><th class="num">Copies</th><th>Buildings (per copy)</th><th class="num">Staff/shift</th></tr></thead><tbody>
    ${s.districts.map(d => `<tr class="${d.copies ? "" : "muted"}"><td><a href="districts/${d.id}.html">${esc(d.name)}</a></td><td class="num">${d.copies}</td>
      <td>${d.groups.filter(g => g.count > 0).map(g => `${g.count} × ${esc(g.name)}`).join(", ") || "—"}</td><td class="num">${fmt(d.staff, 0)}</td></tr>`).join("")}
    </tbody></table></div>`;
}

$("#rules").innerHTML = `<ul>
  <li>Microdistricts = population ÷ ${fmt(s0().housed / Math.max(1, s0().microdistricts), 0)} residents each, rounded up ${factLink("check.residents_tag", "(residents per block)")}.</li>
  <li>Water wells = water per day ÷ ${wellOutput} m³ per big well ${factLink("water.per_100_citizens", "(decision 1)")}; water treatment = population ÷ ${fmt(P.wtpBigPop)} ${factLink("water.wtp_big_pop")}; sewage = big plants (${fmt(P.stpBigPop)}) plus a small one (${fmt(P.stpSmallPop)}) ${factLink("water.stp_big_pop")}.</li>
  <li>Industry and waste buildings = their count in the 50,000 plan × population ÷ ${fmt(D.summary.residents)}, rounded up.</li>
  <li>Town centre, customs, export point, airport and waste transfer: one each.</li>
  <li>Workers = population ÷ 1.5 ${factLink("pop.ratio")}; workers needed = jobs × 3 ${factLink("evid.workers_x3")}.</li></ul>`;

function s0() { return scalePlan(GOAL, D.districts, P); }
function update() {
  const pop = +$("#pop").value;
  $("#popout").textContent = fmt(pop, 0);
  const s = scalePlan(pop, D.districts, P);
  map(s); summary(s); counts(s);
}
$("#pop").addEventListener("input", update);
update();
