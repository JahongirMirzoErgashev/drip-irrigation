// Hydromodule zoning map of the Fergana valley (Andijon, Namangan, Farg'ona), a copy of the contours on
// fergana-gmr.uz as a grid of 0.001 degrees (about 85 x 110 m). See docs/ENGINE2.md, B27.
const GMR_IDS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX'];

// The map gives a class, the water balance needs a depth. These values keep the season's water at or above the
// official norm of the zone: a wrong class must not leave the crop dry.
const GROUNDWATER = [
  { id: '3+', depthM: 3.5, textUz: '3 m dan chuqur' },
  { id: '2-3', depthM: 2.5, textUz: '2–3 m' },
  { id: '1-2', depthM: 1.8, textUz: '1–2 m' },
];

const SOIL_OF_CODE = {
  S: 'sand', LS: 'sandy_loam', SL: 'sandy_loam', 'SL/L': 'light_loam', 'L/ZS': 'light_loam', L: 'loam', CL: 'loam',
  ZL: 'silt_loam', 'ZL/L': 'silt_loam', ZCL: 'silty_clay_loam', 'CL/L': 'silty_clay_loam', 'CL/ZC': 'silty_clay_loam', ZC: 'clay',
};

/** Groundwater class text for a stored map depth, null for any other depth. */
export const mapDepthText = (depthM) => GROUNDWATER.find((g) => g.depthM === depthM)?.textUz ?? null;

/** Read the run-length bytes (pairs of varints: class, length) into a lookup by place. */
export function openGmrMap(meta, bytes) {
  const { west, south, step, nx, ny, soils, districts, table } = meta;
  const rowStart = new Uint32Array(ny + 1);
  let pos = 0;
  const varint = () => {
    let value = 0;
    let shift = 0;
    let byte;
    do {
      if (pos >= bytes.length) throw new RangeError('GMR map is cut short');
      byte = bytes[pos++];
      value |= (byte & 127) << shift;
      shift += 7;
    } while (byte & 128);
    return value;
  };
  for (let y = 0; y < ny; y += 1) {
    rowStart[y] = pos;
    let x = 0;
    while (x < nx) {
      if (varint() > table.length) throw new RangeError('GMR map has an unknown class');
      x += varint();
    }
    if (x !== nx) throw new RangeError('GMR map row has a wrong length');
  }
  if (pos !== bytes.length) throw new RangeError('GMR map has extra bytes');

  function classAt(x, y) {
    if (x < 0 || y < 0 || x >= nx || y >= ny) return 0;
    pos = rowStart[y];
    let end = 0;
    let value;
    do {
      value = varint();
      end += varint();
    } while (end <= x);
    return value;
  }

  return {
    /** Zone, soil and groundwater class at a place; null outside the map. */
    at(lat, lon) {
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
      const x = Math.floor((lon - west) / step);
      const y = Math.floor((lat - south) / step);
      const value = classAt(x, y);
      if (!value) return null;
      const [zone, soil, surveyed, district] = table[value - 1];
      const near = [[-1, 0], [1, 0], [0, -1], [0, 1]].map(([dx, dy]) => classAt(x + dx, y + dy));
      const code = soils[soil - 1] ?? null;
      const groundwater = GROUNDWATER[Math.floor((zone - 1) / 3)];
      return {
        gmr: GMR_IDS[zone - 1],
        soilCode: code,
        soilId: SOIL_OF_CODE[code] ?? null,
        gwClass: groundwater.id,
        gwText: groundwater.textUz,
        gwDepthM: groundwater.depthM,
        surveyed: surveyed === 1, // measured on irrigated land; elsewhere the site itself estimated it
        edge: near.some((v) => v && table[v - 1][0] !== zone), // a neighbouring zone is within about 100 m
        district: districts[district - 1]?.[0] ?? null,
        regionId: districts[district - 1]?.[1] ?? null,
      };
    },
  };
}
