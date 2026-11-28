const linear = (key, label, unit, min, max, lowerIsBetter = false) => ({
  key, label, unit, min, max, lowerIsBetter, scale: 'linear',
});

const logDistance = (key, label, max) => ({
  ...linear(key, label, 'km', 0, max, true),
  scale: 'log1p',
});

const categorical = (key, label, values, scores) => ({
  key, label, unit: '', values, scores,
});

const constraint = (key, label, restrictedScore) =>
  categorical(key, label, [false, true], { false: 100, true: restrictedScore });

// The min/max fields below are the raw-input clamp table. For categories,
// scores maps the allowed raw values to scores directly.
export const FACTOR_SETS = {
  datacentre: {
    key: 'datacentre',
    label: 'Data Centres',
    overall: { key: 'overall', label: 'Overall', unit: 'score', ramp: 'green' },
    factors: [
      {
        key: 'energy', label: 'Energy', unit: 'score', weight: 25, ramp: 'yellow-red',
        description: '35% wind speed, 30% solar GHI, 35% grid proximity.',
        subMetrics: [
          linear('wind100', 'Wind speed at 100 m', 'm/s', 5, 12.5),
          linear('solarGhi', 'Solar GHI', 'kWh/m²/day', 2.1, 3.4),
          linear('gridDistance', 'Grid proximity', 'km', 0, 60, true),
        ],
        score: ({ wind100, solarGhi, gridDistance }) =>
          0.35 * wind100 + 0.30 * solarGhi + 0.35 * gridDistance,
      },
      {
        key: 'environment', label: 'Environment', unit: 'score', weight: 20, ramp: 'blue-orange',
        description: 'SAC/SPA or current flood sets the score to zero. NHA/pNHA and future flood cap it at 20 and 40. Medium landslide risk subtracts 30; high risk subtracts 60.',
        subMetrics: [
          constraint('sacSpa', 'SAC/SPA overlap', 0),
          constraint('nha', 'NHA/pNHA overlap', 20),
          constraint('floodCurrent', 'Current flood zone', 0),
          constraint('floodFuture', 'Future flood zone', 40),
          categorical('landslideRisk', 'Landslide risk', ['low', 'medium', 'high'], {
            low: 100, medium: 70, high: 40,
          }),
        ],
        score: ({ sacSpa, nha, floodCurrent, floodFuture, landslideRisk }) =>
          Math.min(sacSpa, nha, floodCurrent, floodFuture) - (100 - landslideRisk),
      },
      {
        key: 'cooling', label: 'Cooling', unit: 'score', weight: 15, ramp: 'blue',
        description: '40% mean temperature, 35% water proximity, 25% annual rainfall.',
        subMetrics: [
          linear('meanTemp', 'Mean temperature', '°C', 7, 12.5, true),
          linear('waterDistance', 'Water proximity', 'km', 0, 35, true),
          linear('rainfall', 'Annual rainfall', 'mm', 700, 2300),
        ],
        score: ({ meanTemp, waterDistance, rainfall }) =>
          0.40 * meanTemp + 0.35 * waterDistance + 0.25 * rainfall,
      },
      {
        key: 'connectivity', label: 'Connectivity', unit: 'score', weight: 25, ramp: 'purple',
        description: '35% broadband, 30% IXP distance, 20% motorway distance, 15% rail freight distance. Distance scores use log1p.',
        subMetrics: [
          linear('broadband', 'Broadband coverage', '%', 0, 100),
          logDistance('ixpDistance', 'IXP distance', 300),
          logDistance('motorwayDistance', 'Motorway distance', 120),
          logDistance('railDistance', 'Rail freight distance', 160),
        ],
        score: ({ broadband, ixpDistance, motorwayDistance, railDistance }) =>
          0.35 * broadband + 0.30 * ixpDistance + 0.20 * motorwayDistance + 0.15 * railDistance,
      },
      {
        key: 'planning', label: 'Planning', unit: 'score', weight: 15, ramp: 'orange',
        description: 'A zoning baseline, plus 10 for a data centre precedent within 10 km and minus 20 for residential zoning within 500 m. Residential zoning caps the score at 10.',
        subMetrics: [
          categorical('zoning', 'Planning zoning', [
            'industrial', 'enterprise', 'mixed', 'unzoned-agricultural', 'residential',
          ], { industrial: 90, enterprise: 95, mixed: 60, 'unzoned-agricultural': 20, residential: 10 }),
          categorical('datacentrePrecedent', 'Data centre precedent within 10 km', [false, true], {
            false: 0, true: 100,
          }),
          constraint('residentialNearby', 'Residential zoning within 500 m', 0),
        ],
        score: ({ zoning, datacentrePrecedent, residentialNearby }, tile) => {
          const adjusted = zoning + 0.10 * datacentrePrecedent - 0.20 * (100 - residentialNearby);
          return Math.min(tile.zoning === 'residential' ? 10 : 100, adjusted);
        },
      },
    ],
  },
  ev: {
    key: 'ev',
    label: 'EV Charging',
    overall: { key: 'overall', label: 'Overall', unit: 'score', ramp: 'green' },
    factors: [
      {
        key: 'traffic', label: 'Traffic', unit: 'score', weight: 30, ramp: 'yellow-red',
        description: 'Higher traffic proxy scores higher.',
        subMetrics: [linear('traffic', 'Traffic proxy', 'index', 0, 100)],
        score: ({ traffic }) => traffic,
      },
      {
        key: 'gridCapacity', label: 'Grid capacity', unit: 'score', weight: 25, ramp: 'purple',
        description: 'Higher grid capacity proxy scores higher.',
        subMetrics: [linear('gridCapacity', 'Grid capacity', 'index', 0, 100)],
        score: ({ gridCapacity }) => gridCapacity,
      },
      {
        key: 'amenities', label: 'Amenities', unit: 'score', weight: 15, ramp: 'blue',
        description: 'Higher amenities proxy scores higher.',
        subMetrics: [linear('amenities', 'Amenities', 'index', 0, 100)],
        score: ({ amenities }) => amenities,
      },
      {
        key: 'landCost', label: 'Land cost', unit: 'score', weight: 10, ramp: 'orange',
        description: 'Lower land cost index scores higher.',
        subMetrics: [linear('landCost', 'Land cost', 'index', 0, 100, true)],
        score: ({ landCost }) => landCost,
      },
      {
        key: 'populationDensity', label: 'Population density', unit: 'score', weight: 20, ramp: 'green',
        description: 'Higher population density scores higher up to the clamp.',
        subMetrics: [linear('populationDensity', 'Population density', 'people/km²', 0, 4000)],
        score: ({ populationDensity }) => populationDensity,
      },
    ],
  },
};

