import { FACTOR_SETS, DEFAULT_WEIGHTS, scoreTile, rankTiles, summarise, compareTiles, weightShares } from './scoring.js';
import { STRINGS, t as i18nt, detectLang } from './i18n.js';

const DATA_URLS = {
  datacentre: new URL('../data/tiles.json', import.meta.url),
  ev: new URL('../data/ev.json', import.meta.url),
};
const PRESETS = {
  datacentre: {
    'Green energy first': { energy: 65, connectivity: 5, environment: 12, cooling: 15, planning: 3 },
    'Grid first': { energy: 40, connectivity: 45, environment: 5, cooling: 3, planning: 7 },
    'Low risk first': { energy: 10, connectivity: 10, environment: 55, cooling: 5, planning: 20 },
  },
  ev: {
    'Traffic first': { traffic: 60, gridCapacity: 15, amenities: 10, landCost: 5, populationDensity: 10 },
    'Grid capacity first': { traffic: 15, gridCapacity: 60, amenities: 5, landCost: 10, populationDensity: 10 },
    'Low cost first': { traffic: 15, gridCapacity: 15, amenities: 5, landCost: 55, populationDensity: 10 },
  },
};
const RAMPS = {
  green: ['#edf0d1', '#85ad71', '#185a3d'],
  'yellow-red': ['#fff1a0', '#f8a94b', '#b72e26'],
  'blue-orange': ['#b9501b', '#f1f0db', '#316f9f'],
  blue: ['#ecf4f8', '#7fbbd7', '#205584'],
  purple: ['#f0ebf4', '#ae8cc7', '#623581'],
  orange: ['#fff0d6', '#e8a268', '#a24b20'],
};
const IRELAND = [53.4, -7.6];
const TOP_COUNT = 10;
const SHORTLIST_LIMIT = 5;
const STORAGE_KEY = 'wattwhere.shortlist.v1';
const COMPARE_KEY = 'wattwhere.compare.v1';
const LANG_KEY = 'wattwhere.lang';
const get = id => document.getElementById(id);
const narrow = matchMedia('(max-width: 58rem)');
const decimal = new Intl.NumberFormat('en-IE', { maximumFractionDigits: 2 });
const scoreText = value => value.toFixed(1);
const weightByMode = Object.fromEntries(Object.entries(DEFAULT_WEIGHTS)
  .map(([key, weights]) => [key, { ...weights }]));
const loads = new Map();
const modeButtons = document.querySelectorAll('[data-mode]');
const navLinks = document.querySelectorAll('[data-route]');
const factorButtons = get('factor-buttons');
const subMetricSelect = get('sub-metric');
const tileDetail = get('tile-detail');
const compareSlots = { a: null, b: null };

let lang;
try {
  const stored = localStorage.getItem(LANG_KEY);
  lang = stored === 'en' || stored === 'zh' ? stored : detectLang();
} catch {
  lang = detectLang();
}

const t = (key, vars) => i18nt(lang, key, vars);

let mode = 'datacentre';
let factorKey = 'overall';
let rawKey = '';
let dataset = null;
let scores = new Map();
let ranking = [];
let selectedId = null;
let lastTileTrigger = null;
let hoveredId = null;
let leafletMap = null;
let tileLayer = null;
let initialExtentSet = false;
let scale = null;
let loadVersion = 0;
let scoreFrame = 0;
let noticeTimer = 0;
let lastAnnounce = null;
let lastShare = null;
let activeRoute;
let previousRanks = new Map();
let animateRanks = false;
let priorScores = null;
let lastRecalculation = null;
let guideStep = 0;

const polygons = new Map();
const set = () => FACTOR_SETS[mode];
const weights = () => weightByMode[mode];
const tileFor = id => dataset?.byId.get(id);
const toLatLng = ([lng, lat]) => [lat, lng];

function element(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== undefined) node.textContent = content;
  return node;
}

function button(label, handler, className = 'button') {
  const node = element('button', className, label);
  node.type = 'button';
  node.addEventListener('click', handler);
  return node;
}

function meter(score) {
  const track = element('span', 'meter');
  track.setAttribute('aria-hidden', 'true');
  const fill = element('span');
  fill.style.width = `${score}%`;
  track.append(fill);
  return track;
}

function rawText(value, unit = '') {
  if (typeof value === 'boolean') return value ? t('raw.yes') : t('raw.no');
  if (typeof value === 'string') return value === 'unzoned-agricultural' ? t('raw.unzoned')
    : value.charAt(0).toUpperCase() + value.slice(1);
  const number = decimal.format(value);
  if (unit === '%') return `${number}%`;
  return unit ? `${number} ${unit}` : number;
}

function getDataset(key) {
  if (!loads.has(key)) {
    const pending = fetch(DATA_URLS[key]).then(async response => {
      if (!response.ok) throw new Error(`Dataset request returned ${response.status}`);
      const tiles = await response.json();
      if (!Array.isArray(tiles) || !tiles.length) throw new Error('Dataset contains no tiles');
      const defaultRanking = rankTiles(tiles, DEFAULT_WEIGHTS[key], key);
      return {
        tiles,
        byId: new Map(tiles.map(tile => [tile.id, tile])),
        defaultRanking,
        defaultRanks: new Map(defaultRanking.map(({ tile, rank }) => [tile.id, rank])),
      };
    }).catch(error => {
      loads.delete(key);
      throw error;
    });
    loads.set(key, pending);
  }
  return loads.get(key);
}

async function loadMode() {
  const version = ++loadVersion;
  dataset = null;
  scores.clear();
  ranking = [];
  hoveredId = null;
  tileLayer?.clearLayers();
  polygons.clear();
  renderScores();
  get('data-status').hidden = false;
  get('retry-data').hidden = true;
  get('data-message').textContent = t('data.loading', { mode: t('mode.' + mode) });
  try {
    const loaded = await getDataset(mode);
    if (version !== loadVersion) return;
    dataset = loaded;
    for (const slot of ['a', 'b']) {
      if (compareSlots[slot] && !tileFor(compareSlots[slot])) compareSlots[slot] = null;
    }
  } catch (error) {
    if (version !== loadVersion) return;
    console.error('WattWhere dataset', error);
    get('data-message').textContent = t('data.failed', { mode: t('mode.' + mode) });
    get('retry-data').hidden = false;
    return;
  }
  get('data-status').hidden = true;
  renderScores();
  buildPolygons();
}

