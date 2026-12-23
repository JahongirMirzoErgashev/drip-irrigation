import { diffDays } from './dates.mjs';

const EARTH_RADIUS_M = 6_371_000;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const CLEAR_SCL_CLASSES = new Set([4, 5, 6, 7]);
const STATS_EXPRESSION = '(B08_b1-B04_b1)/(B08_b1+B04_b1-2000);(B08_b1-B11_b1)/(B08_b1+B11_b1-2000);SCL_b1';
const VIGOUR_RANGES = Object.freeze({
  ini: Object.freeze([0.05, 0.35]),
  dev: Object.freeze([0.2, 0.75]),
  mid: Object.freeze([0.5, 0.95]),
  late: Object.freeze([0.3, 0.9]),
});

function validateLatLon(lat, lon) {
  if (typeof lat !== 'number' || !Number.isFinite(lat) || lat < -90 || lat > 90) {
    throw new RangeError('Latitude must be in [-90, 90]');
  }
  if (typeof lon !== 'number' || !Number.isFinite(lon) || lon < -180 || lon > 180) {
    throw new RangeError('Longitude must be in [-180, 180]');
  }
}

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

/**
 * GeoJSON Feature polygon for a square of `areaHa` centered on (lat, lon),
 * with side length shrunk by 10% (factor 0.9).
 * @param {number} lat
 * @param {number} lon
 * @param {number} areaHa
 * @returns {object}
 */
export function fieldBox(lat, lon, areaHa) {
  validateLatLon(lat, lon);
  if (typeof areaHa !== 'number' || !Number.isFinite(areaHa) || areaHa <= 0) {
    throw new RangeError('areaHa must be > 0');
  }
  const sideM = Math.sqrt(areaHa * 10000) * 0.9;
  const halfM = sideM / 2;
  const dLat = (halfM / EARTH_RADIUS_M) * RAD_TO_DEG;
  const cosLat = Math.max(1e-6, Math.cos(lat * DEG_TO_RAD));
  const dLon = dLat / cosLat;

  const minLat = Math.max(-90, lat - dLat);
  const maxLat = Math.min(90, lat + dLat);
  const minLon = lon - dLon;
  const maxLon = lon + dLon;

  return {
    type: 'Feature',
    properties: {},
    geometry: {
      type: 'Polygon',
      coordinates: [[
        [minLon, minLat],
        [maxLon, minLat],
        [maxLon, maxLat],
        [minLon, maxLat],
        [minLon, minLat],
      ]],
    },
  };
}

/**
 * Build Microsoft Planetary Computer STAC search request for Sentinel-2 L2A scenes.
 * @param {number} lat
 * @param {number} lon
 * @param {string} from
 * @param {string} to
 * @returns {{ url: string, body: object }}
 */
export function stacRequest(lat, lon, from, to) {
  validateLatLon(lat, lon);
  if (diffDays(from, to) < 0) {
    throw new RangeError('from date must be <= to date');
  }
  return {
    url: 'https://planetarycomputer.microsoft.com/api/stac/v1/search',
    body: {
      collections: ['sentinel-2-l2a'],
      intersects: {
        type: 'Point',
        coordinates: [lon, lat],
      },
      datetime: `${from}T00:00:00Z/${to}T23:59:59Z`,
      query: {
        'eo:cloud_cover': { lt: 40 },
      },
      sortby: [{ field: 'properties.datetime', direction: 'desc' }],
      limit: 8,
    },
  };
}

/**
 * Build Planetary Computer Titiler statistics URL for NDVI, NDMI, and SCL.
 * @param {string} itemId
 * @returns {string}
 */
export function statsUrl(itemId) {
  if (typeof itemId !== 'string' || itemId.trim().length === 0) {
    throw new RangeError('itemId must be a non-empty string');
  }
  const url = new URL('https://planetarycomputer.microsoft.com/api/data/v1/item/statistics');
  url.searchParams.set('collection', 'sentinel-2-l2a');
  url.searchParams.set('item', itemId);
  url.searchParams.set('expression', STATS_EXPRESSION);
  url.searchParams.set('asset_as_band', 'false');
  return url.toString();
}

/** Build a field-clipped statistics request. The caller serializes the GeoJSON body. */
export function statsRequest(itemId, feature) {
  if (feature?.type !== 'Feature' || feature.geometry?.type !== 'Polygon') {
    throw new RangeError('Expected a GeoJSON Polygon Feature');
  }
  return {
    url: statsUrl(itemId),
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: feature,
  };
}

/**
 * Pick at most one Sentinel-2 item per date (preferring lowest cloud cover).
 * @param {object} stacJson
 * @returns {Array<{ id: string, date: string, cloud: number|null }>}
 */
