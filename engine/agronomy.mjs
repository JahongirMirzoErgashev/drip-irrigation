import { addDays, diffDays } from './dates.mjs';
import { CROPS } from './crops.mjs';

export const SOURCES = Object.freeze({
  F: 'Farg\u2018ona tuman hokimligi rasmiy tavsiyasi, 2026 (gov.uz/ru/fargonatuman/news/view/164965)',
  T: '"O\u2018g\u2018it qo\u2018llash tizimi" darsligi, 39- va 40-jadval (Umarov, Toshxo\u2018jayev, Umarova, 1989) va ekinlar bo\u2018limi',
  O: 'Oklahoma State PSS-3002',
  M: 'Drip Irrigation loyiha tavsiyasi (umumiy amaliyot, manba bilan tasdiqlanmagan)',
});

const WATER_CODE_SRC = 'Suv kodeksi 33-modda';

const P_CLASS_FACTORS = Object.freeze([1.5, 1.25, 1, 0.75, 0.5]);
const K_CLASS_FACTORS = Object.freeze([1.5, 1.25, 1, 0.7, 0.4]);

const VALID_LEVELS = new Set(['low', 'mid', 'high']);
const VALID_SALINITIES = new Set(['none', 'light', 'medium', 'strong']);
const VALID_WATER_SOURCES = new Set(['canal', 'well', 'pond']);
const VALID_STAGES = new Set(['ini', 'dev', 'mid', 'late']);

const SULFATE_CROPS = new Set([
  'grape',
  'potato',
  'tomato',
  'cucumber',
  'pepper',
  'onion',
]);

const PRODUCT_N_NAME = 'Ammiakli selitra';
const PRODUCT_N_CONTENT = 0.344;
const PRODUCT_P_NAME = 'Ammofos';
const PRODUCT_P_CONTENT = 0.46;
const PRODUCT_P_N_CONTENT = 0.11;
const PRODUCT_K_CHLORIDE_NAME = 'Kaliy xlorid';
const PRODUCT_K_CHLORIDE_CONTENT = 0.60;
const PRODUCT_K_SULFATE_NAME = 'Kaliy sulfat';
const PRODUCT_K_SULFATE_CONTENT = 0.50;
const MIN_N_PRODUCT_KG_HA = 10;
// The largest single drip dose in source F is 100 kg/ha of product; larger items are divided.
const MAX_DRIP_DOSE_KG_HA = 100;
// An item stays "due" for a week after its date, so nitrogen is stopped only after that week.
const DUE_DAYS_AFTER = 7;

function freezeRate(r) {
  return Object.freeze({ ...r });
}

function freezeFertEntry(entry) {
  const copy = {
    levels: Object.freeze({
      low: freezeRate(entry.levels.low),
      mid: freezeRate(entry.levels.mid),
      high: freezeRate(entry.levels.high),
    }),
    young: entry.young ? freezeRate(entry.young) : null,
    src: entry.src,
    lowConfidence: Boolean(entry.lowConfidence),
  };
  return Object.freeze(copy);
}

function oneLevel(n, p, k, yieldC = null) {
  const rate = { yieldC, n, p, k };
  return { low: rate, mid: rate, high: rate };
}

function threeLevels(yields, ns, ps, ks) {
  return {
    low: { yieldC: yields[0], n: ns[0], p: ps[0], k: ks[0] },
    mid: { yieldC: yields[1], n: ns[1], p: ps[1], k: ks[1] },
    high: { yieldC: yields[2], n: ns[2], p: ps[2], k: ks[2] },
  };
}

export const FERT = Object.freeze({
  cotton: freezeFertEntry({
    levels: oneLevel(172, 120, 86),
    young: null,
    src: 'F',
    lowConfidence: false,
  }),
  tomato: freezeFertEntry({
    levels: threeLevels([300, 400, 500], [150, 200, 250], [120, 150, 190], [75, 100, 120]),
    young: null,
    src: 'T',
    lowConfidence: false,
  }),
  cucumber: freezeFertEntry({
    levels: threeLevels([150, 200, 250], [150, 200, 250], [110, 150, 190], [50, 70, 75]),
    young: null,
    src: 'T',
    lowConfidence: false,
  }),
  onion: freezeFertEntry({
    levels: threeLevels([200, 250, 300], [200, 250, 300], [150, 180, 220], [60, 70, 75]),
    young: null,
    src: 'T',
    lowConfidence: false,
  }),
  melon: freezeFertEntry({
    levels: threeLevels([200, 250, 300], [60, 80, 100], [100, 120, 150], [40, 50, 60]),
    young: null,
    src: 'T',
    lowConfidence: false,
  }),
  watermelon: freezeFertEntry({
    levels: threeLevels([200, 250, 300], [60, 80, 100], [100, 120, 150], [40, 50, 60]),
    young: null,
    src: 'T',
    lowConfidence: false,
  }),
  potato: freezeFertEntry({
    levels: threeLevels([150, 175, 200], [120, 150, 175], [90, 120, 130], [45, 70, 75]),
    young: null,
    src: 'T',
    lowConfidence: false,
  }),
  pepper: freezeFertEntry({
    levels: threeLevels([100, 150, 200], [120, 150, 180], [80, 100, 120], [50, 50, 60]),
    young: null,
    src: 'T',
    lowConfidence: true,
  }),
  maize: freezeFertEntry({
    levels: oneLevel(145, 110, 70),
    young: null,
    src: 'T',
    lowConfidence: false,
  }),
  apple: freezeFertEntry({
    levels: oneLevel(120, 85, 60, 150),
    young: { yieldC: null, n: 60, p: 45, k: 30 },
    src: 'T',
    lowConfidence: false,
  }),
  stonefruit: freezeFertEntry({
    levels: oneLevel(120, 85, 60),
    young: { yieldC: null, n: 60, p: 45, k: 30 },
    src: 'T',
    lowConfidence: true,
  }),
  grape: freezeFertEntry({
    levels: oneLevel(100, 90, 30),
    young: { yieldC: null, n: 50, p: 45, k: 30 },
    src: 'T',
    lowConfidence: false,
  }),
});

function assertCropId(cropId) {
  if (typeof cropId !== 'string' || !Object.hasOwn(CROPS, cropId) || !Object.hasOwn(FERT, cropId)) {
    throw new RangeError('Unknown cropId');
  }
  return CROPS[cropId];
}

function assertDate(d, label = 'date') {
  if (typeof d !== 'string') {
    throw new RangeError(`Invalid ${label}`);
  }
  diffDays(d, d);
  return d;
}

function assertSoilClass(val, label) {
  if (val === null || val === undefined) {
    return null;
  }
  if (typeof val !== 'number' || !Number.isInteger(val) || val < 1 || val > 5) {
    throw new RangeError(`Invalid ${label}: expected integer 1..5 or null`);
  }
  return val;
}

function assertSalinity(salinity) {
  if (salinity === null || salinity === undefined) {
    return null;
  }
  if (typeof salinity !== 'string' || !VALID_SALINITIES.has(salinity)) {
    throw new RangeError('Invalid salinity');
  }
  return salinity;
}

function assertWaterSource(waterSource) {
  if (waterSource === null || waterSource === undefined) {
    return null;
  }
  if (typeof waterSource !== 'string' || !VALID_WATER_SOURCES.has(waterSource)) {
    throw new RangeError('Invalid waterSource');
  }
  return waterSource;
}

function resolveStarts(crop, startDate, starts) {
  let ini = null;
  if (startDate !== null && startDate !== undefined) {
    ini = assertDate(startDate, 'startDate');
  }
  if (starts !== null && starts !== undefined) {
    if (typeof starts !== 'object') {
      throw new RangeError('Invalid starts');
    }
    if (starts.ini !== null && starts.ini !== undefined) {
      const sIni = assertDate(starts.ini, 'starts.ini');
      if (ini === null) {
        ini = sIni;
      }
    }
  }
  if (ini === null) {
    throw new RangeError('Missing startDate or starts.ini');
  }
  const [lIni, lDev, lMid, lLate] = crop.stageDays;
  const dev = starts?.dev != null ? assertDate(starts.dev, 'starts.dev') : addDays(ini, lIni);
  const mid = starts?.mid != null ? assertDate(starts.mid, 'starts.mid') : addDays(dev, lDev);
  const late = starts?.late != null ? assertDate(starts.late, 'starts.late') : addDays(mid, lMid);
  const end = starts?.end != null ? assertDate(starts.end, 'starts.end') : addDays(late, lLate);
  return { ini, dev, mid, late, end };
}

