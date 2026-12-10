// Overview: map of the republic + population control. All maths in calc.js (scalePlan, perWorkersPerDay).
import { $, esc, load, fmt, factLink, factHref } from "./common.js";
import { zoomable, detail, labels, labelText, hud, hudBoxes, NEW_COLOUR, signalMarks } from "./plandraw.js";
import { lineMaker, isStation, RAIL_STATIONS } from "./lines.js";
import { planModel } from "./plan.js";
import { researchModel } from "./research.js";
import { scalePlan, neededBuildings, powerLoad, mwhPerDay, textBox, dropOverlaps, boxesHit, perWorkersPerDay, stepDiff, neededEdges, pipeSwitches, footprint, findSite, findText, foodChain, buildingYield, fieldYield, pickYield, polylineLength } from "./calc.js";

const [D, F, B, V, RS] = await Promise.all([load("data/districts.json"), load("data/facts.json"), load("data/buildings.json"), load("data/vehicles.json"), load("data/research.json")]);
const SAVE = await load("data/save.json").catch(() => null);                 // my save game (tools/parse_save.py), if there is one
const fact = new Map(F.facts.map(f => [f.id, f]));
const v = (id, k) => (k ? fact.get(id).value[k] : fact.get(id).value);
const bld = new Map(B.buildings.map(b => [b.id, b]));
const PM = planModel({ D, F, B }), P = PM.P, wellOutput = P.wellOutput;
const { amount, R, USE, YROWS, YDEF, one, SIZED, FED, follows } = PM;

// Population control: whole microdistricts (my request, 2026-12-03); range from docs/my-game.md, default my goal; ticks at the two achievements.
const GOAL = v("my.goal.population");
const [POP_MIN, POP_MAX] = v("my.slider.range");
const MD = D.districts.find(d => d.id === "microdistrict"), MD_RES = MD.buildings.reduce((t, b) => t + (b.residents || 0), 0);
const nMdFor = pop => Math.max(1, Math.ceil(pop / MD_RES));
const N_MAX = Math.min(MD.instances.length, nMdFor(POP_MAX));
// ?md=N keeps the number of microdistricts on a refresh or in a shared link
const N_URL = Math.round(+new URLSearchParams(location.search).get("md"));
const N_START = N_URL >= nMdFor(POP_MIN) && N_URL <= N_MAX ? N_URL : nMdFor(GOAL);
$("#control").innerHTML = `<label for="pop"><strong>Microdistricts</strong></label>
  <input type="range" id="pop" min="${nMdFor(POP_MIN)}" max="${N_MAX}" step="1" value="${N_START}" list="marks">
  <datalist id="marks"><option value="${nMdFor(v("ach.soviet_society", "pop"))}" label="Soviet Society"></option><option value="${nMdFor(GOAL)}" label="Soviet Paradise"></option></datalist>
  <output id="popout" for="pop"></output>`;

const KIND = { farm: "#cfe0a8", residential: "#d9c9a3", civic: "#c27b62", logistics: "#7d8fa3", utility: "#5aa0c8", waste: "#8d969b", industry: "#a86a52", transport: "#6b6b6b" };
const DEP = { coal: "#222", iron: "#b5523b", oil: "#c79a1f", bauxite: "#d26fa5" };

// Network layers (designed in tools/design_districts.py; drawn offset so they do not hide each other).
const LAYERS = [   // w and off in screen pixels
  { id: "road", label: "main roads (between the districts)", colour: "#6b6b6b", w: 2.5, off: 0 },
  { id: "rail", label: "railway (double track)", colour: "#1f1d1a", w: 2, off: -3, double: true },
  { id: "power", label: "high-voltage lines", colour: "#e09200", w: 1.8, off: 3 },
  { id: "water", label: "water mains", colour: "#2b7bd6", w: 1.8, off: 6 },
  { id: "sewage", label: "sewage mains", colour: "#7a5230", w: 1.8, off: 9 },
  { id: "passenger", label: "passenger railway (double track)", colour: "#7b1fa2", w: 2.5, off: 0, double: true },
  { id: "bus", label: "bus lines", colour: "#c0392b", w: 1.6, off: -6, dash: [4, 3] },
  { id: "droad", label: "district roads (inside the districts)", colour: "#6b6b6b", inside: true },
  { id: "path", label: "footpaths (inside the districts)", colour: "#3f7a3a", inside: true },
  { id: "signal", label: "train signals (zoom in)", colour: "#1f1d1a", inside: true },
];
const shown = new Set(["road", "droad", "power", "water", "sewage", "bus", "rail", "passenger", "path", "signal"]);
const VIEW = { hide: false, fresh: true, dims: true, terrain: !!SAVE, built: !!SAVE }; // hide what is not needed; outline what this microdistrict adds; district borders and sizes
const nodeDistrict = new Map(D.nodes.map(n => [n.id, n]));
function activeIds(s) {
  const act = new Set(["somhasca", "west_crossing"]);
  for (const d of D.districts) {
    const sd = s.districts.find(x => x.id === d.id);
    d.instances.forEach((inst, i) => { if (i < sd.drawn) act.add(inst.id); });
  }
  return act;
}
const LM = lineMaker({ D, F, V, B });
/** A passenger stop's load (LM.stopLoad), with a chip when more workers use it a shift than it holds at once. */
const loadShort = x => `${x.workers ? `${fmt(x.workers, 0)} workers a shift` : "no workers in the plan"}, holds ${x.holds}${x.alt ? ` (wiki: ${x.alt})` : ""}${x.workers > x.holds ? " (more than it holds)" : ""}`;
/** Map mark for a stop used by more workers a shift than it holds: a circled "!" at its top-right corner (a shape, not a colour). */
const overMark = (cx, cy, upp, title) => `<g><circle cx="${cx}" cy="${cy}" r="${7 * upp}" fill="#fff" stroke="#1f1d1a" stroke-width="${1.5 * upp}"/><text x="${cx}" y="${cy + 4 * upp}" font-size="${11 * upp}" font-weight="bold" text-anchor="middle">!</text><title>${esc(title)}</title></g>`;
/** A rail station's length against its longest train (LM.trackFit), with a chip when a train is too long for it. */
const fitCell = x => !x ? "—" : `${esc(LM.trackFitText(x))}${x.over ? ` <span class="chip warn">too long</span>` : ""}`;
/** Which trucks each technical services holds: the garbage trucks of its town (TRUCK GARBAGE 1: main, 2: east), decisions 43 and 46.
 *  Slots: $WORKING_VEHICLES_NEEDED (game files). */
const officeText = trucks => {
  const slots = bld.get("technical_services_big").tags["$WORKING_VEHICLES_NEEDED"][0][0];
  const line = n => trucks.find(l => l.name === n), say = l => l ? `${l.n} × ${esc(l.truck.name.trim())}` : null;
  const rows = [[1, "main town: the centre's office (and the one in waste processing for the workplaces east of the town)"], [2, "east town: the office south of the town (and the one at the east waste transfer for the coal mines)"]]
    .map(([k, where]) => [where, [say(line(`TRUCK GARBAGE ${k}`)) && `${say(line(`TRUCK GARBAGE ${k}`))} for the stands`, say(line(`TRUCK INDUSTRY ${k}`)) && `${say(line(`TRUCK INDUSTRY ${k}`))} for the industrial buildings`].filter(Boolean)])
    .filter(r => r[1].length);
  if (!rows.length) return "";
  return `<p><strong>Technical services: what to put in them</strong> (decision 49; each holds ${slots} trucks). ${rows.map(([w, l]) => `${w}: ${l.join(", ")}`).join("; ")}.
    Their working range follows the roads ${factLink("ingame.tech_range_roads")}: set it to 3.5 km ${factLink("tech.range")}. Small garbage trucks empty the stands in the microdistricts; only big container trucks empty industrial buildings, and a factory whose waste is not collected stops ${factLink("waste.big_truck")} ${factLink("ingame.garbage_stops_production")}. Set mixed waste to the town\u2019s dump with claw (main town: in waste processing; east town: at the east waste transfer) and hazardous waste to the hazardous waste dump in waste processing. No snowplows (seasons off) and no water or sewage trucks (piped) ${factLink("vehicle.snowplow")} ${factLink("vehicle.technical_water")}.</p>`;
};
const stopCell = x => !x ? "—" : `holds ${x.holds}${x.alt ? ` <span class="sub">(wiki: ${x.alt})</span>` : ""}<br>${x.workers ? `${fmt(x.workers, 0)} workers a shift${x.how ? ` <span class="sub">(${esc(x.how)})</span>` : ""}` : "no workers in the plan"}${x.workers > x.holds ? ` <span class="chip warn">more than it holds</span>` : ""}`;
let busCache = null;
/** Bus and train lines for the plan being shown (lines.js): microdistricts in use, and the jobs of the buildings needed. */
function linesOf(s) {
  if (busCache?.s === s) return busCache;
  return busCache = linesFor(s);
}
function linesFor(s) {
  const { jobsAt, needAt } = LM.busInputs(s, P);
  const count = ref => s.districts.reduce((n, d) => n + d.copies * d.groups.filter(g => g.ref === ref).reduce((a, g) => a + g.count, 0), 0);
  const bus = s.microdistricts ? LM.busSeries(s.microdistricts, k => scalePlan(k * MD_RES, D.districts, params()), P, JSON.stringify(params())) : [];
  return { s, bus, ptrain: LM.passengerLines(jobsAt, activeIds(s)), truck: LM.truckLines(count, { workers: s.workers, mds: MD.instances.map(i => i.id).filter(id => activeIds(s).has(id)) }), train: LM.trainLines(count, activeIds(s)), needAt };
}
// ---- railway junctions (tools/design_districts.py finds them where the drawn tracks meet; signals from the Ultimate Train Guide)
const SIGNALS = {
  junction: { label: "junction", text: "chain signal on every track into it, normal signal on every track out of it", facts: ["rail.chain_junction", "rail.chain_next_normal"] },
  crossing: { label: "railway crossing", text: "chain (or mixed) signals pointing into the crossing; it merges the blocks of both lines", facts: ["rail.crossing_chain", "rail.crossing_merge"] },
  road: { label: "road crossing", text: "how a road crosses a railway is not in docs/", facts: [] },
};
const trackOn = (t, act) => t.startsWith("passenger ") ? act.has(t.slice(10).replace("heavy", "heavy_station")) : t.startsWith("road ") ? true
  : t.split("–").every(x => act.has(x.split("~")[0]));
