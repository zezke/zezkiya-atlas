// District page: to-scale plan (1 SVG unit = 1 m, north up), capacities, build order, notes, checks.
import { $, $$, esc, load, fmt, factLink, roleColour, BASE } from "./common.js";
import { zoomable, detail, labels, labelText, hud, hudBoxes, SUPPLY, LINK } from "./plandraw.js";
import { vehicleTable, shortText } from "./vehicles.js";
import { groupBuildings, scalePlan, findSite, findText } from "./calc.js";
import { lineMaker, isStation, RAIL_STATIONS } from "./lines.js";
import { planModel } from "./plan.js";

const id = document.documentElement.dataset.district;
const [D, F, V, B] = await Promise.all(["districts", "facts", "vehicles", "buildings"].map(n => load(`data/${n}.json`)));
const d = D.districts.find(x => x.id === id);
const facts = new Map(F.facts.map(f => [f.id, f]));

// Proposed build order by role (my design; uses city.starter_set and city.transit_first).
const ORDER = [
  ["Roads, footpaths, bus stops, substations and the lines and pipes to them", ["utility", "power", "pump", "well", "transit", "customs", "rail", "connection"]],
  ["First homes and the services they need", ["home", "shop", "pub", "culture", "sport"]],
  ["Health, safety and care", ["hospital", "fire", "orphanage", "garbage"]],
  ["Main buildings", null],
  ["Last", ["secret_police", "car_shop (optional)"]],
];

// Supply lines and pipes (tools/design_districts.py: shortest route along roads and footpaths from the entry).
const SUBS = { eletric_substation: ["power", "elec.substation_range"], water_substation: ["water", "water.substation_range"], sewage_substation: ["sewage", "water.sewage_substation_range"] };
const RANGE = Object.fromEntries(Object.entries(SUBS).map(([ref, [k, fid]]) => [ref, F.facts.find(f => f.id === fid).value.side]));

function ranges(sw) {
  return d.buildings.filter(b => SUBS[b.ref]).map(b => {
    const h = RANGE[b.ref], cx = b.x + b.w / 2, cy = b.y + b.h / 2, c = SUPPLY[SUBS[b.ref][0]].colour;
    return `<rect class="range range-${SUBS[b.ref][0]}" x="${cx - h}" y="${cy - h}" width="${2 * h}" height="${2 * h}" fill="${c}" fill-opacity="0.04" stroke="${c}" stroke-width="${sw}" stroke-dasharray="${sw * 6} ${sw * 4}" pointer-events="none"><title>${esc(b.name)} range: ${2 * h} m box</title></rect>`;
  }).join("");
}

// Every building type has a number: the code in the plan and in the table below it.
const keyOf = b => b.ref || "unknown:" + b.name;
const CODE = new Map([...new Set(d.buildings.map(keyOf))].map((k, i) => [k, String(i + 1)]));
const [W, H] = d.size, PAD = Math.max(W, H) * 0.04 + 10, MAXWH = Math.max(W, H);
const BOUNDS = [-PAD, -PAD, W + 2 * PAD, H + 2 * PAD + MAXWH * 0.07 + 15];
const ITEMS = d.buildings.map(b => ({ x: b.x, y: b.y, w: b.w, h: b.h, text: labelText(b), code: CODE.get(keyOf(b)) + (b.unknown_size ? " unknown size" : "") }));
let pinned = null, showRanges = false;
// hover on a passenger stop (one site only; microdistricts and east stations differ per copy): workers a shift and what it holds
const stopNote = b => { if (id === "microdistrict" || id === "east_station" || !isStation(b.ref)) return "";
  const ls = LM.linesAt(d, d.instances[0].id, b, ALL_LINES);
  return [LM.stopLoadText(LM.stopLoad(d, d.instances[0].id, b, ls)), LM.trackFitText(LM.trackFit(d, b, ls))].filter(x => x && x !== "—").join("; "); };
