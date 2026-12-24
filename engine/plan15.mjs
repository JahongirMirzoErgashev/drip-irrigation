import { addDays, diffDays, month } from './dates.mjs';
import { CROPS, cropState } from './crops.mjs';
import { SOILS } from './soils.mjs';
import { CLIMATE_BY_ID, weatherSeries } from './weather.mjs';
import { systemFlowM3h } from './hydraulics.mjs';
import { discountForecastRain, recommend, simulate } from './schedule.mjs';
import { classifyGmr, gmrNorm } from './gmr.mjs';

function resolveEffectiveCrop(field) {
  const base = CROPS[field.cropId];
  if (!base) {
    throw new RangeError(`Missing or invalid crop: ${field?.cropId}`);
  }
  if (field.stageDays !== null && field.stageDays !== undefined) {
    if (
      !Array.isArray(field.stageDays) ||
      field.stageDays.length !== 4 ||
      field.stageDays.some((d) => !Number.isInteger(d) || d < 1 || d > 200)
    ) {
      throw new RangeError('Field stageDays must be 4 integers in [1, 200]');
    }
    return { ...base, stageDays: [...field.stageDays] };
  }
  return base;
}

function makeDepletionAnchor(field, crop, soil, date, drMm) {
  const state = cropState(crop, field.startDate, date);
  const cap = field.profile === 'thin' ? 0.4 : field.profile === 'medium' ? 0.75 : Infinity;
  const effRootM = Math.min(state.rootM, cap);
  const stoneFactor = 1 - (field.stonePct ?? 0) / 100;
  const denom = 1000 * effRootM * crop.wettedPct * stoneFactor;
  const vwc = (soil.fc - drMm / denom) * 100;
  return {
    date,
    type: 'moisture',
    vwcPct: Math.min(100, Math.max(0, vwc)),
  };
}

function runMultiDayPlan({ forecastHours, field, weather = [], events = [], today, rainReference = today, region = null, days = 15 }) {
  diffDays(today, today);
  if (!field || typeof field !== 'object') {
    throw new RangeError('Missing or invalid field');
  }
  if (events !== null && events !== undefined && !Array.isArray(events)) {
    throw new RangeError('events must be an array');
  }

  const firstRecommendation = recommend({ forecastHours, field, weather, events, today, rainReference, region });
  const crop = resolveEffectiveCrop(field);
  const soil = SOILS[field.soilId];
  const resolvedRegion = region ?? field.regionId ?? null;
  const rawFlow = systemFlowM3h(field);
  const flow = rawFlow !== null && rawFlow !== undefined && rawFlow > 0 ? rawFlow : null;

  const windowEnd = addDays(today, days - 1);
  const rawSeries = weatherSeries(weather ?? [], resolvedRegion, today, windowEnd);
  const simWeather = rawSeries.map((w) => discountForecastRain(w, rainReference));

  const userEvents = (events ?? []).filter(
    (e) => e.date >= field.startDate && e.date === today
  );
  const booked = [];
  const bookedMap = new Map();

  let cursor = today;
  let drAtCursor = firstRecommendation.row.drStart;
  let isFirst = true;

  while (diffDays(cursor, windowEnd) >= 0 && (!field.seasonEnd || cursor<=field.seasonEnd)) {
    let rec;
    if (isFirst) {
      rec = firstRecommendation;
      isFirst = false;
    } else {
      const cState = cropState(crop, field.startDate, cursor);
      if (cState.status === 'ended') {
        break;
      }
      const anchor = makeDepletionAnchor(field, crop, soil, cursor, drAtCursor);
      rec = recommend({
        forecastHours,
        field,
        weather,
        events: [anchor],
        today: cursor,
        rainReference,
        region: resolvedRegion,
      });
    }

    let nextCursor;
    if (rec.perDay.length > 0) {
      for (const item of rec.perDay) {
        if (diffDays(item.date, windowEnd) >= 0) {
          booked.push({ date: item.date, type: 'irrigation', m3: item.m3 });
          bookedMap.set(item.date, {
            date: item.date,
            m3: item.m3,
            hours: item.hours,
          });
        }
      }
      const lastBooked = rec.perDay[rec.perDay.length - 1].date;
      nextCursor = addDays(lastBooked, 1);
    } else {
      nextCursor = addDays(cursor, 1);
    }

    if (diffDays(nextCursor, windowEnd) < 0) {
      break;
    }

    const segEnd = addDays(nextCursor, -1);
    const segStartIdx = diffDays(today, cursor);
    const segEndIdx = diffDays(today, segEnd);
    const segWeather = simWeather.slice(segStartIdx, segEndIdx + 1);
    const segEvents = [
      ...userEvents.filter((e) => diffDays(cursor, e.date) >= 0 && diffDays(e.date, segEnd) >= 0),
      ...booked.filter((e) => diffDays(cursor, e.date) >= 0 && diffDays(e.date, segEnd) >= 0),
    ];
    const segRows = simulate(field, segWeather, segEvents, cursor, segEnd, drAtCursor);
    drAtCursor = segRows[segRows.length - 1].drEnd;
    cursor = nextCursor;
  }

  const allWindowEvents = [...userEvents, ...booked];
  const rows = simulate(
    field,
    simWeather,
    allWindowEvents,
    today,
    windowEnd,
    firstRecommendation.row.drStart
  );

  let etcM3Total = 0;
  let rainM3Total = 0;
  let irrigationM3Total = 0;
  const daysOut = [];
  const irrigations = [];

  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    const etc = field.seasonEnd && row.date>field.seasonEnd ? 0 : row.etc;
    const etcM3 = etc * 10 * field.areaHa;
    const rainM3 = row.rain * 10 * field.areaHa;
    const bookedItem = bookedMap.get(row.date);
    const irrM3 = bookedItem ? bookedItem.m3 : 0;
    const irrHours = flow !== null ? (bookedItem ? bookedItem.hours : 0) : null;

    if (bookedItem) {
      irrigations.push({
        date: bookedItem.date,
        m3: bookedItem.m3,
        hours: bookedItem.hours,
      });
    }

    etcM3Total += etcM3;
    rainM3Total += rainM3;
    irrigationM3Total += irrM3;

    const depletionPct = row.trigger > 0 ? Math.max(0, (row.drEnd / row.trigger) * 100) : 0;
    const stage = cropState(crop, field.startDate, row.date).stage;
    const source = rawSeries[i].source;

    daysOut.push({
      date: row.date,
      etcMm: etc,
      etcM3,
      rain: row.rain,
      irrigationM3: irrM3,
      hours: irrHours,
      depletionPct,
      stage,
      source,
    });
  }

  return {
    days: daysOut,
    irrigations,
    totals: {
      etcM3: etcM3Total,
      rainM3: rainM3Total,
      irrigationM3: irrigationM3Total,
      count: irrigations.length,
    },
    firstRecommendation,
  };
}

