import { SOILS, capillaryRise } from './soils.mjs';

const GMR_IDS = Object.freeze(['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX']);
const GMR_INDEX = new Map(GMR_IDS.map((id, i) => [id, i]));
const GROUP_OFFSET = Object.freeze({ automorphic: 0, semi: 3, hydromorphic: 6 });
const VALID_PROFILES = new Set(['deep', 'medium', 'thin']);
const VALID_LAYERINGS = new Set(['uniform', 'lighter_below', 'heavier_below', 'layered', 'gravel_below']);

export const GMR = Object.freeze({
  I: Object.freeze({
    id: 'I',
    group: 'automorphic',
    gwText: '3 m dan chuqur',
    textUz: 'Yupqa, qumli yoki shag\u2018alli tuproq',
  }),
  II: Object.freeze({
    id: 'II',
    group: 'automorphic',
    gwText: '3 m dan chuqur',
    textUz: 'O\u2018rtacha qalinlikdagi qumloq yoki yengil qumoq',
  }),
  III: Object.freeze({
    id: 'III',
    group: 'automorphic',
    gwText: '3 m dan chuqur',
    textUz: 'Chuqur o\u2018rta, og\u2018ir qumoq yoki gil tuproq',
  }),
  IV: Object.freeze({
    id: 'IV',
    group: 'semi',
    gwText: '2\u20133 m',
    textUz: 'Yupqa, o\u2018rtacha qalinlikdagi, qumli yoki toshloq tuproq',
  }),
  V: Object.freeze({
    id: 'V',
    group: 'semi',
    gwText: '2\u20133 m',
    textUz: 'Chuqur yengil yoki o\u2018rta qumoq tuproq',
  }),
  VI: Object.freeze({
    id: 'VI',
    group: 'semi',
    gwText: '2\u20133 m',
    textUz: 'Og\u2018ir qumoq, gil yoki tagi zich qatlamli tuproq',
  }),
  VII: Object.freeze({
    id: 'VII',
    group: 'hydromorphic',
    gwText: '1\u20132 m',
    textUz: 'Yupqa, o\u2018rtacha qalinlikdagi, qumli yoki toshloq tuproq',
  }),
  VIII: Object.freeze({
    id: 'VIII',
    group: 'hydromorphic',
    gwText: '1\u20132 m',
    textUz: 'Chuqur yengil yoki o\u2018rta qumoq tuproq',
  }),
  IX: Object.freeze({
    id: 'IX',
    group: 'hydromorphic',
    gwText: '1\u20132 m',
    textUz: 'Og\u2018ir qumoq, gil yoki tagi zich qatlamli tuproq',
  }),
});

const SMALL_VEG_NORMS = Object.freeze([5000, 4500, 4700, 4500, 4100, 4300, 3100, 2900, 3000]);
const MELON_NORMS = Object.freeze([4700, 4200, 4000, 4400, 4400, 3600, 2000, 2000, 2600]);
const ORCHARD_NORMS = Object.freeze([5000, 4600, 3200, 4800, 4800, 3900, 2200, 2200, 2800]);

export const GMR_NORMS = Object.freeze({
  cotton: Object.freeze([6400, 6200, 5600, 5200, 4900, 5100, 3500, 3400, 3800]),
  maize: Object.freeze([6400, 6700, 6300, 6100, 5700, 6600, 4300, 4000, 4400]),
  potato: Object.freeze([13000, 11700, 11200, 12200, 12200, 10100, 5600, 5600, 7200]),
  melon: MELON_NORMS,
  watermelon: MELON_NORMS,
  apple: ORCHARD_NORMS,
  stonefruit: ORCHARD_NORMS,
  grape: ORCHARD_NORMS,
  tomato: SMALL_VEG_NORMS,
  cucumber: SMALL_VEG_NORMS,
  pepper: SMALL_VEG_NORMS,
  onion: SMALL_VEG_NORMS,
});

