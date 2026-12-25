import { addDays, diffDays, weekday } from './dates.mjs';
import { CROPS, cropState } from './crops.mjs';
import { SOILS, capillaryRise } from './soils.mjs';
import { climateDay, weatherSeries } from './weather.mjs';
import { hoursText, leachingRequirement, systemFlowM3h } from './hydraulics.mjs';

import { bestStart } from './atmos.mjs';

// The last permitted date is inclusive. Carry overnight work into the next
// day's available window before computing the last day's deliverable volume.
function limitSeason(days, field, flow, cutoff, forecastHours = []) {
  if (!(flow > 0) || !days.length || addDays(days.at(-1).date, 1) < cutoff) return 0;
  let freeAt = 0;
  let unmet = 0;
  const until = Date.parse(cutoff + 'T00:00:00+05:00');
  for (const day of days) {
    let hour = field.startHour ?? bestStart({hours:forecastHours, date:day.date, runHours:day.hours}).startHour;
    if (field.startHour == null && addDays(day.date,1) === cutoff) {
      hour = Math.min(hour, Math.max(0, Math.floor(24 - day.hours + 1e-9)));
      day.startHour = hour;
    }
    const start = Math.max(freeAt, Date.parse(day.date + 'T00:00:00+05:00') + hour * 3600000);
    const available = Math.max(0, (until - start) / 3600000);
    if (day.hours > available) {
      unmet += day.m3 - available * flow;
      day.hours = available;
      day.m3 = available * flow;
      day.startHour = hour;
    }
    freeAt = start + day.hours * 3600000;
  }
  while (days.length && days.at(-1).m3 <= 0) days.pop();
  return unmet;
}

const MAX_PLAN_DAYS = 7;
const LATE_SEARCH_DAYS = 14;
const SPLIT_LATE_SCAN_DAYS = 60;
const VALID_SALINITY = new Set(['none', 'light', 'medium', 'strong']);
const VALID_MOISTURE_LEVELS = new Set(['dry', 'half', 'moist', 'wet']);
const VALID_PROFILES = new Set(['deep', 'medium', 'thin']);
const VALID_LAYERINGS = new Set(['uniform', 'lighter_below', 'heavier_below', 'layered', 'gravel_below']);
const VALID_GMRS = new Set(['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX']);
const VALID_WATER_SOURCES = new Set(['canal', 'well', 'pond']);

function stoneFactorFor(field) {
  if (!field || field.stonePct === null || field.stonePct === undefined) {
    return 1;
  }
  if (
    typeof field.stonePct !== 'number' ||
    !Number.isFinite(field.stonePct) ||
    field.stonePct < 0 ||
    field.stonePct > 80
  ) {
    throw new RangeError('Field stonePct must be in [0, 80]');
  }
  return 1 - field.stonePct / 100;
}

function effectiveRootDepth(field, rootM) {
  if (!field || field.profile === null || field.profile === undefined) {
    return rootM;
  }
  if (!VALID_PROFILES.has(field.profile)) {
    throw new RangeError(`Invalid field profile: ${field.profile}`);
  }
  const cap = field.profile === 'thin' ? 0.4 : field.profile === 'medium' ? 0.75 : Infinity;
  return Math.min(rootM, cap);
}

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

function isShallowSaltyGw(field) {
  return (
    field.gwDepthM !== null &&
    field.gwDepthM !== undefined &&
    field.gwDepthM < 2 &&
    (field.salinity === 'medium' ||
      field.salinity === 'strong' ||
      (field.ecw !== null && field.ecw !== undefined && field.ecw > 3))
  );
}

function isSaltyWater(field, crop) {
  if (field.ecw === null || field.ecw === undefined) {
    return false;
  }
  if (crop.eceThreshold !== null && crop.eceThreshold !== undefined) {
    return field.ecw > crop.eceThreshold / 1.5;
  }
  return field.ecw > 1.5;
}

function resolveCrop(crop) {
  const c = typeof crop === 'string' ? CROPS[crop] : crop;
  if (!c || typeof c !== 'object') {
    throw new RangeError('Missing or invalid crop');
  }
  return c;
}

function resolveSoil(soil) {
  const s = typeof soil === 'string' ? SOILS[soil] : soil;
  if (!s || typeof s !== 'object') {
    throw new RangeError('Missing or invalid soil');
  }
  return s;
}

function validateState(state) {
  if (
    !state ||
    typeof state !== 'object' ||
    typeof state.kc !== 'number' ||
    !Number.isFinite(state.kc) ||
    state.kc < 0 ||
    typeof state.rootM !== 'number' ||
    !Number.isFinite(state.rootM) ||
    state.rootM <= 0
  ) {
    throw new RangeError('Invalid crop state');
  }
}

function validateField(field) {
  if (!field || typeof field !== 'object') {
    throw new RangeError('Missing or invalid field');
  }
  const crop = resolveCrop(field.cropId);
  const soil = resolveSoil(field.soilId);
  diffDays(field.startDate, field.startDate);

  if (typeof field.areaHa !== 'number' || !Number.isFinite(field.areaHa) || field.areaHa <= 0) {
    throw new RangeError('Field areaHa must be > 0');
  }
  if (field.canopyPct !== null && field.canopyPct !== undefined) {
    if (
      typeof field.canopyPct !== 'number' ||
      !Number.isFinite(field.canopyPct) ||
      field.canopyPct < 0 ||
      field.canopyPct > 100
    ) {
      throw new RangeError('Field canopyPct must be in [0, 100]');
    }
  }
  if (field.gwDepthM !== null && field.gwDepthM !== undefined) {
    if (typeof field.gwDepthM !== 'number' || !Number.isFinite(field.gwDepthM) || field.gwDepthM < 0) {
      throw new RangeError('Field gwDepthM must be >= 0');
    }
  }
  if (field.ecw !== null && field.ecw !== undefined) {
    if (typeof field.ecw !== 'number' || !Number.isFinite(field.ecw) || field.ecw < 0) {
      throw new RangeError('Field ecw must be >= 0');
    }
  }
  if (field.salinity !== null && field.salinity !== undefined) {
    if (!VALID_SALINITY.has(field.salinity)) {
      throw new RangeError(`Invalid field salinity: ${field.salinity}`);
    }
  }
  if (field.eu !== null && field.eu !== undefined) {
    if (typeof field.eu !== 'number' || !Number.isFinite(field.eu) || field.eu < 0.5 || field.eu > 1) {
      throw new RangeError('Field eu must be in [0.5, 1]');
    }
  }
  if (field.maxHoursPerDay !== null && field.maxHoursPerDay !== undefined) {
    if (
      typeof field.maxHoursPerDay !== 'number' ||
      !Number.isFinite(field.maxHoursPerDay) ||
      field.maxHoursPerDay <= 0 ||
      field.maxHoursPerDay > 24
    ) {
      throw new RangeError('Field maxHoursPerDay must be in (0, 24]');
    }
  }
  if (field.waterDays !== null && field.waterDays !== undefined) {
    if (!Array.isArray(field.waterDays)) {
      throw new RangeError('Field waterDays must be an array or null');
    }
    for (const wd of field.waterDays) {
      if (!Number.isInteger(wd) || wd < 0 || wd > 6) {
        throw new RangeError(`Invalid waterDays weekday: ${wd}`);
      }
    }
  }
  stoneFactorFor(field);
  effectiveRootDepth(field, 1);
  if (field.layering !== null && field.layering !== undefined && !VALID_LAYERINGS.has(field.layering)) {
    throw new RangeError(`Invalid field layering: ${field.layering}`);
  }
  if (field.gmr !== null && field.gmr !== undefined && !VALID_GMRS.has(field.gmr)) {
    throw new RangeError(`Invalid field gmr: ${field.gmr}`);
  }
  if (
    field.waterSource !== null &&
    field.waterSource !== undefined &&
    !VALID_WATER_SOURCES.has(field.waterSource)
  ) {
    throw new RangeError(`Invalid field waterSource: ${field.waterSource}`);
  }
  if (field.startHour !== null && field.startHour !== undefined) {
    if (!Number.isInteger(field.startHour) || field.startHour < 0 || field.startHour > 23) {
      throw new RangeError('Field startHour must be an integer in [0, 23]');
    }
  }
  if (field.shifts !== null && field.shifts !== undefined) {
    if (!Array.isArray(field.shifts) || field.shifts.length > 24) {
      throw new RangeError('Field shifts must be an array of at most 24 shifts');
    }
    for (const sh of field.shifts) {
      if (
        !sh ||
        typeof sh !== 'object' ||
        typeof sh.id !== 'string' ||
        sh.id.length === 0 ||
        typeof sh.name !== 'string' ||
        typeof sh.areaHa !== 'number' ||
        !Number.isFinite(sh.areaHa) ||
        sh.areaHa <= 0
      ) {
        throw new RangeError('Invalid shift object in field.shifts');
      }
    }
  }

  let effectiveCrop = crop;
  if (field.stageDays !== null && field.stageDays !== undefined) {
    if (
      !Array.isArray(field.stageDays) ||
      field.stageDays.length !== 4 ||
      field.stageDays.some((d) => !Number.isInteger(d) || d < 1 || d > 200)
    ) {
      throw new RangeError('Field stageDays must be 4 integers in [1, 200]');
    }
    effectiveCrop = { ...crop, stageDays: [...field.stageDays] };
  }

  const flow = systemFlowM3h(field);
  return { crop: effectiveCrop, soil, flow };
}