function getMilestone(milestones, code) {
  if (!milestones) {
    return null;
  }
  if (Array.isArray(milestones)) {
    const found = milestones.find((m) => m && m.code === code);
    if (!found) {
      return null;
    }
    const from = found.from != null ? assertDate(found.from, `milestone.${code}.from`) : null;
    const to = found.to != null ? assertDate(found.to, `milestone.${code}.to`) : null;
    return { from, to };
  }
  if (typeof milestones === 'object') {
    const entry = milestones[code];
    if (!entry) {
      return null;
    }
    if (typeof entry === 'string') {
      return { from: assertDate(entry, `milestone.${code}`), to: null };
    }
    if (typeof entry === 'object') {
      const from = entry.from != null ? assertDate(entry.from, `milestone.${code}.from`) : null;
      const to = entry.to != null ? assertDate(entry.to, `milestone.${code}.to`) : null;
      return { from, to };
    }
  }
  throw new RangeError('Invalid milestones');
}

function maxDate(a, b) {
  return diffDays(a, b) > 0 ? b : a;
}

function minDate(a, b) {
  return diffDays(a, b) < 0 ? b : a;
}

function yearOf(date) {
  return Number(date.slice(0, 4));
}

function roundFieldKg(kg, areaHa) {
  if (areaHa < 0.1) {
    return Math.round(kg * 10) / 10;
  }
  return Math.round(kg);
}

function computeStatus(date, until, today) {
  const fromDiff = diffDays(date, today);
  if (until != null) {
    const endDiff = diffDays(until, today);
    if (endDiff > 0) {
      return 'past';
    }
    if (fromDiff >= -3) {
      return 'due';
    }
    return 'future';
  }
  if (fromDiff > 7) {
    return 'past';
  }
  if (fromDiff >= -3) {
    return 'due';
  }
  return 'future';
}

function sortAndMarkNext(items, today) {
  const indexed = items.map((item, idx) => ({ item, idx }));
  indexed.sort((a, b) => {
    const cmp = diffDays(b.item.date, a.item.date);
    return cmp !== 0 ? cmp : a.idx - b.idx;
  });
  let markedNext = false;
  return indexed.map(({ item }) => {
    let status = computeStatus(item.date, item.until ?? null, today);
    if (status === 'future' && !markedNext) {
      status = 'next';
      markedNext = true;
    }
    return { ...item, status };
  });
}

function nextRepeatingDate(firstDate, lastDate, stepDays, today) {
  if (diffDays(firstDate, lastDate) <= 0) {
    return firstDate;
  }
  if (diffDays(firstDate, today) <= 0) {
    return firstDate;
  }
  const span = diffDays(firstDate, lastDate);
  const maxK = Math.floor(span / stepDays);
  if (diffDays(lastDate, today) > 0) {
    return addDays(firstDate, maxK * stepDays);
  }
  const k = Math.ceil(diffDays(firstDate, today) / stepDays);
  const clampedK = k > maxK ? maxK : k;
  return addDays(firstDate, clampedK * stepDays);
}

function cottonFallbackMilestoneDate(starts, code) {
  const devDays = Math.max(0, diffDays(starts.dev, starts.mid));
  if (code === 'square') {
    return addDays(starts.dev, Math.round(0.35 * devDays));
  }
  if (code === 'flower') {
    return addDays(starts.dev, Math.round(0.78 * devDays));
  }
  if (code === 'boll_open') {
    return starts.late;
  }
  if (code === 'ready') {
    const lateDays = Math.max(0, diffDays(starts.late, starts.end));
    return addDays(starts.late, Math.round(0.5 * lateDays));
  }
  return starts.ini;
}

function cottonMilestone(milestones, starts, code) {
  return getMilestone(milestones, code) ?? { from: cottonFallbackMilestoneDate(starts, code), to: null };
}

function buildCottonFertSpecs(starts, milestones) {
  const em = getMilestone(milestones, 'emergence');
  const sq = cottonMilestone(milestones, starts, 'square').from;
  const fl = cottonMilestone(milestones, starts, 'flower').from;

  const baseN1 = addDays(starts.ini, 25);
  const n1Date = em === null ? baseN1 : em.from && maxDate(baseN1, addDays(em.from, 14));

  return [
    {
      id: 'cotton_basal',
      date: addDays(starts.ini, -7),
      titleUz: 'Ekishdan oldin fosfor va kaliy solish',
      whenUz: 'Ekishdan oldin yerni tayyorlashda',
      method: 'soil',
      pShare: 1,
      kShare: 1,
      nShare: 0,
      fixedNProductKgHa: 0,
      src: 'F',
    },
    {
      id: 'cotton_n1',
      date: n1Date,
      titleUz: '1-azotli oziqlantirish',
      whenUz: '3\u20134 chinbarg chiqqanda',
      method: 'fertigation',
      pShare: 0,
      kShare: 0,
      nShare: 0,
      fixedNProductKgHa: 50,
      src: 'F',
    },
    {
      id: 'cotton_n2',
      date: sq,
      titleUz: '2-azotli oziqlantirish',
      whenUz: 'Shonalash boshlanganda',
      method: 'fertigation',
      pShare: 0,
      kShare: 0,
      nShare: 0,
      fixedNProductKgHa: 75,
      src: 'F',
    },
    {
      id: 'cotton_n3',
      date: sq && addDays(sq, 12),
      titleUz: '3-azotli oziqlantirish',
      whenUz: 'Shonalash davrida (12 kundan so\u2018ng)',
      method: 'fertigation',
      pShare: 0,
      kShare: 0,
      nShare: 0,
      fixedNProductKgHa: 75,
      src: 'F',
    },
    {
      id: 'cotton_n4',
      date: fl,
      titleUz: '4-azotli oziqlantirish',
      whenUz: 'Gullash boshlanganda',
      method: 'fertigation',
      pShare: 0,
      kShare: 0,
      nShare: 0,
      fixedNProductKgHa: 100,
      src: 'F',
    },
    {
      id: 'cotton_n5',
      date: fl && addDays(fl, 10),
      titleUz: '5-azotli oziqlantirish',
      whenUz: 'Gullash boshlangandan 10 kun o\u2018tgach',
      method: 'fertigation',
      pShare: 0,
      kShare: 0,
      nShare: 0,
      fixedNProductKgHa: 100,
      src: 'F',
    },
    {
      id: 'cotton_n6',
      date: fl && addDays(fl, 20),
      titleUz: '6-azotli oziqlantirish (oxirgi)',
      whenUz: 'Gullash boshlangandan 20 kun o\u2018tgach',
      method: 'fertigation',
      pShare: 0,
      kShare: 0,
      nShare: 0,
      fixedNProductKgHa: 100,
      src: 'F',
    },
  ].filter((spec) => spec.date !== null);
}

