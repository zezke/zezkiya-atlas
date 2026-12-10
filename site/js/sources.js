// Sources page: every source, every fact with its quote, every conflict and the decision taken.
import { $, $$, esc, load, fmt } from "./common.js";

const F = await load("data/facts.json");
const src = new Map(F.sources.map(s => [s.file, s]));
const val = v => v === null || v === undefined ? "—" : typeof v === "object" ? esc(JSON.stringify(v)).replace(/,"/g, ', "') : esc(v);
const quote = q => (Array.isArray(q) ? q : [q]).map(x => `“${esc(x)}”`).join("<br>");

$("#content").innerHTML = `
  <p class="lede">${F.facts.length} facts, each with its source, page and a verbatim quote (checked by <code>tools/verify_facts.py</code>). Kinds: guide advice, player measurements, game config files, in-game readings, and calculations (with their formula).</p>
  <h2>Sources</h2>
  <div class="table-wrap"><table class="data"><thead><tr><th>File</th><th>Title</th><th>Author</th><th>Kind</th></tr></thead><tbody>
  ${F.sources.map(s => `<tr><td><code>${esc(s.file)}</code></td><td>${esc(s.title || "")}</td><td>${esc(s.author || "")}</td><td>${esc(s.kind || "")}</td></tr>`).join("")}
  </tbody></table></div>
  <h2>Conflicts and decisions</h2>
  <div class="table-wrap"><table class="data"><thead><tr><th>Conflict</th><th>Facts</th><th>Status</th><th>Decision</th></tr></thead><tbody>
  ${F.conflicts.map(c => `<tr id="c-${esc(c.id)}"><td>${esc(c.question)}${c.note ? `<span class="sub">${esc(c.note)}</span>` : ""}</td>
    <td>${c.facts.map(f => `<a href="#f-${esc(f)}">${esc(f)}</a>`).join("<br>")}</td><td>${esc(c.status)}${c.superseded_by ? `<span class="sub">superseded by ${esc(c.superseded_by)}</span>` : ""}</td>
    <td>${c.use ? `use <strong>${esc(c.use)}</strong>` : ""}${c.decided_in ? `<span class="sub">${esc(c.decided_in.file)}, ${c.decided_in.row != null ? `row ${esc(c.decided_in.row)}` : esc(c.decided_in.section)}</span>` : ""}</td></tr>`).join("")}
  </tbody></table></div>
  <h2>Facts</h2>
  <div class="controls"><input type="search" id="q" placeholder="Search facts…" aria-label="Search facts"><span class="count" id="n"></span></div>
  <div class="table-wrap"><table class="data facts"><thead><tr><th>Fact</th><th>Value</th><th>Source</th><th>Quote</th></tr></thead><tbody>
  ${F.facts.map(f => `<tr id="f-${esc(f.id)}"><td><strong>${esc(f.subject)}</strong><span class="sub">${esc(f.property)}</span><code class="sub">${esc(f.id)}</code></td>
    <td>${val(f.value)}${f.unit ? ` <span class="sub">${esc(f.unit)}</span>` : ""}${f.formula ? `<span class="sub">formula: ${esc(f.formula)}</span>` : ""}</td>
    <td>${esc(src.get(f.source.file)?.title || f.source.file)}<span class="sub">${esc(f.source.section || "")}${f.source.page ? `, p. ${esc(f.source.page)}` : ""}</span><span class="chip">${esc(f.kind)}</span></td>
    <td class="quote">${quote(f.quote)}${f.notes ? `<span class="sub">${esc(f.notes)}</span>` : ""}</td></tr>`).join("")}
  </tbody></table></div>`;

const rows = $$("table.facts tbody tr");
const filter = () => {
  const q = $("#q").value.trim().toLowerCase();
  let n = 0;
  for (const r of rows) { const show = !q || r.textContent.toLowerCase().includes(q); r.hidden = !show; n += show; }
  $("#n").textContent = `${n} of ${rows.length}`;
};
$("#q").addEventListener("input", filter);
filter();
if (location.hash) { const t = document.getElementById(decodeURIComponent(location.hash.slice(1))); if (t) { t.classList.add("target"); t.scrollIntoView(); } }
