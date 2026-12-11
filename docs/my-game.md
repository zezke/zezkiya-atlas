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
- Size: 20 km × 20 km (game files, $WORLDSIZE).
- Orientation (decided 2026-12-01): use the real map with north up. The river runs north to south
  through the middle, so the earlier "river in the north" convention is dropped.
- The red border (west and south edges) is the Soviet side; the blue border (north and east) is
  the western side. The Soviet customs house is Somhasca, on the south border about 11–12 km
  from the west edge (decided 2026-12-01: use it instead of a new one on the west border).
- Western borders are at the north (told by me 2026-12-01); exact crossing not located yet.
- Education is simple: no schools or kindergartens, only medical and technical universities.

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
| 14 | Shop capacity (revisits decision 2) | Use Population needs: 60 visitors per 1,000 workers + 25% reserve. Replaces row 2: the 50% rule needed 72 shopping centres, 27% of the workforce. |
| 13 | Large water well (game files vs decision 9) | Use the game files: $PRODUCTION water 215 (the Water Management guide's 215 m³/day). Replaces row 9. |
| 19 | Crops per big field (Factory Guide 300 t/year vs Stats Handbook 25 t/ha per harvest) | Use the Stats Handbook (2026-12-02). Yields per resource are shown in the atlas and can be corrected there. |
| 52 | Water per person (City Calculator vs decision 1) (2026-12-10, "1. B"): use 0.015 m³ per resident a day (City Calculator). Replaces row 1. The Water Management guide's citizens per treatment plant assume its 0.01 m³, so they are rescaled × 0.01 ÷ 0.015: big water treatment 20,000, big sewage treatment 29,333, small sewage treatment 11,000. |
| 53 | Services (City Calculator vs Population needs) (2026-12-10, "Not sure, but I feel that we are covering it with the 2 pubs per microdistrict, 1 orphanage. We don't need schools/kindergartens/prisons."): keep the microdistrict's services as planned (Population needs). No schools, kindergartens or prisons. |
| 54 | Waiting at a stop (City Calculator vs Stats handbook) (2026-12-10, "Seems like 1 real life minute is correct", with two Reddit screenshots, docs/ingame/reddit-station-wait-2026-12-10.md): people wait one calendar day = 60 s at slow speed (Stats handbook). |
| 55 | People per job (City Calculator vs Population needs) (2026-12-10, "Decision 2: keep the current rule, I'll investigate this evening"): keep 3 workers per job (Evidence-based guide) and 1.5 people per worker (Population needs). B needs less housing than this rule (28,930 or 46,288 people for the plan's 5,260 industrial and utility jobs, vs 47,723 for all 10,605 jobs). Why factory sites in my save are empty is still open. |

### Pass over decisions 1–9 against the game files (2026-12-01)

- Confirmed by the game files, no change: 5 (clothing 0.015 × 80 = 1.2 from fabric 0.03 × 80 = 2.4;
  fabric 0.05 × 100 = 5 per factory, so 0.48) and 6 (food 0.12 × 170 = 20.4 from crops 0.25 × 170 = 42.5).
- Changed by the game files: 8 (row 10) and 9 (row 13).
- Not in the game files, decision stands: 1 (water per person), 2 (shops), 3 and 4 (distances from
  homes: configs only flag $POLLUTION_SMALL/MEDIUM/HIGH, with no distances) and 7 (hazardous waste
  per worker). No citizen or pollution rules are in any .ini in the install.

## Standing rule (2026-12-01)

- When the game files (`docs/game-files/`) disagree with a guide, the game files win. The guide
  value is kept and shown next to it.

## Achievements accepted as out of reach for now

- Nuclear Manufacturer (needs realistic mode).
- Soviet Republic Expert (needs hardest difficulty).

## District list approved (2026-12-01)

Approved as proposed by Claude in chat, with these additions:

- Microdistrict (repeated): homes on footpaths around a service centre (shopping centre, pub,
  cinema, indoor pool or tennis courts), plus an orphanage; no school or kindergarten
  (simple education, 2026-12-01); hospital and
  fire station at the edge; passenger stop; water and power substations; garbage stands.
- Town centre: main passenger station, university, Party headquarters, secret police.
- Customs and logistics (south, at Somhasca), water and sewage (by the river), waste (away from homes),
  industry clusters by pollution standoff, achievement add-ons (airport, heliports, cableways).
- Car shops: optional (Population needs: "Not tested"); only if personal cars are used.

## Plan changes (2026-12-02)

Asked by me in chat on 2026-12-01 ("Second town", "I don't have access to prefab buildings in the
beginning", "You're overfocussing on that achievement, relax"), and Claude's proposals answered "OK".

| # | Decision |
|---|---|
| 15 | A second town next to the heavy industry so its workers commute under 2 km. |
| 16 | Homes are brick flats (residental_brick_5, no research tied to it in the game files) until prefab flats are available. Confirmed in my build menu (2026-12-02). |
| 17 | No cableway stations or passenger heliports in the plan; Cableway Lover and Very Important Soviets are left for later. |
| 18 | Exports: refinery fuel and bitumen, iron ore and steel, by rail through Somhasca (Factory Guide profit per factory, 1960 prices). |
| 20 | Two coal power plants at 50,000, for margin (2026-12-02). |
| 21 | Map redesign (2026-12-02, "yes to both"): mines and pumpjacks on their deposits, coal mining a district of its own, districts closer to the homes, direct roads, at most four jobs per bus seat. |
| 22 | Passenger trains to the heavy industry: "despite your solid advice I want trains" (2026-12-02). Bus stops: every workplace within walking distance of one. |
| 23 | Gravel for the chemical plants is imported through Somhasca until a gravel deposit is found: "Import for now" (2026-12-03). |
| 24 | Crude oil from the oil field to the refinery by train, not by pipeline or ship: "Train it is then" (2026-12-03). A pipeline needs pipes longer than 337 m; a ship needs pipes too and the river's navigability is unknown. |
| 25 | Universities right after food in the main town: technical, then the Party headquarters (the "Soviet university", needed for research), then medical. Research order: what the plan builds first comes first (2026-12-03, "try to put the universities earlier in optimal order"). |
| 26 | All iron ore is processed in the east town and the iron exported instead of the ore (2026-12-03, "A"): less than half the tonnage, so about half the trains (58 → 14 at two microdistricts). The east town builds its steel line in chain order; the mechanical components factory comes after the 50,000 plan ("Components later"), so both towns stay at 5% unemployment or more. |
| 27 | From the second heavy-industry site on, the iron mines come after that site's steel mills (2026-12-03, "B"): the first site's spare iron feeds them, so iron trains stay at 16 instead of 35 from microdistrict 13. Every train is sized to the shortest station it calls at, and its length is listed (2026-12-03). |
| 28 | Oil, fuel and bitumen trains may stick out of the oil stations (loading factor 1, so no loss); every train stays inside stations with a loading bonus and within the building it is put together in (2026-12-03, "Yes"). |
| 29 | A long train depot in the logistics district from the start: trains are bought and put together there before the distribution offices are researched, so no train is longer than the depot (2026-12-03, "We need a long train depot I guess?"). |
| 30 | Longest train: 155 m including the locomotive (2026-12-03, "Let's keep the max train length including locomotive at 155m and try with that. I'll see in the game if it is a problem."). Stations with a loading bonus and the customs house still limit trains where they are shorter. |
| 31 | Party headquarters before the technical university (2026-12-03, "Party HQ first"): the distribution offices are not researched at the start ("when building the first residential microdistrict I won't have distribution office yet"), and their research is done at the Party HQ. Until it is done, the logistics vehicles run on lines with "wait until loaded/unloaded". |
| 32 | Signals 200 m apart (2026-12-03, "Signal spacing should be 150 or 200m, larger than our trains"): every block holds a whole train (up to 155 m). |
| 33 | Freight railway double track too (2026-12-03, "Freight trains should be double too"). In the logistics and western export yards each storage gets a siding of its own, so trains only enter the building they serve ("Do the points"). |
| 34 | Crops from the farmland to food processing by train (2026-12-04, "B"): covered trucks from the farms to a warehouse on the track, the crop train to a warehouse in food processing, covered trucks the last stretch. Crops for the fabric factory and the chemical plants go on from food processing by covered truck. |
| 35 | Railway track: concrete tied (2026-12-04, "Concrete tied (Recommended)"): 150 km/h allowed, so trains run at their own top speed. |
| 36 | Mines and processing redesigned around aggregate storages (2026-12-04, "Redesign around storages"): each mine directly connected to a large aggregate storage, conveyors to the processing plants, iron to the steel mills and through storages to the loading station, coal from the unloading station to the mills and power plants (Industry Guide setup). Every other unplanned transport goes by truck (2026-12-04, "Fix the unplanned transports"). |
| 37 | No technical services in the logistics district: no road maintenance needed (2026-12-04, "We don't need road maintenance in this scenario"; maintenance and seasons are disabled). The logistics yard throat is double track: one track in, one out (2026-12-04, "Make it a double for the throat"). |
| 38 | Imports go straight from the Somhasca customs house to their users, with no stop in the logistics warehouses (2026-12-04, "Yes" to starting each import line at customs): the customs house keeps no stock, so a truck buys as it loads. The shop trucks stop at the customs house first for goods whose plant is not built yet. |
| 39 | A long train depot on every railway network (2026-12-04): one behind the warehouse in food processing for the crop railway, one at the east end of the iron mine station for the passenger railway. Longer trains are accepted until tested in the game (2026-12-04, "Access the longer trains for now until I have an in-game test"). |
| 40 | The western export district and its railway are built with the car plant, not from the start (2026-12-04, "Yes"): the only goods sold at the western border are the new cars. |
| 41 | Stop and station capacities (2026-12-05, "Assume the game files are correct"): where the wiki disagrees with the game files (bus stop 600 vs 200; train platforms 1,500 / 600 vs 1,200 / 500), the game files are used. |
| 42 | Garbage (2026-12-05, "Go ahead with the fixes"): the technical services' big garbage trucks bring the stands' garbage to the transfer station; trucks take mixed waste on to separation and the incinerator once they are built, and hazardous waste to the hazardous waste dump, which is built from the first microdistrict. |
| 43 | Technical services for garbage (2026-12-05, "Agreed"): the largest model (79.7 × 56.9 m, 15 truck slots) in each of two waste transfer sites, one for the main town and one for the east town between its homes and the coal field, built with the first east microdistrict. Food, oil and sewage are out of range; left until workplace garbage is counted. |
| 44 | A second technical services in the main town (2026-12-05, "Main town needs a second at the right level of microdistricts"): the mid-size model (59.7 × 56.9 m, 8 truck slots), built from the main-town microdistrict at which its garbage trucks outgrow the first office's 15 slots. |
| 45 | The second farmland site gets its own track to the first and on to food processing (2026-12-05, "A"); the crop train loads at both warehouses. |
| 46 | Waste pipeline rebuilt (2026-12-07, "Fix and build this, but take research and the right number of microdistricts into account"): small garbage stands on the footpaths within the workers' 125 m walk of every building, instead of the two big stands at the bus stops; small garbage trucks in the technical services, counted with the formula + 1 spare per office (no extra truck per stop), so one office per town is enough and the second office of decision 44 is dropped; a dump with claw machine (small) in each waste transfer site instead of the transfer stations (only big trucks can use those), 500 m from homes; hazardous waste straight to a Dump (small) in waste processing, built from the first microdistrict; factory connections separation → residual dump → incinerator → ash dumps, and separation → gravel, steel and plastic recycling; aluminium scrap exported at Somhasca; Waste Processing and Disposal and Waste Separation researched before separation is used. |
| 47 | The main town's dump with claw machine goes into waste processing, next to the separation and joined to it by a factory connection, from the first microdistrict (2026-12-07, "Yes"); the main office stays on the waste transfer site (its range must reach every main-town microdistrict) and its trucks unload in waste processing. No truck line from the main town to separation. The east town keeps its own dump with claw and truck line. |
| 48 | Town supply hub (2026-12-07, "go for option B, we can use that for the distribution office"): a warehouse, a meat storage and a medium distribution office between food processing and the town, from the first microdistrict. Food, alcohol and meat go there from food processing, clothes and electronics from light industry (or from Somhasca customs until it is built), and the shop trucks start there. One of the two medium distribution offices moves from logistics to the hub. |
| 49 | Technical services where their range reaches along the roads (2026-12-07, "Change the atlas"; in-game: the range follows the roads, and food production stopped because no garbage was collected): the main town's office in the town centre, one in waste processing for the workplaces east of the town, the east town's south of its homes, and one at the east waste transfer for the coal mines. Each also has big container trucks for the industrial buildings. The main waste transfer site is dropped; the east one keeps only its dump with claw and office. |
| 50 | Iron mines where the game gives 90% (2026-12-08, "Update our pages (I had to move the iron mine to a 90% efficiency position, your position was only 60%)"): the first heavy industry site, with its passenger stations, moves so its east iron mine stands where I built mine (docs/ingame/iron-mine-2026-12-08.md). The second site takes the first site's old spot, where the game gives 60%, until a better spot is found. The east technical services moves south of the town, onto the road to the heavy industry, so its range still reaches it. |
| 51 | Waste processing after the two new waste guides (2026-12-09, "Yes"): a one-way factory connection from the hazardous waste dump into the incinerator, to burn it; general separation counted at one per 30,000 people (Waste tutorial: 30-35 thousand, lower end) instead of in proportion to the plan; plastic and steel recycling staffed for the city's garbage, at least 1 worker (Waste tutorial: often 1 is enough), gravel recycling kept at full staff because the mines' construction waste is not counted; a medium input dump joined to the dump with claw in front of the separation; the aluminium truck stays. The site widens from 420 to 500 m to fit the input dump. |
| 56 | Chemical plants at full capacity (2026-12-11, "Full capacity, we can export the leftover right?"): keep counting the chemical plants from what their users take at full staff (10 at 11 microdistricts, where the town needs about 37 % of that); the chemicals left over are exported at Somhasca (customs houses take covered goods; the Factory Guide gives the small chemical plant a profit of 405.6 roubles a day at 1960 prices). |
| 57 | More gravel processing (2026-12-11, "Build more"): gravel processing plants are counted from the gravel the cement, concrete, prefab panel and asphalt plants use at full staff, like the woodcutting posts; the chemical plants keep buying theirs at Somhasca (decision 23). Gravel recycling is not subtracted: it depends on construction waste the plan does not count (decision 51). |
| 58 | Building materials at full staff and exported (2026-12-11, "For 2 full staff, for 3 export for now, maybe we can use them later for construction"): the cement, brick, sawmill, prefab panel and asphalt plants run at full staff, as decision 57 counts the gravel plants; what the plan does not use is exported at Somhasca by truck, until construction uses it. Concrete cannot be exported: no customs house takes it (game files). |

## Site requests (2026-12-02)

- Population slider: from 1,000 to 100,000.
- Max train length 155 m including the locomotive (2026-12-03).
- No coordinates in the game without cheats; the game has a measurement tool. Show where to build each site from landmarks (2026-12-03, "I'll try option 2, there is also a measurement tool").
- Slider by microdistrict instead of per 1,000, and explain what needs building compared with one microdistrict fewer (2026-12-03).
- Map full width; show which kind of vehicle to add to each building.
- Unemployment within 5–20% at every population; industry follows the workers. In the main town food comes before secret police, and building materials come last (realistic mode is off, so they are optional).

## Somhasca (2026-12-02)

- "Somhasca has 3 tracks and power." (told to Claude in chat on 2026-12-02)
