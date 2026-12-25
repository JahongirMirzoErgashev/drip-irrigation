import {seasonEnd} from './ledger.mjs';
import {
  COTTON_MATURITY,
  CROPS,
  GMR,
  SOILS,
  SOWING,
  addDays,
  bestStart,
  capillaryClass,
  classifyGmr,
  coldestDuring,
  compareModels,
  cottonMilestones,
  cropState,
  dayAlerts,
  daySummary,
  diffDays,
  etcFor,
  gmrNorm,
  parseHourly,
  parseSoilGrids,
  phaseNameUz,
  planDays,
  recommend,
  seasonNeed,
  shiftSchedule,
  soilNotes,
  sowingAdvice,
  thermalStages,
  vigour,
  waterRequest,
  weatherSeries,
} from '../engine/index.mjs';
import { fertilizerPlan, stageAdvice, taskCalendar } from '../engine/agronomy.mjs';
import { formatDateUz, isValidIsoDate, tashkentDateFromIso } from './dom.mjs';
import { engineEvents } from './storage.mjs';

const CLEAN_FIELD_KEYS = [
  'id',
  'name',
  'lat',
  'lon',
  'regionId',
  'cropId',
  'startDate',
  'areaHa',
  'soilId',
  'mulch',
  'canopyPct',
  'gwDepthM',
  'ecw',
  'salinity',
  'flowM3h',
  'emitter',
  'eu',
  'maxHoursPerDay',
  'waterDays',
  'stonePct',
  'profile',
  'layering',
  'gmr',
  'waterSource',
  'shifts',
  'startHour',
  'gwSource',
  'level',
  'pClass',
  'kClass',
  'youngOrchard',
  'maturity',
  'soilAuto',
  'updatedAt',
];

/** Most cotton sown in Uzbekistan is early or mid maturing, so an unnamed variety counts as mid. */
export function cottonMaturity(field) {
  if (field?.cropId !== 'cotton') return null;
  return Object.hasOwn(COTTON_MATURITY, field.maturity ?? '') ? field.maturity : 'mid';
}

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

function tashkentParts(input) {
  const ts =
    input instanceof Date
      ? input.getTime()
      : typeof input === 'number'
        ? input
        : typeof input === 'string'
          ? Date.parse(input)
          : NaN;
  if (!Number.isFinite(ts)) return null;
  const dt = new Date(ts);
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Tashkent',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(dt);
    const get = (t) => parts.find((p) => p.type === t)?.value;
    const y = get('year');
    const m = get('month');
    const d = get('day');
    const hh = Number(get('hour'));
    const mm = Number(get('minute'));
    if (y && m && d && Number.isFinite(hh) && Number.isFinite(mm)) {
      const hour24 = hh === 24 ? 0 : hh;
      return { date: `${y}-${m}-${d}`, hourFloat: hour24 + mm / 60 };
    }
  } catch {
    // Fallback to UTC+5
  }
  const shifted = new Date(ts + 5 * 3600 * 1000);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return {
    date: `${y}-${m}-${d}`,
    hourFloat: shifted.getUTCHours() + shifted.getUTCMinutes() / 60,
  };
}

function extractArchiveTemps(archive) {
  if (!archive) return [];
  if (Array.isArray(archive)) {
    return archive.filter(
      (r) => r && isValidIsoDate(r.date) && typeof r.tmean === 'number' && Number.isFinite(r.tmean)
    );
  }
  const d = archive.daily;
  if (!d || !Array.isArray(d.time) || !Array.isArray(d.temperature_2m_mean)) return [];
  const out = [];
  for (let i = 0; i < d.time.length; i += 1) {
    const date = d.time[i];
    const tmean = d.temperature_2m_mean[i];
    if (isValidIsoDate(date) && typeof tmean === 'number' && Number.isFinite(tmean)) {
      out.push({ date, tmean });
    }
  }
  return out;
}

function formatGmrSoilText(rawText) {
  if (!rawText || typeof rawText !== 'string') return '';
  let s = rawText.trim();
  s = s.charAt(0).toLowerCase() + s.slice(1);
  if (s.endsWith(' tuproq')) {
    s = s.slice(0, -' tuproq'.length);
  }
  if (s.startsWith('chuqur ') && !s.startsWith('chuqur,')) {
    s = `chuqur, ${s.slice('chuqur '.length)}`;
  }
  return s;
}

function buildGmrTextUz(id, info, capillary, depthKnown) {
  if (!info) {
    return 'Sizot suvi chuqurligi kiritilmagan — aniq gidromodul tumani uchun chuqurlikni kiriting.';
  }
  const gwClause = info.gwText.includes('chuqur')
    ? info.gwText
    : `${info.gwText} chuqurlikda`;
  const soilClause = formatGmrSoilText(info.textUz);
  const capText =
    !depthKnown
      ? 'Pastdan keladigan nam hisobga hali qo‘shilmagan.'
      : capillary === 'good'
      ? 'Pastdan nam yaxshi ko‘tariladi.'
      : capillary === 'weak'
        ? 'Pastdan nam kam ko‘tariladi.'
        : 'Pastdan suv ko‘tarilmaydi.';
  return `${id} — sizot suvi ${gwClause}. Tuproq: ${soilClause}. ${capText}`;
}

