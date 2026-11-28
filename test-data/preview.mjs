import * as scoring from '../assets/js/scoring.js';
import { INPUT_PATHS, SCENARIOS, expectedPath, computeActual, checkScenarios, formatCheck } from './checks.mjs';

const status = document.querySelector('#status');
const results = document.querySelector('#results');

async function fetchJson(path) {
  const response = await fetch(new URL(`../${path}`, import.meta.url));
  if (!response.ok) throw new Error(`Could not load ${path} (HTTP ${response.status}).`);
  return response.json();
}

async function readFiles(paths) {
  return Object.fromEntries(await Promise.all(Object.entries(paths).map(async ([key, path]) => [
    key, await fetchJson(path),
  ])));
}

try {
  const paths = Object.fromEntries(Object.entries(SCENARIOS).map(([key, { folder }]) => [key, expectedPath(folder)]));
  const [inputs, expected] = await Promise.all([readFiles(INPUT_PATHS), readFiles(paths)]);
  const scenarios = checkScenarios(computeActual(inputs, scoring), expected);
  let passed = 0;

  for (const { title, checks } of scenarios) {
    const section = document.createElement('section');
    const heading = document.createElement('h2');
    const list = document.createElement('ul');
    const scenarioPassed = checks.every(check => check.passed);
    heading.textContent = `${scenarioPassed ? 'PASS' : 'FAIL'} · ${title}`;
    heading.dataset.status = scenarioPassed ? 'pass' : 'fail';
    if (scenarioPassed) passed++;

    for (const check of checks) {
      const item = document.createElement('li');
      item.textContent = formatCheck(check);
      item.dataset.status = check.passed ? 'pass' : 'fail';
      list.append(item);
    }
    section.append(heading, list);
    results.append(section);
  }

  const complete = passed === scenarios.length;
  status.textContent = `${complete ? 'PASS' : 'FAIL'} ${passed}/${scenarios.length} scenarios.`;
  status.dataset.status = complete ? 'pass' : 'fail';
} catch (error) {
  status.textContent = `FAIL ${error.message}`;
  status.dataset.status = 'fail';
}
