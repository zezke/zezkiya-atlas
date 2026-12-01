# Republic Atlas — project rules

A to-scale planning atlas for my Workers & Resources: Soviet Republic game,
built as a static HTML site and hosted on GitHub Pages.

## Source of truth
- Everything about the game comes from `docs/`: game settings, building data, mechanics,
  measurements, layouts. Do not add facts, numbers or rules of thumb from your own knowledge.
- If the atlas needs something `docs/` doesn't contain, don't fill the gap. Add it to
  `site/data/missing.json`, show it on the "Missing data" page, and tell me in your reply.
- Every number is stored once in `site/data/`, with `source: {file, section}` and the kind of
  source it comes from, as described in `docs/` (e.g. wiki, guide, player measurement).
- If sources in `docs/` disagree, keep both, show the conflict, and ask me which to use.
- Any value you calculate (rather than read) must show its formula and the facts it uses.

## Map conventions (my requirements)
- North is up, as on my map. The river runs as on the map (north to south). The Soviet customs
  house is Somhasca, on the south (red, Soviet) border.
- 1 SVG unit = 1 metre in every drawing. Every drawing has a scale bar and a north arrow.
- Every district and microdistrict shows its measurements, its roads and footpaths as laid
  in the game, and the capacities of its buildings (stores, hospitals, warehouses, etc.).
- Footprints, distances and ranges come from `docs/`. If one is unknown, draw it dashed,
  label it "unknown size" and list it as missing data.

## How to behave
- When I ask a question, answer it. Don't change the atlas unless I ask,
  or you find an actual error. If it is an error, call it an error.
- Don't let numbers drift between edits. Before changing a value, re-check its source.
- Before saying "done": run the tests and the screenshot check, look at the screenshots,
  and fix overlapping labels, text overflowing boxes, and lines through boxes.

## Tech
- Vanilla HTML/CSS/JS + inline SVG. No build step, no framework, no CDN dependencies.
- `site/` is the published website. `docs/` is source material only (never published).
- All maths in `site/js/calc.js` as pure functions, tested in `tests/*.test.js` with `node:test`.
- `tools/shots.mjs` (Playwright) screenshots every page at desktop and phone width
  and fails on console errors.
- Deploy: `.github/workflows/pages.yml` publishes `site/` to GitHub Pages on push to `main`.
