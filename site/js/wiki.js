// Wiki page: buildings, vehicles and research from site/data/*.json (made by tools/parse_gamefiles.py).
import { fullStaffPerDay, planBounds, scaleBarLength, availableIn, round, serviceCapacity } from "./calc.js";

const $ = (sel, el = document) => el.querySelector(sel);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const load = p => fetch(p).then(r => { if (!r.ok) throw new Error(p + " " + r.status); return r.json(); });
const first = (tags, t, i = 0) => (tags[t] && tags[t][0] ? tags[t][0][i] : undefined);
const fmt = v => {
  if (typeof v !== "number") return esc(v);
  const r = Math.abs(v) >= 100 ? round(v, 0) : round(v, 3);
  return Math.abs(r) >= 10000 ? r.toLocaleString("en-GB") : String(r); // no separator in years or ids
};
const strip = (s, p) => String(s).replace(p, "");
const chip = (t, cls = "") => `<span class="chip ${cls}">${esc(t)}</span>`;
const none = (t = "—") => `<span class="none">${t}</span>`;

const [B, V, R, F] = await Promise.all([
  load("data/buildings.json"), load("data/vehicles.json"), load("data/research.json"), load("data/facts.json"),
]);
let layouts = null;
const getLayouts = async () => (layouts ??= new Map((await load("data/layouts.json")).layouts.map(l => [l.id, l])));
const researchById = new Map(R.research.map(r => [r.id, r]));

// ---------- page notes filled from data ----------
$("#build").textContent = B.meta.game_build_id;
{
  const pw = B.meta.per_worker_check.rows;
  const ok = pw.filter(r => r.match);
  $("#pwcheck").innerHTML = `Check against FactoryGuide_v2.0.xlsx: ${ok.length} of ${pw.length} factories match
    (e.g. ${ok.slice(0, 3).map(r => `${esc(r.config)} = ${fmt(r.calc)}`).join("; ")}).
    Not matching: ${pw.filter(r => !r.match).map(r => `${esc(r.building)} (${esc(r.config)} = ${fmt(r.calc)} vs guide ${fmt(r.factoryguide)})`).join("; ")}.`;
  const uf = F.facts.find(f => f.id === "gamefiles.unit_is_metre");
  if (uf) $("#unitcheck").textContent = uf.derived_rows.map(r => `${r.car} ${r.bbox_length_units} vs ${r.guide_m} m`).join(", ");
  const sf = F.facts.find(f => f.id === "gamefiles.station_length_check");
  if (sf) $("#stationcheck").textContent = sf.derived_rows.map(r => `${r.guide_m} m vs ${r.model_long_side_m}`).join(", ");
  const costs = {};
  for (const v of V.vehicles) { const c = first(v.tags, "$COST_RUB"); if (c !== undefined) costs[c] = (costs[c] || 0) + 1; }
  const [topVal, topN] = Object.entries(costs).sort((a, b) => b[1] - a[1])[0];
  $("#costshare").innerHTML = `${topN} of ${V.vehicles.length} vehicles have <code>$COST_RUB ${esc(topVal)}</code>`;
}

