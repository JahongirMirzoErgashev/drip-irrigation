import { addDays, diffDays, month } from './dates.mjs';
import { COTTON_MATURITY, CROPS } from './crops.mjs';
import { CLIMATE_TEMP } from './climate-temp.mjs';

export const THERMAL = Object.freeze({
  cotton: Object.freeze({ tb: 12, tu: 35, src: 'FAO AquaCrop' }),
  maize: Object.freeze({ tb: 8, tu: 30, src: 'FAO AquaCrop' }),
  potato: Object.freeze({ tb: 2, tu: 26, src: 'FAO AquaCrop' }),
  tomato: Object.freeze({ tb: 7, tu: 28, src: 'FAO AquaCrop' }),
  grape: Object.freeze({ tb: 10, tu: 32, src: 'taxminiy' }),
  cucumber: Object.freeze({ tb: 10, tu: 32, src: 'taxminiy' }),
  pepper: Object.freeze({ tb: 10, tu: 32, src: 'taxminiy' }),
  melon: Object.freeze({ tb: 10, tu: 35, src: 'taxminiy' }),
  watermelon: Object.freeze({ tb: 10, tu: 35, src: 'taxminiy' }),
  onion: Object.freeze({ tb: 5, tu: 30, src: 'taxminiy' }),
  apple: Object.freeze({ tb: 5, tu: 30, src: 'taxminiy' }),
  stonefruit: Object.freeze({ tb: 5, tu: 30, src: 'taxminiy' }),
});

export const SOWING = Object.freeze({
  cotton: Object.freeze({ soilC: 13, airC: 16, frostSensitive: true, transplant: false, src: 'taxminiy' }),
  maize: Object.freeze({ soilC: 10, airC: 14, frostSensitive: true, transplant: false, src: 'taxminiy' }),
  tomato: Object.freeze({ soilC: 12, airC: 16, frostSensitive: true, transplant: true, src: 'taxminiy' }),
  cucumber: Object.freeze({ soilC: 16, airC: 18, frostSensitive: true, transplant: false, src: 'taxminiy' }),
  pepper: Object.freeze({ soilC: 16, airC: 18, frostSensitive: true, transplant: true, src: 'taxminiy' }),
  melon: Object.freeze({ soilC: 16, airC: 18, frostSensitive: true, transplant: false, src: 'taxminiy' }),
  watermelon: Object.freeze({ soilC: 16, airC: 18, frostSensitive: true, transplant: false, src: 'taxminiy' }),
  onion: Object.freeze({ soilC: 5, airC: 8, frostSensitive: false, transplant: false, src: 'taxminiy' }),
  potato: Object.freeze({ soilC: 8, airC: 8, frostSensitive: false, transplant: false, src: 'taxminiy' }),
});

const COTTON_MILESTONES = Object.freeze([
  ['emergence', 28, 33],
  ['square', 264, 297],
  ['flower', 431, 472],
  ['boll_open', 903, 1000],
  ['ready', 1222, 1444],
]);

const STAGE_INDEX = Object.freeze({ dev: 1, mid: 2, late: 3 });

const PHASE_NAMES_ANNUAL_DEFAULT = Object.freeze({
  ini: 'Unib chiqish va ildiz olish',
  dev: 'Bo\u2018y o\u2018sishi va shoxlash',
  mid: 'Gullash va meva tugish',
  late: 'Pishish',
});

const PHASE_NAMES_ANNUAL_OVERRIDES = Object.freeze({
  cotton: Object.freeze({
    dev: 'Shonalash',
    mid: 'Gullash va ko\u2018sak tugish',
    late: 'Ko\u2018sak ochilishi',
  }),
  potato: Object.freeze({
    mid: 'Gullash va tuganak o\u2018sishi',
  }),
  onion: Object.freeze({
    mid: 'Piyoz boshi o\u2018sishi',
  }),
  maize: Object.freeze({
    mid: 'Ro\u2018vak, gullash va don to\u2018lishi',
  }),
});

const PHASE_NAMES_PERENNIAL = Object.freeze({
  ini: 'Kurtak yozish va gullash',
  dev: 'Meva tugish',
  mid: 'Meva o\u2018sishi',
  late: 'Pishish',
});