function junctionsOn(s) {
  const act = activeIds(s);
  return D.networks.rail_junctions.map(j => {
    const rails = j.tracks.filter(t => !t.startsWith("road ")), used = rails.filter(t => trackOn(t, act)).length;
    return { ...j, on: j.kind === "junction" ? used >= 2 : used === rails.length };      // a junction matters once two of its tracks are used
  });
}
/** Water and sewage switches per site in use (pipeSwitches): mains on to the sites beyond + the site's own substations. */
function switchesOf(s) {
  const act = activeIds(s), L = linesOf(s), base = x => x.split("~")[0];
  const ends = new Set(act); if (!act.has("west_export")) ends.delete("west_crossing");
  const out = {};
  for (const [k, sub, root] of [["water", "water_substation", "water"], ["sewage", "sewage_substation", "sewage"]]) {
    const local = new Map();
    for (const d of D.districts) d.instances.forEach(inst => { const row = L.needAt.get(inst.id); if (!row) return;
      const n = d.buildings.filter((b, i) => row[i] && b.ref === sub).length; if (n) local.set(inst.id, n); });
    out[k] = pipeSwitches(D.networks[k], neededEdges(D.networks[k], ends, base), root, local, base);
  }
  return out;
}
/** Map marks for them at each site's entry: a square for water, a diamond for sewage (shapes, not only colours), with the count. */
function switchMarks(s, upp) {
  const sw = switchesOf(s), r = 7 * upp, nodes = new Map(D.nodes.map(n => [n.id, n]));
  return [["water", "#2b6cb0", (x, y) => `<rect x="${x - r}" y="${y - r}" width="${2 * r}" height="${2 * r}"`], ["sewage", "#7a4a2a", (x, y) => `<path d="M${x} ${y - r * 1.3} l${r * 1.3} ${r * 1.3} l${-r * 1.3} ${r * 1.3} l${-r * 1.3} ${-r * 1.3}z"`]]
    .filter(([k]) => shown.has(k)).map(([k, c, shape], j) => [...sw[k]].map(([site, n]) => {
      const p = nodes.get(site)?.port; if (!p) return "";
      const x = p[0] + (j ? 3 : -3) * r, y = p[1] - 3 * r;
      return `<g>${shape(x, y)} fill="#fff" stroke="${c}" stroke-width="${2 * upp}"/><text x="${x}" y="${y + 4 * upp}" font-size="${10 * upp}" text-anchor="middle">${n}</text><title>${site}: ${n} ${k} switch${n > 1 ? "es" : ""}</title></g>`;
    }).join("")).join("");
}
function junctionMarks(s, upp) {
  if (!shown.has("rail") && !shown.has("passenger")) return "";
  return junctionsOn(s).filter(j => j.on || !VIEW.hide).map(j => {
    const [x, y] = j.pt, r = 7 * upp, o = j.on ? 1 : 0.3, t = `<title>${esc(j.id)}: ${esc(SIGNALS[j.kind].label)} (${esc(j.tracks.join(", "))}) — ${esc(SIGNALS[j.kind].text)}</title>`;
    if (j.kind === "junction") return `<g opacity="${o}"><path d="M${x} ${y - r} L${x + r} ${y} L${x} ${y + r} L${x - r} ${y}Z" fill="#fff" stroke="#1f1d1a" stroke-width="${1.5 * upp}"/><text x="${x}" y="${y + 3 * upp}" font-size="${8 * upp}" text-anchor="middle">J</text>${t}</g>`;
    if (j.kind === "crossing") return `<g opacity="${o}"><circle cx="${x}" cy="${y}" r="${r}" fill="#fff" stroke="#b3261e" stroke-width="${1.5 * upp}"/><text x="${x}" y="${y + 3 * upp}" font-size="${8 * upp}" text-anchor="middle" fill="#b3261e">X</text>${t}</g>`;
    return `<g opacity="${o}"><rect x="${x - r * 0.6}" y="${y - r * 0.6}" width="${r * 1.2}" height="${r * 1.2}" fill="#fff" stroke="#6b6b6b" stroke-width="${upp}"/>${t}</g>`;
  }).join("");
}
const SIGNAL_UPP = 3;          // metres per pixel below which signals show (200 m = 67 px)
function signalsOn(s) {
  const act = activeIds(s);
  return D.networks.signals.map(g => ({ ...g, on: g.tracks.some(t => trackOn(t, act)), passenger: g.tracks.every(t => t.startsWith("passenger ")) }));
}
function netSignals(s, upp, [vx, vy, vw, vh]) {
  if (!shown.has("signal") || upp > SIGNAL_UPP) return "";
  const list = signalsOn(s).filter(g => (g.on || !VIEW.hide) && shown.has(g.passenger ? "passenger" : "rail") && g.pt[0] > vx - 20 && g.pt[0] < vx + vw + 20 && g.pt[1] > vy - 20 && g.pt[1] < vy + vh + 20);
  return signalMarks(list, upp, g => g.on ? 1 : 0.3);
}
function junctions(s) {
  const list = junctionsOn(s), n = k => list.filter(j => j.kind === k && j.on).length;
  const name = x => { const d = nodeDistrict.get(x)?.district; return d ? `<a href="districts/${d}.html">${esc(x)}</a>` : esc(x); };
  const rows = list.map(j => `<tr class="${j.on ? "" : "off"}"><td><strong>${esc(j.id)}</strong></td><td>${esc(SIGNALS[j.kind].label)}${j.kind === "junction" ? ` (${j.ways} ways)` : ""}</td><td>${name(j.near)}</td>
      <td>${j.tracks.map(esc).join("<br>")}</td><td>${esc(SIGNALS[j.kind].text)} ${SIGNALS[j.kind].facts.map(f => factLink(f)).join(" ")}</td><td>${j.on ? "yes" : "not yet"}</td></tr>`).join("");
  const sl = signalsOn(s).filter(g => g.on), per = new Map();
  const act = activeIds(s);
  for (const g of sl) for (const t of g.tracks.filter(t => trackOn(t, act))) { const r = per.get(t) || { spots: 0, chain: 0, normal: 0 }; r.spots++; for (const k of g.kinds) r[k]++; per.set(t, r); }
  const tot = k => sl.reduce((a, g) => a + g.kinds.filter(x => x === k).length, 0);
  const sig = { spots: sl.length, chain: tot("chain"), normal: tot("normal"),
    rows: [...per].sort(([a], [b]) => a.localeCompare(b)).map(([t, r]) => `<tr><td>${esc(t)}</td><td class="num">${r.spots}</td><td class="num">${r.chain}</td><td class="num">${r.normal}</td></tr>`).join("") };
  $("#junctions").innerHTML = `<p>${n("junction")} junctions, ${n("crossing")} crossings of two railways and ${n("road")} road crossings in use at this population.
    Signals divide the track into blocks with one train each ${factLink("rail.blocks")}; without them, tracks with more than one train get collisions and poor performance ${factLink("rail.unsignalled")}.</p>
    <details><summary>All ${list.length} places, with their signals</summary><div class="table-wrap"><table class="data"><thead><tr><th>Mark</th><th>Kind</th><th>Near</th><th>Tracks</th><th>Signals</th><th class="num">In use</th></tr></thead><tbody>${rows}</tbody></table></div></details>
    <p class="sub">On the map: ◇ J junction, ○ X crossing of two railways, □ road crossing. They are found where the drawn tracks meet, so they are as rough as the sketch of the tracks (two-leg routes along the districts); tracks drawn on top of each other count as one track.</p>
    <h3>Signals</h3>
    <p>${sig.spots} signal spots on the lines in use: ${sig.chain} chain and ${sig.normal} normal signals. Both railways are double track ${factLink("my.freight_double_track")}: at each spot one one-way signal per track, placed with the Double semaphores tool ${factLink("rail.double_semaphores")}.
    Chain signals on every track into a junction, crossing or yard, normal signals out of them ${factLink("rail.chain_junction")} ${factLink("rail.chain_station")} ${factLink("rail.crossing_chain")}; in between, normal signals ${fmt(v("my.signal_spacing"), 0)} m apart ${factLink("my.signal_spacing")}, so each block holds a whole train (longest ${fmt(v("my.max_train_length"), 0)} m ${factLink("my.max_train_length")}).</p>
    <div class="table-wrap"><table class="data"><thead><tr><th>Line</th><th class="num">Signal spots</th><th class="num">Chain</th><th class="num">Normal</th></tr></thead><tbody>${sig.rows}</tbody></table></div>
    <p class="sub">On the map (zoom in, switch "train signals"): ▶ normal signal, ▷ chain signal, beside the track they control and pointing the way they let trains go. Which track runs which way is my choice (trains keep right), and so is the 20 m between a chain signal and its switch: neither is in docs/ <a href="missing.html#m-rail.signal_spacing">(missing data)</a>. The yards of Customs and logistics and Western export have their own signals (one-way round the yard). How roads cross railways is not in docs/ <a href="missing.html#m-rail.road_crossing">(missing data)</a>.</p>`;
}
function networks(s, upp, pick) {
  const act = activeIds(s), was = before ? activeIds(before) : new Set();
  return LAYERS.filter(l => !l.inside && shown.has(l.id) && pick(l.id)).map(l => {
    const list = l.id === "bus" ? linesOf(s).bus.map(b => ({ ...b, from: b.stops[0], to: b.stops.at(-1) })) : l.id === "passenger" ? linesOf(s).ptrain.map(p => ({ ...p, stops: [...p.stations, ...p.to], from: p.stations[0], to: p.to[0] })) : D.networks[l.id];
    // a network edge is in use when it joins sites in use, also past empty plots on the way (neededEdges)
    const ends = a => { const x = new Set(a); if (!x.has("west_export")) x.delete("west_crossing"); return x; };      // the crossing only with its district
    const base = x => x.split("~")[0], need = l.id === "bus" || l.id === "passenger" ? null : neededEdges(list, ends(act), base);
    const wasNeed = need && before ? neededEdges(list, ends(was), base) : need && new Set();
    return `<g class="net net-${l.id}" transform="translate(${l.off * upp} ${l.off * upp})">${list.map((e, i) => {
      const on = need ? need.has(i) : act.has(base(e.from)) && act.has(base(e.to)) && (!e.stops || e.stops.every(x => act.has(x)));
      if (!on && VIEW.hide) return "";
      const isNew = VIEW.fresh && on && l.id !== "bus" && !(wasNeed ? wasNeed.has(i) : was.has(base(e.from)) && was.has(base(e.to)) && (!e.stops || e.stops.every(x => was.has(x))));
      return `${isNew ? `<polyline points="${e.pts.map(p => p.join(",")).join(" ")}" fill="none" stroke="${NEW_COLOUR}" stroke-width="${(l.w + 5) * upp}" stroke-linejoin="round" opacity="0.6"><title>new with this microdistrict: ${esc(l.label)}</title></polyline>` : ""}<polyline points="${e.pts.map(p => p.join(",")).join(" ")}" fill="none" stroke="${e.treated ? "#2a9d8f" : l.colour}" stroke-width="${(l.double ? l.w + 2 : l.w) * upp}" stroke-linejoin="round"
        ${l.dash ? `stroke-dasharray="${l.dash.map(x => x * upp).join(" ")}"` : ""} opacity="${on ? 0.9 : 0.2}"><title>${esc(l.label)}: ${esc(e.from)} – ${esc(e.to)}</title></polyline>${l.double ? `<polyline points="${e.pts.map(p => p.join(",")).join(" ")}" fill="none" stroke="#eef0e4" stroke-width="${(l.w - 0.8) * upp}" stroke-linejoin="round" opacity="${on ? 1 : 0.5}" pointer-events="none"/>` : ""}`;
    }).join("")}</g>`;
  }).join("");
}