// ---------- generic sortable/filterable table ----------
function table(host, { columns, rows, filters, detail, key }) {
  host.innerHTML = `<div class="controls">${filters.html}<span class="count"></span></div>
    <div class="table-wrap"><table class="data"><thead><tr>${columns.map((c, i) =>
      `<th data-i="${i}" class="${c.num ? "num" : ""} ${c.cls || ""}">${esc(c.label)}${c.tag ? `<small>${esc(c.tag)}</small>` : ""}</th>`).join("")}
    </tr></thead><tbody></tbody></table></div>`;
  const tbody = $("tbody", host);
  let sort = { i: 0, dir: 1 }, open = null;
  const render = () => {
    const shown = rows.filter(r => filters.test(r, host));
    const c = columns[sort.i];
    shown.sort((a, b) => {
      const x = c.sort(a), y = c.sort(b);
      if (x === y) return 0;
      if (x === undefined || x === null || x === "") return 1;
      if (y === undefined || y === null || y === "") return -1;
      return (x > y ? 1 : -1) * sort.dir;
    });
    $(".count", host).textContent = `${shown.length} of ${rows.length}`;
    tbody.innerHTML = shown.map(r => `<tr class="row${open === key(r) ? " open" : ""}" data-k="${esc(key(r))}">${columns.map(c =>
      `<td class="${c.num ? "num" : ""} ${c.cls || ""}">${c.html(r)}</td>`).join("")}</tr>` +
      (open === key(r) ? `<tr class="detail"><td colspan="${columns.length}"></td></tr>` : "")).join("");
    $$("thead th", host).forEach(th => th.removeAttribute("aria-sort"));
    $(`thead th[data-i="${sort.i}"]`, host).setAttribute("aria-sort", sort.dir > 0 ? "ascending" : "descending");
    if (open !== null) { const td = $("tr.detail td", tbody); const r = rows.find(r => key(r) === open); if (td && r) detail(r, td); }
  };
  host.addEventListener("input", render);
  $("thead", host).addEventListener("click", e => {
    const th = e.target.closest("th"); if (!th) return;
    const i = +th.dataset.i; sort = { i, dir: sort.i === i ? -sort.dir : 1 }; render();
  });
  tbody.addEventListener("click", e => {
    const tr = e.target.closest("tr.row"); if (!tr || e.target.closest("a")) return;
    open = open === tr.dataset.k ? null : tr.dataset.k; render();
  });
  render();
}
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];

function tagTable(tags, skip = []) {
  return `<table class="tags">${Object.entries(tags).filter(([t]) => !skip.includes(t)).map(([t, list]) =>
    list.map(a => `<tr><td>${esc(t)}</td><td>${a.length ? a.map(esc).join(" ") : none("(flag)")}</td></tr>`).join("")).join("")}</table>`;
}

// ---------- buildings ----------
const isFactory = b => b.types.includes("TYPE_FACTORY");
function flows(b, tag) {
  const w = first(b.tags, "$WORKERS_NEEDED");
  const list = b.tags[tag] || [];
  if (!list.length) return none();
  return `<ul class="flat">${list.map(([res, rate]) => {
    const full = isFactory(b) ? fullStaffPerDay(rate, w) : null;
    return `<li title="${esc(tag)} ${esc(res)} ${esc(rate)}">${esc(res)} ${fmt(rate)}${full !== null ? `<span class="sub">× ${fmt(w)} workers = ${fmt(full)} /day</span>` : ""}</li>`;
  }).join("")}${tag === "$CONSUMPTION" ? (b.tags["$CONSUMPTION_PER_SECOND"] || []).map(([res, rate]) =>
    `<li title="$CONSUMPTION_PER_SECOND">${esc(res)} ${fmt(rate)} <span class="sub">$CONSUMPTION_PER_SECOND</span></li>`).join("") : ""}</ul>`;
}
const bName = b => b.name || b.id;
const bCap = b => serviceCapacity(first(b.tags, "$CITIZEN_ABLE_SERVE"), first(b.tags, "$WORKERS_NEEDED"));
const residents = b => {
  if (!b.types.includes("TYPE_LIVING")) return null;
  const s = (b.tags["$STORAGE"] || []).find(a => a[0] === "RESOURCE_TRANSPORT_PASSANGER");
  return s ? s[1] : null;
};
const buildingTypes = [...new Set(B.buildings.flatMap(b => b.types))].sort();

const LAYER = {
  road: ["#555", "Road"], path: ["#3f7a3a", "Footpath"], rail: ["#7a4b2a", "Rail"], tram: ["#a86a12", "Tram"],
  station: ["#2b5c8a", "Vehicle station"], parking: ["#7d8fa3", "Parking"], power: ["#c9a400", "Power"],
  heat: ["#c2410c", "Heating"], pipe: ["#0e7490", "Pipe / water / sewage"], conveyor: ["#6d28d9", "Conveyor / cableway"],
  air: ["#64748b", "Airport"], water: ["#0284c7", "Water"],
};

