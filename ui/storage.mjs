import {validBook,validOrder,readingKey,readingsOverlap,eventVolumeM3,accountedEvents} from './ledger.mjs';
import {validPolygon} from './boundary.mjs';
import { COTTON_MATURITY, CROPS, SOILS, CLIMATE_BY_ID } from '../engine/index.mjs';
import { isStartDate, isValidIsoDate, todayTashkent } from './dom.mjs';

const KEY_FIELDS = 'tomchi.v1.fields';
const KEY_EVENTS = 'tomchi.v1.events';
const KEY_DATASET = 'tomchi.v1.dataset';
const KEY_DELETED = 'tomchi.v1.deleted';
const DATASET_KEYS = new Set([KEY_DATASET, KEY_FIELDS, KEY_EVENTS, KEY_DELETED]);
const KEY_ACTIVE = 'tomchi.v1.activeFieldId';
const KEY_LIVE_PREFIX = 'tomchi.live.';
const OLD_WEATHER_PREFIX = 'tomchi.v1.weather.';

const VALID_SALINITIES = new Set([null, 'none', 'light', 'medium', 'strong']);
const VALID_PROFILES = new Set([null, 'deep', 'medium', 'thin']);
const VALID_LAYERINGS = new Set([
  null,
  'uniform',
  'lighter_below',
  'heavier_below',
  'layered',
  'gravel_below',
]);
const VALID_GMRS = new Set([null, 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX']);
const VALID_WATER_SOURCES = new Set([null, 'canal', 'well', 'pond']);
const VALID_GW_SOURCES = new Set([null, 'measured', 'guess', 'map']);
const VALID_LEVELS = new Set([null, 'low', 'mid', 'high']);
const VALID_MOISTURE_LEVELS = new Set(['dry', 'half', 'moist', 'wet']);
const VALID_STAGES = new Set(['dev', 'mid', 'late']);
const ENGINE_EVENT_TYPES = new Set(['irrigation', 'moisture', 'rain']);

const cleanedStorages = new WeakSet();
let errorHandler = null;

export function setStorageErrorHandler(fn) {
  errorHandler = fn;
}

function reportError(message) {
  if (typeof errorHandler === 'function') {
    errorHandler(message);
  }
}

function cleanupOldWeatherCaches(ls) {
  if (!ls || cleanedStorages.has(ls)) return;
  cleanedStorages.add(ls);
  if (typeof ls.length !== 'number' || typeof ls.key !== 'function') return;
  try {
    const toRemove = [];
    for (let i = 0; i < ls.length; i += 1) {
      const k = ls.key(i);
      if (typeof k === 'string' && k.startsWith(OLD_WEATHER_PREFIX)) {
        toRemove.push(k);
      }
    }
    for (const k of toRemove) {
      ls.removeItem(k);
    }
  } catch {
    // Ignore storage enumeration errors
  }
}

function getStorage() {
  let ls = null;
  if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
    ls = globalThis.localStorage;
  } else if (typeof window !== 'undefined' && window.localStorage) {
    ls = window.localStorage;
  }
  if (ls) {
    cleanupOldWeatherCaches(ls);
  }
  return ls;
}

function safeGet(key) {
  try {
    const ls = getStorage();
    return ls ? ls.getItem(key) : null;
  } catch {
    reportError(
      'Xotiradan o‘qib bo‘lmadi (brauzer cheklovi). Ma’lumotlar faqat shu sahifa ochiq paytda saqlanadi.'
    );
    return null;
  }
}

function safeSet(key, value) {
  try {
    const ls = getStorage();
    if (!ls) return false;
    ls.setItem(key, value);
    return true;
  } catch {
    reportError(
      'Qurilma xotirasiga saqlab bo‘lmadi (xotira to‘lgan yoki yopiq rejim). Ma’lumotlaringizni zaxira nusxa qilib yuklab oling.'
    );
    return false;
  }
}

function safeRemove(key) {
  try {
    const ls = getStorage();
    if (!ls) return false;
    ls.removeItem(key);
    return true;
  } catch {
    reportError('Qurilma xotirasidan o‘chirib bo‘lmadi.');
    return false;
  }
}

function safeJsonParse(raw, fallback) {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function stripStageDays(field) {
  if (!field || typeof field !== 'object') return field;
  if (!Object.prototype.hasOwnProperty.call(field, 'stageDays')) return field;
  const { stageDays: _dropped, ...rest } = field;
  return rest;
}

const MAX_DELETED_IDS = 1000;

/** Ids of deleted records, oldest first. */
export function mergeDeletedIds(own, incoming = []) {
  const [saved, added] = [own, incoming].map((list) =>
    [...new Set(Array.isArray(list) ? list.filter((id) => typeof id === 'string' && id) : [])]);
  // P34: a full list has already dropped its oldest ids. What stands before the first common one is older still:
  // taking it back would push out newer ids here and there in turn, for ever.
  const known = new Set(saved);
  const common = saved.length < MAX_DELETED_IDS ? 0 : Math.max(0, added.findIndex((id) => known.has(id)));
  return [...new Set([...saved, ...added.slice(common)])].slice(-MAX_DELETED_IDS);
}

export function isDatasetStorageKey(key) {
  return key === null || DATASET_KEYS.has(key);
}

export function loadDataset() {
  const ls = getStorage();
  const stored = safeJsonParse(ls?.getItem(KEY_DATASET), null);
  const fields = stored?.fields ?? safeJsonParse(ls?.getItem(KEY_FIELDS), []);
  const events = stored?.events ?? safeJsonParse(ls?.getItem(KEY_EVENTS), []);
  const deleted = stored?.deleted ?? safeJsonParse(ls?.getItem(KEY_DELETED), null);
  return {
    fields: Array.isArray(fields)
      ? fields.filter((field) => typeof field?.id === 'string').map(stripStageDays) : [],
    events: Array.isArray(events)
      ? events.filter((event) => typeof event?.id === 'string' && typeof event.fieldId === 'string') : [],
    deleted: { fields: mergeDeletedIds(deleted?.fields), events: mergeDeletedIds(deleted?.events) },
  };
}

export function saveDataset(dataset) {
  try {
    const ls = getStorage();
    const payload = JSON.stringify({ ...dataset, fields: dataset.fields.map(stripStageDays) });
    if (ls) {
      try {
        ls.setItem(KEY_DATASET, payload);
      } catch (error) {
        if (error?.name !== 'QuotaExceededError') throw error;
        let evicted = false;
        while (evictOldestLiveCache(ls)) evicted = true;
        if (!evicted) throw error;
        ls.setItem(KEY_DATASET, payload);
      }
      // The dataset is authoritative. The separate key exposes the deletion lists
      // in the documented format without splitting the transaction.
      try {
        const deleted = JSON.stringify(dataset.deleted);
        if (ls.getItem(KEY_DELETED) !== deleted) ls.setItem(KEY_DELETED, deleted);
      } catch {
        // A full mirror cannot invalidate the committed dataset.
      }
      try {
        ls.removeItem(KEY_FIELDS);
        ls.removeItem(KEY_EVENTS);
      } catch {
        // The canonical dataset remains committed.
      }
      return true;
    }
  } catch {
    // The previous dataset remains in storage after a failed setItem.
  }
  reportError('Qurilma xotirasiga saqlab bo‘lmadi. Joy bo‘shatib, qayta urinib ko‘ring.');
  return false;
}

export function loadFields() {
  try {
    return loadDataset().fields;
  } catch {
    return [];
  }
}

export function saveFields(fields) {
  try {
    return saveDataset({ ...loadDataset(), fields: Array.isArray(fields) ? fields : [] });
  } catch {
    return false;
  }
}

export function loadEvents() {
  try {
    return loadDataset().events;
  } catch {
    return [];
  }
}

export function saveEvents(events) {
  try {
    return saveDataset({ ...loadDataset(), events: Array.isArray(events) ? events : [] });
  } catch {
    return false;
  }
}

export function loadActiveFieldId() {
  return safeGet(KEY_ACTIVE);
}

export function saveActiveFieldId(id) {
  if (!id) {
    return safeRemove(KEY_ACTIVE);
  }
  return safeSet(KEY_ACTIVE, id);
}

function cacheEntryTimestamp(rawJson) {
  const parsed = safeJsonParse(rawJson, null);
  if (!parsed || typeof parsed !== 'object') return 0;
  const candidates = [
    parsed.dailyFetchedAt ?? parsed.fetchedAt, parsed.hourlyFetchedAt,
    parsed.soil?.fetchedAt, parsed.sat?.fetchedAt,
  ];
  let best = 0;
  for (const iso of candidates) {
    if (typeof iso === 'string') {
      const ts = Date.parse(iso);
      if (Number.isFinite(ts) && ts > best) best = ts;
    }
  }
  return best;
}

function evictOldestLiveCache(ls, excludeKey) {
  if (!ls || typeof ls.length !== 'number' || typeof ls.key !== 'function') return false;
  let oldestKey = null;
  let oldestTs = Infinity;
  for (let i = 0; i < ls.length; i += 1) {
    const k = ls.key(i);
    if (typeof k !== 'string' || !k.startsWith(KEY_LIVE_PREFIX) || k === excludeKey) continue;
    const ts = cacheEntryTimestamp(ls.getItem(k));
    if (ts < oldestTs) {
      oldestTs = ts;
      oldestKey = k;
    }
  }
  if (!oldestKey) return false;
  ls.removeItem(oldestKey);
  return true;
}

export function loadLiveCache(fieldId) {
  if (!fieldId) return null;
  const data = safeJsonParse(safeGet(KEY_LIVE_PREFIX + fieldId), null);
  if (!data || typeof data !== 'object') return null;
  return data;
}

export function saveLiveCache(fieldId, entry) {
  if (!fieldId || !entry || typeof entry !== 'object') return false;
  const ls = getStorage();
  if (!ls) return false;
  const targetKey = KEY_LIVE_PREFIX + fieldId;
  let payload;
  try {
    payload = JSON.stringify(entry);
  } catch {
    return false;
  }
  for (let attempt = 0; attempt < 64; attempt += 1) {
    try {
      ls.setItem(targetKey, payload);
      return true;
    } catch {
      const evicted = evictOldestLiveCache(ls, targetKey);
      if (!evicted) {
        reportError(
          'Qurilma xotirasi to‘lgan: jonli ob-havo keshini saqlab bo‘lmadi.'
        );
        return false;
      }
    }
  }
  return false;
}

export function removeLiveCache(fieldId) {
  if (!fieldId) return false;
  return safeRemove(KEY_LIVE_PREFIX + fieldId);
}

export function loadWeatherCache(fieldId) {
  const data = loadLiveCache(fieldId);
  if (!data || !data.fetchedAt || (!data.daily && !data.raw)) {
    return null;
  }
  return data;
}

export function saveWeatherCache(fieldId, entry) {
  return saveLiveCache(fieldId, entry);
}

export function removeWeatherCache(fieldId) {
  return removeLiveCache(fieldId);
}

export function engineEvents(events) {
  if (!Array.isArray(events)) return [];
  const out = [];
  for (const e of accountedEvents(events)) {
    if (!e || typeof e !== 'object' || !ENGINE_EVENT_TYPES.has(e.type)) continue;
    if (e.type === 'irrigation' && e.m3 == null) {
      const m3 = eventVolumeM3(e);
      out.push({ ...e, ...(e.hours == null && e.minutes > 0 ? {hours:e.minutes / 60} : {}),
        ...(m3 > 0 ? {m3} : {unknownVolume:true}) });
    } else out.push(e);
  }
  return out;
}

export function buildBackupPayload({ fields, events }) {
  const cleanFields = Array.isArray(fields) ? fields.map(stripStageDays) : [];
  return {
    app: 'tomchi',
    version: 2,
    exportedAt: new Date().toISOString(),
    fields: cleanFields,
    events: Array.isArray(events) ? events : [],
  };
}

function isFiniteOrNull(val) {
  return val === null || val === undefined || (typeof val === 'number' && Number.isFinite(val));
}

function checkEnum(val, allowedSet) {
  const normalized = val === undefined ? null : val;
  return allowedSet.has(normalized) ? { ok: true, value: normalized } : { ok: false };
}

function checkOptionalBool(val) {
  if (val === undefined || val === null) return { ok: true, value: false };
  if (typeof val === 'boolean') return { ok: true, value: val };
  return { ok: false };
}

function checkIntRangeOrNull(val, min, max) {
  if (val === undefined || val === null) return { ok: true, value: null };
  if (typeof val === 'number' && Number.isInteger(val) && val >= min && val <= max) {
    return { ok: true, value: val };
  }
  return { ok: false };
}

function validateShifts(rawShifts) {
  if (rawShifts === undefined || rawShifts === null) return { ok: true, value: null };
  if (!Array.isArray(rawShifts) || rawShifts.length < 2 || rawShifts.length > 24) {
    return { ok: false };
  }
  const seenIds = new Set();
  const shifts = [];
  for (const s of rawShifts) {
    if (!s || typeof s !== 'object') return { ok: false };
    if (typeof s.id !== 'string' || !s.id.trim()) return { ok: false };
    if (typeof s.name !== 'string' || !s.name.trim()) return { ok: false };
    if (typeof s.areaHa !== 'number' || !Number.isFinite(s.areaHa) || s.areaHa <= 0 || s.areaHa > 100000) {
      return { ok: false };
    }
    const id = s.id.trim().slice(0, 80);
    if (seenIds.has(id)) return { ok: false };
    seenIds.add(id);
    shifts.push({
      id,
      name: s.name.trim().slice(0, 120),
      areaHa: s.areaHa,
    });
  }
  return { ok: true, value: shifts };
}

function validateField(raw, validRegionIds) {
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.id !== 'string' || !raw.id.trim()) return null;
  if (typeof raw.name !== 'string' || !raw.name.trim()) return null;
  if (!CROPS || !CROPS[raw.cropId]) return null;
  const soilValid = Boolean(SOILS && SOILS[raw.soilId]) || raw.soilId === 'light_loam';
  if (!soilValid) return null;
  if (!isStartDate(raw.startDate)) return null;
  if (typeof raw.areaHa !== 'number' || !Number.isFinite(raw.areaHa) || raw.areaHa <= 0 || raw.areaHa > 100000) {
    return null;
  }
  if (typeof raw.lat !== 'number' || !Number.isFinite(raw.lat) || raw.lat < -90 || raw.lat > 90) {
    return null;
  }
  if (typeof raw.lon !== 'number' || !Number.isFinite(raw.lon) || raw.lon < -180 || raw.lon > 180) {
    return null;
  }
  const regionId = raw.regionId;

  const salinity = checkEnum(raw.salinity, VALID_SALINITIES);
  if (!salinity.ok) return null;

  if (!isFiniteOrNull(raw.canopyPct) || (raw.canopyPct !== null && raw.canopyPct !== undefined && (raw.canopyPct < 0 || raw.canopyPct > 100))) {
    return null;
  }
  if (!isFiniteOrNull(raw.gwDepthM) || (raw.gwDepthM !== null && raw.gwDepthM !== undefined && raw.gwDepthM < 0)) {
    return null;
  }
  if (!isFiniteOrNull(raw.ecw) || (raw.ecw !== null && raw.ecw !== undefined && raw.ecw < 0)) {
    return null;
  }
  if (!isFiniteOrNull(raw.flowM3h) || (raw.flowM3h !== null && raw.flowM3h !== undefined && raw.flowM3h <= 0)) {
    return null;
  }
  if (!isFiniteOrNull(raw.eu) || (raw.eu !== null && raw.eu !== undefined && (raw.eu < 0.5 || raw.eu > 1))) {
    return null;
  }
  if (!isFiniteOrNull(raw.maxHoursPerDay) || (raw.maxHoursPerDay !== null && raw.maxHoursPerDay !== undefined && (raw.maxHoursPerDay <= 0 || raw.maxHoursPerDay > 24))) {
    return null;
  }
  if (!isFiniteOrNull(raw.stonePct) || (raw.stonePct !== null && raw.stonePct !== undefined && (raw.stonePct < 0 || raw.stonePct > 80))) {
    return null;
  }

  const profile = checkEnum(raw.profile, VALID_PROFILES);
  const layering = checkEnum(raw.layering, VALID_LAYERINGS);
  const gmr = checkEnum(raw.gmr, VALID_GMRS);
  const waterSource = checkEnum(raw.waterSource, VALID_WATER_SOURCES);
  const gwSource = checkEnum(raw.gwSource, VALID_GW_SOURCES);
  const level = checkEnum(raw.level, VALID_LEVELS);
  const startHour = checkIntRangeOrNull(raw.startHour, 0, 23);
  const pClass = checkIntRangeOrNull(raw.pClass, 1, 5);
  const kClass = checkIntRangeOrNull(raw.kClass, 1, 5);
  const youngOrchard = checkOptionalBool(raw.youngOrchard);
  const soilAuto = checkOptionalBool(raw.soilAuto);
  const shifts = validateShifts(raw.shifts);

  if (
    !profile.ok ||
    !layering.ok ||
    !gmr.ok ||
    !waterSource.ok ||
    !gwSource.ok ||
    !level.ok ||
    !startHour.ok ||
    !pClass.ok ||
    !kClass.ok ||
    !youngOrchard.ok ||
    !soilAuto.ok ||
    !shifts.ok
  ) {
    return null;
  }

  let emitter = null;
  if (raw.emitter && typeof raw.emitter === 'object') {
    const lph = Number(raw.emitter.lph);
    const rowSpacingM = Number(raw.emitter.rowSpacingM);
    const emitterSpacingM = Number(raw.emitter.emitterSpacingM);
    if (
      Number.isFinite(lph) && lph > 0 &&
      Number.isFinite(rowSpacingM) && rowSpacingM > 0 &&
      Number.isFinite(emitterSpacingM) && emitterSpacingM > 0
    ) {
      emitter = { lph, rowSpacingM, emitterSpacingM };
    }
  }

  let waterDays = null;
  if (Array.isArray(raw.waterDays)) {
    const cleaned = [...new Set(raw.waterDays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort();
    waterDays = cleaned.length > 0 ? cleaned : null;
  }

  // Only allowlisted properties are kept; stageDays and unknown properties are dropped.
  if ((raw.book!=null&&!validBook(raw.book)) || (raw.boundary!=null&&!validPolygon(raw.boundary))) return null;
  return {
    ...(raw.book?{book:raw.book}:{}),
    ...(raw.boundary?{boundary:raw.boundary}:{}),
    satellite: raw.satellite===true,
    id: raw.id.trim().slice(0, 80),
    name: raw.name.trim().slice(0, 120),
    lat: raw.lat,
    lon: raw.lon,
    regionId,
    cropId: raw.cropId,
    startDate: raw.startDate,
    areaHa: raw.areaHa,
    soilId: raw.soilId,
    mulch: Boolean(raw.mulch),
    canopyPct: raw.canopyPct ?? null,
    gwDepthM: raw.gwDepthM ?? null,
    ecw: raw.ecw ?? null,
    salinity: salinity.value,
    flowM3h: raw.flowM3h ?? null,
    emitter,
    eu: raw.eu ?? null,
    maxHoursPerDay: raw.maxHoursPerDay ?? null,
    waterDays,
    stonePct: raw.stonePct ?? null,
    profile: profile.value,
    layering: layering.value,
    gmr: gmr.value,
    waterSource: waterSource.value,
    shifts: shifts.value,
    startHour: startHour.value,
    gwSource: gwSource.value,
    level: level.value,
    pClass: pClass.value,
    kClass: kClass.value,
    youngOrchard: youngOrchard.value,
    maturity: raw.cropId === 'cotton' && Object.hasOwn(COTTON_MATURITY, raw.maturity ?? '') ? raw.maturity : null,
    soilAuto: soilAuto.value,
    ...(typeof raw.updatedAt === 'string' && Number.isFinite(Date.parse(raw.updatedAt))
      ? { updatedAt: raw.updatedAt } : {}),
  };
}

function validateEvent(raw, fieldIdSet) {
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.id !== 'string' || !raw.id.trim()) return null;
  if (typeof raw.fieldId !== 'string' || !fieldIdSet.has(raw.fieldId)) return null;
  if (!isValidIsoDate(raw.date)) return null;

  const id = raw.id.trim().slice(0, 80);

  if (raw.type === 'irrigation') {
    const hasHours = raw.hours !== undefined && raw.hours !== null;
    const hasMinutes = raw.minutes !== undefined && raw.minutes !== null;
    const hasM3 = raw.m3 !== undefined && raw.m3 !== null;

    if (hasHours && (typeof raw.hours !== 'number' || !Number.isFinite(raw.hours) || raw.hours <= 0)) {
      return null;
    }
    if (
      hasMinutes &&
      (typeof raw.minutes !== 'number' || !Number.isFinite(raw.minutes) || raw.minutes <= 0 || raw.minutes > 1440)
    ) {
      return null;
    }
    if (hasM3) {
      if (typeof raw.m3 !== 'number' || !Number.isFinite(raw.m3) || raw.m3 < 0) return null;
      if (raw.m3 === 0 && !hasHours && !hasMinutes) return null;
    }
    if (!hasM3 && !hasHours && !hasMinutes) return null;

    if (raw.source !== undefined && raw.source !== null && raw.source !== 'bridge') {
      return null;
    }

    const event = {
      id,
      fieldId: raw.fieldId,
      date: raw.date,
      type: 'irrigation',
    };
    for(const key of ['planM3','meterBefore','meterAfter']) {
      if(raw[key]!=null){
        if(!Number.isFinite(raw[key])||raw[key]<0)return null;
        event[key]=raw[key];
      }
    }
    if (raw.meterBefore!=null || raw.meterAfter!=null) {
      if (!hasM3 || !Number.isFinite(raw.meterBefore) || !Number.isFinite(raw.meterAfter) ||
          raw.meterAfter<=raw.meterBefore || Math.abs(raw.meterAfter-raw.meterBefore-raw.m3)>1e-7) return null;
    }
    if (raw.flowAtTime != null) {
      if (!Number.isFinite(raw.flowAtTime) || raw.flowAtTime <= 0) return null;
      event.flowAtTime = raw.flowAtTime;
    }
    if (raw.meterId != null) {
      if (typeof raw.meterId !== 'string' || raw.meterId.length > 60) return null;
      event.meterId = raw.meterId.trim();
    }
    if(typeof raw.reason==='string')event.reason=raw.reason.slice(0,160);
    if (hasM3) event.m3 = raw.m3;
    if (hasHours) event.hours = raw.hours;
    if (hasMinutes) event.minutes = raw.minutes;
    if (raw.source === 'bridge') event.source = 'bridge';
    if (isValidIsoDate(raw.startedOn) && raw.startedOn <= raw.date) event.startedOn = raw.startedOn;
    return event;
  }

  if (raw.type === 'moisture') {
    const hasLevel = raw.level !== undefined && raw.level !== null;
    const hasVwc = raw.vwcPct !== undefined && raw.vwcPct !== null;
    if (!hasLevel && !hasVwc) return null;
    if (hasLevel && !VALID_MOISTURE_LEVELS.has(raw.level)) return null;
    if (hasVwc && (typeof raw.vwcPct !== 'number' || !Number.isFinite(raw.vwcPct) || raw.vwcPct < 0 || raw.vwcPct > 100)) {
      return null;
    }
    if (raw.assumed !== undefined && raw.assumed !== null && typeof raw.assumed !== 'boolean') {
      return null;
    }

    const event = {
      id,
      fieldId: raw.fieldId,
      date: raw.date,
      type: 'moisture',
    };
    if (hasLevel) event.level = raw.level;
    else event.vwcPct = raw.vwcPct;
    if (raw.assumed === true) event.assumed = true;
    return event;
  }

  if (raw.type === 'rain') {
    if (!Number.isFinite(raw.mm) || raw.mm < 0 || raw.mm > 300) return null;
    return { id, fieldId: raw.fieldId, date: raw.date, type: 'rain', mm: raw.mm };
  }

  if (raw.type === 'stage') {
    if (!VALID_STAGES.has(raw.stage)) return null;
    return {
      id,
      fieldId: raw.fieldId,
      date: raw.date,
      type: 'stage',
      stage: raw.stage,
    };
  }

  if (raw.type === 'task') {
    if (typeof raw.taskId !== 'string' || !raw.taskId.trim()) return null;
    return {
      id,
      fieldId: raw.fieldId,
      date: raw.date,
      type: 'task',
      ...(typeof raw.taskTitle==='string'?{taskTitle:raw.taskTitle.trim().slice(0,180)}:{}),
      taskId: raw.taskId.trim().slice(0, 80),
    };
  }

  return null;
}

export function prepareExport(dataset, regions, today) {
  const payload = buildBackupPayload(dataset);
  const json = JSON.stringify(payload,null,2);
  const check = parseAndValidateBackup(json,regions,today);
  if (!check.ok) return {ok:false,error:check.error,json};
  return {ok:true,json};
}

export function parseAndValidateBackup(jsonText, regions, today = todayTashkent()) {
  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return { ok: false, error: 'Fayl JSON formatida emas yoki buzilgan.' };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'Zaxira fayli tuzilmasi noto‘g‘ri.' };
  }
  if (parsed.app !== 'tomchi' || (parsed.version !== 1 && parsed.version !== 2)) {
    return { ok: false, error: 'Bu fayl Drip Irrigation ilovasining zaxira nusxasi emas.' };
  }
  if (!Array.isArray(parsed.fields) || !Array.isArray(parsed.events)) {
    return { ok: false, error: 'Faylda dalalar yoki yozuvlar ro‘yxati topilmadi.' };
  }

  const validRegionIds = Array.isArray(regions) ? new Set(regions.map((r) => r.id)) : null;
  const fields = [];
  const fieldIdSet = new Set();
  const fieldRows = new Map();

  for (const [idx,item] of parsed.fields.entries()) {
    if(Array.isArray(item?.book?.orders)){
      const bad=item.book.orders.findIndex(o=>!validOrder(o));
      if(bad!==-1)return {ok:false,error:(idx+1)+'-dala, '+(bad+1)+'-buyurtma. Holat, sana va hajmlarni tekshiring.'};
    }
    if (!Object.hasOwn(CLIMATE_BY_ID,item?.regionId) || (validRegionIds?.size && !validRegionIds.has(item.regionId)))
      return {ok:false,error:(idx+1)+'-dala. Hududni tekshiring.'};
    const days = item.waterDays;
    if (days != null && (!Array.isArray(days) || !days.length || days.some(d=>!Number.isInteger(d) || d<0 || d>6)))
      return {ok:false,error:(idx+1)+'-dala. Suv keladigan kunlarni tekshiring.'};
    const valid = validateField(item, validRegionIds);
    if (!valid) {
      return { ok: false, error: 'Dalalardan birining ma’lumoti noto‘g‘ri yoki to‘liq emas.' };
    }
    if (item.pendingSeason != null) {
      const next = item.pendingSeason;
      const planned = validateField(next,validRegionIds);
      if (!planned || next.pendingSeason || next.book || next.id !== item.id || next.startDate <= item.startDate ||
          !Object.hasOwn(CLIMATE_BY_ID,next.regionId) || (validRegionIds?.size && !validRegionIds.has(next.regionId)) ||
          (next.waterDays != null && (!Array.isArray(next.waterDays) || !next.waterDays.length ||
            next.waterDays.some(d=>!Number.isInteger(d)||d<0||d>6))))
        return {ok:false,error:(idx+1)+'-dalada kelgusi mavsum noto‘g‘ri.'};
      const {satellite, boundary, updatedAt, ...settings} = planned;
      valid.pendingSeason = settings;
    }
    if (fieldIdSet.has(valid.id)) return {ok:false,error:fieldRows.get(valid.id)+' va '+(idx+1)+'-dalalar ID raqami bir xil. Ikkalasini tekshiring.'};
    fieldRows.set(valid.id,idx+1);
    fieldIdSet.add(valid.id);
    fields.push(valid);
  }

  const events = [];
  const eventIdSet = new Map();
  const readings = new Map();
  for (const [idx,item] of parsed.events.entries()) {
    if (isValidIsoDate(item?.date) && item.date > today)
      return {ok:false,error:(idx+1)+'-yozuv. Bajarilgan ish kelajak sanasiga yozilmaydi.'};
    const valid = validateEvent(item, fieldIdSet);
    if (!valid) {
      return { ok: false, error: (idx+1)+'-yozuv. Sana, dala, hajm va hisoblagich ko‘rsatkichlarini tekshiring.' };
    }
    if (eventIdSet.has(valid.id)) return {ok:false,error:eventIdSet.get(valid.id)+' va '+(idx+1)+'-yozuvlar ID raqami bir xil.'};
    if(valid.meterBefore!=null){
      const key = readingKey(valid);
      if (!readings.has(key)) readings.set(key,[]);
      readings.get(key).push({event:valid,row:idx+1});
    }
    eventIdSet.set(valid.id,idx+1);
    events.push(valid);
  }

  for (const group of readings.values()) {
    group.sort((a,b)=>a.event.meterBefore-b.event.meterBefore);
    for(let i=1;i<group.length;i++){
      if (readingsOverlap(group[i-1].event,group[i].event))
        return {ok:false,error:group[i-1].row+' va '+group[i].row+'-yozuvlarda hisoblagich oraliqlari kesishadi. Hisoblagich nomi va ko‘rsatkichlarini tekshiring.'};
    }
  }
  return { ok: true, fields, events };
}