function buildCropFertSpecs(cropId, starts, milestones) {
  if (cropId === 'cotton') {
    return buildCottonFertSpecs(starts, milestones);
  }
  if (cropId === 'tomato' || cropId === 'pepper') {
    const src = cropId === 'pepper' ? 'M' : 'T';
    return [
      {
        id: `${cropId}_tillage`,
        date: addDays(starts.ini, -15),
        titleUz: 'Asosiy shudgor ostiga o\u2018g\u2018it solish',
        whenUz: 'Yerni asosiy haydashda',
        method: 'soil',
        pShare: 0.70,
        kShare: 0.50,
        nShare: 0,
        src,
      },
      {
        id: `${cropId}_pretransplant`,
        date: addDays(starts.ini, -3),
        titleUz: 'Ko\u2018chat o\u2018tqazishdan oldin o\u2018g\u2018itlash',
        whenUz: 'Ko\u2018chat o\u2018tqazishdan oldin',
        method: 'soil',
        pShare: 0.30,
        kShare: 0,
        nShare: 0.10,
        src,
      },
      {
        id: `${cropId}_n1`,
        date: addDays(starts.ini, 14),
        titleUz: '1-oziqlantirish',
        whenUz: 'Ko\u2018chat o\u2018tqazilgandan 2 hafta o\u2018tib',
        method: 'fertigation',
        pShare: 0,
        kShare: 0,
        nShare: 0.45,
        src,
      },
      {
        id: `${cropId}_mid`,
        date: starts.mid,
        titleUz: 'Gullash va meva tugishda oziqlantirish',
        whenUz: 'Gullash va meva tugish boshlanganda',
        method: 'fertigation',
        pShare: 0,
        kShare: 0.50,
        nShare: 0.45,
        src,
      },
    ];
  }
  if (cropId === 'cucumber') {
    return [
      {
        id: 'cucumber_tillage',
        date: addDays(starts.ini, -15),
        titleUz: 'Asosiy shudgor ostiga o\u2018g\u2018it solish',
        whenUz: 'Yerni asosiy haydashda',
        method: 'soil',
        pShare: 0.70,
        kShare: 1.0,
        nShare: 0,
        src: 'T',
      },
      {
        id: 'cucumber_sowing',
        date: starts.ini,
        titleUz: 'Ekish bilan birga o\u2018g\u2018itlash',
        whenUz: 'Urug\u2018 ekish vaqtida',
        method: 'soil',
        pShare: 0.30,
        kShare: 0,
        nShare: 0.10,
        src: 'T',
      },
      {
        id: 'cucumber_n1',
        date: addDays(starts.ini, 15),
        titleUz: '1-oziqlantirish',
        whenUz: '2\u20133 chinbarg chiqqanda',
        method: 'fertigation',
        pShare: 0,
        kShare: 0,
        nShare: 0.30,
        src: 'T',
      },
      {
        id: 'cucumber_dev',
        date: starts.dev,
        titleUz: '2-oziqlantirish',
        whenUz: 'Palak yozish va shoxlash boshlanganda',
        method: 'fertigation',
        pShare: 0,
        kShare: 0,
        nShare: 0.30,
        src: 'T',
      },
      {
        id: 'cucumber_mid',
        date: addDays(starts.mid, 15),
        titleUz: '3-oziqlantirish',
        whenUz: 'Hosil tugish davrida',
        method: 'fertigation',
        pShare: 0,
        kShare: 0,
        nShare: 0.30,
        src: 'T',
      },
    ];
  }
  if (cropId === 'onion') {
    return [
      {
        id: 'onion_tillage',
        date: addDays(starts.ini, -15),
        titleUz: 'Asosiy shudgor ostiga o\u2018g\u2018it solish',
        whenUz: 'Yerni asosiy haydashda',
        method: 'soil',
        pShare: 0.75,
        kShare: 1.0,
        nShare: 0,
        src: 'T',
      },
      {
        id: 'onion_presowing',
        date: addDays(starts.ini, -3),
        titleUz: 'Ekishdan oldin fosfor solish',
        whenUz: 'Ekishdan oldin tuproqni tayyorlashda',
        method: 'soil',
        pShare: 0.25,
        kShare: 0,
        nShare: 0,
        src: 'T',
      },
      {
        id: 'onion_n1',
        date: addDays(starts.ini, 20),
        titleUz: '1-azotli oziqlantirish',
        whenUz: 'Ekishdan 20 kun o\u2018tib',
        method: 'fertigation',
        pShare: 0,
        kShare: 0,
        nShare: 0.50,
        src: 'T',
      },
      {
        id: 'onion_mid',
        date: starts.mid,
        titleUz: '2-azotli oziqlantirish',
        whenUz: 'Piyoz boshi o\u2018sishi boshlanganda',
        method: 'fertigation',
        pShare: 0,
        kShare: 0,
        nShare: 0.50,
        src: 'T',
      },
    ];
  }
  if (cropId === 'potato') {
    return [
      {
        id: 'potato_tillage',
        date: addDays(starts.ini, -15),
        titleUz: 'Asosiy shudgor ostiga o\u2018g\u2018it solish',
        whenUz: 'Yerni asosiy haydashda',
        method: 'soil',
        pShare: 0.75,
        kShare: 1.0,
        nShare: 0,
        src: 'T',
      },
      {
        id: 'potato_planting',
        date: starts.ini,
        titleUz: 'Ekish bilan birga o\u2018g\u2018itlash',
        whenUz: 'Kartoshka ekish vaqtida',
        method: 'soil',
        pShare: 0.25,
        kShare: 0,
        nShare: 0.20,
        src: 'T',
      },
      {
        id: 'potato_emergence',
        date: addDays(starts.ini, 20),
        titleUz: '1-oziqlantirish',
        whenUz: 'Nihollar to\u2018liq unib chiqqanda',
        method: 'fertigation',
        pShare: 0,
        kShare: 0,
        nShare: 0.30,
        src: 'T',
      },
      {
        id: 'potato_mid',
        date: addDays(starts.mid, -5),
        titleUz: '2-oziqlantirish',
        whenUz: 'Gullash va tuganak o\u2018sishidan 5 kun oldin',
        method: 'fertigation',
        pShare: 0,
        kShare: 0,
        nShare: 0.50,
        src: 'T',
      },
    ];
  }
  if (cropId === 'melon' || cropId === 'watermelon') {
    return [
      {
        id: `${cropId}_tillage`,
        date: addDays(starts.ini, -15),
        titleUz: 'Asosiy shudgor ostiga o\u2018g\u2018it solish',
        whenUz: 'Yerni asosiy haydashda',
        method: 'soil',
        pShare: 0.85,
        kShare: 1.0,
        nShare: 0,
        src: 'M',
      },
      {
        id: `${cropId}_sowing`,
        date: starts.ini,
        titleUz: 'Ekish bilan birga fosfor solish',
        whenUz: 'Urug\u2018 ekish vaqtida',
        method: 'soil',
        pShare: 0.15,
        kShare: 0,
        nShare: 0,
        src: 'M',
      },
      {
        id: `${cropId}_n1`,
        date: addDays(starts.ini, 20),
        titleUz: '1-azotli oziqlantirish',
        whenUz: 'Ekishdan 20 kun o\u2018tib',
        method: 'fertigation',
        pShare: 0,
        kShare: 0,
        nShare: 0.50,
        src: 'M',
      },
      {
        id: `${cropId}_mid`,
        date: addDays(starts.mid, -5),
        titleUz: '2-azotli oziqlantirish',
        whenUz: 'Gullash va meva tugishdan 5 kun oldin',
        method: 'fertigation',
        pShare: 0,
        kShare: 0,
        nShare: 0.50,
        src: 'M',
      },
    ];
  }
  if (cropId === 'maize') {
    return [
      {
        id: 'maize_tillage',
        date: addDays(starts.ini, -15),
        titleUz: 'Asosiy shudgor ostiga o\u2018g\u2018it solish',
        whenUz: 'Yerni asosiy haydashda',
        method: 'soil',
        pShare: 0.60,
        kShare: 0.50,
        nShare: 0,
        src: 'T',
      },
      {
        id: 'maize_sowing',
        date: starts.ini,
        titleUz: 'Ekish bilan birga o\u2018g\u2018itlash',
        whenUz: 'Urug\u2018 ekish vaqtida',
        method: 'soil',
        pShare: 0.10,
        kShare: 0.10,
        nShare: 0.15,
        src: 'T',
      },
      {
        id: 'maize_leaves',
        date: addDays(starts.ini, 18),
        titleUz: '1-oziqlantirish',
        whenUz: '3\u20134 barg chiqqanda',
        method: 'fertigation',
        pShare: 0.30,
        kShare: 0.40,
        nShare: 0.45,
        src: 'T',
      },
      {
        id: 'maize_mid',
        date: addDays(starts.mid, -7),
        titleUz: '2-oziqlantirish',
        whenUz: 'Ro\u2018vak chiqarishdan 7 kun oldin',
        method: 'fertigation',
        pShare: 0,
        kShare: 0,
        nShare: 0.40,
        src: 'T',
      },
    ];
  }
  if (cropId === 'apple' || cropId === 'stonefruit') {
    const year = yearOf(starts.ini);
    const aug5 = `${String(year).padStart(4, '0')}-08-05`;
    const autumnDate = `${String(year - 1).padStart(4, '0')}-10-20`;
    return [
      {
        id: `${cropId}_autumn`,
        date: autumnDate,
        titleUz: 'Kuzgi asosiy o\u2018g\u2018itlash',
        whenUz: 'Kuzda, 20-oktabr atrofida',
        method: 'soil',
        pShare: 1.0,
        kShare: 1.0,
        nShare: 0.25,
        src: 'T',
      },
      {
        id: `${cropId}_spring`,
        date: minDate(starts.ini, aug5),
        titleUz: 'Erta bahorgi oziqlantirish',
        whenUz: 'Kurtak yozish boshida',
        method: 'fertigation',
        pShare: 0,
        kShare: 0,
        nShare: 0.45,
        src: 'T',
      },
      {
        id: `${cropId}_n2`,
        date: minDate(addDays(starts.ini, 60), aug5),
        titleUz: 'Yoz boshidagi oziqlantirish',
        whenUz: 'Mavsum boshidan 60 kun o\u2018tib',
        method: 'fertigation',
        pShare: 0,
        kShare: 0,
        nShare: 0.20,
        src: 'T',
      },
      {
        id: `${cropId}_n3`,
        date: minDate(addDays(starts.ini, 85), aug5),
        titleUz: 'Oxirgi azotli oziqlantirish',
        whenUz: 'Mavsum boshidan 85 kun o\u2018tib (5-avgustdan kechiktirmay)',
        method: 'fertigation',
        pShare: 0,
        kShare: 0,
        nShare: 0.10,
        src: 'T',
      },
    ];
  }
  // grape
  return [
    {
      id: 'grape_may',
      date: starts.dev,
      titleUz: '1-oziqlantirish',
      whenUz: 'Meva tugish boshlanganda',
      method: 'fertigation',
      pShare: 0.50,
      kShare: 0.50,
      nShare: 0.60,
      src: 'T',
    },
    {
      id: 'grape_june',
      date: addDays(starts.dev, 30),
      titleUz: '2-oziqlantirish',
      whenUz: 'Birinchisidan 30 kun o\u2018tib',
      method: 'fertigation',
      pShare: 0.50,
      kShare: 0.50,
      nShare: 0.40,
      src: 'T',
    },
  ];
}

