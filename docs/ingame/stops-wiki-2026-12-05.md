# Bus stops and platforms — wiki table screenshots (2026-12-05)

Transcribed from 2 screenshots of the game wiki's table of road passenger stops that I pasted in chat on
2026-12-05 (screenshots: `docs/ingame/stops-wiki-1.png`, `docs/ingame/stops-wiki-2.png`). Footnote marks [2] and [3]
are on the wiki; what they mean is not in the screenshots. Every row: lifespan 28, energy 3.0 MWh, wattage 50 kW,
except the free bus stop (0 MWh, 0 kW, no lifespan). L/U is a column of the wiki table (its meaning is not in the
screenshots).

## Table (name | passenger capacity | access | L/U | notes)

| Name | Passenger capacity | Access | L/U | Notes |
|---|---|---|---|---|
| Bus stop | 600 | 2x road access, 4x footpath access | 2 | |
| Trolleybus stop | 200 | 2x road access, 4x footpath access | 2 | |
| Bus stop [2] | 100 | 2x road access, 4x footpath access | 2 | Free. Only a limited number of 15 free bus stops can be build. |
| Tram stop (large) [2] | 250 | 2x road access, footpath access | 2 | |
| Tram stop (small) [2] | 150 | 2x road access, footpath access | 2 | |
| Bus platform | 500 | 1x road access, 6x footpath access | 2 | |
| Bus platform small | 230 | 2x road access, 2x footpath access | None | |
| Bus platform [3] | 400 | 2x road access, 4x footpath access | 2 | |
| Bus platform [3] | 600 | 2x road access, 5x footpath access | 3 | |
| Bus platform [3] | 800 | 2x road access, 6x footpath access | 4 | |
| Bus platform [3] | 2000 | 1x road access, 8x footpath access | 6 | |

## Matching game files (my reading, by capacity and footpath accesses)

- Bus stop: `busstop.ini`, which says 200, not 600 (conflict).
- Trolleybus stop: `busstop_t.ini` 200. Free bus stop: `muddy_busstop.ini` 100.
- Bus platform 500: `road_busstation_v2.ini` (6 footpath connections). Bus platform small 230: `road_busstation_small.ini`.
- Bus platforms 400 / 600 / 800 / 2000: `cwc/buildings/BusStation1`, `BusStation2`, `BusStation3`, `BusStationLarge`.
- Tram stops: the game files give tram_stop_big 400 and tram_stop_small 250 (the wiki 250 and 150); not used in the plan.