function initMap() {
  const leaflet = window.L;
  const message = get('map-message');
  if (!leaflet || !get('leaflet-css').sheet) {
    message.textContent = t('map.leaflet-fail');
    return;
  }
  leafletMap = leaflet.map('map', { zoomControl: false, zoomSnap: 0.25, minZoom: 5, maxZoom: 17 })
    .setView(IRELAND, narrow.matches ? 6 : 7);
  leaflet.control.zoom({ position: 'topright' }).addTo(leafletMap);
  const basemapStatus = get('basemap-status');
  leaflet.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    className: 'survey-basemap',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).on('tileerror', () => { basemapStatus.hidden = false; })
    .on('tileload', () => { basemapStatus.hidden = true; })
    .addTo(leafletMap);
  tileLayer = leaflet.featureGroup().addTo(leafletMap);
  message.hidden = true;
}

function buildPolygons() {
  if (!tileLayer) return;
  for (const tile of dataset.tiles) {
    const layer = window.L.polygon(tile.polygon.map(toLatLng), {
      className: 'watt-tile', bubblingMouseEvents: false, ...polygonStyle(tile),
    });
    layer.on('click', () => selectTile(tile.id, get('map')));
    layer.on('mouseover', () => setHoveredTile(tile.id));
    layer.on('mouseout', () => {
      if (hoveredId === tile.id) setHoveredTile(null);
    });
    polygons.set(tile.id, layer);
    layer.addTo(tileLayer);
  }
  if (activeRoute === 'map') setInitialExtent();
  polygons.get(selectedId)?.bringToFront();
}

function setInitialExtent() {
  if (initialExtentSet || !tileLayer?.getBounds().isValid()) return;
  const zoom = leafletMap.getBoundsZoom(tileLayer.getBounds(), false, [28, 28]);
  leafletMap.setView(IRELAND, Math.min(7, zoom), { animate: false });
  initialExtentSet = true;
}

function setHoveredTile(id) {
  const previous = hoveredId;
  hoveredId = id;
  refreshPolygon(previous);
  refreshPolygon(id);
  polygons.get(id)?.bringToFront();
  polygons.get(selectedId)?.bringToFront();
}

function mixColor(ramp, fraction) {
  const position = Math.min(1, Math.max(0, fraction)) * (ramp.length - 1);
  const index = Math.min(Math.floor(position), ramp.length - 2);
  const start = Number.parseInt(ramp[index].slice(1), 16);
  const end = Number.parseInt(ramp[index + 1].slice(1), 16);
  const tval = position - index;
  const channels = [16, 8, 0].map(shift => {
    const a = (start >> shift) & 255;
    const b = (end >> shift) & 255;
    return Math.round(a + (b - a) * tval);
  });
  return `rgb(${channels.join(', ')})`;
}

function mapScale() {
  const factor = set().factors.find(item => item.key === factorKey) ?? set().overall;
  const metric = factor.subMetrics?.find(item => item.key === rawKey);
  const ramp = RAMPS[factor.ramp];
  const fLabel = t('factor.' + factor.key + '.label');
  const scoreWord = lang === 'zh' ? '分数' : 'score';
  if (!metric) {
    const read = factor.key === 'overall' ? tile => scores.get(tile.id).overall
      : tile => scores.get(tile.id).byFactor[factor.key].score;
    return { label: `${fLabel} ${scoreWord}`, ramp, min: 0, max: 100, unit: '/100', read };
  }
  const read = tile => tile[metric.key];
  const rawWord = lang === 'zh' ? '（原始）' : ' (raw)';
  const label = `${t('metric.' + metric.key + '.label')}${rawWord}`;
  if (metric.values) return { label, ramp, categories: metric.values, read };
  const values = dataset.tiles.map(read);
  return { label, ramp, min: Math.min(...values), max: Math.max(...values), unit: metric.unit, read };
}

function polygonStyle(tile) {
  const value = scale.read(tile);
  const fraction = scale.categories
    ? scale.categories.indexOf(value) / (scale.categories.length - 1)
    : scale.max === scale.min ? 0.5 : (value - scale.min) / (scale.max - scale.min);
  const low = scores.get(tile.id).confidence === 'low';
  const selected = tile.id === selectedId;
  const hovered = tile.id === hoveredId;
  return {
    fillColor: mixColor(scale.ramp, fraction),
    fillOpacity: selected || hovered ? 0.94 : 0.77,
    color: selected ? '#102a20' : hovered || low ? '#344b3a' : '#495747',
    opacity: selected || hovered ? 1 : low ? 0.66 : 0.39,
    weight: selected ? 3 : hovered ? 2 : low ? 1.1 : 0.65,
    dashArray: low ? '3 2' : null,
  };
}

function refreshPolygon(id) {
  const layer = polygons.get(id);
  if (layer && dataset && scale) layer.setStyle(polygonStyle(tileFor(id)));
}

function renderLegend() {
  const legend = get('legend');
  legend.hidden = !scale || !leafletMap;
  if (legend.hidden) return;
  get('legend-title').textContent = scale.label;
  get('confidence-key').hidden = mode !== 'datacentre';
  const content = get('legend-scale');
  if (scale.categories) {
    const list = element('ul', 'legend-categories');
    scale.categories.forEach((value, index) => {
      const chip = element('span', 'legend-chip');
      chip.setAttribute('aria-hidden', 'true');
      chip.style.backgroundColor = mixColor(scale.ramp, index / (scale.categories.length - 1));
      const row = element('li');
      row.append(chip, rawText(value));
      list.append(row);
    });
    content.replaceChildren(list);
    return;
  }
  const bar = element('div', 'legend-bar');
  bar.setAttribute('aria-hidden', 'true');
  bar.style.background = `linear-gradient(to right, ${scale.ramp.join(', ')})`;
  const extent = element('div', 'legend-extents');
  const label = value => scale.unit === '/100' ? `${value}/100` : rawText(value, scale.unit);
  extent.append(element('span', '', label(scale.min)), element('span', '', label(scale.max)));
  content.replaceChildren(bar, extent);
}

