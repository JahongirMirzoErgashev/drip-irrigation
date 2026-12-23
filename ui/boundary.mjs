import { el, formatNum, clear } from './dom.mjs';
import { fold } from './ledger.mjs';

export function polygonArea(p) {
  if (p.length < 3) return 0;
  const [x, y] = p[0];
  let twice = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i],
      b = p[(i + 1) % p.length];
    twice += (a[0] - x) * (b[1] - y) - (a[1] - y) * (b[0] - x);
  }
  return (Math.abs(twice) * 111195 ** 2 * Math.cos((y * Math.PI) / 180)) / 20000;
}
const point = (p) =>
  Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 85;
export function validPolygon(p) {
  if (
    !Array.isArray(p) ||
    p.length < 3 ||
    p.length > 150 ||
    !p.every(point) ||
    new Set(p.map(String)).size !== p.length
  )
    return false;
  const area = polygonArea(p);
  if (!(area >= 0.0001 && area <= 100000)) return false;
  const side = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
  for (let i = 0; i < p.length; i++)
    for (let j = i + 2; j < p.length; j++) {
      if (i === 0 && j === p.length - 1) continue;
      const [a, b, c, d] = [p[i], p[i + 1], p[j], p[(j + 1) % p.length]];
      const apart = [0, 1].some(
        (k) => Math.max(a[k], b[k]) < Math.min(c[k], d[k]) || Math.max(c[k], d[k]) < Math.min(a[k], b[k]),
      );
      if (!apart && side(a, b, c) * side(a, b, d) <= 0 && side(c, d, a) * side(c, d, b) <= 0) return false;
    }
  return true;
}
export function shapeKey(f) {
  return JSON.stringify([!!f.satellite, f.boundary || null]);
}
export function polygonFeature(p) {
  return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[...p, p[0]]] } };
}
export function boundaryEditor(ctx, f) {
  let pts = [...(f.boundary || [])],
    map,
    layer;
  const area = el('p', { className: 'field-hint', 'aria-live': 'polite' });
  const coords = el('textarea', {
    id: 'polygon-coords',
    rows: 5,
    placeholder: '40.8110 72.3640\n40.8120 72.3650\n40.8100 72.3650',
  });
  const host = el('div', { className: 'plot-map', hidden: true });
  const toggle = el('input', { type: 'checkbox', id: 'use-satellite', checked: f.satellite === true });
  function draw(sync = true) {
    if (sync) coords.value = pts.map(([x, y]) => y + ' ' + x).join('\n');
    area.textContent =
      pts.length +
      ' nuqta · ' +
      (validPolygon(pts)
        ? formatNum(polygonArea(pts), 4) + ' ga. Hisobdagi maydon ' + formatNum(f.areaHa, 4) + ' ga.'
        : 'Kamida 3 ta kesishmaydigan nuqta kerak.');
    if (!map) return;
    layer.clearLayers();
    const path = pts.filter(point).map(([x, y]) => [y, x]);
    window.L.polygon(path, { color: '#086547', weight: 3, interactive: false }).addTo(layer);
    path.forEach((pos) =>
      window.L.circleMarker(pos, {
        radius: 4,
        fillOpacity: 1,
        color: '#173e36',
        fillColor: '#dcff8f',
        interactive: false,
      }).addTo(layer),
    );
  }
  const btn = (text, onClick) => el('button', { type: 'button', className: 'btn', text, onClick });
  const open = btn('Xaritani ochish', async () => {
    ctx.keepOpen(true);
    if (map) {
      map.invalidateSize();
      return;
    }
    try {
      open.disabled = true;
      await import('./vendor/leaflet.js');
      if (!host.isConnected) return;
      const L = window.L;
      host.hidden = false;
      map = L.map(host, { scrollWheelZoom: false, maxZoom: 19 }).setView(
        [f.lat, f.lon],
        ctx.isRegionCentre(f.lat, f.lon) ? 11 : 17,
      );
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        maxZoom: 19,
      }).addTo(map);
      layer = L.layerGroup().addTo(map);
      map.on('click', ({ latlng }) => {
        if (pts.length >= 150) return;
        pts.push([+latlng.lng.toFixed(6), +latlng.lat.toFixed(6)]);
        draw();
      });
      if (validPolygon(pts))
        map.fitBounds(
          pts.map(([x, y]) => [y, x]),
          { padding: [20, 20] },
        );
      draw();
    } catch {
      ctx.showBanner('Xarita ochilmadi. Nuqtalarni qo‘lda kiritishingiz mumkin.');
    } finally {
      open.disabled = false;
    }
  });
  coords.addEventListener('input', () => {
    pts = coords.value.trim()
      ? coords.value
          .trim()
          .split(/\n/)
          .map((row) =>
            row
              .trim()
              .split(/[,;\s]+/)
              .map(Number)
              .reverse(),
          )
      : [];
    draw(false);
  });
  const save = btn('Chegarani va tahlilni saqlash', () => {
    if (pts.length && !validPolygon(pts))
      return ctx.showBanner('Nuqtalarni tekshiring. Chegara o‘zini kesmasin, 3–150 ta nuqta kiriting.');
    if (toggle.checked && !pts.length && ctx.isRegionCentre(f.lat, f.lon))
      return ctx.showBanner('Avval dala chegarasini chizing yoki aniq joyni kiriting.');
    const changes = { boundary: pts.length ? pts : null, satellite: toggle.checked };
    if (pts.length) {
      const center = [0, 1].map((k) => pts.reduce((a, p) => a + p[k], 0) / pts.length);
      const [lon, lat] = center;
      if (Math.hypot(lon - f.lon, lat - f.lat) > 0.0001) {
        if (
          !window.confirm(
            'Dala nuqtasi kontur markaziga ko‘chadi. Tuproq, sizot suvi va hisob maydonini Tahrirlash bo‘limida tekshiring. Davom etasizmi?',
          )
        )
          return;
        const nearest = ctx.regions
          .slice()
          .sort((a, b) => Math.hypot(a.lat - lat, a.lon - lon) - Math.hypot(b.lat - lat, b.lon - lon))[0];
        Object.assign(changes, { lat, lon, regionId: nearest?.id || f.regionId, soilAuto: false });
        if (f.gwSource === 'map') Object.assign(changes, { gwSource: null, gwDepthM: null });
      }
    }
    if (ctx.patchField(f.id, changes)) {
      ctx.keepOpen(false);
      ctx.showBanner('Dala joyi saqlandi. Hisob maydoni o‘zgarmadi.', 'ok');
    }
  });
  draw();
  return fold(
    'Dala chegarasi va yo‘ldosh',
    el(
      'div',
      { className: 'form-stack', onInput: () => ctx.keepOpen(true) },
      el('p', {
        className: 'field-hint',
        text: 'Xaritani ochsangiz, OpenStreetMap ko‘rilgan hududni oladi. Dala burchaklarini ketma-ket bosing. Maydon o‘lchovi taxminiy.',
      }),
      open,
      host,
      area,
      btn('Oxirgi nuqtani qaytarish', () => {
        ctx.keepOpen(true);
        pts.pop();
        draw();
      }),
      el('label', { for: 'polygon-coords', text: 'Har qatorda kenglik va uzunlik (nuqta bilan)' }),
      coords,
      el('label', { className: 'check-row', for: 'use-satellite' }, toggle, 'Yo‘ldosh tahlilini yoqish'),
      el('p', {
        className: 'field-hint',
        text: 'Yoqilganda Microsoft Planetary Computer xizmatiga aniq nuqta va kontur yuboriladi. Kontursiz hisobda nuqta atrofidagi taxminiy kvadrat olinadi.',
      }),
      save,
    ),
  );
}