function drawPlan(view, upp) {
  $("#plan").innerHTML = `<clipPath id="clip"><rect x="0" y="0" width="${W}" height="${H}"/></clipPath>
    <rect x="0" y="0" width="${W}" height="${H}" class="area" stroke-width="${upp}"/>
    ${showRanges ? `<g clip-path="url(#clip)">${ranges(upp)}</g>` : ""}${detail(d, upp, { selected: pinned, data: true, note: stopNote })}${labels(ITEMS, view, upp, hudBoxes(view, upp, true))}
    <g font-size="${11 * upp}"><text x="${W / 2}" y="${-6 * upp}" text-anchor="middle">${fmt(W)} m</text>
    <text x="${-6 * upp}" y="${H / 2}" text-anchor="middle" transform="rotate(-90 ${-6 * upp} ${H / 2})">${fmt(H)} m</text></g>${hud(view, upp, true)}`;
}

function plan() {
  const hasSubs = d.buildings.some(b => SUBS[b.ref]);
  const roles = [...new Set(d.buildings.map(b => b.role).filter(Boolean))];
  return `<figure class="plan big">
    <div class="viewtoggle"><button type="button" data-zoom="in" aria-label="Zoom in">+</button><button type="button" data-zoom="out" aria-label="Zoom out">−</button><button type="button" data-zoom="home">Whole district</button>
      <span class="sub">Scroll, pinch or drag to move around.</span></div>
    <svg id="plan" viewBox="${BOUNDS.join(" ")}" role="img" aria-label="Plan of ${esc(d.name)}"></svg>
    <div class="legend">${roles.map(r => `<span><i style="background:${roleColour(r)};height:10px"></i>${esc(r)}</span>`).join("")}
      ${d.roads.length ? `<span><i style="background:#6b6b6b"></i>road</span>` : ""}${d.paths.length ? `<span><i style="background:#3f7a3a"></i>footpath</span>` : ""}
      ${(d.supply || []).filter(x => x.segments.length).map(x => `<span><i style="background:${SUPPLY[x.kind].colour}"></i>${SUPPLY[x.kind].label}</span>`).join("")}
      ${d.rails ? `<span><i style="background:#1f1d1a"></i>railway</span>` : ""}${[...new Set((d.links || []).map(l => l.kind))].map(k => `<span><i style="${LINK[k].dash ? `background:repeating-linear-gradient(90deg, ${LINK[k].colour} 0 7px, transparent 7px 10px)` : `background:${LINK[k].colour}`}"></i>${LINK[k].label}${LINK[k].dash ? " (dashed)" : ""}</span>`).join("")}
      ${d.buildings.some(b => b.unknown_size) ? `<span>dashed: unknown size</span>` : ""}</div>
    ${hasSubs ? `<label class="sub"><input type="checkbox" id="ranges"> Show substation range boxes (dashed, clipped to the district)</label>` : ""}
    <figcaption>To scale: 1 unit = 1 m, north up. Footprints from the game's <code>.bbox</code> files. Hover or tap a building for its capacity.
      A number on a building is its row in the table below; zoom in and it becomes the name.
      Power lines and pipes run from the district entry (the corner where the roads, lines and pipes come in) along the roads and footpaths to each substation; they are drawn slightly apart.</figcaption>
  </figure>`;
}

function info(b) {
  if (!b) return `<p class="none">Hover or tap a building.</p>`;
  return `<p><strong>${esc(b.name)}</strong>${b.ref ? ` <a href="${BASE}wiki.html#buildings" title="${esc(b.ref)}">(${esc(b.ref)})</a>` : ""}</p>
    <dl class="kv"><dt>Footprint</dt><dd>${fmt(b.w)} × ${fmt(b.h)} m${b.rot ? `, turned ${b.rot}°` : ""}</dd>
    <dt>Position</dt><dd>${fmt(b.x)}, ${fmt(b.y)} m from the NW corner</dd>
    ${b.capacity ? `<dt>Capacity</dt><dd>${fmt(b.capacity)} ${factLink("check.capacity_rule", "(rule)")}</dd>` : ""}
    ${b.residents ? `<dt>Residents</dt><dd>${fmt(b.residents)} ${factLink("check.residents_tag", "(rule)")}</dd>` : ""}
    ${b.staff ? `<dt>Staff per shift</dt><dd>${fmt(b.staff)}</dd>` : ""}
    ${isStation(b.ref) && id !== "microdistrict" ? `<dt>Lines</dt><dd>${LM.linesAt(d, d.instances[0].id, b, ALL_LINES).map(l => `${esc(l.name)}: ${esc(LM.vehicles(l))}`).join("; ") || "none in the plan"}</dd>` : ""}
    ${shortText(b.ref) ? `<dt>Vehicles</dt><dd>${esc(shortText(b.ref))}</dd>` : ""}
    ${b.staff_note ? `<dt>Staff</dt><dd>${esc(b.staff_note)}</dd>` : ""}
    ${b.unknown_size ? `<dt>Unknown size</dt><dd>${esc(b.why)}</dd>` : ""}</dl>`;
}