/**
 * Compute annual active nutrient totals and dated fertilizer application items.
 * @param {{
 *   cropId: string,
 *   areaHa: number,
 *   level?: 'low'|'mid'|'high',
 *   pClass?: number|null,
 *   kClass?: number|null,
 *   young?: boolean,
 *   starts: { ini: string, dev?: string, mid?: string, late?: string, end?: string },
 *   milestones?: Array<{code:string, from:string|null, to:string|null}>|object|null,
 *   today: string,
 *   salinity?: 'none'|'light'|'medium'|'strong'|null
 * }} opts
 */
export function fertilizerPlan(opts) {
  if (!opts || typeof opts !== 'object') {
    throw new RangeError('Missing fertilizerPlan options');
  }
  const {
    cropId,
    areaHa,
    level = 'mid',
    pClass = null,
    kClass = null,
    young = false,
    starts,
    milestones = null,
    today,
    salinity = null,
  } = opts;

  const crop = assertCropId(cropId);
  if (typeof areaHa !== 'number' || !Number.isFinite(areaHa) || areaHa <= 0) {
    throw new RangeError('Invalid areaHa: must be a positive finite number');
  }
  if (typeof level !== 'string' || !VALID_LEVELS.has(level)) {
    throw new RangeError('Invalid level: expected low, mid or high');
  }
  if (typeof young !== 'boolean') {
    throw new RangeError('Invalid young flag: expected boolean');
  }

  const pCls = assertSoilClass(pClass, 'pClass');
  const kCls = assertSoilClass(kClass, 'kClass');
  const sal = assertSalinity(salinity);
  const resolvedToday = assertDate(today, 'today');
  const resolvedStarts = resolveStarts(crop, null, starts);

  const fertEntry = FERT[cropId];
  const base = young && fertEntry.young ? fertEntry.young : fertEntry.levels[level];

  const pFactor = pCls === null ? 1 : P_CLASS_FACTORS[pCls - 1];
  const kFactor = kCls === null ? 1 : K_CLASS_FACTORS[kCls - 1];

  const totals = {
    n: Math.round(base.n),
    p: Math.round(base.p * pFactor),
    k: Math.round(base.k * kFactor),
  };

  const useSulfate = SULFATE_CROPS.has(cropId) || sal === 'medium' || sal === 'strong';
  const kName = useSulfate ? PRODUCT_K_SULFATE_NAME : PRODUCT_K_CHLORIDE_NAME;
  const kContent = useSulfate ? PRODUCT_K_SULFATE_CONTENT : PRODUCT_K_CHLORIDE_CONTENT;

  const specs = buildCropFertSpecs(cropId, resolvedStarts, milestones);

  const lastPIdx = specs.reduce((acc, s, i) => (s.pShare > 0 ? i : acc), -1);
  const lastKIdx = specs.reduce((acc, s, i) => (s.kShare > 0 ? i : acc), -1);
  const lastNIdx = specs.reduce((acc, s, i) => (s.nShare > 0 ? i : acc), -1);

  let pApplied = 0;
  let kApplied = 0;
  let nApplied = 0;
  let ammofosNCredit = 0;
  let lastNDate = null;

  const rawItems = specs.map((spec, idx) => {
    const products = [];

    if (spec.pShare > 0 && totals.p > 0) {
      const targetP = idx === lastPIdx ? Math.max(0, totals.p - pApplied) : totals.p * spec.pShare;
      const kgHa = Math.round(targetP / PRODUCT_P_CONTENT);
      if (kgHa > 0) {
        pApplied += kgHa * PRODUCT_P_CONTENT;
        if (cropId !== 'cotton') {
          const addedN = kgHa * PRODUCT_P_N_CONTENT;
          ammofosNCredit += addedN;
          nApplied += addedN;
        }
        products.push({
          nameUz: PRODUCT_P_NAME,
          kgHa,
          kgField: roundFieldKg(kgHa * areaHa, areaHa),
          // Ordinary ammophos leaves a residue that clogs emitters, so it never goes through the drip line.
          method: 'soil',
        });
      }
    }

    if (spec.kShare > 0 && totals.k > 0) {
      const targetK = idx === lastKIdx ? Math.max(0, totals.k - kApplied) : totals.k * spec.kShare;
      const kgHa = Math.round(targetK / kContent);
      if (kgHa > 0) {
        kApplied += kgHa * kContent;
        products.push({
          nameUz: kName,
          kgHa,
          kgField: roundFieldKg(kgHa * areaHa, areaHa),
        });
      }
    }

    if (cropId === 'cotton' && spec.fixedNProductKgHa > 0) {
      const kgHa = spec.fixedNProductKgHa;
      products.push({
        nameUz: PRODUCT_N_NAME,
        kgHa,
        kgField: roundFieldKg(kgHa * areaHa, areaHa),
      });
      if (lastNDate === null || diffDays(lastNDate, spec.date) > 0) {
        lastNDate = spec.date;
      }
    } else if (spec.nShare > 0 && totals.n > 0) {
      let netN;
      if (idx === lastNIdx) {
        netN = Math.max(0, totals.n - nApplied);
        ammofosNCredit = 0;
      } else {
        const plannedN = totals.n * spec.nShare;
        const usedCredit = Math.min(plannedN, ammofosNCredit);
        ammofosNCredit -= usedCredit;
        netN = Math.max(0, plannedN - usedCredit);
      }
      const kgHa = Math.round(netN / PRODUCT_N_CONTENT);
      // A dose too small to spread evenly is left for the last nitrogen item, which closes the total.
      if (kgHa >= MIN_N_PRODUCT_KG_HA || (kgHa > 0 && idx === lastNIdx)) {
        nApplied += kgHa * PRODUCT_N_CONTENT;
        products.push({
          nameUz: PRODUCT_N_NAME,
          kgHa,
          kgField: roundFieldKg(kgHa * areaHa, areaHa),
        });
      }
      if (lastNDate === null || diffDays(lastNDate, spec.date) > 0) {
        lastNDate = spec.date;
      }
    }

    for (const product of products) product.method ??= spec.method;
    const dripped = products.filter((product) => product.method === 'fertigation');
    const drippedKgHa = dripped.reduce((sum, product) => sum + product.kgHa, 0);
    const portions = Math.max(1, Math.ceil(drippedKgHa / MAX_DRIP_DOSE_KG_HA));
    const cautionsUz = [];
    if (portions > 1) {
      cautionsUz.push(`Hammasini birdan bermang: ${portions} ta sug\u2018orishga teng bo\u2018ling.`);
    }
    if (dripped.length > 0) {
      cautionsUz.push('O\u2018g\u2018itni sug\u2018orish o\u2018rtasida bering, oxirgi 20\u201330 daqiqada toza suv yuboring.');
    }
    if (dripped.some((product) => product.nameUz !== PRODUCT_N_NAME)) {
      cautionsUz.push('Kaliyning faqat suvda to\u2018liq eriydigan turini ishlating, aks holda tomizg\u2018ich tiqiladi.');
    }
    if (spec.method === 'fertigation' && dripped.length < products.length) {
      cautionsUz.push('Ammofosni suvga qo\u2018shmang, u tomizg\u2018ichni tiqadi. Qator yoniga, tuproqqa soling.');
    }

    return {
      id: spec.id,
      date: spec.date,
      titleUz: spec.titleUz,
      whenUz: spec.whenUz,
      products,
      method: spec.method,
      portions,
      cautionsUz,
      src: spec.src,
    };
  });

  const orchardCutoff = cropId === 'apple' || cropId === 'stonefruit'
    ? `${String(yearOf(resolvedStarts.ini)).padStart(4, '0')}-08-05` : null;
  const items = sortAndMarkNext(rawItems, resolvedToday);
  if (orchardCutoff !== null && resolvedToday > orchardCutoff) {
    for (const item of items) {
      if (item.status === 'due' && item.id !== `${cropId}_autumn` &&
          item.products.some(({ nameUz }) => nameUz === PRODUCT_N_NAME)) {
        item.status = 'past';
      }
    }
  }

  const notes = [];
  if (pCls === null || kCls === null) {
    notes.push('no_soil_test');
  }
  if (fertEntry.lowConfidence) {
    notes.push('low_confidence');
  }
  if (sal === 'medium' || sal === 'strong') {
    notes.push('salt_caution');
  }
  if ((lastNDate !== null && diffDays(lastNDate, resolvedToday) > DUE_DAYS_AFTER) ||
      (orchardCutoff !== null && resolvedToday > orchardCutoff)) {
    notes.push('stop_nitrogen');
  }

  return { totals, items, notes };
}

