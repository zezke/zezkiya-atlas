// Which vehicles belong to a building (site/data/vehicle_roles.json + game-file tags; maths in calc.js).
import { esc, load, factLink, BASE } from "./common.js";
import { vehiclesFor, modelsOf } from "./calc.js";

const [R, BJ, VJ, FJ] = await Promise.all([load("data/vehicle_roles.json"), load("data/buildings.json"), load("data/vehicles.json"), load("data/facts.json")]);
const bld = new Map(BJ.buildings.map(b => [b.id, b]));
export const YEAR = FJ.facts.find(f => f.id === "my.setting.year").value;
const cache = new Map();
export const vehicles = ref => { if (!cache.has(ref)) cache.set(ref, ref ? vehiclesFor(bld.get(ref), R) : null); return cache.get(ref); };
const label = k => R.kinds[k].label;
const models = k => modelsOf(R.kinds[k], VJ.vehicles, YEAR);

/** Short text: what to add, else what calls. */
export function shortText(ref) {
  const v = vehicles(ref);
  if (!v) return "";
  if (v.add) return `add: ${v.add.kinds.map(label).join(", ")}${v.add.slots ? ` (${v.add.slots} slots)` : ""}`;
  if (v.line.length) return `on a line: ${v.line.map(label).join(", ")}`;
  return v.calls.length ? `served by: ${[...new Set(v.calls.map(c => label(c.kind)))].join(", ")}` : "";
}
const callText = c => `${label(c.kind)}${c.brings && c.collects ? " (brings and collects)" : c.brings ? " (brings)" : c.collects ? " (collects)" : ""}`;
const modelList = k => { const m = models(k); return `<details><summary>${esc(label(k))}: ${m.length} model${m.length === 1 ? "" : "s"} in ${YEAR}</summary>${m.length ? esc(m.join(", ")) : "none found in the game files for this year"}</details>`; };

/** Table rows for a district: buildings = groupBuildings(...). */
export function vehicleTable(groups) {
  const rows = groups.filter(g => g.ref).map(g => ({ g, v: vehicles(g.ref) }));
  const stationed = rows.filter(r => r.v.add), lines = rows.filter(r => r.v.line.length), calls = rows.filter(r => r.v.calls.length), depots = rows.filter(r => r.v.depot);
  const out = [];
  if (stationed.length) out.push(`<h3>Add to these buildings</h3><div class="table-wrap"><table class="data"><thead><tr><th>Building</th><th class="num">Slots each</th><th>Vehicles to add</th><th>Source</th></tr></thead><tbody>${stationed.map(({ g, v }) =>
    `<tr><td>${g.count} × ${esc(g.name)}</td><td class="num">${v.add.slots ?? "—"}</td><td>${v.add.kinds.map(modelList).join("")}${v.add.note ? `<span class="sub">${esc(v.add.note)}</span>` : ""}</td>
     <td><span class="chip ${v.add.basis === "inferred" ? "warn" : ""}">${v.add.basis}</span> ${v.add.facts.map(f => factLink(f)).join(" ")}</td></tr>`).join("")}</tbody></table></div>`);
  if (lines.length) out.push(`<h3>Vehicles on a line or schedule call here</h3><ul>${lines.map(({ g, v }) => `<li>${esc(g.name)}: ${v.line.map(label).join(", ")}${v.lineNote ? ` <span class="sub">(${esc(v.lineNote)})</span>` : ""}</li>`).join("")}</ul><p class="sub">${esc(R.lines_note)}${lines.some(r => /_mine$/.test(r.g.ref)) ? " " + esc(R.mines_note) : ""}</p>`);
  if (depots.length) out.push(`<ul>${depots.map(({ g, v }) => `<li>${esc(g.name)}: ${esc(v.depot)}</li>`).join("")}</ul>`);
  if (calls.length) out.push(`<h3>Trucks that call here (add them to a distribution office once researched, until then put them on a line; garbage trucks to technical services)</h3><ul>${calls.map(({ g, v }) => `<li>${esc(g.name)}: ${v.calls.map(callText).join(", ")}</li>`).join("")}</ul>
    <p class="sub">From the storage types in the game files; only buildings with a vehicle stop are listed. Where a conveyor, pipe or train is connected, trucks are not needed. Distribution offices need research ${factLink("gamefiles.do_research")}; until then, lines (my reading: docs/ names no research for them) ${factLink("dist.line_wait")}.</p>`);
  if (!out.length) out.push(`<p class="none">No vehicles belong to these buildings.</p>`);
  return out.join("") + `<p class="sub">Slots = the game file's $WORKING_VEHICLES_NEEDED ${factLink("check.vehicle_slots", "(matches my hospital readings)")}; models available in ${YEAR} from <a href="${BASE}wiki.html">the vehicle files</a>. “guide”: a guide says so; “game”: the game files; “inferred”: my reading, not stated in docs/.</p>`;
}
