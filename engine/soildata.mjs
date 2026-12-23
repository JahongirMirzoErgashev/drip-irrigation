const EARTH_RADIUS_KM = 6371;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const OFFSET_KM = 3;

const PROPERTIES = Object.freeze([
  'clay',
  'sand',
  'silt',
  'phh2o',
  'soc',
  'nitrogen',
  'cec',
  'cfvo',
  'bdod',
]);
const DEPTHS = Object.freeze(['0-5cm', '5-15cm', '15-30cm', '30-60cm']);
const DEFAULT_D_FACTORS = Object.freeze({
  clay: 10,
  sand: 10,
  silt: 10,
  phh2o: 10,
  soc: 10,
  nitrogen: 100,
  cec: 10,
  cfvo: 10,
  bdod: 100,
});

const TEXTURE_TO_SOIL_ID = Object.freeze({
  sand: 'sand',
  'loamy sand': 'sand',
  'sandy loam': 'sandy_loam',
  loam: 'loam',
  'sandy clay loam': 'loam',
  'silt loam': 'silt_loam',
  silt: 'silt_loam',
  'clay loam': 'silty_clay_loam',
  'silty clay loam': 'silty_clay_loam',
  'sandy clay': 'silty_clay_loam',
  clay: 'clay',
  'silty clay': 'clay',
});

function validateLatLon(lat, lon) {
  if (typeof lat !== 'number' || !Number.isFinite(lat) || lat < -90 || lat > 90) {
    throw new RangeError('Latitude must be in [-90, 90]');
  }
  if (typeof lon !== 'number' || !Number.isFinite(lon) || lon < -180 || lon > 180) {
    throw new RangeError('Longitude must be in [-180, 180]');
  }
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const dLat = (lat2 - lat1) * DEG_TO_RAD;
  const dLon = (lon2 - lon1) * DEG_TO_RAD;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * DEG_TO_RAD) * Math.cos(lat2 * DEG_TO_RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
}

function wrapLon(lon) {
  let x = ((lon + 180) % 360 + 360) % 360 - 180;
  if (x === -180 && lon > 0) {
    x = 180;
  }
  return x;
}

/**
 * Five query points for SoilGrids 2.0: the center and ~3 km N, E, S, W.
 * @param {number} lat
 * @param {number} lon
 * @returns {Array<{ lat: number, lon: number, distanceKm: number }>}
 */
export function soilGridPoints(lat, lon) {
  validateLatLon(lat, lon);
  const dLat = (OFFSET_KM / EARTH_RADIUS_KM) * RAD_TO_DEG;
  const cosLat = Math.max(1e-6, Math.cos(lat * DEG_TO_RAD));
  const dLon = dLat / cosLat;

  const raw = [
    [lat, lon],
    [Math.min(90, lat + dLat), lon],
    [lat, wrapLon(lon + dLon)],
    [Math.max(-90, lat - dLat), lon],
    [lat, wrapLon(lon - dLon)],
  ];

  return raw.map(([pLat, pLon], idx) => ({
    lat: pLat,
    lon: pLon,
    distanceKm: idx === 0 ? 0 : haversineKm(lat, lon, pLat, pLon),
  }));
}

/**
 * Build ISRIC SoilGrids v2.0 query URL for 0-60 cm properties.
 * @param {number} lat
 * @param {number} lon
 * @returns {string}
 */
export function soilGridUrl(lat, lon) {
  validateLatLon(lat, lon);
  const url = new URL('https://rest.isric.org/soilgrids/v2.0/properties/query');
  url.searchParams.set('lat', String(lat));
  url.searchParams.set('lon', String(lon));
  for (const prop of PROPERTIES) {
    url.searchParams.append('property', prop);
  }
  for (const depth of DEPTHS) {
    url.searchParams.append('depth', depth);
  }
  url.searchParams.set('value', 'mean');
  return url.toString();
}

function depthThickness(depthObj) {
  const overlap = (top, bottom) => Math.max(0, Math.min(60, bottom) - Math.max(0, top));
  if (
    depthObj.range &&
    typeof depthObj.range.top_depth === 'number' &&
    typeof depthObj.range.bottom_depth === 'number' &&
    Number.isFinite(depthObj.range.top_depth) &&
    Number.isFinite(depthObj.range.bottom_depth)
  ) {
    const { top_depth: top, bottom_depth: bottom } = depthObj.range;
    if (top < bottom) {
      return overlap(top, bottom);
    }
  }
  if (typeof depthObj.label === 'string') {
    const m = /^(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)cm$/.exec(depthObj.label);
    if (m) {
      return overlap(Number(m[1]), Number(m[2]));
    }
  }
  return null;
}