function paintMap() {
  scale = dataset ? mapScale() : null;
  renderLegend();
  for (const id of polygons.keys()) refreshPolygon(id);
}

function renderMetricControls() {
  factorButtons.replaceChildren(...[set().overall, ...set().factors].map(factor => {
    const control = button(t('factor.' + factor.key + '.label'), () => setMetric(factor.key), '');
    control.dataset.factor = factor.key;
    return control;
  }));
  updateMetricControls();
}

function updateMetricControls() {
  for (const control of factorButtons.children) {
    control.setAttribute('aria-pressed', String(control.dataset.factor === factorKey));
  }
  const selectedFactor = set().factors.find(factor => factor.key === factorKey);
  const addOptions = (parent, factor) => {
    for (const metric of factor.subMetrics) {
      const unit = metric.unit ? ` (${metric.unit})` : '';
      parent.append(new Option(`${t('metric.' + metric.key + '.label')}${unit}`, metric.key));
    }
  };
  const scoreWord = lang === 'zh' ? '分数' : 'score';
  const firstLabel = selectedFactor
    ? `${t('factor.' + factorKey + '.label')} ${scoreWord}`
    : t('metric.overall-score');
  subMetricSelect.replaceChildren(new Option(firstLabel, ''));
  if (selectedFactor) {
    addOptions(subMetricSelect, selectedFactor);
  } else {
    for (const factor of set().factors) {
      const group = element('optgroup');
      group.label = t('factor.' + factor.key + '.label');
      addOptions(group, factor);
      subMetricSelect.append(group);
    }
  }
  subMetricSelect.value = rawKey;
}

function setMetric(factor, raw = '') {
  factorKey = factor;
  rawKey = raw;
  updateMetricControls();
  paintMap();
}

function renderWeightControls() {
  const fields = set().factors.map(factor => {
    const input = element('input');
    input.type = 'range';
    input.min = 0;
    input.max = 100;
    input.step = 1;
    input.id = `weight-${factor.key}`;
    const percentage = element('span', 'weight-value');
    percentage.setAttribute('aria-hidden', 'true');
    const label = element('label');
    label.htmlFor = input.id;
    label.append(t('factor.' + factor.key + '.label'), percentage);
    input.addEventListener('input', () => {
      weights()[factor.key] = Number(input.value);
      animateRanks = true;
      updateWeightControls();
      if (!scoreFrame) {
        scoreFrame = requestAnimationFrame(() => {
          scoreFrame = 0;
          renderScores();
        });
      }
    });
    const field = element('div', 'weight-field');
    field.dataset.factor = factor.key;
    field.append(label, input);
    return field;
  });
  get('weight-fields').replaceChildren(...fields);
  const presetButtons = Object.entries({ Default: DEFAULT_WEIGHTS[mode], ...PRESETS[mode] }).map(([label, profile]) => {
    const slug = label === 'Default' ? 'default' : label.toLowerCase().replace(/\s+/g, '-');
    return button(t('preset.' + slug), () => {
      weightByMode[mode] = { ...profile };
      animateRanks = true;
      updateWeightControls();
      renderScores();
    });
  });
  get('presets').replaceChildren(...presetButtons);
  updateWeightControls();
}

function updateWeightControls() {
  const current = weights();
  const total = Object.values(current).reduce((sum, weight) => sum + weight, 0);
  get('weight-fallback').hidden = total !== 0;
  for (const field of get('weight-fields').children) {
    const key = field.dataset.factor;
    const share = weightShares(current, mode)[key].share;
    const pct = decimal.format(Number(share.toFixed(1)));
    const input = field.querySelector('input');
    input.value = current[key];
    input.setAttribute('aria-valuetext', `${pct}% of overall weight`);
    field.querySelector('.weight-value').textContent = t('weight.pct', { raw: current[key], share: pct });
  }
}

function renderRecalculation() {
  if (!lastRecalculation) return;
  const changes = lastRecalculation.changes.map(({ slot, id, before, after }) => {
    const delta = after - before;
    return `${slot.toUpperCase()} ${id}: ${scoreText(before)} → ${scoreText(after)} (Δ ${delta >= 0 ? '+' : ''}${scoreText(delta)})`;
  });
  const modeLabel = t('mode.label.' + (lastRecalculation.mode === 'ev' ? 'ev' : 'dc'));
  get('mode-recalculation').textContent = t('mode-recalc', { mode: modeLabel, changes: changes.join(lang === 'zh' ? '；' : '; ') });
  get('mode-recalculation').hidden = false;
}

function renderScores() {
  if (dataset) {
    scores = new Map(dataset.tiles.map(tile => [tile.id, scoreTile(tile, weights(), mode)]));
    ranking = rankTiles(dataset.tiles, weights(), mode);
    if (priorScores) {
      lastRecalculation = {
        mode,
        changes: ['a', 'b'].filter(slot => compareSlots[slot] && scores.has(compareSlots[slot]) && priorScores[slot] != null).map(slot => ({
          slot, id: compareSlots[slot], before: priorScores[slot], after: scores.get(compareSlots[slot]).overall,
        })),
      };
      renderRecalculation();
      priorScores = null;
    }
  }
  paintMap();
  renderTile();
  renderBoards();
  renderComparison();
  renderShortlist();
  if (dataset) previousRanks = new Map(ranking.map(({ tile, rank }) => [tile.id, rank]));
  animateRanks = false;
}

