// District page: to-scale plan (1 SVG unit = 1 m, north up), capacities, build order, notes, checks.
import { $, $$, esc, load, fmt, factLink, roleColour, BASE } from "./common.js";
import { groupBuildings, scaleBarLength, polylineLength, lineVehicles, pickBus } from "./calc.js";

const id = document.documentElement.dataset.district;
const [D, F, V] = await Promise.all([load("data/districts.json"), load("data/facts.json"), load("data/vehicles.json")]);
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
const SUPPLY = { power: { colour: "#e09200", label: "power line", off: -1 }, water: { colour: "#2b7bd6", label: "water pipe", off: 0 }, sewage: { colour: "#7a5230", label: "sewage pipe", off: 1 } };
const SUBS = { eletric_substation: ["power", "elec.substation_range"], water_substation: ["water", "water.substation_range"], sewage_substation: ["sewage", "water.sewage_substation_range"] };
const RANGE = Object.fromEntries(Object.entries(SUBS).map(([ref, [k, fid]]) => [ref, F.facts.find(f => f.id === fid).value.side]));

function supplyLines(m) {
  const w = Math.max(3, m / 260), off = Math.max(3.5, m / 200);
  return (d.supply || []).map(sup => `<g class="supply supply-${sup.kind}" transform="translate(${SUPPLY[sup.kind].off * off} ${SUPPLY[sup.kind].off * off})">${sup.segments.map(([a, b]) =>
    `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="${SUPPLY[sup.kind].colour}" stroke-width="${w}" stroke-linecap="round"><title>${SUPPLY[sup.kind].label}</title></line>`).join("")}</g>`).join("");
}
function ranges(sw) {
  return d.buildings.filter(b => SUBS[b.ref]).map(b => {
    const h = RANGE[b.ref], cx = b.x + b.w / 2, cy = b.y + b.h / 2, c = SUPPLY[SUBS[b.ref][0]].colour;
    return `<rect class="range range-${SUBS[b.ref][0]}" x="${cx - h}" y="${cy - h}" width="${2 * h}" height="${2 * h}" fill="${c}" fill-opacity="0.04" stroke="${c}" stroke-width="${sw}" stroke-dasharray="${sw * 6} ${sw * 4}"><title>${esc(b.name)} range: ${2 * h} m box</title></rect>`;
  }).join("");
}

