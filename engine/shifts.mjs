import { addDays, diffDays } from './dates.mjs';
import { systemFlowM3h } from './hydraulics.mjs';

// Keep exact instants for conflicts even when the UI displays rounded minutes.
function preciseTime(ms) {
  return new Date(ms + 5 * 3600000).toISOString().slice(0, 23).replace(/\.000$/, '').replace(/:00:00$/, ':00');
}

function formatMinute(baseDate, totalMinutes) {
  const dayOffset = Math.floor(totalMinutes / 1440);
  const minInDay = ((totalMinutes % 1440) + 1440) % 1440;
  const hh = String(Math.floor(minInDay / 60)).padStart(2, '0');
  const mm = String(minInDay % 60).padStart(2, '0');
  return `${addDays(baseDate, dayOffset)}T${hh}:${mm}`;
}

/**
 * Split `areaHa` into `n` (2..24) equal shifts whose areas sum exactly to `areaHa`.
 * @param {number} areaHa
 * @param {number} n
 * @returns {Array<{ id: string, name: string, areaHa: number }>}
 */
export function makeShifts(areaHa, n) {
  if (typeof areaHa !== 'number' || !Number.isFinite(areaHa) || areaHa <= 0) {
    throw new RangeError('areaHa must be > 0');
  }
  if (!Number.isInteger(n) || n < 2 || n > 24) {
    throw new RangeError('n must be an integer in [2, 24]');
  }
  const each = areaHa / n;
  const out = [];
  let sum = 0;
  for (let i = 0; i < n; i += 1) {
    const part = i === n - 1 ? areaHa - sum : each;
    sum += part;
    out.push({
      id: `s${i + 1}`,
      name: `${i + 1}-navbat`,
      areaHa: part,
    });
  }
  return out;
}

/**
 * Suggest number of irrigation shifts (1..24) from emitter whole-field flow and pump flow.
 * @param {{ areaHa: number, emitter: object, pumpFlowM3h: number }} params
 * @returns {{ fullFlowM3h: number, n: number, required: number, feasible: boolean }}
 */
export function suggestShifts(params) {
  if (!params || typeof params !== 'object') {
    throw new RangeError('Missing suggestShifts parameters');
  }
  const { areaHa, emitter, pumpFlowM3h } = params;
  if (!emitter || typeof emitter !== 'object') {
    throw new RangeError('Missing emitter configuration');
  }
  if (typeof pumpFlowM3h !== 'number' || !Number.isFinite(pumpFlowM3h) || pumpFlowM3h <= 0) {
    throw new RangeError('pumpFlowM3h must be > 0');
  }
  const fullFlowM3h = systemFlowM3h({ areaHa, emitter, flowM3h: null });
  const required = Math.max(1, Math.ceil(fullFlowM3h / pumpFlowM3h));
  if (!Number.isFinite(required)) throw new RangeError('Required shift count is too large');
  return { fullFlowM3h, n: Math.min(24, required), required, feasible: required <= 24 };
}

/**
 * Build back-to-back per-shift irrigation runs for each day in `perDay`.
 * @param {{ field: object, perDay: Array<{ date: string, hours?: number|null, m3: number }>, startHourByDate?: Record<string, number> }} params
 * @returns {Array<{ date: string, runs: Array<{ shiftId: string, name: string, start: string|null, end: string|null, hours: number|null, m3: number }>, endsNextDay: boolean, overrun: boolean }>}
 */