function selectTile(id, trigger, recenter = false) {
  const tile = tileFor(id);
  if (!tile) return;
  const previous = selectedId;
  selectedId = id;
  lastTileTrigger = trigger;
  refreshPolygon(previous);
  refreshPolygon(id);
  polygons.get(id)?.bringToFront();
  renderTile();
  if (recenter) {
    get('atlas-workspace').scrollIntoView({ block: 'start' });
    if (leafletMap) {
      leafletMap.setView(toLatLng(tile.centroid), Math.max(8.5, leafletMap.getZoom()), { animate: false });
      if (narrow.matches) {
        leafletMap.panBy([0, Math.round(leafletMap.getSize().y * 0.17)], { animate: false });
      }
    }
  }
  get('tile-heading').focus({ preventScroll: true });
}

function closeTile(restoreFocus = true) {
  const previous = selectedId;
  selectedId = null;
  refreshPolygon(previous);
  renderTile();
  if (restoreFocus) {
    const fallback = leafletMap ? get('map') : get('map-title');
    const trigger = lastTileTrigger?.isConnected ? lastTileTrigger : fallback;
    trigger.focus({ preventScroll: true });
  }
}

function renderTile() {
  const tile = tileFor(selectedId);
  const scored = scores.get(selectedId);
  const hasTile = Boolean(tile && scored);
  get('atlas-workspace').classList.toggle('has-selection', hasTile);
  get('close-tile').hidden = !hasTile;
  if (!hasTile) {
    tileDetail.replaceChildren(element('p', 'empty-state', t('tile.empty')));
    delete tileDetail.dataset.site;
    return;
  }
  const site = `${mode}/${tile.id}`;
  const retainDetail = tileDetail.dataset.site === site;
  const expanded = retainDetail ? new Set([...tileDetail.querySelectorAll('details[open]')].map(node => node.dataset.factor)) : new Set();
  const scrollTop = retainDetail ? tileDetail.scrollTop : 0;
  tileDetail.dataset.site = site;

  const identity = element('div', 'tile-identity');
  const location = element('div');
  const [lng, lat] = tile.centroid;
  location.append(element('div', 'tile-id', tile.id), element('h3', 'tile-name', tile.county),
    element('p', 'coordinates', `${lat.toFixed(4)}° N, ${Math.abs(lng).toFixed(4)}° W`));
  const overall = element('p', 'overall-value');
  overall.append(element('strong', '', scoreText(scored.overall)), element('span', '', `${t('factor.overall.label')} / 100`));
  identity.append(location, overall);

  const { strengths, limitations } = summarise(tile, scored);
  const verdictKey = scored.excluded ? 'verdict.excluded'
    : scored.overall >= 80 ? 'verdict.excellent'
    : scored.overall >= 60 ? 'verdict.viable' : 'verdict.weak';
  const verdict = t(verdictKey);
  const strong = t('factor.' + strengths[0].factor + '.label');
  const weak = t('factor.' + limitations[0].factor + '.label');
  const intro = element('p', 'verdict', t('tile.verdict', { verdict, score: scoreText(scored.overall), strong, weak }));
  tileDetail.replaceChildren(intro, identity);

  if (scored.confidence === 'low') {
    tileDetail.append(element('p', 'badge', t('tile.low-confidence', { dist: rawText(tile.gridDistance, 'km') })));
  }
  if (scored.excluded) {
    const reasons = [tile.sacSpa && t('tile.excl-reason.sacSpa'), tile.floodCurrent && t('tile.excl-reason.flood')]
      .filter(Boolean).join(lang === 'zh' ? '和' : ' and ');
    tileDetail.append(element('p', 'exclusion', t('tile.exclusion', { reasons })));
  }

  const actions = element('div', 'button-group tile-actions');
  for (const slot of ['a', 'b']) {
    const action = button(t('btn.set-' + slot), () => setCompareSlot(slot, tile.id));
    action.dataset.slot = slot;
    actions.append(action);
  }
  const save = button(t('btn.add-shortlist'), () => addToShortlist([tile.id]));
  save.id = 'save-tile';
  const view = button(t('btn.view-comparison'), () => {
    if (narrow.matches) closeTile(false);
    get('comparison-title').scrollIntoView({ block: 'start' });
    get('comparison-title').focus({ preventScroll: true });
  });
  view.id = 'view-comparison';
  actions.append(save, view);
  tileDetail.append(actions, element('p', 'comparison-hint', t('comparison.hint')));
  syncTileActions();

  const factors = element('div', 'details-block');
  factors.append(element('h3', 'minor-heading', t('tile.factor-breakdown')));
  if (scored.excluded) factors.append(element('p', 'exclusion', t('tile.excluded-note')));
  for (const factor of set().factors) {
    const { score, subs } = scored.byFactor[factor.key];
    const detail = element('details', 'factor-detail');
    detail.dataset.factor = factor.key;
    detail.open = expanded.has(factor.key);
    const heading = element('summary');
    const share = weightShares(weights(), mode)[factor.key].share;
    const fLabel = t('factor.' + factor.key + '.label');
    const contribution = scoreText(score * share / 100);
    heading.append(
      element('span', '', `${fLabel} ${t('tile.contrib', { contribution, share: decimal.format(share) })}`),
      element('span', 'score', `${scoreText(score)}/100`),
      meter(score)
    );
    const body = element('div', 'factor-detail-body');
    const metrics = element('dl', 'metric-list');
    for (const metric of factor.subMetrics) {
      const row = element('div');
      const lowerNote = metric.lowerIsBetter ? t('metric.rule.lower') : '';
      const rule = metric.values
        ? t('metric.rule.categorical')
        : t('metric.rule.norm', {
            method: metric.scale === 'log1p' ? t('metric.rule.log') : t('metric.rule.linear'),
            min: metric.min, max: metric.max, lower: lowerNote,
          });
      const val = element('dd', '', `${rawText(tile[metric.key], metric.unit)} · ${rule}`);
      val.append(element('span', '', `${scoreText(subs[metric.key])}/100`));
      row.append(element('dt', '', t('metric.' + metric.key + '.label')), val);
      metrics.append(row);
    }
    body.append(element('p', 'panel-note', t('factor.' + factor.key + '.desc')), element('p', 'panel-note', t('tile.panel-note-1')), metrics);
    detail.append(heading, body);
    factors.append(detail);
  }
  tileDetail.append(executiveSummary(tile, scored), factors);
  tileDetail.scrollTop = scrollTop;
}

