import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildModel } from '../ui/model.mjs';
import { carryToPending } from '../ui/ledger.mjs';
import { escapeCsvCell } from '../ui/dom.mjs';

const start = '2026-04-10';
const base = { id:'q', name:'Dala', lat:40.78, lon:72.34, regionId:'andijon', cropId:'cotton', soilId:'silt_loam',
  soilAuto:false, stonePct:null, areaHa:5, shifts:null, startDate:start, waterSource:'canal', flowM3h:20, emitter:null };
const next = { ...base, startDate:'2027-04-04', stonePct:0 };
const planned = { ...base, pendingSeason:next, book:{seasons:[{start}],orders:[],supplier:'',point:'',pump:''} };

test('Reja saqlangach tuzatilgan joy va tuproq kelgusi mavsumga ham o‘tadi', () => {
  const edited = { ...planned, lat:40.65, lon:72.1, soilId:'sandy_loam', gwDepthM:2, gwSource:'measured' };
  const p = carryToPending(planned, edited).pendingSeason;
  assert.deepEqual([p.lat,p.lon,p.soilId,p.gwDepthM,p.gwSource,p.startDate,p.cropId],
    [40.65,72.1,'sandy_loam',2,'measured','2027-04-04','cotton']);
  assert.equal(planned.pendingSeason.lat, 40.78);
});

test('Kelgusi mavsum uchun ataylab tanlangan qiymat saqlanadi', () => {
  const own = { ...planned, pendingSeason:{ ...next, cropId:'maize', areaHa:3, flowM3h:35 } };
  const p = carryToPending(own, { ...own, areaHa:6, shifts:[{id:'a',areaHa:3},{id:'b',areaHa:3}], flowM3h:25, soilId:'clay_loam', cropId:'onion' }).pendingSeason;
  assert.deepEqual([p.cropId,p.areaHa,p.shifts,p.flowM3h,p.soilId], ['maize',3,null,35,'clay_loam']);
});

test('Rejasiz dala va bekor qilingan reja o‘zgarmaydi', () => {
  const edited = { ...base, lat:40.6 };
  assert.equal(carryToPending(base, edited), edited);
  const cancelled = { ...planned, pendingSeason:null };
  assert.equal(carryToPending(planned, cancelled), cancelled);
});

test('Faqat soat yozilgan eski sug‘orish to‘liq sug‘orish deb olinmaydi', () => {
  const need = (extra) => buildModel({ field:{...base}, today:'2026-07-15', events:[
    {id:'m',fieldId:'q',type:'moisture',date:'2026-07-13',level:'dry'}, ...extra] }).rec.volumeM3;
  const run = {id:'i',fieldId:'q',type:'irrigation',date:'2026-07-14',hours:1};
  assert.ok(Math.abs(need([run]) - need([{...run,m3:20}])) < 1e-6);
  assert.ok(need([run]) > need([{...run,hours:24}]));
});

test('v42: samaradorlik, sarf va joy hududi rejaga to‘g‘ri o‘tadi', () => {
  const now = { ...planned, eu:0.85, pendingSeason:{ ...next, eu:0.9 } };
  const p = carryToPending(now, { ...now, flowM3h:30 }).pendingSeason;
  assert.deepEqual([p.flowM3h, p.eu], [30, 0.9]);
  const other = { ...planned, pendingSeason:{ ...next, lat:40.7, lon:72.2 } };
  const q = carryToPending(other, { ...other, lat:41, lon:71.67, regionId:'namangan' }).pendingSeason;
  assert.deepEqual([q.lat, q.lon, q.regionId], [40.7, 72.2, 'andijon']);
});

test('v42: CSV katagidagi matn formula bo‘lib ishlamaydi, son o‘zgarmaydi', () => {
  assert.equal(escapeCsvCell('=1+1'), "'=1+1");
  assert.equal(escapeCsvCell('@x;y'), `"'@x;y"`);
  assert.equal(escapeCsvCell(-2.5), '-2.5');
  assert.equal(escapeCsvCell('A-2'), 'A-2');
});
