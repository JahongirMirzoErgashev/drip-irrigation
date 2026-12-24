import {seasonEnd} from './ledger.mjs';
import {shapeKey,polygonFeature} from './boundary.mjs';
import {
  CROPS,
  addDays,
  cropState,
  diffDays,
  fieldBox,
  parseSoilGrids,
  parseStats, hasCloudEvidence,
  pickItems,
  soilGridPoints,
  soilGridUrl,
  stacRequest,
  statsUrl,
} from '../engine/index.mjs';
import * as engine from '../engine/index.mjs';
import { isValidIsoDate, round2, tashkentDateFromIso, todayTashkent } from './dom.mjs';
import { loadLiveCache, removeLiveCache, saveLiveCache } from './storage.mjs';

const FETCH_TIMEOUT_MS = 12_000;
const SOIL_TIMEOUT_MS = 45_000; // SoilGrids took 18-40 s on 2026-12-23; nothing else waits for it
const SOIL_MAX_ERRORS = 2;
const WEATHER_TTL_MS = 3 * 3600 * 1000;
const SOIL_NONE_TTL_MS = 7 * 86400 * 1000;
const SAT_TTL_MS = 24 * 3600 * 1000;
const SOIL_STEP_DELAY_MS = 1250;
const SAT_MAX_TRIES = 4;

const META_URLS = [
  'https://api.open-meteo.com/data/ecmwf_ifs025/static/meta.json',
  'https://api.open-meteo.com/data/ncep_gfs025/static/meta.json',
];

const DAILY_VARS =
  'et0_fao_evapotranspiration,precipitation_sum,precipitation_probability_max,temperature_2m_max,temperature_2m_min,temperature_2m_mean,shortwave_radiation_sum,relative_humidity_2m_mean';
const DAILY_MODELS = 'best_match,ecmwf_ifs025,gfs_seamless,icon_seamless,gem_seamless';
const HOURLY_VARS =
  'temperature_2m,relative_humidity_2m,vapour_pressure_deficit,et0_fao_evapotranspiration,shortwave_radiation,wind_speed_10m,precipitation,precipitation_probability,soil_temperature_6cm';

const inFlight = new Map();
const latestSeqByField = new Map();
const latestPosByField = new Map();
let nextReqSeq = 0;

function round5(n) {
  return Math.round(Number(n) * 1e5) / 1e5;
}

function hasValidCoords(field) {
  if (!field || typeof field !== 'object') return false;
  const lat = Number(field.lat);
  const lon = Number(field.lon);
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= -90 &&
    lat <= 90 &&
    lon >= -180 &&
    lon <= 180
  );
}

function posKey2(field) {
  return `${round2(field.lat).toFixed(2)},${round2(field.lon).toFixed(2)}`;
}

function posKey5(field) {
  return `${round5(field.lat).toFixed(5)},${round5(field.lon).toFixed(5)}`;
}

export function dailyUrl(field) {
  try {
    if (!hasValidCoords(field)) return '';
    const params = new URLSearchParams({
      latitude: round2(field.lat).toFixed(2),
      longitude: round2(field.lon).toFixed(2),
      daily: DAILY_VARS,
      models: DAILY_MODELS,
      past_days: '92',
      forecast_days: '16',
      timezone: 'Asia/Tashkent',
    });
    return `https://api.open-meteo.com/v1/forecast?${params.toString()}`;
  } catch {
    return '';
  }
}

export function hourlyUrl(field) {
  try {
    if (!hasValidCoords(field)) return '';
    const params = new URLSearchParams({
      latitude: round2(field.lat).toFixed(2),
      longitude: round2(field.lon).toFixed(2),
      hourly: HOURLY_VARS,
      past_days: '7',
      forecast_days: '16',
      timezone: 'Asia/Tashkent',
    });
    return `https://api.open-meteo.com/v1/forecast?${params.toString()}`;
  } catch {
    return '';
  }
}

export function archiveUrl(field, from, to) {
  try {
    if (!hasValidCoords(field) || !isValidIsoDate(from) || !isValidIsoDate(to)) return '';
    const params = new URLSearchParams({
      latitude: round2(field.lat).toFixed(2),
      longitude: round2(field.lon).toFixed(2),
      start_date: from,
      end_date: to,
      daily: 'temperature_2m_mean',
      timezone: 'Asia/Tashkent',
    });
    return `https://archive-api.open-meteo.com/v1/archive?${params.toString()}`;
  } catch {
    return '';
  }
}