function executiveSummary(tile, scored) {
  const { strengths, limitations } = summarise(tile, scored);
  const datacentre = Object.hasOwn(scored.byFactor, 'energy');
  const summary = element('section', 'details-block executive-summary');
  const heading = element('h3', 'minor-heading', t('exec.heading'));
  heading.append(document.createTextNode(' '));
  heading.append(element('small', 'summary-disclosure', t('exec.disclosure')));
  summary.append(heading);

  summary.append(element('p', '', t('exec.overall', { name: tile.id, score: scoreText(scored.overall) })));
  if (datacentre) {
    summary.append(element('p', '', t('exec.wind-solar', { wind: decimal.format(tile.wind100), solar: tile.solarGhi.toFixed(2) })));
    if (scored.confidence === 'low') {
      summary.append(element('p', '', t('exec.grid-low', { dist: tile.gridDistance.toFixed(2) })));
    } else {
      summary.append(element('p', '', t('exec.grid', { dist: tile.gridDistance.toFixed(2) })));
    }
    if (scored.excluded) {
      const reasons = [tile.sacSpa && t('tile.excl-reason.sacSpa'), tile.floodCurrent && t('tile.excl-reason.flood')]
        .filter(Boolean).join(lang === 'zh' ? '和' : ' and ');
      summary.append(element('p', '', t('exec.excluded', { reasons })));
    }
  } else {
    summary.append(element('p', '', t('exec.traffic-grid', { traffic: scoreText(tile.traffic), grid: scoreText(tile.gridCapacity) })));
    summary.append(element('p', '', t('exec.pop-land', { pop: Math.round(tile.populationDensity), land: scoreText(tile.landCost) })));
  }
  summary.append(element('p', '', t('exec.strongest', { factor: t('factor.' + strengths[0].factor + '.label'), score: scoreText(strengths[0].score) })));
  summary.append(element('p', '', t('exec.weakest', { factor: t('factor.' + limitations[0].factor + '.label'), score: scoreText(limitations[0].score) })));

  const strengthKeys = new Set(strengths.map(e => e.factor));
  const limitationsOnly = limitations.filter(e => !strengthKeys.has(e.factor));
  const groups = element('div', 'summary-factors');
  for (const [headingText, rows] of [[t('exec.strengths'), strengths], [t('exec.limitations'), limitationsOnly]]) {
    const column = element('div');
    const list = element('ul');
    for (const { factor, score } of rows) {
      if (Number.isFinite(score)) list.append(element('li', '', `${t('factor.' + factor + '.label')} ${scoreText(score)}/100`));
    }
    if (!list.children.length) continue;
    column.append(element('h4', '', headingText), list);
    groups.append(column);
  }
  summary.append(groups);
  return summary;
}

function syncTileActions() {
  const save = get('save-tile');
  if (!save) return;
  const saved = shortlist.includes(selectedId);
  save.disabled = saved;
  save.textContent = saved ? t('btn.on-shortlist') : t('btn.add-shortlist');
  for (const control of tileDetail.querySelectorAll('[data-slot]')) {
    const active = compareSlots[control.dataset.slot] === selectedId;
    control.setAttribute('aria-pressed', String(active));
    control.classList.toggle('primary', active);
    control.textContent = t('btn.set-' + control.dataset.slot);
  }
  get('view-comparison').disabled = !(compareSlots.a && compareSlots.b);
  tileDetail.querySelector('.comparison-hint').hidden = !get('view-comparison').disabled;
}

function buildBoard(entries, describeMovement) {
  const list = element('ol', 'board-list');
  for (const { tile, rank, scored } of entries) {
    const row = element('li');
    const oldRank = previousRanks.get(tile.id);
    if (animateRanks && oldRank && oldRank !== rank) row.className = `rank-${rank < oldRank ? 'up' : 'down'}${oldRank > TOP_COUNT ? ' rank-entered' : ''}`;
    const control = button('', () => selectTile(tile.id, control, true), 'board-entry');
    const rankLabel = element('span', 'board-rank', rank);
    rankLabel.setAttribute('aria-label', t('rank.label', { rank }));
    const site = element('span', 'board-site');
    site.append(element('span', 'board-id', `${tile.id} · ${tile.county} ·`));
    if (describeMovement) {
      const [description, kind] = describeMovement(tile.id, rank);
      site.append(element('span', `movement ${kind}`, description));
    }
    control.append(rankLabel, site, element('span', 'score', scoreText(scored.overall)));
    row.append(control);
    list.append(row);
  }
  return list;
}

