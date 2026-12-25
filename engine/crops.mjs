import { diffDays } from './dates.mjs';

function freezeCrop(crop) {
  const copy = {
    ...crop,
    stopDaysBeforeEnd: crop.stopDaysBeforeEnd ?? 0,
    stageDays: Object.freeze([...crop.stageDays]),
    kc: Object.freeze([...crop.kc]),
    mulchKc: Object.freeze([...(crop.mulchKc ?? [0.80, 0.80, 0.80])]),
  };
  if (crop.fcTrigger) {
    copy.fcTrigger = Object.freeze([...crop.fcTrigger]);
  }
  return Object.freeze(copy);
}

/**
 * Cotton season length by variety group, from sowing: ini, dev, mid, late.
 * Mid season ends when the first bolls open. Variety passports count from emergence to 50% open bolls
 * (early 108-115 days, C-6524 about 119); about 10 days to emergence and 20 days of ripening are added.
 * 'late' is the FAO-56 table length, which no common Uzbek variety needs.
 */
export const COTTON_MATURITY = Object.freeze({
  early: Object.freeze({ nameUz: 'Tezpishar', stageDays: Object.freeze([28, 47, 36, 31]) }),
  mid: Object.freeze({ nameUz: 'O\u2018rtapishar', stageDays: Object.freeze([29, 50, 38, 33]) }),
  late: Object.freeze({ nameUz: 'Kechpishar', stageDays: Object.freeze([35, 60, 45, 40]) }),
});

export const CROPS = Object.freeze({
  cotton: freezeCrop({
    id: 'cotton',
    nameUz: 'G\u2018o\u2018za',
    perennial: false,
    stageDays: [35, 60, 45, 40],
    kc: [0.25, 1.15, 0.55],
    // Plastic film only stops evaporation from the soil. Once cotton shades the row there is little left to save:
    // AquaCrop 7.3, Andijan 2022-2026, 80% cover, gives ET ratios of 1.00 in mid season and 0.96 at the end.
    // The early figure stays at the FAO-56 mean because the drip Kc is already low then.
    mulchKc: [0.80, 0.98, 0.95],
    p: 0.65,
    rootMinM: 0.3,
    rootMaxM: 0.8,
    wettedPct: 0.60,
    eceThreshold: 7.7,
    defaultStart: '04-15',
    fcTrigger: [0.70, 0.70, 0.65],
    stopDaysBeforeEnd: 25,
  }),
  tomato: freezeCrop({
    id: 'tomato',
    nameUz: 'Pomidor',
    perennial: false,
    stageDays: [30, 40, 45, 30],
    kc: [0.60, 1.15, 0.80],
    p: 0.40,
    rootMinM: 0.25,
    rootMaxM: 0.7,
    wettedPct: 0.60,
    eceThreshold: 2.5,
    defaultStart: '04-15',
  }),
  cucumber: freezeCrop({
    id: 'cucumber',
    nameUz: 'Bodring',
    perennial: false,
    stageDays: [20, 30, 40, 15],
    kc: [0.60, 1.00, 0.75],
    p: 0.50,
    rootMinM: 0.2,
    rootMaxM: 0.7,
    wettedPct: 0.60,
    eceThreshold: 2.5,
    defaultStart: '04-20',
  }),
  pepper: freezeCrop({
    id: 'pepper',
    nameUz: 'Bulg\u2018or qalampiri',
    perennial: false,
    stageDays: [30, 35, 40, 20],
    kc: [0.60, 1.05, 0.90],
    p: 0.30,
    rootMinM: 0.25,
    rootMaxM: 0.5,
    wettedPct: 0.60,
    eceThreshold: 1.7,
    defaultStart: '04-25',
  }),
  potato: freezeCrop({
    id: 'potato',
    nameUz: 'Kartoshka',
    perennial: false,
    stageDays: [25, 30, 45, 30],
    kc: [0.50, 1.15, 0.75],
    p: 0.35,
    rootMinM: 0.2,
    rootMaxM: 0.5,
    wettedPct: 0.60,
    eceThreshold: 1.7,
    defaultStart: '03-10',
  }),
  onion: freezeCrop({
    id: 'onion',
    nameUz: 'Piyoz',
    perennial: false,
    stageDays: [15, 25, 70, 40],
    kc: [0.70, 1.05, 0.75],
    p: 0.30,
    rootMinM: 0.15,
    rootMaxM: 0.4,
    wettedPct: 0.80,
    eceThreshold: 1.2,
    defaultStart: '03-10',
  }),
  melon: freezeCrop({
    id: 'melon',
    nameUz: 'Qovun',
    perennial: false,
    stageDays: [25, 35, 40, 20],
    kc: [0.50, 1.05, 0.75],
    p: 0.40,
    rootMinM: 0.25,
    rootMaxM: 0.8,
    wettedPct: 0.50,
    eceThreshold: null,
    defaultStart: '04-25',
  }),
  watermelon: freezeCrop({
    id: 'watermelon',
    nameUz: 'Tarvuz',
    perennial: false,
    stageDays: [20, 30, 30, 30],
    kc: [0.40, 1.00, 0.75],
    p: 0.40,
    rootMinM: 0.25,
    rootMaxM: 0.8,
    wettedPct: 0.50,
    eceThreshold: null,
    defaultStart: '04-25',
  }),
  maize: freezeCrop({
    id: 'maize',
    nameUz: 'Makkajo\u2018xori',
    perennial: false,
    stageDays: [20, 35, 40, 30],
    kc: [0.30, 1.20, 0.60],
    p: 0.55,
    rootMinM: 0.3,
    rootMaxM: 0.8,
    wettedPct: 0.60,
    eceThreshold: 1.7,
    defaultStart: '06-25',
  }),
  apple: freezeCrop({
    id: 'apple',
    nameUz: 'Olma',
    perennial: true,
    stageDays: [20, 70, 90, 30],
    kc: [0.45, 0.95, 0.70],
    p: 0.50,
    rootMinM: 1,
    rootMaxM: 1,
    wettedPct: 0.40,
    eceThreshold: null,
    defaultStart: '03-25',
  }),
  stonefruit: freezeCrop({
    id: 'stonefruit',
    nameUz: 'Shaftoli, o\u2018rik',
    perennial: true,
    stageDays: [20, 70, 90, 30],
    kc: [0.45, 0.90, 0.65],
    p: 0.50,
    rootMinM: 1,
    rootMaxM: 1,
    wettedPct: 0.40,
    eceThreshold: 1.7,
    defaultStart: '03-15',
  }),
  grape: freezeCrop({
    id: 'grape',
    nameUz: 'Uzum',
    perennial: true,
    stageDays: [20, 50, 75, 60],
    kc: [0.30, 0.85, 0.45],
    p: 0.35,
    rootMinM: 1,
    rootMaxM: 1,
    wettedPct: 0.40,
    eceThreshold: 1.5,
    defaultStart: '04-05',
  }),
});

