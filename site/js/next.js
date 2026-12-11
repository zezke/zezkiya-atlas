// Next step: what one more microdistrict asks you to build, run and research, as a checklist. Ticks stay in this browser.
import { $, esc, load, fmt, factLink } from "./common.js";
import { hud, hudBoxes } from "./plandraw.js";
import { researchModel } from "./research.js";
import { stepModel } from "./step.js";

const [D, F, B, V, RS] = await Promise.all([load("data/districts.json"), load("data/facts.json"), load("data/buildings.json"), load("data/vehicles.json"), load("data/research.json")]);
const TERRAIN = await load("data/terrain.json").catch(() => null);
const SM = stepModel({ D, F, B, V }), { MD, MD_RES, N_MAX, LM } = SM;
const { needsResearch, rName } = researchModel({ B, RS });
const M = D.map;

// the step: ?md=N, else the last one looked at, else the first
const NKEY = "zezkiya-next-md", TKEY = "zezkiya-ticks";
const clamp = n => Math.min(N_MAX, Math.max(1, Math.round(n) || 1));
let n = clamp(+new URLSearchParams(location.search).get("md") || +localStorage.getItem(NKEY) || 1);
let ticks = {};
try { ticks = JSON.parse(localStorage.getItem(TKEY)) || {}; } catch { /* unreadable: start empty */ }
const saveTicks = () => { try { localStorage.setItem(TKEY, JSON.stringify(ticks)); } catch { /* not kept */ } };

const KIND = { bus: "bus", ptrain: "passenger train", train: "freight train", truck: "truck" };
const townOf = inst => inst.town === "east" ? "east town" : inst.town === "main" ? "main town" : "";
// substations, switches and transformers: one tick per site, so the list shows what is particular to it
const UTIL = new Set(["eletric_substation", "water_substation", "sewage_substation", "eletric_switch_high_big", "eletric_transformator"]);
const box = (key, label) => `<label class="tick"><input type="checkbox" data-k="${esc(key)}" ${ticks[key] ? "checked" : ""}><span>${label}</span></label>`;