function plan() {
  const [W, H] = d.size;
  const m = Math.max(W, H);
  const pad = m * 0.04 + 10, foot = m * 0.12 + 20;
  const sw = m / 700;
  const fs = m / 55;
  const vb = [-pad, -pad, W + 2 * pad, H + 2 * pad + foot];
  const showRanges = d.buildings.some(b => SUBS[b.ref]);
  const bar = scaleBarLength(W * 0.35);
  const by = H + pad + foot * 0.25;
  const roads = d.roads.map(r => `<polyline class="road" points="${r.pts.map(p => p.join(",")).join(" ")}" stroke-width="${Math.max(6, m / 400)}"><title>${esc(r.surface)}</title></polyline>`).join("");
  const paths = d.paths.map(r => `<polyline class="path" points="${r.pts.map(p => p.join(",")).join(" ")}" stroke-width="${Math.max(2.5, m / 900)}"><title>${esc(r.surface)}</title></polyline>`).join("");
  const blds = d.buildings.map((b, i) => `<rect class="bld${b.unknown_size ? " unknown" : ""}" data-i="${i}" x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}"
      fill="${b.unknown_size ? "none" : roleColour(b.role)}" stroke-width="${sw}" ${b.unknown_size ? `stroke-dasharray="${sw * 6} ${sw * 4}"` : ""}><title>${esc(b.name)}${b.capacity ? ` — capacity ${b.capacity}` : ""}${b.residents ? ` — ${b.residents} residents` : ""}</title></rect>`).join("");
  const unknownLabels = d.buildings.filter(b => b.unknown_size).map(b =>
    `<text x="${b.x + b.w / 2}" y="${b.y + b.h / 2}" font-size="${Math.min(fs, b.w / 6)}" text-anchor="middle" dominant-baseline="middle" class="unk">unknown size</text>`).join("");
  const scale = `<g class="scale" font-size="${fs}"><rect x="0" y="${by}" width="${bar / 2}" height="${fs * 0.4}" fill="#1f1d1a"/>
      <rect x="${bar / 2}" y="${by}" width="${bar / 2}" height="${fs * 0.4}" fill="#fff" stroke="#1f1d1a" stroke-width="${sw * 0.8}"/>
      <text x="0" y="${by + fs * 1.6}">0</text><text x="${bar}" y="${by + fs * 1.6}" text-anchor="end">${bar} m</text></g>`;
  const ax = W - fs * 1.2, ay = by + fs * 2;
  const north = `<g class="north" font-size="${fs}"><path d="M${ax} ${ay - fs * 2.8} l${-fs * 0.5} ${fs * 1.2} h${fs}z" fill="#1f1d1a"/>
      <line x1="${ax}" y1="${ay - fs * 1.6}" x2="${ax}" y2="${ay}" stroke="#1f1d1a" stroke-width="${sw * 1.5}"/>
      <text x="${ax - fs * 0.9}" y="${ay - fs * 1.3}" text-anchor="end">N</text></g>`;
  const dims = `<g class="dims" font-size="${fs * 0.9}"><text x="${W / 2}" y="${-pad * 0.3}" text-anchor="middle">${fmt(W)} m</text>
      <text x="${-pad * 0.3}" y="${H / 2}" text-anchor="middle" transform="rotate(-90 ${-pad * 0.3} ${H / 2})">${fmt(H)} m</text></g>`;
  const roles = [...new Set(d.buildings.map(b => b.role).filter(Boolean))];
  return `<figure class="plan big">
    <svg viewBox="${vb.map(v => Math.round(v * 10) / 10).join(" ")}" role="img" aria-label="Plan of ${esc(d.name)}">
      <rect x="0" y="0" width="${W}" height="${H}" class="area" stroke-width="${sw}"/><clipPath id="clip"><rect x="0" y="0" width="${W}" height="${H}"/></clipPath>
      <g class="ranges" clip-path="url(#clip)" style="display:none">${ranges(sw)}</g>${roads}${paths}${supplyLines(m)}${blds}${unknownLabels}${dims}${scale}${north}</svg>
    <div class="legend">${roles.map(r => `<span><i style="background:${roleColour(r)};height:10px"></i>${esc(r)}</span>`).join("")}
      ${d.roads.length ? `<span><i style="background:#6b6b6b"></i>road</span>` : ""}${d.paths.length ? `<span><i style="background:#3f7a3a"></i>footpath</span>` : ""}
      ${(d.supply || []).filter(x => x.segments.length).map(x => `<span><i style="background:${SUPPLY[x.kind].colour}"></i>${SUPPLY[x.kind].label}</span>`).join("")}
      ${d.buildings.some(b => b.unknown_size) ? `<span>dashed: unknown size</span>` : ""}</div>
    ${showRanges ? `<label class="sub"><input type="checkbox" id="ranges"> Show substation range boxes (dashed, clipped to the district)</label>` : ""}
    <figcaption>To scale: 1 unit = 1 m, north up. Footprints from the game's <code>.bbox</code> files. Hover or tap a building for its capacity.
      Power lines and pipes run from the district entry (west end of the first road) along the roads and footpaths to each substation; they are drawn slightly apart.</figcaption>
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
    ${b.staff_note ? `<dt>Staff</dt><dd>${esc(b.staff_note)}</dd>` : ""}
    ${b.unknown_size ? `<dt>Unknown size</dt><dd>${esc(b.why)}</dd>` : ""}</dl>`;
}