function resolveCrop(crop) {
  const c = typeof crop === 'string' ? CROPS[crop] : crop;
  if (!c || typeof c !== 'object') {
    throw new RangeError('Missing or invalid crop');
  }
  if (
    !Array.isArray(c.stageDays) ||
    c.stageDays.length !== 4 ||
    c.stageDays.some((d) => typeof d !== 'number' || !Number.isFinite(d) || d < 0)
  ) {
    throw new RangeError('Invalid crop stageDays');
  }
  const totalDays = c.stageDays.reduce((a, b) => a + b, 0);
  if (totalDays <= 0) {
    throw new RangeError('Crop stageDays sum must be positive');
  }
  if (
    !Array.isArray(c.kc) ||
    c.kc.length !== 3 ||
    c.kc.some((k) => typeof k !== 'number' || !Number.isFinite(k) || k < 0)
  ) {
    throw new RangeError('Invalid crop kc');
  }
  if (
    typeof c.rootMinM !== 'number' ||
    !Number.isFinite(c.rootMinM) ||
    c.rootMinM <= 0 ||
    typeof c.rootMaxM !== 'number' ||
    !Number.isFinite(c.rootMaxM) ||
    c.rootMaxM < c.rootMinM
  ) {
    throw new RangeError('Invalid crop root depth');
  }
  if (
    c.stopDaysBeforeEnd !== undefined &&
    c.stopDaysBeforeEnd !== null &&
    (typeof c.stopDaysBeforeEnd !== 'number' ||
      !Number.isFinite(c.stopDaysBeforeEnd) ||
      c.stopDaysBeforeEnd < 0)
  ) {
    throw new RangeError('Invalid crop stopDaysBeforeEnd');
  }
  return c;
}

/**
 * Compute crop phenological state, Kc, and root depth on `date`.
 * Uses FAO-56 Eq. 66 with 1-based day count for linear Kc transitions.
 * @param {object|string} crop
 * @param {string} startDate
 * @param {string} date
 * @returns {{ status: 'before'|'active'|'ended', dayIndex: number, stage: 'ini'|'dev'|'mid'|'late'|null, kc: number, rootM: number }}
 */
export function cropState(crop, startDate, date) {
  const c = resolveCrop(crop);
  const dayIndex = diffDays(startDate, date);
  const [lIni, lDev, lMid, lLate] = c.stageDays;
  const [kcIni, kcMid, kcEnd] = c.kc;
  const total = lIni + lDev + lMid + lLate;

  if (dayIndex < 0) {
    return {
      status: 'before',
      dayIndex,
      stage: null,
      kc: 0,
      rootM: c.perennial ? c.rootMaxM : c.rootMinM,
    };
  }
  if (dayIndex >= total) {
    return {
      status: 'ended',
      dayIndex,
      stage: null,
      kc: 0,
      rootM: c.rootMaxM,
    };
  }

  const day1 = dayIndex + 1;
  const devEnd = lIni + lDev;
  const midEnd = devEnd + lMid;

  let stage;
  let kc;
  if (dayIndex < lIni) {
    stage = 'ini';
    kc = kcIni;
  } else if (dayIndex < devEnd) {
    stage = 'dev';
    kc = lDev > 0 ? kcIni + ((day1 - lIni) / lDev) * (kcMid - kcIni) : kcMid;
  } else if (dayIndex < midEnd) {
    stage = 'mid';
    kc = kcMid;
  } else {
    stage = 'late';
    kc = lLate > 0 ? kcMid + ((day1 - midEnd) / lLate) * (kcEnd - kcMid) : kcEnd;
  }

  let rootM;
  if (c.perennial || devEnd <= 0 || dayIndex >= devEnd) {
    rootM = c.rootMaxM;
  } else {
    rootM = c.rootMinM + (dayIndex / devEnd) * (c.rootMaxM - c.rootMinM);
  }

  return {
    status: 'active',
    dayIndex,
    stage,
    kc,
    rootM,
  };
}