function weightedLayerMean(layer) {
  if (!layer || typeof layer !== 'object' || !Array.isArray(layer.depths)) {
    return null;
  }
  const dFactorRaw = layer.unit_measure?.d_factor;
  const dFactor =
    typeof dFactorRaw === 'number' && Number.isFinite(dFactorRaw) && dFactorRaw > 0
      ? dFactorRaw
      : DEFAULT_D_FACTORS[layer.name] ?? 1;

  let weightedSum = 0;
  let totalThickness = 0;
  for (const d of layer.depths) {
    if (!d || typeof d !== 'object') {
      continue;
    }
    const thickness = depthThickness(d);
    if (!thickness) continue;
    const raw = d.values?.mean;
    if (raw === null || raw === undefined) {
      continue;
    }
    if (typeof raw !== 'number' || !Number.isFinite(raw)) {
      throw new RangeError(`Invalid SoilGrids mean value for ${layer.name}`);
    }
    weightedSum += (raw / dFactor) * thickness;
    totalThickness += thickness;
  }
  return totalThickness > 0 ? weightedSum / totalThickness : null;
}

function usdaTexture(clayPct, sandPct, siltPct) {
  const sum = clayPct + sandPct + siltPct;
  if (!(sum > 0)) {
    throw new RangeError('Soil texture fractions must sum to > 0');
  }
  const c = (clayPct / sum) * 100;
  const sa = (sandPct / sum) * 100;
  const si = (siltPct / sum) * 100;

  if (c >= 40 && si >= 40) {
    return 'silty clay';
  }
  if (c >= 40 && sa <= 45) {
    return 'clay';
  }
  if (c >= 35 && sa > 45) {
    return 'sandy clay';
  }
  if (c >= 27 && c < 40 && sa <= 20) {
    return 'silty clay loam';
  }
  if (c >= 27 && c < 40 && sa > 20 && sa <= 45) {
    return 'clay loam';
  }
  if (c >= 20 && c < 35 && si < 28 && sa > 45) {
    return 'sandy clay loam';
  }
  if (si >= 80 && c < 12) {
    return 'silt';
  }
  if (si >= 50 && c < 27) {
    return 'silt loam';
  }
  if (si + 1.5 * c < 15) {
    return 'sand';
  }
  if (si + 2 * c < 30) {
    return 'loamy sand';
  }
  if ((c >= 7 && c < 20 && sa > 52) || (c < 7 && si < 50)) {
    return 'sandy loam';
  }
  return 'loam';
}

/**
 * Parse a SoilGrids v2.0 properties/query JSON payload into 0-60 cm means and texture.
 * @param {object} json
 * @returns {object|null}
 */
export function parseSoilGrids(json) {
  if (!json || typeof json !== 'object' || !json.properties || !Array.isArray(json.properties.layers)) {
    throw new RangeError('Invalid SoilGrids JSON');
  }

  const byName = new Map();
  for (const layer of json.properties.layers) {
    if (layer && typeof layer.name === 'string') {
      byName.set(layer.name, weightedLayerMean(layer));
    }
  }

  const clay = byName.get('clay') ?? null;
  const sand = byName.get('sand') ?? null;
  const silt = byName.get('silt') ?? null;
  if (clay === null || sand === null || silt === null) {
    return null;
  }

  const texture = usdaTexture(clay, sand, silt);
  const soilId = TEXTURE_TO_SOIL_ID[texture];

  return {
    clay,
    sand,
    silt,
    ph: byName.get('phh2o') ?? null,
    socGkg: byName.get('soc') ?? null,
    nitrogenGkg: byName.get('nitrogen') ?? null,
    cecCmolKg: byName.get('cec') ?? null,
    stonePct: byName.get('cfvo') ?? null,
    bulkDensity: byName.get('bdod') ?? null,
    texture,
    soilId,
  };
}

/**
 * Return advisory soil issue codes from a parsed SoilGrids record.
 * @param {object|null|undefined} parsed
 * @returns {Array<string>}
 */
export function soilNotes(parsed) {
  if (parsed === null || parsed === undefined) {
    return [];
  }
  if (typeof parsed !== 'object') {
    throw new RangeError('Invalid parsed SoilGrids object');
  }
  const codes = [];
  if (parsed.ph !== null && parsed.ph !== undefined) {
    if (typeof parsed.ph !== 'number' || !Number.isFinite(parsed.ph)) {
      throw new RangeError('Invalid soil pH');
    }
    if (parsed.ph >= 8.5) {
      codes.push('alkaline');
    } else if (parsed.ph >= 7.8) {
      codes.push('high_ph');
    }
  }
  if (parsed.socGkg !== null && parsed.socGkg !== undefined) {
    if (typeof parsed.socGkg !== 'number' || !Number.isFinite(parsed.socGkg)) {
      throw new RangeError('Invalid soil socGkg');
    }
    if (parsed.socGkg < 8) {
      codes.push('low_humus');
    }
  }
  if (parsed.stonePct !== null && parsed.stonePct !== undefined) {
    if (typeof parsed.stonePct !== 'number' || !Number.isFinite(parsed.stonePct)) {
      throw new RangeError('Invalid soil stonePct');
    }
    if (parsed.stonePct >= 15) {
      codes.push('stony');
    }
  }
  return codes;
}