// place names from the save's map, as on the overview: the ones in view that hit no pin, marked site, other name or the scale bar and arrow
const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
function names(vx, vy, side, upp, taken) {
  const fs = 10 * upp, out = [];
  for (const p of TERRAIN?.places || []) {
    const w = p.name.length * fs * 0.58, r = { x: p.x - w / 2, y: p.y - fs, w, h: fs * 1.3 };
    if (r.x < vx || r.x + r.w > vx + side || r.y < vy || r.y + r.h > vy + side || taken.some(t => hit(r, t))) continue;
    taken.push(r);
    out.push(`<text x="${p.x}" y="${p.y}" font-size="${fs}" text-anchor="middle" fill="#6b655c" class="lab" stroke-width="${2.5 * upp}">${esc(p.name)}</text>`);
  }
  return out.join("");
}
function locator(sites) {
  const W = M.size[0], H = M.size[1];
  const s = SM.planAt(n), act = SM.activeIds(s), mark = new Map(sites.map((x, k) => [x.inst.id, k + 1]));
  // the view: every site in use and every site this step builds, with a margin; square, inside the map
  const boxes = D.districts.flatMap(d => d.instances.filter(i => act.has(i.id) || mark.has(i.id)).map(i => [...i.origin, ...d.size]));
  const x0 = Math.min(...boxes.map(b => b[0])), y0 = Math.min(...boxes.map(b => b[1])), x1 = Math.max(...boxes.map(b => b[0] + b[2])), y1 = Math.max(...boxes.map(b => b[1] + b[3]));
  const side = Math.min(W, Math.max(x1 - x0, y1 - y0) + 2400), vx = Math.max(0, Math.min(W - side, (x0 + x1 - side) / 2)), vy = Math.max(0, Math.min(H - side, (y0 + y1 - side) / 2));
  const upp = side / 420;
  const b = M.border;
  const border = ["west", "south", "north", "east"].map(side => {
    const [x1, y1, x2, y2] = { west: [b.x0, b.y0, b.x0, b.y1], south: [b.x0, b.y1, b.x1, b.y1], north: [b.x0, b.y0, b.x1, b.y0], east: [b.x1, b.y0, b.x1, b.y1] }[side];
    return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${b.soviet.includes(side) ? "#b3261e" : "#2457c5"}" stroke-width="${1.5 * upp}" stroke-dasharray="${6 * upp} ${4 * upp}"/>`;
  }).join("");
  const river = [M.river, M.tributary].map(p => `<polyline points="${p.map(q => q.join(",")).join(" ")}" fill="none" stroke="#6fa3d6" stroke-width="${2.5 * upp}" stroke-linejoin="round"/>`).join("");
  const areas = D.districts.flatMap(d => d.instances.map(inst => {
    const [x, y] = inst.origin, [w, h] = d.size, on = act.has(inst.id), hit = mark.has(inst.id);
    return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${hit ? "#a3221b" : on ? "#6b655c" : "none"}" fill-opacity="${hit ? 0.9 : 0.45}" stroke="${on || hit ? "none" : "#9a9284"}" stroke-width="${upp}" stroke-dasharray="${3 * upp} ${2 * upp}"><title>${esc(d.name)} (${esc(inst.id)})</title></rect>`;
  })).join("");
  // pins at the middle of each site, moved aside (with a leader) when they would cover an earlier pin
  const R = 11 * upp, placed = [];
  const pins = sites.map((x, k) => {
    const [ox, oy] = x.inst.origin, [w, h] = x.district.size, cx = ox + w / 2, cy = oy + h / 2;
    const tries = [[0, 0], ...[0, 1, 2, 3, 4, 5, 6, 7].map(a => [Math.cos(a * Math.PI / 4) * 2.3 * R, Math.sin(a * Math.PI / 4) * 2.3 * R]), ...[0, 1, 2, 3, 4, 5, 6, 7].map(a => [Math.cos(a * Math.PI / 4) * 4.6 * R, Math.sin(a * Math.PI / 4) * 4.6 * R])];
    const [dx, dy] = tries.find(([dx, dy]) => placed.every(([px, py]) => Math.hypot(px - cx - dx, py - cy - dy) >= 2.1 * R)) || [0, 0];
    placed.push([cx + dx, cy + dy]);
    return `<g>${dx || dy ? `<line x1="${cx}" y1="${cy}" x2="${cx + dx}" y2="${cy + dy}" stroke="#a3221b" stroke-width="${1.2 * upp}"/>` : ""}<circle cx="${cx + dx}" cy="${cy + dy}" r="${9 * upp}" fill="#fff" stroke="#a3221b" stroke-width="${2 * upp}"/><text x="${cx + dx}" y="${cy + dy + 4 * upp}" font-size="${11 * upp}" font-weight="700" text-anchor="middle">${k + 1}</text></g>`;
  }).join("");
  const taken = [...hudBoxes([vx, vy, side, side], upp), ...sites.flatMap(x => { const [ox, oy] = x.inst.origin, [w, h] = x.district.size, r = 11 * upp;
    return [{ x: ox, y: oy, w, h }]; }), ...placed.map(([x, y]) => ({ x: x - R, y: y - R, w: 2 * R, h: 2 * R }))];
  const terrain = TERRAIN ? `<image href="data/terrain.png" x="${TERRAIN.meta.shift.x}" y="${TERRAIN.meta.shift.y}" width="${W}" height="${H}" preserveAspectRatio="none" opacity="0.45"/>` : "";
  $("#locator").innerHTML = `<svg viewBox="${vx} ${vy} ${side} ${side}" role="img" aria-label="Where to build: the numbered sites"><rect width="${W}" height="${H}" fill="#fbfaf6"/>${terrain}${river}${border}${areas}${pins}${names(vx, vy, side, upp, taken)}${hud([vx, vy, side, side], upp)}</svg>
    <figcaption>Red: where this step builds, numbered as in the list. Grey: in use. <a href="map.html?md=${n}">Full map ›</a></figcaption>`;
}

