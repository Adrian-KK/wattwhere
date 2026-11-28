# WattWhere

WattWhere is a static portfolio demo for exploring data centre and EV charger siting across the Republic of Ireland. All code is written from scratch.

The demo ships the complete dataset in the repository: an interactive map, the scoring engine, and a verification preview that runs the same checks in Node and in the browser.

## Seven design decisions

1. Serve the demo as a static site with the complete dataset shipped in the repository.
2. Reuse the engine and grid for a second siting problem, EV charging.
3. Give visitors weight sliders and presets, with the current Top 10 alongside the default ranking.
4. Compare two tiles side by side, with the winner shown for each factor and the overall score.
5. Generate executive summaries from traceable numbers, show the three strongest and weakest factors, and label the summaries as template-generated.
6. Use a representative 600–900 tile grid for regional exploration and document its spatial limits. The current 817 cells are each about 91 km².
7. Mark data centre results as low confidence where the nearest grid infrastructure proxy is more than 20 km away.

## Data and verification

**All factor values are synthetic demo data.** The generator uses Mulberry32 with seed `20261130`. It retains grid cell centres inside a schematic Republic of Ireland outline and combines regional gradients, proxy infrastructure and seeded variation. Wind strengthens toward the west and northwest, solar GHI toward the southeast, and substation proxies cluster near Dublin and Cork. Coastal and river corridors have higher flood probabilities. EV population density rises near cities. [Synthetic data methodology](assets/data/DATASOURCE.md)

The two JSON datasets, `assets/data/tiles.json` and `assets/data/ev.json`, share one grid. Each array entry has `id`, `county` (nearest city label), `centroid`, and `polygon` in `[longitude, latitude]` order. Raw fields use the keys in the scoring metadata and appear directly on the tile. Each tile also has the default `overall`, `byFactor`, `excluded`, and `confidence` fields. Recompute from the raw fields with `scoreTile` or `rankTiles` when weights change.

Run these from the repository root with Node.js 24. No install or build step is required.

```sh
node scripts/generate-tiles.mjs
node scripts/verify.mjs
```

The verifier checks the exact Top 1 and ordered Top 10 for three data centre weight profiles, the scores of a hand-written data centre tile, and the EV winner and score. Score checks allow 0.1 points of difference. When a scoring or data change intentionally alters a result, regenerate `expected.json` in each scenario folder with `node scripts/verify.mjs --update-expected`. The command runs the same scoring module and records expected scores to one decimal place. The grid-first profile raises Energy and Connectivity weights together, since grid proximity is a sub-metric within Energy.

For the browser runner, serve this directory over HTTP and open `test-data/preview.html`. For example, run `python3 -m http.server 4173` and open `http://localhost:4173/test-data/preview.html`. The browser and Node runners use the same checks and fixture files.

## Scoring module

`assets/js/scoring.js` is a dependency-free ES module with pure functions and no DOM access. `factorSet` accepts `'datacentre'`, `'ev'`, or the corresponding entry from `FACTOR_SETS`. It defaults to `'datacentre'`.

| Export | Contract |
| --- | --- |
| `FACTOR_SETS` | Each set has `key`, `label`, `overall` display metadata, and a `factors` array. Factors expose `key`, `label`, `unit`, `weight`, `ramp`, `description`, `subMetrics` and their scoring function. Each sub-metric has a raw field `key`, a `label`, a `unit`, and either `min`, `max`, `lowerIsBetter` and `scale` or categorical `values` and a `scores` map. |
| `DEFAULT_WEIGHTS` | Weight objects keyed by factor set, then factor key. Data centre weights are Energy 25, Connectivity 25, Environment 20, Cooling 15 and Planning 15. EV weights are Traffic 30, Grid Capacity 25, Amenities 15, Land Cost 10 and Population Density 20. |
| `normaliseWeights(weights, factorSet)` | Returns known factor weights proportionally scaled to 100. Omitted, negative or non-finite values use that factor’s default. Explicit zero disables a factor. If all factor weights are zero the full default profile is used. |
| `scoreTile(tile, weights, factorSet)` | Returns `{ overall, byFactor, excluded, confidence }`. `byFactor[factorKey]` holds `{ score, subs }`, with numeric subs keyed by raw field. All scores range from 0 to 100. Confidence is `'high'` or `'low'`. |
| `rankTiles(tiles, weights, factorSet, n)` | Returns up to `n` entries `{ tile, scored, rank }`, sorted by unrounded overall score descending. Exact ties sort by tile ID ascending. Ranks are consecutive and start at 1. Excluded data centre tiles have an overall score of zero and participate in the same ordering. |
| `summarise(tile, scored)` | Returns `{ lines, strengths, limitations }`. Every substantive sentence references tile data or scores. The last line is `Template-generated summary, not a live LLM call.` Strengths and limitations each contain three `{ factor, label, score }` entries. Ties follow factor definition order. |
| `compareTiles(a, b, scoredA, scoredB)` | Accepts two tiles and their scored results from the same factor set. Returns `{ overall: { a, b, winner }, factors: [{ factor, a, b, winner }] }`. The `a` and `b` fields are scores; exact equality returns `'tie'`, otherwise the higher score wins. |

Numeric inputs are clamped before normalisation. Connectivity distances use `log1p` so the same distance change has more impact close to infrastructure. Planning uses zoning baselines of 90 for industrial, 95 for enterprise, 60 for mixed, 20 for unzoned/agricultural and 10 for residential. It then applies precedent and residential proximity adjustments, with a final residential cap of 10. Environmental caps combine at the lowest applicable score before subtracting the landslide penalty. SAC/SPA overlap and current flooding set the data centre overall score to zero. All EV tiles are eligible and receive the same `'high'` confidence label.
