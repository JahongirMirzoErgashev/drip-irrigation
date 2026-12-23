import { addDays, diffDays, month } from './dates.mjs';
import { et0Factor } from './atmos.mjs';

export const CLIMATE_BY_ID = Object.freeze({
  toshkent: Object.freeze({
    id: 'toshkent',
    name: 'Toshkent',
    lat: 41.02,
    lon: 69.2,
    et0: Object.freeze([0.96, 1.52, 2.51, 3.75, 5.38, 6.95, 7.47, 6.52, 4.75, 2.66, 1.39, 0.85]),
    rain: Object.freeze([39.3, 53.3, 85.8, 58.2, 49.8, 10.4, 1.8, 4.8, 4.0, 31.0, 44.5, 48.2]),
  }),
  sirdaryo: Object.freeze({
    id: 'sirdaryo',
    name: 'Sirdaryo',
    lat: 40.46,
    lon: 68.67,
    et0: Object.freeze([1.25, 1.78, 2.69, 3.88, 5.43, 6.94, 7.41, 6.49, 4.71, 2.74, 1.63, 1.19]),
    rain: Object.freeze([31.7, 45.0, 79.1, 50.7, 35.1, 4.7, 1.6, 3.7, 3.6, 38.3, 33.2, 42.5]),
  }),
  navoiy: Object.freeze({
    id: 'navoiy',
    name: 'Navoiy',
    lat: 40.11,
    lon: 65.29,
    et0: Object.freeze([1.36, 1.88, 3.07, 4.63, 6.53, 8.48, 9.51, 7.91, 5.76, 3.45, 1.95, 1.33]),
    rain: Object.freeze([32.6, 39.3, 44.9, 35.2, 24.4, 1.9, 0.0, 0.2, 0.9, 12.9, 17.9, 17.5]),
  }),
  xorazm: Object.freeze({
    id: 'xorazm',
    name: 'Xorazm',
    lat: 41.51,
    lon: 60.56,
    et0: Object.freeze([0.99, 1.62, 3.01, 4.93, 6.47, 7.91, 8.4, 7.45, 5.48, 3.2, 1.65, 0.9]),
    rain: Object.freeze([10.5, 10.9, 18.7, 13.6, 12.0, 4.7, 1.2, 0.7, 2.7, 5.1, 8.9, 9.1]),
  }),
  andijon: Object.freeze({
    id: 'andijon',
    name: 'Andijon',
    lat: 40.81,
    lon: 72.36,
    et0: Object.freeze([0.95, 1.47, 2.5, 3.89, 5.34, 6.66, 7.0, 6.18, 4.64, 2.46, 1.31, 0.8]),
    rain: Object.freeze([20.1, 32.3, 54.1, 52.9, 63.9, 24.7, 13.1, 8.8, 15.0, 41.3, 30.4, 32.9]),
  }),
  jizzax: Object.freeze({
    id: 'jizzax',
    name: 'Jizzax',
    lat: 40.18,
    lon: 67.91,
    et0: Object.freeze([0.97, 1.46, 2.32, 3.59, 5.08, 6.54, 7.16, 6.32, 4.57, 2.61, 1.39, 0.86]),
    rain: Object.freeze([37.8, 47.2, 76.4, 50.1, 38.1, 5.2, 0.6, 2.8, 4.3, 29.4, 29.9, 40.9]),
  }),
  qashqadaryo: Object.freeze({
    id: 'qashqadaryo',
    name: 'Qashqadaryo',
    lat: 38.91,
    lon: 65.75,
    et0: Object.freeze([1.35, 1.92, 3.03, 4.48, 6.18, 8.37, 9.74, 7.93, 5.52, 3.28, 1.81, 1.28]),
    rain: Object.freeze([35.8, 41.3, 50.8, 35.9, 33.7, 1.5, 0.1, 0.3, 2.0, 17.0, 22.7, 26.0]),
  }),
  qoraqalpogiston: Object.freeze({
    id: 'qoraqalpogiston',
    name: 'Qoraqalpog\u2018iston',
    lat: 42.43,
    lon: 59.6,
    et0: Object.freeze([0.89, 1.48, 2.84, 4.92, 6.67, 8.29, 8.61, 7.63, 5.59, 3.1, 1.57, 0.83]),
    rain: Object.freeze([10.0, 11.4, 22.6, 16.3, 21.3, 3.6, 2.4, 1.1, 6.8, 8.8, 8.2, 9.4]),
  }),
  fargona: Object.freeze({
    id: 'fargona',
    name: 'Farg\u2018ona',
    lat: 40.39,
    lon: 71.37,
    et0: Object.freeze([0.94, 1.5, 2.59, 4.05, 5.6, 6.69, 7.28, 6.65, 4.93, 2.53, 1.35, 0.79]),
    rain: Object.freeze([15.5, 22.3, 40.3, 26.2, 24.4, 11.1, 6.6, 4.2, 8.0, 29.2, 23.6, 22.3]),
  }),
  samarqand: Object.freeze({
    id: 'samarqand',
    name: 'Samarqand',
    lat: 39.68,
    lon: 66.88,
    et0: Object.freeze([1.23, 1.67, 2.53, 3.88, 5.55, 7.35, 8.05, 6.98, 5.49, 3.19, 1.71, 1.17]),
    rain: Object.freeze([54.0, 61.6, 90.8, 65.1, 56.6, 6.6, 0.5, 2.0, 4.6, 28.0, 36.9, 43.5]),
  }),
  surxondaryo: Object.freeze({
    id: 'surxondaryo',
    name: 'Surxondaryo',
    lat: 37.5,
    lon: 67.35,
    et0: Object.freeze([1.46, 2.15, 3.48, 5.14, 7.01, 8.66, 9.19, 8.07, 5.94, 3.68, 1.98, 1.37]),
    rain: Object.freeze([23.7, 30.9, 38.7, 26.6, 14.7, 2.0, 0.0, 0.2, 0.6, 7.0, 19.5, 14.5]),
  }),
  namangan: Object.freeze({
    id: 'namangan',
    name: 'Namangan',
    lat: 41.02,
    lon: 71.51,
    et0: Object.freeze([0.96, 1.55, 2.67, 4.09, 5.54, 6.93, 7.32, 6.48, 4.87, 2.64, 1.41, 0.82]),
    rain: Object.freeze([23.9, 32.6, 59.7, 53.1, 59.2, 15.2, 10.6, 8.2, 14.5, 43.8, 29.9, 33.9]),
  }),
  buxoro: Object.freeze({
    id: 'buxoro',
    name: 'Buxoro',
    lat: 39.82,
    lon: 64.43,
    et0: Object.freeze([1.23, 1.86, 3.22, 4.88, 6.9, 8.96, 10.27, 8.8, 6.39, 3.56, 1.83, 1.2]),
    rain: Object.freeze([21.3, 30.2, 33.4, 21.0, 16.0, 1.2, 0.0, 0.2, 0.5, 8.5, 12.2, 11.4]),
  }),
});