/**
 * Multi-day rolling irrigation schedule (1..200 days) using recommend() and simulate().
 * @param {{ field: object, weather?: Array<object>, events?: Array<object>, today: string, region?: object|string|null, days?: number }} params
 * @returns {object}
 */
export function planDays(params) {
  if (!params || typeof params !== 'object') {
    throw new RangeError('Missing planDays parameters');
  }
  const { field, weather = [], events = [], today, region = null, days = 15 } = params;
  if (!Number.isInteger(days) || days < 1 || days > 200) {
    throw new RangeError('days must be an integer in [1, 200]');
  }
  return runMultiDayPlan({ forecastHours: params.forecastHours, field, weather, events, today, region, days });
}

/**
 * 10-day advance water intake request (Uzbekistan Water Code Art. 33) for days today+10..today+19.
 * Returns null for well-irrigated fields.
 * @param {{ field: object, weather?: Array<object>, events?: Array<object>, today: string, region?: object|string|null }} params
 * @returns {object|null}
 */
export function waterRequest(params) {
  if (!params || typeof params !== 'object') {
    throw new RangeError('Missing waterRequest parameters');
  }
  const { field, weather = [], events = [], today, region = null } = params;
  if (!field || typeof field !== 'object') {
    throw new RangeError('Missing or invalid field');
  }
  diffDays(today, today);

  if (field.waterSource === 'well') {
    recommend({ field, weather, events, today, region });
    return null;
  }

  const plan = runMultiDayPlan({ forecastHours: params.forecastHours, field, weather, events, today, region, days: 20 });

  const from = addDays(today, 10);
  if(field.seasonEnd && field.seasonEnd<from)return null;
  const to = field.seasonEnd && field.seasonEnd<addDays(today,19)?field.seasonEnd:addDays(today,19);

  let m3 = 0;
  let count = 0;
  for (const irr of plan.irrigations) {
    if (diffDays(from, irr.date) >= 0 && diffDays(irr.date, to) >= 0) {
      m3 += irr.m3;
      count += 1;
    }
  }

  let forecastDays = 0;
  let climateDays = 0;
  for (const d of plan.days) {
    if (diffDays(from, d.date) >= 0 && diffDays(d.date, to) >= 0) {
      if (d.source === 'forecast') {
        forecastDays += 1;
      } else if (d.source === 'climate') {
        climateDays += 1;
      }
    }
  }

  const uncertaintyPct = forecastDays >= 4 ? 20 : 30;
  const u = uncertaintyPct / 100;

  return {
    from,
    to,
    m3,
    lowM3: m3 * (1 - u),
    highM3: m3 * (1 + u),
    count,
    ...(params.includeDaily ? {daily: plan.irrigations.filter(d=>d.date>=from && d.date<=to)} : {}),
    m3PerHa: m3 / field.areaHa,
    submitBy: today,
    sources: { forecastDays, climateDays },
    uncertaintyPct,
  };
}