export function shiftSchedule(params) {
  if (!params || typeof params !== 'object') {
    throw new RangeError('Missing shiftSchedule parameters');
  }
  const { field, perDay, startHourByDate = {} } = params;
  if (!field || typeof field !== 'object') {
    throw new RangeError('Missing or invalid field');
  }
  if (!Array.isArray(perDay)) {
    throw new RangeError('perDay must be an array');
  }
  if (startHourByDate !== null && startHourByDate !== undefined && typeof startHourByDate !== 'object') {
    throw new RangeError('startHourByDate must be an object');
  }
  if (field.startHour !== null && field.startHour !== undefined) {
    if (!Number.isInteger(field.startHour) || field.startHour < 0 || field.startHour > 23) {
      throw new RangeError('Field startHour must be an integer in [0, 23]');
    }
  }

  const rawShifts = field.shifts;
  let shifts;
  if (rawShifts === null || rawShifts === undefined || (Array.isArray(rawShifts) && rawShifts.length === 0)) {
    shifts = [{ id: 'all', name: 'Butun dala', share: 1 }];
  } else {
    if (!Array.isArray(rawShifts) || rawShifts.length > 24) {
      throw new RangeError('Field shifts must be an array of at most 24 shifts');
    }
    let totalArea = 0;
    for (const s of rawShifts) {
      if (
        !s ||
        typeof s !== 'object' ||
        typeof s.id !== 'string' ||
        s.id.length === 0 ||
        typeof s.name !== 'string' ||
        typeof s.areaHa !== 'number' ||
        !Number.isFinite(s.areaHa) ||
        s.areaHa <= 0
      ) {
        throw new RangeError('Invalid shift object in field.shifts');
      }
      totalArea += s.areaHa;
    }
    shifts = rawShifts.map((s) => ({
      id: s.id,
      name: s.name,
      share: s.areaHa / totalArea,
    }));
  }

  const rawFlow = systemFlowM3h(field);
  const flow = rawFlow !== null && rawFlow !== undefined && rawFlow > 0 ? rawFlow : null;
  const hourMap = startHourByDate ?? {};

  const ordered = perDay.map((day, index) => {
    if (!day || typeof day !== 'object') {
      throw new RangeError('Invalid perDay item');
    }
    diffDays(day.date, day.date);
    if (typeof day.m3 !== 'number' || !Number.isFinite(day.m3) || day.m3 < 0) {
      throw new RangeError(`Invalid perDay m3 on ${day.date}`);
    }

    const mappedHour = hourMap[day.date];
    if (mappedHour !== null && mappedHour !== undefined) {
      if (!Number.isInteger(mappedHour) || mappedHour < 0 || mappedHour > 23) {
        throw new RangeError(`Invalid startHourByDate on ${day.date}`);
      }
    }
    const startHour = field.startHour ?? day.startHour ?? mappedHour ?? 20;
    return { day, index, preferredMin: startHour * 60 };
  }).sort((a, b) => diffDays(b.day.date, a.day.date));

  let previousDate = null;
  let previousEndMin = 0;
  const result = [];
  for (const { day, index, preferredMin } of ordered) {
    const startMin = previousDate === null ? preferredMin : Math.max(
      preferredMin, previousEndMin - diffDays(previousDate, day.date) * 1440,
    );
    const runs = [];
    const startMs = Date.parse(day.date + 'T00:00:00+05:00') + Math.round(startMin * 60000);
    const bound = field.seasonEnd ? Date.parse(addDays(field.seasonEnd,1)+'T00:00:00+05:00') : Infinity;
    if (startMs >= bound || (flow && startMs + Math.round(day.m3/flow * 3600000) > bound))
      throw new RangeError('Ish mavsum chegarasidan tashqarida');
    const emitterOnly = field.flowM3h == null && field.emitter && shifts.length > 1;
    const precise = flow && shifts.some(sh => day.m3 / flow * (emitterOnly ? 1 / shifts.length : sh.share) < 1/60);
    let m3Sum = 0;
    let elapsedMinutes = 0;
    let lastEndMin = Math.round(startMin);

    for (let i = 0; i < shifts.length; i += 1) {
      const sh = shifts[i];
      const m3 = i === shifts.length - 1 ? Math.max(0, day.m3 - m3Sum) : day.m3 * sh.share;
      m3Sum += m3;

      let hours = null;
      let start = null;
      let end = null;
      let instants = {};
      if (flow !== null) {
        // The average is for the whole rotation. Emitters in only this zone are open.
        const zoneFlow = emitterOnly ? flow * shifts.length * sh.share : flow;
        hours = m3 / zoneFlow;
        const from = startMs + Math.round(elapsedMinutes * 60000);
        start = formatMinute(day.date, lastEndMin);
        elapsedMinutes += hours * 60;
        lastEndMin = Math.round(startMin + elapsedMinutes);
        end = formatMinute(day.date, lastEndMin);
        const to = Math.max(from + (hours > 0 ? 1 : 0), startMs + Math.round(elapsedMinutes * 60000));
        instants = { startMs: from, endMs: to };
        if (precise) {
          start = preciseTime(from);
          end = preciseTime(to);
        }
      }

      runs.push({
        ...instants,
        shiftId: sh.id,
        name: sh.name,
        start,
        end,
        hours,
        m3,
      });
    }

    if (flow !== null) {
      previousDate = day.date;
      previousEndMin = startMin + elapsedMinutes;
    }
    result[index] = {
      date: day.date,
      runs,
      endsNextDay: flow !== null && lastEndMin >= 1440,
      overrun: flow !== null && startMin + elapsedMinutes > preferredMin + 1440 + 1e-8,
    };
  }
  return result;
}
