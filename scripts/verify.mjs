import { mkdir, readFile, writeFile } from 'node:fs/promises';
import * as scoring from '../assets/js/scoring.js';
import { INPUT_PATHS, SCENARIOS, expectedPath, computeActual, checkScenarios, formatCheck } from '../test-data/checks.mjs';

const repoUrl = path => new URL(`../${path}`, import.meta.url);
const readJson = async path => JSON.parse(await readFile(repoUrl(path), 'utf8'));
const readFiles = async paths => Object.fromEntries(await Promise.all(
  Object.entries(paths).map(async ([key, path]) => [key, await readJson(path)]),
));

async function main([flag, ...extra]) {
  if (extra.length || (flag !== '--update-expected' && flag !== undefined)) {
    throw new Error('Usage: node scripts/verify.mjs [--update-expected]');
  }

  const actual = computeActual(await readFiles(INPUT_PATHS), scoring);
  const paths = Object.fromEntries(Object.entries(SCENARIOS).map(([key, { folder }]) => [key, expectedPath(folder)]));

  if (flag === '--update-expected') {
    const roundedScore = (key, value) => typeof value === 'number' ? JSON.rawJSON(value.toFixed(1)) : value;
    for (const [key, path] of Object.entries(paths)) {
      const file = repoUrl(path);
      await mkdir(new URL('.', file), { recursive: true });
      await writeFile(file, `${JSON.stringify(actual[key], roundedScore, 2)}\n`);
      console.log(`Wrote ${path}`);
    }
  }

  const scenarios = checkScenarios(actual, await readFiles(paths));
  const checks = scenarios.flatMap(({ title, checks }) => {
    console.log(title);
    for (const check of checks) console.log(`  ${formatCheck(check)}`);
    return checks;
  });
  const tile = await readJson(INPUT_PATHS.knownTile);
  const additional = [
    ['high risk is 40', () => scoring.scoreTile({ ...tile, sacSpa: false, nha: false, floodCurrent: false, floodFuture: false, landslideRisk: 'high' }).byFactor.environment.score === 40],
    ['invalid inputs lower confidence', () => { const result = scoring.scoreTile({ ...tile, gridDistance: NaN, sacSpa: undefined }); return result.confidence === 'low' && result.invalidInputs.includes('gridDistance') && result.invalidInputs.includes('sacSpa'); }],
    ['excluded tiles omitted', () => scoring.rankTiles([{ ...tile, sacSpa: true }]).length === 0],
    ['ties sort by id', () => scoring.rankTiles([{ ...tile, id: 'b', sacSpa: false, floodCurrent: false }, { ...tile, id: 'a', sacSpa: false, floodCurrent: false }]).map(x => x.tile.id).join(',') === 'a,b'],
    ['zero weights fall back', () => scoring.normaliseWeights(Object.fromEntries(Object.keys(scoring.DEFAULT_WEIGHTS.datacentre).map(key => [key, 0]))).energy === 25],
    ['weight shares', () => scoring.weightShares({ ...scoring.DEFAULT_WEIGHTS.datacentre, energy: 50 }).energy.share === 40],
    ['comparison', () => { const a = scoring.scoreTile(tile); return scoring.compareTiles(tile, tile, a, a).overall.winner === 'tie'; }],
  ];
  for (const [label, run] of additional) {
    let passed = false;
    try { passed = run(); } catch {}
    checks.push({ passed });
    console.log(`  ${passed ? 'PASS' : 'FAIL'} ${label}`);
  }
  const passed = checks.filter(check => check.passed).length;
  const complete = passed === checks.length;
  console.log(`${complete ? 'PASS' : 'FAIL'} ${passed}/${checks.length} checks across ${scenarios.length} scenarios.`);
  if (!complete) process.exitCode = 1;
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error(`FAIL ${error.message}`);
  process.exitCode = 1;
}
