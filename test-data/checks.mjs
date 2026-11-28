export const INPUT_PATHS = {
  tiles: 'assets/data/tiles.json',
  evTiles: 'assets/data/ev.json',
  profiles: 'test-data/scenario-a-weights/profiles.json',
  knownTile: 'test-data/scenario-b-known-tile/tile.json',
};

export const SCENARIOS = {
  a: { folder: 'scenario-a-weights', title: 'A · Data centre weight profiles' },
  b: { folder: 'scenario-b-known-tile', title: 'B · Known data centre tile' },
  c: { folder: 'scenario-c-ev', title: 'C · EV default weights' },
};

export const expectedPath = folder => `test-data/${folder}/expected.json`;

export function computeActual({ tiles, evTiles, profiles, knownTile }, { rankTiles, scoreTile }) {
  const a = Object.fromEntries(Object.entries(profiles).map(([profile, weights]) => {
    const top10 = rankTiles(tiles, weights, 'datacentre', 10).map(({ tile }) => tile.id);
    return [profile, { topTileId: top10[0], top10 }];
  }));

  const { overall, byFactor } = scoreTile(knownTile, undefined, 'datacentre');
  const b = {
    factors: Object.fromEntries(Object.entries(byFactor).map(([key, { score }]) => [key, score])),
    overall,
  };

  const [winner] = rankTiles(evTiles, undefined, 'ev', 1);
  const c = { topTileId: winner.tile.id, overall: winner.scored.overall };
  return { a, b, c };
}

function check(label, actual, expected, passed = actual === expected) {
  return { label, actual, expected, passed };
}

function checkScore(label, actual, expected) {
  return check(label, actual, expected, Number.isFinite(expected) && Math.abs(actual - expected) <= 0.1);
}

export function checkScenarios(actual, expected) {
  const a = Object.entries(actual.a).flatMap(([profile, { topTileId, top10 }]) => {
    const reference = expected.a[profile];
    const expectedTop10 = reference?.top10;
    return [
      check(`${profile} top tile`, topTileId, reference?.topTileId),
      check(`${profile} top 10`, top10, expectedTop10, Array.isArray(expectedTop10) &&
        top10.length === 10 && expectedTop10.length === 10 && top10.every((id, i) => id === expectedTop10[i])),
    ];
  });
  const b = Object.entries(actual.b.factors).map(([factor, score]) =>
    checkScore(`${factor} score`, score, expected.b.factors?.[factor]));
  b.push(checkScore('overall score', actual.b.overall, expected.b.overall));
  const c = [
    check('default top tile', actual.c.topTileId, expected.c.topTileId),
    checkScore('default top tile overall score', actual.c.overall, expected.c.overall),
  ];

  return Object.entries({ a, b, c }).map(([key, checks]) => ({ ...SCENARIOS[key], checks }));
}

function formatValue(value, digits) {
  if (typeof value === 'number') return value.toFixed(digits);
  if (Array.isArray(value)) return value.join(', ');
  return value ?? 'missing';
}

export function formatCheck({ label, actual, expected, passed }) {
  if (passed) return `PASS ${label} (${formatValue(actual, 1)})`;
  return `FAIL ${label} (expected ${formatValue(expected, 1)}, got ${formatValue(actual, 4)})`;
}