function resolveRegion(region) {
  let reg = region;
  if (typeof reg === 'string') {
    reg = CLIMATE_BY_ID[reg];
  } else if (reg && typeof reg === 'object' && !Array.isArray(reg.et0) && typeof reg.id === 'string') {
    reg = CLIMATE_BY_ID[reg.id];
  }
  if (
    !reg ||
    typeof reg !== 'object' ||
    !Array.isArray(reg.et0) ||
    reg.et0.length !== 12 ||
    reg.et0.some((v) => typeof v !== 'number' || !Number.isFinite(v) || v < 0)
  ) {
    throw new RangeError('Missing or invalid region');
  }
  return reg;
}

/**
 * Hargreaves reference evapotranspiration (mm/day) with FAO-56 Eq. 21 Ra.
 * @param {{ lat: number, date: string, tmin: number, tmax: number }} params
 * @returns {number}
 */
export function hargreaves(params) {
  if (!params || typeof params !== 'object') {
    throw new RangeError('Invalid hargreaves arguments');
  }
  const { lat, date, tmin, tmax } = params;
  if (typeof lat !== 'number' || !Number.isFinite(lat) || lat < -90 || lat > 90) {
    throw new RangeError('Invalid latitude');
  }
  if (
    typeof tmin !== 'number' ||
    !Number.isFinite(tmin) ||
    typeof tmax !== 'number' ||
    !Number.isFinite(tmax) ||
    tmax < tmin
  ) {
    throw new RangeError('Invalid tmin/tmax');
  }
  const year = date.slice(0, 4);
  const j = diffDays(`${year}-01-01`, date) + 1;
  const phi = (lat * Math.PI) / 180;
  const dr = 1 + 0.033 * Math.cos((2 * Math.PI * j) / 365);
  const delta = 0.409 * Math.sin((2 * Math.PI * j) / 365 - 1.39);
  const cosWs = Math.max(-1, Math.min(1, -Math.tan(phi) * Math.tan(delta)));
  const ws = Math.acos(cosWs);
  const ra =
    ((24 * 60) / Math.PI) *
    0.0820 *
    dr *
    (ws * Math.sin(phi) * Math.sin(delta) + Math.cos(phi) * Math.cos(delta) * Math.sin(ws));
  const tmean = (tmax + tmin) / 2;
  return Math.max(0, 0.0023 * (tmean + 17.8) * Math.sqrt(tmax - tmin) * ra * 0.408);
}

/**
 * Parse Open-Meteo daily response JSON into engine weather entries.
 * @param {object} json
 * @param {string} today
 * @returns {Array<{ date: string, et0: number, rain: number, rainProb: number|null, source: 'forecast'|'model' }>}
 */