async function planSVG(b) {
  const L = (await getLayouts()).get(b.id);
  if (!L || (!L.nodes.length && !L.layout.length)) return `<p class="none">No model boxes or connection points in the files.</p>`;
  const pts = L.layout.flatMap(l => l.pts);
  const bb = planBounds(L.nodes, pts);
  const w = bb.maxX - bb.minX, h = bb.maxZ - bb.minZ;
  const pad = Math.max(w, h) * 0.08 + 4, barSpace = Math.max(w, h) * 0.12 + 6;
  const vx = bb.minX - pad, vy = -bb.maxZ - pad, vw = w + 2 * pad, vh = h + 2 * pad + barSpace;
  const sw = Math.max(vw, vh) / 300; // stroke width in metres for a ~300 px drawing
  const bar = scaleBarLength(w * 0.4 || 10);
  const boxes = L.nodes.map(n => `<rect x="${n.min[0]}" y="${-n.max[2]}" width="${round(n.max[0] - n.min[0], 2)}" height="${round(n.max[2] - n.min[2], 2)}"
     fill="#d9d2c4" fill-opacity="0.55" stroke="#8c8475" stroke-width="${sw}"><title>model part ${esc(n.node)}</title></rect>`).join("");
  const used = new Set();
  const lines = L.layout.map(l => {
    const [col] = LAYER[l.layer] || ["#000"]; used.add(l.layer);
    const title = `<title>${esc(l.tag)} (line ${l.line})</title>`;
    if (l.tag.endsWith("_SQUARE") && l.pts.length === 2) {
      const [[x1, z1], [x2, z2]] = l.pts;
      return `<rect x="${Math.min(x1, x2)}" y="${-Math.max(z1, z2)}" width="${Math.abs(x2 - x1)}" height="${Math.abs(z2 - z1)}" fill="${col}" fill-opacity="0.08" stroke="${col}" stroke-width="${sw}" stroke-dasharray="${sw * 4} ${sw * 3}">${title}</rect>`;
    }
    if (l.pts.length === 1) { const [x, z] = l.pts[0]; return `<circle cx="${x}" cy="${-z}" r="${sw * 2.5}" fill="${col}">${title}</circle>`; }
    return `<polyline points="${l.pts.map(([x, z]) => `${x},${-z}`).join(" ")}" fill="none" stroke="${col}" stroke-width="${sw * 2.2}" stroke-linecap="round">${title}</polyline>`;
  }).join("");
  const by = -bb.minZ + pad + barSpace * 0.45, bx = bb.minX;
  const fs = sw * 11;
  const scale = `<g font-size="${fs}" font-family="system-ui, sans-serif" fill="#1f1d1a">
    <rect x="${bx}" y="${by}" width="${bar / 2}" height="${sw * 3}" fill="#1f1d1a"/><rect x="${bx + bar / 2}" y="${by}" width="${bar / 2}" height="${sw * 3}" fill="#fff" stroke="#1f1d1a" stroke-width="${sw * 0.6}"/>
    <text x="${bx}" y="${by + sw * 3 + fs * 1.1}">0</text><text x="${bx + bar}" y="${by + sw * 3 + fs * 1.1}" text-anchor="end">${bar} m</text></g>`;
  const ax = bb.maxX, ay = by + sw * 6;
  const axis = `<g stroke="#1f1d1a" stroke-width="${sw}" fill="#1f1d1a" font-size="${fs}" font-family="system-ui, sans-serif">
    <line x1="${ax}" y1="${ay}" x2="${ax}" y2="${ay - fs * 2.2}"/><path d="M${ax} ${ay - fs * 2.6} l${-fs * 0.35} ${fs * 0.6} h${fs * 0.7}z"/>
    <text x="${ax - fs * 0.6}" y="${ay - fs * 0.6}" text-anchor="end" stroke="none">+z</text></g>`;
  const legend = [...used].map(k => `<span><i style="background:${LAYER[k][0]}"></i>${LAYER[k][1]}</span>`).join("");
  return `<figure class="plan" style="margin:0">
    <svg viewBox="${round(vx, 2)} ${round(vy, 2)} ${round(vw, 2)} ${round(vh, 2)}" role="img" aria-label="Plan of ${esc(bName(b))}">${boxes}${lines}${scale}${axis}</svg>
    <div class="legend"><span><i style="background:#d9d2c4;height:10px"></i>Model part (.bbox)</span>${legend}<span>Dashed box: connection area (<code>_SQUARE</code>)</span></div>
    <figcaption>Plan view, 1 unit = 1 m. Axes are the model's own: x to the right, +z up. The building turns when you place it, so this arrow is not north.
      Hover a shape to see its config tag.</figcaption></figure>`;
}