const REPEATING_TASK_IDS = new Set([
  'sys_filter_weekly',
  'sys_bucket_test',
  'cotton_pest_thrips',
]);

function isRepeatingTask(task) {
  if (!task || typeof task.id !== 'string') return false;
  return REPEATING_TASK_IDS.has(task.id) || task.id.endsWith('_leaf_check');
}

function isTaskDone(item, taskEvents, startDate, today) {
  if (!item || typeof item.id !== 'string' || !isValidIsoDate(item.date)) return false;
  if (!Array.isArray(taskEvents) || taskEvents.length === 0) return false;

  let from;
  if (isRepeatingTask(item)) {
    from = addDays(item.date, -3);
  } else {
    const seasonFrom = addDays(startDate, -60);
    const itemFrom = addDays(item.date, -3);
    from = itemFrom < seasonFrom ? itemFrom : seasonFrom;
  }

  for (const e of taskEvents) {
    if (e.taskId === item.id && isValidIsoDate(e.date) && e.date >= from && e.date <= today) {
      return true;
    }
  }
  return false;
}

const STAGE_ORDER = Object.freeze({ dev: 1, mid: 2, late: 3 });
const STAGE_TO_MILESTONE_IDX = Object.freeze({ dev: 1, mid: 2, late: 3 });

const PHASE_SHORT_UZ = Object.freeze({ ini: 'Boshi', dev: 'O‘sish', mid: 'Gullash', late: 'Pishish' });

/**
 * Season phases as the farmer sees them. Cotton follows the milestone dates (squares, flowers, bolls),
 * the other crops follow the water-use stages.
 */
function seasonPhases(cropId, starts, milestones) {
  const from = (code) => milestones.find((m) => m.code === code)?.from ?? null;
  let list;
  const square = from('square');
  const flower = from('flower');
  const boll = from('boll_open');
  if (
    cropId === 'cotton' && square && flower && boll &&
    starts.ini < square && square < flower && flower < boll && boll < starts.end
  ) {
    list = [
      { code: 'ini', nameUz: 'Unib chiqish va o‘sish', shortUz: 'O‘sish', from: starts.ini },
      { code: 'dev', nameUz: 'Shonalash', shortUz: 'Shonalash', from: square },
      { code: 'mid', nameUz: 'Gullash va ko‘sak tugish', shortUz: 'Gullash', from: flower },
      { code: 'late', nameUz: 'Ko‘sak ochilishi', shortUz: 'Ochilish', from: boll },
    ];
  } else {
    list = Object.keys(PHASE_SHORT_UZ).map((code) => ({
      code, nameUz: phaseNameUz(cropId, code), shortUz: PHASE_SHORT_UZ[code], from: starts[code],
    }));
  }
  return list.map((p, i) => {
    const to = i < 3 ? list[i + 1].from : starts.end;
    return { ...p, to, days: Math.max(0, diffDays(p.from, to)) };
  });
}

function adjustCottonMilestones(raw, observed, startDate) {
  const ms = raw.map((m) => ({ ...m }));
  if (!Array.isArray(observed) || observed.length === 0) return ms;

  let lastStage = 0;
  let lastDate = startDate;
  for (const obs of observed) {
    const sIdx = STAGE_ORDER[obs.stage];
    if (!sIdx || sIdx <= lastStage || obs.date <= lastDate) continue;
    lastStage = sIdx;
    lastDate = obs.date;

    const mIdx = STAGE_TO_MILESTONE_IDX[obs.stage];
    if (!ms[mIdx].from) continue;
    if (ms[0].from && obs.date < ms[0].from) {
      for (const milestone of ms.slice(mIdx)) {
        milestone.from = null;
        milestone.to = null;
      }
      break;
    }
    let prevFrom = startDate;
    for (let i = 0; i < mIdx; i += 1) {
      if (ms[i].from && ms[i].from > prevFrom) prevFrom = ms[i].from;
    }

    const targetFrom = obs.date < prevFrom ? prevFrom : obs.date;
    const oldFrom = ms[mIdx].from;

    const delta = diffDays(oldFrom, targetFrom);
    ms[mIdx].from = targetFrom;
    if (ms[mIdx].to) {
      ms[mIdx].to = addDays(ms[mIdx].to, delta);
      if (ms[mIdx].to < ms[mIdx].from) ms[mIdx].to = ms[mIdx].from;
    }
    for (let j = mIdx + 1; j < ms.length; j += 1) {
      if (ms[j].from) ms[j].from = addDays(ms[j].from, delta);
      if (ms[j].to) ms[j].to = addDays(ms[j].to, delta);
      if (ms[j].to && ms[j].from && ms[j].to < ms[j].from) {
        ms[j].to = ms[j].from;
      }
    }
  }

  let maxFrom = null;
  for (let i = 0; i < ms.length; i += 1) {
    if (ms[i].from) {
      if (maxFrom && ms[i].from < maxFrom) {
        ms[i].from = maxFrom;
      }
      maxFrom = ms[i].from;
    }
    if (ms[i].to && ms[i].from && ms[i].to < ms[i].from) {
      ms[i].to = ms[i].from;
    }
  }

  return ms;
}

