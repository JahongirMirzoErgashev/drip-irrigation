import { addDays, diffDays, month } from './dates.mjs';

const FERGANA_VALLEY_REGIONS = new Set(['fargona', 'andijon', 'namangan']);
const FERGANA_ET0_FACTORS = Object.freeze({
  5: 0.90,
  6: 0.87,
  7: 0.84,
  8: 0.90,
});

/**
 * Station calibration factor for ERA5-derived ET0 in the Fergana valley (Amendment B2).
 * Returns 0.90 (May), 0.87 (Jun), 0.84 (Jul), 0.90 (Aug) for fargona/andijon/namangan;
 * 1 for all other months, other regions, or null.
 * @param {string|object|null|undefined} regionId
 * @param {number} month1to12
 * @returns {number}
 */
export function et0Factor(regionId, month1to12) {
  if (!Number.isInteger(month1to12) || month1to12 < 1 || month1to12 > 12) {
    throw new RangeError(`Invalid month: ${month1to12}`);
  }
  let id = null;
  if (regionId !== null && regionId !== undefined) {
    if (typeof regionId === 'string') {
      id = regionId;
    } else if (
      typeof regionId === 'object' &&
      (regionId.id === null || regionId.id === undefined || typeof regionId.id === 'string')
    ) {
      id = regionId.id ?? null;
    } else {
      throw new RangeError('Invalid regionId');
    }
  }
  if (id && FERGANA_VALLEY_REGIONS.has(id)) {
    return FERGANA_ET0_FACTORS[month1to12] ?? 1;
  }
  return 1;
}

const TIME_RE = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/;
const HOUR_PREF = Object.freeze([
  20, 21, 22, 23, 19, 18, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17,
]);

const BASE_DAILY_VARS = Object.freeze([
  'et0_fao_evapotranspiration',
  'precipitation_sum',
  'precipitation_probability_max',
  'temperature_2m_min',
  'temperature_2m_max',
  'temperature_2m_mean',
  'shortwave_radiation_sum',
  'relative_humidity_2m_mean',
]);

function optNum(arr, idx, label, min = -Infinity, max = Infinity) {
  if (!arr) {
    return null;
  }
  const v = arr[idx];
  if (v === null || v === undefined) {
    return null;
  }
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) {
    throw new RangeError(`Invalid ${label}: ${v}`);
  }
  return v;
}