function validateEvents(events, through = null) {
  if (events === null || events === undefined) {
    return [];
  }
  if (!Array.isArray(events)) {
    throw new RangeError('events must be an array');
  }
  for (const ev of events) {
    if (!ev || typeof ev !== 'object') {
      throw new RangeError('Invalid event object');
    }
    diffDays(ev.date, ev.date);
    if (through !== null && ev.date > through) continue;
    if (ev.type === 'irrigation') {
      if (ev.startedOn != null && diffDays(ev.startedOn, ev.date) < 0) {
        throw new RangeError('Irrigation startedOn must be on or before date');
      }
      const hasM3 = ev.m3 !== null && ev.m3 !== undefined;
      const hasHours = ev.hours !== null && ev.hours !== undefined;
      if (!hasM3 && !hasHours) {
        throw new RangeError('Irrigation event requires m3 or hours');
      }
      if (hasM3 && (typeof ev.m3 !== 'number' || !Number.isFinite(ev.m3) || ev.m3 < 0)) {
        throw new RangeError('Irrigation event m3 must be >= 0');
      }
      if (
        hasHours &&
        (typeof ev.hours !== 'number' || !Number.isFinite(ev.hours) || ev.hours < 0)
      ) {
        throw new RangeError('Irrigation event hours must be >= 0');
      }
    } else if (ev.type === 'moisture') {
      const hasLevel = ev.level !== null && ev.level !== undefined;
      const hasVwc = ev.vwcPct !== null && ev.vwcPct !== undefined;
      if (!hasLevel && !hasVwc) {
        throw new RangeError('Moisture event requires level or vwcPct');
      }
      if (hasLevel && !VALID_MOISTURE_LEVELS.has(ev.level)) {
        throw new RangeError(`Invalid moisture level: ${ev.level}`);
      }
      if (
        hasVwc &&
        (typeof ev.vwcPct !== 'number' || !Number.isFinite(ev.vwcPct) || ev.vwcPct < 0 || ev.vwcPct > 100)
      ) {
        throw new RangeError('Moisture event vwcPct must be in [0, 100]');
      }
    } else {
      throw new RangeError(`Unknown event type: ${ev.type}`);
    }
  }
  return events;
}

/** Share of ETc left under plastic film; it follows the Kc curve because it depends on how much soil is shaded. */
export function mulchFactor(crop, state) {
  const [ini, mid, end] = crop.mulchKc ?? [0.80, 0.80, 0.80];
  const [kcIni, kcMid, kcEnd] = crop.kc;
  const between = (a, b, from, to) => (to === from ? b : a + Math.min(1, Math.max(0, (state.kc - from) / (to - from))) * (b - a));
  if (state.stage === 'dev') return between(ini, mid, kcIni, kcMid);
  if (state.stage === 'mid') return mid;
  if (state.stage === 'late') return between(mid, end, kcMid, kcEnd);
  return ini;
}

/**
 * Crop evapotranspiration ETc (mm/day) adjusted for mulch and perennial canopy cover.
 * @param {object} field
 * @param {object|string} crop
 * @param {object} state
 * @param {number} et0
 * @returns {number}
 */
export function etcFor(field, crop, state, et0) {
  if (!field || typeof field !== 'object') {
    throw new RangeError('Missing or invalid field');
  }
  const c = resolveCrop(crop);
  validateState(state);
  if (typeof et0 !== 'number' || !Number.isFinite(et0) || et0 < 0) {
    throw new RangeError('et0 must be >= 0');
  }
  if (field.canopyPct !== null && field.canopyPct !== undefined) {
    if (
      typeof field.canopyPct !== 'number' ||
      !Number.isFinite(field.canopyPct) ||
      field.canopyPct < 0 ||
      field.canopyPct > 100
    ) {
      throw new RangeError('Field canopyPct must be in [0, 100]');
    }
  }

  const mulchF = field.mulch ? mulchFactor(c, state) : 1;
  let canopyF = 1;
  if (c.perennial && field.canopyPct !== null && field.canopyPct !== undefined) {
    canopyF = Math.max(0.1, Math.min(1, field.canopyPct / 85));
  }
  return et0 * state.kc * mulchF * canopyF;
}

/**
 * Root-zone water storage limits (mm): TAW, RAW, and irrigation trigger.
 * @param {object} field
 * @param {object|string} crop
 * @param {object|string} soil
 * @param {object} state
 * @param {number} etc
 * @returns {{ taw: number, raw: number, trigger: number }}
 */