function climateRainForMonth(regionObjOrId, m) {
  let reg = regionObjOrId;
  if (typeof reg === 'string') {
    reg = CLIMATE_BY_ID[reg];
  } else if (reg && typeof reg === 'object' && !Array.isArray(reg.et0) && typeof reg.id === 'string') {
    reg = CLIMATE_BY_ID[reg.id];
  }
  if (reg && typeof reg === 'object' && Array.isArray(reg.rain) && reg.rain.length === 12) {
    const val = reg.rain[m - 1];
    return typeof val === 'number' && Number.isFinite(val) && val >= 0 ? val : 0;
  }
  return 0;
}

function daysInMonth(date) {
  const y = Number(date.slice(0, 4));
  const m = month(date);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/**
 * Full-season irrigation water need from startDate to end of stages (starting at field capacity,
 * ignoring logged events), crediting climate rain on days without model data (Amendment B5)
 * and comparing with the GMR surface irrigation norm when available.
 * @param {{ field: object, weather?: Array<object>, events?: Array<object>, today?: string, region?: object|string|null, gmrId?: string|null }} params
 * @returns {{ m3PerHa: number, m3: number, normM3PerHa: number|null, savingPct: number|null, aboveNorm: boolean, rainMm: number, etcMm: number, from: string, to: string }}
 */
export function seasonNeed(params) {
  if (!params || typeof params !== 'object') {
    throw new RangeError('Missing seasonNeed parameters');
  }
  const { field, weather = [], region = null, gmrId = null } = params;
  if (!field || typeof field !== 'object') {
    throw new RangeError('Missing or invalid field');
  }
  const crop = resolveEffectiveCrop(field);
  diffDays(field.startDate, field.startDate);
  if (params.today !== null && params.today !== undefined) {
    diffDays(params.today, params.today);
  }

  const totalDays = crop.stageDays.reduce((a, b) => a + b, 0);
  const from = field.startDate;
  const to = addDays(from, totalDays - 1);

  const plan = runMultiDayPlan({
    // What the crop needs, not what a weak pump or a water turn lets through (B27).
    field: { ...field, flowM3h: null, emitter: null, maxHoursPerDay: null, waterDays: null },
    weather,
    events: [],
    today: from,
    rainReference: params.today ?? from,
    region,
    days: totalDays,
  });

  const resolvedRegion = region ?? field.regionId ?? null;
  let creditMm = 0;
  let rainMm = 0;
  let etcMm = 0;
  for (const d of plan.days) {
    etcMm += d.etcMm;
    if (d.source === 'climate') {
      const m = month(d.date);
      const monthlyRain = climateRainForMonth(resolvedRegion, m);
      const credit = Math.min(d.etcMm, (0.7 * monthlyRain) / daysInMonth(d.date));
      creditMm += credit;
      rainMm += credit;
    } else {
      rainMm += d.rain;
    }
  }

  const eu = field.eu ?? 0.85;
  const m3 = Math.max(0, plan.totals.irrigationM3 - (creditMm * 10 * field.areaHa) / eu);
  const m3PerHa = m3 / field.areaHa;

  const resolvedGmrId = gmrId ?? field.gmr ?? classifyGmr(field).id;
  const normM3PerHa = gmrNorm(crop.id, resolvedGmrId, field.regionId ?? null);
  const aboveNorm =
    normM3PerHa !== null && normM3PerHa > 0 ? m3PerHa > normM3PerHa : false;
  const savingPct =
    normM3PerHa !== null && normM3PerHa > 0 && !aboveNorm
      ? ((normM3PerHa - m3PerHa) / normM3PerHa) * 100
      : null;

  return {
    m3PerHa,
    m3,
    normM3PerHa,
    savingPct,
    aboveNorm,
    rainMm,
    etcMm,
    from,
    to,
  };
}
