// Missing data page: what the atlas needs that docs/ does not contain, ranked.
import { $, esc, load } from "./common.js";

const M = await load("data/missing.json");
const open = M.missing.filter(m => m.status !== "filled"), done = M.missing.filter(m => m.status === "filled");
const card = m => `<li id="m-${esc(m.id)}"><strong>${esc(m.item)}</strong> ${m.status ? `<span class="chip ${m.status === "filled" ? "" : "warn"}">${esc(m.status)}</span>` : `<span class="chip warn">open</span>`}
  <p>${esc(m.detail)}</p>${m.blocks?.length ? `<p class="sub">Blocks: ${m.blocks.map(esc).join("; ")}</p>` : ""}</li>`;
$("#content").innerHTML = `<p class="lede">${esc(M.meta.description)} Updated ${esc(M.meta.updated)}.</p>
  <h2>Open (${open.length})</h2><ol class="missing">${open.map(card).join("")}</ol>
  <h2>Filled (${done.length})</h2><ol class="missing">${done.map(card).join("")}</ol>`;