function capacityTable() {
  const copies = d.instances.filter(i => !i.reserve).length;
  const g = groupBuildings(d.buildings);
  const cap = g.some(x => x.capacity || x.residents);        // the Each and Total columns only where a building holds something
  const each = x => cap ? `<td class="num">${x.capacity ? fmt(x.capacity) : x.residents ? fmt(x.residents) + " res." : "—"}</td><td class="num">${x.capacity ? fmt(x.capacity * x.count) : x.residents ? fmt(x.residents * x.count) : "—"}</td>` : "";
  const rows = g.map(x => `<tr><td class="num">${CODE.get(x.ref || "unknown:" + x.name)}</td><td><span class="swatch" style="background:${roleColour(x.role)}"></span>${esc(x.name)}</td>
    <td>${esc(x.role || "")}</td><td class="num">${x.count}</td>${each(x)}<td class="num">${x.staff ? fmt(x.staff * x.count) : "—"}</td></tr>`).join("");
  const t = d.totals, foot = (label, k) => `<tr><th colspan="3">${label}</th><th class="num">${t.buildings * k}</th>${cap ? `<th></th><th class="num">${t.residents ? fmt(t.residents * k) + " residents" : ""}</th>` : ""}<th class="num">${fmt(t.staff_per_shift * k)}</th></tr>`;
  return `<div class="table-wrap"><table class="data"><thead><tr><th class="num">#</th><th>Building</th><th>Role</th><th class="num">Count</th>${cap ? `<th class="num">Each</th><th class="num">Total</th>` : ""}<th class="num">Staff/shift</th></tr></thead>
    <tbody>${rows}</tbody><tfoot>${foot(`Per ${copies > 1 ? "copy" : "district"}`, 1)}${copies > 1 ? foot(`All ${copies} copies`, copies) : ""}</tfoot></table></div>
    ${t.capacity_by_role ? `<p class="sub">Capacity by role: ${Object.entries(t.capacity_by_role).map(([r, v]) => `${esc(r)} ${fmt(v)}`).join(", ")}.</p>` : ""}`;
}

function buildOrder() {
  const used = new Set();
  const steps = ORDER.map(([title, roles]) => {
    const bs = d.buildings.filter(b => !used.has(b) && (roles ? roles.includes(b.role) : true));
    bs.forEach(b => used.add(b));
    const g = groupBuildings(bs);
    return g.length ? `<li><strong>${title}</strong>: ${g.map(x => `${x.count} × ${esc(x.name)}`).join(", ")}</li>` : "";
  }).join("");
  return `<ol class="steps">${steps}</ol><p class="sub">Proposed order (my design): infrastructure and transit first ${factLink("city.transit_first")}, then a starter set of homes with a shop, pub and sport ${factLink("city.starter_set")}.</p>`;
}

