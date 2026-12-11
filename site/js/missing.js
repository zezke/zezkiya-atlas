// Missing data page: what the atlas needs that docs/ does not contain, ranked.
import { $, esc, load } from "./common.js";

const M = await load("data/missing.json");
const open = M.missing.filter(m => m.status !== "filled"), done = M.missing.filter(m => m.status === "filled");
const card = m => `<li id="m-${esc(m.id)}"><details><summary><strong>${esc(m.item)}</strong> ${m.status && m.status !== "open" ? `<span class="chip ${m.status === "filled" ? "" : "warn"}">${esc(m.status)}</span>` : ""}
  ${m.blocks?.length ? `<span class="sub">blocks ${m.blocks.map(esc).join("; ")}</span>` : ""}</summary><p>${esc(m.detail)}</p></details></li>`;
$("#content").innerHTML = `<p class="lede">What the plan needs that no source gives yet, most important first. Tap an item for the details.</p>
  <h2>Open (${open.length})</h2><ol class="missing">${open.map(card).join("")}</ol>
  <details class="sec"><summary><h2>Filled (${done.length})</h2></summary><ol class="missing">${done.map(card).join("")}</ol></details>`;
// a link to an item (missing.html#m-...) opens it
const t = location.hash ? document.getElementById(location.hash.slice(1)) : null;
if (t) { t.querySelector("details").open = true; t.closest("details.sec")?.setAttribute("open", ""); t.scrollIntoView(); }
