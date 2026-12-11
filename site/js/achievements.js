// Achievements page: data/achievements.json + districts, buildings, research and facts it points at.
import { plasticFromSeparationPerDay, daysToTarget } from "./calc.js";
import { factLink as footnote } from "./common.js";

const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const load = p => fetch(p).then(r => { if (!r.ok) throw new Error(p + " " + r.status); return r.json(); });
const [A, D, B, R, F, M, V] = await Promise.all(["achievements", "districts", "buildings", "research", "facts", "missing", "vehicles"].map(n => load(`data/${n}.json`)));
const veh = new Map(V.vehicles.map(v => [v.id, v]));
const fact = new Map(F.facts.map(f => [f.id, f]));
const dist = new Map(D.districts.map(d => [d.id, d]));
const bld = new Map(B.buildings.map(b => [b.id, b]));
const res = new Map(R.research.map(r => [r.id, r]));
const miss = new Map(M.missing.map(m => [m.id, m]));
const LABEL = { planned: "Planned", allowed: "Allowed", separate: "Separate missions", unclear: "Unclear", later: "Later", out: "Out of reach", dlc: "Needs DLC" };
const KEY = "zezkiya.achievements.done";
const done = new Set(JSON.parse(localStorage.getItem(KEY) || "[]"));

const factLink = id => fact.has(id) ? footnote(id) : "";

function calcLine(a) {
  if (!a.calc || a.calc.rate !== "plastic_from_separation") return "";
  const kg = fact.get("pop.waste.plastic").value, pct = fact.get("waste.separation_general_pct").value.plastic;
  const workers = D.summary.workers;
  const perDay = plasticFromSeparationPerDay(workers, kg, pct);
  const days = daysToTarget(a.calc.target_t, perDay);
  return `<p class="calc"><strong>Time to ${a.calc.target_t.toLocaleString("en-GB")} t:</strong> about ${days.toLocaleString("en-GB")} game days.
    <span class="sub">${workers.toLocaleString("en-GB")} workers ÷ 1,000 × ${kg} kg plastic waste × ${pct}% recovered = ${(perDay * 1000).toFixed(0)} kg/day
    ${a.calc.facts.map(id => factLink(id)).join("")}</span></p>`;
}

function card(a) {
  const ach = fact.get(a.fact);
  const items = [];
  if (a.districts.length) items.push(`<dt>Districts</dt><dd>${a.districts.map(id => `<a href="districts/${esc(id)}.html">${esc(dist.get(id)?.name || id)}</a>`).join(", ")}</dd>`);
  if (a.buildings.length) items.push(`<dt>Buildings</dt><dd>${a.buildings.map(id => `<a href="wiki.html#buildings" title="${esc(id)}">${esc(bld.get(id)?.name || id)}</a>`).join(", ")}</dd>`);
  if (a.research.length) items.push(`<dt>Research</dt><dd>${a.research.map(id => esc(res.get(id)?.name || id)).join(" → ")}</dd>`);
  if (a.vehicle && veh.get(a.vehicle)) {
    const v = veh.get(a.vehicle), av = v.tags["$AVAILABLE"]?.[0];
    items.push(`<dt>Vehicle</dt><dd>${esc(v.name)}, available ${av ? `${av[0]}–${av[1]}` : "?"} <span class="chip" title="${esc(v.file)}">$AVAILABLE</span></dd>`);
  }
  if (a.settings.length) items.push(`<dt>Settings</dt><dd>${a.settings.map(id => { const f = fact.get(id); const v = typeof f?.value === "number" ? (f.value >= 10000 ? f.value.toLocaleString("en-GB") : String(f.value)) : typeof f?.value === "object" ? JSON.stringify(f.value) : f?.value;
    return `${esc(f?.subject || id)}: <strong>${esc(v)}</strong>`; }).join("; ")}</dd>`);
  const conflicts = a.conflicts.map(c => `<li>${esc(c.text)} ${c.facts.map(id => factLink(id)).join("")}${c.missing ? ` <a href="missing.html#m-${esc(c.missing)}" title="${esc(miss.get(c.missing)?.item || "")}">(missing data)</a>` : ""}</li>`).join("");
  return `<article class="ach ${a.status}${done.has(a.id) ? " done" : ""}" id="a-${esc(a.id)}">
    <header><label><input type="checkbox" data-id="${esc(a.id)}" ${done.has(a.id) ? "checked" : ""}> <strong>${esc(a.name)}</strong></label>
      <span class="chip status-${a.status}">${LABEL[a.status]}</span></header>
    <p>${esc(a.needs)}</p>${calcLine(a)}
    ${items.length ? `<dl>${items.join("")}</dl>` : ""}
    ${conflicts ? `<details class="conf"><summary>Conflicts and gaps (${a.conflicts.length})</summary><ul class="conf">${conflicts}</ul></details>` : ""}
  </article>`;
}

function render() {
  $("#list").innerHTML = A.achievements.map(card).join("");
  const counts = {};
  for (const a of A.achievements) counts[a.status] = (counts[a.status] || 0) + 1;
  $("#summary").innerHTML = Object.entries(LABEL).filter(([k]) => counts[k]).map(([k, v]) => `<span class="chip status-${k}">${v}: ${counts[k]}</span>`).join("") +
    `<span class="count">${done.size} of ${A.achievements.length} ticked</span>`;
}
$("#list").addEventListener("change", e => {
  const id = e.target.dataset.id; if (!id) return;
  e.target.checked ? done.add(id) : done.delete(id);
  localStorage.setItem(KEY, JSON.stringify([...done])); render();
});
render();