/**
 * Build a sorted seasonal calendar of field, irrigation system, water, care, pest, and harvest tasks.
 * @param {{
 *   cropId: string,
 *   startDate?: string,
 *   starts?: { ini: string, dev?: string, mid?: string, late?: string, end?: string },
 *   milestones?: Array<{code:string, from:string|null, to:string|null}>|object|null,
 *   sowing?: { typicalFrom?: string|null, typicalTo?: string|null }|null,
 *   today: string,
 *   waterSource?: 'canal'|'well'|'pond'|null,
 *   firstIrrigation?: string|null,
 *   lastIrrigation?: string|null,
 *   salinity?: 'none'|'light'|'medium'|'strong'|null
 * }} opts
 */
export function taskCalendar(opts) {
  if (!opts || typeof opts !== 'object') {
    throw new RangeError('Missing taskCalendar options');
  }
  const {
    cropId,
    startDate = null,
    starts = null,
    milestones = null,
    sowing = null,
    today,
    waterSource = null,
    firstIrrigation = null,
    lastIrrigation = null,
    salinity = null,
  } = opts;

  const crop = assertCropId(cropId);
  const resolvedToday = assertDate(today, 'today');
  const resolvedStarts = resolveStarts(crop, startDate, starts);
  const ws = assertWaterSource(waterSource);
  const sal = assertSalinity(salinity);
  const seasonYear = yearOf(resolvedStarts.ini);
  const intakeDate = firstIrrigation === null ? resolvedStarts.ini : assertDate(firstIrrigation, 'firstIrrigation');
  const winterizeDate = lastIrrigation === null ? resolvedStarts.end : addDays(lastIrrigation, 1);

  const tasks = [];

  // System tasks (M)
  tasks.push({
    id: 'sys_preseason',
    date: addDays(resolvedStarts.ini, -7),
    until: null,
    titleUz: 'Tomchilatish tizimini mavsumga tayyorlash',
    howUz: 'Filtrlarni ochib yuving, quvur uchlarini ochib loyqani chiqarib yuboring va suv bosimini tekshiring.',
    whyUz: 'Toza tizim va bir tekis bosim tomizg\u2018ichlar tiqilib qolishining oldini oladi.',
    category: 'system',
    src: 'M',
  });

  const weeklyFilterStart = addDays(resolvedStarts.ini, 7);
  tasks.push({
    id: 'sys_filter_weekly',
    date: nextRepeatingDate(weeklyFilterStart, resolvedStarts.end, 7, resolvedToday),
    until: null,
    titleUz: 'Filtrni haftalik yuvish',
    howUz: 'Filtrni ochib to\u2018ridagi qum va cho\u2018kindini toza suvda chayib oling, so\u2018ng joyiga mahkamlang.',
    whyUz: 'Haftada bir yuvib turilsa, bosim tushib ketmaydi va tomizg\u2018ichlar tiqilmaydi.',
    category: 'system',
    src: 'M',
  });

  const bucketStart = addDays(resolvedStarts.ini, 30);
  tasks.push({
    id: 'sys_bucket_test',
    date: nextRepeatingDate(bucketStart, resolvedStarts.end, 30, resolvedToday),
    until: null,
    titleUz: '5 ta tomizg\u2018ichni chelakda tekshirish',
    howUz: 'Dalaning boshi, o\u2018rtasi va oxiridan 5 ta tomizg\u2018ich ostiga idish qo\u2018yib, bir xil vaqtda qancha suv tushishini o\u2018lchang.',
    whyUz: 'Har 30 kunda tekshirish suvning butun dalaga teng yetib borayotganini ko\u2018rsatadi.',
    category: 'system',
    src: 'M',
  });

  tasks.push({
    id: 'sys_winterize',
    date: winterizeDate,
    until: null,
    titleUz: 'Quvurlardan suvni to\u2018kib qishga tayyorlash',
    howUz: 'Oxirgi sug\u2018orishdan so\u2018ng quvur uchlarini va jo\u2018mraklarni ochib, ichidagi suvni to\u2018liq oqizib yuboring.',
    whyUz: 'Sovuqda quvur ichida suv qolsa, muzlab yorilib ketishi mumkin.',
    category: 'system',
    src: 'M',
  });

  // Water tasks
  if (ws !== 'well') {
    tasks.push({
      id: 'water_application',
      date: addDays(intakeDate, -10),
      until: null,
      titleUz: 'Suv olish uchun ariza topshirish',
      howUz: 'Birinchi sug\u2018orishdan kamida 10 kun oldin suv yetkazib beruvchi tashkilotga ekin maydoni va kerakli suv hajmini yozib topshiring.',
      whyUz: 'Suv kodeksi 33-moddasiga ko\u2018ra, suv olishdan 10 kun oldin ariza berish talab etiladi.',
      category: 'water',
      src: WATER_CODE_SRC,
    });
  }

  if (sal === 'medium' || sal === 'strong') {
    const year = yearOf(resolvedToday);
    const winterYear = resolvedToday.slice(5) <= '02-15' ? year - 1 : year;
    const leachFrom = `${String(winterYear).padStart(4, '0')}-12-01`;
    const leachUntil = `${String(winterYear + 1).padStart(4, '0')}-02-15`;
    tasks.push({
      id: 'water_salt_leaching',
      date: leachFrom,
      until: leachUntil,
      titleUz: 'Qishki sho\u2018r yuvish eslatmasi',
      howUz: '1-dekabrdan 15-fevralgacha dalani tekislab, pol olib sho\u2018r yuvishni o\u2018tkazing; me\u2019yorni mahalliy suv mutaxassisi aytadi.',
      whyUz: 'O\u2018rta va kuchli sho\u2018rlangan yerlarda ildiz qatlamidagi tuz yuvilmasa, ekin yaxshi unib chiqmaydi.',
      category: 'water',
      src: 'M',
    });
  }

  // Sowing window task
  if (sowing !== null && sowing !== undefined) {
    if (typeof sowing !== 'object') {
      throw new RangeError('Invalid sowing advice');
    }
    if (sowing.typicalFrom != null) {
      const sFrom = assertDate(sowing.typicalFrom, 'sowing.typicalFrom');
      const sTo = sowing.typicalTo != null ? assertDate(sowing.typicalTo, 'sowing.typicalTo') : null;
      tasks.push({
        id: 'sowing_window',
        date: sFrom,
        until: sTo,
        titleUz: crop.id === 'tomato' || crop.id === 'pepper'
          ? 'Ko\u2018chat o\u2018tqazish muddati'
          : 'Ekish muddati',
        howUz: 'Tuproq yetarli isiganini va sovuq xavfi yo\u2018qligini tekshirib, shu kunlarda ekishni boshlang.',
        whyUz: 'O\u2018z vaqtida ekilgan urug\u2018 va ko\u2018chat tez tutib, bir tekis rivojlanadi.',
        category: 'sowing',
        src: 'M',
      });
    }
  }

  // Crop-specific tasks
  if (cropId === 'cotton') {
    const emergence = getMilestone(milestones, 'emergence');
    const em = emergence === null ? addDays(resolvedStarts.ini, 10) : emergence.from;
    const sq = cottonMilestone(milestones, resolvedStarts, 'square').from;
    const fl = cottonMilestone(milestones, resolvedStarts, 'flower').from;
    const { from: bollOpenFrom, to: bollOpenTo } = cottonMilestone(milestones, resolvedStarts, 'boll_open');
    const readyMs = getMilestone(milestones, 'ready');
    const readyFrom = readyMs === null ? cottonFallbackMilestoneDate(resolvedStarts, 'ready') : readyMs.from;
    const readyTo = readyMs?.to ?? resolvedStarts.end;

    tasks.push({
      id: 'cotton_gap_check',
      date: em && addDays(em, 7),
      until: em && addDays(em, 10),
      titleUz: 'Unib chiqish va siyrak joylarni tekshirish',
      howUz: 'Egatlarni aylanib chiqib, unib chiqmagan bo\u2018sh joylarni belgilang va kerak bo\u2018lsa urug\u2018 qayta eking.',
      whyUz: 'Ko\u2018chat qalinligi bir tekis bo\u2018lsa, maydondan to\u2018liq hosil olinadi.',
      category: 'care',
      src: 'M',
    });

    const interrowStart = em && sq && (diffDays(addDays(em, 12), addDays(sq, -1)) >= 0
      ? addDays(em, 12) : em);
    const interrowUntil = interrowStart && diffDays(interrowStart, addDays(sq, -1)) >= 0
      ? addDays(sq, -1)
      : null;
    tasks.push({
      id: 'cotton_interrow',
      date: interrowStart,
      until: interrowUntil,
      titleUz: 'Qator oralariga ishlov berish',
      howUz: 'Nihollar to\u2018liq unib chiqqandan so\u2018ng shonalashgacha qator oralarini yumshatib, begona o\u2018tlarni yo\u2018qoting.',
      whyUz: 'Yumshoq tuproq ildizga havo o\u2018tkazadi va namlik tez uchib ketishini kamaytiradi.',
      category: 'care',
      src: 'F',
    });

    tasks.push({
      id: 'cotton_stop_nitrogen',
      date: fl && addDays(fl, 21),
      until: null,
      titleUz: 'Azotli o\u2018g\u2018it berishni to\u2018xtatish',
      howUz: 'Oxirgi (6-) azotli oziqlantirishdan keyin suvga azotli o\u2018g\u2018it qo\u2018shmang.',
      whyUz: 'Kechki azot g\u2018o\u2018zani g\u2018ovlatib yuboradi va ko\u2018saklar ochilishini kechiktiradi.',
      category: 'care',
      src: 'F/T',
    });

    tasks.push({
      id: 'cotton_topping',
      date: fl && addDays(fl, 35),
      until: null,
      titleUz: 'G\u2018o\u2018zani chilpish',
      howUz: 'O\u2018simlikning bosh poya uchidagi yumshoq o\u2018sish nuqtasini qo\u2018l bilan chimdib olib tashlang.',
      whyUz: 'Chilpish ozuqani bo\u2018yga emas, mavjud ko\u2018saklarning to\u2018lishi va tezroq ochilishiga yo\u2018naltiradi.',
      category: 'care',
      src: 'M',
    });

    tasks.push({
      id: 'cotton_defoliation',
      date: bollOpenFrom,
      until: bollOpenTo,
      titleUz: 'Barg to\u2018kish masalasini mutaxassis bilan ko\u2018rish',
      howUz: 'Ko\u2018saklarning ko\u2018pchiligi ochilgandan so\u2018nggina mutaxassis bilan maslahatlashib, barg to\u2018kish zarurligini hal qiling.',
      whyUz: 'Erta yoki noto\u2018g\u2018ri qilingan ishlov ko\u2018sak vazni va tola sifatini pasaytiradi.',
      category: 'care',
      src: 'M',
    });

    tasks.push({
      id: 'cotton_harvest',
      date: readyFrom,
      until: readyFrom && diffDays(readyFrom, readyTo) >= 0 ? readyTo : null,
      titleUz: 'Paxta terimini boshlash',
      howUz: 'Ochilgan ko\u2018saklarni quruq ob-havoda toza qilib terib oling.',
      whyUz: 'O\u2018z vaqtida terilgan paxta yomg\u2018ir va shamoldan zarar ko\u2018rmay, sifatini saqlaydi.',
      category: 'harvest',
      src: readyMs?.from ? 'O' : 'M',
    });

    // Cotton pest tasks (F)
    tasks.push({
      id: 'cotton_pest_thrips',
      date: em && sq && nextRepeatingDate(em, sq, 7, resolvedToday),
      until: null,
      titleUz: 'Tripsga qarshi haftalik ko\u2018rik',
      howUz: 'Har 7 kunda dalaning turli joylaridagi yosh nihollarning uchki barglarini ko\u2018rib chiqing; bir tupda 4\u20135 tadan ko\u2018p trips topilsa, mutaxassis chaqiring.',
      whyUz: 'Trips yosh barg va o\u2018sish nuqtasini so\u2018rib, nihol rivojlanishini orqaga suradi.',
      category: 'pest',
      src: 'F',
    });

    tasks.push({
      id: 'cotton_pest_mite',
      date: `${String(seasonYear).padStart(4, '0')}-06-01`,
      until: `${String(seasonYear).padStart(4, '0')}-08-31`,
      titleUz: 'O\u2018rgimchakkanani kuzatish',
      howUz: 'Iyun\u2013avgust oylarida barglarning orqa tomonini muntazam tekshiring; bitta bargda 7\u20138 ta kana ko\u2018rinsa, mutaxassisga murojaat qiling.',
      whyUz: 'Issiq kunlarda o\u2018rgimchakkana tez ko\u2018payib, barglarni quritib hosilni keskin kamaytiradi.',
      category: 'pest',
      src: 'F',
    });
  } else if (crop.perennial) {
    // Orchard / grape tasks (M)
    tasks.push({
      id: `${cropId}_pruning`,
      date: `${String(seasonYear).padStart(4, '0')}-02-15`,
      until: null,
      titleUz: 'Kurtak uyg\u2018onishidan oldin butash',
      howUz: 'Qurigan, singan va bir-biriga xalaqit beradigan shoxlarni o\u2018tkir qaychi bilan qirqib oling.',
      whyUz: 'O\u2018z vaqtida butalgan daraxt va tok yaxshi shamollaydi, hosili yirikroq bo\u2018ladi.',
      category: 'care',
      src: 'M',
    });

    tasks.push({
      id: `${cropId}_frost_watch`,
      date: resolvedStarts.ini,
      until: addDays(resolvedStarts.ini, 30),
      titleUz: 'Bahorgi sovuqdan himoya kuzatuvi',
      howUz: 'Tungi ob-havo ma\u2019lumotini har kuni kuzating va sovuq kutilsa bog\u2018ni himoya qilishga oldindan tayyor turing.',
      whyUz: 'Kurtak va gullar bahorgi qisqa sovuqdan ham tez zarar ko\u2018rishi mumkin.',
      category: 'care',
      src: 'M',
    });

    if (cropId === 'apple' || cropId === 'stonefruit') {
      tasks.push({
        id: `${cropId}_thinning`,
        date: resolvedStarts.mid,
        until: null,
        titleUz: 'Mevalarni siyraklashtirish',
        howUz: 'Bir to\u2018pda haddan tashqari zich tugilgan mayda va shikastlangan mevalarni qo\u2018l bilan uzib tashlang.',
        whyUz: 'Siyraklashtirilgan mevalar yirik, shirin pishadi va shoxlar sinib ketmaydi.',
        category: 'care',
        src: 'M',
      });
    }

    tasks.push({
      id: `${cropId}_harvest`,
      date: resolvedStarts.late,
      until: resolvedStarts.end,
      titleUz: 'Hosilni yig\u2018ib olish',
      howUz: 'Pishgan mevalarni ezmasdan, quruq va salqin paytda terib oling.',
      whyUz: 'Ehtiyotlab va o\u2018z vaqtida terilgan hosil uzoqroq saqlanadi.',
      category: 'harvest',
      src: 'M',
    });
  } else {
    // Vegetables / potato / maize / melon / watermelon (M)
    tasks.push({
      id: `${cropId}_emergence`,
      date: addDays(resolvedStarts.ini, 10),
      until: null,
      titleUz: 'Unib chiqish va tutib ketishni tekshirish',
      howUz: 'Qatorlarni aylanib chiqib, nihollar qanchalik tekis chiqqanini yoki ko\u2018chatlar tutganini ko\u2018ring.',
      whyUz: 'Muammoni erta payqasangiz, bo\u2018sh joylarni vaqtida to\u2018ldirish mumkin.',
      category: 'care',
      src: 'M',
    });

    tasks.push({
      id: `${cropId}_hoeing`,
      date: addDays(resolvedStarts.ini, 20),
      until: null,
      titleUz: 'Qator oralarini chopiq qilish',
      howUz: 'O\u2018simlik ildiziga tegmasdan tuproq yuzasini yumshating va begona o\u2018tlarni olib tashlang.',
      whyUz: 'Chopiq tuproqqa havo kiritadi va begona o\u2018tlar suv hamda o\u2018g\u2018itni tortib olishiga yo\u2018l qo\u2018ymaydi.',
      category: 'care',
      src: 'M',
    });

    tasks.push({
      id: `${cropId}_leaf_check`,
      date: nextRepeatingDate(addDays(resolvedStarts.ini, 7), resolvedStarts.end, 7, resolvedToday),
      until: null,
      titleUz: 'Barglarni haftalik ko\u2018zdan kechirish',
      howUz: 'Har hafta dalaning bir necha joyida barglarning usti va orqasini dog\u2018, sarg\u2018ayish yoki hasharotlarga tekshiring; shubhali belgi ko\u2018rsangiz mutaxassisga ko\u2018rsating.',
      whyUz: 'Kasallik va zararkunandani boshlanishida aniqlash hosilni saqlab qoladi.',
      category: 'pest',
      src: 'M',
    });

    tasks.push({
      id: `${cropId}_harvest`,
      date: resolvedStarts.late,
      until: resolvedStarts.end,
      titleUz: 'Hosilni yig\u2018ib olish',
      howUz: 'Pishgan hosilni salqin paytda ehtiyotlab yig\u2018ib oling.',
      whyUz: 'Pishish davrida o\u2018z vaqtida yig\u2018ilgan hosil sifatli va mazali bo\u2018ladi.',
      category: 'harvest',
      src: 'M',
    });
  }

  return sortAndMarkNext(tasks.filter((task) => task.date !== null), resolvedToday);
}