export function limits(field, crop, soil, state, etc) {
  if (field !== null && field !== undefined && typeof field !== 'object') {
    throw new RangeError('Invalid field');
  }
  const c = resolveCrop(crop);
  const s = resolveSoil(soil);
  validateState(state);
  if (typeof etc !== 'number' || !Number.isFinite(etc) || etc < 0) {
    throw new RangeError('etc must be >= 0');
  }

  const stoneFactor = stoneFactorFor(field);
  const rootM = effectiveRootDepth(field, state.rootM);
  const taw = 1000 * (s.fc - s.wp) * rootM * c.wettedPct * stoneFactor;
  const pPrime = clamp(c.p + 0.04 * (5 - etc), 0.1, 0.8);
  const raw = pPrime * taw;

  let trigger = raw;
  if (Array.isArray(c.fcTrigger) && c.fcTrigger.length === 3) {
    let fcTrig;
    if (state.stage === 'mid') {
      fcTrig = c.fcTrigger[1];
    } else if (state.stage === 'late' || state.status === 'ended') {
      fcTrig = c.fcTrigger[2];
    } else {
      fcTrig = c.fcTrigger[0];
    }
    const fcRule = (1 - fcTrig) * s.fc * 1000 * rootM * c.wettedPct * stoneFactor;
    trigger = Math.min(raw, Math.max(0, fcRule));
  }

  return { taw, raw, trigger };
}

/**
 * Daily soil root-zone water balance simulation from `from` to `to` inclusive.
 * @param {object} field
 * @param {Array<object>} weather
 * @param {Array<object>} events
 * @param {string} from
 * @param {string} to
 * @param {number} [dr0=0]
 * @returns {Array<object>}
 */
export function simulate(field, weather, events, from, to, dr0 = 0) {
  const { crop, soil, flow } = validateField(field);
  const span = diffDays(from, to);
  if (typeof dr0 !== 'number' || !Number.isFinite(dr0) || dr0 < 0) {
    throw new RangeError('dr0 must be >= 0');
  }
  if (!Array.isArray(weather)) {
    throw new RangeError('weather must be an array');
  }
  const evList = validateEvents(events);

  const weatherMap = new Map();
  for (const w of weather) {
    if (!w || typeof w !== 'object') {
      throw new RangeError('Invalid weather entry');
    }
    diffDays(w.date, w.date);
    if (typeof w.et0 !== 'number' || !Number.isFinite(w.et0) || w.et0 < 0) {
      throw new RangeError(`Invalid et0 for ${w.date}`);
    }
    const rain = w.rain === null || w.rain === undefined ? 0 : w.rain;
    if (typeof rain !== 'number' || !Number.isFinite(rain) || rain < 0) {
      throw new RangeError(`Invalid rain for ${w.date}`);
    }
    weatherMap.set(w.date, { ...w, rain });
  }

  const eventsByDate = new Map();
  for (const ev of evList) {
    let list = eventsByDate.get(ev.date);
    if (!list) {
      list = [];
      eventsByDate.set(ev.date, list);
    }
    list.push(ev);
  }

  if (span < 0) {
    return [];
  }

  const eu = field.eu ?? 0.85;
  const lr = leachingRequirement(field.ecw ?? null, crop.eceThreshold);
  const shallowSaltyGw = isShallowSaltyGw(field);
  const stoneFactor = stoneFactorFor(field);
  const hasProfile = field.profile !== null && field.profile !== undefined;
  const hasLayering = field.layering !== null && field.layering !== undefined;
  const crOpts =
    hasProfile || hasLayering
      ? { profile: field.profile ?? null, layering: field.layering ?? null }
      : undefined;
  const rows = [];
  let prevDr = dr0;

  for (let i = 0; i <= span; i += 1) {
    const date = addDays(from, i);
    const w = weatherMap.get(date) ?? (field.regionId ? climateDay(field.regionId, date) : null);
    if (!w) {
      throw new RangeError(`Missing weather data for ${date}`);
    }

    const state = cropState(crop, field.startDate, date);
    const etc = etcFor(field, crop, state, w.et0);
    const lim = limits(field, crop, soil, state, etc);
    const effRootM = effectiveRootDepth(field, state.rootM);

    // (1) Keep depletion in mm when root zone deepens (new subsoil at field capacity).
    const initialDrStart = clamp(prevDr, 0, lim.taw);
    const dayEvents = eventsByDate.get(date) || [];
    const { drStart, irrM3, refilled } = applyDayEvents(
      dayEvents,
      initialDrStart,
      soil,
      effRootM,
      stoneFactor,
      crop,
      lim,
      flow
    );

    // (2) Effective rainfall
    const peff = w.rain < 0.2 * w.et0 ? 0 : w.rain;

    // (3) Net irrigation
    const loggedNet = (irrM3 / (10 * field.areaHa)) * eu * (1 - lr);
    const irrigationNet = refilled ? Math.max(loggedNet, drStart - peff) : loggedNet;

    // (4) Depletion after inflow; negative = surplus still available to today's ET
    const afterInflow = drStart - peff - irrigationNet;
    const dr = Math.max(0, afterInflow);

    // (5) Water stress factor ks
    const denom = lim.taw - lim.raw;
    const ks = dr <= lim.raw ? 1 : denom > 0 ? Math.max(0, (lim.taw - dr) / denom) : 0;

    // (6) Adjusted ETc and capillary rise (capped at 30% of ETc; 0 if drainage > 0 or shallow salty GW)
    const etcAdj = ks * etc;
    // Deep percolation only after today's ET is met (FAO-56 Eq. 88)
    const drainage = Math.max(0, -(afterInflow + etcAdj));
    const potCr = shallowSaltyGw
      ? 0
      : capillaryRise(soil, field.gwDepthM ?? null, effRootM, crOpts);
    const cr = drainage > 0 ? 0 : Math.min(potCr, 0.3 * etc);

    // (7) End-of-day depletion
    const drEnd = clamp(afterInflow + etcAdj - cr, 0, lim.taw);

    rows.push({
      date,
      etc,
      ks,
      rain: peff,
      cr,
      irrigationNet,
      drainage,
      drStart,
      drEnd,
      taw: lim.taw,
      raw: lim.raw,
      trigger: lim.trigger,
    });

    prevDr = drEnd;
  }

  return rows;
}

/**
 * Apply a single day's events in array order (A21).
 * A moisture check replaces the balance, so earlier irrigation that day is not subtracted again.
 */
function applyDayEvents(dayEvents, initialDrStart, soil, effRootM, stoneFactor, crop, lim, flow) {
  let drStart = initialDrStart;
  let irrM3 = 0;
  let refilled = false;

  // The tail of last night's run ended before anybody read the soil today, whatever order they were logged in.
  const isTail = (ev) => ev.type === 'irrigation' && ev.startedOn != null && ev.startedOn < ev.date;
  for (const ev of [...dayEvents.filter(isTail), ...dayEvents.filter((ev) => !isTail(ev))]) {
    if (ev.type === 'moisture') {
      if (ev.level === 'dry') {
        drStart = Math.min(lim.taw, Math.max(lim.trigger, 1.0 * lim.raw));
      } else if (ev.level === 'half') {
        drStart = 0.6 * lim.trigger;
      } else if (ev.level === 'moist') {
        drStart = 0.3 * lim.trigger;
      } else if (ev.level === 'wet') {
        drStart = 0;
      } else {
        drStart = clamp(
          (soil.fc - ev.vwcPct / 100) * 1000 * effRootM * crop.wettedPct * stoneFactor,
          0,
          lim.taw
        );
      }
      irrM3 = 0;
      refilled = false;
    } else if (ev.type === 'irrigation') {
      if (isUnknownAmount(ev, flow)) {
        refilled ||= ev.hours >= UNKNOWN_RUN_REFILLS_H;
      } else {
        irrM3 += ev.m3 ?? ev.hours * flow;
      }
    }
  }

  return { drStart, irrM3, refilled };
}