export function buildModel({ field, region, live = null, events = [], today, now, place = null } = {}) {
  const errors = {};
  const memo = new Map();
  const dayMemo = new Map();
  const sowingMemo = new Map();

  function lazy(part, fn) {
    if (memo.has(part)) return memo.get(part);
    let val = null;
    try {
      val = fn();
    } catch (err) {
      errors[part] = err && err.message ? String(err.message) : String(err || 'Xato');
      val = null;
    }
    memo.set(part, val);
    return val;
  }

  function getFieldEvents() {
    if (!Array.isArray(events) || !field) return [];
    return events.filter((e) => e && typeof e === 'object' && (!e.fieldId || e.fieldId === field.id));
  }

  function getObservedStages() {
    return getFieldEvents()
      .filter((e) => e.type === 'stage' && ['dev', 'mid', 'late'].includes(e.stage) && isValidIsoDate(e.date) && e.date <= today)
      .map((e) => ({ date: e.date, stage: e.stage }))
      .sort((a, b) => a.date.localeCompare(b.date));
  }

  function getTaskEvents() {
    return getFieldEvents().filter(
      (e) => e.type === 'task' && typeof e.taskId === 'string' && isValidIsoDate(e.date)
    );
  }

  function getRegionId() {
    return (field && field.regionId) || (region && region.id) || 'andijon';
  }

  function getComparedRows() {
    if (memo.has('_compared')) return memo.get('_compared');
    let rows = [];
    if (live && live.daily) {
      try {
        const refToday = (live.fetchedAt && tashkentDateFromIso(live.fetchedAt)) || today;
        rows = compareModels(live.daily, refToday, { regionId: getRegionId() });
      } catch (err) {
        if (!errors.weather) {
          errors.weather = err && err.message ? String(err.message) : String(err || 'Xato');
        }
        rows = [];
      }
    }
    memo.set('_compared', rows);
    return rows;
  }

  function getTemps() {
    if (memo.has('_temps')) return memo.get('_temps');
    const byDate = new Map();
    for (const r of extractArchiveTemps(live?.archive)) {
      byDate.set(r.date, { date: r.date, tmean: r.tmean, tmin: null });
    }
    try {
      for (const r of getComparedRows()) {
        if (r && isValidIsoDate(r.date) && typeof r.tmean === 'number' && Number.isFinite(r.tmean)) {
          byDate.set(r.date, {
            date: r.date,
            tmean: r.tmean,
            tmin: typeof r.tmin === 'number' && Number.isFinite(r.tmin) ? r.tmin : null,
          });
        }
      }
    } catch {
      // Ignore malformed daily weather when building thermal temperatures
    }
    const sorted = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
    memo.set('_temps', sorted);
    return sorted;
  }

  function getStages() {
    if (!memo.has('_stages')) {
      memo.set('_stages', thermalStages({
        cropId: field.cropId,
        startDate: field.startDate,
        regionId: getRegionId(),
        temps: getTemps(),
        observed: getObservedStages(),
        maturity: cottonMaturity(field),
      }));
    }
    return memo.get('_stages');
  }

  function waterInputs() {
    if (memo.has('_waterInputs')) return memo.get('_waterInputs');
    const weather = model.weather;
    if (!Array.isArray(weather)) throw new Error(errors.weather || 'Ob-havo ma’lumoti yo‘q');
    const events = [];
    const rain = new Map();
    for (const event of engineEvents(getFieldEvents())) {
      if (event.type !== 'rain') {
        events.push(event);
      } else if (isValidIsoDate(event.date) && event.date <= today &&
          Number.isFinite(event.mm) && event.mm >= 0 && event.mm <= 300) {
        rain.set(event.date, (rain.get(event.date) ?? 0) + event.mm);
      }
    }
    // Like the box, use the gauge reading in place of model rain on that date.
    const measured = rain.size ? weather.map((day) => rain.has(day.date) ? {
      ...day, rain: rain.get(day.date), rainProb: null,
      source: day.source === 'forecast' && day.date < today ? 'model' : day.source,
    } : day) : weather;
    const inputs = { forecastHours:model.hours ?? [], field: getEngineField(), weather: measured, events, today, region: region || getRegionId() };
    memo.set('_waterInputs', inputs);
    return inputs;
  }

  function irrigationDates(prepared) {
    const planned = (model.plan?.days ?? [])
      .filter((day) => isValidIsoDate(day.date) && day.irrigationM3 > 0).map((day) => day.date);
    const logged = getFieldEvents().filter((event) => {
      const started = event.startedOn ?? event.date;
      return event.type === 'irrigation' && isValidIsoDate(started) && isValidIsoDate(event.date) &&
        started >= field.startDate && started < prepared.stages.starts.end && event.date <= today;
    });
    // The plan sees 15 days ahead. It can name the first irrigation only early in the season, and the last one
    // only when it reaches the end of watering; in July its last day is not the last water of the year.
    const early = today <= addDays(field.startDate, 40);
    const waterEnds = addDays(prepared.stages.starts.end, -(prepared.crop.stopDaysBeforeEnd ?? 0));
    const reachesEnd = addDays(today, 15) >= waterEnds;
    const starts = [...(early ? planned : []), ...logged.map((event) => event.startedOn ?? event.date)].sort();
    const ends = [...planned, ...logged.map((event) => event.date)].sort();
    return { firstIrrigation: starts[0] ?? null, lastIrrigation: reachesEnd ? ends.at(-1) ?? null : null };
  }

  function getEngineField() {
    if (!field || typeof field !== 'object') {
      throw new RangeError('Dala ma’lumoti topilmadi');
    }
    const prepared = model.field;
    const out = {};
    for (const k of CLEAN_FIELD_KEYS) {
      if (Object.prototype.hasOwnProperty.call(field, k)) {
        out[k] = field[k];
      }
    }
    if (prepared && Array.isArray(prepared.stageDays)) {
      out.stageDays = prepared.stageDays;
    }
    out.seasonEnd = seasonEnd(field);
    return out;
  }

  function getSoilTemps() {
    const hrs = model.hours;
    if (!Array.isArray(hrs) || hrs.length === 0) return [];
    const acc = new Map();
    for (const h of hrs) {
      if (!h || !isValidIsoDate(h.date)) continue;
      if (typeof h.soilT !== 'number' || !Number.isFinite(h.soilT)) continue;
      let bucket = acc.get(h.date);
      if (!bucket) {
        bucket = { sum: 0, count: 0 };
        acc.set(h.date, bucket);
      }
      bucket.sum += h.soilT;
      bucket.count += 1;
    }
    const out = [];
    for (const [date, b] of acc.entries()) {
      out.push({ date, t: b.sum / b.count });
    }
    out.sort((a, b) => a.date.localeCompare(b.date));
    return out;
  }

  const model = {
    get errors() {
      return errors;
    },

    get field() {
      return lazy('field', () => {
        if (!field || typeof field !== 'object') {
          throw new RangeError('Dala topilmadi');
        }
        const crop = CROPS[field.cropId];
        if (!crop) {
          throw new RangeError(`Noma’lum ekin: ${field.cropId}`);
        }
        if (!isValidIsoDate(field.startDate) || !isValidIsoDate(today)) {
          throw new RangeError('Sana noto‘g‘ri');
        }
        const stages = getStages();
        const ignoredObservations = Array.isArray(stages.ignoredObservations) ? stages.ignoredObservations : [];
        const stageDays = stages.stageDays;
        const preparedCrop = { ...crop, stageDays };
        const cs = cropState(preparedCrop, field.startDate, today);

        let stage;
        let phaseUz;
        if (cs.status === 'before') {
          stage = 'before';
          phaseUz = 'Mavsum boshlanmagan';
        } else if (cs.status === 'ended' || today>seasonEnd(field)) {
          stage = 'after';
          phaseUz = 'Mavsum tugagan';
        } else {
          stage = cs.stage;
          phaseUz = phaseNameUz(field.cropId, stage);
        }

        const phases = seasonPhases(field.cropId, stages.starts, model.milestones || []);
        let phase = null;
        if (stage !== 'before' && stage !== 'after') {
          phase = [...phases].reverse().find((p) => p.from <= today) ?? phases[0];
          phaseUz = phase.nameUz;
        }

        const totalDays = stageDays[0] + stageDays[1] + stageDays[2] + stageDays[3];
        let stageProgress;
        if (stage === 'before') {
          stageProgress = 0;
        } else if (stage === 'after') {
          stageProgress = 1;
        } else {
          stageProgress = clamp(cs.dayIndex / Math.max(1, totalDays), 0, 1);
        }

        let daysToNextStage = 0;
        if (stage === 'before') {
          daysToNextStage = Math.max(0, diffDays(today, field.startDate));
        } else if (phase) {
          daysToNextStage = Math.max(0, diffDays(today, phase.to));
        }

        return {
          ...field,
          stageDays,
          crop,
          stages,
          ignoredObservations,
          stage,
          phaseUz,
          phases,
          phaseCode: phase ? phase.code : null,
          stageProgress,
          daysToNextStage,
        };
      });
    },

    get weather() {
      return lazy('weather', () => {
        if (!field || !isValidIsoDate(field.startDate) || !isValidIsoDate(today)) {
          throw new RangeError('Ob-havo oralig‘i uchun sana noto‘g‘ri');
        }
        const minus92 = addDays(today, -92);
        const from = field.startDate < minus92 ? field.startDate : minus92;
        const to = addDays(today, 45);
        const reg = region || getRegionId();
        const compared = getComparedRows();
        try {
          return weatherSeries(compared, reg, from, to);
        } catch (err) {
          if (Array.isArray(compared) && compared.length > 0) {
            if (!errors.weather) {
              errors.weather = err && err.message ? String(err.message) : String(err || 'Xato');
            }
            memo.set('_compared', []);
            return weatherSeries([], reg, from, to);
          }
          throw err;
        }
      });
    },

    get forecast() {
      return lazy('forecast', () => {
        if (!isValidIsoDate(today)) {
          throw new RangeError('Sana noto‘g‘ri');
        }
        const series = model.weather;
        if (!Array.isArray(series)) {
          throw new Error(errors.weather || 'Ob-havo ma’lumoti yo‘q');
        }
        const comparedByDate = new Map();
        for (const r of getComparedRows()) {
          if (r && r.date) comparedByDate.set(r.date, r);
        }
        const seriesByDate = new Map();
        for (const w of series) {
          if (w && w.date) seriesByDate.set(w.date, w);
        }
        const out = [];
        for (let i = 0; i <= 15; i += 1) {
          const d = addDays(today, i);
          const cmp = comparedByDate.get(d);
          const base = seriesByDate.get(d);
          if (cmp) {
            out.push({
              date: d,
              et0: cmp.et0,
              rain: cmp.rain,
              rainProb: cmp.rainProb ?? null,
              tmin: cmp.tmin ?? null,
              tmax: cmp.tmax ?? null,
              tmean: cmp.tmean ?? null,
              sunMJ: cmp.sunMJ ?? null,
              rh: cmp.rh ?? null,
              source: cmp.source,
              models: cmp.models ?? 1,
              et0Min: cmp.et0Min ?? cmp.et0,
              et0Max: cmp.et0Max ?? cmp.et0,
              spreadPct: cmp.spreadPct ?? 0,
              agreement: cmp.agreement ?? 'single',
            });
          } else if (base) {
            out.push({
              date: d,
              et0: base.et0,
              rain: base.rain,
              rainProb: base.rainProb ?? null,
              tmin: null,
              tmax: null,
              tmean: null,
              sunMJ: null,
              rh: null,
              source: base.source,
              models: 0,
              et0Min: base.et0,
              et0Max: base.et0,
              spreadPct: 0,
              agreement: 'single',
            });
          }
        }
        return out;
      });
    },

    /** Rain of the last 7 and 30 full days by the weather models; null while days are missing. */
    get pastRain() {
      return lazy('pastRain', () => {
        const total = (days) => {
          const rows = getComparedRows().filter((r) => r.date < today && r.date >= addDays(today, -days) && Number.isFinite(r.rain));
          return rows.length === days ? rows.reduce((sum, r) => sum + r.rain, 0) : null;
        };
        return { days7: total(7), days30: total(30) };
      });
    },

    get rec() {
      return lazy('rec', () => recommend({ ...waterInputs(), horizon: 7 }));
    },

    get plan() {
      return lazy('plan', () => planDays({ ...waterInputs(), days: 15 }));
    },

    get request() {
      return lazy('request', () => {
        const stage = model.field?.stage;
        if (!stage || stage === 'before' || stage === 'after') return null;
        const request = waterRequest({...waterInputs(),includeDaily:true});
        return request?.m3 > 0 ? request : null;
      });
    },

    get season() {
      return lazy('season', () => seasonNeed({ ...waterInputs(), gmrId: model.gmr?.id ?? null }));
    },

    get hours() {
      return lazy('hours', () => {
        if (!live || !live.hourly) return [];
        return parseHourly(live.hourly, { regionId: getRegionId() });
      });
    },

    day(date) {
      if (!isValidIsoDate(date)) return null;
      if (dayMemo.has(date)) return dayMemo.get(date);
      let res = null;
      try {
        const allHours = Array.isArray(model.hours) ? model.hours : [];
        const rows = allHours.filter((h) => h.date === date);
        const summary = rows.length >= 20 ? daySummary(rows, date, { regionId: getRegionId() }) : null;

        let runHours = 1;
        const recVal = model.rec;
        if (recVal && Array.isArray(recVal.perDay)) {
          const hit = recVal.perDay.find((p) => p.date === date);
          if (hit && typeof hit.hours === 'number' && Number.isFinite(hit.hours) && hit.hours > 0) {
            runHours = hit.hours;
          }
        }
        const start = bestStart({ hours: allHours, date, runHours });
        const frostSensitive = Boolean(field && SOWING?.[field.cropId]?.frostSensitive);
        const alerts = summary ? dayAlerts(summary, { frostSensitive }) : [];
        res = { summary, rows, start, alerts };
      } catch (err) {
        errors[`day:${date}`] = err && err.message ? String(err.message) : String(err || 'Xato');
        res = null;
      }
      dayMemo.set(date, res);
      return res;
    },

    get nowRow() {
      return lazy('nowRow', () => {
        const allHours = model.hours;
        if (!Array.isArray(allHours) || allHours.length === 0) return null;
        const rowsToday = allHours.filter((h) => h.date === today);
        if (rowsToday.length === 0) return null;

        let targetHour;
        if (now === undefined || now === null) {
          const parts = tashkentParts(new Date());
          targetHour = parts ? parts.hourFloat : 12;
        } else if (typeof now === 'number' && Number.isFinite(now) && now >= 0 && now <= 24) {
          targetHour = now;
        } else {
          const parts = tashkentParts(now);
          if (!parts || parts.date !== today) return null;
          targetHour = parts.hourFloat;
        }

        let best = rowsToday[0];
        let bestDiff = Math.abs(best.hour - targetHour);
        for (let i = 1; i < rowsToday.length; i += 1) {
          const d = Math.abs(rowsToday[i].hour - targetHour);
          if (d < bestDiff) {
            bestDiff = d;
            best = rowsToday[i];
          }
        }
        return best;
      });
    },

    get todayUse() {
      return lazy('todayUse', () => {
        const rec = model.rec;
        if (!rec) {
          throw new Error(errors.rec || 'Tavsiya hisoblanmadi');
        }
        const wSeries = model.weather;
        const todayWeather = Array.isArray(wSeries) ? wSeries.find((w) => w.date === today) : null;
        const et0 = todayWeather && Number.isFinite(todayWeather.et0) ? todayWeather.et0 : 0;

        const etcMm = Number.isFinite(rec.etcTodayMm) ? rec.etcTodayMm : 0;
        const etcM3 = Number.isFinite(rec.etcTodayM3) ? rec.etcTodayM3 : 0;
        const litersPerM2 = etcMm;

        let yesterdayM3 = 0;
        const prepared = model.field;
        if (prepared && isValidIsoDate(today)) {
          const yDate = addDays(today, -1);
          const yWeather = Array.isArray(wSeries) ? wSeries.find((w) => w.date === yDate) : null;
          const yEt0 = yWeather && Number.isFinite(yWeather.et0) ? yWeather.et0 : 0;
          const preparedCrop = { ...prepared.crop, stageDays: prepared.stageDays };
          const yState = cropState(preparedCrop, field.startDate, yDate);
          const yEtcMm = etcFor(field, preparedCrop, yState, yEt0);
          yesterdayM3 = yEtcMm * 10 * field.areaHa;
        }

        return {
          etcMm,
          etcM3,
          litersPerM2,
          et0,
          yesterdayM3,
        };
      });
    },

    get shiftPlan() {
      return lazy('shiftPlan', () => {
        const rec = model.rec;
        if (!rec) {
          throw new Error(errors.rec || 'Tavsiya hisoblanmadi');
        }
        const allHours = Array.isArray(model.hours) ? model.hours : [];
        const perDay = Array.isArray(rec.perDay) ? rec.perDay : [];
        const startHourByDate = {};
        for (const item of perDay) {
          if (!item || !isValidIsoDate(item.date)) continue;
          const runHours =
            typeof item.hours === 'number' && Number.isFinite(item.hours) && item.hours > 0
              ? item.hours
              : 1;
          const start = bestStart({ hours: allHours, date: item.date, runHours });
          startHourByDate[item.date] = start?.startHour ?? 20;
        }
        return shiftSchedule({
          field: getEngineField(),
          perDay,
          startHourByDate,
        });
      });
    },

    /** Lowest forecast temperature while the planned watering runs, all its days together; null when the hours are unknown. */
    get planCold() {
      return lazy('planCold', () => {
        const colds = (model.shiftPlan ?? [])
          .filter((day) => day.runs?.[0]?.start && day.runs.at(-1).end) // no hours while the flow is unknown
          .map((day) => coldestDuring({ hours: model.hours, start: day.runs[0].start, end: day.runs.at(-1).end }))
          .filter((cold) => cold !== null);
        return colds.length ? Math.min(...colds) : null;
      });
    },

    get shiftsToday() {
      return lazy('shiftsToday', () => {
        const sp = model.shiftPlan;
        if (!Array.isArray(sp)) {
          throw new Error(errors.shiftPlan || 'Navbatlar rejasi hisoblanmadi');
        }
        const entry = sp.find((s) => s.date === today);
        return entry && Array.isArray(entry.runs) ? entry.runs : [];
      });
    },

    get gmr() {
      return lazy('gmr', () => {
        if (!field || typeof field !== 'object') {
          throw new RangeError('Dala topilmadi');
        }
        const classified = classifyGmr({
          gwDepthM: field.gwDepthM ?? null,
          soilId: field.soilId ?? null,
          stonePct: field.stonePct ?? null,
          profile: field.profile ?? null,
          layering: field.layering ?? null,
        });
        const engField = getEngineField();
        const capillary = capillaryClass(engField);

        let id = null;
        let source = null;
        // A depth the farmer knows says more about this field than the map does.
        const ownDepth = Number.isFinite(field.gwDepthM) && field.gwSource !== 'map';
        if (field.gmr && GMR[field.gmr]) {
          id = field.gmr;
          source = 'farmer';
        } else if (place && !(ownDepth && classified.id)) {
          id = place.gmr;
          source = 'map';
        } else if (classified.id && GMR[classified.id]) {
          id = classified.id;
          source = 'calc';
        }

        const norm = id ? gmrNorm(field.cropId, id, field.regionId ?? null) : null;
        const info = id ? GMR[id] : null;
        const textUz = buildGmrTextUz(id, info, capillary, Number.isFinite(field.gwDepthM));

        return {
          id,
          source,
          candidates: classified.candidates,
          missing: classified.missing,
          warnings: classified.warnings,
          norm,
          capillary,
          textUz,
        };
      });
    },

    get soil() {
      return lazy('soil', () => {
        const liveSoil = live?.soil || null;
        const status = liveSoil?.status ?? 'none';
        let data = null;
        if (liveSoil?.data) {
          if (liveSoil.data.soilId) {
            data = liveSoil.data;
          } else if (liveSoil.data.properties) {
            data = parseSoilGrids(liveSoil.data);
          }
        }
        const notes = data ? soilNotes(data) : [];
        const distanceKm =
          typeof liveSoil?.distanceKm === 'number' && Number.isFinite(liveSoil.distanceKm)
            ? liveSoil.distanceKm
            : null;
        const chosenSoilId = field?.soilId ?? null;
        const differs = Boolean(data && data.soilId && chosenSoilId && data.soilId !== chosenSoilId);
        return {
          status,
          data,
          notes,
          distanceKm,
          chosenSoilId,
          differs,
        };
      });
    },

    get sat() {
      return lazy('sat', () => {
        const liveSat = field && today > seasonEnd(field) ? null : live?.sat || null;
        const status = liveSat?.status ?? 'none';
        const d = liveSat?.data ?? null;
        const date = d?.date ?? null;
        const ndvi = typeof d?.ndvi === 'number' && Number.isFinite(d.ndvi) ? d.ndvi : null;
        const ndmi = typeof d?.ndmi === 'number' && Number.isFinite(d.ndmi) ? d.ndmi : null;
        const clear = Boolean(d?.clear);

        const prepared = model.field;
        const crop = prepared?.crop || (field ? CROPS[field.cropId] : null);
        const stage = prepared?.stage ?? null;
        const inStage = stage === 'ini' || stage === 'dev' || stage === 'mid' || stage === 'late';

        const vigourVal =
          status === 'ok' && clear && ndvi !== null && inStage && crop
            ? vigour({ ndvi, stage, cropPerennial: Boolean(crop.perennial) })
            : 'unknown';

        return {
          status,
          ...(liveSat?.lastClear ? {lastClear:liveSat.lastClear} : {}),
          date,
          ndvi,
          ndmi,
          vigour: vigourVal,
        };
      });
    },

    get milestones() {
      return lazy('milestones', () => {
        if (!field || field.cropId !== 'cotton') return [];
        const raw = cottonMilestones({
          startDate: field.startDate,
          regionId: getRegionId(),
          temps: getTemps(),
          maturity: cottonMaturity(field),
        });
        const { ignoredObservations } = getStages();
        const ignored = Array.isArray(ignoredObservations) ? ignoredObservations : [];
        const observed = getObservedStages().filter((event) =>
          !ignored.some((item) => item.date === event.date && item.stage === event.stage)
        );
        return adjustCottonMilestones(raw, observed, field.startDate);
      });
    },

    get sowing() {
      return lazy('sowing', () => {
        if (!field) {
          throw new RangeError('Dala topilmadi');
        }
        const crop = CROPS[field.cropId];
        if (!crop) {
          throw new RangeError(`Noma’lum ekin: ${field.cropId}`);
        }
        if (crop.perennial) return null;
        return sowingAdvice({
          cropId: field.cropId,
          regionId: getRegionId(),
          today,
          soilTemps: getSoilTemps(),
          temps: getTemps(),
        });
      });
    },

    sowingFor(cropId) {
      if (!cropId || typeof cropId !== 'string') return null;
      if (sowingMemo.has(cropId)) return sowingMemo.get(cropId);
      let res = null;
      try {
        const crop = CROPS[cropId];
        if (!crop || crop.perennial) {
          res = null;
        } else {
          res = sowingAdvice({
            cropId,
            regionId: getRegionId(),
            today,
            soilTemps: getSoilTemps(),
            temps: getTemps(),
          });
        }
      } catch (err) {
        errors[`sowingFor:${cropId}`] =
          err && err.message ? String(err.message) : String(err || 'Xato');
        res = null;
      }
      sowingMemo.set(cropId, res);
      return res;
    },

    get fert() {
      return lazy('fert', () => {
        const prepared = model.field;
        if (!prepared) {
          throw new Error(errors.field || 'Dala tayyorlanmadi');
        }
        const plan = fertilizerPlan({
          cropId: field.cropId,
          areaHa: field.areaHa,
          level: field.level ?? 'mid',
          pClass: field.pClass ?? null,
          kClass: field.kClass ?? null,
          young: Boolean(field.youngOrchard),
          starts: prepared.stages.starts,
          milestones: field.cropId === 'cotton' ? (model.milestones ?? undefined) : undefined,
          salinity: field.salinity ?? null,
          today,
        });
        const taskEvents = getTaskEvents();
        const rec=model.rec;
        const scheduled = rec?.perDay?.find(d=>d.date>=today && d.m3>0)?.date || rec?.date;
        const waterNote = item => {
          const needsWater = item.method==='fertigation' || item.products?.some(p=>p.method==='fertigation');
          if (!needsWater || item.status!=='due' || (scheduled===today && rec.status!=='rain_wait')) return null;
          const next = scheduled>today ? ' Keyingi suv: '+formatDateUz(scheduled)+'.' : '';
          return 'Bugun sug‘orish rejalashtirilmagan.'+next+' Oziqlantirish muddatini agronom bilan aniqlashtiring.';
        };
        return {
          ...plan,
          items: today>seasonEnd(field) ? [] : Array.isArray(plan?.items)
            ? plan.items.map((item) => ({
                ...item,
                waterNote: waterNote(item),
                done: isTaskDone(item, taskEvents, field.startDate, today),
              }))
            : [],
        };
      });
    },

    get tasks() {
      return lazy('tasks', () => {
        const prepared = model.field;
        if (!prepared) {
          throw new Error(errors.field || 'Dala tayyorlanmadi');
        }
        if(today>seasonEnd(field))return [];
        const allTasks = taskCalendar({
          cropId: field.cropId,
          startDate: field.startDate,
          starts: prepared.stages.starts,
          milestones: field.cropId === 'cotton' ? (model.milestones ?? undefined) : undefined,
          sowing: prepared.crop?.perennial ? null : (model.sowing ?? null),
          today,
          waterSource: field.waterSource ?? 'canal',
          ...irrigationDates(prepared),
          salinity: field.salinity ?? null,
        });
        const taskEvents = getTaskEvents();
        return allTasks.filter((t) => t && !isTaskDone(t, taskEvents, field.startDate, today));
      });
    },

    get dueToday() {
      return lazy('dueToday', () => {
        const due = [];
        const fertVal = model.fert;
        if (fertVal && Array.isArray(fertVal.items)) {
          for (const item of fertVal.items) {
            if (item && item.status === 'due' && !item.done) {
              due.push({ ...item, kind: 'fert' });
            }
          }
        }
        const taskList = model.tasks;
        if (Array.isArray(taskList)) {
          for (const task of taskList) {
            if (task && task.status === 'due') {
              due.push({ ...task, kind: 'task' });
            }
          }
        }
        due.sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
        return due.slice(0, 5);
      });
    },

    get advice() {
      return lazy('advice', () => {
        const prepared = model.field;
        if (!prepared) {
          throw new Error(errors.field || 'Dala tayyorlanmadi');
        }
        if (prepared.stage === 'before') {
          return {
            waterUz: 'Mavsum hali boshlanmagan — ekishdan oldin tuproq namligini tekshiring.',
            careUz: 'Tomchilatish tizimi, filtr va quvurlarni mavsumga tayyorlang.',
          };
        }
        if (prepared.stage === 'after') {
          return {
            waterUz: 'Mavsum tugagan — sho‘r yerlarda qishki sho‘r yuvishni rejalashtiring.',
            careUz: 'Quvurlardan suvni bo‘shatib, sovuqdan asrang va filtrlarni tozalang.',
          };
        }
        return stageAdvice(field.cropId, prepared.phaseCode ?? prepared.stage);
      });
    },

    bridgeField() {
      return getEngineField();
    },

    bridgeEvents() {
      return engineEvents(getFieldEvents());
    },
  };

  return model;
}