export const DEFAULT_WEIGHTS = Object.fromEntries(
  Object.values(FACTOR_SETS).map(({ key, factors }) => [
    key, Object.fromEntries(factors.map(factor => [factor.key, factor.weight])),
  ]),
);

const clamp = (value, min = 0, max = 100) => Math.min(max, Math.max(min, value));

function getFactorSet(factorSet) {
  const key = typeof factorSet === 'string' ? factorSet : factorSet?.key;
  if (!Object.hasOwn(FACTOR_SETS, key)) throw new RangeError(`Unknown factor set: ${key}`);
  return FACTOR_SETS[key];
}

export function normaliseWeights(weights, factorSet = 'datacentre') {
  const defaults = DEFAULT_WEIGHTS[getFactorSet(factorSet).key];
  const entries = Object.entries(defaults).map(([key, fallback]) => {
    const value = weights?.[key];
    return [key, Number.isFinite(value) && value >= 0 ? value : fallback];
  });
  const initialTotal = entries.reduce((sum, [, value]) => sum + value, 0);
  if (initialTotal === 0) return { ...defaults };
  if (initialTotal === 100) return Object.fromEntries(entries);

  // Scale down weights only when their sum would overflow.
  const scale = Number.isFinite(initialTotal) ? 1 : Math.max(...entries.map(([, value]) => value));
  const scaled = entries.map(([key, value]) => [key, value / scale]);
  const total = scaled.reduce((sum, [, value]) => sum + value, 0);
  return Object.fromEntries(scaled.map(([key, value]) => [key, (value / total) * 100]));
}

export function weightShares(weights, factorSet = 'datacentre') {
  const defaults = DEFAULT_WEIGHTS[getFactorSet(factorSet).key];
  const shares = normaliseWeights(weights, factorSet);
  return Object.fromEntries(Object.keys(defaults).map(key => [key, {
    raw: Number.isFinite(weights?.[key]) && weights[key] >= 0 ? weights[key] : defaults[key],
    share: shares[key],
  }]));
}

function scoreMetric(metric, raw) {
  if (metric.scores) return Object.hasOwn(metric.scores, raw) ? metric.scores[raw] : 0;
  if (!Number.isFinite(raw)) return 0;

  const value = clamp(raw, metric.min, metric.max);
  const fraction = metric.scale === 'log1p'
    ? Math.log1p(value) / Math.log1p(metric.max)
    : (value - metric.min) / (metric.max - metric.min);
  return 100 * (metric.lowerIsBetter ? 1 - fraction : fraction);
}