function defaultSoilState() {
  return { status: 'none', data: null, distanceKm: null, fetchedAt: null };
}

function loadingSoilState() {
  return { status: 'loading', data: null, distanceKm: null, fetchedAt: null };
}

function defaultSatState() {
  return { status: 'none', data: null, fetchedAt: null };
}

function loadingSatState() {
  return { status: 'loading', data: null, fetchedAt: null };
}

function emptyLiveState({ source = 'climate', offline = false } = {}) {
  return {
    daily: null,
    hourly: null,
    archive: null,
    soil: defaultSoilState(),
    sat: defaultSatState(),
    fetchedAt: null,
    dailyFetchedAt: null,
    hourlyFetchedAt: null,
    modelRunAt: null,
    source,
    offline,
  };
}

function buildLiveState(entry, { source, offline }) {
  const soil = entry.soil ?? defaultSoilState();
  const sat = entry.sat ?? defaultSatState();
  return {
    daily: entry.daily ?? null,
    hourly: entry.hourly ?? null,
    archive: entry.archive ?? null,
    soil: { ...soil },
    sat: { ...sat },
    fetchedAt: entry.dailyFetchedAt ?? entry.fetchedAt ?? null,
    dailyFetchedAt: entry.dailyFetchedAt ?? entry.fetchedAt ?? null,
    hourlyFetchedAt: entry.hourlyFetchedAt ?? null,
    modelRunAt: entry.modelRunAt ?? null,
    source,
    offline,
  };
}

function snapshotLiveState(state) {
  return {
    ...state,
    soil: state.soil ? { ...state.soil } : defaultSoilState(),
    sat: state.sat ? { ...state.sat } : defaultSatState(),
  };
}