async function buildingDetail(b, td) {
  td.innerHTML = `<div class="detail-grid"><div>${none("Loading plan…")}</div><div>
    <p class="src">Config: <code>${esc(b.file)}</code><br>Model boxes: <code>${esc(b.size?.file || "none")}</code></p>
    ${b.size ? `<p>Model: ${fmt(b.size.width_x)} m (x) × ${fmt(b.size.length_z)} m (z), top at ${fmt(b.size.height)} m
      <span class="sub">${esc(b.size.formula)}</span></p>` : ""}
    ${b.extent_with_connections ? `<p>With connection points: ${fmt(b.extent_with_connections.width_x)} × ${fmt(b.extent_with_connections.length_z)} m
      <span class="sub">${esc(b.extent_with_connections.formula)}</span></p>` : ""}
    ${(b.research || []).length ? `<p>Research: ${b.research.map(r => `<strong>${esc(r.name || r.research)}</strong> <code>${esc(r.tag)} ${esc(r.args.join(" "))}</code>`).join("<br>")}</p>` : ""}
    <h3 style="font-size:1rem;margin:10px 0 4px">All tags read from the config</h3>${tagTable(b.tags)}</div></div>`;
  td.firstElementChild.firstElementChild.innerHTML = await planSVG(b);
}

function researchCell(b) {
  if (!b.research?.length) return none();
  return `<ul class="flat">${[...new Map(b.research.map(r => [r.research, r])).values()].map(r =>
    `<li title="${esc(r.tag)} ${esc(r.args.join(" "))}">${esc(r.name || r.research)}</li>`).join("")}</ul>`;
}

