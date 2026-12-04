// Shared drawing for the overview map and the district plans: zoom, building detail, labels, scale bar, north arrow.
// 1 SVG unit = 1 m everywhere. `upp` = metres per screen pixel; line widths and text are set in pixels (x upp),
// because road, path, pipe and river widths are not in docs/.
import { esc, roleColour } from "./common.js";
import { shortText as vehicleText } from "./vehicles.js";
import { scaleBarLength, zoomBox, fitBox, placeLabels, LABEL_LINE } from "./calc.js";

export const MIN_UPP = 0.05;          // closest zoom: 5 cm per pixel, where every building has room for its name
const MAX_HEIGHT = 900;                // px
export const SUPPLY = { hv: { colour: "#b3400e", label: "high-voltage line", off: -2 }, power: { colour: "#e09200", label: "medium-voltage line", off: -1 }, water: { colour: "#2b7bd6", label: "water pipe", off: 0 }, sewage: { colour: "#7a5230", label: "sewage pipe", off: 1 }, treated: { colour: "#2a9d8f", label: "treated-water pipe", off: 2 } };
// map layer that switches each kind on or off
export const LAYER_OF = { hv: "power", power: "power", water: "water", sewage: "sewage", treated: "sewage" };

/** Make an SVG zoomable: wheel, drag, pinch, + / - / arrow keys. draw(box, upp) is called on every change.
 *  wide: the element takes the full width, up to MAX_HEIGHT tall (the overview map); otherwise it has the shape of `bounds`. */
export function zoomable(svg, { home, bounds, draw, wide = false }) {
  const px = () => svg.getBoundingClientRect().width || 700;
  let aspect = bounds[3] / bounds[2];
  const shape = () => {                                                  // the drawing always fills the element: no letterbox
    if (wide) aspect = Math.min(bounds[3] / bounds[2], MAX_HEIGHT * 0.9 / px());
    svg.style.aspectRatio = `1 / ${aspect}`;
    svg.style.maxHeight = "none";
    svg.style.maxWidth = wide ? "none" : `${Math.round(MAX_HEIGHT / aspect)}px`;
  };
  shape();
  let box = fitBox(home, aspect), homeW = box[2], frame = 0;
  const limits = () => { const max = Math.max(bounds[2], bounds[3] / aspect); return [Math.min(px() * MIN_UPP, max), max]; };
  const show = () => {
    svg.setAttribute("viewBox", box.join(" "));
    svg.style.touchAction = box[2] < homeW * 0.98 ? "none" : "pan-y";     // at the starting zoom one finger still scrolls the page
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; draw(box, box[2] / px()); });
  };
  const zoom = (f, cx = box[0] + box[2] / 2, cy = box[1] + box[3] / 2) => { box = zoomBox(box, f, cx, cy, bounds, ...limits()); show(); };
  const pan = (dx, dy) => { box = zoomBox([box[0] + dx, box[1] + dy, box[2], box[3]], 1, box[0], box[1], bounds, ...limits()); show(); };
  const go = b => { box = zoomBox(fitBox(b, aspect), 1, b[0], b[1], bounds, ...limits()); show(); };
  const at = e => { const r = svg.getBoundingClientRect(); return [box[0] + (e.clientX - r.left) / r.width * box[2], box[1] + (e.clientY - r.top) / r.height * box[3]]; };
  svg.addEventListener("wheel", e => {
    if (e.deltaY > 0 && box[2] >= limits()[1] - 1e-6) return;             // fully zoomed out: let the page scroll
    e.preventDefault();
    zoom(Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * 0.004), ...at(e));
  }, { passive: false });
  const fingers = new Map();
  let moved = 0, pinch = 0;
  svg.addEventListener("pointerdown", e => { if (!fingers.size) moved = 0; fingers.set(e.pointerId, [e.clientX, e.clientY]); pinch = 0; });
  svg.addEventListener("pointermove", e => {
    const was = fingers.get(e.pointerId);
    if (!was) return;
    const now = [e.clientX, e.clientY], u = box[2] / px();
    fingers.set(e.pointerId, now);
    moved += Math.hypot(now[0] - was[0], now[1] - was[1]);
    if (moved > 4 && !svg.hasPointerCapture(e.pointerId)) svg.setPointerCapture(e.pointerId);
    if (fingers.size === 2) {
      const [a, b] = [...fingers.values()], dist = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (pinch) zoom(pinch / dist, ...at({ clientX: (a[0] + b[0]) / 2, clientY: (a[1] + b[1]) / 2 }));
      pinch = dist;
    } else if (moved > 4) pan((was[0] - now[0]) * u, (was[1] - now[1]) * u);
  });
  for (const t of ["pointerup", "pointercancel"]) svg.addEventListener(t, e => { fingers.delete(e.pointerId); pinch = 0; });
  svg.addEventListener("pointerleave", e => { if (!svg.hasPointerCapture(e.pointerId)) fingers.delete(e.pointerId); });
  svg.addEventListener("click", e => { if (moved > 4) { e.stopImmediatePropagation(); moved = 0; } }, true);
  svg.tabIndex = 0;
  svg.addEventListener("keydown", e => {
    const s = box[2] * 0.15, k = { "+": () => zoom(0.7), "=": () => zoom(0.7), "-": () => zoom(1 / 0.7), ArrowLeft: () => pan(-s, 0), ArrowRight: () => pan(s, 0), ArrowUp: () => pan(0, -s), ArrowDown: () => pan(0, s) }[e.key];
    if (k) { e.preventDefault(); k(); }
  });
  new ResizeObserver(() => {
    if (wide) { shape(); box = zoomBox([box[0], box[1] + (box[3] - box[2] * aspect) / 2, box[2], box[2] * aspect], 1, box[0], box[1], bounds, ...limits()); }
    show();
  }).observe(svg);
  show();
  return { zoom, go, redraw: show, home: () => go(home) };
}