// B24: a run logged only in hours while the flow is unknown. From an hour on it is taken as a full watering:
// counting it as nothing would ask for the same water again. A shorter one is a flush or a test.
// With a known flow the hours are an estimate for the soil balance; season totals still leave it out.
const UNKNOWN_RUN_REFILLS_H = 1;
const isUnknownAmount = (ev, flow) => (ev.m3 ?? null) === null && flow == null;

function addUnique(arr, code) {
  if (!arr.includes(code)) {
    arr.push(code);
  }
}

/**
 * Apply forecast rain discounting for future days and stale past forecast entries (A5, A22).
 */
export function discountForecastRain(w, today) {
  const dayOffset = diffDays(today, w.date);
  const isFuture = dayOffset > 0;
  const isPastForecast = dayOffset < 0 && w.source === 'forecast';
  let rain = w.rain;
  if (isFuture || isPastForecast || dayOffset === 0) {
    if (w.rainProb !== null && w.rainProb !== undefined && w.rainProb < 60) {
      rain = 0;
    } else if (isFuture || isPastForecast) {
      rain *= 0.8;
    }
  }
  return { ...w, rain };
}

function resolveSimulationStart({
  field,
  today,
  todayState,
  pastAndTodayEvents,
  moistureEvents,
  lastMoistureDate,
  firstIrrDate,
}) {
  if (todayState.status === 'before') {
    return { simStart: today, initHalfTrigger: false, addCheckSoil: false };
  }
  if (pastAndTodayEvents.length === 0 && diffDays(field.startDate, today) > 10) {
    return { simStart: today, initHalfTrigger: true, addCheckSoil: true };
  }
  if (
    moistureEvents.length === 0 &&
    firstIrrDate !== null &&
    diffDays(field.startDate, firstIrrDate) > 10
  ) {
    return { simStart: firstIrrDate, initHalfTrigger: true, addCheckSoil: false };
  }
  const lookback90 = addDays(today, -90);
  let simStart = field.startDate;
  if (diffDays(simStart, lookback90) > 0) {
    simStart = lookback90;
  }
  if (lastMoistureDate && diffDays(simStart, lastMoistureDate) > 0) {
    simStart = lastMoistureDate;
  }
  return { simStart, initHalfTrigger: false, addCheckSoil: false };
}

function isPositiveFlow(flow) {
  return flow !== null && flow !== undefined && flow > 0;
}

function createAmountsCalculator({ eu, lr, areaHa, flow, dailyLimit }) {
  const hasFlow = isPositiveFlow(flow);
  return function calcAmounts(targetNetMm) {
    const net = Math.max(0, targetNetMm);
    const gross = net / eu / (1 - lr);
    const vol = gross * 10 * areaHa;
    const hrs = hasFlow ? vol / flow : null;
    const daysNeeded = hrs !== null ? Math.max(1, Math.ceil(hrs / dailyLimit)) : 1;
    return {
      netMm: net,
      grossMm: gross,
      volumeM3: vol,
      hours: hrs,
      nDays: daysNeeded,
    };
  };
}

function createDrLookup({ today, horizonEnd, forecast, field, resolvedRegion, weather, rainReference }) {
  let extendedRows = null;
  return function drEndForDate(targetDate) {
    const idx = diffDays(today, targetDate);
    if (idx >= 0 && idx < forecast.length) {
      const row = forecast[idx];
      return Math.min(row.taw, row.drEnd);
    }
    const extStart = addDays(horizonEnd, 1);
    const needExtLen = diffDays(horizonEnd, targetDate);
    if (!extendedRows || extendedRows.length < needExtLen) {
      const extWeather = weatherSeries(weather ?? [], resolvedRegion, extStart, targetDate).map(
        (w) => discountForecastRain(w, rainReference)
      );
      const lastHorizonDr = forecast[forecast.length - 1].drEnd;
      extendedRows = simulate(field, extWeather, [], extStart, targetDate, lastHorizonDr);
    }
    const row = extendedRows[needExtLen - 1];
    return Math.min(row.taw, row.drEnd);
  };
}

function makeAllowedPredicate(waterDays) {
  if (waterDays === null || waterDays === undefined) {
    return () => true;
  }
  const allowed = new Set(waterDays);
  return (date) => allowed.has(weekday(date));
}

function collectOnTimeCandidates({ planStartDate, needDate, isAllowed, drEndForDate }) {
  const span = diffDays(planStartDate, needDate);
  if (span < 0) {
    return [];
  }
  const candidates = [];
  for (let i = 0; i <= span; i += 1) {
    const d = addDays(planStartDate, i);
    if (isAllowed(d) && drEndForDate(d) > 0) {
      candidates.push(d);
    }
  }
  return candidates;
}

function findNextLateCandidate({ afterDate, maxDays, isAllowed, drEndForDate }) {
  for (let i = 1; i <= maxDays; i += 1) {
    const d = addDays(afterDate, i);
    if (isAllowed(d) && drEndForDate(d) > 0) {
      return d;
    }
  }
  return null;
}

function collectLateCandidates({ afterDate, countNeeded, isAllowed, drEndForDate }) {
  if (countNeeded <= 0) {
    return [];
  }
  const found = [];
  for (let i = 1; i <= SPLIT_LATE_SCAN_DAYS && found.length < countNeeded; i += 1) {
    const d = addDays(afterDate, i);
    if (isAllowed(d) && drEndForDate(d) > 0) {
      found.push(d);
    }
  }
  return found;
}

function pickDaysForCount({
  count,
  onTimeCandidates,
  needDate,
  baseNetMm,
  isAllowed,
  drEndForDate,
  calcAmounts,
}) {
  if (count <= onTimeCandidates.length) {
    const days = onTimeCandidates.slice(-count);
    const lastDr = drEndForDate(days[days.length - 1]);
    return { days, amounts: calcAmounts(lastDr), allOnTime: true };
  }
  const capDays = Math.min(count, MAX_PLAN_DAYS);
  const late = collectLateCandidates({
    afterDate: needDate,
    countNeeded: capDays - onTimeCandidates.length,
    isAllowed,
    drEndForDate,
  });
  // A4: keep the volume of D; allocateShares caps each day by its own depletion (A17).
  return {
    days: [...onTimeCandidates, ...late],
    amounts: calcAmounts(baseNetMm),
    allOnTime: false,
  };
}