function renderBoards() {
  const leader = get('leaderboard');
  const sensitivity = get('sensitivity');
  if (!dataset) {
    leader.replaceChildren(element('p', 'empty-state', t('board.empty-loading')));
    sensitivity.replaceChildren(element('p', 'empty-state', t('board.empty-loading')));
    return;
  }
  if (!ranking.length) {
    leader.replaceChildren(element('p', 'empty-state', t('board.empty-no-tiles')));
    sensitivity.replaceChildren(element('p', 'empty-state', t('board.empty-no-tiles')));
    return;
  }
  const currentTop = ranking.slice(0, TOP_COUNT);
  const defaultTop = dataset.defaultRanking.slice(0, TOP_COUNT);
  const currentRanks = new Map(ranking.map(({ tile, rank }) => [tile.id, rank]));
  const board = buildBoard(currentTop);
  if (animateRanks) {
    const departed = [...previousRanks].filter(([id, rank]) => rank <= TOP_COUNT && (currentRanks.get(id) ?? Infinity) > TOP_COUNT);
    for (const [id] of departed) {
      const row = element('li', 'rank-left', t('board.left', { id }));
      board.append(row);
      setTimeout(() => row.remove(), 1800);
    }
  }
  leader.replaceChildren(board);
  const columns = element('div', 'sensitivity-grid');
  const current = element('section');
  current.append(element('h3', 'minor-heading', t('sensitivity.current')), buildBoard(currentTop, (id, rank) => {
    const baseline = dataset.defaultRanks.get(id);
    if (baseline > TOP_COUNT) return [t('rank.entered', { rank: baseline }), 'changed'];
    if (baseline > rank) return [t('rank.up', { n: baseline - rank, rank: baseline }), 'changed'];
    if (baseline < rank) return [t('rank.down', { n: rank - baseline, rank: baseline }), 'changed'];
    return [t('rank.same'), ''];
  }));
  const baseline = element('section');
  baseline.append(element('h3', 'minor-heading', t('sensitivity.default')), buildBoard(defaultTop, (id, rank) => {
    const now = currentRanks.get(id);
    if (now > TOP_COUNT) return [t('rank.left', { rank: now }), 'changed left'];
    return [now === rank ? t('rank.same') : t('rank.now', { rank: now }), now === rank ? '' : 'changed'];
  }));
  columns.append(current, baseline);
  sensitivity.replaceChildren(columns);
}

function setCompareSlot(slot, id) {
  const other = slot === 'a' ? 'b' : 'a';
  if (compareSlots[other] === id) compareSlots[other] = null;
  compareSlots[slot] = id;
  saveCompareSlots();
  syncTileActions();
  renderComparison();
  announce(() => t('announce.set-as', { id, slot: slot.toUpperCase() }));
}

function compareRow(label, result) {
  const row = element('div', 'compare-row');
  const heading = element('div', 'compare-label');
  const winner = result.winner === 'tie' ? t('comparison.tie') : t('comparison.wins', { slot: result.winner.toUpperCase() });
  heading.append(element('h3', 'minor-heading', label), element('span', '', winner));
  row.append(heading);
  for (const slot of ['a', 'b']) {
    const cell = element('div', `compare-score${result.winner === slot ? ' is-winner' : ''}`);
    cell.append(element('span', 'score', `${slot.toUpperCase()} ${scoreText(result[slot])}/100`), meter(result[slot]));
    row.append(cell);
  }
  return row;
}

function comparisonConclusion({ overall, factors }, a, b) {
  const gap = row => Math.abs(row.a - row.b);
  const pts = value => value < 0.05 ? t('comparison.gap-less') : scoreText(value);
  if (overall.winner === 'tie') return t('comparison.conclusion-tie', { a: a.id, b: b.id, score: scoreText(overall.a) });
  const [winner, loser] = overall.winner === 'a' ? [a, b] : [b, a];
  const strongest = factors.filter(row => row.winner === overall.winner).sort((x, y) => gap(y) - gap(x))[0];
  if (!strongest) return t('comparison.conclusion-lead', { winner: winner.id, loser: loser.id, gap: pts(gap(overall)) });
  const fLabel = t('factor.' + strongest.factor + '.label');
  return t('comparison.conclusion-factor', { winner: winner.id, loser: loser.id, gap: pts(gap(overall)), factor: fLabel, factorgap: pts(gap(strongest)) });
}

function renderComparison() {
  const target = get('comparison');
  const a = tileFor(compareSlots.a);
  const b = tileFor(compareSlots.b);
  get('clear-comparison').hidden = !(a || b);
  const grid = element('div', 'compare-grid');
  for (const [label, tile] of [['A', a], ['B', b]]) {
    const site = element('div', 'compare-site');
    site.append(element('h3', 'minor-heading', t('comparison.site', { slot: label })));
    if (tile) {
      const open = button(`${tile.id} · ${tile.county}`, () => selectTile(tile.id, open, true));
      site.append(open);
    } else {
      site.append(element('p', 'empty-state', t('comparison.no-site')));
    }
    grid.append(site);
  }
  if (!a || !b) {
    const hint = element('p', 'panel-note compare-note', t('comparison.note'));
    target.replaceChildren(grid, hint);
    return;
  }
  const result = compareTiles(a, b, scores.get(a.id), scores.get(b.id));
  grid.append(compareRow(t('factor.overall.label'), result.overall));
  for (const row of result.factors) {
    grid.append(compareRow(t('factor.' + row.factor + '.label'), row));
  }
  const actions = element('div', 'button-group');
  const both = button(t('comparison.add-both'), () => addToShortlist([a.id, b.id]));
  both.disabled = [a.id, b.id].every(id => shortlist.includes(id));
  const winner = result.overall.winner === 'a' ? a : b;
  const saveWinner = button(t('comparison.add-winner'), () => addToShortlist([winner.id]));
  saveWinner.disabled = result.overall.winner === 'tie' || shortlist.includes(winner.id);
  actions.append(both, saveWinner);
  target.replaceChildren(grid, element('p', 'compare-conclusion', comparisonConclusion(result, a, b)), actions);
}

function readShortlist() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    if (Array.isArray(saved)) return [...new Set(saved.filter(id => typeof id === 'string' && /^WW-\d{4}$/.test(id)))].slice(0, SHORTLIST_LIMIT);
  } catch {
    get('shortlist-warning').hidden = false;
  }
  return [];
}

function readCompareSlots() {
  try {
    const saved = JSON.parse(localStorage.getItem(COMPARE_KEY) ?? 'null');
    if (saved && typeof saved === 'object') {
      if (typeof saved.a === 'string' && /^WW-\d{4}$/.test(saved.a)) compareSlots.a = saved.a;
      if (typeof saved.b === 'string' && /^WW-\d{4}$/.test(saved.b)) compareSlots.b = saved.b;
    }
  } catch {}
}

let shortlist = readShortlist();
readCompareSlots();

