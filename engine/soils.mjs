export const SOILS = Object.freeze({
  sand: Object.freeze({
    id: 'sand',
    nameUz: 'Qum',
    fc: 0.12,
    wp: 0.045,
    crClass: 1,
    ksat: 500,
  }),
  sandy_loam: Object.freeze({
    id: 'sandy_loam',
    nameUz: 'Qumloq',
    fc: 0.23,
    wp: 0.11,
    crClass: 1,
    ksat: 500,
  }),
  light_loam: Object.freeze({
    id: 'light_loam',
    nameUz: 'Yengil qumoq',
    fc: 0.24,
    wp: 0.115,
    crClass: 2,
    ksat: 250,
  }),
  loam: Object.freeze({
    id: 'loam',
    nameUz: 'O\u2018rta qumoq',
    fc: 0.25,
    wp: 0.12,
    crClass: 2,
    ksat: 250,
  }),
  silt_loam: Object.freeze({
    id: 'silt_loam',
    nameUz: 'Changli qumoq (bo\u2018z tuproq)',
    fc: 0.29,
    wp: 0.15,
    crClass: 2,
    ksat: 250,
  }),
  silty_clay_loam: Object.freeze({
    id: 'silty_clay_loam',
    nameUz: 'Og\u2018ir qumoq',
    fc: 0.335,
    wp: 0.205,
    crClass: 4,
    ksat: 25,
  }),
  clay: Object.freeze({
    id: 'clay',
    nameUz: 'Gil (soz)',
    fc: 0.36,
    wp: 0.22,
    crClass: 4,
    ksat: 25,
  }),
});

function resolveSoil(soil) {
  const s = typeof soil === 'string' ? SOILS[soil] : soil;
  if (!s || typeof s !== 'object') {
    throw new RangeError('Missing or invalid soil');
  }
  if (
    typeof s.fc !== 'number' ||
    !Number.isFinite(s.fc) ||
    typeof s.wp !== 'number' ||
    !Number.isFinite(s.wp) ||
    s.fc <= s.wp ||
    s.wp < 0 ||
    s.fc > 1
  ) {
    throw new RangeError('Invalid soil FC/WP');
  }
  if (typeof s.ksat !== 'number' || !Number.isFinite(s.ksat) || s.ksat <= 0) {
    throw new RangeError('Invalid soil ksat');
  }
  return s;
}

const VALID_PROFILES = new Set(['deep', 'medium', 'thin']);
const VALID_LAYERINGS = new Set(['uniform', 'lighter_below', 'heavier_below', 'layered', 'gravel_below']);

/**
 * Potential capillary rise (mm/day) using AquaCrop 7.2 Table 3.7b.
 * Returns 0 if gwDepthM is null/undefined. Caller caps at 30% of ETc.
 * When `opts` is provided, applies v2 profile/layering and sandy soil 1 m cutoffs.
 * @param {object|string} soil
 * @param {number|null|undefined} gwDepthM
 * @param {number} rootM
 * @param {{ profile?: string|null, layering?: string|null }|null} [opts]
 * @returns {number}
 */
export function capillaryRise(soil, gwDepthM, rootM, opts) {
  const s = resolveSoil(soil);
  if (typeof rootM !== 'number' || !Number.isFinite(rootM) || rootM <= 0) {
    throw new RangeError('Invalid rootM');
  }
  const hasOpts = opts !== undefined && opts !== null;
  let profile = null;
  let layering = null;
  if (hasOpts) {
    if (typeof opts !== 'object') {
      throw new RangeError('Invalid capillaryRise options');
    }
    if (opts.profile !== null && opts.profile !== undefined) {
      if (!VALID_PROFILES.has(opts.profile)) {
        throw new RangeError(`Invalid soil profile: ${opts.profile}`);
      }
      profile = opts.profile;
    }
    if (opts.layering !== null && opts.layering !== undefined) {
      if (!VALID_LAYERINGS.has(opts.layering)) {
        throw new RangeError(`Invalid soil layering: ${opts.layering}`);
      }
      layering = opts.layering;
    }
  }
  if (gwDepthM === null || gwDepthM === undefined) {
    return 0;
  }
  if (typeof gwDepthM !== 'number' || !Number.isFinite(gwDepthM) || gwDepthM < 0) {
    throw new RangeError('Invalid groundwater depth');
  }

  const K = s.ksat;
  const lnK = Math.log(K);
  let a;
  let b;
  const cls = String(s.crClass);
  if (cls === 'class1' || cls === '1') {
    a = -0.3112 - 1e-5 * K;
    b = -1.4936 + 0.2416 * lnK;
  } else if (cls === 'class2' || cls === '2') {
    a = -0.4986 + 9e-5 * K;
    b = -2.1320 + 0.4778 * lnK;
  } else if (cls === 'class4' || cls === '4') {
    a = -0.6366 + 8e-4 * K;
    b = -1.9165 + 0.7063 * lnK;
  } else {
    throw new RangeError(`Invalid soil capillary class: ${s.crClass}`);
  }

  const z = Math.max(0.1, gwDepthM - rootM / 2);
  let factor = 1;
  if (hasOpts) {
    if (
      layering === 'gravel_below' ||
      ((profile === 'thin' || profile === 'medium') && z > 1.0) ||
      ((s.id === 'sand' || s.id === 'sandy_loam') && z > 1.0)
    ) {
      factor = 0;
    } else if (layering === 'heavier_below' || layering === 'layered') {
      factor = 0.5;
    }
  }
  if (factor === 0) {
    return 0;
  }
  const cr = Math.exp((Math.log(z) - b) / a);
  if (!Number.isFinite(cr)) {
    throw new RangeError('Capillary rise computation overflow');
  }
  return cr * factor;
}