// ---- one zoomable map: districts -> their names -> every building with its label
const M = D.map;
const TOWNS = (() => {
  const rs = D.nodes.filter(n => n.district !== "west_export").map(n => n.rect);
  const x0 = Math.min(...rs.map(r => r.x)) - 700, y0 = Math.min(...rs.map(r => r.y)) - 700;
  return [x0, y0, Math.max(...rs.map(r => r.x + r.w)) + 700 - x0, Math.max(M.customs.y + 600, ...rs.map(r => r.y + r.h + 700)) - y0];
})();
const NAME_UPP = 7, DETAIL_UPP = 4;     // metres per pixel below which names, and buildings with labels, show
let now = null;                                            // the scaled plan being shown
let before = null;                                         // the plan for one microdistrict fewer (null for the first)
function drawMap(view, upp) {
  const s = now, [vx, vy, vw, vh] = view;
  const inView = r => r.x < vx + vw && vx < r.x + r.w && r.y < vy + vh && vy < r.y + r.h;
  const line = (pts, w, colour) => `<polyline points="${pts.map(p => p.join(",")).join(" ")}" fill="none" stroke="${colour}" stroke-width="${w * upp}" stroke-linejoin="round" stroke-linecap="round"/>`;
  const b = M.border;
  const border = Object.entries({ west: [b.x0, b.y0, b.x0, b.y1], south: [b.x0, b.y1, b.x1, b.y1], north: [b.x0, b.y0, b.x1, b.y0], east: [b.x1, b.y0, b.x1, b.y1] }).map(([side, [x1, y1, x2, y2]]) => {
    const soviet = b.soviet.includes(side);
    return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${soviet ? "#b3261e" : "#2457c5"}" stroke-width="${2 * upp}" stroke-dasharray="${10 * upp} ${5 * upp}"><title>${soviet ? "Soviet" : "western"} border (${side})</title></line>`;
  }).join("");
  const deps = Object.entries(M.deposits).map(([k, list]) => list.map(([x, y, r]) =>
    `<circle cx="${x}" cy="${y}" r="${r}" fill="${DEP[k]}" fill-opacity="0.22" stroke="${DEP[k]}" stroke-opacity="0.5" stroke-width="${upp}"><title>${k} deposit (traced)</title></circle>`).join("")).join("");
  let areas = "", closeAreas = "", details = "", badges = "", overs = "";
  const names = [], sites = [];
  const items = [];
  D.districts.forEach((d, n) => {
    const sd = s.districts.find(x => x.id === d.id), copies = sd.drawn, need = neededBuildings(d, sd);
    const sp = before?.districts.find(x => x.id === d.id), was = sp ? neededBuildings(d, sp) : null, wasDrawn = sp ? sp.drawn : 0;
    d.instances.forEach((inst, i) => {
      const [x, y] = inst.origin, [w, h] = d.size, on = i < copies;
      if (!on && VIEW.hide) return;
      const newSite = VIEW.fresh && on && i >= wasDrawn, fresh = VIEW.fresh && on ? need[i].map((n, k) => n && !(was?.[i]?.[k])) : null;
      if (!inView({ x: x - 200 * upp, y: y - 30 * upp, w: w + 400 * upp, h: h + 60 * upp })) return;
      const title = esc(d.name) + (d.instances.length > 1 ? ` (${esc(inst.id)})` : "");
      const close = on && (upp <= DETAIL_UPP || w > vw / 2 || h > vh / 2);
      const area = `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${on ? (close ? (VIEW.dims ? "#f6f3ec" : "none") : KIND[d.kind] || "#ccc") : "none"}" stroke="${VIEW.dims ? "#1f1d1a" : "none"}" stroke-width="${upp}" ${on ? "" : `stroke-dasharray="${4 * upp} ${3 * upp}" opacity="0.55"`}><title>${title}${on ? "" : " — not needed at this population"}</title></rect>`;
      const mark = newSite ? `<rect x="${x - 6 * upp}" y="${y - 6 * upp}" width="${w + 12 * upp}" height="${h + 12 * upp}" fill="none" stroke="${NEW_COLOUR}" stroke-width="${4 * upp}"><title>${title}: new with this microdistrict</title></rect>` : "";
      if (close) closeAreas += mark + area; else areas += mark + area;
      if (close) {
        const L = linesOf(s), all = [...L.bus, ...L.ptrain, ...L.train, ...L.truck];
        const lsOf = bd => isStation(bd.ref) ? LM.linesAt(d, inst.id, bd, all) : [];
        // a passenger stop also shows what it holds and the workers a shift who use it (LM.stopLoad)
        const at = bd => { const ls = lsOf(bd), load = isStation(bd.ref) ? LM.stopLoad(d, inst.id, bd, ls) : null;
          const fit = isStation(bd.ref) ? LM.trackFit(d, bd, ls) : null;
          return [...(bd.ref === "busstop" ? [LM.stopName(d, inst.id, bd)] : []), ...ls.map(l => `${l.name}: ${LM.vehicles(l)}`), ...(load ? [loadShort(load)] : []), ...(fit ? [LM.trackFitText(fit)] : [])]; };
        details += `<g transform="translate(${x} ${y})">${detail(d, upp, { on: need[i], layers: shown, note: bd => at(bd).join("; "), fresh, hideOff: VIEW.hide })}</g>`;
        for (const [k, bd] of d.buildings.entries()) {
          if (VIEW.hide && !need[i][k]) continue;
          const ls = at(bd), load = isStation(bd.ref) ? LM.stopLoad(d, inst.id, bd, lsOf(bd)) : null, fit = isStation(bd.ref) ? LM.trackFit(d, bd, lsOf(bd)) : null;
          const lab = bd.ref === "busstop" ? LM.stopName(d, inst.id, bd) : labelText(bd);       // bus stops by their name ("MD1 North")
          const sized = [load && `${fmt(load.workers, 0)}/${load.holds}`, fit && `${fit.longest === null ? "?" : fmt(fit.longest, 0)}/${fmt(fit.len, 0)} m`].filter(Boolean).join(" ");
          items.push({ x: x + bd.x, y: y + bd.y, w: bd.w, h: bd.h, text: sized ? `${lab} ${sized}` : ls.length ? `${lab} – ${ls.join(", ")}` : lab, code: bd.unknown_size ? "unknown size" : sized ? `${lab} ${sized}` : ls.length ? labelText(bd) : undefined });
          if ((load && load.workers > load.holds) || fit?.over) overs += overMark(x + bd.x + bd.w, y + bd.y, upp, `${bd.name.trim()}: ${[load && loadShort(load), fit && LM.trackFitText(fit)].filter(Boolean).join("; ")}`);
        }
      }
      const short = (d.id === "microdistrict" && upp > DETAIL_UPP ? inst.id : title) + (VIEW.dims ? ` · ${fmt(w, 0)} × ${fmt(h, 0)} m` : "");
      if (upp <= NAME_UPP) names.push({ text: short, x: x + 2 * upp, y: y - 5 * upp, box: textBox(short, x + 2 * upp, y - 5 * upp, 12 * upp), id: inst.id,
        inside: { y: y + 14 * upp, box: textBox(short, x + 2 * upp, y + 14 * upp, 12 * upp) }, blds: on ? d.buildings.map(b => ({ x: x + b.x, y: y + b.y, w: b.w, h: b.h })) : [] });
      if (on || !VIEW.hide) sites.push({ id: inst.id, x, y, w, h });
      else if (i === (VIEW.hide ? d.instances.findIndex((_, k) => k < copies) : 0)) badges += `<circle cx="${x + w / 2}" cy="${y + h / 2}" r="${9 * upp}" fill="#fff" stroke="#1f1d1a" stroke-width="${upp}"/><text x="${x + w / 2}" y="${y + h / 2 + 4 * upp}" font-size="${11 * upp}" text-anchor="middle">${n + 1}</text>`;
    });
  });
  // my save: zoomed in, each built building gets its name in the game (place + type) as a label, like the plan's buildings
  if (VIEW.built && SAVE && upp <= DETAIL_UPP) for (const b of SAVE.buildings) {
    if (b.preplaced || !bld.get(b.ref)) continue;
    const f = footprint(b, bld.get(b.ref).size), xs = f.map(p => p[0]), ys = f.map(p => p[1]);
    const r = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
    if (inView(r)) items.push({ ...r, text: b.name, code: bld.get(b.ref).name.trim() });
  }
  const placeNames = VIEW.built && SAVE && upp <= 3 * NAME_UPP ? SAVE.places.filter(p => inView({ x: p.x - 1, y: p.y - 1, w: 2, h: 2 }))
    .map(p => `<text class="lab place" x="${p.x}" y="${p.y}" font-size="${13 * upp}" stroke-width="${3 * upp}" text-anchor="middle" font-style="italic">${esc(p.name)}</text>`).join("") : "";
  const c = M.customs, wc = M.western_crossing, t = 14 * upp;
  const marks = `<g font-size="${12 * upp}"><path d="M${c.x} ${c.y - t} l${-t * 0.62} ${t} h${t * 1.24}z" fill="#b3261e"><title>${esc(c.name)} customs (Soviet)</title></path>
    <text class="lab" stroke-width="${3 * upp}" x="${c.x + t * 0.85}" y="${c.y + t}">${esc(c.name)}</text>
    <path d="M${wc.x} ${wc.y + t} l${-t * 0.62} ${-t} h${t * 1.24}z" fill="#2457c5"><title>western border crossing (approximate)</title></path>
    <text class="lab" stroke-width="${3 * upp}" x="${wc.x - t * 0.85}" y="${wc.y + t * 0.8}" text-anchor="end">west (approx.)</text></g>`;
  // a name goes above its district; where that would cover the district next to it, inside its top edge if no building is there, else it is left out
  const placed = names.flatMap(n => {
    const other = r => sites.some(o => o.id !== n.id && boxesHit(r, o));
    if (!other(n.box)) return [n];
    if (!other(n.inside.box) && !n.blds.some(b => boxesHit(n.inside.box, b))) return [{ ...n, y: n.inside.y, box: n.inside.box }];
    return [];
  });
  const hudTaken = hudBoxes(view, upp), shownNames = dropOverlaps(placed, hudTaken);
  const nameText = shownNames.map(n => `<text class="lab dname" x="${n.x}" y="${n.y}" font-size="${12 * upp}" stroke-width="${3 * upp}">${n.text}</text>`).join("");
  // my save: its terrain (shaded relief) under everything, its buildings over the plan as dark outlines
  const terrain = VIEW.terrain && SAVE ? `<image href="data/terrain.png" x="${SAVE.meta.shift.x}" y="${SAVE.meta.shift.y}" width="${M.size[0]}" height="${M.size[1]}" preserveAspectRatio="none" opacity="0.55"/>` : "";
  // a building smaller than a few pixels also gets a dot, so what is built shows when zoomed out
  const built = VIEW.built && SAVE ? `<g class="built">${SAVE.buildings.filter(b => !b.preplaced && bld.get(b.ref)).map(b => {
    const f = footprint(b, bld.get(b.ref).size), tip = `<title>built in my game: ${esc(b.name || bld.get(b.ref).name.trim())}</title>`;
    const big = Math.max(...f.map(p => p[0])) - Math.min(...f.map(p => p[0])) >= 8 * upp;
    return `<polygon points="${f.map(p => p.map(v => Math.round(v * 10) / 10).join(",")).join(" ")}" fill="#1f1d1a" fill-opacity="0.35" stroke="#1f1d1a" stroke-width="${2 * upp}">${tip}</polygon>` +
      (big ? "" : `<circle cx="${Math.round(b.x)}" cy="${Math.round(b.y)}" r="${3.5 * upp}" fill="#1f1d1a" stroke="#fff" stroke-width="${upp}">${tip}</circle>`);
  }).join("")}</g>` : "";
  $("#mapsvg").innerHTML = `<rect width="${M.size[0]}" height="${M.size[1]}" fill="#eef0e4"/>${terrain}${deps}${line(M.river, 4, "#6f9fd0")}${line(M.tributary, 4, "#6f9fd0")}${border}
    ${areas}${networks(s, upp, id => id === "bus")}${closeAreas}${networks(s, upp, id => id !== "bus")}${junctionMarks(s, upp)}${upp <= NAME_UPP ? switchMarks(s, upp) : ""}${netSignals(s, upp, view)}${details}${built}${overs}${items.length ? labels(items.filter(inView), view, upp, [...hudTaken, ...shownNames.map(n => n.box)]) : ""}${nameText}${placeNames}${badges}${marks}${hud(view, upp)}`;
}
$("#map").innerHTML = `<div class="viewtoggle"><button type="button" data-zoom="in" aria-label="Zoom in">+</button><button type="button" data-zoom="out" aria-label="Zoom out">−</button></div>
  <svg id="mapsvg" viewBox="0 0 ${M.size.join(" ")}" role="img" aria-label="Map of the republic"></svg>
  <div class="legend">${Object.entries(DEP).map(([k, c]) => `<span><i style="background:${c};opacity:.5;height:10px"></i>${k}</span>`).join("")}
    <span><i style="background:#b3261e"></i>Soviet border</span><span><i style="background:#2457c5"></i>western border</span><span><i style="background:#6f9fd0"></i>river</span>
    <span><i style="background:${NEW_COLOUR}"></i>new with this microdistrict</span><span>dashed district: not needed at this population</span><span>dashed building: unknown size</span><span>pale building: not needed at this population</span>
    <span>bus stops by name (MD1 North, Water 1: my naming), and stops and platforms with workers a shift / how many they hold, e.g. "MD1 South 387/200"; rail stations, e.g. "99/100 m": longest train / station length (zoom in; hover for more)</span><span><b class="over">!</b>stop used by more workers a shift than it holds, or a train too long for its station</span><span><b class="sig">□</b>water switches ${factLink("water.switch_split")}</span><span><b class="sig">◇</b>sewage switches ${factLink("water.sewage_switch")}</span><span>at a site's entry, with their number: one splits a pipe into three (zoom in)</span>
    <span><b class="sig">▶</b>normal signal</span><span><b class="sig">▷</b>chain signal (into a junction, crossing or yard)</span><span>signals stand beside the track they control and point the way trains may pass; ${fmt(v("my.signal_spacing"), 0)} m apart (zoom in)</span></div>
  <fieldset class="layers"><legend>View</legend><label><input type="checkbox" data-view="hide"> hide what is not needed at this population</label>
    <label><input type="checkbox" data-view="fresh" checked> <i style="background:${NEW_COLOUR}"></i>outline what this microdistrict adds</label>
    <label><input type="checkbox" data-view="dims" checked> district borders and sizes (west–east × north–south, m)</label>
    ${SAVE ? `<label><input type="checkbox" data-view="built" checked> <i style="background:#1f1d1a;opacity:.5;height:10px"></i>my game: what is built (a dot when zoomed out), with the game\u2019s names and place names (save of ${esc(SAVE.meta.saved)}, <a href="mygame.html">compared</a>)</label>
    <label><input type="checkbox" data-view="terrain" checked> terrain from my save (shaded hills; the river line is still my tracing)</label>` : ""}</fieldset>
  <fieldset class="layers"><legend>Show</legend>${LAYERS.map(l => `<label><input type="checkbox" data-layer="${l.id}" ${shown.has(l.id) ? "checked" : ""}>
    <i style="${l.double ? `background:#eef0e4;border-top:2px solid ${l.colour};border-bottom:2px solid ${l.colour};height:2px` : l.id === "signal" ? "background:none;width:auto;height:auto" : `background:${l.colour}`}">${l.id === "signal" ? "▶▷" : ""}</i>${l.label}</label>`).join("")}</fieldset>
  <figcaption>Scroll, pinch or drag to zoom in on a district: first its name, then its buildings, then their labels. 1 unit = 1 m, north up, 20 × 20 km ${factLink("gamefiles.world_size", "(map size)")}. River, deposits and borders traced from my screenshots (about ±300 m).
    Roads, pipes and the river are drawn at a fixed thickness (widths are not in docs/). Networks are a sketch, drawn slightly apart; they go around the districts and arrive at each entry (a corner facing the town where possible); zoomed in, the lines and pipes inside start there. Teal: treated water to the outlets. The switches above also work inside the districts. Faded: not needed at this population.</figcaption>
  <ol class="dlegend" id="dlegend"></ol>
  <details class="where"><summary>Where to build each site in use (measure in the game)</summary><div id="where"></div></details>`;
