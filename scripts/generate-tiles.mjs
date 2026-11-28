import { mkdir, writeFile } from 'node:fs/promises';
import { scoreTile } from '../assets/js/scoring.js';

const SEED = 20261130;
const GRID = { west: -10.55, south: 51.4, east: -5.95, north: 55.45, dx: 0.145, dy: 0.085 };

// Approximate clockwise shoreline, starting on Carlingford Lough.
const COAST = [
  [-6.12, 54.04], [-6.06, 53.81], [-6.08, 53.3],
  [-5.99, 53.14], [-6.16, 52.77], [-6.35, 52.18],
  [-7.56, 52.03], [-8.05, 51.78], [-8.63, 51.62],
  [-9.81, 51.48], [-10.11, 51.61], [-10.42, 51.9], [-9.98, 52.12],
  [-10.46, 52.17], [-9.78, 52.32], [-9.91, 52.62], [-9.59, 52.81],
  [-9.29, 53.12], [-9.7, 53.23], [-10.17, 53.39], [-10.1, 53.62],
  [-9.74, 53.82], [-9.99, 53.95], [-10.1, 54.19], [-9.34, 54.3],
  [-8.6, 54.28], [-8.16, 54.48], [-8.79, 54.64], [-8.54, 54.95],
  [-8.24, 55.17], [-7.67, 55.27], [-7.35, 55.39], [-7.08, 55.16],
];

// Follow the land border back to Carlingford Lough, omitting Northern Ireland.
const IRELAND = [...COAST, [-7.23, 55.05], [-7.4, 54.92], [-7.67, 54.7],
  [-8.01, 54.46], [-7.3, 54.11], [-6.83, 54.32], [-6.28, 54.09]];

const CITIES = {
  Dublin: [-6.2603, 53.3498], Cork: [-8.4756, 51.8985], Galway: [-9.0568, 53.2707],
  Limerick: [-8.6267, 52.6638], Waterford: [-7.1119, 52.2593], Kilkenny: [-7.2448, 52.6541],
  Athlone: [-7.936, 53.4239], Sligo: [-8.4758, 54.2766], Letterkenny: [-7.7343, 54.9558],
  Dundalk: [-6.3989, 54.0002], Wexford: [-6.4633, 52.3369], Tralee: [-9.7026, 52.2713],
  Ennis: [-8.9864, 52.8436],
};

// Synthetic network corridors and freshwater features in longitude, latitude order.
const MOTORWAYS = [
  [CITIES.Dublin, [-6.22, 53.6], CITIES.Dundalk],
  [CITIES.Dublin, [-6.61, 53.34], CITIES.Athlone, [-8.73, 53.31], CITIES.Galway],
  [CITIES.Dublin, [-6.68, 53.2], [-7.31, 53.03], [-7.8, 52.87], CITIES.Limerick, CITIES.Ennis, [-8.82, 53.19], CITIES.Galway],
  [[-7.54, 52.93], [-7.81, 52.58], [-8.16, 52.27], CITIES.Cork],
  [[-6.85, 53.14], [-6.96, 52.83], CITIES.Kilkenny, CITIES.Waterford],
  [CITIES.Dublin, [-6.07, 52.97], [-6.3, 52.68], CITIES.Wexford],
];
const RAIL = [
  [CITIES.Dublin, [-6.69, 53.34], CITIES.Athlone, [-8.75, 53.3], CITIES.Galway],
  [CITIES.Dublin, [-6.47, 53.38], [-7.34, 53.52], [-7.8, 53.73], CITIES.Sligo],
  [CITIES.Dublin, [-6.19, 53.61], CITIES.Dundalk],
  [CITIES.Dublin, [-6.95, 53.17], [-7.66, 52.97], [-8.2, 52.51], [-8.65, 52.13], CITIES.Cork],
  [[-8.2, 52.51], CITIES.Limerick, CITIES.Ennis, CITIES.Galway],
  [[-6.95, 53.17], CITIES.Kilkenny, CITIES.Waterford],
  [[-8.65, 52.13], [-9.5, 52.06], CITIES.Tralee],
];
const RIVERS = [
  [[-8.03, 54.13], [-8.09, 53.97], [-7.94, 53.7], CITIES.Athlone, [-8.17, 53.13], [-8.36, 52.99], [-8.47, 52.89], CITIES.Limerick, [-9.64, 52.58]],
  [[-6.98, 53.89], [-6.69, 53.65], [-6.47, 53.7], [-6.25, 53.72]],
  [[-6.79, 53.14], [-6.69, 53.29], CITIES.Dublin],
  [[-7.33, 52.97], CITIES.Kilkenny, [-7.03, 52.45], CITIES.Waterford],
  [[-7.25, 52.48], [-7.7, 52.35], [-7.85, 52.15], [-7.83, 51.95]],
  [[-9.24, 52.04], [-8.74, 51.9], CITIES.Cork],
  [[-9.39, 53.94], [-9.31, 53.6], CITIES.Galway],
  [[-9.33, 54.09], [-9.13, 54.02], [-9.15, 54.11], [-9.14, 54.28]],
  [[-8.08, 55.02], [-7.93, 54.88], CITIES.Letterkenny],
  [[-6.89, 53.22], [-6.99, 52.83], [-6.93, 52.55], [-6.95, 52.34]],
];
const LAKES = [[-9.35, 53.47], [-9.42, 53.55], [-9.35, 53.68], [-9.31, 53.88],
  [-8.12, 53.54], [-8.13, 53.91], [-8.28, 53.02], [-8.48, 52.94], [-9.57, 52.01], [-7.96, 54.97]];