function supply() {
  const rows = Object.entries(SUBS).map(([ref, [kind, fid]]) => {
    const n = d.buildings.filter(b => b.ref === ref).length;
    const c = D.checks.find(x => x.id === `supply.${kind}.${id}`);
    const sup = (d.supply || []).find(x => x.kind === kind);
    return c || n ? `<tr><td><i style="background:${SUPPLY[kind].colour}"></i> ${kind}</td><td class="num">${n}</td><td class="num">${sup ? sup.targets - n : 0}</td>
      <td>${c ? `<span class="chip status-${c.status === "pass" ? "planned" : "out"}">${c.status}</span> ${esc(c.detail)}` : "nothing here uses it"} ${factLink(fid, "(range)")}</td></tr>` : "";
  }).join("");
  const count = r => d.buildings.filter(b => b.ref === r).length;
  const subs = count("eletric_substation"), trafo = count("eletric_transformator"), sw = count("eletric_switch_high_big");
  if (!rows) return `<p class="none">No building here draws power, water or sewage by the rules used (no workers, residents or electricity tag).</p>`;
  return `<div class="table-wrap supply-key"><table class="data"><thead><tr><th>Supply</th><th class="num">Substations</th><th class="num">Own connection</th><th>Coverage</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="sub">Homes, services and most factories have no wire or pipe of their own in the game files: they draw from a substation whose ${2 * RANGE.eletric_substation} m box covers them ${factLink("gamefiles.direct_connections")}.
    The district is fed at its entry from the main network between the districts on the overview map.</p>${trafo ? `<p class="sub">Electricity: the high-voltage line from the grid reaches ${sw === 1 ? "a six-way switch, which feeds" : `${sw} six-way switches (one per coal plant); the first feeds`} ${trafo} transformer${trafo > 1 ? "s" : ""}; ${subs} substation${subs > 1 ? "s each have their" : " has its"} own medium-voltage line, because power cannot pass through a substation ${factLink("elec.substation_no_through")} ${factLink("elec.transformer")} ${factLink("elec.switch")}.</p>` : ""}`;
}