// Furrow norms by province, NIIIVP 2022 (fergana-gmr.uz, read 2026-12-23); null where the institute gives none.
const REGION_NORMS = Object.freeze({
  andijon: { cotton: [6400, 5900, 5600, 6100, 4200, 5000, 4700, 2800, 3600], maize: [5900, 5400, 5100, 5700, 4100, 4900, 4900, 3100, 3900] },
  namangan: { cotton: [6200, 6700, 5900, null, 4400, 5300, null, 3000, 3800], maize: [5700, null, 5400, null, 4400, 5200, null, 3300, 4100] },
  fargona: { cotton: [6200, 5600, 5300, 6800, 5600, 4800, 3100, null, 3500], maize: [5700, 5200, 4900, null, null, 4700, null, null, 3700] },
});

function validateProfile(profile) {
  if (profile === null || profile === undefined) {
    return null;
  }
  if (!VALID_PROFILES.has(profile)) {
    throw new RangeError(`Invalid soil profile: ${profile}`);
  }
  return profile;
}

function validateLayering(layering) {
  if (layering === null || layering === undefined) {
    return null;
  }
  if (!VALID_LAYERINGS.has(layering)) {
    throw new RangeError(`Invalid soil layering: ${layering}`);
  }
  return layering;
}

function soilColumnForGroup(group, soilId, stonePct, profile, layering) {
  const effProfile = profile ?? 'deep';
  const sPct = stonePct ?? 0;
  const lay = layering ?? 'uniform';

  if (group === 'automorphic') {
    if (effProfile === 'thin' || soilId === 'sand' || sPct >= 30) {
      return 0;
    }
    if (
      effProfile === 'medium' ||
      soilId === 'sandy_loam' ||
      soilId === 'light_loam' ||
      (sPct >= 10 && sPct < 30)
    ) {
      return 1;
    }
    return 2;
  }

  if (soilId === 'clay') return 2;
  if (
    effProfile === 'thin' ||
    effProfile === 'medium' ||
    soilId === 'sand' ||
    soilId === 'sandy_loam' ||
    sPct >= 10
  ) {
    return 0;
  }
  if (
    (soilId === 'silty_clay_loam' && lay !== 'lighter_below') ||
    ((soilId === 'light_loam' || soilId === 'loam' || soilId === 'silt_loam') &&
      (lay === 'heavier_below' || lay === 'layered'))
  ) {
    return 2;
  }
  return 1;
}

/**
 * Classify a field into Bespalov (1986) hydromodule districts I..IX.
 * @param {{ gwDepthM?: number|null, soilId?: string|null, stonePct?: number|null, profile?: string|null, layering?: string|null }} params
 * @returns {{ id: string|null, index: number|null, group: string|null, candidates: Array<string>, missing: Array<string>, warnings: Array<string> }}
 */
