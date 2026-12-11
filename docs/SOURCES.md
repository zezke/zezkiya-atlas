# Sources

The atlas is built from these files. The PDFs, spreadsheets and saved web pages are other people's work and are
**not committed** to this repository (see `.gitignore`); keep your own copies in `docs/` and run
`tools/extract.py`. All guides are Steam Community guides for *Workers & Resources: Soviet Republic*,
printed to PDF on 2026-12-01. Search the game's Steam Community guide section for the title.

| File in docs/ | Title | Author | Posted | Updated |
|---|---|---|---|---|
| Stats and Figures Handbook.pdf | Stats and Figures Handbook | Silent_Shadow | 2024-01-27 | 2026-11-30 |
| Ultimate Water Management Guide.pdf | Ultimate Water Management Guide | Silent_Shadow | 2024-01-12 | 2026-10-02 |
| Ultimate Electrical Guide.pdf | Ultimate Electrical Guide | Silent_Shadow | 2022-07-05 | 2026-07-12 |
| Ultimate Train Guide.pdf | Ultimate Train Guide | Silent_Shadow | 2023-04-27 | 2026-12-01 |
| Guide to Personal Cars.pdf | Guide to Personal Cars | Silent_Shadow | 2022-08-22 | 2026-10-14 |
| Population needs.pdf | Population needs | BareJag | 2024-02-18 | |
| Evidence-based guidelines for Success_ a systematic review of available literature.pdf | Evidence-based guidelines for Success: a systematic review of available literature | terectec | 2024-06-23 | 2024-07-07 |
| Simple Series - City Design Guide.pdf | Simple Series - City Design Guide | John Moridin | 2022-11-27 | 2023-12-27 |
| Simple Series - Distribution Offices Guide.pdf | Simple Series - Distribution Offices Guide | John Moridin | 2022-12-14 | 2023-01-29 |
| Simple Series - Industry Guide.pdf | Simple Series - Industry Guide | John Moridin | 2022-12-30 | 2023-12-26 |
| Simple Series - Waste Management Guide.pdf | Simple Series - Waste Management Guide | John Moridin | 2024-01-01 | 2025-03-21 |
| Industrial Waste Deep-Dive or How I Learned to Love the Float.pdf | Industrial Waste Deep-Dive or How I Learned to Love the Float | Pav | 2024-11-16 | |
| The Ultimate Complex Traffic Guide.pdf | The Ultimate Complex Traffic Guide | Araxiel | 2022-05-25 | 2022-06-15 |
| Guide __ Workers & Resources_ Soviet Republic Beginner's Guide.pdf | Workers & Resources: Soviet Republic Beginner's Guide | Antony (Hooded Horse) | 2024-06-20 | |
| Factory Profitability Guide.pdf | Factory Profitability Guide | DocMartn & PhilippErbauer | 2023-07-11 | 2024-10-20 |
| FactoryGuide_v2.0.xlsx | Factory Guide v2.0 (spreadsheet for the guide above) | DocMartn & PhilippErbauer | | |
| Farm calculator for dummies.pdf | Farm calculator for dummies | MTandi | 2020-06-14 | 2020-07-11 |
| Farm setup calculator.xlsx | Farm setup calculator (spreadsheet for the guide above) | MTandi | | |
| Wiki - Waste management.pdf | Waste management (Workers & Resources: Soviet Republic Wiki, Fandom; page "Game Mechanics", patch 0.8.9), printed 2026-12-07 | wiki contributors | | |
| Waste tutorial - EVERYTHING about the waste.pdf | Waste tutorial - EVERYTHING about the waste (printed 2026-12-09) | Sirius Czech | | |
| Waste Management Guide for Workers & Resources- Realistic Mode.pdf | Waste Management Guide for Workers & Resources: Realistic Mode (printed 2026-12-09) | Leftaf | | |
| wr-city-calculator.html | City Calculator v1.1 — W&R: Soviet Republic (web calculator, github.com/HvorostenkoNV/wr-city-calculator, commit 7fc078f; saved 2026-12-10). Player-measured coefficients ("empirical, gathered through gameplay"); the facts are its default values | HvorostenkoNV | | 2026-10-25 |

My save game (not committed, large): `docs/game-save/26066 - Zezkiya.zip`, saved 2026-12-07. `tools/parse_save.py` reads
the terrain heightmap and the place names from it into `site/data/terrain.png` and `terrain.json` (published), and my
buildings into `tools/out/save.json` (not published, 2026-12-10). The save format is not documented: the reading is mine
and is described in the script.

Committed sources written by me: `docs/my-game.md` (settings, goals, decisions) and
`achievements.md` (Steam achievement list).

## Game files

`docs/game-files/` holds files copied from my game install (Steam build 26898154), with the
install's folder structure. They are not committed; only the values taken from them are
(`site/data/buildings.json`, `layouts.json`, `vehicles.json`, `research.json`).
`tools/parse_gamefiles.py` reads them.

| Path under docs/game-files/ | What it holds |
|---|---|
| media_soviet/sovietEnglish.btf | English string table: names and descriptions by numeric id |
| media_soviet/buildings_types/*.ini, *.bbox | Building configs and model part boxes |
| media_soviet/cwc/buildings/*/building.ini, building.bbox | Buildings in the game's cwc folder |
| media_soviet/{vehicles,trains,airplanes,ships,helicopters,cabins,containers}/*/script.ini, bbox.bin | Vehicle configs and boxes |
| media_soviet/cwc/vehicles/*/script.ini, bbox.bin | Vehicles in the cwc folder |
| media_soviet/research/research.ini | Research tree |

To refresh after a game update: copy the same files again (on Mac: `rsync` with the include list in
`tools/parse_gamefiles.py`'s docstring), then run the parser.
