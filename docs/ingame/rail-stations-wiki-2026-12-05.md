# Rail stations — wiki table screenshots (2026-12-05)

Transcribed from 5 screenshots of the game wiki's tables of rail stations that I pasted in chat on 2026-12-05
(screenshots: `docs/ingame/rail-stations-wiki-1.png` to `-5.png`). Footnote marks [1] and [2] are on the wiki; what
they mean is not in the screenshots. Every row: lifespan 28 years. L/U is a column of the wiki table (its meaning is
not in the screenshots). Costs are left out.

## Passenger stations (name | station length | passenger capacity | energy | wattage | access | L/U)

| Name | Station length | Passenger capacity | Energy | Wattage | Access | L/U |
|---|---|---|---|---|---|---|
| Train platform small | 40 m | 600 | 3.0 MWh | 50 kW | 2x road access, 2x footpath access | None |
| Train platform | 83 m | 1500 | 3.0 MWh | 50 kW | 2x road access, 4x footpath access | None |
| Metro station with entrance [1] | 97 m | 600 | 3.0 MWh | 50 kW | 1x road access, 4x footpath access | None |
| Metro platform without entrance [1] | 102 m | 800 | 3.0 MWh | 50 kW | 2x road access, 4x passenger tunnel | None |

## Cargo stations (name | station length | energy | wattage | access | L/U)

| Name | Station length | Energy | Wattage | Access | L/U |
|---|---|---|---|---|---|
| Cargo train station | 83 m | 3.0 MWh | 50 kW | 2x road access | None |
| Cargo train station [2] | 54 m | 3.0 MWh | 50 kW | 1x rail track, 2x road access, 2x factory connection | None |
| Cargo train station [2] | 91 m | 3.0 MWh | 50 kW | 4x rail track, 2x road access, 6x factory connection | None |
| Cargo train station [2] | 156 m | 3.0 MWh | 50 kW | 2x rail track, 2x road access, 8x factory connection | None |
| Cargo train station [2] | 180 m | 56 MWh | 939 kW | 2x rail track, 1x road access, 20x factory connection | None |
| Cargo train station [2] | 196 m | 159 MWh | 2.66 MW | 4x rail track, 2x road access, 20x factory connection | None |
| Cargo train station [2] | 208 m | 312 MWh | 5.2 MW | 6x rail track, 2x road access, 22x factory connection | None |
| Oil/fuel loading & unloading | 49 m | 57 MWh | 950 kW | 2x road access, 2x oil/fuel pipes(import), 2x oil/fuel pipes(export) | None |
| Train aggregate loading | 100 m | 78 MWh | 1305 kW | 2x road access, 3x conveyor connections | 2 |
| Train aggregate loading [2] | 32 m | 63 MWh | 1057 kW | 2x rail track, 2x road access, 5x conveyor connections | None |
| Train aggregate loading [2] | 123 m | 196 MWh | 3.27 kW | 4x rail track, 1x road access, 9x conveyor connections | None |
| Train aggregate loading [2] | 123 m | 288 MWh | 4.8 kW | 6x rail track, 1x road access, 9x conveyor connections | None |
| Train aggregate unloading | 149 m | 27 MWh | 450 kW | 2x road access, 4x conveyor connections | 2 |
| Train aggregate unloading [2] | 30 m | 14 MWh | 249 kW | 1x rail track, 1x road access, 4x conveyor connections | None |
| Train aggregate unloading [2] | 130 m | 14 MWh | 249 kW | 1x rail track, 1x road access, 4x conveyor connections | None |
| Train aggregate unloading [2] | 130 m | 27 MWh | 450 kW | 2x rail track, 1x road access, 4x conveyor connections | None |
| Railway dry bulk loading/unloading | 93 m | 151 MWh | 2.52 MW | 1x road access, 4x dry-bulk conveyor connections(import), 4x dry-bulk conveyor connections(export) | None |

## Matching game files (my reading)

- The plan's stations: Train aggregate loading 100 m (`rail_station_rumble_loading_v2`, model 99.7 m), Train aggregate
  unloading 149 m (`rail_station_rumble_unloading_v2`, 149.3 m), Cargo train station 91 m (`rail_station_cargo2`, 91 m),
  Oil/fuel loading & unloading 49 m (`rail_pumping_station`, 49.9 m): lengths agree.
- Train platform small 40 m / 600 vs `rail_station_passanger_small` 38.5 m / 500, and Train platform 83 m / 1500 vs
  `rail_station_passanger` 85.1 m / 1200 (conflict; neither is used in the plan). The plan's platform
  (`cwc/rail_station_passenger_big`, 159.9 m, 2400) is not in the screenshots.