export function parseOpenMeteo(json, today) {
  diffDays(today, today);
  if (!json || typeof json !== 'object' || !json.daily || !Array.isArray(json.daily.time)) {
    throw new RangeError('Invalid Open-Meteo JSON');
  }

  const { daily } = json;
  const times = daily.time;
  const et0Arr = daily.et0_fao_evapotranspiration;
  const rainArr = daily.precipitation_sum;
  const probArr = daily.precipitation_probability_max;
  const tmaxArr = daily.temperature_2m_max;
  const tminArr = daily.temperature_2m_min;

  const out = [];
  for (let i = 0; i < times.length; i += 1) {
    const date = times[i];
    const dDiff = diffDays(today, date);
    const source = dDiff > 0 ? 'forecast' : 'model';

    let et0 = et0Arr ? et0Arr[i] : null;
    if (et0 === null || et0 === undefined) {
      const tmin = tminArr ? tminArr[i] : null;
      const tmax = tmaxArr ? tmaxArr[i] : null;
      if (
        typeof tmin === 'number' &&
        Number.isFinite(tmin) &&
        typeof tmax === 'number' &&
        Number.isFinite(tmax)
      ) {
        et0 = hargreaves({ lat: json.latitude, date, tmin, tmax });
      } else {
        continue;
      }
    } else if (typeof et0 !== 'number' || !Number.isFinite(et0) || et0 < 0) {
      throw new RangeError(`Invalid et0 for ${date}`);
    }

    const rawRain = rainArr ? rainArr[i] : null;
    const rain = rawRain === null || rawRain === undefined ? 0 : rawRain;
    if (typeof rain !== 'number' || !Number.isFinite(rain) || rain < 0) {
      throw new RangeError(`Invalid rain for ${date}`);
    }

    const rawProb = probArr ? probArr[i] : null;
    let rainProb = null;
    if (rawProb !== null && rawProb !== undefined) {
      if (typeof rawProb !== 'number' || !Number.isFinite(rawProb) || rawProb < 0 || rawProb > 100) {
        throw new RangeError(`Invalid rainProb for ${date}`);
      }
      rainProb = rawProb;
    }

    out.push({ date, et0, rain, rainProb, source });
  }
  return out;
}

/**
 * Monthly climate fallback day (no rain assumed).
 * @param {object|string} region
 * @param {string} date
 * @returns {{ date: string, et0: number, rain: number, rainProb: null, source: 'climate' }}
 */
export function climateDay(region, date) {
  const reg = resolveRegion(region);
  const m = month(date);
  const factor = et0Factor(reg.id ?? null, m);
  return {
    date,
    et0: reg.et0[m - 1] * factor,
    rain: 0,
    rainProb: null,
    source: 'climate',
  };
}

/**
 * Build a gap-free daily weather array from `from` to `to` inclusive,
 * filling missing days with `climateDay(region, date)`.
 * @param {Array<object>} days
 * @param {object|string|null|undefined} region
 * @param {string} from
 * @param {string} to
 * @returns {Array<{ date: string, et0: number, rain: number, rainProb: number|null, source: string }>}
 */
export function weatherSeries(days, region, from, to) {
  const span = diffDays(from, to);
  if (days !== null && days !== undefined && !Array.isArray(days)) {
    throw new RangeError('weather days must be an array');
  }
  if (region !== null && region !== undefined) {
    resolveRegion(region);
  }

  const byDate = new Map();
  if (days) {
    for (const day of days) {
      if (!day || typeof day !== 'object') {
        throw new RangeError('Invalid weather day entry');
      }
      diffDays(day.date, day.date);
      if (typeof day.et0 !== 'number' || !Number.isFinite(day.et0) || day.et0 < 0) {
        throw new RangeError(`Invalid et0 for ${day.date}`);
      }
      const rain = day.rain === null || day.rain === undefined ? 0 : day.rain;
      if (typeof rain !== 'number' || !Number.isFinite(rain) || rain < 0) {
        throw new RangeError(`Invalid rain for ${day.date}`);
      }
      const rainProb = day.rainProb === null || day.rainProb === undefined ? null : day.rainProb;
      if (
        rainProb !== null &&
        (typeof rainProb !== 'number' || !Number.isFinite(rainProb) || rainProb < 0 || rainProb > 100)
      ) {
        throw new RangeError(`Invalid rainProb for ${day.date}`);
      }
      const source = typeof day.source === 'string' ? day.source : 'model';
      const normalized = {
        ...day,
        date: day.date,
        et0: day.et0,
        rain,
        rainProb,
        source,
      };
      const existing = byDate.get(day.date);
      if (!existing || existing.source === 'climate' || source !== 'climate') {
        byDate.set(day.date, normalized);
      }
    }
  }

  if (span < 0) {
    return [];
  }

  const result = [];
  for (let i = 0; i <= span; i += 1) {
    const d = addDays(from, i);
    const hit = byDate.get(d);
    if (hit) {
      result.push({ ...hit });
    } else {
      result.push(climateDay(region, d));
    }
  }
  return result;
}