function capacityTable() {
  const copies = d.instances.length;
  const g = groupBuildings(d.buildings);
  const rows = g.map(x => `<tr><td><span class="swatch" style="background:${roleColour(x.role)}"></span>${esc(x.name)}<span class="sub">${esc(x.ref || "unknown model")}</span></td>
    <td>${esc(x.role || "")}</td><td class="num">${x.count}</td><td class="num">${x.capacity ? fmt(x.capacity) : x.residents ? fmt(x.residents) + " res." : "—"}</td>
    <td class="num">${x.capacity ? fmt(x.capacity * x.count) : x.residents ? fmt(x.residents * x.count) : "—"}</td><td class="num">${x.staff ? fmt(x.staff * x.count) : "—"}</td></tr>`).join("");
  const t = d.totals;
  return `<div class="table-wrap"><table class="data"><thead><tr><th>Building</th><th>Role</th><th class="num">Count</th><th class="num">Each</th><th class="num">Total</th><th class="num">Staff/shift</th></tr></thead>
    <tbody>${rows}</tbody><tfoot><tr><th colspan="2">Per ${copies > 1 ? "copy" : "district"}</th><th class="num">${t.buildings}</th><th></th>
    <th class="num">${t.residents ? fmt(t.residents) + " residents" : ""}</th><th class="num">${fmt(t.staff_per_shift)}</th></tr>
    ${copies > 1 ? `<tr><th colspan="2">All ${copies} copies</th><th class="num">${t.buildings * copies}</th><th></th><th class="num">${t.residents ? fmt(t.residents * copies) + " residents" : ""}</th><th class="num">${fmt(t.staff_per_shift * copies)}</th></tr>` : ""}
    </tfoot></table></div>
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
  return `<div class="table-wrap supply-key"><table class="data"><thead><tr><th>Supply</th><th class="num">Substations</th><th class="num">Own connection</th><th>Coverage</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="sub">Homes, services and most factories have no wire or pipe of their own in the game files: they draw from a substation whose ${2 * RANGE.eletric_substation} m box covers them ${factLink("gamefiles.direct_connections")}.
    The district is fed at its entry from the trunk network on the overview map.</p>`;
}

const YEAR = F.facts.find(f => f.id === "my.setting.year").value;
const INTERVAL = F.facts.find(f => f.id === "transit.interval_start").value.start;
const BUSES = V.vehicles.filter(x => x.id.startsWith("bus") && x.tags["$RESOURCE_TRANSPORT_TYPE"]?.[0]?.[0] === "RESOURCE_TRANSPORT_PASSANGER")
  .map(x => ({ id: x.id, name: x.name, capacity: x.tags["$RESOURCE_CAPACITY"]?.[0]?.[0], speed: x.tags["$MOVEMENT_SPEED"]?.[0]?.[0],
    from: x.tags["$AVAILABLE"]?.[0]?.[0], to: x.tags["$AVAILABLE"]?.[0]?.[1] }));
function transit() {
  const mine = id === "microdistrict" ? D.networks.bus : D.networks.bus.filter(l => l.serves.includes(id));
  const stops = d.buildings.filter(b => b.role === "transit").length;
  if (!mine.length) return `<p class="none">${d.totals.staff_per_shift ? "" : "No workers here, so no bus line."}</p>`;
  const rows = mine.map(l => {
    const circuit = 2 * polylineLength(l.pts) / 1000, bus = pickBus(BUSES, YEAR, l.jobs_per_shift);
    const name = D.districts.find(x => x.id === l.district).name;
    return `<tr><td>${id === "microdistrict" ? `<a href="${l.district}.html">${esc(name)}</a>` : esc(l.town) + " town"}</td><td>${l.stops.map(esc).join(" → ")}</td>
      <td class="num">${fmt(l.jobs_per_shift, 0)}</td><td class="num">${fmt(circuit, 1)} km</td><td>${bus ? esc(bus.name) : "—"}</td><td class="num">${bus ? lineVehicles(circuit, bus.speed, INTERVAL) : "—"}</td></tr>`;
  }).join("");
  return `<p>${id === "microdistrict" ? `Two bus stops, on the north and south roads: every home is within walking distance of one ${factLink("walk.distance")}. These lines call here:` :
      `${stops} bus stop at the entry. Workers come from the ${esc(mine[0].town)} town:`}</p>
    <div class="table-wrap"><table class="data"><thead><tr><th>${id === "microdistrict" ? "To" : "From"}</th><th>Calls at</th><th class="num">Jobs/shift</th><th class="num">Circuit</th><th>Bus (${YEAR})</th><th class="num">Buses</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="sub">Buses = 3600 × circuit km ÷ (speed × ${INTERVAL} s) ${factLink("transit.vehicles_formula", "(formula)")}; bus capacity nearest jobs ÷ 3.5 ${factLink("transit.capacity_fraction")}. Route lengths from the overview map's sketch.</p>`;
}

