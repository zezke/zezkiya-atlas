# My game: settings, goals, map, DLC

Source: told to Claude by me in chat on 2026-12-01.

## Republic

- Name: People's Republic of Zezkiya

## Game settings

| Setting | Value |
|---|---|
| Money amount | Easy |
| Realistic mode | Disabled |
| Unsatisfied citizens' reaction | Small |
| Energy management | Buildings only |
| Water management | Enabled |
| Waste management | Enabled |
| Maintenance | Disabled |
| Seasons | Disabled |
| Building fires | Normal |
| Global events | Disabled |
| Pollution | Enabled |
| Education simulation | Simple |
| Crime & justice | Disabled |
| Researches | Enabled |
| Night/Day cycle | Static sun |
| Vehicles availability | Lock start according to year |
| Year of start | 1970 |
| Traffic simulation | Simple |

Starting population: left to Claude. Choice: the smallest option the game offers. The atlas plans the 50,000 end state and its build order starts from an empty map, so this setting changes no number in the atlas. (docs/ does not list the option values.)

## Game version

- Steam build ID: 26898154 (told to Claude in chat on 2026-12-01).
- Game files: copied from my install into `docs/game-files/` (not committed).

## Goals

- Target population: 50,000 (the Soviet Paradise achievement).

## Map

- Map: Flatland with hills.
- My convention: river in the north, Soviet customs house on the west.

## DLC

- Base game only for now. May buy the Space Program DLC later.

## Decisions on conflicting sources (2026-12-01)

| # | Conflict | Decision |
|---|---|---|
| 1 | Water per person | Use 1 m³ per 100 citizens per day (Water Management guide) |
| 2 | Shop capacity | Use the Evidence-based value: 50% of the population within walking distance |
| 3 | Incinerator distance from homes | Use the largest value: 1,800 m |
| 4 | Hazardous waste dump distance from homes | Use the largest value: 1.5 km |
| 5 | Fabric factories per clothing factory | Use FactoryGuide_v2.0.xlsx |
| 6 | Food factory recipe | Use the most exact one: 42.5 t crops → 20.4 t food |
| 7 | Hazardous waste, 30,000-worker table | Use B: 350 kg/day per 30,000 workers |
| 8 | Coal mine output | Use FactoryGuide_v2.0.xlsx (220 workers × 4.3 t/worker × deposit quality) |
| 9 | Large water well output | Use FactoryGuide_v2.0.xlsx: 205 m³/day |
| 10 | Coal mine rate (game files vs FactoryGuide) | Use the game files: 4.2 t per worker × 220 workers = 924 t/day at full staff. Replaces row 8. |
| 11 | Woodcutting post (game files vs FactoryGuide) | Use the game files: 10 workers × 6.25 wood per worker = 62.5/day |
| 12 | Bauxite mine (game files vs FactoryGuide) | Use the game files: 45 workers × 0.5 per worker = 22.5/day |

## Standing rule (2026-12-01)

- When the game files (`docs/game-files/`) disagree with a guide, the game files win. The guide
  value is kept and shown next to it.

## Achievements accepted as out of reach for now

- Nuclear Manufacturer (needs realistic mode).
- Soviet Republic Expert (needs hardest difficulty).