function selectMultiDayPlan({
  onTimeCandidates,
  needDate,
  baseNetMm,
  initialNDays,
  isAllowed,
  drEndForDate,
  calcAmounts,
}) {
  const pick = (count) =>
    pickDaysForCount({
      count,
      onTimeCandidates,
      needDate,
      baseNetMm,
      isAllowed,
      drEndForDate,
      calcAmounts,
    });

  let nDays = initialNDays;
  let selection = pick(nDays);

  for (let pass = 0; pass < 4 && selection.allOnTime && selection.amounts.nDays !== nDays; pass += 1) {
    nDays = selection.amounts.nDays;
    selection = pick(nDays);
  }

  if (selection.allOnTime && selection.amounts.nDays !== nDays) {
    nDays = Math.max(nDays, selection.amounts.nDays);
    selection = pick(nDays);
  }

  const exceedMaxPlanDays = nDays > MAX_PLAN_DAYS || selection.days.length > MAX_PLAN_DAYS;
  if (selection.days.length > MAX_PLAN_DAYS) {
    selection = pick(MAX_PLAN_DAYS);
  }

  return {
    chosenDays: selection.days,
    targetAmounts: selection.amounts,
    exceedMaxPlanDays,
  };
}

function planSingleLateDay({
  needDate,
  stopFrom,
  isAllowed,
  hasFlow,
  flow,
  dailyLimit,
  deliverable7DayM3,
  emptyWaterDays,
  drEndForDate,
  calcAmounts,
}) {
  let maxDays = LATE_SEARCH_DAYS;
  if (stopFrom !== null) {
    maxDays = Math.min(maxDays, diffDays(needDate, stopFrom) - 1);
  }
  const lateDay =
    maxDays >= 1
      ? findNextLateCandidate({
          afterDate: needDate,
          maxDays,
          isAllowed,
          drEndForDate,
        })
      : null;
  if (!lateDay) {
    // B25: the water days up to the last date are skipped because rain fills the soil, or there is none left.
    const anyDay = findNextLateCandidate({ afterDate: needDate, maxDays, isAllowed, drEndForDate: () => 1 });
    return { noNeed: true, waitFor: anyDay ? 'rain' : 'season_end' };
  }
  const lateAmounts = calcAmounts(drEndForDate(lateDay));
  const dailyLimitM3 = hasFlow ? flow * dailyLimit : Infinity;
  return {
    noNeed: false,
    chosenDays: [lateDay],
    targetVolumeM3: Math.min(lateAmounts.volumeM3, dailyLimitM3),
    emptyWaterDays,
    lowCapacity: hasFlow && lateAmounts.volumeM3 > deliverable7DayM3,
  };
}

function planEmptyWaterDaysFallback({
  planStartDate,
  needDate,
  stopFrom,
  seasonEnd,
  baseNetMm,
  baseAmounts,
  hasFlow,
  flow,
  dailyLimit,
  deliverable7DayM3,
  drEndForDate,
  calcAmounts,
}) {
  if (diffDays(needDate, planStartDate) > 0) {
    return planSingleLateDay({
      needDate,
      stopFrom,
      isAllowed: (date) => date < seasonEnd,
      hasFlow,
      flow,
      dailyLimit,
      deliverable7DayM3,
      emptyWaterDays: true,
      drEndForDate,
      calcAmounts,
    });
  }

  const maxDays = Math.min(baseAmounts.nDays, MAX_PLAN_DAYS);
  const chosenDays = [];
  if (drEndForDate(needDate) > 0) {
    chosenDays.push(needDate);
  }
  if (chosenDays.length < maxDays) {
    chosenDays.push(
      ...collectLateCandidates({
        afterDate: needDate,
        countNeeded: maxDays - chosenDays.length,
        isAllowed: (date) => date < seasonEnd,
        drEndForDate,
      })
    );
  }
  if (chosenDays.length === 0) {
    return { noNeed: true, waitFor: 'rain' };
  }
  const targetAmounts = calcAmounts(baseNetMm);
  const lowCapacity =
    baseAmounts.nDays > MAX_PLAN_DAYS || (hasFlow && targetAmounts.volumeM3 > deliverable7DayM3);
  const targetVolumeM3 = hasFlow
    ? Math.min(targetAmounts.volumeM3, deliverable7DayM3)
    : targetAmounts.volumeM3;

  return {
    noNeed: false,
    chosenDays,
    targetVolumeM3,
    emptyWaterDays: true,
    lowCapacity,
  };
}

/**
 * Select candidate irrigation days and target gross volume for a detected need (A4, A10, A14-A16).
 */
function planFromNeed({
  today,
  needRow,
  stopFrom,
  seasonEnd,
  irrigatedToday,
  field,
  flow,
  dailyLimit,
  drEndForDate,
  calcAmounts,
}) {
  const hasFlow = isPositiveFlow(flow);
  const needDate = needRow.date;
  const baseNetMm = Math.min(needRow.taw, needRow.drEnd);
  const baseAmounts = calcAmounts(baseNetMm);
  // On the last day of the season there is no tomorrow for the rest of an interrupted irrigation.
  const tomorrow = addDays(today, 1);
  const planStartDate = irrigatedToday && tomorrow < seasonEnd ? tomorrow : today;
  const waterDays = field.waterDays ?? null;
  const emptyWaterDays = Array.isArray(waterDays) && waterDays.length === 0;
  const deliverable7DayM3 = hasFlow ? flow * dailyLimit * MAX_PLAN_DAYS : Infinity;

  if (emptyWaterDays) {
    return planEmptyWaterDaysFallback({
      planStartDate,
      needDate,
      stopFrom,
      seasonEnd,
      baseNetMm,
      baseAmounts,
      hasFlow,
      flow,
      dailyLimit,
      deliverable7DayM3,
      drEndForDate,
      calcAmounts,
    });
  }

  const allowsWeekday = makeAllowedPredicate(waterDays);
  const isAllowed = (date) => date < seasonEnd && allowsWeekday(date);
  const onTimeCandidates = collectOnTimeCandidates({
    planStartDate,
    needDate,
    isAllowed,
    drEndForDate,
  });

  // A15 + A16: no candidate on or before D -> single next allowed day after D with positive depletion.
  if (onTimeCandidates.length === 0) {
    return planSingleLateDay({
      needDate,
      stopFrom,
      isAllowed,
      hasFlow,
      flow,
      dailyLimit,
      deliverable7DayM3,
      emptyWaterDays: false,
      drEndForDate,
      calcAmounts,
    });
  }

  const { chosenDays, targetAmounts, exceedMaxPlanDays } = selectMultiDayPlan({
    onTimeCandidates,
    needDate,
    baseNetMm,
    initialNDays: baseAmounts.nDays,
    isAllowed,
    drEndForDate,
    calcAmounts,
  });

  const lowCapacity =
    exceedMaxPlanDays || (hasFlow && targetAmounts.volumeM3 > deliverable7DayM3);
  const targetVolumeM3 = hasFlow
    ? Math.min(targetAmounts.volumeM3, deliverable7DayM3)
    : targetAmounts.volumeM3;

  return {
    noNeed: false,
    chosenDays,
    targetVolumeM3,
    emptyWaterDays: false,
    lowCapacity,
  };
}

/**
 * Allocate per-day irrigation shares without exceeding daily capacity or each day's depletion (A17).
 */
