![People's Republic of Zezkiya — Republic Atlas](site/img/banner.jpg)

# Zezkiya Republic Atlas

A to-scale planning atlas for the **People's Republic of Zezkiya**, my republic in
*Workers & Resources: Soviet Republic*. It is a static website, hosted on GitHub Pages, that
shows which districts the republic needs for 1,000 to 100,000 citizens (the plan is for 50,000),
what each one contains, and where every number comes from.

## What it does

- **Every number has a source.** All game facts come from the guides and spreadsheets in `docs/`,
  never from memory. Each fact in `site/data/facts.json` records the file, section and page it came
  from, a verbatim quote, and the kind of evidence (player test, config file, guide advice).
- **Conflicts are shown, not hidden.** When sources disagree, both values are kept and the choice
  I made is recorded in `docs/my-game.md`.
- **Gaps are listed.** Anything the plan needs that `docs/` doesn't contain goes into
  `site/data/missing.json` instead of being guessed.
- **Calculated values show their working.** Anything derived (e.g. fabric factories per clothing
  factory = 2.4 t ÷ 5 t = 0.48) carries its formula and the facts it uses.

- **One zoomable map.** Zoom from the whole 20 × 20 km map down to single labelled buildings, with
  roads, power lines, water and sewage pipes and bus lines. The population slider redraws it:
  industry grows only as far as each town has workers (unemployment 5–20%), and nothing built is lost again.
- **Correctable yields.** The overview lists the yield of every resource with its source; type over
  one to correct it (kept in your browser) and the building counts and map follow.

## What is calculated, not read

| Value | How | Where |
|---|---|---|
| Building counts, jobs, unemployment per town | scaled from the plan; jobs × 3 workers; population ÷ 1.5 | `calc.js` `scalePlan`, `balanceJobs` |
| Food, crops, fields | consumption per 1,000 workers × game-file recipes; 25 t/ha × 4.81 ha ÷ 53 days (best case) | `calc.js` `foodChain`, `fieldYield` |
| Output per building per day | config rate per worker × workers | `calc.js` `buildingYield` |
| Service capacity, water use | `$CITIZEN_ABLE_SERVE` × workers; residents × 0.045 + staff × 0.02 | `calc.js` |
| Buses per line | 3600 × circuit km ÷ (speed × interval) | `calc.js` `lineVehicles` |
| Plastic for Nature Lover, days to target | workers × waste × share recovered | `calc.js` |
| District layouts, positions, substations, routes, placement checks | designed and checked by a script | `tools/design_districts.py` |

The design script does its own geometry and sizing in Python; tests compare its results with
`calc.js` (plan totals, crops, fields, pumpjacks). Read from a source, not calculated: building sizes,
workers, recipes, vehicle data and research (game files), and the rules in `facts.json` (guides, my readings).

## Status

| Phase | What | State |
|---|---|---|
| 0 | Read the guides, extract facts, list missing data | Done |
| 1 | Read the game files: buildings (size, layout, research, inputs, workers), vehicles, research; wiki page | Done |
| 2 | Design districts and microdistricts (data), placement checks, achievements page | Done |
| 3 | Build the site: zoomable overview map with population slider, district pages, sources, missing data, yields, vehicles per building | Done |
| 4 | Tests, screenshot checks, GitHub Pages deploy, README | Done |

Building sizes, workers, inputs, research and vehicle stats come from the game's config files
(copied into `docs/game-files/`, not committed) and are shown on the wiki page (`site/wiki.html`).

## Layout

```
docs/                 source material (never published)
  my-game.md          my settings, goals, map, DLC and decisions on conflicting sources
  *.pdf, *.xlsx       Steam community guides and spreadsheets (not committed, see below)
site/                 the published website
  data/facts.json     every fact, with source, quote and page; plus resolved conflicts
  data/missing.json   open data gaps, ranked by importance
  data/buildings.json, layouts.json, vehicles.json, research.json   read from the game files
  wiki.html           buildings, vehicles and research, with a plan of every building
  achievements.html   the 20 achievements: allowed or not, what they need, conflicts
  data/districts.json, achievements.json   the district design and achievement analysis
  data/vehicle_roles.json   which vehicles each building type keeps
  js/calc.js          all maths done on the site (tested in tests/)
  js/plandraw.js      zoom, building detail, labels, scale bar; js/vehicles.js  vehicles per building
tools/                scripts (kept out of docs/ and site/)
  extract.py          pulls text out of every PDF and spreadsheet in docs/
  verify_facts.py     checks every fact's quote and numbers against the extracted text
  import_factoryguide.py  imports factory recipes from FactoryGuide_v2.0.xlsx
  parse_gamefiles.py  reads docs/game-files/ into site/data/*.json
  design_districts.py designs the districts, writes site/data/districts.json and runs the placement checks
  achievements.py     writes site/data/achievements.json
  make_pages.py       writes one page per district (site/districts/<id>.html)
  shots.mjs           full-page screenshots (desktop + phone); fails on console errors and pages wider than the screen
tests/                node:test unit tests for site/js/calc.js, using values from facts.json and the game files
assets/               full-size originals (not published)
  banner-full.jpg     banner at 3584 × 1184 px; site/img/banner.jpg is the 1800 px web copy
achievements.md       the game's 20 achievements (from Steam)
CLAUDE.md             project rules
```

## Updating the data

One-time setup:

```sh
python3 -m venv tools/.venv
tools/.venv/bin/pip install pypdf openpyxl pymupdf
```

After adding or changing a file in `docs/`:

```sh
tools/.venv/bin/python tools/extract.py               # re-extract text into tools/out/
tools/.venv/bin/python tools/import_factoryguide.py   # only if the factory sheet changed
tools/.venv/bin/python tools/verify_facts.py --fix    # record page numbers
tools/.venv/bin/python tools/verify_facts.py          # must report 0 problems
tools/.venv/bin/python tools/parse_gamefiles.py       # after copying new game files
tools/.venv/bin/python tools/design_districts.py      # districts + placement checks
tools/.venv/bin/python tools/achievements.py
tools/.venv/bin/python tools/make_pages.py           # after adding or renaming a district
npm install && npx playwright install chromium        # once
npm test && npm run shots                             # unit tests, then screenshots in tools/out/shots/
```

To add a fact, add an entry to `site/data/facts.json` with a `source` and a verbatim `quote`
(or a list of quotes) that contains every number in its `value`, then run the verifier.
Before changing a value, re-check its source.

## Viewing the site locally

The site is live at <https://zezke.github.io/zezkiya-atlas/>. Locally, open it with any static file server, e.g.:

```sh
python3 -m http.server -d site 8000
```

and browse to <http://localhost:8000>. No build step, no external libraries.

## Sources

The atlas is built on Steam community guides by Silent_Shadow, John Moridin, BareJag, terectec,
Pav, Araxiel, MTandi, DocMartn & PhilippErbauer, and Hooded Horse. The PDFs and spreadsheets are
their work and are not redistributed in this repository; `site/data/facts.json` lists each one
with its author and dates.
