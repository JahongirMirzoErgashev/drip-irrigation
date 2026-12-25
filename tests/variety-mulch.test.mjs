import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COTTON_MATURITY, CROPS, addDays, cropState, etcFor, thermalStages } from '../engine/index.mjs';
import { buildModel } from '../ui/model.mjs';
import { buildBackupPayload, parseAndValidateBackup } from '../ui/storage.mjs';

const start = '2026-04-15';
const base = { id: 'q', name: 'Dala', lat: 40.78, lon: 72.34, regionId: 'andijon', cropId: 'cotton', soilId: 'silt_loam',
  soilAuto: false, stonePct: null, areaHa: 1, shifts: null, startDate: start, waterSource: 'canal', flowM3h: 20, emitter: null };
const exportBackup = (field) => JSON.stringify(buildBackupPayload({ fields: [field], events: [] }));
const parseBackup = (json) => parseAndValidateBackup(json, [{ id: 'andijon', name: 'Andijon', lat: 40.81, lon: 72.36 }], '2026-07-15').fields[0];
const sum = (a) => a.reduce((x, y) => x + y, 0);
const days = (maturity) => sum(thermalStages({ cropId: 'cotton', startDate: start, regionId: 'andijon', maturity }).stageDays);
const factor = (day, crop = 'cotton') => {
  const c = CROPS[crop], s = cropState(c, start, addDays(start, day));
  return etcFor({ mulch: true }, c, s, 6) / etcFor({ mulch: false }, c, s, 6);
};

test('Nav tanlansa mavsum uzunligi o‘zgaradi: tezpishar < o‘rtapishar < kechpishar', () => {
  assert.deepEqual(['early', 'mid', 'late'].map(days), [142, 150, 180]);
  assert.equal(days(null), 180);
  for (const m of Object.values(COTTON_MATURITY)) assert.ok(m.stageDays.every((d) => Number.isInteger(d) && d > 0));
});

test('Nav boshqa ekinga ta’sir qilmaydi, noto‘g‘ri nav rad etiladi', () => {
  const maize = (maturity) => thermalStages({ cropId: 'maize', startDate: start, regionId: 'andijon', maturity }).stageDays;
  assert.deepEqual(maize('early'), maize(null));
  assert.throws(() => days('juda-tez'), RangeError);
});

test('Suv ko‘saklar ochila boshlagandan keyin, 50% ochilishga yaqin to‘xtaydi', () => {
  for (const [m, passport] of [['early', 112], ['mid', 119]]) {
    const { stageDays } = thermalStages({ cropId: 'cotton', startDate: start, regionId: 'andijon', maturity: m });
    const stop = sum(stageDays) - CROPS.cotton.stopDaysBeforeEnd;
    const opening = sum(stageDays.slice(0, 3));
    const half = passport + 10; // passport days run from emergence to 50% open bolls
    assert.ok(opening < half && stop >= opening && stop <= half, `${m}: ${opening} ${stop} ${half}`);
  }
});

test('Ilova: nav ko‘rsatilmasa o‘rtapishar, ko‘rsatilsa o‘sha nav olinadi', () => {
  const end = (maturity) => buildModel({ field: { ...base, maturity }, today: '2026-07-15', events: [] }).field.stages.starts.end;
  assert.equal(end(undefined), end('mid'));
  assert.equal(end(null), end('mid'));
  assert.ok(end('early') < end('mid') && end('mid') < end('late'));
});

test('Fermer ko‘rgan davr navdan ustun turadi', () => {
  const observed = [{ date: '2026-08-20', stage: 'late' }];
  const s = thermalStages({ cropId: 'cotton', startDate: start, regionId: 'andijon', maturity: 'early', observed });
  assert.equal(s.starts.late, '2026-08-20');
});

test('Nav zaxirada saqlanadi, buzuq qiymat dalani o‘chirmaydi', () => {
  assert.equal(parseBackup(exportBackup({ ...base, maturity: 'early' })).maturity, 'early');
  assert.equal(parseBackup(exportBackup(base)).maturity, null);
  assert.equal(parseBackup(exportBackup({ ...base, maturity: 'xato' })).maturity, null);
});

test('Plyonka: g‘o‘zada boshida 20%, barg yopilgach 2%, oxirida 5% tejaydi', () => {
  assert.ok(Math.abs(factor(10) - 0.80) < 1e-9);
  assert.ok(Math.abs(factor(110) - 0.98) < 1e-9);
  assert.ok(Math.abs(factor(179) - 0.95) < 1e-9);
  let prev = 0;
  for (let d = 34; d <= 95; d += 1) { const f = factor(d); assert.ok(f >= prev - 1e-9 && f <= 0.98 + 1e-9); prev = f; }
});

test('Plyonka: sabzavotda FAO-56 o‘rtachasi (20%) qoladi', () => {
  for (const c of ['tomato', 'cucumber', 'melon', 'potato', 'maize']) for (const d of [5, 60, 90]) assert.ok(Math.abs(factor(d, c) - 0.80) < 1e-9);
});

test('Gullash, ochilish va terim sanalari ham navga qarab siljiydi va fazalarga mos', () => {
  const read = (maturity) => {
    const m = buildModel({ field: { ...base, maturity }, today: '2026-06-01', events: [] });
    return { late: m.field.stages.starts.late, by: Object.fromEntries(m.milestones.map((x) => [x.code, x.from])) };
  };
  const [early, mid, late] = ['early', 'mid', 'late'].map(read);
  for (const code of ['flower', 'boll_open', 'ready']) assert.ok(early.by[code] < mid.by[code] && mid.by[code] < late.by[code], code);
  for (const v of [early, mid, late]) assert.equal(v.by.boll_open, v.late);
});