export function pickItems(stacJson) {
  if (!stacJson || typeof stacJson !== 'object' || !Array.isArray(stacJson.features)) {
    throw new RangeError('Invalid STAC response JSON');
  }
  const byDate = new Map();
  for (const feat of stacJson.features) {
    if (!feat || typeof feat !== 'object' || typeof feat.id !== 'string' || feat.id.length === 0) {
      throw new RangeError('Invalid STAC feature');
    }
    const dt = feat.properties?.datetime;
    if (typeof dt !== 'string' || dt.length < 10) {
      throw new RangeError('STAC feature missing datetime');
    }
    const date = dt.slice(0, 10);
    diffDays(date, date);
    const rawCloud = feat.properties?.['eo:cloud_cover'];
    const cloud = rawCloud === null || rawCloud === undefined ? null : rawCloud;
    if (cloud !== null && (typeof cloud !== 'number' || !Number.isFinite(cloud) || cloud < 0)) {
      throw new RangeError(`Invalid cloud cover for ${feat.id}`);
    }

    const existing = byDate.get(date);
    if (!existing) {
      byDate.set(date, { id: feat.id, date, cloud });
    } else {
      const existingCloud = existing.cloud ?? Infinity;
      const curCloud = cloud ?? Infinity;
      if (curCloud < existingCloud) {
        byDate.set(date, { id: feat.id, date, cloud });
      }
    }
  }

  return [...byDate.values()].sort((a, b) => diffDays(a.date, b.date));
}

function isSclClass(value) {
  return Number.isInteger(value) && value >= 0 && value <= 11;
}

function sclMajorityValue(sclBand) {
  if (!sclBand || typeof sclBand !== 'object') {
    return null;
  }
  if (isSclClass(sclBand.majority)) {
    return sclBand.majority;
  }
  if (
    Array.isArray(sclBand.histogram) &&
    sclBand.histogram.length === 2 &&
    Array.isArray(sclBand.histogram[0]) &&
    Array.isArray(sclBand.histogram[1]) &&
    sclBand.histogram[0].length === sclBand.histogram[1].length &&
    sclBand.histogram[0].length > 0
  ) {
    const counts = sclBand.histogram[0];
    const values = sclBand.histogram[1];
    let bestCount = 0;
    let bestValue = null;
    for (let i = 0; i < counts.length; i += 1) {
      const count = counts[i];
      if (!Number.isInteger(count) || count < 0) return null;
      if (count === 0) continue;
      if (!isSclClass(values[i])) return null;
      if (count > bestCount) {
        bestCount = count;
        bestValue = values[i];
      } else if (count === bestCount) {
        bestValue = null;
      }
    }
    return bestValue;
  }
  return null;
}

export function hasCloudEvidence(json) {
  const stats=json?.properties?.statistics ?? json?.statistics ?? json;
  const band=stats?.b3 ?? stats?.[STATS_EXPRESSION.split(';')[2]];
  return !!band && [8,9,10].includes(sclMajorityValue(band));
}

/**
 * Parse Titiler item/statistics JSON for NDVI, NDMI, and SCL cloud-free flag.
 * Returns null if statistics are absent.
 * @param {object} json
 * @returns {{ ndvi: number, ndmi: number, clear: boolean }|null}
 */
export function parseStats(json) {
  if (!json || typeof json !== 'object') {
    throw new RangeError('Invalid satellite stats JSON');
  }
  const stats = json.properties?.statistics ?? json.statistics ?? json;
  if (!stats || typeof stats !== 'object' || Array.isArray(stats)) {
    return null;
  }
  const [ndviKey, ndmiKey, sclKey] = STATS_EXPRESSION.split(';');
  const [ndviBand, ndmiBand, sclBand] = stats.b1 && stats.b2 && stats.b3
    ? [stats.b1, stats.b2, stats.b3]
    : [stats[ndviKey], stats[ndmiKey], stats[sclKey]];

  if (
    !ndviBand ||
    typeof ndviBand.mean !== 'number' ||
    !Number.isFinite(ndviBand.mean) ||
    !ndmiBand ||
    typeof ndmiBand.mean !== 'number' ||
    !Number.isFinite(ndmiBand.mean)
  ) {
    return null;
  }

  const sclMaj = sclMajorityValue(sclBand);
  const clear = sclMaj !== null && CLEAR_SCL_CLASSES.has(sclMaj);

  return {
    ndvi: clamp(ndviBand.mean, -1, 1),
    ndmi: clamp(ndmiBand.mean, -1, 1),
    clear,
  };
}

/**
 * Compare observed NDVI against expected range for the current crop stage.
 * Advisory hint only; never affects water volume.
 * @param {{ ndvi: number|null|undefined, stage: string|null|undefined, cropPerennial?: boolean }} params
 * @returns {'ahead'|'normal'|'behind'|'unknown'}
 */
export function vigour(params) {
  if (!params || typeof params !== 'object') {
    throw new RangeError('Missing vigour parameters');
  }
  const { ndvi, stage } = params;
  if (ndvi === null || ndvi === undefined || stage === null || stage === undefined) {
    return 'unknown';
  }
  if (typeof ndvi !== 'number' || !Number.isFinite(ndvi) || ndvi < -1 || ndvi > 1) {
    throw new RangeError('ndvi must be in [-1, 1]');
  }
  const range = VIGOUR_RANGES[stage];
  if (!range) {
    throw new RangeError(`Invalid crop stage: ${stage}`);
  }
  if (ndvi < range[0]) {
    return 'behind';
  }
  if (ndvi > range[1]) {
    return 'ahead';
  }
  return 'normal';
}