/** The 50,000 plan's lines: the plan's microdistricts and the first site of every workplace, as drawn. */
const LM = lineMaker({ D, F, V, B });
const LINES = (() => {
  const md = D.districts.find(x => x.id === "microdistrict"), sum = (list, k) => list.reduce((t, b) => t + (b[k] || 0), 0);
  const r = facts.get("pop.ratio").value, spare = sum(md.buildings, "residents") / (r.population / r.workers) / facts.get("evid.workers_x3").value.factor - sum(md.buildings, "staff");
  const jobs = new Map(D.districts.filter(x => x.id !== "microdistrict").map(x => [x.instances[0].id, sum(x.buildings, "staff")]));
  const count = ref => D.districts.reduce((n, x) => n + x.buildings.filter(b => b.ref === ref).length * (x.id === "microdistrict" ? md.instances.filter(i => !i.reserve).length : 1), 0);
  const plan = md.instances.filter(i => !i.reserve), east = plan.filter(i => i.town === "east").length, hd = D.districts.find(x => x.id === "heavy");
  const byTrain = [...jobs].filter(([i]) => LM.isTrainWork(i)).reduce((t, [, j]) => t + j, 0), used = new Set(D.districts.flatMap(x => x.instances.filter(i => !i.reserve).map(i => i.id)));
  // bus lines: the same lines as on the overview, grown one microdistrict at a time up to the plan's microdistricts
  const P = planModel({ D, F, B }).defaults(), res = sum(md.buildings, "residents");     // default yields, as on the overview
  return { bus: LM.busSeries(plan.length, k => scalePlan(k * res, D.districts, P), P, JSON.stringify(P)),
    ptrain: LM.passengerLines(new Map([["heavy", sum(hd.buildings, "staff")]]), used), train: LM.trainLines(count, new Set(D.districts.map(x => x.instances[0].id))) };
})();
const ALL_LINES = [...LINES.bus, ...LINES.ptrain, ...LINES.train, ...LM.truckLines(ref => D.districts.reduce((n, x) => n + x.buildings.filter(b => b.ref === ref).length * (x.id === "microdistrict" ? 0 : 1), 0))];
function transit() {
  const first = d.instances[0].id, isMd = id === "microdistrict", mine = LINES.bus.filter(l => isMd || l.works.includes(first));
  const stops = d.buildings.filter(b => b.ref === "busstop").length;
  const rows = mine.map(l => `<tr><td><strong>${esc(l.name)}</strong></td><td>${esc(LM.route(l))}</td>
      <td class="num">${fmt(l.jobs, 0)}</td><td class="num">${fmt(l.longest / 1000, 1)} km</td><td class="num">${fmt(l.sec, 0)} s</td><td class="num">${fmt(l.circuit, 1)} km</td><td>${esc(l.bus.name)}${LM.busNext(l) ? `<br><span class="sub">${esc(LM.busNext(l))}</span>` : ""}</td><td class="num">${l.n}</td></tr>`).join("");
  const sites = isMd || id === "east_station" ? d.instances.filter(i => !i.reserve) : [d.instances[0]], seen = new Set(), st = [];
  for (const inst of sites) for (const b of d.buildings) {
    if (!isStation(b.ref) || (b.ref in RAIL_STATIONS && seen.has(inst.id + b.ref))) continue;
    if (b.ref in RAIL_STATIONS) seen.add(inst.id + b.ref);
    const ls = LM.linesAt(d, inst.id, b, ALL_LINES);
    st.push(`<tr>${isMd || id === "east_station" ? `<td>${esc(inst.id)}</td>` : ""}<td>${esc(LM.stationName(d, b, inst.id))}</td><td>${ls.length ? ls.map(l => `<strong>${esc(l.name)}</strong> (${esc(LM.route(l))}): ${esc(LM.vehicles(l))}`).join("<br>") : "no line in the plan"}</td><td>${esc([LM.stopLoadText(LM.stopLoad(d, inst.id, b, ls)), LM.trackFitText(LM.trackFit(d, b, ls))].filter(x => x && x !== "—").join("; ") || "—")}</td></tr>`);
  }
  const lines = !mine.length ? `<p class="none">${d.totals.staff_per_shift ? (id === "heavy" ? "Workers come by train: see the stations of the heavy industry and the iron mines." : "") : "No workers here, so no bus line."}</p>` : `<p>${isMd ? `Two bus stops, on the north and south roads: every home is within walking distance of one ${factLink("walk.distance")}. The 50,000 plan's lines:` :
      `${stops === 1 ? "One bus stop at the entry" : stops + " bus stops, so every workplace is in walking distance of one; the lines call at all of them"}. Workers come from the ${esc(mine[0].town)} town (50,000 plan):`}</p>
    <div class="table-wrap"><table class="data"><thead><tr><th>Line</th><th>Calls at</th><th class="num">Jobs/shift</th><th class="num">Longest ride</th><th class="num">Time</th><th class="num">Circuit</th><th>Bus (${LM.YEAR})</th><th class="num">Buses</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="sub">Time = ${LM.INTERVAL} s wait + ride at the bus's top speed, a minimum; citizens get upset above ${facts.get("jobs.travel_5h").value.seconds} s ${factLink("jobs.travel_5h")}, and the guide advises at most 2 km ${factLink("evid.commute_2km")}. Buses = 3600 × circuit km ÷ (speed × ${LM.INTERVAL} s) ${factLink("transit.vehicles_formula", "(formula)")} + 1 for each stop ${factLink("cargo.extra_per_stop")}; bus capacity nearest jobs ÷ 3.5, at least jobs ÷ 4 ${factLink("transit.capacity_fraction")}. Routes follow the main roads on the overview map.</p>`;
  return lines + (st.length ? `<h3>Stations and lines (50,000 plan)</h3><div class="table-wrap"><table class="data"><thead><tr>${isMd || id === "east_station" ? "<th>Copy</th>" : ""}<th>Station</th><th>Lines and vehicles</th><th>Size check</th></tr></thead><tbody>${st.join("")}</tbody></table></div>
    <p class="sub">Size check: for a rail station its length along the track against the longest train calling there. For a passenger stop: how many people it holds (game file ${factLink("gamefiles.stop_waiting")}, decision 41) and the workers a shift who use it in the 50,000 plan; at a workplace the workers are shared evenly over its bus stops (my assumption). How trains and buses are counted, for any population: <a href="${BASE}map.html#buses">overview</a>.</p>` : "");
}

/** A folded section. */
const sec = (title, body) => `<details class="sec"><summary><h2>${title}</h2></summary><div>${body}</div></details>`;
function checkCount() {
  const list = D.checks.filter(c => c.district === id), n = k => list.filter(c => c.status === k).length;
  return list.length ? `<span class="checkcount">${[["fail", "fail"], ["unknown", "unknown"], ["pass", "pass"]].filter(([k]) => n(k)).map(([k, l]) => `<span class="chip status-${k === "pass" ? "planned" : k === "fail" ? "out" : "unclear"}">${n(k)} ${l}</span>`).join(" ")}</span>` : "";
}
function checks() {
  const list = D.checks.filter(c => c.district === id);
  if (!list.length) return `<p class="none">No placement checks apply to this district.</p>`;
  const rank = { fail: 0, unknown: 1, pass: 2 };
  list.sort((a, b) => rank[a.status] - rank[b.status]);
  return `<ul class="checks">${list.map(c => `<li class="${c.status}"><span class="chip status-${c.status === "pass" ? "planned" : c.status === "fail" ? "out" : "unclear"}">${c.status}</span>
    ${esc(c.rule)}: ${esc(c.detail)} ${c.facts.map(f => facts.has(f) ? factLink(f) : "").join(" ")}</li>`).join("")}</ul>`;
}