function saveShortlist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(shortlist));
    get('shortlist-warning').hidden = true;
  } catch {
    get('shortlist-warning').hidden = false;
  }
  renderShortlist();
  renderComparison();
  syncTileActions();
}

function saveCompareSlots() {
  try { localStorage.setItem(COMPARE_KEY, JSON.stringify({ a: compareSlots.a, b: compareSlots.b })); } catch {}
}

function addToShortlist(ids) {
  const additions = [...new Set(ids)].filter(id => tileFor(id) && !shortlist.includes(id));
  if (!additions.length) return;
  if (shortlist.length + additions.length > SHORTLIST_LIMIT) {
    announce(() => t('announce.shortlist-full', { limit: SHORTLIST_LIMIT }));
    return;
  }
  const source = document.activeElement;
  shortlist.push(...additions);
  saveShortlist();
  if (!source?.isConnected) get('comparison-title').focus({ preventScroll: true });
  if (source?.id === 'save-tile') get('tile-heading').focus({ preventScroll: true });
  announce(() => t('announce.added', { ids: additions.join(' and ') }));
}

function renderShortlist() {
  const target = get('shortlist');
  get('shortlist-mode').textContent = t(mode === 'ev' ? 'shortlist.mode.ev' : 'shortlist.mode.dc');
  get('shortlist-count').textContent = `${shortlist.length} / ${SHORTLIST_LIMIT}`;
  if (!shortlist.length || !dataset) {
    const text = shortlist.length ? t('shortlist.empty-no-data') : t('shortlist.empty');
    target.replaceChildren(element('p', 'empty-state', text));
    return;
  }
  const list = element('ul', 'shortlist');
  for (const [index, id] of shortlist.entries()) {
    const tile = tileFor(id);
    if (!tile) continue;
    const scored = scores.get(id);
    const { strengths } = summarise(tile, scored);
    const factors = strengths.slice(0, 2).map(({ factor, score }) => `${t('factor.' + factor + '.label')} ${scoreText(score)}`).join(' · ');
    const row = element('li');
    const site = button('', () => selectTile(id, site, true), 'shortlist-site');
    const lbl = element('span');
    lbl.append(element('span', 'tile-id', id), ` · ${tile.county}`);
    const modeLabel = t(mode === 'ev' ? 'shortlist.label.ev' : 'shortlist.label.dc');
    site.append(lbl, element('span', 'mode-label', modeLabel), element('span', 'score', `${scoreText(scored.overall)}/100`),
      element('span', 'shortlist-factors', factors));
    const remove = button(t('shortlist.remove'), () => {
      shortlist = shortlist.filter(saved => saved !== id);
      saveShortlist();
      const next = target.querySelectorAll('.shortlist-site')[Math.min(index, shortlist.length - 1)];
      (next ?? get('shortlist-title')).focus({ preventScroll: true });
      announce(() => t('announce.removed', { id }));
    });
    remove.setAttribute('aria-label', t('shortlist.remove-aria', { id }));
    const up = button(t('shortlist.move-up'), () => moveShortlist(index, -1));
    up.disabled = index === 0;
    up.setAttribute('aria-label', t('shortlist.up-aria', { id }));
    const down = button(t('shortlist.move-down'), () => moveShortlist(index, 1));
    down.disabled = index === shortlist.length - 1;
    down.setAttribute('aria-label', t('shortlist.down-aria', { id }));
    row.append(site, up, down, remove);
    list.append(row);
  }
  if (list.children.length) target.replaceChildren(list);
  else target.replaceChildren(element('p', 'empty-state', t('shortlist.empty-dataset')));
}

function moveShortlist(index, direction) {
  const other = index + direction;
  [shortlist[index], shortlist[other]] = [shortlist[other], shortlist[index]];
  saveShortlist();
}

function announce(render) {
  const status = get('action-status');
  window.clearTimeout(noticeTimer);
  lastAnnounce = render;
  status.hidden = false;
  status.textContent = render();
  noticeTimer = window.setTimeout(() => { status.hidden = true; lastAnnounce = null; }, 4200);
}

function switchMode(key) {
  if (dataset && key !== mode) priorScores = Object.fromEntries(['a', 'b'].map(slot => [slot, scores.get(compareSlots[slot])?.overall]));
  previousRanks = new Map();
  mode = key;
  factorKey = 'overall';
  rawKey = '';
  for (const control of modeButtons) control.setAttribute('aria-pressed', String(control.dataset.mode === mode));
  renderMetricControls();
  renderWeightControls();
  loadMode();
  announce(() => t('announce.slots-retained'));
}

function applyStaticI18n() {
  for (const el of document.querySelectorAll('[data-i18n]')) {
    el.textContent = t(el.dataset.i18n);
  }
}

function applyLanguage() {
  document.documentElement.lang = lang === 'zh' ? 'zh-Hans' : 'en';
  document.title = t(activeRoute === 'tour' ? 'title.tour' : 'title.map');
  applyStaticI18n();
  get('site-nav').setAttribute('aria-label', t('nav.aria'));
  document.querySelector('.mobile-anchors')?.setAttribute('aria-label', t('mobile.anchors-aria'));
  document.querySelector('.mode-switch')?.setAttribute('aria-label', t('mode.switch-aria'));
  get('presets')?.setAttribute('aria-label', t('weights.presets-heading'));
  get('guide')?.setAttribute('aria-label', t('guide.label'));
  for (const link of navLinks) link.textContent = t(link.dataset.route === 'map' ? 'nav.atlas' : 'nav.tour');
  for (const btn of document.querySelectorAll('.lang-btn')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.lang === lang));
  }
  renderMetricControls();
  paintMap();
  renderRecalculation();
  renderWeightControls();
  renderBoards();
  renderTile();
  renderComparison();
  renderShortlist();
  if (!get('guide').hidden) showGuide();
  if (lastAnnounce && !get('action-status').hidden) {
    get('action-status').textContent = lastAnnounce();
  }
  if (lastShare) {
    get('share-status').textContent = lastShare();
  }
}

