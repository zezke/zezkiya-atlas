// District page: to-scale plan (1 SVG unit = 1 m, north up), capacities, build order, notes, checks.
import { $, $$, esc, load, fmt, factLink, roleColour, BASE } from "./common.js";
import { groupBuildings, scaleBarLength } from "./calc.js";

const id = document.documentElement.dataset.district;
const [D, F] = await Promise.all([load("data/districts.json"), load("data/facts.json")]);
const d = D.districts.find(x => x.id === id);
const facts = new Map(F.facts.map(f => [f.id, f]));

// Proposed build order by role (my design; uses city.starter_set and city.transit_first).
const ORDER = [
  ["Roads, footpaths and utilities", ["utility", "power", "pump", "well", "transit", "customs", "rail", "connection"]],
  ["First homes and the services they need", ["home", "shop", "pub", "culture", "sport"]],
  ["Health, safety and care", ["hospital", "fire", "orphanage", "garbage"]],
  ["Main buildings", null],
  ["Achievement extras", ["heliport", "cableway", "secret_police", "car_shop (optional)"]],
];

function plan() {
  const [W, H] = d.size;
  const m = Math.max(W, H);
  const pad = m * 0.04 + 10, foot = m * 0.12 + 20;
  const sw = m / 700;
  const fs = m / 55;
  const vb = [-pad, -pad, W + 2 * pad, H + 2 * pad + foot];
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
      <rect x="0" y="0" width="${W}" height="${H}" class="area" stroke-width="${sw}"/>${roads}${paths}${blds}${unknownLabels}${dims}${scale}${north}</svg>
    <div class="legend">${roles.map(r => `<span><i style="background:${roleColour(r)};height:10px"></i>${esc(r)}</span>`).join("")}
      ${d.roads.length ? `<span><i style="background:#6b6b6b"></i>road</span>` : ""}${d.paths.length ? `<span><i style="background:#3f7a3a"></i>footpath</span>` : ""}
      ${d.buildings.some(b => b.unknown_size) ? `<span>dashed: unknown size</span>` : ""}</div>
    <figcaption>To scale: 1 unit = 1 m, north up. Footprints from the game's <code>.bbox</code> files. Hover or tap a building for its capacity.</figcaption>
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
  <h2>Flows</h2><ul>${d.flows.map(f => `<li>${f.in ? `<strong>In:</strong> ${esc(f.in)} — from ${esc(f.from)}` : `<strong>Out:</strong> ${esc(f.out)} — to ${esc(f.to)}`}</li>`).join("")}</ul>
  <h2>Build order</h2>${buildOrder()}
  <h2>Notes</h2><ul>${d.notes.map(n => `<li>${esc(n.text)} ${n.facts.map(f => facts.has(f) ? factLink(f) : `<span class="chip">${esc(f)}</span>`).join(" ")}</li>`).join("")}</ul>
  ${d.dropped?.length ? `<p class="sub">${d.dropped.length} home sites were left empty because they are farther than the walking distance from a service.</p>` : ""}
  <h2>Placement checks</h2>${checks()}`;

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