const IXP_PROXIES = [CITIES.Dublin, CITIES.Cork, CITIES.Galway];
const PRECEDENT_PROXIES = [[-6.41, 53.33], [-6.37, 53.42], [-6.67, 53.34],
  [-6.47, 53.26], [-8.3, 51.9], [-8.91, 52.7], [-7.24, 52.64]];
const UPLANDS = [[-9.72, 51.98], [-9.78, 53.52], [-9.75, 53.95], [-8.08, 55.02], [-6.43, 53.04]];

function mulberry32(seed) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let value = Math.imul(seed ^ (seed >>> 15), seed | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

const random = mulberry32(SEED);
const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value));
const round = (value, digits = 1) => Number(value.toFixed(digits));
const jitter = amplitude => (2 * random() - 1) * amplitude;

function insideIreland([lng, lat]) {
  let inside = false;
  for (let i = 0, previous = IRELAND.length - 1; i < IRELAND.length; previous = i++) {
    const [aLng, aLat] = IRELAND[i];
    const [bLng, bLat] = IRELAND[previous];
    if ((aLat > lat) !== (bLat > lat) && lng < (bLng - aLng) * (lat - aLat) / (bLat - aLat) + aLng) {
      inside = !inside;
    }
  }
  return inside;
}

// Local equirectangular approximation centred at 53.4° N, in kilometres.
const project = ([lng, lat]) => [lng * 66.4, lat * 111.2];
const km = (a, b) => Math.hypot((a[0] - b[0]) * 66.4, (a[1] - b[1]) * 111.2);
const nearestPoint = (point, candidates) => Math.min(...candidates.map(candidate => km(point, candidate)));
const segments = lines => lines.flatMap(line => line.slice(1).map((end, i) => [project(line[i]), project(end)]));

function nearestRoute(point, routes) {
  const [x, y] = project(point);
  return Math.min(...routes.map(([[ax, ay], [bx, by]]) => {
    const dx = bx - ax;
    const dy = by - ay;
    const fraction = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy));
    return Math.hypot(x - (ax + fraction * dx), y - (ay + fraction * dy));
  }));
}

function makeGrid() {
  const tiles = [];
  const columns = Math.floor((GRID.east - GRID.west) / GRID.dx);
  const rows = Math.floor((GRID.north - GRID.south) / GRID.dy);
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const west = GRID.west + column * GRID.dx;
      const south = GRID.south + row * GRID.dy;
      const east = west + GRID.dx;
      const north = south + GRID.dy;
      const centroid = [round((west + east) / 2, 4), round((south + north) / 2, 4)];
      if (!insideIreland(centroid)) continue;

      const county = Object.entries(CITIES).reduce((nearest, city) =>
        km(centroid, city[1]) < km(centroid, nearest[1]) ? city : nearest)[0];
      tiles.push({
        id: `WW-${String(tiles.length + 1).padStart(4, '0')}`,
        county,
        centroid,
        polygon: [[west, south], [east, south], [east, north], [west, north]]
          .map(corner => corner.map(value => round(value, 4))),
      });
    }
  }
  return tiles;
}

function makeSubstations() {
  const stations = [CITIES.Dublin, CITIES.Cork];
  while (stations.length < 95) {
    const point = [GRID.west + random() * (GRID.east - GRID.west),
      GRID.south + random() * (GRID.north - GRID.south)];
    if (!insideIreland(point)) continue;
    const hubDistance = nearestPoint(point, [CITIES.Dublin, CITIES.Cork]);
    if (random() < 0.035 + 0.965 * Math.exp(-hubDistance / 58)) stations.push(point);
  }
  return stations;
}

function chooseZoning(urban, roadAccess) {
  const draw = random();
  const developed = 0.08 + 0.85 * urban;
  if (draw >= developed) return 'unzoned-agricultural';
  const share = draw / developed;
  if (share < 0.10 + 0.22 * roadAccess) return 'industrial';
  if (share < 0.15 + 0.30 * roadAccess) return 'enterprise';
  if (share < 0.62) return 'mixed';
  return 'residential';
}

function exportJson(url, tiles) {
  return writeFile(url, `[\n${tiles.map(tile => `  ${JSON.stringify(tile)}`).join(',\n')}\n]\n`);
}