function checks() {
  const list = D.checks.filter(c => c.district === id);
  if (!list.length) return `<p class="none">No placement checks apply to this district.</p>`;
  return `<ul class="checks">${list.map(c => `<li class="${c.status}"><span class="chip status-${c.status === "pass" ? "planned" : c.status === "fail" ? "out" : "unclear"}">${c.status}</span>
    ${esc(c.rule)}: ${esc(c.detail)} ${c.facts.map(f => facts.has(f) ? factLink(f) : "").join(" ")}</li>`).join("")}</ul>`;
}

const where = d.instances.map(i => `${esc(i.id)} at ${fmt(i.origin[0] / 1000, 2)} km E, ${fmt(i.origin[1] / 1000, 2)} km S of the NW map corner`).join("; ");
$("#content").innerHTML = `
  <p class="lede">${esc(d.kind)} · ${fmt(d.size[0])} × ${fmt(d.size[1])} m · ${d.instances.length > 1 ? `${d.instances.length} copies in the 50,000 plan` : "1 copy"}</p>
  <details class="where"><summary>Position on the map</summary><p class="sub">${where}</p></details>
  <div class="district-grid"><div>${plan()}</div><aside class="info" id="info">${info(null)}</aside></div>
  <h2>Buildings and capacities</h2>${capacityTable()}
  <h2>Power, water and sewage</h2>${supply()}
  <h2>Getting to work</h2>${transit()}
  <h2>Flows</h2><ul>${d.flows.map(f => `<li>${f.in ? `<strong>In:</strong> ${esc(f.in)} — from ${esc(f.from)}` : `<strong>Out:</strong> ${esc(f.out)} — to ${esc(f.to)}`}</li>`).join("")}</ul>
  <h2>Build order</h2>${buildOrder()}
  <h2>Notes</h2><ul>${d.notes.map(n => `<li>${esc(n.text)} ${n.facts.map(f => facts.has(f) ? factLink(f) : `<span class="chip">${esc(f)}</span>`).join(" ")}</li>`).join("")}</ul>
  ${d.dropped?.length ? `<p class="sub">${d.dropped.length} home sites were left empty because they are farther than the walking distance from a service or a bus stop.</p>` : ""}
  <h2>Placement checks</h2>${checks()}`;

$("#ranges")?.addEventListener("change", e => { $("g.ranges").style.display = e.target.checked ? "" : "none"; });
let pinned = null;
const svg = $("#content svg");
svg.addEventListener("mouseover", e => { const r = e.target.closest("rect.bld"); if (r && pinned === null) $("#info").innerHTML = info(d.buildings[+r.dataset.i]); });
svg.addEventListener("click", e => {
  const r = e.target.closest("rect.bld");
  $$("rect.bld.sel", svg).forEach(x => x.classList.remove("sel"));
  pinned = r ? +r.dataset.i : null;
  if (r) r.classList.add("sel");
  $("#info").innerHTML = info(r ? d.buildings[pinned] : null);
});
