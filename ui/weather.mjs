import * as engine from '../engine/index.mjs';

function bundledClimateRegions() {
  const table = engine.CLIMATE_BY_ID;
  if (table && typeof table === 'object') {
    const list = Object.values(table);
    if (list.length > 0) return list;
  }
  return null;
}

export async function loadClimateRegions() {
  try {
    const res = await fetch('./data/climate.json', { cache: 'no-cache' });
    if (!res.ok) {
      throw new Error('Viloyatlar iqlim ma’lumoti yuklanmadi.');
    }
    const data = await res.json();
    if (!Array.isArray(data) || data.length === 0) {
      throw new Error('Iqlim ma’lumoti bo‘sh.');
    }
    return data;
  } catch (err) {
    const fallback = bundledClimateRegions();
    if (fallback) return fallback;
    throw err;
  }
}

export function findNearestRegion(lat, lon, regions) {
  if (!Array.isArray(regions) || regions.length === 0) return null;
  let best = regions[0];
  let bestDist = Infinity;
  for (const r of regions) {
    const dLat = r.lat - lat;
    const dLon = r.lon - lon;
    const dist = dLat * dLat + dLon * dLon;
    if (dist < bestDist) {
      bestDist = dist;
      best = r;
    }
  }
  return best;
}