function setLang(next) {
  lang = next;
  try { localStorage.setItem(LANG_KEY, lang); } catch {}
  applyLanguage();
}

function showRoute(focusHeading = false) {
  const tour = location.hash === '#/tour';
  const initial = activeRoute === undefined;
  activeRoute = tour ? 'tour' : 'map';
  get('map-page').hidden = tour;
  get('tour-page').hidden = !tour;
  document.title = t(tour ? 'title.tour' : 'title.map');
  document.documentElement.lang = lang === 'zh' ? 'zh-Hans' : 'en';
  get('site-nav').setAttribute('aria-label', t('nav.aria'));
  for (const link of navLinks) {
    link.textContent = t(link.dataset.route === 'map' ? 'nav.atlas' : 'nav.tour');
    if (link.dataset.route === activeRoute) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  applyStaticI18n();
  if (focusHeading) {
    window.scrollTo(0, 0);
    get(tour ? 'tour-title' : 'map-title').focus({ preventScroll: true });
  }
  if (!tour && !loadVersion) {
    initMap();
    switchMode(mode);
  } else if (!tour && !initial && leafletMap) {
    leafletMap.invalidateSize({ pan: false });
    setInitialExtent();
  }
}

const guideSelectors = ['.mode-switch', '.map-sheet', '#tile-panel', '#tile-panel', '#shortlist-panel'];
const guideKeys = ['guide.0', 'guide.1', 'guide.2', 'guide.3', 'guide.4'];

function showGuide() {
  document.querySelectorAll('.guide-highlight').forEach(node => node.classList.remove('guide-highlight'));
  const target = document.querySelector(guideSelectors[guideStep]);
  target.classList.add('guide-highlight');
  if (target.tagName === 'DETAILS') target.open = true;
  get('guide-text').textContent = `${guideStep + 1} / 5 · ${t(guideKeys[guideStep])}`;
  get('guide-next').textContent = guideStep === 4 ? t('guide.done') : t('guide.next');
  get('guide').hidden = false;
}

function closeGuide() {
  get('guide').hidden = true;
  document.querySelectorAll('.guide-highlight').forEach(node => node.classList.remove('guide-highlight'));
  try { localStorage.setItem('wattwhere.guide.seen', '1'); } catch {}
}

function resetView() {
  if (!leafletMap || !tileLayer?.getBounds().isValid()) return;
  const zoom = leafletMap.getBoundsZoom(tileLayer.getBounds(), false, [28, 28]);
  leafletMap.setView(IRELAND, Math.min(7, zoom), { animate: false });
}

for (const control of modeButtons) {
  control.addEventListener('click', () => {
    if (control.dataset.mode !== mode) switchMode(control.dataset.mode);
  });
}
subMetricSelect.addEventListener('change', () => {
  const raw = subMetricSelect.value;
  const factor = set().factors.find(item => item.subMetrics.some(metric => metric.key === raw));
  setMetric(factor?.key ?? factorKey, raw);
});
get('retry-data').addEventListener('click', loadMode);
get('close-tile').addEventListener('click', () => closeTile());
get('clear-comparison').addEventListener('click', () => {
  compareSlots.a = null;
  compareSlots.b = null;
  saveCompareSlots();
  syncTileActions();
  renderComparison();
  get('comparison-title').focus({ preventScroll: true });
});
get('guide-replay').addEventListener('click', () => { guideStep = 0; showGuide(); });
get('reset-view').addEventListener('click', resetView);
get('guide-next').addEventListener('click', () => { if (guideStep === 4) closeGuide(); else { guideStep++; showGuide(); } });
get('guide-skip').addEventListener('click', closeGuide);
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !get('guide').hidden) closeGuide();
});
get('share-view').addEventListener('click', async () => {
  const state = { mode, weights: weightByMode, selectedId, shortlist };
  const url = `${location.href.split('#')[0]}#view=${encodeURIComponent(JSON.stringify(state))}`;
  try {
    await navigator.clipboard.writeText(url);
    lastShare = () => t('announce.share-copied');
    get('share-status').textContent = lastShare();
  } catch {
    lastShare = () => t('announce.share-manual', { url });
    get('share-status').textContent = lastShare();
  }
});
for (const btn of document.querySelectorAll('.lang-btn')) {
  btn.addEventListener('click', () => setLang(btn.dataset.lang));
}

function restoreView() {
  if (!location.hash.startsWith('#view=')) return;
  try {
    const state = JSON.parse(decodeURIComponent(location.hash.slice(6)));
    if (!['datacentre', 'ev'].includes(state.mode)) return;
    for (const key of ['datacentre', 'ev']) for (const factor of FACTOR_SETS[key].factors) {
      const value = state.weights?.[key]?.[factor.key];
      if (Number.isFinite(value) && value >= 0 && value <= 100) weightByMode[key][factor.key] = value;
    }
    mode = state.mode;
    if (typeof state.selectedId === 'string' && /^WW-\d{4}$/.test(state.selectedId)) selectedId = state.selectedId;
    if (Array.isArray(state.shortlist)) {
      shortlist = [...new Set(state.shortlist.filter(id => typeof id === 'string' && /^WW-\d{4}$/.test(id)))].slice(0, SHORTLIST_LIMIT);
      saveShortlist();
    }
  } catch { announce(() => t('announce.restore-fail')); }
}

for (const panel of document.querySelectorAll('.mobile-panel')) if (narrow.matches) panel.open = false;
for (const link of document.querySelectorAll('.mobile-anchors a')) link.addEventListener('click', event => {
  event.preventDefault();
  const panel = document.querySelector(link.getAttribute('href'));
  panel.open = true;
  panel.scrollIntoView({ block: 'start' });
});
restoreView();
window.addEventListener('hashchange', () => showRoute(true));
showRoute();
applyLanguage();
try { if (!localStorage.getItem('wattwhere.guide.seen')) showGuide(); } catch { showGuide(); }