table($("#tab-buildings"), {
  key: b => b.id,
  rows: B.buildings,
  filters: {
    html: `<input type="search" name="q" placeholder="Search name, id, resource…" aria-label="Search buildings">
      <select name="type" aria-label="Building type"><option value="">All types</option>${buildingTypes.map(t => `<option>${esc(t)}</option>`).join("")}</select>
      <label><input type="checkbox" name="cwc" checked> include <code>cwc/</code> buildings</label>
      <label><input type="checkbox" name="obs"> include <code>$OBSOLETE</code></label>`,
    test(b, host) {
      const q = $("[name=q]", host).value.trim().toLowerCase(), t = $("[name=type]", host).value;
      if (t && !b.types.includes(t)) return false;
      if (!$("[name=cwc]", host).checked && b.cwc) return false;
      if (!$("[name=obs]", host).checked && b.tags["$OBSOLETE"]) return false;
      if (!q) return true;
      const hay = [b.name, b.id, ...b.types, ...Object.values(b.tags["$PRODUCTION"] || []).flat(), ...Object.values(b.tags["$CONSUMPTION"] || []).flat()].join(" ").toLowerCase();
      return hay.includes(q);
    },
  },
  detail: buildingDetail,
  columns: [
    { label: "Building", sort: b => bName(b).replace(/^["'\s]+/, "").toLowerCase(), html: b => `<strong>${esc(bName(b))}</strong><span class="sub">${esc(b.id)}</span>${b.tags["$OBSOLETE"] ? chip("$OBSOLETE", "warn") : ""}${b.tags["$CIVIL_BUILDING"] ? chip("$CIVIL_BUILDING") : ""}` },
    { label: "Type", tag: "$TYPE_* / $SUBTYPE_*", cls: "hide-sm", sort: b => b.types[0], html: b => b.types.map(t => chip(strip(t, "TYPE_"))).join("") + b.subtypes.map(t => chip(strip(t, "SUBTYPE_"))).join("") },
    { label: "Size (m)", tag: ".bbox x × z", num: true, sort: b => b.size ? b.size.width_x * b.size.length_z : null, html: b => b.size ? `${fmt(b.size.width_x)} × ${fmt(b.size.length_z)}${b.size.height > 0 ? `<span class="sub">${fmt(b.size.height)} m high</span>` : ""}` : none() },
    { label: "Workers", tag: "$WORKERS_NEEDED", num: true, sort: b => first(b.tags, "$WORKERS_NEEDED"), html: b => {
      const w = first(b.tags, "$WORKERS_NEEDED"), p = first(b.tags, "$PROFESORS_NEEDED");
      return (w !== undefined ? fmt(w) : none()) + (p !== undefined ? `<span class="sub">+ ${fmt(p)} professors</span>` : ""); } },
    { label: "Capacity", tag: "$CITIZEN_ABLE_SERVE × workers", num: true, sort: b => bCap(b), html: b => {
      const c = bCap(b);
      if (c !== null) return `${fmt(c)}<span class="sub">${fmt(first(b.tags, "$CITIZEN_ABLE_SERVE"))} × ${fmt(first(b.tags, "$WORKERS_NEEDED"))}</span>`;
      const r = residents(b); return r !== null ? `${fmt(r)}<span class="sub">residents</span>` : none(); } },
    { label: "Needs", tag: "$CONSUMPTION per worker/day", sort: b => (b.tags["$CONSUMPTION"] || [[""]])[0][0], html: b => flows(b, "$CONSUMPTION") },
    { label: "Produces", tag: "$PRODUCTION per worker/day", sort: b => (b.tags["$PRODUCTION"] || [[""]])[0][0], html: b => flows(b, "$PRODUCTION") },
    { label: "Unlocked by research", tag: "research.ini", cls: "hide-sm", sort: b => b.research?.[0]?.name, html: researchCell },
  ],
});

// ---------- vehicles ----------
const vKind = v => {
  const t = strip(first(v.tags, "$TYPE") || "", "VEHICLETYPE_");
  const extra = Object.keys(v.tags).filter(k => k.startsWith("$TRAINGROUP_") || k.startsWith("$SKILL_")).map(k => strip(k, /^\$(TRAINGROUP_|SKILL_)/));
  return [t, ...extra];
};
const vKinds = [...new Set(V.vehicles.map(v => vKind(v)[0]))].sort();
table($("#tab-vehicles"), {
  key: v => v.folder + "/" + v.id,
  rows: V.vehicles,
  filters: {
    html: `<input type="search" name="q" placeholder="Search name, id, cargo, country…" aria-label="Search vehicles">
      <select name="kind" aria-label="Vehicle type"><option value="">All types</option>${vKinds.map(t => `<option>${esc(t)}</option>`).join("")}</select>
      <label>Available in <input type="number" name="year" min="1900" max="2100" placeholder="any year" style="width:7em"></label>`,
    test(v, host) {
      const q = $("[name=q]", host).value.trim().toLowerCase(), k = $("[name=kind]", host).value, y = parseInt($("[name=year]", host).value, 10);
      if (k && vKind(v)[0] !== k) return false;
      if (y && availableIn(y, first(v.tags, "$AVAILABLE", 0), first(v.tags, "$AVAILABLE", 1)) !== true) return false;
      if (!q) return true;
      return [v.name, v.id, v.country, first(v.tags, "$RESOURCE_TRANSPORT_TYPE"), ...vKind(v)].join(" ").toLowerCase().includes(q);
    },
  },
  detail(v, td) {
    td.innerHTML = `<p class="src">Config: <code>${esc(v.file)}</code></p>${v.desc ? `<p>${esc(v.desc)}</p>` : ""}
      ${v.research ? `<p>Unlocked by research: ${v.research.map(id => esc(researchById.get(id)?.name || id)).join(", ")} <code>$UNLOCK_VEHICLE_IDENT</code></p>` : ""}
      ${tagTable(v.tags)}`;
  },
  columns: [
    { label: "Vehicle", sort: v => (v.name || v.id).toLowerCase(), html: v => `<strong>${esc(v.name || v.id)}</strong><span class="sub">${esc(v.folder)}/${esc(v.id)}</span>${v.tags["$PURCHASE_EXCLUDE"] ? chip("$PURCHASE_EXCLUDE", "warn") : ""}${v.id.startsWith("DLC") ? chip("DLC", "dlc") : ""}` },
    { label: "Type", tag: "$TYPE, $TRAINGROUP_*, $SKILL_*", sort: v => vKind(v).join(" "), html: v => vKind(v).map(k => chip(k)).join("") },
    { label: "Available", tag: "$AVAILABLE from to", num: true, sort: v => first(v.tags, "$AVAILABLE", 0), html: v => {
      const a = v.tags["$AVAILABLE"]?.[0]; return a ? `${fmt(a[0])}–${a[1] !== undefined ? fmt(a[1]) : ""}` : none(); } },
    { label: "Speed", tag: "$MOVEMENT_SPEED", num: true, sort: v => first(v.tags, "$MOVEMENT_SPEED"), html: v => first(v.tags, "$MOVEMENT_SPEED") !== undefined ? fmt(first(v.tags, "$MOVEMENT_SPEED")) : none() },
    { label: "Capacity", tag: "$RESOURCE_CAPACITY", num: true, sort: v => first(v.tags, "$RESOURCE_CAPACITY"), html: v => {
      const c = first(v.tags, "$RESOURCE_CAPACITY"), t = first(v.tags, "$RESOURCE_TRANSPORT_TYPE");
      return (c !== undefined ? fmt(c) : none()) + (t ? `<span class="sub">${esc(strip(t, "RESOURCE_TRANSPORT_"))}</span>` : ""); } },
    { label: "Power kW", tag: "$MOVEMENT_POWER_KW", num: true, cls: "hide-sm", sort: v => first(v.tags, "$MOVEMENT_POWER_KW"), html: v => first(v.tags, "$MOVEMENT_POWER_KW") !== undefined ? fmt(first(v.tags, "$MOVEMENT_POWER_KW")) : none() },
    { label: "Cost tag", tag: "$COST_RUB / $COST_USD", num: true, cls: "hide-sm", sort: v => first(v.tags, "$COST_RUB") ?? first(v.tags, "$COST_USD"), html: v => {
      const r = first(v.tags, "$COST_RUB"), u = first(v.tags, "$COST_USD");
      return [r !== undefined ? `${fmt(r)} RUB` : "", u !== undefined ? `${fmt(u)} USD` : ""].filter(Boolean).join("<br>") || none(); } },
    { label: "Country", tag: "$COUNTRY", cls: "hide-sm", sort: v => v.country, html: v => v.country ? esc(v.country) : none() },
  ],
});

// ---------- research ----------
const unlockedBy = new Map();
for (const r of R.research) for (const [t, list] of Object.entries(r.tags)) if (t.startsWith("$UNLOCK_RESEARCH")) for (const a of list) {
  const id = String(a[0]); if (!unlockedBy.has(id)) unlockedBy.set(id, []); unlockedBy.get(id).push(r.id);
}
const bById = new Map(B.buildings.map(b => [b.id, b]));
const rName = id => researchById.get(id)?.name || id;
function unlocks(r) {
  const out = [];
  for (const [t, list] of Object.entries(r.tags)) if (t.startsWith("$UNLOCK_RESEARCH")) for (const a of list) out.push(`<li>→ ${esc(rName(String(a[0])))}</li>`);
  for (const l of r.building_links) {
    const names = [...new Set(l.buildings.map(id => bName(bById.get(id))))];
    out.push(`<li><code>${esc(l.tag)} ${esc(l.args.join(" "))}</code>${l.comment ? ` <em>(${esc(l.comment)})</em>` : ""}${names.length
      ? `<span class="sub">${esc(names.slice(0, 8).join(", "))}${names.length > 8 ? ` +${names.length - 8} more` : ""}</span>`
      : `<span class="sub">No building matched in the files${l.tag.includes("TYPE") ? " (numeric type code)" : ""}</span>`}</li>`);
  }
  for (const [t, list] of Object.entries(r.tags)) if (t.startsWith("$UNLOCK_") && !t.startsWith("$UNLOCK_RESEARCH") && !t.startsWith("$UNLOCK_BUILDING") && t !== "$UNLOCK_VEHICLE_IDENT")
    for (const a of list) out.push(`<li><code>${esc(t)} ${esc(a.join(" "))}</code></li>`);
  const veh = r.tags["$UNLOCK_VEHICLE_IDENT"]?.length;
  if (veh) out.push(`<li>${veh} vehicle(s) <code>$UNLOCK_VEHICLE_IDENT</code></li>`);
  return out.length ? `<ul class="flat">${out.join("")}</ul>` : none();
}
table($("#tab-research"), {
  key: r => r.id,
  rows: R.research,
  filters: {
    html: `<input type="search" name="q" placeholder="Search research…" aria-label="Search research">
      <label><input type="checkbox" name="dlc"> include <code>$DLC5</code> research</label>`,
    test(r, host) {
      const q = $("[name=q]", host).value.trim().toLowerCase();
      if (!$("[name=dlc]", host).checked && (r.tags["$DLC5"] || r.category.includes("SPACE"))) return false;
      return !q || [r.name, r.id, r.desc].join(" ").toLowerCase().includes(q);
    },
  },
  detail(r, td) { td.innerHTML = `<p class="src">Config: <code>${esc(R.meta.file)}</code>, from line ${r.line}</p>${r.desc ? `<p>${esc(r.desc)}</p>` : ""}${tagTable(r.tags)}`; },
  columns: [
    { label: "Research", sort: r => (r.name || r.id).toLowerCase(), html: r => `<strong>${esc(r.name || r.id)}</strong><span class="sub">${esc(r.id)}</span>${r.tags["$DLC5"] ? chip("$DLC5", "dlc") : ""}` },
    { label: "Category", tag: "$TYPE_*", cls: "hide-sm", sort: r => r.category.join(), html: r => r.category.map(c => chip(c)).join("") },
    { label: "Cost", tag: "$COST", num: true, sort: r => first(r.tags, "$COST"), html: r => fmt(first(r.tags, "$COST")) },
    { label: "Year", tag: "$YEAR", num: true, sort: r => first(r.tags, "$YEAR"), html: r => first(r.tags, "$YEAR") !== undefined ? fmt(first(r.tags, "$YEAR")) : none() },
    { label: "From start", tag: "$AVAILABLE", sort: r => (r.tags["$AVAILABLE"] ? 0 : 1), html: r => r.tags["$AVAILABLE"] ? "yes" : none() },
    { label: "Needs research", tag: "reverse of $UNLOCK_RESEARCH", cls: "hide-sm", sort: r => unlockedBy.get(r.id)?.[0], html: r => unlockedBy.has(r.id) ? unlockedBy.get(r.id).map(id => esc(rName(id))).join("<br>") : none() },
    { label: "Unlocks", sort: r => r.building_links.length, html: unlocks },
  ],
});

// ---------- tabs ----------
function show(tab) {
  $$(".tabs button").forEach(b => b.setAttribute("aria-selected", String(b.dataset.tab === tab)));
  $$("[role=tabpanel]").forEach(p => (p.hidden = p.id !== "tab-" + tab));
}
$(".tabs").addEventListener("click", e => { const b = e.target.closest("button"); if (b) { history.replaceState(null, "", "#" + b.dataset.tab); show(b.dataset.tab); } });
show(["buildings", "vehicles", "research"].includes(location.hash.slice(1)) ? location.hash.slice(1) : "buildings");