// Where to build each site: measured from landmarks with the in-game measurement tool (there are no coordinates without cheats)
const STATIONS = new Set(["east_station", "heavy_station", "mine_station"]);     // stations point to their district; districts to the nearest other district
const LAND = { customs: [D.map.customs.x, D.map.customs.y], river: D.map.river, deposits: D.map.deposits };
const where = `<table class="data"><thead><tr><th>Site</th><th>Size</th><th>How to find it</th></tr></thead><tbody>${d.instances.map(i => {
  const n = D.nodes.find(x => x.id === i.id), others = D.nodes.filter(x => x.id !== i.id && x.district !== "west_export" && (STATIONS.has(d.id) || !STATIONS.has(x.district))).map(x => ({ id: x.id, rect: x.rect }));
  return `<tr><td>${esc(i.id)}${i.reserve ? ' <span class="sub">after the plan</span>' : ""}</td><td class="num">${fmt(n.rect.w, 0)} × ${fmt(n.rect.h, 0)} m</td><td>${esc(findText(findSite(n.rect, { ...LAND, others })))}</td></tr>`;
}).join("")}</tbody></table>`;
$("#content").innerHTML = `
  <p class="lede">${fmt(d.size[0], 0)} × ${fmt(d.size[1], 0)} m${d.instances.length > 1 ? ` · ${d.instances.filter(i => !i.reserve).length} of ${d.instances.length} sites used in the 50,000 plan` : ""}</p>
  <div class="district-grid"><div>${plan()}</div><aside class="info" id="info">${info(null)}</aside></div>
  <h2>Buildings</h2>${capacityTable()}
  ${sec("Where to build it", `<div class="table-wrap">${where}</div>
    <p class="sub">Measure with the in-game measurement tool from the Somhasca customs house (north is up). Distances to the river are east–west, at the site's middle. The map is traced from screenshots (about ±300 m): check the terrain before you build.</p>`)}
  ${sec("Build order", buildOrder())}
  ${sec("In and out", `<ul>${d.flows.map(f => `<li>${f.in ? `<strong>In:</strong> ${esc(f.in)} — from ${esc(f.from)}` : `<strong>Out:</strong> ${esc(f.out)} — to ${esc(f.to)}`}</li>`).join("")}</ul>`)}
  ${sec("Getting to work", transit())}
  ${sec("Vehicles", vehicleTable(groupBuildings(d.buildings)))}
  ${sec("Power, water and sewage", supply())}
  ${sec("Notes", `<ul>${d.notes.map(n => `<li>${esc(n.text)} ${n.facts.map(f => facts.has(f) ? factLink(f) : `<span class="chip">${esc(f)}</span>`).join(" ")}</li>`).join("")}</ul>
  ${d.dropped?.length ? `<p class="sub">${d.dropped.length} home sites were left empty because they are farther than the walking distance from a service or a bus stop.</p>` : ""}`)}
  ${sec(`Placement checks ${checkCount()}`, checks())}`;

const svg = $("#plan");
const zoomer = zoomable(svg, { home: BOUNDS, bounds: BOUNDS, draw: drawPlan });
$("#ranges")?.addEventListener("change", e => { showRanges = e.target.checked; zoomer.redraw(); });
$("#content").addEventListener("click", e => {
  const z = e.target.closest("button[data-zoom]")?.dataset.zoom;
  if (z === "in") zoomer.zoom(0.6); else if (z === "out") zoomer.zoom(1 / 0.6); else if (z === "home") zoomer.home();
});
svg.addEventListener("mouseover", e => { const r = e.target.closest("rect.bld"); if (r && pinned === null) $("#info").innerHTML = info(d.buildings[+r.dataset.i]); });
svg.addEventListener("click", e => {
  const r = e.target.closest("rect.bld");
  pinned = r ? +r.dataset.i : null;
  $("#info").innerHTML = info(r ? d.buildings[pinned] : null);
  zoomer.redraw();
});
