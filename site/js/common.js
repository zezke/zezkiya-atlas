// Shared helpers for every page.
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
export const BASE = document.documentElement.dataset.base || "";
export const load = p => fetch(BASE + p).then(r => { if (!r.ok) throw new Error(p + " " + r.status); return r.json(); });
/** Numbers: no thousands separator below 10,000 (years, ids), otherwise en-GB grouping. */
export function fmt(v, digits = 1) {
  if (typeof v !== "number" || !isFinite(v)) return esc(v ?? "—");
  const f = Math.pow(10, digits), r = Math.round(v * f) / f;
  return Math.abs(r) >= 10000 ? r.toLocaleString("en-GB") : String(r);
}
/** A link to a fact on the sources page. */
export const factHref = id => `${BASE}sources.html#f-${encodeURIComponent(id)}`;
// Without a text, a numbered footnote marker: the same fact keeps its number on the page.
const FOOT = new Map();
export const factLink = (id, text) => {
  if (text !== undefined) return `<a class="fact" href="${factHref(id)}" title="Source: fact ${esc(id)}">${text}</a>`;
  if (!FOOT.has(id)) FOOT.set(id, FOOT.size + 1);
  return `<sup class="fn"><a class="fact" href="${factHref(id)}" title="Source: fact ${esc(id)}">${FOOT.get(id)}</a></sup>`;
};
export const ROLE_COLOURS = {
  home: "#d9c9a3", shop: "#e07a5f", culture: "#81b29a", sport: "#5b8fc7", pub: "#f2cc8f", transit: "#6b6b6b",
  hospital: "#c0392b", orphanage: "#9b59b6", fire: "#e67e22", garbage: "#8d969b", heliport: "#2c3e50",
  secret_police: "#222", cableway: "#16a085", utility: "#e5b700",
};
const EXTRA = ["#a3b86c", "#c98b5a", "#7fa7b5", "#b58bb0", "#d4a84b", "#8fae8b", "#c77b7b", "#7d8fc2", "#b9a07a", "#6fa39a"];
/** Colour for a building role; roles without a fixed colour get one from EXTRA (stable per name). */
export const roleColour = r => {
  if (ROLE_COLOURS[r]) return ROLE_COLOURS[r];
  if (!r) return "#c9c2b4";
  let h = 0;
  for (const c of r) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return EXTRA[h % EXTRA.length];
};