const grids = makeGrid();
if (grids.length < 600 || grids.length > 900) throw new Error(`Unexpected tile count: ${grids.length}`);

const substations = makeSubstations();
const coastSegments = segments([COAST]);
const riverSegments = segments(RIVERS);
const motorwaySegments = segments(MOTORWAYS);
const railSegments = segments(RAIL);
const datacentreTiles = [];
const evTiles = [];

for (const tile of grids) {
  const [lng, lat] = tile.centroid;
  const west = clamp((-6 - lng) / 4.5);
  const north = clamp((lat - 51.5) / 3.9);
  const terrain = Math.exp(-nearestPoint(tile.centroid, UPLANDS) / 20);
  const coastalDistance = nearestRoute(tile.centroid, coastSegments);
  const riverDistance = nearestRoute(tile.centroid, riverSegments);
  const waterDistance = Math.min(riverDistance, nearestPoint(tile.centroid, LAKES));
  const gridDistance = nearestPoint(tile.centroid, substations);
  const motorwayDistance = nearestRoute(tile.centroid, motorwaySegments);
  const railDistance = nearestRoute(tile.centroid, railSegments);
  const urban = Math.exp(-km(tile.centroid, CITIES[tile.county]) / 19);
  const majorUrban = Math.exp(-nearestPoint(tile.centroid, [CITIES.Dublin, CITIES.Cork]) / 13);
  const roadAccess = Math.exp(-motorwayDistance / 17);
  const shoreFlood = Math.exp(-coastalDistance / 4.5);
  const riverFlood = Math.exp(-waterDistance / 3.5);
  const floodExposure = Math.max(shoreFlood * (1 - 0.55 * terrain), riverFlood);
  const floodDraw = random();
  const landslide = terrain + jitter(0.20);
  const zoning = chooseZoning(urban, roadAccess);

  const datacentre = {
    ...tile,
    wind100: round(6.2 + 3.0 * west + 1.5 * west * north + 1.15 * Math.exp(-coastalDistance / 15) + jitter(0.65), 2),
    solarGhi: round(2.22 + 0.67 * (1 - north) + 0.31 * (1 - west) + jitter(0.11), 2),
    gridDistance: round(gridDistance, 2),
    floodCurrent: floodDraw < 0.005 + 0.28 * floodExposure ** 1.6,
    floodFuture: floodDraw < 0.017 + 0.50 * floodExposure ** 1.25,
    sacSpa: random() < 0.018 + 0.13 * terrain + 0.045 * west,
    nha: random() < 0.03 + 0.14 * terrain + 0.035 * west,
    landslideRisk: landslide > 0.79 ? 'high' : landslide > 0.52 ? 'medium' : 'low',
    meanTemp: round(11.25 - 1.48 * north - 0.45 * west - 1.25 * terrain + jitter(0.40), 2),
    waterDistance: round(waterDistance, 2),
    rainfall: round(780 + 655 * west + 650 * terrain + 105 * north + jitter(95), 0),
    broadband: round(clamp(47 + 33 * urban + 17 * roadAccess + 11 * majorUrban + jitter(6), 0, 100)),
    ixpDistance: round(nearestPoint(tile.centroid, IXP_PROXIES), 2),
    motorwayDistance: round(motorwayDistance, 2),
    railDistance: round(railDistance, 2),
    zoning,
    datacentrePrecedent: nearestPoint(tile.centroid, PRECEDENT_PROXIES) <= 10,
    residentialNearby: zoning === 'residential' || random() < 0.02 + 0.48 * urban,
  };
  datacentreTiles.push({ ...datacentre, ...scoreTile(datacentre, undefined, 'datacentre') });

  const ev = {
    ...tile,
    traffic: round(clamp(8 + 46 * roadAccess + 28 * urban + 14 * majorUrban + jitter(6), 0, 100)),
    gridCapacity: round(clamp(14 + 59 * Math.exp(-gridDistance / 16) + 19 * urban + jitter(6), 0, 100)),
    amenities: round(clamp(10 + 53 * urban + 17 * roadAccess + 12 * majorUrban + jitter(7), 0, 100)),
    landCost: round(clamp(10 + 38 * urban + 45 * majorUrban + 6 * roadAccess + jitter(7), 0, 100)),
    populationDensity: round(9 + 680 * urban ** 2 + 3600 * majorUrban ** 2.8 + 20 * roadAccess + jitter(7), 0),
  };
  evTiles.push({ ...ev, ...scoreTile(ev, undefined, 'ev') });
}

const output = new URL('../assets/data/', import.meta.url);
await mkdir(output, { recursive: true });
await Promise.all([
  exportJson(new URL('tiles.json', output), datacentreTiles),
  exportJson(new URL('ev.json', output), evTiles),
]);
console.log(`Generated ${grids.length} matching tiles in assets/data/tiles.json and assets/data/ev.json (seed ${SEED}).`);