/** Roads, paths, supply lines and buildings of a district, in district coordinates. */
export const NEW_COLOUR = "#00b050";
/** fresh: per building, true when it is new at this step (outlined in NEW_COLOUR); hideOff: leave out buildings that are not needed. */
export function detail(d, upp, { selected = null, data = false, on = null, layers = null, note = null, fresh = null, hideOff = false } = {}) {
  const line = (l, cls, w) => `<polyline class="${cls}" points="${l.pts.map(p => p.join(",")).join(" ")}" stroke-width="${w * upp}"><title>${esc(l.surface)}</title></polyline>`;
  const off = 2.6 * upp;
  return (layers && !layers.has("droad") ? [] : d.roads).map(r => line(r, "road", 4)).join("") + (layers && !layers.has("path") ? [] : d.paths).map(r => line(r, "path", 1.8)).join("") +
    (layers && !layers.has("rail") ? [] : d.rails || []).map(r => `<polyline points="${r.pts.map(p => p.join(",")).join(" ")}" fill="none" stroke="#1f1d1a" stroke-width="${2.5 * upp}" stroke-dasharray="${8 * upp} ${4 * upp}"><title>railway</title></polyline>`).join("") +
    (d.supply || []).filter(s => !layers || layers.has(LAYER_OF[s.kind])).map(s => `<g transform="translate(${SUPPLY[s.kind].off * off} ${SUPPLY[s.kind].off * off})">${s.segments.map(([a, b]) =>
      `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="${SUPPLY[s.kind].colour}" stroke-width="${2 * upp}" stroke-linecap="round"><title>${SUPPLY[s.kind].label}</title></line>`).join("")}</g>`).join("") +
    d.buildings.map((b, i) => hideOff && on && !on[i] ? "" : `${fresh?.[i] ? `<rect x="${b.x - 3 * upp}" y="${b.y - 3 * upp}" width="${b.w + 6 * upp}" height="${b.h + 6 * upp}" fill="none" stroke="${NEW_COLOUR}" stroke-width="${3 * upp}"><title>new with this microdistrict</title></rect>` : ""}<rect class="bld${b.unknown_size ? " unknown" : ""}${i === selected ? " sel" : ""}" ${data ? `data-i="${i}"` : ""} x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="${b.unknown_size || (on && !on[i]) ? "#fff" : roleColour(b.role)}"
      ${b.unknown_size ? `fill-opacity="0.4"` : ""} ${on && !on[i] ? `stroke-opacity="0.5"` : ""} stroke-width="${(i === selected ? 2.5 : 1) * upp}" ${b.unknown_size || (on && !on[i]) ? `stroke-dasharray="${(b.unknown_size ? 6 : 2) * upp} ${(b.unknown_size ? 4 : 2) * upp}"` : ""}><title>${esc(b.name)}${note?.(b) ? " — " + esc(note(b)) : ""}${on && !on[i] ? " — not needed at this population" : ""}${b.unknown_size ? " — unknown size" : ""}${b.capacity ? ` — capacity ${b.capacity}` : ""}${b.residents ? ` — ${b.residents} residents` : ""}${vehicleText(b.ref) ? ` — ${esc(vehicleText(b.ref))}` : ""}</title></rect>`).join("") +
    (layers && !layers.has("signal") ? [] : signalMarks(d.signals || [], upp)) +
    (d.links || []).map(l => `<polyline points="${l.pts.map(p => p.join(",")).join(" ")}" fill="none" stroke="${LINK[l.kind].colour}" stroke-width="${3 * upp}"${LINK[l.kind].dash ? ` stroke-dasharray="${LINK[l.kind].dash.map(x => x * upp).join(" ")}"` : ""}><title>${LINK[l.kind].label}: ${esc(l.from)} – ${esc(l.to)}, ${l.m} m</title></polyline>`).join("");
}

/** Railway signals as triangles beside the track, pointing the way they let trains go: filled = normal, white = chain.
 *  sig: {pt, dir, kinds: [forward, backward?], double}; a double-track spot has one one-way signal per track (right-hand side of travel). */
