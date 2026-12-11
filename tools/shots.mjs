// Screenshot every page at desktop and phone width; fail on console errors or failed requests.
// Usage: npm run shots   (writes tools/out/shots/*.png)
import { chromium } from "playwright";
import { createServer } from "node:http";
import { readFile, mkdir, readdir } from "node:fs/promises";
import { extname, join, normalize } from "node:path";

const SITE = new URL("../site/", import.meta.url).pathname;
const OUT = new URL("./out/shots/", import.meta.url).pathname;
const TYPES = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".json": "application/json", ".jpg": "image/jpeg", ".png": "image/png", ".svg": "image/svg+xml" };
const server = createServer(async (req, res) => {
  const p = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^\/+/, "");
  try { res.writeHead(200, { "content-type": TYPES[extname(p)] || "application/octet-stream" }); res.end(await readFile(join(SITE, p || "index.html"))); }
  catch { res.writeHead(404); res.end("not found"); }
}).listen(0);
const base = `http://127.0.0.1:${server.address().port}/`;
await mkdir(OUT, { recursive: true });

const pages = [...(await readdir(SITE)).filter(f => f.endsWith(".html")),
  ...(await readdir(SITE + "districts")).filter(f => f.endsWith(".html")).map(f => "districts/" + f)];
// Extra states worth checking: [page, name, action]
const states = {
  "wiki.html": [
    ["buildings-open", async p => { await p.fill("#tab-buildings [name=q]", "livestock"); await p.click("#tab-buildings tr.row"); await p.waitForSelector("#tab-buildings .plan svg"); await p.locator("#tab-buildings tr.detail").screenshot({ path: `${OUT}wiki-plan-${p.viewportSize().width}.png` }); }],
    ["vehicles", async p => { await p.click(".tabs [data-tab=vehicles]"); }],
    ["research", async p => { await p.click(".tabs [data-tab=research]"); }],
  ],
  "index.html": [
    ["tick", async p => { await p.check("#build input[data-k] >> nth=0"); }],
    ["step-up", async p => { await p.click('[data-go="1"]'); }],
    ["step-7", async p => { for (let i = 0; i < 5; i++) await p.click('[data-go="1"]'); }],
  ],
  "production.html": [
    ["yields", async p => { await p.click('details.sec:has(#yields) > summary'); await p.fill('[data-y="oil_mine:oil"]', "5"); await p.locator('[data-y="oil_mine:oil"]').blur(); await p.locator("#yields").screenshot({ path: `${OUT}yields-${p.viewportSize().width}.png` }); await p.click("#yreset"); }],
    ["step-11", async p => { for (let i = 0; i < 10; i++) await p.click('[data-go="1"]'); }],
    ["open", async p => { await p.evaluate(() => document.querySelectorAll("details").forEach(d => { d.open = true; })); }],
  ],
  "map.html": [
    ["zoom-md", async p => { await p.selectOption("#goto", "microdistrict"); }],
    ["zoom-close", async p => { for (let i = 0; i < 3; i++) await p.click('#map [data-zoom="in"]'); }],
    ["zoom-heavy", async p => { await p.selectOption("#goto", "heavy"); }],
    ["wheel", async p => { const b = await p.locator("#mapsvg").boundingBox(); await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2); const v0 = await p.getAttribute("#mapsvg", "viewBox"); for (let i = 0; i < 8; i++) await p.mouse.wheel(0, -100); await p.mouse.down(); await p.mouse.move(b.x + b.width / 2 + 80, b.y + b.height / 2 + 40, { steps: 4 }); await p.mouse.up(); if (await p.getAttribute("#mapsvg", "viewBox") === v0) throw new Error("wheel and drag did not move the map"); }],
    ["hide-new", async p => { await p.click("details.maplegend > summary"); await p.check('[data-view="hide"]'); await p.fill("#pop", "12"); await p.dispatchEvent("#pop", "input"); await p.locator("#map").screenshot({ path: `${OUT}hide-new-${p.viewportSize().width}.png` }); await p.uncheck('[data-view="hide"]'); }],
    ["100k", async p => { await p.fill("#pop", "22"); await p.dispatchEvent("#pop", "input"); }],
    ["25k", async p => { await p.fill("#pop", "6"); await p.dispatchEvent("#pop", "input"); }],
    ["full", async p => { await p.evaluate(() => document.querySelectorAll("details.sec").forEach(d => { d.open = true; })); await p.setViewportSize({ width: p.viewportSize().width, height: 5200 }); }],
  ],
  "districts/microdistrict.html": [
    ["hover", async p => { await p.hover("rect.bld >> nth=5"); }],
    ["ranges", async p => { await p.check("#ranges"); }],
    ["full", async p => { await p.setViewportSize({ width: p.viewportSize().width, height: 4200 }); }],
  ],
  "districts/logistics.html": [["full", async p => { await p.setViewportSize({ width: p.viewportSize().width, height: 3000 }); }]],
  "districts/heavy.html": [
    ["ranges", async p => { await p.check("#ranges"); }],
  ],
  "achievements.html": [
    ["conflicts", async p => { await p.click("#a-SovietParadise details.conf > summary"); }],
  ],
};
const sizes = { desktop: { width: 1366, height: 900 }, phone: { width: 390, height: 844 } };
const browser = await chromium.launch();
let errors = 0;
for (const page of pages) for (const [sz, viewport] of Object.entries(sizes)) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  p.on("console", m => { if (m.type() === "error") { errors++; console.error(`[${page} ${sz}] console: ${m.text()}`); } });
  p.on("pageerror", e => { errors++; console.error(`[${page} ${sz}] pageerror: ${e.message}`); });
  p.on("requestfailed", r => { errors++; console.error(`[${page} ${sz}] request failed: ${r.url()}`); });
  p.on("response", r => { if (r.status() >= 400) { errors++; console.error(`[${page} ${sz}] HTTP ${r.status()}: ${r.url()}`); } });
  await p.goto(base + page, { waitUntil: "networkidle" });
  const stem = page.replace(/\.html$/, "").replace("/", "-");
  await p.waitForTimeout(150);
  const wide = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  if (wide > 1) { errors++; console.error(`[${page} ${sz}] page is ${wide} px wider than the screen`); }
  const tall = await p.evaluate(() => document.documentElement.scrollHeight);
  await p.screenshot({ path: `${OUT}${stem}-${sz}.png`, fullPage: tall <= 9000, ...(tall > 9000 ? { clip: { x: 0, y: 0, width: viewport.width, height: 3000 }, fullPage: true } : {}) });
  for (const [name, act] of states[page] || []) {
    await act(p); await p.waitForTimeout(200);
    await p.screenshot({ path: `${OUT}${stem}-${name}-${sz}.png` });
  }
  await ctx.close();
}
await browser.close(); server.close();
console.log(errors ? `${errors} error(s)` : "no console errors", "— screenshots in", OUT);
process.exit(errors ? 1 : 0);