function allocateShares({
  chosenDays,
  targetVolumeM3,
  dailyLimit,
  flow,
  areaHa,
  eu,
  lr,
  drEndForDate,
  today,
  startedTodayM3,
}) {
  const hasFlow = isPositiveFlow(flow);
  const netToGrossM3 = (10 * areaHa) / (eu * (1 - lr));
  const eps = 1e-12 * Math.max(1, targetVolumeM3);

  const perDay = [];
  let plannedM3 = 0;

  for (let i = 0; i < chosenDays.length; i += 1) {
    const d = chosenDays[i];
    // Hours the pump has already worked today are gone from today's limit.
    const dayHours = hasFlow ? Math.max(0, dailyLimit - (d === today ? startedTodayM3 / flow : 0)) : Infinity;
    const dailyLimitM3 = hasFlow ? flow * dayHours : Infinity;
    const remainingNeed = Math.max(0, targetVolumeM3 - plannedM3);
    const remainingDays = chosenDays.length - i;
    const dayDepletionGrossM3 = drEndForDate(d) * netToGrossM3;
    const roomM3 = Math.max(0, dayDepletionGrossM3 - plannedM3);

    const shareM3 = Math.max(
      0,
      Math.min(dailyLimitM3, remainingNeed / remainingDays, roomM3)
    );
    if (shareM3 <= eps) {
      continue;
    }

    perDay.push({
      date: d,
      hours: hasFlow ? Math.min(dayHours, shareM3 / flow) : null,
      m3: shareM3,
    });
    plannedM3 += shareM3;
  }

  return perDay;
}

function buildIdleRecommendation({
  status,
  stage,
  todayState,
  etcTodayMm,
  etcTodayM3,
  depletionPct,
  todayRow,
  forecast,
  capacityMmDay,
  warnings,
  confidence,
  improve,
  reasons,
  zeroHours,
  zeroHoursText,
  irrigatedToday,
}) {
  return {
    status,
    irrigatedToday,
    date: null,
    netMm: 0,
    grossMm: 0,
    volumeM3: 0,
    hours: zeroHours,
    hoursText: zeroHoursText,
    perDay: [],
    stage,
    dayIndex: todayState.dayIndex,
    etcTodayMm,
    etcTodayM3,
    depletionPct,
    row: todayRow,
    forecast,
    capacityMmDay,
    warnings,
    confidence,
    improve,
    reasons,
  };
}

function resumeCottonSplit({ params, events, flow, stopFrom, rainReference }) {
  const { field, today } = params;
  const deliveredByStart = new Map();
  for (const event of events) {
    if (event.type !== 'irrigation') continue;
    const start = event.startedOn ?? event.date;
    const m3 = event.m3 ?? event.hours * (flow ?? 0);
    if (m3 > 0 && start >= field.startDate) {
      deliveredByStart.set(start, (deliveredByStart.get(start) ?? 0) + m3);
    }
  }

  const last = deliveredByStart.has(today) ? today : addDays(today, -1);
  let first = last;
  let delivered = 0;
  while (deliveredByStart.has(first)) {
    delivered += deliveredByStart.get(first);
    first = addDays(first, -1);
  }
  first = addDays(first, 1);
  if (delivered === 0 || first >= stopFrom) return null;

  // A moisture reading logged before the first run on its start date belongs to the original balance.
  const firstRun = events.findIndex((e) => e.type === 'irrigation' && (e.startedOn ?? e.date) === first);
  const priorEvents = events.filter((e, i) => e.date < first || (e.date === first && i < firstRun));
  const original = recommend({ ...params, today: first, events: priorEvents, rainReference });
  if (original.date !== first || original.perDay.length < 2) return null;

  const remainingDays = original.perDay.filter(({ date }) => date > last && date >= today);
  let remaining = original.volumeM3 - delivered;
  let extra = Math.max(0, remaining - remainingDays.reduce((sum, item) => sum + item.m3, 0));
  const limitM3 = flow * (field.maxHoursPerDay ?? 24);
  const perDay = [];
  for (const item of remainingDays) {
    const m3 = Math.min(item.m3 + extra, remaining, limitM3);
    if (m3 <= 1e-9) break;
    perDay.push({ date: item.date, hours: m3 / flow, m3 });
    remaining -= m3;
    extra -= Math.max(0, m3 - item.m3);
  }
  return perDay.length ? { perDay, warnings: original.warnings } : null;
}

/**
 * Compute irrigation schedule recommendation, warnings, confidence, and reasons.
 * @param {{ field: object, weather?: Array<object>, events?: Array<object>, today: string, region?: object|string|null, horizon?: number, rainReference?: string }} params
 * @returns {object}
 */