export function signalMarks(list, upp, opacity = () => 1) {
  return list.map(g => g.kinds.map((k, n) => {
    if (!k) return "";
    const d = n ? [-g.dir[0], -g.dir[1]] : g.dir, r = [-d[1], d[0]], o = (g.double ? 3.5 : 2.5) * upp, a = 3 * upp;
    const c = [g.pt[0] + r[0] * o, g.pt[1] + r[1] * o];
    const pts = [[c[0] + d[0] * a * 1.3, c[1] + d[1] * a * 1.3], [c[0] - d[0] * a + r[0] * a, c[1] - d[1] * a + r[1] * a], [c[0] - d[0] * a - r[0] * a, c[1] - d[1] * a - r[1] * a]];
    return `<path d="M${pts.map(p => p.map(v => +v.toFixed(2)).join(" ")).join(" L")}Z" fill="${k === "chain" ? "#fff" : "#1f1d1a"}" stroke="#1f1d1a" stroke-width="${0.8 * upp}" opacity="${opacity(g)}"><title>${k} signal${g.tracks ? ` — ${esc(g.tracks.join(", "))}` : ""}</title></path>`;
  }).join("")).join("");
}

export const LINK = { conveyor: { colour: "#3d2e22", label: "conveyor", dash: [7, 3] }, pipe: { colour: "#8a3fa0", label: "oil pipe" }, direct: { colour: "#c2185b", label: "direct connection" } };
export const labelText = b => b.unknown_size ? `${b.name} (unknown size)` : b.name;

/** Labels for [{x, y, w, h, text, code}] in the given view. */
export function labels(items, view, upp, reserved = hudBoxes(view, upp)) {
  return placeLabels(items, view, upp, reserved).map(l => `${l.lead ? `<line x1="${l.x}" y1="${l.y}" x2="${l.lead[0]}" y2="${l.lead[1]}" stroke="#1f1d1a" stroke-width="${0.6 * upp}"/>` : ""}<text class="lab" font-size="${l.fs}" stroke-width="${2.5 * upp}" text-anchor="middle" ${l.rot ? `transform="rotate(-90 ${l.x} ${l.y})"` : ""}>${l.lines.map((t, k) =>
    `<tspan x="${l.x}" y="${l.y + (k - (l.lines.length - 1) / 2) * l.fs * LABEL_LINE + l.fs * 0.35}">${esc(t)}</tspan>`).join("")}</text>`).join("");
}

/** Screen areas taken by the scale bar and the north arrow. low: the arrow sits beside the scale bar (district plans). */
export function hudBoxes([x, y, w, h], upp, low = false) {
  return [{ x: x + 6 * upp, y: y + h - 32 * upp, w: Math.max(scaleBarLength(w * 0.25), 60 * upp) + 12 * upp, h: 28 * upp },
    low ? { x: x + w - 46 * upp, y: y + h - 32 * upp, w: 40 * upp, h: 28 * upp } : { x: x + w - 34 * upp, y: y + 6 * upp, w: 28 * upp, h: 46 * upp }];
}

/** Scale bar (bottom left) and north arrow (top right, or bottom right when low), fixed on screen. */
export function hud([x, y, w, h], upp, low = false) {
  const f = 12 * upp, bar = scaleBarLength(w * 0.25), bx = x + 12 * upp, by = y + h - 24 * upp;
  const unit = bar >= 1000 ? `${bar / 1000} km` : `${bar} m`;
  const nx = x + w - 20 * upp, ny = y + 10 * upp, lx = x + w - 16 * upp, ly = y + h - 30 * upp;
  const north = low ? `<path d="M${lx} ${ly} l${-7 * upp} ${22 * upp} h${14 * upp}z" fill="#1f1d1a"/><text x="${lx - 12 * upp}" y="${ly + 18 * upp}" text-anchor="end">N</text>`
    : `<rect x="${nx - 14 * upp}" y="${ny - 4 * upp}" width="${28 * upp}" height="${46 * upp}" fill="#fff" fill-opacity="0.85"/>
      <path d="M${nx} ${ny} l${-9 * upp} ${22 * upp} h${18 * upp}z" fill="#1f1d1a"/><text x="${nx}" y="${ny + 36 * upp}" text-anchor="middle">N</text>`;
  return `<g class="hud" font-size="${f}"><rect x="${bx - 6 * upp}" y="${by - 8 * upp}" width="${Math.max(bar, 60 * upp) + 12 * upp}" height="${28 * upp}" fill="#fff" fill-opacity="0.85"/>
    <rect x="${bx}" y="${by - 4 * upp}" width="${bar / 2}" height="${5 * upp}" fill="#1f1d1a"/><rect x="${bx + bar / 2}" y="${by - 4 * upp}" width="${bar / 2}" height="${5 * upp}" fill="#fff" stroke="#1f1d1a" stroke-width="${upp}"/>
    <text x="${bx}" y="${by + 14 * upp}">0</text><text x="${bx + Math.max(bar, 50 * upp)}" y="${by + 14 * upp}" text-anchor="end">${unit}</text>${north}</g>`;
}