const STATIONS = new Set(["east_station", "heavy_station", "mine_station"]);     // stations point to their district; districts to the nearest other district
function whereList(s) {
  const act = activeIds(s), land = { customs: [M.customs.x, M.customs.y], river: M.river, deposits: M.deposits };
  const used = D.nodes.filter(n => act.has(n.id) && n.district !== "west_export");
  const rows = D.districts.flatMap(d => d.instances.filter(i => act.has(i.id)).map(i => {
    const n = D.nodes.find(x => x.id === i.id), others = used.filter(x => x.id !== i.id && (STATIONS.has(d.id) || !STATIONS.has(x.district))).map(x => ({ id: x.id, rect: x.rect }));
    return `<tr><td><a href="districts/${d.id}.html">${esc(d.name)}</a> <span class="sub">${esc(i.id)}</span></td><td class="num">${fmt(n.rect.w, 0)} × ${fmt(n.rect.h, 0)} m</td><td>${esc(findText(findSite(n.rect, { ...land, others })))}</td></tr>`;
  }));
  $("#where").innerHTML = `<div class="table-wrap"><table class="data"><thead><tr><th>Site</th><th>Size</th><th>How to find it</th></tr></thead><tbody>${rows.join("")}</tbody></table></div>
    <p class="sub">There are no coordinates in the game without cheats, so measure with the measurement tool: from the Somhasca customs house to each site's north-west corner (north is up), and east–west from the river at the site's middle. The nearest site is among those in use at this population. The river, deposits and borders are traced from my screenshots (about ±300 m): check the terrain before you build.</p>`;
}
function legendList(s) {
  $("#dlegend").innerHTML = D.districts.map(d => { const n = s.districts.find(x => x.id === d.id).drawn;
    return `<li><button type="button" class="link" data-goto="${d.id}">${esc(d.name)}</button> <a href="districts/${d.id}.html" class="sub">tables</a>${d.instances.length > 1 ? ` <span class="sub">${n} of ${d.instances.length} sites in use</span>` : ""}</li>`; }).join("");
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
    ${row("Water", fmt(s.water, 0), "m³/day", factHref("wrcc.water"), "0.015 m³ per resident a day (decision 52)")}
    ${row("Sewage", fmt(s.sewage, 0), "m³/day", factHref("pop.wastewater"), "same as water used")}
    ${row("Garbage", fmt(perWorkersPerDay(workers, v("pop.waste.all")), 1), "t/day", factHref("pop.waste.all"), "265 kg per 1,000 workers")}
    ${(() => { const e = powerLoad(s, D.power_mw, D.districts); return row("Electricity", fmt(e.total, 1), "MW known", factHref("check.eletric_mw"), `${fmt(mwhPerDay(e.total, v("elec.mwh_60")), 0)} MWh a day at full use; ${e.unknown} staffed buildings without a value; without night load`); })()}
  </tbody></table>
  <p class="sub">Unemployment per town: ${Object.entries(s.towns).filter(([, t]) => t.workers).map(([n, t]) => `${n} ${fmt(t.unemploymentPct, 1)} %`).join(", ")}.${s.missing.length ? ` <strong>Not built yet at this population</strong> (no workers for them, so import what they make): ${s.missing.map(m => `${m.count} × ${esc(m.name)}`).join(", ")}.` : ""}${s.population > D.summary.residents ? ` <strong>Beyond the 50,000 plan:</strong> reserve microdistricts and second sites come into use. Customs, waste transfer, the export point and the airport stay single.` : ""}</p>`;
}

// ---- getting to work: one bus line per workplace (route from districts.json, maths in calc.js)

function busLines(s) {
  const limit = v("jobs.travel_5h", "seconds"), L = linesOf(s), list = L.bus, all = [...L.bus, ...L.ptrain, ...L.train, ...L.truck];
  const over = list.filter(l => l.sec > limit).length, far = list.filter(l => l.longest > v("evid.commute_2km") * 1000).length;
  const name = x => { const n = nodeDistrict.get(x); return `<a href="districts/${n.district}.html">${esc(x)}</a>`; };
  const rows = list.map(l => `<tr><td><strong>${esc(l.name)}</strong></td><td>${l.mds.map(m => `${name(m)} <span class="sub">${l.stopAt[m]} stop</span>`).join(" → ")}</td><td>${l.works.map(name).join(" → ")}</td>
      <td class="num">${fmt(l.jobs, 0)}</td><td class="num">${fmt(l.longest / 1000, 1)} km</td><td class="num">${fmt(l.sec, 0)} s</td><td class="num">${fmt(l.circuit, 1)} km</td>
      <td>${l.bus ? `${esc(l.bus.name)} <span class="sub">${l.bus.capacity} seats, ${l.bus.speed} km/h</span>${LM.busNext(l) ? `<br><span class="sub">${esc(LM.busNext(l))}</span>` : ""}` : "—"}</td><td class="num">${l.n ?? "—"}</td></tr>`).join("");
  const trains = L.train.map(l => `<tr><td><strong>${esc(l.name)}</strong></td><td>${esc(LM.route(l))}</td><td>${esc(l.goods)}</td><td class="num">${l.tonnes === null ? "unknown" : fmt(l.tonnes, 0) + " t"}</td>
      <td class="num">${l.circuit === null ? "—" : fmt(l.circuit, 1) + " km"}</td><td>${l.need ? `${esc(l.loco.name.trim())} + ${l.need.perTrain} × ${esc(l.wagon.name.replace(/"/g, "").trim())}` : "unknown"}</td><td class="num">${l.length === null ? "—" : `${fmt(l.length, 1)} m`}</td><td>${esc(LM.stationsText(l))} ${l.fits ? `<span class="chip">fits</span>` : `<span class="chip warn">too long</span>`}</td><td class="num">${l.need ? l.need.trains : "—"}</td><td class="num">${l.need ? l.need.wagons : "—"}</td></tr>`).join("");
  const stations = [];
  for (const d of D.districts) d.instances.forEach((inst, i) => {
    if (i >= s.districts.find(x => x.id === d.id).drawn) return;
    d.buildings.forEach((b, k) => {
      if (!isStation(b.ref) || !L.needAt.get(inst.id)[k]) return;
      const ls = LM.linesAt(d, inst.id, b, all);
      if (b.ref in RAIL_STATIONS && stations.some(x => x.id === inst.id && x.ref === b.ref)) return;
      stations.push({ id: inst.id, ref: b.ref, html: `<tr><td>${name(inst.id)}</td><td>${esc(LM.stationName(d, b, inst.id))}</td><td>${ls.length ? ls.map(l => `<strong>${esc(l.name)}</strong>: ${esc(LM.vehicles(l))}`).join("<br>") : "no line in the plan"}</td><td>${[stopCell(LM.stopLoad(d, inst.id, b, ls)), fitCell(LM.trackFit(d, b, ls))].filter(x => x !== "—").join("<br>") || "—"}</td></tr>` });
    });
  });
  stations.push({ id: "somhasca", html: `<tr><td>Somhasca</td><td>Customs house</td><td>${[...L.train, ...L.truck].filter(l => l.to === "somhasca" || l.from === "somhasca").map(l => `<strong>${esc(l.name)}</strong>: ${esc(LM.vehicles(l))}`).join("<br>") || "no line in the plan"}</td><td>—</td></tr>` });
  $("#buses").innerHTML = `<p>${list.length} bus lines. Longest ride ${fmt(Math.max(0, ...list.map(l => l.sec)), 0)} s; ${over} above the ${limit} s at which citizens get upset ${factLink("jobs.travel_5h")}; ${far} of ${list.length} above the ${v("evid.commute_2km")} km the guide advises ${factLink("evid.commute_2km")}.</p>
    <div class="table-wrap"><table class="data"><thead><tr><th>Line</th><th>From</th><th>To</th><th class="num">Jobs/shift</th><th class="num">Longest ride</th><th class="num">Time</th><th class="num">Circuit</th><th>Bus (${LM.YEAR})</th><th class="num">Buses</th></tr></thead>
    <tbody>${rows}</tbody></table></div>
    <p class="sub">Line names: the workplace and a number, TRAIN for trains (my naming; they can change with the population). Each microdistrict has two bus stops, used in turn: every home is within ${fmt(Math.min(...v("walk.distance")), 0)} m walk of one ${factLink("walk.distance")}; a ride from the north stop includes the way past the south stop. Each workplace gets only as many microdistricts as it needs, the nearest along the main roads (longest rides weigh most). Stops share a line only while every ride stays within 1.2 × its own road distance (my choice) and the line serves at most ${LM.maxJobs} jobs, four times the biggest bus.
    Time = ${LM.INTERVAL} s wait + ride ÷ (bus top speed ÷ 3.6), without stops, traffic or slower roads, so it is a minimum ${factLink("time.speed_km_per_day")}.
    Bus: available in ${LM.YEAR}, capacity nearest jobs ÷ 3.5 and at least jobs ÷ 4; a bus that goes out of sale gets the bus picked the same way in the year after, with its own count (rouble motor buses only: the game\u2019s Bus list ${factLink("ingame.bus_list")}) ${factLink("transit.capacity_fraction", "(1/3–1/4 of the jobs)")}. Buses = 3600 × circuit km ÷ (speed × ${LM.INTERVAL} s interval) ${factLink("transit.vehicles_formula", "(formula)")} ${factLink("transit.interval_start", "(interval)")}, rounded up, + 1 bus for each stop on the line, for boarding and getting off ${factLink("cargo.extra_per_stop")}; the circuit is twice the route.</p>
    <h3>Passenger trains</h3>
    ${L.ptrain.length ? `<div class="table-wrap"><table class="data"><thead><tr><th>Line</th><th>Calls at</th><th class="num">Jobs/shift</th><th class="num">Longest ride</th><th class="num">Time</th><th class="num">Circuit</th><th>One train</th><th class="num">Length</th><th class="num">Seats</th><th class="num">Trains</th></tr></thead><tbody>${L.ptrain.map(l => `<tr><td><strong>${esc(l.name)}</strong></td><td>${[...l.stations, ...l.to].map(name).join(" → ")}</td><td class="num">${fmt(l.jobs, 0)}</td><td class="num">${fmt(l.longest / 1000, 1)} km</td><td class="num">${fmt(l.sec, 0)} s</td><td class="num">${fmt(l.circuit, 1)} km</td><td>${esc(l.loco.name.trim())} + ${l.t.wagons} × ${esc(l.wagon.name.trim())}</td><td class="num">${fmt(l.length, 1)} m <span class="sub">platform ${fmt(l.maxLen, 1)} m</span> ${l.fits ? `<span class="chip">fits</span>` : `<span class="chip warn">too long</span>`}</td><td class="num">${l.t.seats}</td><td class="num">${l.t.trains}</td></tr>`).join("")}</tbody></table></div>` : `<p class="none">No passenger trains at this population: the heavy industry is not built yet.</p>`}
    <p class="sub">Heavy industry goes by train (decision 22), everything else by bus. Wagons: seats nearest jobs ÷ 3.5 and at least jobs ÷ 4, as many as fit the 160 m platform; trains = 3600 × circuit km ÷ (speed × ${LM.INTERVAL} s) ${factLink("transit.vehicles_formula", "(formula)")}. Time = ${LM.INTERVAL} s wait + ride at top speed from the first station, without stops, so it is a minimum. Citizens wait at most one day ${factLink("jobs.wait_one_day")}. ${Math.round(D.networks.passenger.reach.row1 * 100)} % of the homes in the southern row and ${Math.round(D.networks.passenger.reach.row0 * 100)} % in the northern row can walk to a platform; the others work in the coal mines (by bus) and in the services. Each platform has two tracks; the line is drawn as one.</p>
    <h3>Freight trains</h3>
    ${trains ? `<div class="table-wrap"><table class="data"><thead><tr><th>Line</th><th>Route</th><th>Goods</th><th class="num">A day</th><th class="num">Circuit</th><th>One train</th><th class="num">Length</th><th>Stations (usable length)</th><th class="num">Trains</th><th class="num">Wagons</th></tr></thead><tbody>${trains}</tbody></table></div>` : `<p class="none">No freight trains at this population.</p>`}
    <p class="sub">Goods a day: the most the plants can send at full staff (made − used here); how much to sell is open ${`<a href="missing.html#m-export.amounts">(missing data)</a>`}. Wagons = 60 × t a day × circuit km ÷ (speed × t per wagon) ${factLink("cargo.vehicles_formula", "(formula)")}, rounded up. Speed: the locomotive's ${fmt(LM.trainSpeed, 0)} km/h, below the ${fmt(LM.TRACK, 0)} km/h of concrete-tied track (decision 35) ${factLink("rail.track_speeds")} ${factLink("cargo.track_speed")}. t per wagon = its generic tonnage × the cargo's density ${factLink("cargo.true_capacity")}: crops ${fmt(v("density.crops"), 0)} % ${factLink("density.crops")}, everything else here 100 % ${factLink("density.bulk")} ${factLink("density.oil")}. This is the guide's minimum: time spent loading, unloading and speeding up is not counted <a href="missing.html#m-rail.loading_time">(missing data)</a>; trains = wagons ÷ wagons that fit, with the locomotive, in the shortest station the line calls at (listed with its length: the station's length along its track, from the game model, which matches the Stats Handbook ${factLink("gamefiles.station_length_check")}; Somhasca: the large customs house ${factLink("stats.customs_length")}). A longer train could still enter and load ${factLink("rail.long_train_enters")}, but its wagons outside the station load without the station's loading factor ${factLink("rail.outside_no_factor")} (aggregate loading: 15 times faster inside; oil stations and small cargo stations: factor 1 ${factLink("stats.rail_loading_factors")}). So trains stay inside stations with a bonus, may stick out of the oil stations, and are at most ${fmt(LM.ASSEMBLY, 0)} m with the locomotive ${factLink("my.max_train_length")} (decision 30, to be tried in the game). The guide says a train is no longer than the building it is put together in ${factLink("rail.assembly_length")}; the long train depot in the logistics district (there from the start, because the distribution offices need research first ${factLink("gamefiles.do_research")}, decision 29) is ${fmt(bld.get("raildepobig").size.width_x, 1)} m, the train distribution office ${fmt(bld.get("distribution_office_rail").size.width_x, 1)} m (game models). These are minimums: full trains, top speed, no waiting or gradients.
    Locomotive: the fastest diesel for roubles in ${LM.YEAR}, wagon: the biggest for that cargo (my choice; lengths from the game's bbox.bin, buffers included). Whether the locomotive can pull that many wagons is not checked. Densities are 100 % ${factLink("density.bulk")}. How many cars fit a flatcar is not in docs/.</p>
    <h3>Trucks</h3>
    ${officeText(L.truck)}
    ${L.truck.length ? `<div class="table-wrap"><table class="data"><thead><tr><th>Line</th><th>Route</th><th>Goods</th><th class="num">A day</th><th class="num">Circuit</th><th>Truck</th><th class="num">Trucks</th></tr></thead><tbody>${L.truck.map(l => `<tr><td><strong>${esc(l.name)}</strong></td><td>${esc(LM.route(l))}</td><td>${esc(l.goods)}</td><td class="num">${fmt(l.tonnes, 1)} t</td><td class="num">${fmt(l.circuit, 1)} km</td><td>${esc(l.truck.name.trim())} <span class="sub">${l.truck.tags["$RESOURCE_CAPACITY"][0][0]} t, ${l.truck.tags["$MOVEMENT_SPEED"][0][0]} km/h</span></td><td class="num">${l.n}</td></tr>`).join("")}</tbody></table></div>` : `<p class="none">No truck lines at this population.</p>`}
    <p class="sub">The chemical plants use gravel, and the map has no gravel quarry yet (<a href="missing.html#m-map.gravel">missing data</a>), so it is bought at Somhasca, whose customs house takes gravel ${factLink("gamefiles.customs_goods")} (decision 23). Gravel a day = chemical plants × their game-file use at full staff; trucks = 60 × t a day × circuit km ÷ (speed × t per truck) ${factLink("cargo.vehicles_formula", "(formula)")} + 1 truck for each stop, for loading and unloading ${factLink("cargo.extra_per_stop")}; t per truck = generic tonnage × density (crops ${fmt(v("density.crops"), 0)} %) ${factLink("cargo.true_capacity")}. Along the main roads, taken as asphalt like the district roads (110 km/h ${factLink("road.speeds")}, above the trucks' top speed; the main roads' surface is my assumption). Truck: the rouble dumper of ${LM.YEAR} that moves the most (speed × load), my choice.
      Crops (decision 34): the farms, the food factory, livestock farm, distillery, fabric factory and chemical plants connect by road only ${factLink("gamefiles.crops_road_only")} ${factLink("gamefiles.food_factory_road_only")}, so covered trucks bring the crops to and from the warehouses on the track ${factLink("gamefiles.warehouse_rail")}; crops a day = each plant's game-file use at full staff. Inside a district the circuit is twice the longest way from the warehouse to a farm or factory along the axes (a sketch). Trucks for every other good (decision 36): consumer goods follow what the citizens use ${factLink("pop.use.food")} and their inputs follow the game-file recipes; industrial inputs (crude oil, chemicals, wood, gravel) are what the plants use at full staff. Each truck carries generic tonnage × the good's density ${factLink("density.goods")} ${factLink("density.covered")}; livestock goes in covered trucks (35 %): there is no livestock lorry in ${LM.YEAR}. A good whose plant is not built yet is bought at the Somhasca customs house, which keeps no stock ${factLink("gamefiles.customs_goods")}: its truck loads there and drives straight to its users (decision 38); consumer goods bought there go to the town supply hub (TRUCK IMPORTS). Garbage (decisions 42, 43 and 46): workers carry their waste to a small stand on the footpaths, at most ${fmt(v("wiki.stand_walk"), 0)} m away ${factLink("wiki.stand_walk")}; the technical services\u2019 small trucks empty the stands of the microdistricts in use on rounds and unload at a dump with claw: the main town\u2019s in waste processing, joined to the separation by a factory connection; the east town\u2019s on its own waste transfer site (decision 47). Circuit = twice the average road distance; trucks = the formula + 1 spare, not one per stop: office trucks drive rounds ${factLink("reddit.small_trucks")}. Garbage a day = ${fmt(v("pop.waste.all"), 0)} kg per 1,000 workers ${factLink("pop.waste.all")}, the hospitals\u2019 hazardous waste included (${fmt(v("pop.waste.hazardous"), 0)} kg ${factLink("pop.waste.hazardous")}), which the same trucks take to the hazardous waste dump. From the east town\u2019s dump with claw, TRUCK WASTE 2 takes the mixed waste on to separation once it is built and researched (Waste Separation). Workplace garbage and the mines\u2019 production waste are not counted yet <a href="missing.html#m-waste.workplace_garbage">(missing data)</a>. Food, alcohol and meat go from food processing to the town supply hub next door, and the shop trucks start there (decision 48) ${factLink("evid.warehouse_periphery")} ${factLink("dist.storage_to_storage")}; once researched, the hub\u2019s distribution office runs these trucks. The shop trucks go round the microdistricts in use; the food, alcohol and clothes line also calls at every pub, which stores alcohol (game files): circuit = twice the average road distance from the hub to them, one stop each. Truck: for each cargo type, the rouble model of ${LM.YEAR} that moves the most (speed × load), my choice.</p>
    <h3>Stations and lines</h3>
    <details><summary>${stations.length} stations: which line calls where</summary><div class="table-wrap"><table class="data"><thead><tr><th>Site</th><th>Station</th><th>Lines and vehicles</th><th>Size check</th></tr></thead><tbody>${stations.map(x => x.html).join("")}</tbody></table></div></details>
    <p class="sub">Passengers: how many people the stop or platform holds, from the game file ${factLink("gamefiles.stop_waiting")}; the wiki agrees on every stop and platform except the bus stop, which it gives ${v("wiki.stop_capacity").busstop} ${factLink("wiki.stop_capacity")}: the game files are used (decision 41), and the workers a shift who use it in this plan: at a microdistrict stop those who board there; at a workplace the workers of the site shared evenly over its bus stops (my assumption: every line calls at all of them); at a train platform the riders of its lines shared evenly over the platforms where they board or get off (my assumption). Rail stations: the station\u2019s length along its track (game model, as placed; it matches the Stats Handbook and the wiki ${factLink("gamefiles.station_length_check")} ${factLink("wiki.rail_station_lengths")}) against the longest train that calls there; trains are sized to fit stations with a loading bonus, and may stick out of oil stations (loading factor 1). Cargo stations keep no stock of their own (1 t per cargo type in the game files): they load from the storages connected to them, so their length is what limits them. How long loading takes, and so how many trains a station can handle a day, is not in docs/ <a href="missing.html#m-rail.loading_time">(missing data)</a>. Whether a stop can serve more workers a shift than it holds depends on how often the vehicles empty it, which docs/ does not give. Metro: none in the plan. The train platform and bus stations in the centre have no line yet. Zoom in on the map, or hover a station, to see its lines.</p>`;
}

// ---- power: where it comes from and how it is spread
function power(s) {
  const e = powerLoad(s, D.power_mw, D.districts), src = D.power_sources;
  const count = r => s.districts.reduce((n, d) => n + neededBuildings(D.districts.find(x => x.id === d.id), d).reduce((t, row) => t + row.filter((on, i) => on && D.districts.find(x => x.id === d.id).buildings[i].ref === r).length, 0), 0);
  const plants = count("powerplant_coal_v2"), coal = plants * src.coal_plant_mw;
  $("#power").innerHTML = `<div class="table-wrap"><table class="data"><thead><tr><th>Source</th><th class="num">MW</th><th>How</th></tr></thead><tbody>
    <tr><td><a href="districts/heavy.html">Coal power plants</a> (${plants})</td><td class="num">${fmt(coal, 1)}</td><td>70 MWh × 20 workers ÷ 60 each ${factLink("gamefiles.coal_plant")}, in the heavy industry, fed from its coal mines</td></tr>
    <tr><td>From abroad, through Somhasca</td><td class="num">${fmt(src.foreign_mw, 0)}</td><td>at most; bought with rubles ${factLink("elec.foreign_connection")}</td></tr></tbody>
    <tfoot><tr><th>Known need</th><th class="num">${fmt(e.total, 1)}</th><th>${e.unknown} staffed buildings have no value; homes about double at night ${factLink("elec.night_load")}</th></tr></tfoot></table></div>
    <p>${count("eletric_switch_high_big")} high-voltage switches, ${count("eletric_transformator")} transformers and ${count("eletric_substation")} substations. High-voltage lines run from switch to switch; each district has its own transformer, and each substation its own medium-voltage line.
    Two kinds of source on one grid can cause “ghost power”, which can halve what a switch carries: see the Ultimate Electrical Guide. A node carries at most 19 MW ${factLink("elec.node_limits")}, so each coal plant has a switch and a line of its own; what a switch cannot pass is used in the heavy industry itself.</p>`;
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

// ---- yields per resource: defaults from the game files and facts, correctable (kept in this browser only)
const YKEY = "zezkiya-yields";
let corrected = {};
try { corrected = JSON.parse(localStorage.getItem(YKEY)) || {}; } catch { /* unreadable: use the defaults */ }
const Y = key => pickYield(corrected[key], YDEF.get(key));
function params() { return PM.params(Y); }
function yields(s) {
  const count = r => s.districts.reduce((n, d) => n + d.copies * d.groups.filter(g => g.ref === r).reduce((a, g) => a + g.count, 0), 0);
  $("#yields").innerHTML = `<div class="table-wrap"><table class="data"><thead><tr><th>Resource</th><th>Building</th><th class="num">Yield per building a day</th><th class="num">Default</th><th class="num">In plan</th><th class="num">Total a day</th><th>Where the default comes from</th></tr></thead><tbody>
    ${YROWS.map(r => { const n = count(r.ref), ch = Y(r.key) !== r.def; return `<tr class="${ch ? "changed" : ""}"><td>${esc(r.res)}</td><td>${esc(r.name)}<span class="sub">${follows.has(r.key) ? "count follows the yield" : ""}</span></td>
      <td class="num"><input type="number" min="0" step="any" data-y="${esc(r.key)}" value="${+Y(r.key).toFixed(3)}" aria-label="${esc(r.res)} per ${esc(r.name)} a day"> ${r.unit}</td>
      <td class="num">${fmt(r.def, 2)}</td><td class="num">${n}</td><td class="num">${fmt(n * Y(r.key), 1)} ${r.unit}</td><td class="sub">${r.how} ${r.facts.map(f => factLink(f)).join(" ")}</td></tr>`; }).join("")}
    </tbody></table></div>
    <p><button type="button" id="yreset" ${Object.keys(corrected).length ? "" : "disabled"}>Reset all to defaults</button></p>
    <p class="sub">Type over a yield to correct it; an empty or zero value goes back to the default. Corrections stay in this browser. Where the count follows the yield (fields, food chain, chemical plants, woodcutting posts, pumpjacks, wells) the numbers on this page change;
    so does the map, as far as a district has room; the district pages keep the defaults. Everything is at full staff. Power and vehicles are left out: their units are not in docs/.</p>`;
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
  ["profit.iron_ore", "iron_mine", "Iron mine: iron ore"], ["profit.iron_processing", "iron_processing", "Iron processing: iron (from that ore)"], ["profit.steel", "steel_mill_v2", "Steel mill: steel"]];
function exports_(s) {
  const count = ref => s.districts.reduce((n, d) => n + d.copies * d.groups.filter(g => g.ref === ref).reduce((a, g) => a + g.count, 0), 0);
  const inPlan = ([id, ref]) => count(ref) * v(id, "per_factory"), total = EXPORTS.reduce((t, e) => t + inPlan(e), 0);
  $("#exports").innerHTML = `<div class="table-wrap"><table class="data"><thead><tr><th>Export</th><th class="num">Factories in the plan</th><th class="num">Profit per factory a day</th><th class="num">Per worker</th><th class="num">Profit a day in the plan</th></tr></thead><tbody>
    ${EXPORTS.map(e => { const [id, ref, l] = e; return `<tr><td>${l}</td><td class="num">${count(ref)}</td><td class="num"><a href="${factHref(id)}">${fmt(v(id, "per_factory"), 0)}</a></td><td class="num">${fmt(v(id, "per_worker"), 1)}</td><td class="num">${fmt(inPlan(e), 0)}</td></tr>`; }).join("")}
    <tr><th colspan="4">Total</th><td class="num"><strong>${fmt(total, 0)}</strong></td></tr>
    </tbody></table></div>
    <p class="sub">Profit a day in the plan = factories in the plan × profit per factory a day, in roubles. The two refinery rows are one refinery: the sheet splits its workers between fuel and bitumen (profit ÷ per worker gives ${fmt(v("profit.fuel", "per_factory") / v("profit.fuel", "per_worker"), 1)} + ${fmt(v("profit.bitumen", "per_factory") / v("profit.bitumen", "per_worker"), 1)} workers), so the rows add up. The mine and processing rows are one chain: the ore is processed into iron and the iron exported (decision 26). It is an upper bound for what is sold: part of the iron goes to the plan's own steel mills, and some fuel and bitumen are used at home.</p>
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
  <li>The slider moves one microdistrict at a time: population = microdistricts × ${fmt(MD_RES, 0)} residents ${factLink("check.residents_tag", "(residents per block)")}. Your goal of ${fmt(GOAL, 0)} needs ${nMdFor(GOAL)}; Soviet Society (${fmt(v("ach.soviet_society", "pop"), 0)}) needs ${nMdFor(v("ach.soviet_society", "pop"))}.</li>
  <li>Water per day = residents × 0.015 m³ ${factLink("wrcc.water", "(decision 52)")}; water wells = water per day ÷ ${wellOutput} m³ per big well (or your corrected yield). The Water Management guide's citizens per treatment plant assume 0.01 m³ per citizen ${factLink("water.per_100_citizens")}, so each is × 0.01 ÷ 0.015: water treatment = population ÷ ${fmt(P.wtpBigPop)} (30,000 in the guide) ${factLink("water.wtp_big_pop")}; sewage = big plants (${fmt(P.stpBigPop)}, 44,000 in the guide) plus a small one (${fmt(P.stpSmallPop)}, 16,500) ${factLink("water.stp_big_pop")}.</li>
  <li>Industry and waste buildings = their count in the 50,000 plan × population ÷ ${fmt(D.summary.residents)}, rounded up, as far as there are workers: the plan is worked out in steps of 1,000 citizens up to the slider and never loses a building; each town adds jobs, in order, as long as unemployment stays at ${P.minUnemployment} % or more, and skips ahead in the order only when it would be above ${P.maxUnemployment} % ${factLink("evid.unemployment_band")}.
    Main town (food first and building materials last are my choices; universities right after food, decisions 25 and 31): food, Party headquarters, technical university, medical university, secret police, waste, clothes, wood and chemicals, recycling, refinery, plastics, electronics, vehicles, airport, car dealer, building materials. East town: steel lines one building at a time, in chain order: iron mines with the plants that process all their ore (decision 26), coal mines and processing, power, steel mills, then the components factory; a building that does not fit waits for the next microdistrict ${factLink("evid.expand_with_industry")}.</li>
  <li>Food-chain factories = city need ÷ <a href="#yields">yield</a>; chemical plants, woodcutting posts and pumpjacks = what the plants use ÷ yield; fields = both ÷ yield; rounded up.</li>
  <li>Above the plan a second site of each growing district comes into use, with only the buildings that are needed; pumps, water towers and outlets come once per site.</li>
  <li>Town centre, customs, export point, airport and waste transfer: one each; secret police in the centre scale with the population (7 per 1,000 workers ${factLink("pop.need.secret_police")}).</li>
  <li>Two towns (decision 15): ${D.summary.towns.main} microdistricts by Somhasca and ${D.summary.towns.east} by the heavy industry, so heavy-industry workers live near it; rides are in <a href="#buses">Getting to work</a>. Both grow together.</li>
  <li>Distribution offices are drawn from the start, but need research first ${factLink("gamefiles.do_research")}: until then trucks and trains run on lines ${factLink("dist.first_trains")}.</li>
  <li>Workers = population ÷ 1.5 ${factLink("pop.ratio")}; workers needed = jobs × 3 ${factLink("evid.workers_x3")}.</li></ul>`;

// ---- what one more microdistrict needs (stepDiff in calc.js)
function step(s, prev, n) {
  const inst = MD.instances[n - 1], town = inst.town === "east" ? "east town, by the heavy industry" : "main town, by Somhasca";
  const rows = stepDiff(s, prev).filter(d => d.id !== "microdistrict").map(d => `<tr><td><a href="districts/${d.id}.html">${esc(d.name)}</a></td>
      <td class="num">${d.sites > 0 ? `+${d.sites}` : ""}</td>
      <td>${d.groups.map(g => `${g.add > 0 ? "+" : ""}${g.add} × ${esc(g.name)}${g.add > 0 && needsResearch(g.ref).length ? ` <span class="chip warn" title="needs research before it works">research: ${esc(needsResearch(g.ref).map(rName).join(", "))}</span>` : ""}`).join(", ") || "—"}</td></tr>`).join("");
  // every line, by name: new, changed (stops or vehicles) and deleted, with what to build or buy (bus lines are kept from step to step)
  const all = x => { if (!x) return new Map(); const L = linesFor(x); return new Map([...L.bus, ...L.ptrain, ...L.train, ...L.truck].map(l => [l.name, l])); };
  const A = all(s), Bm = all(prev), KIND = { bus: "bus", ptrain: "passenger train", train: "freight train", truck: "truck" };
  const stopsOf = l => l.kind === "bus" ? [...l.mds.map(m => `${m} (${l.stopAt[m]})`), ...l.works] : l.kind === "ptrain" ? [...l.stations, ...l.to] : [l.from, l.to];
  const listDiff = (now, was) => [...now.filter(x => !was.includes(x)).map(x => `+${x}`), ...was.filter(x => !now.includes(x)).map(x => `−${x}`)];
  const acts = [];
  for (const [name, l] of A) {
    const o = Bm.get(name), spec = LM.spec(l);
    if (!o) { acts.push({ k: l.kind, act: "New", name, what: `${esc(LM.route(l))}`, spec: esc(spec) }); continue; }
    const ds = listDiff(stopsOf(l), stopsOf(o)), was = LM.spec(o);
    if (ds.length || was !== spec) acts.push({ k: l.kind, act: "Change", name, what: ds.length ? `stops ${esc(ds.join(", "))}` : "same stops", spec: was !== spec ? `${esc(was)} → <strong>${esc(spec)}</strong>` : esc(spec) });
  }
  for (const [name, o] of Bm) if (!A.has(name)) {
    const to = o.kind === "bus" ? [...A.values()].filter(l => l.kind === "bus" && l.works.some(w => o.works.includes(w)) && l.mds.some(m => o.mds.includes(m))).map(l => l.name) : [];
    acts.push({ k: o.kind, act: "Delete", name, what: to.length ? `its riders move to ${esc(to.join(", "))}` : "no longer needed", spec: `free ${esc(LM.spec(o))}` });
  }
  const ORDER = { Delete: 0, Change: 1, New: 2 }, KORDER = { bus: 0, ptrain: 1, train: 2, truck: 3 };
  acts.sort((x, y) => KORDER[x.k] - KORDER[y.k] || ORDER[x.act] - ORDER[y.act] || x.name.localeCompare(y.name));
  const lines = acts.length ? `<div class="table-wrap"><table class="data"><thead><tr><th>Do</th><th>Line</th><th>Stops</th><th>Vehicles</th></tr></thead><tbody>${acts.map(x =>
    `<tr><td><span class="chip${x.act === "Delete" ? " warn" : ""}">${x.act}</span></td><td><strong>${esc(x.name)}</strong><span class="sub">${KIND[x.k]}</span></td><td>${x.what}</td><td>${x.spec}</td></tr>`).join("")}</tbody></table></div>` : "";
  const d = (k, f = 0) => prev ? `${s[k] - prev[k] >= 0 ? "+" : ""}${fmt(s[k] - prev[k], f)}` : fmt(s[k], f);
  $("#step").innerHTML = `<p>Microdistrict ${n} is <strong>${esc(inst.id)}</strong> (${town}): ${prev ? `+${fmt(MD_RES, 0)} citizens over ${n - 1} microdistricts` : `the first ${fmt(MD_RES, 0)} citizens`}.
      Workers ${d("workers")}, jobs per shift ${d("jobs")}, unemployment ${s.unemploymentPct === null ? "—" : fmt(s.unemploymentPct, 1) + " %"}${prev && prev.unemploymentPct !== null ? ` (was ${fmt(prev.unemploymentPct, 1)} %)` : ""}.</p>
    ${rows ? `<div class="table-wrap"><table class="data"><thead><tr><th>District</th><th class="num">Sites in use</th><th>Buildings to add</th></tr></thead><tbody>${rows}</tbody></table></div>` : "<p>No other buildings: the jobs already there are enough.</p>"}
    ${lines ? `<p><strong>Lines to build, change or delete</strong></p>${lines}` : "<p>No line changes.</p>"}
    <p class="sub">On the map, what this step adds is outlined in green. Compared with the plan for ${n - 1} microdistricts, using the same rules as the rest of the page (<a href="#rules">How it scales</a>). The plan never loses a building as it grows. Bus lines keep their name, stops and buses from step to step where they still fit; a line is only changed when its riders change, and deleted when none are left. Train length = locomotive + wagons, from the game models. "research:" marks a building that needs research before it works; which research to start first is on the <a href="research.html">Research page</a>.</p>`;
}
// ---- research: its own page (research.html, js/research.js); here only what a building needs before it works
const { needsResearch, rName } = researchModel({ B, RS });
// ---- production chains: what each stage uses and makes (game files), and how it moves on (the plan's lines; gaps said plainly)
const GOODS = { rawcoal: "raw coal", plants: "crops", rawiron: "iron ore", rawgravel: "raw gravel", ecomponents: "electrical components", mcomponents: "mechanical components", eletronics: "electronics", eletric: "electricity", prefabpanels: "prefab panels", vehicles: "cars" };
const goodsName = id => GOODS[id] || id;
const LINE = n => ({ line: n }), CONV = (d, from, to, kind = "conveyor") => ({ link: kind, d, from, to }), UNKNOWN = t => ({ unknown: t });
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
  { name: "Oil: fuel, bitumen, plastics and chemicals", end: "Somhasca customs (fuel, bitumen); the light industry, water treatment (chemicals, plastics)", stages: [
    { d: "oilfield", refs: ["oil_mine"], to: "the oil district", via: [CONV("oilfield", "oil_storage", "rail_pumping_station", "pipe"), LINE("TRAIN OIL 1")] },
    { d: "oil", refs: ["oil_rafinery_v2"], to: "Somhasca", via: [CONV("oil", "oil_storage", "oil_rafinery_v2", "pipe"), LINE("TRAIN FUEL 1"), LINE("TRAIN BITUMEN 1")] },
    { d: "oil", refs: ["chemical_plant"], to: "the fabric factory, plastics factory and water treatment", via: [LINE("TRUCK CRUDE 1"), LINE("TRUCK GRAVEL 1"), LINE("TRUCK CROPS 4"), LINE("TRUCK WOOD 1"), LINE("TRUCK CHEMICALS 1"), LINE("TRUCK CHEMICALS 2"), LINE("TRUCK CHEMICALS 3")] },
    { d: "oil", refs: ["plastics_factory"], to: "the light industry", via: [LINE("TRUCK CRUDE 1"), LINE("TRUCK CHEMICALS 1"), LINE("TRUCK PLASTICS 1")] }] },
  { name: "Cars (Trabi)", end: "the western border (export)", stages: [
    { d: "light", refs: ["production_vehicle"], to: "the western customs house", via: [UNKNOWN("steel, plastics, fabric, components and electronics in"), CONV("light", "production_vehicle", "spaceforvehicles_big", "direct"), LINE("TRAIN CARS 1")] }] },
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
    : `${esc(x.unknown)}: trucks, number unknown <a href="missing.html#m-cars.plant_rate">(missing data)</a>`;
  const out = CHAINS.map(c => {
    const rows = c.stages.map(st => {
      const n = st.refs.map(r => [r, count(st.d, r)]), on = n.some(([, k]) => k > 0);
      const uses = [...new Set(st.refs.flatMap(r => tags(r, "$CONSUMPTION")))].map(goodsName), makes = [...new Set(st.refs.flatMap(r => tags(r, "$PRODUCTION")))].map(goodsName);
      return `<tr class="${on ? "" : "off"}"><td><a href="districts/${st.d}.html">${esc(dName(st.d))}</a></td><td>${n.map(([r, k]) => `${k} × ${esc((bld.get(r)?.name || r).trim())}`).join("<br>")}</td>
        <td>${esc(uses.join(", ") || "—")}</td><td>${esc(makes.join(", ") || "stores")}</td><td>${on ? `${st.via.map(via).join("<br>")}<span class="sub">to ${esc(st.to)}</span>` : `<span class="sub">not built yet: imported</span>`}</td></tr>`;
    }).join("");
    return `<h3>${esc(c.name)} <span class="sub">ends at ${esc(c.end)}</span></h3><div class="table-wrap"><table class="data"><thead><tr><th>Where</th><th>Buildings</th><th>Uses</th><th>Makes</th><th>How it moves on</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }).join("");
  $("#chains").innerHTML = `<p>For ${s.microdistricts} microdistricts: each stage with its buildings in the plan, what they use and make (game files; water and power used left out), and how the goods move on: the plan's train and truck lines, conveyors and pipes drawn in the districts, or the distribution offices. Faded: not built yet at this population, so what it makes is imported.</p>${out}
    <p class="sub">Every step has a line, a conveyor, a pipe or a direct connection (decision 36); the truck lines are in <a href="#buses">Getting to work → Trucks</a> with their formula. Run them on lines set to wait until loaded / unloaded ${factLink("dist.wait_until_loaded")}; once the distribution offices are researched ${factLink("gamefiles.do_research")} they can take these trucks over. A good whose plant is not built yet is bought at the Somhasca customs house and taken straight to its users (decision 38).</p>`;
}
function s0() { return scalePlan(nMdFor(GOAL) * MD_RES, D.districts, P); }
let zoomer = null;
function update() {
  const n = +$("#pop").value, pop = n * MD_RES;
  const url = new URL(location.href);
  url.searchParams.set("md", n);
  history.replaceState(null, "", url);
  $("#popout").textContent = `${n} × ${fmt(MD_RES, 0)} = ${fmt(pop, 0)} citizens`;
  const s = scalePlan(pop, D.districts, params());
  now = s;
  before = n > 1 ? scalePlan((n - 1) * MD_RES, D.districts, params()) : null;
  step(s, before, n); chains(s);
  zoomer ? zoomer.redraw() : zoomer = zoomable($("#mapsvg"), { home: TOWNS, bounds: [0, 0, ...M.size], draw: drawMap, wide: true });
  legendList(s); whereList(s); summary(s); counts(s); busLines(s); junctions(s); power(s); food(s); yields(s); exports_(s);
}
$("#pop").addEventListener("input", update);
$("#map").addEventListener("click", e => {
  const z = e.target.closest("button[data-zoom]")?.dataset.zoom, g = e.target.closest("button[data-goto]")?.dataset.goto;
  if (z === "in") zoomer.zoom(0.6); else if (z === "out") zoomer.zoom(1 / 0.6);
  if (g) {
    const d = D.districts.find(x => x.id === g), [x, y] = d.instances[0].origin, [w, h] = d.size, m = Math.max(w, h) * 0.03;
    zoomer.go([x - m, y - m, w + 2 * m, h + 2 * m]);
    $("#mapsvg").scrollIntoView({ block: "nearest" });
  }
});
$("#map").addEventListener("change", e => {
  const vw = e.target.dataset.view;
  if (vw) { VIEW[vw] = e.target.checked; update(); return; }
  const l = e.target.dataset.layer;
  if (!l) return;
  e.target.checked ? shown.add(l) : shown.delete(l);
  update();
});
update();