const STAGE_ADVICE = Object.freeze({
  cotton: Object.freeze({
    ini: Object.freeze({
      waterUz: 'Urug\u2018 unib chiqishi uchun tuproq usti nam bo\u2018lishi kerak, lekin ortiqcha suv niholni bo\u2018g\u2018ib qo\u2018yadi.',
      careUz: 'Nihollarning tekis chiqishini, qatqaloq yo\u2018qligini va yosh barglarda trips paydo bo\u2018lmasligini kuzating.',
    }),
    dev: Object.freeze({
      waterUz: 'Shonalash davrida suv me\u2019yorda bo\u2018lsin: chanqash shonani to\u2018kadi, haddan ortiq suv esa bo\u2018yni o\u2018stirib yuboradi.',
      careUz: 'Qator oralarini yumshating, o\u2018g\u2018itni suvga qo\u2018shib vaqtida bering va shonalar saqlanishini tekshiring.',
    }),
    mid: Object.freeze({
      waterUz: 'Gullash va ko\u2018sak tugish \u2014 g\u2018o\u2018za chanqashga eng sezgir davr, tuproq qurib qolishiga yo\u2018l qo\u2018ymang.',
      careUz: 'Barg orqasini o\u2018rgimchakkanaga tekshiring va gullashdan 20 kun o\u2018tgach azot berishni to\u2018xtating.',
    }),
    late: Object.freeze({
      waterUz: 'Ko\u2018saklar ochilayotganda suvga talab kamayadi, ortiqcha namlik ochilishni sekinlashtiradi.',
      careUz: 'Ko\u2018saklarning ochilishini kuzating va terimga tayyorgarlik ko\u2018ring.',
    }),
  }),
  tomato: Object.freeze({
    ini: Object.freeze({
      waterUz: 'Ko\u2018chat yangi o\u2018tqazilganda ildiz atrofi tez quriydi, shuning uchun kam-kamdan, lekin muntazam sug\u2018oring.',
      careUz: 'Ko\u2018chatlarning tutib ketishini va poya asosida chirish yo\u2018qligini ko\u2018zdan kechiring.',
    }),
    dev: Object.freeze({
      waterUz: 'Shoxlash va gullash boshida tuproq namligi bir maromda turishi kerak.',
      careUz: 'Begona o\u2018tlarni tozalang, o\u2018g\u2018itni suvga qo\u2018shib bering va ortiqcha bachkilarni kuzating.',
    }),
    mid: Object.freeze({
      waterUz: 'Meva tugish va kattalashish davrida chanqashga juda sezgir; suv uzilib qolsa meva yoriladi yoki uchi qorayadi.',
      careUz: 'Barglarda dog\u2018 va hasharot yo\u2018qligini har hafta tekshiring, mevalarni quyosh kuyishidan asrang.',
    }),
    late: Object.freeze({
      waterUz: 'Pishish davrida suvni biroz kamaytiring, aks holda mevalar yorilib, ta\u2019mi suyulib ketadi.',
      careUz: 'Pishgan pomidorlarni kechiktirmay terib turing va chirigan mevalarni daladan chiqarib tashlang.',
    }),
  }),
  cucumber: Object.freeze({
    ini: Object.freeze({
      waterUz: 'Bodring ildizi yuza joylashgani uchun unib chiqish davrida tuproq usti qurib qolmasligi kerak.',
      careUz: 'Nihollarning bir tekis chiqishini va barglarda hasharot yo\u2018qligini tekshiring.',
    }),
    dev: Object.freeze({
      waterUz: 'Palak yozish davrida suvga talab tez oshadi, tuproq doim mayin nam bo\u2018lib tursin.',
      careUz: 'Qator oralarini ehtiyotlab yumshating va o\u2018g\u2018itni suvga qo\u2018shib o\u2018z vaqtida bering.',
    }),
    mid: Object.freeze({
      waterUz: 'Hosil tugish paytida chanqashga o\u2018ta sezgir; bir kun kechikkan suv ham bodringni achchiq va qiyshiq qiladi.',
      careUz: 'Hosilni har 1\u20132 kunda uzib turing va barglarning orqasini hasharot hamda oq g\u2018uborga tekshiring.',
    }),
    late: Object.freeze({
      waterUz: 'Mavsum oxirida ham tuproq namligini keskin tushirmang, lekin suv to\u2018planib qolmasin.',
      careUz: 'Sarg\u2018aygan va kasallangan barglarni kuzating, qolgan hosilni o\u2018z vaqtida yig\u2018ib oling.',
    }),
  }),
  pepper: Object.freeze({
    ini: Object.freeze({
      waterUz: 'Qalampir ildizi kuchsiz va yuza bo\u2018lgani uchun ko\u2018chat davrida namlik yetishmasligiga juda sezgir.',
      careUz: 'Ko\u2018chatlarning tiklanishini va tuproq qatqaloq bog\u2018lamasligini tekshiring.',
    }),
    dev: Object.freeze({
      waterUz: 'Shoxlash va gullash boshida tuproq qurib qolsa, g\u2018uncha va gullar to\u2018kilib ketadi.',
      careUz: 'Begona o\u2018tlarni yo\u2018qoting va o\u2018g\u2018itni suvga qo\u2018shib me\u2019yorda bering.',
    }),
    mid: Object.freeze({
      waterUz: 'Meva tugish va o\u2018sish paytida suvga eng talabchan davr; tez-tez va bir tekis sug\u2018orish zarur.',
      careUz: 'Barg orqasini shira va kanaga tekshiring, meva uchida qorayish paydo bo\u2018lmasligini kuzating.',
    }),
    late: Object.freeze({
      waterUz: 'Pishish davrida namlikni bir maromda saqlang, ammo ildizda suv turib qolmasin.',
      careUz: 'Yetilgan qalampirlarni ehtiyotlab uzib turing, shoxlarni sindirmang.',
    }),
  }),
  potato: Object.freeze({
    ini: Object.freeze({
      waterUz: 'Unib chiqish davrida tuproq mo\u2018tadil nam bo\u2018lsin; ortiqcha suv tuganakni chiritib qo\u2018yishi mumkin.',
      careUz: 'Qatqaloqni yumshating va nihollarning tekis chiqishini kuzating.',
    }),
    dev: Object.freeze({
      waterUz: 'Bo\u2018y o\u2018sishi va tuganak bog\u2018lash boshida chanqash hosil sonini kamaytiradi.',
      careUz: 'Qator oralarini chopiq qilib tuproq torting va o\u2018g\u2018itni suvga qo\u2018shib bering.',
    }),
    mid: Object.freeze({
      waterUz: 'Gullash va tuganak kattalashish davri suvga eng sezgir; namlik o\u2018ynab tursa tuganaklar yoriladi yoki qiyshiq bo\u2018ladi.',
      careUz: 'Barglarda qo\u2018ng\u2018iz va dog\u2018lar yo\u2018qligini har hafta tekshirib turing.',
    }),
    late: Object.freeze({
      waterUz: 'Palak sarg\u2018ayib pishayotganda suvni kamaytiring, kovlashdan oldin tuproq biroz quruq bo\u2018lsin.',
      careUz: 'Tuganak po\u2018sti pishganini tekshirib, quyoshda qizib ketmasdan kovlab oling.',
    }),
  }),
  onion: Object.freeze({
    ini: Object.freeze({
      waterUz: 'Piyoz ildizi juda yuza bo\u2018lgani uchun unib chiqishda tuproq usti tez quriydi, tez-tez yengil sug\u2018oring.',
      careUz: 'Nihollarni begona o\u2018t bosib ketmasligiga qattiq e\u2019tibor bering.',
    }),
    dev: Object.freeze({
      waterUz: 'Barglar ko\u2018payayotganda suv yetishmasa, keyin piyoz boshi mayda qolib ketadi.',
      careUz: 'O\u2018toq qiling, qator orasini ehtiyotlab yumshating va birinchi azotni suvga qo\u2018shib bering.',
    }),
    mid: Object.freeze({
      waterUz: 'Piyoz boshi to\u2018lishayotganda suvga eng sezgir davr; namlik doimiy va bir tekis bo\u2018lsin.',
      careUz: 'Barg uchlarida sarg\u2018ayish va trips belgilarini har hafta tekshiring.',
    }),
    late: Object.freeze({
      waterUz: 'Piyoz bo\u2018yni yumshab yotganda sug\u2018orishni to\u2018xtating, aks holda piyoz yaxshi saqlanmaydi.',
      careUz: 'Piyozni quruq kunda kovlab, salqin va shamol o\u2018tadigan joyda quritib oling.',
    }),
  }),
  melon: Object.freeze({
    ini: Object.freeze({
      waterUz: 'Unib chiqish davrida tuproq mayin nam bo\u2018lsin, lekin chuqurchada suv ko\u2018llab qolmasin.',
      careUz: 'Nihollarning tekis chiqishini va yosh barglarni zararkunandalardan asrang.',
    }),
    dev: Object.freeze({
      waterUz: 'Palak o\u2018sayotganda chuqurroq, ammo me\u2019yorida sug\u2018oring \u2014 ildiz pastga chuqur ketsin.',
      careUz: 'Begona o\u2018tlarni tozalang, o\u2018g\u2018itni suvga qo\u2018shib bering va palaklarni to\u2018g\u2018rilab qo\u2018ying.',
    }),
    mid: Object.freeze({
      waterUz: 'Gullash va meva kattalashish davrida chanqashga sezgir; meva to\u2018lishi uchun suv yetarli bo\u2018lsin.',
      careUz: 'Barglarda oq g\u2018ubor, shira va meva pashshasi belgilarini kuzating.',
    }),
    late: Object.freeze({
      waterUz: 'Qovun pishishiga yaqin suvni ancha kamaytiring; ortiqcha suv shirinligini pasaytiradi va yorilishga olib keladi.',
      careUz: 'Pishgan qovunlarni o\u2018z vaqtida uzing va meva osti nam yerda chirib ketmasligini tekshiring.',
    }),
  }),
  watermelon: Object.freeze({
    ini: Object.freeze({
      waterUz: 'Unib chiqish davrida tuproq usti nam bo\u2018lsin, ammo sovuq va ortiqcha suvdan saqlaning.',
      careUz: 'Nihollarning unishini tekshiring va bo\u2018sh uyalarga vaqtida qayta eking.',
    }),
    dev: Object.freeze({
      waterUz: 'Palak yozish davrida me\u2019yorda sug\u2018oring, ildiz chuqur joylashishiga imkon bering.',
      careUz: 'Chopiq qilib begona o\u2018tlarni yo\u2018qoting va o\u2018g\u2018itni suvga qo\u2018shib bering.',
    }),
    mid: Object.freeze({
      waterUz: 'Gullash va tarvuz kattalashayotganda suvga eng talabchan davr; chanqash meva vaznini kamaytiradi.',
      careUz: 'Barglarni shira va dog\u2018larga tekshiring, mevalar quyoshda kuyib ketmasligini kuzating.',
    }),
    late: Object.freeze({
      waterUz: 'Pishish davrida suvni kamaytiring, shunda tarvuz shirin bo\u2018ladi va yorilib ketmaydi.',
      careUz: 'Tarvuz bandi va quloqchasi qurishiga qarab pishganini aniqlang va uzib oling.',
    }),
  }),
  maize: Object.freeze({
    ini: Object.freeze({
      waterUz: 'Unib chiqish davrida namlik mo\u2018tadil bo\u2018lsin; ortiqcha suv yosh ildiz rivojini sekinlashtiradi.',
      careUz: 'Qatqaloqni yumshating va nihollarning qalinligini tekshiring.',
    }),
    dev: Object.freeze({
      waterUz: 'Bo\u2018y tortish davrida suvga talab tez ortadi, tuproq namligi chuqur qatlamda ham yetarli bo\u2018lsin.',
      careUz: 'Chopiq qiling, 3\u20134 bargda o\u2018g\u2018itni suvga qo\u2018shib bering va barglarni qurtdan tekshiring.',
    }),
    mid: Object.freeze({
      waterUz: 'Ro\u2018vak chiqarish, gullash va don to\u2018lishi \u2014 chanqashga eng sezgir davr; suv kechiksa so\u2018tada don bo\u2018sh qoladi.',
      careUz: 'So\u2018ta uchida qurt bor-yo\u2018qligini tekshiring va changlanish davrida chanqashga yo\u2018l qo\u2018ymang.',
    }),
    late: Object.freeze({
      waterUz: 'Don qotish davrida suvga talab pasayadi, pishishga yaqin sug\u2018orishni kamaytiring.',
      careUz: 'Donning pishish darajasini tekshirib, o\u2018rim vaqtini belgilang.',
    }),
  }),
  apple: Object.freeze({
    ini: Object.freeze({
      waterUz: 'Kurtak yozish va gullash boshida tuproqda bahorgi namlik yetarli bo\u2018lsin, lekin botqoqlanmasin.',
      careUz: 'Tungi sovuq xavfini kuzating va erta bahorgi azotni suvga qo\u2018shib bering.',
    }),
    dev: Object.freeze({
      waterUz: 'Meva tugish va novda o\u2018sishida chanqashga sezgir; suv yetishmasa yosh mevalar to\u2018kilib ketadi.',
      careUz: 'Barglarda shira va dog\u2018lar yo\u2018qligini kuzating, daraxt tagini begona o\u2018tdan tozalang.',
    }),
    mid: Object.freeze({
      waterUz: 'Meva kattalashish davrida muntazam sug\u2018orish zarur, aks holda olma mayda qoladi.',
      careUz: 'Zich mevalarni siyraklashtiring, mevaxo\u2018r qurt belgisini kuzating va 5-avgustdan keyin azot bermang.',
    }),
    late: Object.freeze({
      waterUz: 'Pishish davrida suvni biroz kamaytiring; bu meva rangini yaxshilaydi va uzoq saqlanishiga yordam beradi.',
      careUz: 'Pishgan olmalarni urintirmay terib oling va to\u2018kilgan mevalarni bog\u2018dan chiqarib tashlang.',
    }),
  }),
  stonefruit: Object.freeze({
    ini: Object.freeze({
      waterUz: 'Kurtak yozish va gullashda tuproq namligi mo\u2018tadil bo\u2018lsin, ortiqcha suv ildizga zarar qiladi.',
      careUz: 'Bahorgi tungi sovuqdan hushyor bo\u2018ling va erta bahorgi oziqlantirishni vaqtida qiling.',
    }),
    dev: Object.freeze({
      waterUz: 'Meva tugish va danak qotish davrida chanqashga sezgir; namlik yetishmasa tugunchalar to\u2018kiladi.',
      careUz: 'Barglarda shira va burishish belgilarini kuzating, daraxt tagini yumshatib turing.',
    }),
    mid: Object.freeze({
      waterUz: 'Meva tez o\u2018sadigan davrda bir tekis sug\u2018orish juda muhim; keskin quritib keyin ko\u2018p suv bersangiz meva yoriladi.',
      careUz: 'Mevalarni siyraklashtiring, shoxlarga tirgak qo\u2018ying va 5-avgustdan keyin azot bermang.',
    }),
    late: Object.freeze({
      waterUz: 'Pishish arafasida suvni kamaytiring, shunda meva shirin va mustahkam bo\u2018ladi.',
      careUz: 'Pishgan shaftoli va o\u2018rikni yumshoq qilib, salqin paytda terib oling.',
    }),
  }),
  grape: Object.freeze({
    ini: Object.freeze({
      waterUz: 'Kurtak yozish va gullash boshida tuproq mo\u2018tadil nam bo\u2018lsin; gullash paytida ortiqcha suv g\u2018ujumni to\u2018kishi mumkin.',
      careUz: 'Bahorgi sovuqni kuzating va ortiqcha yosh novdalarni xomtok qilib oling.',
    }),
    dev: Object.freeze({
      waterUz: 'Meva tugib g\u2018o\u2018ra o\u2018sayotganda suvga talab ortadi; chanqash uzum donasini mayda qiladi.',
      careUz: 'O\u2018g\u2018itni suvga qo\u2018shib vaqtida bering, novdalarni bog\u2018lang va barglarda kasallik dog\u2018ini tekshiring.',
    }),
    mid: Object.freeze({
      waterUz: 'G\u2018ujum kattalashish davrida bir tekis namlik zarur, ammo haddan ortiq suv novdani g\u2018ovlatadi.',
      careUz: 'Tok ichiga havo kirishi uchun quyuq barglarni siyraklang va oq g\u2018ubor yo\u2018qligini tekshiring.',
    }),
    late: Object.freeze({
      waterUz: 'Uzum shira to\u2018plab pishayotganda suvni ancha kamaytiring, aks holda donalar yorilib chiriydi.',
      careUz: 'Pishgan boshlarni quruq kunda ehtiyotlab uzing va shikastlangan donalarni ajrating.',
    }),
  }),
});

/**
 * Short plain-Uzbek water sensitivity and care advice for a crop at a phenological stage.
 * @param {string} cropId
 * @param {'ini'|'dev'|'mid'|'late'} stage
 * @returns {{ waterUz: string, careUz: string }}
 */
export function stageAdvice(cropId, stage) {
  assertCropId(cropId);
  if (typeof stage !== 'string' || !VALID_STAGES.has(stage)) {
    throw new RangeError('Invalid stage: expected ini, dev, mid or late');
  }
  const entry = STAGE_ADVICE[cropId][stage];
  return { waterUz: entry.waterUz, careUz: entry.careUz };
}
