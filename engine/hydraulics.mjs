/**
 * Compute system flow rate (m3/h) from field.flowM3h or emitter geometry.
 * Returns null if neither is provided.
 * @param {object} field
 * @returns {number|null}
 */
export function systemFlowM3h(field) {
  if (!field || typeof field !== 'object') {
    throw new RangeError('Missing or invalid field');
  }
  if (field.areaHa !== undefined && field.areaHa !== null) {
    if (typeof field.areaHa !== 'number' || !Number.isFinite(field.areaHa) || field.areaHa <= 0) {
      throw new RangeError('Field areaHa must be > 0');
    }
  }
  if (field.shifts !== null && field.shifts !== undefined) {
    if (!Array.isArray(field.shifts) || field.shifts.length > 24) {
      throw new RangeError('Field shifts must be an array of at most 24 shifts');
    }
    for (const sh of field.shifts) {
      if (!sh || typeof sh !== 'object') {
        throw new RangeError('Invalid shift entry');
      }
    }
  }
  if (field.flowM3h !== null && field.flowM3h !== undefined) {
    if (typeof field.flowM3h !== 'number' || !Number.isFinite(field.flowM3h) || field.flowM3h < 0) {
      throw new RangeError('Field flowM3h must be >= 0');
    }
    return field.flowM3h;
  }
  if (field.emitter && typeof field.emitter === 'object') {
    const { lph, rowSpacingM, emitterSpacingM } = field.emitter;
    if (typeof field.areaHa !== 'number' || !Number.isFinite(field.areaHa) || field.areaHa <= 0) {
      throw new RangeError('Field areaHa must be > 0 for emitter flow');
    }
    if (typeof lph !== 'number' || !Number.isFinite(lph) || lph < 0) {
      throw new RangeError('Emitter lph must be >= 0');
    }
    if (typeof rowSpacingM !== 'number' || !Number.isFinite(rowSpacingM) || rowSpacingM <= 0) {
      throw new RangeError('Emitter rowSpacingM must be > 0');
    }
    if (
      typeof emitterSpacingM !== 'number' ||
      !Number.isFinite(emitterSpacingM) ||
      emitterSpacingM <= 0
    ) {
      throw new RangeError('Emitter emitterSpacingM must be > 0');
    }
    const fullFlow = (10000 / (rowSpacingM * emitterSpacingM)) * (lph / 1000) * field.areaHa;
    const shiftCount = Array.isArray(field.shifts) ? field.shifts.length : 0;
    return shiftCount >= 2 ? fullFlow / shiftCount : fullFlow;
  }
  return null;
}

/**
 * Compute mean emitter flow (L/h) and distribution uniformity (DUlq)
 * from catch-can / bucket test samples [{ ml, seconds }].
 * @param {Array<{ ml: number, seconds: number }>} samples
 * @returns {{ lph: number, uniformity: number }}
 */
export function bucketTest(samples) {
  if (!Array.isArray(samples) || samples.length === 0) {
    throw new RangeError('bucketTest requires a non-empty array of samples');
  }
  const rates = [];
  let sum = 0;
  for (const s of samples) {
    if (!s || typeof s !== 'object') {
      throw new RangeError('Invalid bucketTest sample');
    }
    if (typeof s.ml !== 'number' || !Number.isFinite(s.ml) || s.ml < 0) {
      throw new RangeError('Sample ml must be >= 0');
    }
    if (typeof s.seconds !== 'number' || !Number.isFinite(s.seconds) || s.seconds <= 0) {
      throw new RangeError('Sample seconds must be > 0');
    }
    const lph = (s.ml * 3.6) / s.seconds;
    rates.push(lph);
    sum += lph;
  }
  const meanLph = sum / rates.length;
  if (meanLph === 0) {
    return { lph: 0, uniformity: 0 };
  }
  const sorted = [...rates].sort((a, b) => a - b);
  const qCount = Math.max(1, Math.floor(sorted.length / 4));
  let lowSum = 0;
  for (let i = 0; i < qCount; i += 1) {
    lowSum += sorted[i];
  }
  const lowMean = lowSum / qCount;
  return {
    lph: meanLph,
    uniformity: lowMean / meanLph,
  };
}