// "9 × MZ-504 covered" → "10 × MZ-504 covered" reads as "+1 → 10 × MZ-504 covered" when only the number changes
function specText(a) {
  const m = x => /^(\d+) × (.*)$/.exec(x || ""), was = m(a.was), now = m(a.spec);
  if (was && now && was[2] === now[2]) { const d = now[1] - was[1]; return `<b>${d > 0 ? "+" : "−"}${Math.abs(d)}</b> → ${now[1]} × ${esc(now[2])}`; }
  return a.was ? `${esc(a.was)} → <b>${esc(a.spec)}</b>` : esc(a.spec);
}
function render() {
  const s = SM.planAt(n), prev = n > 1 ? SM.planAt(n - 1) : null, inst = MD.instances[n - 1];
  localStorage.setItem(NKEY, n);
  const url = new URL(location.href); url.searchParams.set("md", n); history.replaceState(null, "", url);

  $("#stepper").innerHTML = `<button type="button" data-go="-1" ${n <= 1 ? "disabled" : ""} aria-label="One microdistrict fewer">‹</button>
    <div class="now"><span class="big">${n}</span> microdistrict${n === 1 ? "" : "s"}<span class="sub">this step adds ${esc(inst.id)}, ${townOf(inst)} · ${fmt(n * MD_RES, 0)} citizens</span></div>
    <button type="button" data-go="1" ${n >= N_MAX ? "disabled" : ""} aria-label="One microdistrict more">›</button>`;

  const delta = (k, f = 0) => prev ? `<span class="d">${s[k] - prev[k] >= 0 ? "+" : "−"}${fmt(Math.abs(s[k] - prev[k]), f)}</span>` : "";
  const un = x => x?.unemploymentPct == null ? "—" : `${fmt(x.unemploymentPct, 1)} %`;
  $("#kpis").innerHTML = `<div><dt>Workers</dt><dd>${fmt(s.workers, 0)} ${delta("workers")}</dd></div>
    <div><dt>Jobs a shift</dt><dd>${fmt(s.jobs, 0)} ${delta("jobs")}</dd></div>
    <div><dt>Unemployment</dt><dd>${un(s)}${prev ? ` <span class="d">was ${un(prev)}</span>` : ""}</dd></div>`;

  const { sites, noRoom } = SM.buildList(s, prev);
  sites.sort((a, b) => (b.whole - a.whole) || a.district.name.localeCompare(b.district.name) || a.i - b.i);
  locator(sites);
  $("#build").innerHTML = sites.map((x, k) => {
    const id = x.inst.id, where = `${esc(x.district.name)}${x.district.instances.length > 1 ? ` <span class="site">${esc(id)}</span>` : ""}`;
    const tag = x.whole ? "the whole block" : x.newSite ? "new site" : "";
    const body = x.whole ? box(`${n}|${id}|all`, `Lay out the block as on its plan`)
      : x.items.filter(it => !UTIL.has(it.ref)).map(it => box(`${n}|${id}|${it.ref || it.name}`, `<b>${it.n} ×</b> ${esc(it.name)}${needsResearch(it.ref).length ? ` <span class="chip warn">research</span>` : ""}`)).join("")
        + (x.items.some(it => UTIL.has(it.ref)) ? box(`${n}|${id}|utilities`, `Power, water and sewage: <span class="sub">${x.items.filter(it => UTIL.has(it.ref)).map(it => `${it.n} × ${esc(it.name.toLowerCase())}`).join(", ")}</span>`) : "");
    return `<li><div class="where"><span class="pin">${k + 1}</span>${where}${tag ? ` <span class="sub">${tag}</span>` : ""}<a class="plan-link" href="districts/${x.district.id}.html">plan ›</a></div>${body}</li>`;
  }).join("") + (noRoom.length ? `<li class="noroom"><div class="where">No room on the drawn sites</div>${noRoom.map(r => `<p>${r.n} × ${esc(r.building)} (${esc(r.name)})</p>`).join("")}</li>` : "");

  const acts = SM.lineActions(s, prev);
  $("#lines").innerHTML = acts.length ? acts.map(a => `<li>${box(`${n}|line|${a.act}|${a.name}`, `<span class="act act-${a.act.toLowerCase()}">${a.act}</span> <b>${esc(a.name)}</b> <span class="sub">${KIND[a.kind]} · ${esc(a.what)}</span>
      <span class="spec">${specText(a)}</span>`)}</li>`).join("") : `<li class="none">No line changes.</li>`;

  // research: buildings that first appear in the plan at this step
  const had = new Set((prev?.districts || []).flatMap(d => d.groups.filter(g => g.count * d.copies > 0).map(g => g.ref)));
  const first = [...new Set(sites.flatMap(x => x.items.map(it => it.ref)).filter(r => r && !had.has(r)))];
  const need = first.flatMap(r => needsResearch(r).map(x => [rName(x), (B.buildings.find(b => b.id === r)?.name || r).trim()]));
  $("#research-sec").hidden = !need.length;
  $("#research").innerHTML = need.map(([r, what]) => `<li><b>${esc(r)}</b> <span class="sub">for the ${esc(what)}</span></li>`).join("");

  const count = sel => { const all = [...document.querySelectorAll(`${sel} input[data-k]`)], done = all.filter(i => i.checked).length; return all.length ? `${done}/${all.length}` : ""; };
  $("#prog-build").textContent = count("#build"); $("#prog-lines").textContent = count("#lines");
}

$("#how").innerHTML = `<ul>
  <li>One step is one microdistrict of ${fmt(MD_RES, 0)} residents ${factLink("check.residents_tag")}. Each step's plan comes from the same rules as the overview (<a href="map.html#rules">How it scales</a>), with the yields you corrected there.</li>
  <li>Build lists what is needed now and was not needed one step before, site by site. The plan never loses a building as it grows.</li>
  <li>Lines: new, changed (stops or vehicles) and deleted lines against the step before. Bus lines keep their name while their riders stay.</li>
  <li>Research first: research that a building in this step needs and that no earlier step needed. The order to research in is on the <a href="research.html">Research page</a>.</li>
  <li>Workers = citizens ÷ 1.5 ${factLink("pop.ratio")}; workers needed = jobs × 3 ${factLink("evid.workers_x3")}.</li>
  <li>Ticks are kept in this browser only.</li></ul>`;

$("#stepper").addEventListener("click", e => { const g = e.target.closest("button[data-go]"); if (g) { n = clamp(n + +g.dataset.go); render(); } });
document.addEventListener("keydown", e => { if (e.target.matches("input, textarea")) return; if (e.key === "ArrowLeft" && n > 1) { n--; render(); } if (e.key === "ArrowRight" && n < N_MAX) { n++; render(); } });
$("main").addEventListener("change", e => {
  const k = e.target.dataset.k;
  if (!k) return;
  if (e.target.checked) ticks[k] = 1; else delete ticks[k];
  saveTicks(); render();
});
render();
