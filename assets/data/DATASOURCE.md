# Synthetic demo data

**All factor values in `tiles.json` and `ev.json` are synthetic demo data. No value represents a real measurement, mapped designation, infrastructure inventory, zoning decision, or forecast.**

`scripts/generate-tiles.mjs` uses Mulberry32 with fixed seed `20261130` to produce 817 tiles per dataset. It scans a 0.145° longitude by 0.085° latitude grid from southwest to northeast and retains cell centres inside an inline 40-point outline of the Republic of Ireland. Four unclosed corners per tile use `[longitude, latitude]` order. The schematic outline can put corners across a coast or land border. A cell is approximately 9.6 km by 9.5 km under the local projection. The `county` field is the name of the nearest of 13 Republic of Ireland reference cities, based on approximate straight-line distance.

The generator uses open-dataset concepts for weather, grid infrastructure, protected land, flood hazards, terrain, cooling water, connectivity and planning, represented with smooth gradients, schematic features and seeded variation. City coordinates anchor the gradients and distances. The scoring engine uses the raw proxy values and stores the resulting default scores alongside them.

| Data centre fields | Synthetic method |
| --- | --- |
| `wind100`, `solarGhi` | Wind strengthens westward, with a northwest and coastal lift. Solar GHI increases southward and eastward. Seeded jitter adds local variation. |
| `gridDistance` | Straight-line distance to the nearest of 95 substation proxies. Placement probability decays exponentially with distance from Dublin and Cork, plus a small baseline across the grid. Scores carry low confidence at a recorded distance above 20 km. |
| `floodCurrent`, `floodFuture` | Boolean flags drawn from probabilities that rise near the schematic shoreline, rivers and lakes. Upland coastal areas get a reduced probability. Both flags use the same draw, with the future probability higher. |
| `sacSpa`, `nha`, `landslideRisk` | Protection flags are more likely near upland proxies and in the west. Landslide categories use upland proximity with seeded jitter. `nha` covers NHA and proposed NHA. |
| `meanTemp`, `waterDistance`, `rainfall` | Temperature falls northward, westward and toward uplands. Water proximity is the distance to the nearest schematic river segment or lake point. Rainfall increases in the west and near uplands. |
| `broadband`, `ixpDistance`, `motorwayDistance`, `railDistance` | Broadband rises near cities and road corridors. Distances use proxy IXP points at Dublin, Cork and Galway, plus schematic motorway and rail freight polylines. |
| `zoning`, `datacentrePrecedent`, `residentialNearby` | Urban proximity raises the chance of developed zoning. Motorway access shifts developed tiles toward industrial or enterprise use. Precedent flags use a 10 km buffer around synthetic sites. The 500 m residential flag is generated probabilistically from urban proximity and zoning. |

| EV fields | Synthetic method |
| --- | --- |
| `traffic` | 0–100 index driven by motorway access and urban proximity. |
| `gridCapacity` | 0–100 index that rises near substation proxies and cities. |
| `amenities` | 0–100 index that rises near cities and motorway corridors. |
| `landCost` | Unitless 0–100 cost index. Values increase near cities and road corridors. The scoring engine rewards lower values. |
| `populationDensity` | People/km² proxy with steep increases near cities and the largest peaks around Dublin and Cork. |

Distances use a local equirectangular approximation at 53.4° N. Both datasets use the same tile IDs, city labels, centres and corners in the same order. The factor metadata in `assets/js/scoring.js` lists units, raw input clamps, categorical score mappings and scale directions.

Landslide risk: medium subtracts 30 points from the Environment factor; high subtracts 60.