export function classifyGmr(params) {
  if (!params || typeof params !== 'object') {
    throw new RangeError('Missing classifyGmr parameters');
  }
  const { gwDepthM = null, soilId = null, stonePct = null, profile = null, layering = null } = params;

  if (gwDepthM !== null && gwDepthM !== undefined) {
    if (typeof gwDepthM !== 'number' || !Number.isFinite(gwDepthM) || gwDepthM < 0) {
      throw new RangeError('gwDepthM must be >= 0');
    }
  }
  if (soilId !== null && soilId !== undefined) {
    if (typeof soilId !== 'string' || !SOILS[soilId]) {
      throw new RangeError(`Invalid soilId: ${soilId}`);
    }
  }
  if (stonePct !== null && stonePct !== undefined) {
    if (typeof stonePct !== 'number' || !Number.isFinite(stonePct) || stonePct < 0 || stonePct > 80) {
      throw new RangeError('stonePct must be in [0, 80]');
    }
  }
  const validProfile = validateProfile(profile);
  const validLayering = validateLayering(layering);

  const missing = [];
  if (gwDepthM === null || gwDepthM === undefined) {
    missing.push('gw');
  }
  if (soilId === null || soilId === undefined) {
    missing.push('soil');
  }
  if (validProfile === null) {
    missing.push('profile');
  }

  const warnings = [];
  if (gwDepthM !== null && gwDepthM !== undefined && gwDepthM < 1) {
    warnings.push('too_shallow');
  }

  let group = null;
  if (gwDepthM !== null && gwDepthM !== undefined) {
    if (gwDepthM > 3) {
      group = 'automorphic';
    } else if (gwDepthM >= 2) {
      group = 'semi';
    } else {
      group = 'hydromorphic';
    }
  }

  const hasGw = group !== null;
  const hasSoil = soilId !== null && soilId !== undefined;

  if (hasGw && hasSoil) {
    const col = soilColumnForGroup(group, soilId, stonePct, validProfile, validLayering);
    const index = GROUP_OFFSET[group] + col;
    const id = GMR_IDS[index];
    return {
      id,
      index,
      group,
      candidates: [id],
      missing,
      warnings,
    };
  }

  if (!hasGw && hasSoil) {
    const candidates = ['automorphic', 'semi', 'hydromorphic'].map((grp) => {
      const col = soilColumnForGroup(grp, soilId, stonePct, validProfile, validLayering);
      return GMR_IDS[GROUP_OFFSET[grp] + col];
    });
    return {
      id: null,
      index: null,
      group: null,
      candidates,
      missing,
      warnings,
    };
  }

  if (hasGw && !hasSoil) {
    const offset = GROUP_OFFSET[group];
    return {
      id: null,
      index: null,
      group,
      candidates: GMR_IDS.slice(offset, offset + 3),
      missing,
      warnings,
    };
  }

  return {
    id: null,
    index: null,
    group: null,
    candidates: [...GMR_IDS],
    missing,
    warnings,
  };
}

/**
 * Qualitative capillary contribution class for a field at 0.8 m root depth.
 * @param {object} field
 * @returns {'none'|'weak'|'good'}
 */
export function capillaryClass(field) {
  if (!field || typeof field !== 'object') {
    throw new RangeError('Missing or invalid field');
  }
  const soil = typeof field.soilId === 'string' ? SOILS[field.soilId] : null;
  if (!soil) {
    throw new RangeError(`Invalid field soilId: ${field.soilId}`);
  }
  const gwDepthM = field.gwDepthM ?? null;
  if (gwDepthM !== null && (typeof gwDepthM !== 'number' || !Number.isFinite(gwDepthM) || gwDepthM < 0)) {
    throw new RangeError('Field gwDepthM must be >= 0');
  }
  const profile = validateProfile(field.profile ?? null);
  const layering = validateLayering(field.layering ?? null);

  if (gwDepthM === null || gwDepthM > 3) {
    return 'none';
  }
  const cr = capillaryRise(soil, gwDepthM, 0.8, { profile, layering });
  if (cr === 0) {
    return 'none';
  }
  if (layering === 'heavier_below' || layering === 'layered' || cr < 1) {
    return 'weak';
  }
  return 'good';
}

/**
 * Look up Fergana surface irrigation norm (m3/ha) for a crop and GMR district.
 * @param {string} cropId
 * @param {string|null|undefined} gmrId
 * @param {string|null} [regionId] province, for its own 2022 norm where there is one
 * @returns {number|null}
 */
export function gmrNorm(cropId, gmrId, regionId = null) {
  if (typeof cropId !== 'string' || cropId.length === 0) {
    throw new RangeError('cropId must be a non-empty string');
  }
  if (gmrId === null || gmrId === undefined) {
    return null;
  }
  if (typeof gmrId !== 'string' || !GMR_INDEX.has(gmrId)) {
    throw new RangeError(`Invalid gmrId: ${gmrId}`);
  }
  const own = REGION_NORMS[regionId]?.[cropId]?.[GMR_INDEX.get(gmrId)];
  if (own) return own;
  const row = GMR_NORMS[cropId];
  return row ? row[GMR_INDEX.get(gmrId)] : null;
}
