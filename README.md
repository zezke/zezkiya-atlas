![People's Republic of Zezkiya — Republic Atlas](site/img/banner.jpg)

# Zezkiya Republic Atlas

A to-scale planning atlas for the **People's Republic of Zezkiya**, my republic in
*Workers & Resources: Soviet Republic*. It is a static website, hosted on GitHub Pages, that
shows which districts the republic needs to reach 50,000 citizens, what each one contains,
and where every number comes from.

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

## Status

| Phase | What | State |
|---|---|---|
| 0 | Read the guides, extract facts, list missing data | Done |
| 1 | Read the game files: buildings (size, layout, research, inputs, workers), vehicles, research; wiki page | Done |
| 2 | Design districts and microdistricts (data), placement checks, achievements page | Done |
| 3 | Build the site: overview map with population slider, district pages, sources, missing data; second round: brick homes, east town, power/water/sewage networks, bus lines, food chain, exports | Done, waiting for review |
| 4 | Tests, screenshot checks, GitHub Pages deploy | Planned |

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
  js/calc.js          all maths (tested in tests/)
tools/                scripts (kept out of docs/ and site/)
  extract.py          pulls text out of every PDF and spreadsheet in docs/
  verify_facts.py     checks every fact's quote and numbers against the extracted text
  import_factoryguide.py  imports factory recipes from FactoryGuide_v2.0.xlsx
  parse_gamefiles.py  reads docs/game-files/ into site/data/*.json
  design_districts.py designs the districts, writes site/data/districts.json and runs the placement checks
  achievements.py     writes site/data/achievements.json
  make_pages.py       writes one page per district (site/districts/<id>.html)
  shots.mjs           screenshots every page (desktop + phone), fails on console errors
tests/                node:test unit tests for site/js/calc.js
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