function resolveTempRegion(regionId) {
  let reg = regionId;
  if (typeof reg === 'string') {
    reg = CLIMATE_TEMP[reg];
  } else if (reg && typeof reg === 'object' && !Array.isArray(reg.tmean) && typeof reg.id === 'string') {
    reg = CLIMATE_TEMP[reg.id];
  }
  if (!reg || typeof reg !== 'object' || !Array.isArray(reg.tmean) || reg.tmean.length !== 12) {
    throw new RangeError('Missing or invalid temperature region');
  }
  return reg;
}

function resolveCrop(cropId) {
  const c = typeof cropId === 'string' ? CROPS[cropId] : cropId;
  if (!c || typeof c !== 'object' || typeof c.id !== 'string' || !THERMAL[c.id]) {
    throw new RangeError('Missing or invalid cropId');
  }
  return c;
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function padYear(y) {
  if (y < 1 || y > 9998) {
    throw new RangeError(`Year out of range: ${y}`);
  }
  return String(y).padStart(4, '0');
}

function dateFromDoy(year, doy) {
  return addDays(`${padYear(year)}-01-01`, doy - 1);
}

function buildTempMap(temps) {
  if (temps === null || temps === undefined) {
    return new Map();
  }
  if (!Array.isArray(temps)) {
    throw new RangeError('temps must be an array');
  }
  const map = new Map();
  for (const row of temps) {
    if (!row || typeof row !== 'object') {
      throw new RangeError('Invalid temp entry');
    }
    diffDays(row.date, row.date);
    if (row.tmean !== null && row.tmean !== undefined) {
      if (typeof row.tmean !== 'number' || !Number.isFinite(row.tmean)) {
        throw new RangeError(`Invalid tmean for ${row.date}`);
      }
      map.set(row.date, row.tmean);
    } else if (
      row.tmin !== null &&
      row.tmin !== undefined &&
      row.tmax !== null &&
      row.tmax !== undefined
    ) {
      if (
        typeof row.tmin !== 'number' ||
        !Number.isFinite(row.tmin) ||
        typeof row.tmax !== 'number' ||
        !Number.isFinite(row.tmax) ||
        row.tmax < row.tmin
      ) {
        throw new RangeError(`Invalid tmin/tmax for ${row.date}`);
      }
      map.set(row.date, (row.tmin + row.tmax) / 2);
    }
  }
  return map;
}

/**
 * Daily growing degree days (GDD) with lower threshold tb and upper cap tu.
 * @param {number} tmean
 * @param {number} tb
 * @param {number} tu
 * @returns {number}
 */
export function gdd(tmean, tb, tu) {
  if (
    typeof tmean !== 'number' ||
    !Number.isFinite(tmean) ||
    typeof tb !== 'number' ||
    !Number.isFinite(tb) ||
    typeof tu !== 'number' ||
    !Number.isFinite(tu) ||
    tu < tb
  ) {
    throw new RangeError('Invalid gdd arguments');
  }
  return Math.max(0, Math.min(tmean, tu) - tb);
}

/**
 * Interpolated daily climate mean air temperature (deg C) between mid-month (day 15) values,
 * wrapping cleanly over year boundaries.
 * @param {string|object} regionId
 * @param {string} date
 * @returns {number}
 */
export function climateTmean(regionId, date) {
  const reg = resolveTempRegion(regionId);
  const m = month(date);
  const year = Number(date.slice(0, 4));
  const day = Number(date.slice(8, 10));

  if (day === 15) {
    return reg.tmean[m - 1];
  }

  let anchorPrev;
  let anchorNext;
  let valPrev;
  let valNext;

  if (day > 15) {
    anchorPrev = `${padYear(year)}-${pad2(m)}-15`;
    valPrev = reg.tmean[m - 1];
    if (m < 12) {
      anchorNext = `${padYear(year)}-${pad2(m + 1)}-15`;
      valNext = reg.tmean[m];
    } else {
      anchorNext = `${padYear(year + 1)}-01-15`;
      valNext = reg.tmean[0];
    }
  } else {
    anchorNext = `${padYear(year)}-${pad2(m)}-15`;
    valNext = reg.tmean[m - 1];
    if (m > 1) {
      anchorPrev = `${padYear(year)}-${pad2(m - 1)}-15`;
      valPrev = reg.tmean[m - 2];
    } else {
      anchorPrev = `${padYear(year - 1)}-12-15`;
      valPrev = reg.tmean[11];
    }
  }

  const span = diffDays(anchorPrev, anchorNext);
  const offset = diffDays(anchorPrev, date);
  return valPrev + (offset / span) * (valNext - valPrev);
}

/**
 * Compute thermal stage lengths and start dates, anchored by any valid observed stage starts.
 * @param {{ cropId: string, startDate: string, regionId: string|object, temps?: Array<object>, observed?: Array<{ date: string, stage: 'dev'|'mid'|'late' }>, maturity?: 'early'|'mid'|'late'|null }} params
 * @returns {{ stageDays: [number, number, number, number], starts: { ini: string, dev: string, mid: string, late: string, end: string }, ignoredObservations: Array<{date: string, stage: string}> }}
 */
export function thermalStages(params) {
  if (!params || typeof params !== 'object') {
    throw new RangeError('Missing thermalStages parameters');
  }
  const { cropId, startDate, regionId, temps = [], observed = [], maturity = null } = params;
  const crop = resolveCrop(cropId);
  if (maturity !== null && !Object.hasOwn(COTTON_MATURITY, maturity)) {
    throw new RangeError('Invalid maturity');
  }
  const reg = resolveTempRegion(regionId);
  diffDays(startDate, startDate);
  const tempMap = buildTempMap(temps);

  if (observed !== null && observed !== undefined && !Array.isArray(observed)) {
    throw new RangeError('observed must be an array');
  }

  const { tb, tu } = THERMAL[crop.id];
  const tableDays = crop.id === 'cotton' && maturity !== null ? COTTON_MATURITY[maturity].stageDays : crop.stageDays;

  // Reference GDD need per stage starting from crop.defaultStart in the start year.
  const startYear = Number(startDate.slice(0, 4));
  const refStart = `${padYear(startYear)}-${crop.defaultStart}`;
  const needs = [0, 0, 0, 0];
  let refOffset = 0;
  for (let s = 0; s < 4; s += 1) {
    let sum = 0;
    for (let d = 0; d < tableDays[s]; d += 1) {
      const t = climateTmean(reg, addDays(refStart, refOffset + d));
      sum += gdd(t, tb, tu);
    }
    needs[s] = sum;
    refOffset += tableDays[s];
  }

  const tempAt = (offset) => {
    const d = addDays(startDate, offset);
    const obsT = tempMap.get(d);
    return obsT !== undefined ? obsT : climateTmean(reg, d);
  };

  const pinnedOffset = [0, null, null, null];
  const ignoredObservations = [];
  const computeStageDays = () => {
    const stageDays = [0, 0, 0, 0];
    let curOffset = 0;

    for (let s = 0; s < 4; s += 1) {
      // Check if the next stage (s + 1) is pinned: if so, stage s ends exactly there.
      if (s < 3 && pinnedOffset[s + 1] !== null) {
        stageDays[s] = pinnedOffset[s + 1] - curOffset;
        curOffset = pinnedOffset[s + 1];
        continue;
      }

      // Find if a later stage p > s + 1 is pinned so we reserve >= 1 day per intervening stage.
      let maxAllowedLen = Infinity;
      for (let p = s + 2; p <= 3; p += 1) {
        if (pinnedOffset[p] !== null) {
          maxAllowedLen = pinnedOffset[p] - curOffset - (p - 1 - s);
          break;
        }
      }

      const minLen = Math.max(1, Math.round(0.6 * tableDays[s]));
      const maxLen = Math.max(1, Math.round(1.6 * tableDays[s]));
      const upperBound = Math.min(maxLen, maxAllowedLen);
      const lowerBound = Math.min(minLen, upperBound);
      const need = needs[s];

      let cum = 0;
      let len = 0;
      while (len < upperBound) {
        cum += gdd(tempAt(curOffset + len), tb, tu);
        len += 1;
        if (len >= lowerBound && cum >= need - 1e-9) {
          break;
        }
      }

      stageDays[s] = len;
      curOffset += len;
    }
    return stageDays;
  };

  // Filter valid observations: after startDate and strictly increasing in stage and date.
  if (observed) {
    let lastStage = 0;
    let lastOffset = 0;
    for (const obs of observed) {
      if (!obs || typeof obs !== 'object') {
        throw new RangeError('Invalid observed entry');
      }
      diffDays(obs.date, obs.date);
      const sIdx = STAGE_INDEX[obs.stage];
      if (!sIdx) {
        throw new RangeError(`Invalid observed stage: ${obs.stage}`);
      }
      const off = diffDays(startDate, obs.date);
      // Ignore observations before/on startDate or out of stage/date order.
      if (off <= 0 || sIdx <= lastStage || off <= lastOffset) {
        continue;
      }
      // Reserve one day per intervening stage and check the tentative pin against the scheduler.
      pinnedOffset[sIdx] = off;
      if (off - lastOffset < sIdx - lastStage || computeStageDays().some((d) => d < 1 || d > 200)) {
        ignoredObservations.push({ date: obs.date, stage: obs.stage });
        pinnedOffset[sIdx] = null;
        continue;
      }
      lastStage = sIdx;
      lastOffset = off;
    }
  }

  const stageDays = computeStageDays();

  const ini = startDate;
  const dev = addDays(ini, stageDays[0]);
  const mid = addDays(dev, stageDays[1]);
  const late = addDays(mid, stageDays[2]);
  const end = addDays(late, stageDays[3]);

  return {
    stageDays,
    starts: { ini, dev, mid, late, end },
    ignoredObservations,
  };
}

/**
 * Cotton phenological milestone windows following the thermal stage model (Amendment B6).
 * Emergence keeps DD60 above 15.6 C; squaring/flowering/boll opening/ready follow stages
 * dev=[d0,d1), mid=[d1,d2), late=[d2,d3]. `to` is the day before the next milestone
 * starts (ready: d3), or the narrower DD60 width when reached.
 * @param {{ startDate: string, regionId?: string|object|null, temps?: Array<object>, stages?: Array<number>|object|null, stageDays?: Array<number>|null, observed?: Array<object> }} params
 * @returns {Array<{ code: string, from: string|null, to: string|null }>}
 */
export function cottonMilestones(params) {
  if (!params || typeof params !== 'object') {
    throw new RangeError('Missing cottonMilestones parameters');
  }
  const {
    startDate,
    regionId = null,
    temps = [],
    stages = null,
    stageDays = null,
    observed = [],
    maturity = null,
  } = params;
  diffDays(startDate, startDate);
  const tempMap = buildTempMap(temps);
  const hasRegion = regionId !== null && regionId !== undefined;
  const reg = hasRegion ? resolveTempRegion(regionId) : null;

  let resolvedStageDays;
  const rawStages = stages ?? stageDays;
  if (rawStages !== null && rawStages !== undefined) {
    const arr = Array.isArray(rawStages)
      ? rawStages
      : rawStages && typeof rawStages === 'object' && Array.isArray(rawStages.stageDays)
        ? rawStages.stageDays
        : null;
    if (
      !arr ||
      arr.length !== 4 ||
      arr.some((d) => typeof d !== 'number' || !Number.isInteger(d) || d < 1)
    ) {
      throw new RangeError('Invalid cotton stages');
    }
    resolvedStageDays = arr;
  } else {
    resolvedStageDays = thermalStages({
      cropId: 'cotton',
      startDate,
      regionId,
      temps,
      observed,
      maturity,
    }).stageDays;
  }

  const dd60 = COTTON_MILESTONES.map(([code]) => ({ code, from: null, to: null }));
  let cum = 0;

  for (let i = 0; i < 260; i += 1) {
    const d = addDays(startDate, i);
    const t = tempMap.get(d) ?? (reg ? climateTmean(reg, d) : null);
    if (t !== null) {
      cum += Math.max(0, t - 15.6);
    }

    for (let m = 0; m < COTTON_MILESTONES.length; m += 1) {
      const [, lo, hi] = COTTON_MILESTONES[m];
      if (dd60[m].from === null && cum >= lo) {
        dd60[m].from = d;
      }
      if (dd60[m].to === null && cum >= hi) {
        dd60[m].to = d;
      }
    }
    if (dd60[dd60.length - 1].to !== null) {
      break;
    }
  }

  const [lIni, lDev, lMid, lLate] = resolvedStageDays;
  const d0 = lIni;
  const d1 = d0 + lDev;
  const d2 = d1 + lMid;
  const d3 = d2 + lLate;

  const sqOff = d0 + Math.round(0.35 * (d1 - d0));
  const flOff = d0 + Math.round(0.78 * (d1 - d0));
  const boOff = d2;
  const rdOff = d2 + Math.round(0.5 * (d3 - d2));

  const sqFrom = addDays(startDate, sqOff);
  const flFrom = addDays(startDate, flOff);
  const boFrom = addDays(startDate, boOff);
  const rdFrom = addDays(startDate, rdOff);
  const endDate = addDays(startDate, d3);

  const pickTo = (newFrom, spanTo, oldEntry) => {
    let to = spanTo;
    if (oldEntry.from !== null && oldEntry.to !== null) {
      const width = diffDays(oldEntry.from, oldEntry.to);
      const widthTo = addDays(newFrom, width);
      if (diffDays(widthTo, to) > 0) {
        to = widthTo;
      }
    }
    if (diffDays(newFrom, to) < 0) {
      to = newFrom;
    }
    return to;
  };

  const milestones = [
    dd60[0],
    { code: 'square', from: sqFrom, to: pickTo(sqFrom, addDays(flFrom, -1), dd60[1]) },
    { code: 'flower', from: flFrom, to: pickTo(flFrom, addDays(boFrom, -1), dd60[2]) },
    { code: 'boll_open', from: boFrom, to: pickTo(boFrom, addDays(rdFrom, -1), dd60[3]) },
    { code: 'ready', from: rdFrom, to: pickTo(rdFrom, endDate, dd60[4]) },
  ];
  const emergence = milestones[0].from;
  let conflictsWithEmergence = false;
  for (const milestone of milestones.slice(1)) {
    conflictsWithEmergence ||= emergence !== null && milestone.from < emergence;
    if (conflictsWithEmergence) {
      milestone.from = null;
      milestone.to = null;
    }
  }
  return milestones;
}

/**
 * Sowing window and readiness status for annual crops (returns null for perennials).
 * Uses Amendment B1 dual thresholds: airC for typicalFrom (CLIMATE_TEMP.warm) and
 * soilC for soilNowC / ready / returned thresholdC.
 * @param {{ cropId: string, regionId: string|object, today: string, soilTemps?: Array<{ date: string, t: number }>, temps?: Array<{ date: string, tmin?: number, tmean?: number }> }} params
 * @returns {object|null}
 */
export function sowingAdvice(params) {
  if (!params || typeof params !== 'object') {
    throw new RangeError('Missing sowingAdvice parameters');
  }
  const { cropId, regionId, today, soilTemps = [], temps = [] } = params;
  const crop = resolveCrop(cropId);
  const reg = resolveTempRegion(regionId);
  diffDays(today, today);

  if (soilTemps !== null && soilTemps !== undefined && !Array.isArray(soilTemps)) {
    throw new RangeError('soilTemps must be an array');
  }
  if (temps !== null && temps !== undefined && !Array.isArray(temps)) {
    throw new RangeError('temps must be an array');
  }

  if (crop.perennial) {
    return null;
  }
  const row = SOWING[crop.id];
  if (!row) {
    return null;
  }

  const warmInfo = reg.warm?.[String(row.airC)];
  if (!warmInfo) {
    throw new RangeError(`Missing warm threshold ${row.airC} for region`);
  }

  const buildWindow = (year) => {
    const startDoy = row.frostSensitive ? Math.max(warmInfo.doy, reg.frost.median) : warmInfo.doy;
    const typicalFrom = dateFromDoy(year, startDoy);
    const typicalTo = addDays(typicalFrom, 20);
    const frostTypical = dateFromDoy(year, reg.frost.median);
    const frostLate = dateFromDoy(year, reg.frost.late);
    return { typicalFrom, typicalTo, frostTypical, frostLate };
  };

  let year = Number(today.slice(0, 4));
  let win = buildWindow(year);
  if (diffDays(addDays(win.typicalTo, 45), today) > 0) {
    year += 1;
    win = buildWindow(year);
  }

  // soilNowC = mean of the last 5 soilTemps days <= today (null if fewer than 3).
  const soilByDate = new Map();
  if (soilTemps) {
    for (const s of soilTemps) {
      if (!s || typeof s !== 'object') {
        throw new RangeError('Invalid soilTemp entry');
      }
      diffDays(s.date, s.date);
      if (s.t === null || s.t === undefined) {
        continue;
      }
      if (typeof s.t !== 'number' || !Number.isFinite(s.t)) {
        throw new RangeError(`Invalid soilTemp value on ${s.date}`);
      }
      if (diffDays(s.date, today) >= 0) {
        soilByDate.set(s.date, s.t);
      }
    }
  }
  const sortedSoilDates = [...soilByDate.keys()].sort((a, b) => diffDays(b, a));
  const recentSoil = sortedSoilDates.slice(-5).map((d) => soilByDate.get(d));
  const soilNowC =
    recentSoil.length >= 3
      ? recentSoil.reduce((a, b) => a + b, 0) / recentSoil.length
      : null;

  // frostRisk = any temps day in today..today+10 with tmin <= 0.
  let frostRisk = false;
  if (temps) {
    for (const entry of temps) {
      if (!entry || typeof entry !== 'object') {
        throw new RangeError('Invalid temp entry');
      }
      diffDays(entry.date, entry.date);
      if (entry.tmin === null || entry.tmin === undefined) {
        continue;
      }
      if (typeof entry.tmin !== 'number' || !Number.isFinite(entry.tmin)) {
        throw new RangeError(`Invalid tmin on ${entry.date}`);
      }
      const off = diffDays(today, entry.date);
      if (off >= 0 && off <= 10 && entry.tmin <= 0) {
        frostRisk = true;
      }
    }
  }

  const winStart = addDays(win.typicalFrom, -20);
  const winEnd = addDays(win.typicalTo, 20);
  const inWindow = diffDays(winStart, today) >= 0 && diffDays(today, winEnd) >= 0;
  const inPassed =
    diffDays(addDays(win.typicalTo, 21), today) >= 0 &&
    diffDays(today, addDays(win.typicalTo, 45)) >= 0;

  let status;
  if (
    soilNowC !== null &&
    soilNowC >= row.soilC &&
    !(row.frostSensitive && frostRisk) &&
    inWindow
  ) {
    status = 'ready';
  } else if (inPassed) {
    status = 'passed';
  } else if (inWindow) {
    status = 'soon';
  } else {
    status = 'wait';
  }

  return {
    thresholdC: row.soilC,
    typicalFrom: win.typicalFrom,
    typicalTo: win.typicalTo,
    trendDaysPerDecade: warmInfo.trend,
    frostTypical: win.frostTypical,
    frostLate: win.frostLate,
    status,
    soilNowC,
    frostRisk,
  };
}

/**
 * Plain-Uzbek crop stage description for farmers.
 * @param {string} cropId
 * @param {'ini'|'dev'|'mid'|'late'} stage
 * @returns {string}
 */
export function phaseNameUz(cropId, stage) {
  const crop = resolveCrop(cropId);
  if (stage !== 'ini' && stage !== 'dev' && stage !== 'mid' && stage !== 'late') {
    throw new RangeError(`Invalid stage: ${stage}`);
  }
  if (crop.perennial) {
    return PHASE_NAMES_PERENNIAL[stage];
  }
  return PHASE_NAMES_ANNUAL_OVERRIDES[crop.id]?.[stage] ?? PHASE_NAMES_ANNUAL_DEFAULT[stage];
}