export function recommend(params) {
  if (!params || typeof params !== 'object') {
    throw new RangeError('Missing recommend parameters');
  }
  const {
    field,
    weather = [],
    events = [],
    today,
    rainReference = today,
    region = null,
    horizon = 7,
  } = params;

  diffDays(today, today);
  diffDays(rainReference, rainReference);
  if (!Number.isInteger(horizon) || horizon <= 0) {
    throw new RangeError('horizon must be a positive integer');
  }

  const { crop, soil, flow } = validateField(field);
  const evList = validateEvents(events, today);
  const resolvedRegion = region ?? field.regionId ?? null;
  const eu = field.eu ?? 0.85;
  const lr = leachingRequirement(field.ecw ?? null, crop.eceThreshold);
  const todayState = cropState(crop, field.startDate, today);
  const horizonEnd = addDays(today, horizon - 1);

  // A12 and B13: only completed logs within the field's season history enter the balance.
  const pastAndTodayEvents = evList.filter(
    (e) => e.date >= field.startDate && e.date <= today
  );
  const moistureEvents = pastAndTodayEvents.filter((e) => e.type === 'moisture');
  const irrigationEvents = pastAndTodayEvents.filter((e) => e.type === 'irrigation');

  let lastMoistureDate = null;
  let lastCheckedMoistureDate = null;
  let lastCheck = null;
  for (const e of moistureEvents) {
    if (!lastMoistureDate || diffDays(lastMoistureDate, e.date) > 0) {
      lastMoistureDate = e.date;
    }
    if (!e.assumed && (!lastCheckedMoistureDate || diffDays(lastCheckedMoistureDate, e.date) >= 0)) {
      lastCheckedMoistureDate = e.date;
      lastCheck = e;
    }
  }

  let firstIrrDate = null;
  for (const e of irrigationEvents) {
    if (!firstIrrDate || diffDays(e.date, firstIrrDate) > 0) {
      firstIrrDate = e.date;
    }
  }

  const improve = [];
  const warnings = [];
  const reasons = [];

  const { simStart, initHalfTrigger, addCheckSoil } = resolveSimulationStart({
    field,
    today,
    todayState,
    pastAndTodayEvents,
    moistureEvents,
    lastMoistureDate,
    firstIrrDate,
  });
  if (addCheckSoil) {
    addUnique(improve, 'check_soil');
  }

  const rawSeries = weatherSeries(weather ?? [], resolvedRegion, simStart, horizonEnd);
  const todayWeatherIdx = diffDays(simStart, today);
  const todayWeather = rawSeries[todayWeatherIdx];

  let dr0 = 0;
  if (initHalfTrigger) {
    const startState = cropState(crop, field.startDate, simStart);
    const etcStartInit = etcFor(field, crop, startState, rawSeries[0].et0);
    const limStartInit = limits(field, crop, soil, startState, etcStartInit);
    dr0 = 0.5 * limStartInit.trigger;
  }

  const simWeather = rawSeries.map((w) => discountForecastRain(w, rainReference));
  const simEvents = pastAndTodayEvents.filter((e) => diffDays(simStart, e.date) >= 0);
  const rows = simulate(field, simWeather, simEvents, simStart, horizonEnd, dr0);
  const todayRow = rows[todayWeatherIdx];
  // B22: a test start or a run cut short after minutes is not today's irrigation; what it gave stays in the balance.
  const startedToday = irrigationEvents.filter((e) => (e.startedOn ?? e.date) === today);
  const startedTodayM3 = startedToday.reduce((sum, e) => sum + (e.m3 ?? e.hours * (flow ?? 0)), 0);
  // What the soil still lacks tonight plus what today's runs gave: the whole need of the day, dawn tails already subtracted.
  const needTodayM3 = startedTodayM3 + (todayRow.drEnd * 10 * field.areaHa) / (eu * (1 - lr));
  const dayCapacityM3 = isPositiveFlow(flow) ? flow * (field.maxHoursPerDay ?? 24) : Infinity;
  const irrigatedToday = (startedTodayM3 > 0 && startedTodayM3 >= 0.1 * Math.min(needTodayM3, dayCapacityM3))
    || startedToday.some((e) => isUnknownAmount(e, flow) && e.hours >= UNKNOWN_RUN_REFILLS_H);
  const yesterdayRow = todayWeatherIdx > 0 ? rows[todayWeatherIdx - 1] : null;
  const forecast = rows.slice(todayWeatherIdx);

  const etcTodayMm = todayRow.etc;
  const etcTodayM3 = etcTodayMm * 10 * field.areaHa;
  const depletionPct = todayRow.trigger > 0 ? Math.max(0, (todayRow.drEnd / todayRow.trigger) * 100) : 0;

  const hMax = field.maxHoursPerDay ?? 24;
  const waterDaysFactor =
    Array.isArray(field.waterDays) && field.waterDays.length > 0
      ? field.waterDays.length / 7
      : 1;
  const capacityMmDay =
    flow !== null && flow !== undefined
      ? ((flow * hMax * eu) / (10 * field.areaHa)) * waterDaysFactor
      : null;
  const peakEtc = forecast.reduce((mx, r) => Math.max(mx, r.etc), 0);

  if (flow === null || flow === undefined || flow <= 0) {
    addUnique(warnings, 'no_flow');
  }
  if (capacityMmDay !== null && capacityMmDay < peakEtc) {
    addUnique(warnings, 'low_capacity');
  }
  if (isShallowSaltyGw(field)) {
    addUnique(warnings, 'shallow_salty_gw');
  }
  if (field.gwDepthM !== null && field.gwDepthM !== undefined && field.gwDepthM < 1) {
    addUnique(warnings, 'shallow_gw');
  }
  if (isSaltyWater(field, crop)) {
    addUnique(warnings, 'salty_water');
  }
  if (
    (yesterdayRow && yesterdayRow.irrigationNet > 0 && yesterdayRow.drainage > 0.2 * yesterdayRow.irrigationNet) ||
    (todayRow.irrigationNet > 0 && todayRow.drainage > 0.2 * todayRow.irrigationNet)
  ) {
    addUnique(warnings, 'deep_loss');
  }
  if (!todayWeather || todayWeather.source === 'climate') {
    addUnique(warnings, 'climate_only');
  }

  let confidenceScore = 100;
  if (warnings.includes('climate_only')) {
    confidenceScore -= 30;
  }
  const hasRecentMoisture =
    lastCheckedMoistureDate !== null &&
    diffDays(lastCheckedMoistureDate, today) >= 0 &&
    diffDays(lastCheckedMoistureDate, today) <= 14;
  const guessedSinceCheck = irrigationEvents.some((e) =>
    (e.unknownVolume || isUnknownAmount(e, flow)) && e.hours >= UNKNOWN_RUN_REFILLS_H && (!lastCheck || e.date > lastCheck.date
      || (e.date === lastCheck.date && pastAndTodayEvents.indexOf(e) > pastAndTodayEvents.indexOf(lastCheck))));
  if (!hasRecentMoisture || guessedSinceCheck) {
    confidenceScore -= 25;
    addUnique(improve, 'check_soil');
  }
  if (flow === null || flow === undefined) {
    confidenceScore -= 20;
    addUnique(improve, 'measure_flow');
  }
  if (field.gwDepthM === null || field.gwDepthM === undefined) {
    confidenceScore -= 10;
    addUnique(improve, 'ask_groundwater');
  }
  if (field.eu === null || field.eu === undefined) {
    confidenceScore -= 10;
    addUnique(improve, 'test_uniformity');
  }
  const ecwMissing = field.ecw === null || field.ecw === undefined;
  const salinityMissing = field.salinity === null || field.salinity === undefined;
  if (ecwMissing && salinityMissing) {
    confidenceScore -= 10;
  }
  if (
    ecwMissing &&
    (salinityMissing || field.salinity === 'medium' || field.salinity === 'strong')
  ) {
    addUnique(improve, 'check_salinity');
  }

  const confidence = confidenceScore >= 75 ? 'high' : confidenceScore >= 45 ? 'medium' : 'low';

  if (irrigatedToday && todayRow.irrigationNet > 0) {
    reasons.push({ code: 'irrigated_today', netMm: todayRow.irrigationNet });
  }
  if (todayRow.cr > 0) {
    reasons.push({ code: 'capillary_rise', crMm: todayRow.cr });
  }
  if (lr > 0) {
    reasons.push({ code: 'leaching', lrPct: lr * 100 });
  }
  if (field.mulch) {
    reasons.push({ code: 'mulch', factor: mulchFactor(crop, todayState) });
  }

  const zeroHours = isPositiveFlow(flow) ? 0 : null;
  const zeroHoursText = zeroHours !== null ? hoursText(zeroHours) : null;
  const idleBase = {
    irrigatedToday,
    todayState,
    etcTodayMm,
    etcTodayM3,
    depletionPct,
    todayRow,
    forecast,
    capacityMmDay,
    warnings,
    confidence,
    improve,
    reasons,
    zeroHours,
    zeroHoursText,
  };

  if (todayState.status === 'before') {
    reasons.unshift({ code: 'before_season', daysUntilStart: -todayState.dayIndex });
    return buildIdleRecommendation({ ...idleBase, status: 'before_season', stage: null });
  }

  if (todayState.status === 'ended' || (field.seasonEnd && today>field.seasonEnd)) {
    const totalDays = crop.stageDays.reduce((a, b) => a + b, 0);
    reasons.unshift({ code: 'season_ended', daysSinceEnd: Math.max(todayState.dayIndex-totalDays,field.seasonEnd?diffDays(field.seasonEnd,today)-1:0) });
    if (field.salinity === 'medium' || field.salinity === 'strong') {
      reasons.push({ code: 'leaching_season' });
    }
    return buildIdleRecommendation({ ...idleBase, status: 'season_ended', stage: null });
  }

  const todayAfterInflow = Math.max(0, todayRow.drStart - todayRow.rain - todayRow.irrigationNet);
  const isOverdue = todayAfterInflow > todayRow.raw && todayRow.drEnd >= todayRow.trigger;
  if (todayRow.ks < 1 || todayRow.drEnd > todayRow.raw) {
    addUnique(warnings, 'stress');
  }

  const totalDays = crop.stageDays.reduce((a, b) => a + b, 0);
  const cropEnd = addDays(field.startDate,totalDays);
  const seasonEnd = field.seasonEnd && field.seasonEnd<cropEnd ? addDays(field.seasonEnd,1) : cropEnd;
  const stopDays = crop.stopDaysBeforeEnd ?? 0;
  const rawStopFrom = stopDays > 0 ? addDays(cropEnd, -stopDays) : null;
  const stopFrom =
    rawStopFrom !== null && diffDays(field.startDate, rawStopFrom) < 0
      ? field.startDate
      : rawStopFrom;

  if (stopDays > 0 && diffDays(today, cropEnd) <= stopDays) {
    const resumed = resumeCottonSplit({ params, events: pastAndTodayEvents, flow, stopFrom, rainReference });
    if (resumed?.perDay.some(d=>d.date<seasonEnd)) {
      const perDay = resumed.perDay.filter(d=>d.date<seasonEnd);
      const unmetM3 = limitSeason(perDay, field, flow, seasonEnd, params.forecastHours);
      if (unmetM3) addUnique(warnings, 'low_capacity');
      const date = perDay[0].date;
      const status = date === today ? 'irrigate_today' : 'upcoming';
      const volumeM3 = perDay.reduce((sum, item) => sum + item.m3, 0);
      const grossMm = volumeM3 / (10 * field.areaHa);
      const netMm = grossMm * eu * (1 - lr);
      const hours = volumeM3 / flow;
      for (const code of ['late_water', 'low_capacity']) {
        if (resumed.warnings.includes(code)) addUnique(warnings, code);
      }
      reasons.unshift({ code: status, netMm, grossMm, volumeM3,
        depletionMm: todayRow.drEnd, triggerMm: todayRow.trigger });
      return { ...buildIdleRecommendation({ ...idleBase, status, stage: todayState.stage }),
        date, netMm, grossMm, volumeM3, hours, hoursText: hoursText(hours), perDay, unmetM3, cutoff:seasonEnd };
    }
    reasons.unshift({ code: 'ripening_stop', from: stopFrom });
    return buildIdleRecommendation({ ...idleBase, status: 'ok', stage: todayState.stage });
  }

  const noNeed = (waitFor = null) => {
    reasons.unshift({
      code: 'no_need',
      horizon,
      depletionMm: todayRow.drEnd,
      triggerMm: todayRow.trigger,
      ...(waitFor && { waitFor }),
    });
    return buildIdleRecommendation({ ...idleBase, status: 'no_need', stage: todayState.stage });
  };
  const needRow =
    forecast.find(
      (r) => r.date < seasonEnd && r.date < (stopFrom ?? seasonEnd) && r.drEnd >= r.trigger
    ) ?? null;
  if (!needRow) return noNeed();

  const dailyLimit = field.maxHoursPerDay ?? 24;
  const hasFlow = isPositiveFlow(flow);
  const calcAmounts = createAmountsCalculator({
    eu,
    lr,
    areaHa: field.areaHa,
    flow,
    dailyLimit,
  });
  const drEndForDate = createDrLookup({
    today,
    horizonEnd,
    forecast,
    field,
    resolvedRegion,
    weather,
    rainReference,
  });

  const plan = planFromNeed({
    today,
    needRow,
    stopFrom,
    seasonEnd,
    irrigatedToday,
    field,
    flow,
    dailyLimit,
    drEndForDate,
    calcAmounts,
  });

  if (plan.noNeed) return noNeed(plan.waitFor);

  const perDay = allocateShares({
    chosenDays: plan.chosenDays,
    targetVolumeM3: plan.targetVolumeM3,
    dailyLimit,
    flow,
    areaHa: field.areaHa,
    eu,
    lr,
    drEndForDate,
    today,
    startedTodayM3,
  });

  const unmetM3 = limitSeason(perDay, field, flow, seasonEnd, params.forecastHours);
  if (unmetM3) addUnique(warnings, 'low_capacity');
  // A11: rain refills the soil before the next allowed water day.
  if (perDay.length === 0) return noNeed('rain');
  if (stopFrom !== null && diffDays(perDay[0].date, stopFrom) <= 0) return noNeed('season_end');

  const volumeM3 = perDay.reduce((sum, p) => sum + p.m3, 0);
  const grossMm = volumeM3 / (10 * field.areaHa);
  const netMm = grossMm * eu * (1 - lr);
  const hours = hasFlow ? perDay.reduce((sum, p) => sum + p.hours, 0) : null;
  const hrsText = hours !== null ? hoursText(hours) : null;

  if (plan.lowCapacity) {
    addUnique(warnings, 'low_capacity');
  }
  const lateWater = plan.emptyWaterDays || diffDays(needRow.date, perDay[perDay.length - 1].date) > 0;
  if (lateWater) {
    addUnique(warnings, 'late_water');
  }

  const chosenDate = perDay[0].date;
  const tomorrowRow = forecast.length >= 2 ? forecast[1] : null;
  const canRainWait =
    needRow.date === today &&
    !isOverdue &&
    tomorrowRow !== null &&
    tomorrowRow.rain >= 0.5 * netMm &&
    tomorrowRow.ks === 1 &&
    tomorrowRow.drEnd <= tomorrowRow.raw;

  let status;
  if (isOverdue) {
    status = 'overdue';
  } else if (canRainWait) {
    status = 'rain_wait';
  } else if (chosenDate === today) {
    status = 'irrigate_today';
  } else {
    status = 'upcoming';
  }

  if (status === 'rain_wait') {
    reasons.unshift({
      code: 'rain_wait',
      rainMm: tomorrowRow.rain,
      netMm,
    });
  } else {
    reasons.unshift({
      code: status,
      netMm,
      grossMm,
      volumeM3,
      depletionMm: needRow.drEnd,
      triggerMm: needRow.trigger,
    });
  }

  return {
    status,
    irrigatedToday,
    date: status === 'rain_wait' ? null : chosenDate,
    netMm,
    grossMm,
    volumeM3,
    hours,
    hoursText: hrsText,
    cutoff: seasonEnd,
    unmetM3: status === 'rain_wait' ? 0 : unmetM3,
    perDay: status === 'rain_wait' ? [] : perDay,
    stage: todayState.stage,
    dayIndex: todayState.dayIndex,
    etcTodayMm,
    etcTodayM3,
    depletionPct,
    row: todayRow,
    forecast,
    capacityMmDay,
    warnings,
    confidence,
    improve,
    reasons,
  };
}