function scoreWithWeights(tile, weights, factorSet) {
  const byFactor = {};
  const invalidInputs = factorSet.factors.flatMap(factor => factor.subMetrics.filter(metric => {
    const raw = tile[metric.key];
    return metric.values ? !metric.values.includes(raw) : !Number.isFinite(raw);
  }).map(metric => metric.key));
  let overall = 0;
  for (const factor of factorSet.factors) {
    const subs = Object.fromEntries(factor.subMetrics.map(metric => [
      metric.key, scoreMetric(metric, tile[metric.key]),
    ]));
    const score = clamp(factor.score(subs, tile));
    byFactor[factor.key] = { score, subs };
    overall += score * (weights[factor.key] / 100);
  }

  const datacentre = factorSet.key === 'datacentre';
  const excluded = datacentre && (tile.sacSpa === true || tile.floodCurrent === true);
  const confidence = invalidInputs.length || (datacentre && tile.gridDistance > 20) ? 'low' : 'high';
  return { overall: excluded ? 0 : clamp(overall), byFactor, excluded, confidence, invalidInputs }; 
}

export function scoreTile(tile, weights, factorSet = 'datacentre') {
  const set = getFactorSet(factorSet);
  return scoreWithWeights(tile, normaliseWeights(weights, set), set);
}

const ascending = (a, b) => (a < b ? -1 : Number(a > b));

// Exact overall ties sort by ascending tile ID and receive consecutive ranks.
export function rankTiles(tiles, weights, factorSet = 'datacentre', n = tiles.length) {
  const set = getFactorSet(factorSet);
  const normalised = normaliseWeights(weights, set);
  return tiles.map(tile => ({ tile, scored: scoreWithWeights(tile, normalised, set) }))
    .filter(entry => !entry.scored.excluded)
    .sort((a, b) => b.scored.overall - a.scored.overall || ascending(a.tile.id, b.tile.id))
    .slice(0, Math.max(0, n))
    .map((entry, index) => ({ ...entry, rank: index + 1 }));
}

export function summarise(tile, scored) {
  const datacentre = Object.hasOwn(scored.byFactor, 'energy');
  const set = datacentre ? FACTOR_SETS.datacentre : FACTOR_SETS.ev;
  const factors = set.factors.map(({ key, label }) => ({ factor: key, label, score: scored.byFactor[key].score }));
  const strengths = [...factors].sort((a, b) => b.score - a.score).slice(0, 3);
  const limitations = factors.sort((a, b) => a.score - b.score).slice(0, 3);
  const number = (value, digits = 1) => value.toFixed(digits);

  const lines = [`${tile.id} scores ${number(scored.overall)}/100 overall.`];
  if (datacentre) {
    lines.push(`Wind speed is ${number(tile.wind100)} m/s at 100 m and solar GHI is ${number(tile.solarGhi, 2)} kWh/m²/day.`);
    const grid = `The nearest grid proxy is ${number(tile.gridDistance, 2)} km away`;
    lines.push(`${grid}${scored.confidence === 'low' ? ', beyond the 20 km low-confidence threshold' : ''}.`);
    if (scored.excluded) {
      const reasons = [tile.sacSpa && 'SAC/SPA overlap', tile.floodCurrent && 'current flood'].filter(Boolean);
      lines.push(`The ${reasons.join(' and ')} exclusion sets the overall score to 0/100.`);
    }
  } else {
    lines.push(`Traffic is ${number(tile.traffic)}/100 and the grid capacity proxy is ${number(tile.gridCapacity)}/100.`);
    lines.push(`Population density is ${number(tile.populationDensity, 0)} people/km² and the land cost index is ${number(tile.landCost)}/100.`);
  }
  lines.push(`${strengths[0].label} is the highest-scoring factor at ${number(strengths[0].score)}/100.`);
  lines.push(`${limitations[0].label} is the lowest-scoring factor at ${number(limitations[0].score)}/100.`);
  lines.push('Template-generated summary, not a live LLM call.');
  return { lines, strengths, limitations };
}

function compareScores(a, b) {
  return { a, b, winner: a === b ? 'tie' : a > b ? 'a' : 'b' };
}

export function compareTiles(a, b, scoredA, scoredB) {
  return {
    overall: compareScores(scoredA.overall, scoredB.overall),
    factors: Object.entries(scoredA.byFactor).map(([factor, { score }]) => ({
      factor, ...compareScores(score, scoredB.byFactor[factor].score),
    })),
  };
}
