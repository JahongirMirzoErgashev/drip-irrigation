import test from 'node:test';
import assert from 'node:assert/strict';
import { hoursText, buildIcs } from '../engine/index.mjs';
import { formatM3 } from '../ui/dom.mjs';
import { compareStation } from '../ui/station.mjs';
import { matches, seasonTotals, newSeason, seasonEnd, overlap, conflicts, validBook } from '../ui/ledger.mjs';
import { validPolygon, polygonFeature, polygonArea } from '../ui/boundary.mjs';
import { parseAndValidateBackup, buildBackupPayload } from '../ui/storage.mjs';
import { loadLive } from '../ui/live.mjs';

const order = {
  season: '2026-04-15',
  from: '2026-07-25',
  to: '2026-08-03',
  updated: '2026-07-15',
  supplier: 'Xizmat',
  point: 'Kanal',
  status: 'Suv olindi',
  m3: 850,
  approved: 800,
  received: 750,
};
const book = {
  pump: 'A',
  supplier: 'Xizmat',
  point: 'Kanal',
  seasons: [{ start: order.season, limit: 2500, kg: 1000 }],
  orders: [order],
};
const field = {
  id: 'a',
  name: 'Sinov',
  startDate: order.season,
  regionId: 'andijon',
  cropId: 'cotton',
  areaHa: 1,
  lat: 40.81,
  lon: 72.36,
  soilId: 'silt_loam',
  waterSource: 'canal',
  book,
};
const polygon = [
  [72.36, 40.811],
  [72.361, 40.811],
  [72.361, 40.812],
  [72.36, 40.812],
];
const event = {
  type: 'irrigation',
  fieldId: 'a',
  id: 'i',
  date: '2026-07-15',
  m3: 80,
  meterBefore: 101,
  meterAfter: 181,
  planM3: 85,
  reason: 'Sinov',
};
test('Kichik muddat va hajm nolga tushmaydi', () => {
  assert.equal(hoursText(0.5 / 20), '1 daqiqa 30 soniya');
  assert.equal(hoursText(454.1 / 20), '22 soat 42 daqiqa');
  assert.equal(formatM3(0.04), '40 litr');
  assert.equal(hoursText(0), '0 daqiqa');
});
test('Kalendar reja vaqtini oladi va noma’lum muddatni yasamaydi', () => {
  const ics = buildIcs({
    fieldId: 'a',
    fieldName: 'Dala',
    now: '2026-07-15T00:00:00Z',
    items: [
      { date: event.date, time: '07:00', hours: 22.7036, m3: 454.1 },
      { date: '2026-07-18', hours: null, m3: 1 },
    ],
  });
  assert.match(ics, /DTSTART:20260715T020000Z/);
  assert.match(ics, /DTEND:20260716T004200Z/);
  assert.equal(ics.match(/DTEND/g).length, 1);
});
test('Joriy mavsum va to‘liq tarix ajratiladi', () => {
  const past = { ...event, date: '2025-07-12' };
  assert(!matches(past, field, 'season'));
  assert(matches(past, field, 'all'));
  assert(matches(past, field, '2025'));
  assert.deepEqual(seasonTotals(field, [event, past, { ...event, fieldId: 'b' }]), {
    used: 80,
    approved: 800,
    received: 750,
    plan: 85,
    actual: 80,
    compared: 1,
  });
});
test('Takroriy ekin avvalgi mavsumni yopadi', () => {
  const next = newSeason(field, '2026-08-01');
  assert.equal(seasonEnd({ ...field, book: next }), '2026-07-31');
  assert.equal(next.seasons[0].limit, 2500);
  assert.equal(seasonTotals({ ...field, book: next, startDate: '2026-08-01' }, [event]).received, 0);
});
test('Davrlar kesishishi aniqlanadi', () => {
  assert.equal(overlap(book.orders, { from: order.to, to: '2026-08-12' }), order);
  assert(!overlap(book.orders, { from: '2026-08-04', to: '2026-08-13' }));
  assert(!validBook({ ...book, orders: [{ ...order, m3: -3 }] }));
});
test('Bir nasosga ulangan turli dalalardagi vaqtlar', () => {
  const run = { id: 'a', pump: 'p', start: '2026-07-15T23:00', end: '2026-07-16T03:00' };
  assert.deepEqual(
    [...conflicts([run, { ...run, id: 'b', start: '2026-07-16T02:59' }, { ...run, id: 'c', pump: 'q' }])],
    ['a', 'b'],
  );
  assert.equal(conflicts([run, { ...run, id: 'b', start: run.end, end: '2026-07-16T04:00' }]).size, 0);
});
test('Kontur tekshiriladi va GeoJSON halqasi yopiladi', () => {
  assert(validPolygon(polygon));
  assert(!validPolygon([polygon[0], polygon[2], polygon[1], polygon[3]]));
  assert(polygonArea(polygon) > 0.9 && polygonArea(polygon) < 1);
  assert.deepEqual(polygonFeature(polygon).geometry.coordinates[0].at(-1), polygon[0]);
});
test('Yangi zaxira va eski zaxira tiklanadi', () => {
  for (const f of [
    { ...field, boundary: polygon, satellite: true },
    { ...field, book: undefined },
  ]) {
    const payload = buildBackupPayload({ fields: [f], events: [event] });
    const r = parseAndValidateBackup(JSON.stringify(payload), [{ id: 'andijon' }]);
    assert(r.ok, r.error);
    assert.deepEqual(r.fields[0].book, f.book);
    assert.deepEqual(r.fields[0].boundary, f.boundary);
    assert.equal(r.events[0].planM3, 85);
    assert.equal(r.events[0].reason, 'Sinov');
  }
});
test('Stansiya og‘ishi va mutlaq xato alohida chiqadi', () => {
  const csv = 'sana,viloyat,model,stansiya\n2026-07-02,andijon,10,8\n2026-07-03,andijon,5,6';
  const [r] = compareStation(csv);
  assert.equal(r.error, 1.5);
  assert.equal(r.bias, 0.5);
  assert(Math.abs(r.corrected - 1.1) < 0.0001);
  assert.throws(() => compareStation(csv + '\n2026-07-02,andijon,1,1'));
});
test('Viloyat markazi yoki roziliksiz nuqta uchun yo‘ldosh so‘ralmaydi', async () => {
  for (const f of [
    { ...field, satellite: true },
    { ...field, lat: 40.844, satellite: false },
  ]) {
    const urls = [];
    await loadLive(f, {
      force: true,
      today: '2026-07-15',
      fetch: async (url) => {
        urls.push(url);
        return { ok: false, status: 404 };
      },
      soilDelayMs: 0,
    });
    assert(!urls.some((url) => url.includes('planetarycomputer')));
  }
});