/**
 * Leaching requirement (FAO-29 Eq. 9), clamped to [0, 0.25].
 * Returns 0 if either argument is null/undefined.
 * @param {number|null|undefined} ecw
 * @param {number|null|undefined} eceThreshold
 * @returns {number}
 */
export function leachingRequirement(ecw, eceThreshold) {
  if (
    ecw === null ||
    ecw === undefined ||
    eceThreshold === null ||
    eceThreshold === undefined
  ) {
    return 0;
  }
  if (typeof ecw !== 'number' || !Number.isFinite(ecw) || ecw < 0) {
    throw new RangeError('Invalid ecw');
  }
  if (typeof eceThreshold !== 'number' || !Number.isFinite(eceThreshold) || eceThreshold <= 0) {
    throw new RangeError('Invalid eceThreshold');
  }
  if (ecw === 0) {
    return 0;
  }
  if (5 * eceThreshold <= ecw) {
    return 0.25;
  }
  const lr = ecw / (5 * eceThreshold - ecw);
  return Math.min(0.25, Math.max(0, lr));
}

/**
 * Convert lost volume (m3) minus rain (m3) into net, gross, and irrigation hours.
 * @param {{ lostM3: number, rainM3?: number, eu?: number, lr?: number, flowM3h?: number|null }} params
 * @returns {{ netM3: number, grossM3: number, hours: number|null }}
 */
export function compensate(params) {
  if (!params || typeof params !== 'object') {
    throw new RangeError('Invalid compensate arguments');
  }
  const {
    lostM3,
    rainM3 = 0,
    eu = 0.9,
    lr = 0,
    flowM3h = null,
  } = params;

  if (typeof lostM3 !== 'number' || !Number.isFinite(lostM3) || lostM3 < 0) {
    throw new RangeError('lostM3 must be >= 0');
  }
  if (typeof rainM3 !== 'number' || !Number.isFinite(rainM3) || rainM3 < 0) {
    throw new RangeError('rainM3 must be >= 0');
  }
  if (typeof eu !== 'number' || !Number.isFinite(eu) || eu <= 0 || eu > 1) {
    throw new RangeError('eu must be in (0, 1]');
  }
  if (typeof lr !== 'number' || !Number.isFinite(lr) || lr < 0 || lr >= 1) {
    throw new RangeError('lr must be in [0, 1)');
  }
  if (flowM3h !== null && flowM3h !== undefined) {
    if (typeof flowM3h !== 'number' || !Number.isFinite(flowM3h) || flowM3h < 0) {
      throw new RangeError('flowM3h must be >= 0');
    }
  }

  const netM3 = Math.max(0, lostM3 - rainM3);
  const grossM3 = netM3 / eu / (1 - lr);
  const hours = flowM3h !== null && flowM3h !== undefined && flowM3h > 0
    ? grossM3 / flowM3h
    : null;

  return { netM3, grossM3, hours };
}

/**
 * Format hours into Uzbek duration string to the minute, with seconds for brief runs.
 * Never outputs "60 daqiqa".
 * @param {number} h
 * @returns {string}
 */
export function hoursText(h) {
  if (typeof h !== 'number' || !Number.isFinite(h) || h < 0) {
    throw new RangeError('hours must be a finite number >= 0');
  }
  if (h > 0 && h < 5/60) {
    const seconds = Math.max(1, Math.round(h*3600));
    return [seconds >= 60 && Math.floor(seconds/60)+' daqiqa', seconds%60 && seconds%60+' soniya'].filter(Boolean).join(' ');
  }
  const totalMinutes = Math.round(h * 60);
  if (totalMinutes === 0) {
    return '0 daqiqa';
  }
  const hrs = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hrs > 0 && mins > 0) {
    return `${hrs} soat ${mins} daqiqa`;
  }
  if (hrs > 0) {
    return `${hrs} soat`;
  }
  return `${mins} daqiqa`;
}
