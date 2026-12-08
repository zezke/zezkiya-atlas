import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fitBox, zoomBox, wrapText, placeLabels, dropOverlaps } from "../site/js/calc.js";
const boxesHitT = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const D = JSON.parse(readFileSync(new URL("../site/data/districts.json", import.meta.url)));
test("fitBox keeps the centre and the aspect", () => assert.deepEqual(fitBox([0, 0, 100, 50], 1), [0, -25, 100, 100]));
test("zoomBox: point under the cursor stays, limits and bounds hold", () => {
  assert.deepEqual(zoomBox([0, 0, 100, 100], 0.5, 50, 50, [0, 0, 100, 100], 1, 100), [25, 25, 50, 50]);
  assert.deepEqual(zoomBox([0, 0, 100, 100], 2, 50, 50, [0, 0, 100, 100], 1, 100), [0, 0, 100, 100]);
  assert.deepEqual(zoomBox([90, 0, 50, 50], 1, 0, 0, [0, 0, 100, 100], 1, 100), [50, 0, 50, 50]);
});
test("wrapText: wraps, and refuses what does not fit", () => {
  assert.deepEqual(wrapText("Flats - brick", 60, 100, 10), ["Flats -", "brick"]);
  assert.deepEqual(wrapText("Flats - brick", 35, 100, 10), ["Flats", "brick"]);
  assert.equal(wrapText("Substation", 20, 100, 10), null);
});
test("labels never touch each other or a reserved box; dropOverlaps keeps the first", () => {
  const box = { x: 0, y: 0, w: 100, h: 100 };
  assert.equal(placeLabels([{ ...box, text: "Pub" }], [0, 0, 100, 100], 1, [{ x: 40, y: 40, w: 20, h: 20 }]).length, 0);
  // a built building over a planned one (my game on the map): the two labels do not land on each other
  const two = placeLabels([{ ...box, text: "Iron mine" }, { ...box, text: "Luhasyzk Iron mine" }], [-100, -100, 300, 300], 1);
  const at = l => ({ x: l.x - 30, y: l.y - 8, w: 60, h: 16 });
  assert.ok(two.length < 2 || !(Math.abs(two[0].x - two[1].x) < 1 && Math.abs(two[0].y - two[1].y) < 1) && two.every((l, k) => two.every((m, j) => j === k || l.lead || m.lead || !boxesHitT(at(l), at(m)))));
  assert.deepEqual(dropOverlaps([{ id: 1, box }, { id: 2, box }, { id: 3, box: { x: 200, y: 0, w: 5, h: 5 } }]).map(e => e.id), [1, 3]);
});
for (const d of D.districts) test(`every building of ${d.id} gets its full name at the closest zoom, on a desktop and a phone`, () => {
  const upp = 0.05, items = d.buildings.map(b => ({ x: b.x, y: b.y, w: b.w, h: b.h, text: b.name }));
  const missing = [];
  for (const px of [700, 350]) items.forEach((b, i) => {
    const s = px * upp, view = [b.x + b.w / 2 - s / 2, b.y + b.h / 2 - s / 2, s, s];
    if (!placeLabels(items, view, upp).some(l => l.i === i)) missing.push(`${b.text} (${px} px)`);
  });
  assert.deepEqual(missing, []);
});
for (const d of D.districts) test(`every building of ${d.id} has a name or number on the desktop plan`, () => {
  const [W, H] = d.size, pad = Math.max(W, H) * 0.04 + 10, view = [-pad, -pad, W + 2 * pad, H + 2 * pad + Math.max(W, H) * 0.07 + 15];
  const upp = Math.max(view[2] / 900, view[3] / 900), codes = [...new Set(d.buildings.map(b => b.ref || b.name))];
  const items = d.buildings.map(b => ({ x: b.x, y: b.y, w: b.w, h: b.h, text: b.name, code: String(codes.indexOf(b.ref || b.name) + 1) }));
  const got = new Set(placeLabels(items, view, upp).map(l => l.i));
  assert.deepEqual(items.filter((_, i) => !got.has(i)).map(b => b.text), []);
});