function parseMetaTime(val) {
  if (typeof val === 'number' && Number.isFinite(val)) {
    return val < 1e12 ? val * 1000 : val;
  }
  if (typeof val === 'string') {
    const ms = Date.parse(val);
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

function defaultSleep(ms, signal) {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => {
    if (signal && signal.aborted) {
      resolve();
      return;
    }
    const timer = globalThis.setTimeout(() => {
      if (signal && onAbort) signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = signal
      ? () => {
          globalThis.clearTimeout(timer);
          resolve();
        }
      : null;
    if (signal && onAbort) {
      signal.addEventListener('abort', onAbort, { once: true });
    }
  });
}

async function fetchJson(url, { fetchImpl, method = 'GET', body = undefined, headers = undefined, parentSignal = null, cache = 'no-store', timeoutMs = FETCH_TIMEOUT_MS } = {}) {
  if (!url || typeof fetchImpl !== 'function') {
    return { ok: false, networkError: true, data: null };
  }
  const AC = globalThis.AbortController;
  const controller = typeof AC === 'function' ? new AC() : null;
  const signal = controller ? controller.signal : undefined;

  let onParentAbort = null;
  if (parentSignal && controller) {
    if (parentSignal.aborted) {
      return { ok: false, aborted: true, networkError: true, data: null };
    }
    onParentAbort = () => controller.abort();
    parentSignal.addEventListener('abort', onParentAbort, { once: true });
  }

  const timer = controller ? globalThis.setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const init = { method, cache };
    if (signal) init.signal = signal;
    if (headers) init.headers = headers;
    if (body !== undefined) init.body = body;
    const res = await fetchImpl(url, init);
    if (!res || !res.ok) {
      return { ok: false, status: res?.status ?? 0, networkError: false, data: null };
    }
    const data = await res.json();
    return { ok: true, status: res.status, networkError: false, data };
  } catch {
    return { ok: false, aborted: Boolean(parentSignal?.aborted), networkError: true, data: null };
  } finally {
    if (timer !== null) globalThis.clearTimeout(timer);
    if (parentSignal && onParentAbort) parentSignal.removeEventListener('abort', onParentAbort);
  }
}

async function fetchLatestModelRunIso(fetchImpl, parentSignal) {
  const results = await Promise.all(
    META_URLS.map((url) => fetchJson(url, { fetchImpl, parentSignal, cache: 'no-store' }))
  );
  let maxMs = null;
  for (const r of results) {
    if (!r.ok || !r.data) continue;
    const ms = parseMetaTime(r.data.last_run_availability_time);
    if (ms !== null && (maxMs === null || ms > maxMs)) {
      maxMs = ms;
    }
  }
  return maxMs !== null ? new Date(maxMs).toISOString() : null;
}

function isWeatherFresh(cached, field, today) {
  if (!cached || !cached.daily || !(cached.dailyFetchedAt ?? cached.fetchedAt)) return false;
  if (cached.pos2 !== posKey2(field)) return false;
  const fetchedMs = Date.parse(cached.dailyFetchedAt ?? cached.fetchedAt);
  if (!Number.isFinite(fetchedMs)) return false;
  if (Date.now() - fetchedMs >= WEATHER_TTL_MS) return false;
  if (tashkentDateFromIso(cached.dailyFetchedAt ?? cached.fetchedAt) !== today) return false;
  return true;
}

function isArchiveNeeded(cached, field, today) {
  if (!field || !isValidIsoDate(field.startDate)) return false;
  if (diffDays(field.startDate, today) <= 92) return false;
  const p2 = posKey2(field);
  if (
    cached &&
    cached.pos2 === p2 &&
    cached.archive &&
    cached.archiveStartDate === field.startDate &&
    typeof cached.archiveTo === 'string' &&
    cached.archiveTo >= addDays(today, -92)
  ) {
    return false;
  }
  return true;
}

function isSoilFresh(cachedSoil, samePos2) {
  if (!samePos2 || !cachedSoil || typeof cachedSoil !== 'object') return false;
  if (cachedSoil.status === 'ok' && cachedSoil.data) return true;
  if (cachedSoil.status === 'none' && cachedSoil.fetchedAt) {
    const ms = Date.parse(cachedSoil.fetchedAt);
    if (Number.isFinite(ms) && Date.now() - ms < SOIL_NONE_TTL_MS) return true;
  }
  return false;
}

function isDuringSeason(field, today) {
  if (!field || !isValidIsoDate(field.startDate)) return false;
  const crop = CROPS?.[field.cropId];
  if (!crop) return false;
  try {
    return today <= seasonEnd(field) && cropState(crop, field.startDate, today).status === 'active';
  } catch {
    return false;
  }
}

function isSatFresh(cachedSat, samePos5, inSeason) {
  if (!inSeason) return true;
  if (!samePos5 || !cachedSat || typeof cachedSat !== 'object') return false;
  if (cachedSat.status === 'error' || !cachedSat.fetchedAt) return false;
  const ms = Date.parse(cachedSat.fetchedAt);
  return Number.isFinite(ms) && Date.now() - ms < SAT_TTL_MS;
}

async function fetchSoil(field, { fetchImpl, sleepImpl, soilDelayMs, parentSignal }) {
  const lat2 = round2(field.lat);
  const lon2 = round2(field.lon);
  let points;
  try {
    points = soilGridPoints(lat2, lon2);
  } catch {
    return defaultSoilState();
  }

  let errors = 0;
  let sawValidResponse = false;

  for (let i = 0; i < points.length && errors < SOIL_MAX_ERRORS; i += 1) {
    if (parentSignal?.aborted) {
      return { status: 'error', data: null, distanceKm: null, fetchedAt: null };
    }
    if (i > 0) {
      await sleepImpl(soilDelayMs, parentSignal);
      if (parentSignal?.aborted) {
        return { status: 'error', data: null, distanceKm: null, fetchedAt: null };
      }
    }
    const pt = points[i];
    let url;
    try {
      url = soilGridUrl(round2(pt.lat), round2(pt.lon));
    } catch {
      continue;
    }
    const res = await fetchJson(url, { fetchImpl, parentSignal, timeoutMs: SOIL_TIMEOUT_MS });
    if (!res.ok) {
      errors += 1;
      continue;
    }
    sawValidResponse = true;
    try {
      const parsed = parseSoilGrids(res.data);
      if (parsed) {
        return {
          status: 'ok',
          data: parsed,
          distanceKm: pt.distanceKm ?? 0,
          fetchedAt: new Date().toISOString(),
        };
      }
    } catch {
      // Treat malformed response as no data at this point
    }
  }

  if (sawValidResponse && errors < SOIL_MAX_ERRORS) {
    return {
      status: 'none',
      data: null,
      distanceKm: null,
      fetchedAt: new Date().toISOString(),
    };
  }
  return {
    status: errors > 0 ? 'error' : 'none',
    data: null,
    distanceKm: null,
    fetchedAt: null,
  };
}

async function fetchSatellite(field, today, { fetchImpl, parentSignal }) {
  const lat5 = round5(field.lat);
  const lon5 = round5(field.lon);
  const from = addDays(today, -60);
  let req;
  let feature;
  try {
    feature = field.boundary ? polygonFeature(field.boundary) : fieldBox(lat5, lon5, field.areaHa);
    req = stacRequest(lat5, lon5, from, today);
  } catch {
    return defaultSatState();
  }

  const stacRes = await fetchJson(req.url, {
    fetchImpl,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: typeof req.body === 'string' ? req.body : JSON.stringify(req.body),
    parentSignal,
  });
  if (!stacRes.ok || !stacRes.data) {
    return { status: 'error', data: null, fetchedAt: null };
  }

  let items;
  try {
    items = pickItems(stacRes.data);
  } catch {
    return { status: 'error', data: null, fetchedAt: null };
  }

  if (!Array.isArray(items) || items.length === 0) {
    return { status: 'none', data: null, fetchedAt: new Date().toISOString() };
  }

  const tries = Math.min(SAT_MAX_TRIES, items.length);
  let sawError = false;
  let sawValidStats = false, cloudy=false;

  for (let i = 0; i < tries; i += 1) {
    if (parentSignal?.aborted) {
      return { status: 'error', data: null, fetchedAt: null };
    }
    const item = items[i];
    if (!item || !item.id) continue;
    let stats;
    try {
      // Older engine builds can still make the same field-specific POST.
      stats = typeof engine.statsRequest === 'function'
        ? engine.statsRequest(item.id, feature)
        : { url: statsUrl(item.id), method: 'POST', headers: { 'Content-Type': 'application/json' }, body: feature };
    } catch {
      sawError = true;
      continue;
    }
    const statsRes = await fetchJson(stats.url, {
      fetchImpl, parentSignal, method: stats.method, headers: stats.headers,
      body: typeof stats.body === 'string' ? stats.body : JSON.stringify(stats.body),
    });
    if (!statsRes.ok || !statsRes.data) {
      sawError = true;
      continue;
    }
    try {
      const statsInput = statsRes.data?.properties?.statistics ?? statsRes.data;
      const parsed = parseStats(statsInput);
      if (parsed) {
        sawValidStats = true;
        cloudy ||= hasCloudEvidence(statsInput);
        if (parsed.clear) {
          return {
            status: 'ok',
            data: {
              date: item.date,
              ndvi: parsed.ndvi,
              ndmi: parsed.ndmi,
              clear: true,
            },
            fetchedAt: new Date().toISOString(),
          };
        }
      }
    } catch {
      // Ignore single-item parse failure and try next item
    }
  }

  if(cloudy)return {status:'cloudy',data:null,fetchedAt:new Date().toISOString()};
  if (sawError && !sawValidStats) {
    return { status: 'error', data: null, fetchedAt: null };
  }
  return { status: 'none', data: null, fetchedAt: new Date().toISOString() };
}

export async function newRunAvailable(field, opts = {}) {
  try {
    if (!field || typeof field !== 'object' || !field.id || !hasValidCoords(field)) {
      return false;
    }
    const fetchImpl = opts.fetch || globalThis.fetch;
    if (typeof fetchImpl !== 'function') return false;
    if (!opts.fetch && typeof navigator !== 'undefined' && navigator.onLine === false) {
      return false;
    }
    const cached = loadLiveCache(field.id);
    if (!cached || !(cached.dailyFetchedAt ?? cached.fetchedAt) || cached.pos2 !== posKey2(field)) {
      return true;
    }
    const fetchedMs = Date.parse(cached.dailyFetchedAt ?? cached.fetchedAt);
    if (!Number.isFinite(fetchedMs)) return true;

    const latestRunIso = await fetchLatestModelRunIso(fetchImpl, null);
    if (!latestRunIso) return false;
    const latestMs = Date.parse(latestRunIso);
    return Number.isFinite(latestMs) && latestMs > fetchedMs;
  } catch {
    return false;
  }
}

export async function loadLive(field, opts = {}) {
  try {
    if (!field || typeof field !== 'object' || !field.id || !hasValidCoords(field)) {
      return emptyLiveState({ source: 'climate', offline: false });
    }

    const today = isValidIsoDate(opts.today) ? opts.today : todayTashkent();
    const force = Boolean(opts.force);
    const onUpdate = typeof opts.onUpdate === 'function' ? opts.onUpdate : null;
    const reqPos2 = posKey2(field);
    const reqPos5 = posKey5(field)+shapeKey(field);

    const existingFlight = inFlight.get(field.id);
    if (existingFlight) {
      if (existingFlight.pos5 === reqPos5 && existingFlight.areaHa === field.areaHa &&
          existingFlight.startDate === field.startDate && existingFlight.cropId === field.cropId &&
          existingFlight.today === today && existingFlight.satellite === field.satellite &&
          existingFlight.end === seasonEnd(field) &&
          (!force || (existingFlight.force && !existingFlight.weatherSettled))) {
        if (onUpdate && !existingFlight.allSettled) {
          existingFlight.onUpdates.add(onUpdate);
        }
        if (existingFlight.weatherSettled && existingFlight.latestState) {
          return snapshotLiveState(existingFlight.latestState);
        }
        return existingFlight.promise;
      }
      if (existingFlight.controller) {
        existingFlight.controller.abort();
      }
      inFlight.delete(field.id);
    }

    const cached = loadLiveCache(field.id);
    const samePos2 = Boolean(cached && cached.pos2 === reqPos2);
    const samePos5 = Boolean(cached && cached.pos5 === reqPos5);
    const weatherFresh = !force && isWeatherFresh(cached, field, today);
    const archiveNeeded = isArchiveNeeded(cached, field, today);
    const soilFresh = isSoilFresh(cached?.soil, samePos2);
    const isCenter=Object.values(engine.CLIMATE_BY_ID).some(r=>r.lat===field.lat&&r.lon===field.lon);
    const inSeason = field.satellite===true && (!isCenter||!!field.boundary) && isDuringSeason(field, today);
    const sameSatBox = samePos5 && cached.satAreaHa === field.areaHa;
    const satFresh = isSatFresh(cached?.sat, sameSatBox, inSeason);

    const currentSoil = samePos2 && cached?.soil ? cached.soil : defaultSoilState();
    const currentSat = inSeason && sameSatBox && cached?.sat ? cached.sat : defaultSatState();

    if (weatherFresh && !archiveNeeded && soilFresh && satFresh) {
      latestPosByField.set(field.id, reqPos5);
      return buildLiveState(
        {
          daily: cached.daily,
          hourly: cached.hourly ?? null,
          archive: cached.archive ?? null,
          soil: currentSoil,
          sat: currentSat,
          dailyFetchedAt: cached.dailyFetchedAt ?? cached.fetchedAt,
          hourlyFetchedAt: cached.hourlyFetchedAt,
          modelRunAt: cached.modelRunAt ?? null,
        },
        { source: 'cache', offline: false }
      );
    }

    const fetchImpl = opts.fetch || globalThis.fetch;
    const sleepImpl = opts.sleep || defaultSleep;
    const soilDelayMs =
      typeof opts.soilDelayMs === 'number' && Number.isFinite(opts.soilDelayMs)
        ? Math.max(0, opts.soilDelayMs)
        : SOIL_STEP_DELAY_MS;

    const isOffline =
      typeof fetchImpl !== 'function' ||
      (!opts.fetch && typeof navigator !== 'undefined' && navigator.onLine === false);

    if (isOffline) {
      latestPosByField.set(field.id, reqPos5);
      const hasDaily = samePos2 && Boolean(cached?.daily);
      return buildLiveState(
        {
          daily: hasDaily ? cached.daily : null,
          hourly: samePos2 ? (cached?.hourly ?? null) : null,
          archive: samePos2 ? (cached?.archive ?? null) : null,
          soil: currentSoil,
          sat: currentSat,
          dailyFetchedAt: hasDaily ? (cached.dailyFetchedAt ?? cached.fetchedAt) : null,
          hourlyFetchedAt: samePos2 ? cached?.hourlyFetchedAt : null,
          modelRunAt: samePos2 ? (cached?.modelRunAt ?? null) : null,
        },
        { source: hasDaily ? 'cache' : 'climate', offline: true }
      );
    }

    const seq = ++nextReqSeq;
    latestSeqByField.set(field.id, seq);
    latestPosByField.set(field.id, reqPos5);

    const AC = globalThis.AbortController;
    const controller = typeof AC === 'function' ? new AC() : null;
    const parentSignal = controller ? controller.signal : null;

    const isStale = () =>
      latestSeqByField.get(field.id) !== seq ||
      latestPosByField.get(field.id) !== reqPos5 ||
      !hasValidCoords(field) ||
      posKey5(field)+shapeKey(field) !== reqPos5;

    const flight = {
      seq,
      pos5: reqPos5,
      areaHa: field.areaHa,
      startDate: field.startDate,
      satellite: field.satellite, end: seasonEnd(field),
      cropId: field.cropId,
      today,
      force,
      controller,
      promise: null,
      weatherSettled: false,
      allSettled: false,
      latestState: null,
      onUpdates: new Set(),
    };
    if (onUpdate) {
      flight.onUpdates.add(onUpdate);
    }

    const resolveSoilValue = (soilRes) =>
      soilRes && (soilRes.status === 'ok' || soilRes.status === 'none' || !samePos2 || !cached?.soil)
        ? soilRes
        : currentSoil;

    const resolveSatValue = (result) => {
      if (!result || !inSeason) return defaultSatState();
      if (result.status === 'ok') return result;
      const lastClear = currentSat.status === 'ok' ? currentSat.data?.date : currentSat.lastClear;
      return lastClear ? { ...result, lastClear } : result;
    };

    const persistCachePart = (patch) => {
      if (isStale()) return;
      const existing = loadLiveCache(field.id);
      const base =
        existing && existing.pos2 === reqPos2
          ? existing
          : {
              pos2: reqPos2,
              pos5: reqPos5,
              daily: null,
              hourly: null,
              archive: null,
              archiveStartDate: null,
              archiveTo: null,
              soil: currentSoil,
              sat: currentSat,
              fetchedAt: null,
              modelRunAt: null,
            };
      saveLiveCache(field.id, { ...base, pos2: reqPos2, pos5: reqPos5, ...patch });
    };

    const notifyUpdates = (nextState) => {
      for (const cb of [...flight.onUpdates]) {
        if (isStale()) break;
        try {
          cb(snapshotLiveState(nextState));
        } catch {
          // Ignore callback errors
        }
      }
    };

    const needSoil = !soilFresh;
    const needSat = !satFresh;
    let soilDone = !needSoil;
    let satDone = !needSat;
    let nextSoil = currentSoil;
    let nextSat = currentSat;
    let soilNotified = false;
    let satNotified = false;
    let cacheEntry = null;
    let stateSource = 'climate';
    let stateOffline = false;

    const finishPart = (key, value) => {
      if (key === 'soil') {
        soilDone = true;
        nextSoil = value;
      } else {
        satDone = true;
        nextSat = value;
      }
      if (isStale()) return;
      persistCachePart(key === 'sat' ? { sat: value, satAreaHa: field.areaHa } : { soil: value });
      const alreadyNotified = key === 'soil' ? soilNotified : satNotified;
      if (flight.weatherSettled && cacheEntry && !alreadyNotified) {
        if (key === 'soil') soilNotified = true;
        else satNotified = true;
        cacheEntry[key] = value;
        const nextState = buildLiveState(
          {
            ...cacheEntry,
            soil: soilDone ? nextSoil : loadingSoilState(),
            sat: satDone ? nextSat : loadingSatState(),
          },
          { source: stateSource, offline: stateOffline }
        );
        flight.latestState = nextState;
        notifyUpdates(nextState);
      }
    };

    const soilBg = needSoil
      ? fetchSoil(field, { fetchImpl, sleepImpl, soilDelayMs, parentSignal })
          .catch(() => ({ status: 'error', data: null, distanceKm: null, fetchedAt: null }))
          .then((res) => finishPart('soil', resolveSoilValue(res)))
      : Promise.resolve();

    const satBg = needSat
      ? fetchSatellite(field, today, { fetchImpl, parentSignal })
          .catch(() => ({ status: 'error', data: null, fetchedAt: null }))
          .then((res) => finishPart('sat', resolveSatValue(res)))
      : Promise.resolve();

    Promise.all([soilBg, satBg]).finally(() => {
      flight.allSettled = true;
      if (flight.weatherSettled) {
        const cur = inFlight.get(field.id);
        if (cur && cur.seq === seq) {
          inFlight.delete(field.id);
        }
      }
    });

    const runPromise = (async () => {
      try {
        const needWeather = !weatherFresh;
        const archiveTo = addDays(today, -10);
        const archiveFrom = field.startDate;
        const canFetchArchive = archiveNeeded && isValidIsoDate(archiveFrom) && archiveFrom <= archiveTo;

        const dailyPromise = needWeather
          ? fetchJson(dailyUrl(field), { fetchImpl, parentSignal })
          : Promise.resolve(null);
        const hourlyPromise = needWeather
          ? fetchJson(hourlyUrl(field), { fetchImpl, parentSignal })
          : Promise.resolve(null);
        const archivePromise = canFetchArchive
          ? fetchJson(archiveUrl(field, archiveFrom, archiveTo), { fetchImpl, parentSignal })
          : Promise.resolve(null);
        const metaPromise = needWeather
          ? fetchLatestModelRunIso(fetchImpl, parentSignal)
          : Promise.resolve(null);

        const [dailyRes, hourlyRes, archiveRes, metaIso] = await Promise.all([
          dailyPromise,
          hourlyPromise,
          archivePromise,
          metaPromise,
        ]);

        // Discard if farmer changed field position or dropped cache while waiting.
        if (isStale()) {
          const newer = inFlight.get(field.id);
          if (newer && newer.promise !== runPromise) {
            return newer.promise;
          }
          const latestCached = loadLiveCache(field.id);
          if (latestCached && hasValidCoords(field) && latestCached.pos2 === posKey2(field)) {
            return buildLiveState(latestCached, { source: 'cache', offline: false });
          }
          return emptyLiveState({ source: 'climate', offline: false });
        }

        const oldDaily = samePos2 ? (cached?.daily ?? null) : null;
        const oldHourly = samePos2 ? (cached?.hourly ?? null) : null;
        const oldArchive = samePos2 ? (cached?.archive ?? null) : null;

        const nextDaily =
          needWeather && dailyRes?.ok && dailyRes.data?.daily ? dailyRes.data : oldDaily;
        const nextHourly =
          needWeather && hourlyRes?.ok && hourlyRes.data?.hourly ? hourlyRes.data : oldHourly;
        const nextArchive =
          canFetchArchive && archiveRes?.ok && archiveRes.data?.daily
            ? archiveRes.data
            : oldArchive;

        const dailyOk = needWeather && Boolean(dailyRes?.ok && dailyRes.data?.daily);
        const hourlyOk = needWeather && Boolean(hourlyRes?.ok && hourlyRes.data?.hourly);
        const weatherOk = !needWeather || dailyOk;
        const nowIso = new Date().toISOString();
        const dailyFetchedAt = dailyOk ? nowIso : (oldDaily ? (cached.dailyFetchedAt ?? cached.fetchedAt) : null);
        const hourlyFetchedAt = hourlyOk ? nowIso : (oldHourly ? (cached.hourlyFetchedAt ?? null) : null);
        const modelRunAt = (dailyOk ? metaIso : null) ?? (samePos2 ? (cached?.modelRunAt ?? null) : null);

        stateSource = 'climate';
        if (needWeather && weatherOk) {
          stateSource = 'live';
        } else if (nextDaily) {
          stateSource = 'cache';
        }
        stateOffline = !weatherOk;

        cacheEntry = {
          pos2: reqPos2,
          pos5: reqPos5,
          daily: nextDaily,
          hourly: nextHourly,
          archive: nextArchive,
          archiveStartDate:
            canFetchArchive && archiveRes?.ok && archiveRes.data?.daily
              ? archiveFrom
              : (samePos2 ? (cached?.archiveStartDate ?? null) : null),
          archiveTo:
            canFetchArchive && archiveRes?.ok && archiveRes.data?.daily
              ? archiveTo
              : (samePos2 ? (cached?.archiveTo ?? null) : null),
          soil: soilDone ? nextSoil : currentSoil,
          sat: satDone ? nextSat : currentSat,
          satAreaHa: field.areaHa,
          fetchedAt: dailyFetchedAt,
          dailyFetchedAt,
          hourlyFetchedAt,
          modelRunAt,
        };

        if (!isStale()) {
          saveLiveCache(field.id, cacheEntry);
        }

        const initialState = buildLiveState(
          {
            ...cacheEntry,
            soil: soilDone ? nextSoil : loadingSoilState(),
            sat: satDone ? nextSat : loadingSatState(),
          },
          { source: stateSource, offline: stateOffline }
        );

        flight.latestState = initialState;
        flight.weatherSettled = true;
        if (soilDone && satDone) {
          flight.allSettled = true;
          const cur = inFlight.get(field.id);
          if (cur && cur.seq === seq) {
            inFlight.delete(field.id);
          }
        }

        return snapshotLiveState(initialState);
      } catch {
        flight.weatherSettled = true;
        const cur = inFlight.get(field.id);
        if (cur && cur.seq === seq && flight.allSettled) {
          inFlight.delete(field.id);
        }
        return emptyLiveState({ source: 'climate', offline: true });
      }
    })();

    flight.promise = runPromise;
    inFlight.set(field.id, flight);
    return runPromise;
  } catch {
    return emptyLiveState({ source: 'climate', offline: true });
  }
}

function buildDemoLiveFromJson(raw) {
  if (!raw || typeof raw !== 'object') {
    return emptyLiveState({ source: 'demo', offline: false });
  }

  let soil = defaultSoilState();
  if (raw.soil) {
    try {
      const parsedSoil = parseSoilGrids(raw.soil);
      if (parsedSoil) {
        soil = { status: 'ok', data: parsedSoil, distanceKm: 0, fetchedAt: null };
      }
    } catch {
      soil = defaultSoilState();
    }
  }

  let sat = defaultSatState();
  if (raw.sat && typeof raw.sat === 'object') {
    try {
      const statsInput = raw.sat.stats?.properties?.statistics ?? raw.sat.stats;
      const parsedStats = statsInput ? parseStats(statsInput) : null;
      if (parsedStats) {
        sat = {
          status: 'ok',
          data: {
            date: raw.sat.date ?? null,
            ndvi: parsedStats.ndvi,
            ndmi: parsedStats.ndmi,
            clear: Boolean(parsedStats.clear),
          },
          fetchedAt: null,
        };
      }
    } catch {
      sat = defaultSatState();
    }
  }

  return {
    daily: raw.daily ?? null,
    hourly: raw.hourly ?? null,
    archive: raw.archive ?? null,
    soil,
    sat,
    fetchedAt: null,
    dailyFetchedAt: null,
    hourlyFetchedAt: null,
    modelRunAt: null,
    source: 'demo',
    offline: false,
  };
}

export function demoLive(rawJson) {
  if (rawJson !== undefined) {
    try {
      return buildDemoLiveFromJson(rawJson);
    } catch {
      return emptyLiveState({ source: 'demo', offline: false });
    }
  }

  return (async () => {
    try {
      if (typeof globalThis.fetch === 'function') {
        const res = await globalThis.fetch('./data/demo-v2.json', { cache: 'no-cache' });
        if (res && res.ok) {
          const json = await res.json();
          return buildDemoLiveFromJson(json);
        }
      }
    } catch {
      // Fallback for Node test environments without relative fetch
    }
    try {
      if (typeof process !== 'undefined' && process.versions?.node) {
        const { readFile } = await import('node:fs/promises');
        const url = new URL('../data/demo-v2.json', import.meta.url);
        const text = await readFile(url, 'utf8');
        return buildDemoLiveFromJson(JSON.parse(text));
      }
    } catch {
      // Ignore fallback errors
    }
    return emptyLiveState({ source: 'demo', offline: false });
  })();
}

export function dropLive(fieldId) {
  try {
    if (!fieldId) return false;
    latestSeqByField.set(fieldId, ++nextReqSeq);
    latestPosByField.delete(fieldId);
    const active = inFlight.get(fieldId);
    if (active) {
      if (active.controller) active.controller.abort();
      inFlight.delete(fieldId);
    }
    return removeLiveCache(fieldId);
  } catch {
    return false;
  }
}