function median(values) {
  if (values.length === 0) {
    return null;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function meanOf(values) {
  if (values.length === 0) {
    return null;
  }
  let s = 0;
  for (const v of values) {
    s += v;
  }
  return s / values.length;
}

/**
 * Parse Open-Meteo hourly JSON response. Drops rows whose temperature is null.
 * @param {object} json
 * @param {{ regionId?: string|object|null }} [opts]
 * @returns {Array<{ date: string, hour: number, temp: number, rh: number|null, vpd: number|null, et0: number|null, rad: number|null, wind: number|null, rain: number|null, rainProb: number|null, soilT: number|null }>}
 */
export function parseHourly(json, opts = {}) {
  if (!json || typeof json !== 'object' || !json.hourly || !Array.isArray(json.hourly.time)) {
    throw new RangeError('Invalid Open-Meteo hourly JSON');
  }
  if (opts != null && typeof opts !== 'object') {
    throw new RangeError('Invalid parseHourly options');
  }
  const h = json.hourly;
  const times = h.time;
  const tempArr = h.temperature_2m;
  if (!Array.isArray(tempArr)) {
    return [];
  }

  const timeIndex = new Map(times.map((t, i) => [typeof t === 'string' ? t.slice(0, 16) : null, i]));
  const out = [];
  for (let i = 0; i < times.length; i += 1) {
    const tStr = times[i];
    if (typeof tStr !== 'string') {
      throw new RangeError('Invalid hourly time entry');
    }
    const m = TIME_RE.exec(tStr);
    if (!m) {
      throw new RangeError(`Malformed hourly timestamp: ${tStr}`);
    }
    const date = m[1];
    diffDays(date, date);
    const hour = Number(m[2]);
    const minute = Number(m[3]);
    if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
      throw new RangeError(`Invalid hourly timestamp time: ${tStr}`);
    }

    const temp = optNum(tempArr, i, 'temperature_2m');
    if (temp === null) {
      continue;
    }

    // Fluxes labelled at the end of an interval go on its starting hour.
    const nextDate = hour === 23 && date < '9999-12-31' ? addDays(date, 1) : date;
    const nextHour = String((hour + 1) % 24).padStart(2, '0');
    const fluxIdx = nextDate === date && hour === 23 ? undefined
      : timeIndex.get(`${nextDate}T${nextHour}:${m[3]}`);
    const et0Raw = optNum(h.et0_fao_evapotranspiration, fluxIdx, 'et0_fao_evapotranspiration', 0);
    const factor = et0Factor(opts?.regionId ?? null, month(date));
    out.push({
      date,
      hour,
      temp,
      rh: optNum(h.relative_humidity_2m, i, 'relative_humidity_2m', 0, 100),
      vpd: optNum(h.vapour_pressure_deficit, i, 'vapour_pressure_deficit', 0),
      et0: et0Raw === null ? null : et0Raw * factor,
      ...(opts?.regionId != null ? { et0Raw, et0Factor: factor } : {}),
      rad: optNum(h.shortwave_radiation, fluxIdx, 'shortwave_radiation', 0),
      wind: optNum(h.wind_speed_10m, i, 'wind_speed_10m', 0),
      rain: optNum(h.precipitation, fluxIdx, 'precipitation', 0),
      rainProb: optNum(h.precipitation_probability, fluxIdx, 'precipitation_probability', 0, 100),
      soilT: optNum(h.soil_temperature_6cm, i, 'soil_temperature_6cm'),
    });
  }
  return out;
}

/**
 * Summarize a single day from parsed hourly rows. Returns null if < 20 rows.
 * @param {Array<object>} hours
 * @param {string} date
 * @param {{ regionId?: string|object|null }} [opts]
 * @returns {object|null}
 */
export function daySummary(hours, date, opts = {}) {
  if (!Array.isArray(hours)) {
    throw new RangeError('hours must be an array');
  }
  diffDays(date, date);
  if (opts !== null && opts !== undefined && typeof opts !== 'object') {
    throw new RangeError('Invalid daySummary options');
  }
  const dayRows = [];
  for (const r of hours) {
    if (!r || typeof r !== 'object') {
      throw new RangeError('Invalid hour entry');
    }
    if (r.date === date) {
      if (typeof r.temp !== 'number' || !Number.isFinite(r.temp)) {
        throw new RangeError(`Invalid temp on ${date}`);
      }
      if (!Number.isInteger(r.hour) || r.hour < 0 || r.hour > 23) {
        throw new RangeError(`Invalid hour on ${date}`);
      }
      dayRows.push(r);
    }
  }
  if (dayRows.length < 20) {
    return null;
  }

  dayRows.sort((a, b) => a.hour - b.hour);
  const factor = opts?.regionId != null ? et0Factor(opts.regionId, month(date))
    : dayRows.find((r) => r.et0Factor != null)?.et0Factor ?? 1;
  if (typeof factor !== 'number' || !Number.isFinite(factor) || factor <= 0) {
    throw new RangeError(`Invalid ET0 factor on ${date}`);
  }

  let tmin = Infinity;
  let tmax = -Infinity;
  let tsum = 0;
  const rhVals = [];
  let rhMin = Infinity;
  let vpdMax = -Infinity;
  let windMax = -Infinity;
  let radSum = 0;
  let radCount = 0;
  let et0Sum = 0;
  let et0Count = 0;
  let rainSum = 0;
  let rainCount = 0;
  const soilTVals = [];
  let maxEt0 = -Infinity;
  let peakHour = null;

  for (const r of dayRows) {
    tmin = Math.min(tmin, r.temp);
    tmax = Math.max(tmax, r.temp);
    tsum += r.temp;

    if (r.rh !== null && r.rh !== undefined) {
      if (typeof r.rh !== 'number' || !Number.isFinite(r.rh) || r.rh < 0 || r.rh > 100) {
        throw new RangeError(`Invalid rh on ${date}`);
      }
      rhVals.push(r.rh);
      rhMin = Math.min(rhMin, r.rh);
    }
    if (r.vpd !== null && r.vpd !== undefined) {
      if (typeof r.vpd !== 'number' || !Number.isFinite(r.vpd) || r.vpd < 0) {
        throw new RangeError(`Invalid vpd on ${date}`);
      }
      vpdMax = Math.max(vpdMax, r.vpd);
    }
    if (r.wind !== null && r.wind !== undefined) {
      if (typeof r.wind !== 'number' || !Number.isFinite(r.wind) || r.wind < 0) {
        throw new RangeError(`Invalid wind on ${date}`);
      }
      windMax = Math.max(windMax, r.wind);
    }
    if (r.rad !== null && r.rad !== undefined) {
      if (typeof r.rad !== 'number' || !Number.isFinite(r.rad) || r.rad < 0) {
        throw new RangeError(`Invalid rad on ${date}`);
      }
      radSum += (r.rad * 3600) / 1e6;
      radCount += 1;
    }
    if (r.et0 !== null && r.et0 !== undefined) {
      const raw = r.et0Raw ?? r.et0;
      if (!Number.isFinite(r.et0) || r.et0 < 0 || !Number.isFinite(raw) || raw < 0) {
        throw new RangeError(`Invalid et0 on ${date}`);
      }
      et0Sum += raw;
      et0Count += 1;
      if (raw > maxEt0) {
        maxEt0 = raw;
        peakHour = r.hour;
      }
    }
    if (r.rain !== null && r.rain !== undefined) {
      if (typeof r.rain !== 'number' || !Number.isFinite(r.rain) || r.rain < 0) {
        throw new RangeError(`Invalid rain on ${date}`);
      }
      rainSum += r.rain;
      rainCount += 1;
    }
    if (r.soilT !== null && r.soilT !== undefined) {
      if (typeof r.soilT !== 'number' || !Number.isFinite(r.soilT)) {
        throw new RangeError(`Invalid soilT on ${date}`);
      }
      soilTVals.push(r.soilT);
    }
  }

  let thirstFrom = null;
  let thirstTo = null;
  if (et0Count > 0 && maxEt0 * factor >= 0.05) {
    const threshold = 0.7 * maxEt0;
    for (const r of dayRows) {
      const raw = r.et0Raw ?? r.et0;
      if (raw != null && raw >= threshold) {
        if (thirstFrom === null) {
          thirstFrom = r.hour;
        }
        thirstTo = r.hour + 1;
      }
    }
  }

  return {
    date,
    tmin,
    tmax,
    tmean: tsum / dayRows.length,
    rhMean: meanOf(rhVals),
    rhMin: rhVals.length > 0 ? rhMin : null,
    vpdMax: vpdMax >= 0 ? vpdMax : null,
    windMax: windMax >= 0 ? windMax : null,
    sunMJ: radCount > 0 ? radSum : null,
    et0: et0Count > 0 ? et0Sum * factor : null,
    et0Raw: et0Count > 0 ? et0Sum : null,
    et0Factor: factor,
    rain: rainCount > 0 ? rainSum : null,
    soilTMean: meanOf(soilTVals),
    peakHour,
    thirstFrom,
    thirstTo,
  };
}

function discoverModelSuffixes(daily) {
  const suffixes = new Set();
  for (const key of Object.keys(daily)) {
    for (const base of BASE_DAILY_VARS) {
      if (key === base) {
        suffixes.add('');
      } else if (key.startsWith(`${base}_`)) {
        suffixes.add(key.slice(base.length));
      }
    }
  }
  return [...suffixes];
}

function pickModelValue(valuesBySuffix, isPastOrToday) {
  if (isPastOrToday) {
    if (valuesBySuffix.has('_best_match')) {
      return valuesBySuffix.get('_best_match');
    }
    if (valuesBySuffix.has('')) {
      return valuesBySuffix.get('');
    }
    const others = [];
    for (const [suf, val] of valuesBySuffix) {
      if (suf !== '_best_match') {
        others.push(val);
      }
    }
    return median(others);
  }
  return median([...valuesBySuffix.values()]);
}

/**
 * Compare daily Open-Meteo multi-model (or single-model) responses and produce
 * weatherSeries-compatible rows with inter-model spread and agreement metrics.
 * @param {object} json
 * @param {string} today
 * @param {{ regionId?: string|object|null }} [opts]
 * @returns {Array<object>}
 */
export function compareModels(json, today, opts = {}) {
  diffDays(today, today);
  if (opts !== null && opts !== undefined && typeof opts !== 'object') {
    throw new RangeError('Invalid compareModels options');
  }
  if (!json || typeof json !== 'object' || !json.daily || !Array.isArray(json.daily.time)) {
    throw new RangeError('Invalid Open-Meteo daily JSON');
  }

  const { daily } = json;
  const times = daily.time;
  const suffixes = discoverModelSuffixes(daily);
  const out = [];

  for (let i = 0; i < times.length; i += 1) {
    const date = times[i];
    const dDiff = diffDays(today, date);
    const isPastOrToday = dDiff <= 0;
    const source = isPastOrToday ? 'model' : 'forecast';

    const et0Map = new Map();
    const rainMap = new Map();
    const tminMap = new Map();
    const tmaxMap = new Map();
    const tmeanMap = new Map();
    const sunMap = new Map();
    const rhMap = new Map();

    for (const suf of suffixes) {
      const et0 = optNum(daily[`et0_fao_evapotranspiration${suf}`], i, `et0${suf}`, 0);
      if (et0 !== null) {
        et0Map.set(suf, et0);
      }
      const rain = optNum(daily[`precipitation_sum${suf}`], i, `rain${suf}`, 0);
      if (rain !== null) {
        rainMap.set(suf, rain);
      }
      const tmin = optNum(daily[`temperature_2m_min${suf}`], i, `tmin${suf}`);
      if (tmin !== null) {
        tminMap.set(suf, tmin);
      }
      const tmax = optNum(daily[`temperature_2m_max${suf}`], i, `tmax${suf}`);
      if (tmax !== null) {
        tmaxMap.set(suf, tmax);
      }
      const tmeanExplicit = optNum(daily[`temperature_2m_mean${suf}`], i, `tmean${suf}`);
      if (tmeanExplicit !== null) {
        tmeanMap.set(suf, tmeanExplicit);
      } else if (tmin !== null && tmax !== null) {
        tmeanMap.set(suf, (tmin + tmax) / 2);
      }
      const sun = optNum(daily[`shortwave_radiation_sum${suf}`], i, `sunMJ${suf}`, 0);
      if (sun !== null) {
        sunMap.set(suf, sun);
      }
      const rh = optNum(daily[`relative_humidity_2m_mean${suf}`], i, `rh${suf}`, 0, 100);
      if (rh !== null) {
        rhMap.set(suf, rh);
      }
    }

    if (et0Map.size === 0) {
      continue;
    }

    const et0Vals = [...et0Map.values()];
    const models = et0Vals.length;
    const et0Min = Math.min(...et0Vals);
    const et0Max = Math.max(...et0Vals);
    const et0Med = median(et0Vals);
    const spreadPct = models <= 1 || et0Med === 0 ? 0 : ((et0Max - et0Min) / et0Med) * 100;
    const factor = et0Factor(opts?.regionId ?? null, month(date));

    let agreement;
    if (models < 2) {
      agreement = 'single';
    } else if (spreadPct <= 25 || (et0Max - et0Min) * factor <= 0.5) {
      agreement = 'good';
    } else if (spreadPct <= 60) {
      agreement = 'fair';
    } else {
      agreement = 'poor';
    }

    const et0 = pickModelValue(et0Map, isPastOrToday);
    const rainVal = pickModelValue(rainMap, isPastOrToday);
    const tmin = pickModelValue(tminMap, isPastOrToday);
    const tmax = pickModelValue(tmaxMap, isPastOrToday);
    let tmean = pickModelValue(tmeanMap, isPastOrToday);
    if (tmean === null && tmin !== null && tmax !== null) {
      tmean = (tmin + tmax) / 2;
    }
    const sunMJ = pickModelValue(sunMap, isPastOrToday);
    const rh = pickModelValue(rhMap, isPastOrToday);

    const probArr =
      daily.precipitation_probability_max_best_match ?? daily.precipitation_probability_max ?? null;
    const rainProb = optNum(probArr, i, 'rainProb', 0, 100);
    out.push({
      date,
      et0: et0 * factor,
      et0Raw: et0,
      et0Factor: factor,
      rain: rainVal ?? 0,
      rainProb,
      tmin,
      tmax,
      tmean,
      sunMJ,
      rh,
      source,
      models,
      et0Min: et0Min * factor,
      et0Max: et0Max * factor,
      spreadPct,
      agreement,
    });
  }

  return out;
}

// Air at 2 m. On a clear night the ground and the tubes on it are colder still.
export const FREEZING_C = 0;

/**
 * Lowest forecast air temperature between two local times, or null when none of those hours is known.
 * @param {{ hours?: Array<object>|null, start: string, end: string }} params 'YYYY-MM-DDTHH:MM'
 * @returns {number|null}
 */
export function coldestDuring({ hours, start, end }) {
  if (typeof start !== 'string' || typeof end !== 'string') {
    throw new RangeError('start and end must be local ISO times');
  }
  const from = `${start.slice(0, 13)}:00`;
  let low = null;
  for (const row of hours ?? []) {
    const at = `${row.date}T${String(row.hour).padStart(2, '0')}:00`;
    if (Number.isFinite(row.temp) && at >= from && at <= end && (low === null || row.temp < low)) low = row.temp;
  }
  return low;
}

/**
 * Choose the optimal irrigation start hour (0..23) on `date`: the fewest freezing hours first (B23),
 * then the least total ET0 over `runHours`, preferring late evening hours on ties.
 * @param {{ hours?: Array<object>|null, date: string, runHours: number }} params
 * @returns {{ startHour: number, endsNextDay: boolean, reason: 'long_run'|'low_evaporation'|'default' }}
 */
export function bestStart(params) {
  if (!params || typeof params !== 'object') {
    throw new RangeError('Missing bestStart parameters');
  }
  const { hours = null, date, runHours } = params;
  diffDays(date, date);
  if (typeof runHours !== 'number' || !Number.isFinite(runHours) || runHours < 0) {
    throw new RangeError('runHours must be >= 0');
  }
  if (hours !== null && hours !== undefined && !Array.isArray(hours)) {
    throw new RangeError('hours must be an array or null');
  }
  const endsNextDay = (hour) => Math.round((hour + runHours) * 60) >= 1440;

  if (runHours >= 20) {
    return { startHour: 6, endsNextDay: true, reason: 'long_run' };
  }

  if (!hours || hours.length === 0) {
    return { startHour: 20, endsNextDay: endsNextDay(20), reason: 'default' };
  }

  const et0ByKey = new Map();
  const tempByKey = new Map();
  let dateHasEt0 = false;
  for (const r of hours) {
    if (!r || typeof r !== 'object') {
      throw new RangeError('Invalid hour entry');
    }
    if (Number.isFinite(r.temp)) tempByKey.set(`${r.date}#${r.hour}`, r.temp);
    if (r.et0 !== null && r.et0 !== undefined) {
      if (typeof r.et0 !== 'number' || !Number.isFinite(r.et0) || r.et0 < 0) {
        throw new RangeError(`Invalid et0 for ${r.date}`);
      }
      if (!Number.isInteger(r.hour) || r.hour < 0 || r.hour > 23) {
        throw new RangeError(`Invalid hour for ${r.date}`);
      }
      et0ByKey.set(`${r.date}#${r.hour}`, r.et0);
      if (r.date === date) {
        dateHasEt0 = true;
      }
    }
  }

  if (!dateHasEt0) {
    return { startHour: 20, endsNextDay: endsNextDay(20), reason: 'default' };
  }

  // Beyond the forecast the same hour of the day before stands in, for the cold as for ET0.
  const isFreezing = (absH) => {
    const day = Math.floor(absH / 24);
    const temp = tempByKey.get(`${addDays(date, day)}#${absH % 24}`)
      ?? (day > 0 ? tempByKey.get(`${addDays(date, day - 1)}#${absH % 24}`) : undefined);
    return temp !== undefined && temp <= FREEZING_C;
  };
  const endsOnTheHour = Math.round(runHours * 60) % 60 === 0; // the schedule rounds to minutes too

  let bestH = null;
  let bestEt0 = Infinity;
  let bestCold = Infinity;

  for (const startH of HOUR_PREF) {
    let rem = runHours;
    let offset = 0;
    let total = 0;
    let cold = 0;
    let complete = true;

    while (rem > 1e-12) {
      const frac = Math.min(1, rem);
      const absH = startH + offset;
      const dayOff = Math.floor(absH / 24);
      const hh = absH % 24;
      const d = dayOff === 0 ? date : addDays(date, dayOff);
      let val = et0ByKey.get(`${d}#${hh}`);
      if (val === undefined && dayOff > 0) {
        val = et0ByKey.get(`${addDays(d, -1)}#${hh}`);
      }
      if (val === undefined) {
        complete = false;
        break;
      }
      total += val * frac;
      if (isFreezing(absH)) cold += 1;
      rem -= frac;
      offset += 1;
    }
    // `coldestDuring` counts the hour in which the water stops, so the choice must count it too.
    if (endsOnTheHour && isFreezing(startH + offset)) cold += 1;

    if (complete && (cold < bestCold || (cold === bestCold && total < bestEt0 - 1e-9))) {
      bestCold = cold;
      bestEt0 = total;
      bestH = startH;
    }
  }

  if (bestH === null) {
    return { startHour: 20, endsNextDay: endsNextDay(20), reason: 'default' };
  }

  return {
    startHour: bestH,
    endsNextDay: endsNextDay(bestH),
    reason: 'low_evaporation',
  };
}

/**
 * Return weather hazard alert codes from a daily summary.
 * @param {object|null|undefined} summary
 * @param {{ frostSensitive?: boolean }} [opts]
 * @returns {Array<'heat'|'frost'|'wind'|'dry_air'>}
 */
export function dayAlerts(summary, opts = {}) {
  if (summary === null || summary === undefined) {
    return [];
  }
  if (typeof summary !== 'object') {
    throw new RangeError('Invalid summary object');
  }
  if (opts !== null && opts !== undefined && typeof opts !== 'object') {
    throw new RangeError('Invalid dayAlerts options');
  }
  const frostSensitive = Boolean(opts?.frostSensitive);
  const alerts = [];

  if (summary.tmax !== null && summary.tmax !== undefined) {
    if (typeof summary.tmax !== 'number' || !Number.isFinite(summary.tmax)) {
      throw new RangeError('Invalid summary tmax');
    }
    if (summary.tmax >= 40) {
      alerts.push('heat');
    }
  }
  if (summary.tmin !== null && summary.tmin !== undefined) {
    if (typeof summary.tmin !== 'number' || !Number.isFinite(summary.tmin)) {
      throw new RangeError('Invalid summary tmin');
    }
    if (summary.tmin <= (frostSensitive ? 2 : 0)) {
      alerts.push('frost');
    }
  }
  if (summary.windMax !== null && summary.windMax !== undefined) {
    if (typeof summary.windMax !== 'number' || !Number.isFinite(summary.windMax) || summary.windMax < 0) {
      throw new RangeError('Invalid summary windMax');
    }
    if (summary.windMax >= 54) {
      alerts.push('wind');
    }
  }
  if (summary.vpdMax !== null && summary.vpdMax !== undefined) {
    if (typeof summary.vpdMax !== 'number' || !Number.isFinite(summary.vpdMax) || summary.vpdMax < 0) {
      throw new RangeError('Invalid summary vpdMax');
    }
    if (summary.vpdMax >= 5) {
      alerts.push('dry_air');
    }
  }

  return alerts;
}
