import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildIcs, shiftSchedule } from '../engine/index.mjs';
import { buildModel } from '../ui/model.mjs';
import { loadLive } from '../ui/live.mjs';
import { conflicts, remainingRequests, seasonTotals, seasonEnd, newSeason } from '../ui/ledger.mjs';
import { buildBackupPayload, parseAndValidateBackup, prepareExport, engineEvents } from '../ui/storage.mjs';

const today = '2026-07-15';
const start = '2026-04-15';
const book = { seasons: [{start, limit:2500}], orders:[], pump:'A', supplier:'S', point:'P' };
const f = { id:'a', name:'Dala', lat:40.8, lon:72.35, regionId:'andijon', cropId:'cotton',
  soilId:'silt_loam', areaHa:1, waterSource:'canal', startDate:start, startHour:21, flowM3h:30, book };
const dry = {id:'e',fieldId:f.id,type:'moisture',date:today,level:'dry'};
const irrigation = {id:'i',fieldId:f.id,type:'irrigation',date:today,m3:40,meterBefore:10,meterAfter:50};
const closed = {...f,book:{...book,seasons:[{start,end:'2026-07-14'}]}};
const restore = (fields,events) => parseAndValidateBackup(
  JSON.stringify(buildBackupPayload({fields,events})),[{id:'andijon'}],today);

test('01. Nasos rejasiga mavsum chegarasi uzatiladi',()=>{
  const model=buildModel({today,field:closed,events:[dry]});
  assert.equal(model.bridgeField().seasonEnd,'2026-07-14');
  assert.equal(model.rec.status,'season_ended');
  assert.deepEqual(model.shiftPlan,[]);
});

test('02. Tomizgichlar va o‘lchangan doimiy oqim alohida hisoblanadi',()=>{
  const field={...f,flowM3h:null,emitter:{lph:2,rowSpacingM:1,emitterSpacingM:0.5},
    shifts:[{id:'a',name:'A',areaHa:0.25},{id:'b',name:'B',areaHa:0.75}]};
  const runs=flowM3h=>shiftSchedule({field:{...field,flowM3h},perDay:[{date:today,m3:40}]})[0].runs;
  assert.deepEqual(runs(null).map(r=>[r.m3,r.hours]),[[10,1],[30,1]]);
  assert.deepEqual(runs(20).map(r=>r.hours),[0.5,1.5]);
});

test('03. Yakuniy soat va yetishmagan suv bir xil hisoblanadi',()=>{
  const field={...f,maturity:'late',book:{...book,seasons:[{start,end:today}]}};
  const model=buildModel({today,field,events:[dry]});
  assert.equal(model.rec.volumeM3,90);
  assert.ok(Math.abs(model.rec.unmetM3 - 440.69219)<0.001);
  assert.equal(model.plan.irrigations[0].m3,90);
  assert.equal(model.shiftPlan[0].runs.at(-1).end,'2026-07-16T00:00');
  assert.throws(()=>shiftSchedule({field:model.bridgeField(),perDay:[{date:today,m3:91}]}));
});

test('05. Dala va yozuv ID lari takrorlanmaydi',()=>{
  assert.equal(restore([f,{...f,name:'B'}],[]).ok,false);
  assert.equal(restore([f],[dry,{...dry,level:'wet'}]).ok,false);
});

test('06. Hudud va hafta kunlari jim almashtirilmaydi',()=>{
  for(const change of [{regionId:'other'},{waterDays:[7]},{waterDays:[1,-1]},{waterDays:[]}]){
    assert.equal(restore([{...f,...change}],[]).ok,false);
  }
  assert.ok(restore([{...f,waterDays:[0,6]}],[]).ok);
});

test('07. Kelajakdagi ish sarfga ham, importga ham kirmaydi',()=>{
  const future={...irrigation,date:'2026-07-20'};
  assert.equal(restore([f],[future]).ok,false);
  assert.equal(seasonTotals(f,[future],today).used,0);
});

test('08. Hozirgi oqim eski suv hajmini o‘zgartirmaydi',()=>{
  const event={id:'m',fieldId:f.id,type:'irrigation',date:today,minutes:60};
  for(const flowM3h of [15,30,60]){
    assert.equal(seasonTotals({...f,flowM3h},[event],today).used,0);
    assert.equal(seasonTotals({...f,flowM3h},[{...event,flowAtTime:40}],today).used,40);
  }
  assert.ok(engineEvents([event])[0].unknownVolume);
});

test('09. Bitta hisoblagichdagi kesishuv va turli hisoblagichlar',()=>{
  const other={...irrigation,id:'b',meterBefore:40,meterAfter:80};
  assert.equal(restore([f],[irrigation,other]).ok,false);
  assert.equal(seasonTotals(f,[irrigation,other],today).used,70);
  assert.equal(engineEvents([irrigation,other]).reduce((s,e)=>s+e.m3,0),70);
  assert.ok(restore([f],[irrigation,{...other,meterId:'B'}]).ok);
  assert.ok(restore([f],[irrigation,{...other,meterBefore:50,meterAfter:90}]).ok);
});

test('10. Zaxira saqlashdan oldin qayta ochib tekshiriladi',()=>{
  const data={fields:[f],events:[irrigation,{...irrigation,id:'b'}]};
  const raw=prepareExport(data,[],today);
  assert.equal(raw.ok,false);
  assert.equal(JSON.parse(raw.json).events.length,2);
  const good=prepareExport({...data,events:[irrigation]},[],today);
  assert.ok(good.ok && parseAndValidateBackup(good.json,[],today).ok);
});

test('11. Chegaradan keyingi buyurtma yopiq mavsum limitiga kirmaydi',()=>{
  const order={season:start,status:'Suv olindi',approved:800,received:750,receivedOn:today,
    from:'2026-07-25',to:'2026-08-03'};
  const totals=seasonTotals({...closed,book:{...closed.book,orders:[order]}},[],today);
  assert.equal(totals.approved,0);
  assert.equal(totals.received,0);
});

test('12. Rejalashtirilgan mavsum tiklanganda haqiqiy mavsum saqlanadi',()=>{
  const next={...f,book:undefined,startDate:'2026-08-10'};
  const saved=restore([{...f,pendingSeason:next}],[dry]);
  assert.ok(saved.ok,saved.error);
  const field=saved.fields[0];
  assert.equal(field.startDate,start);
  assert.equal(seasonEnd(field),'2026-08-09');
  assert.equal(newSeason(field,next.startDate).seasons[0].end,'2026-08-09');
});

test('15. Eslatmada o‘tgan signal va mavsumdan keyingi vaqt cheklanadi',()=>{
  const calendar=time=>buildIcs({fieldId:f.id,fieldName:f.name,now:'2026-07-15T10:00:00Z',
    items:[{date:today,time,hours:3,m3:90}],futureOnly:true,cutoff:'2026-07-16'});
  assert.throws(()=>calendar('06:00'),/past/);
  assert.throws(()=>calendar('22:00'),/cutoff/);
  assert.doesNotMatch(calendar('20:00'),/TRIGGER:-PT12H/);
});

test('16. 7,2 soniyalik ikki ish bir nasosda to‘qnashadi',()=>{
  const [run]=shiftSchedule({field:{...f,flowM3h:20},perDay:[{date:today,m3:.04}]})[0].runs;
  assert.equal(run.endMs-run.startMs,7200);
  assert.notEqual(run.start,run.end);
  assert.equal(conflicts(['x','y'].map(id=>({...run,id,pump:'A'}))).size,2);
});

test('17. Eski tiniq kadr bulutli javobni yashirmaydi va yopiq mavsum so‘rov yubormaydi',async t=>{
  const demo=JSON.parse(readFileSync(new URL('../data/demo-v2.json',import.meta.url)));
  const cache=new Map();
  const original=globalThis.localStorage;
  t.after(()=>{if(original)globalThis.localStorage=original;else delete globalThis.localStorage;});
  globalThis.localStorage={setItem:(k,v)=>cache.set(k,v),getItem:k=>cache.get(k)??null,removeItem:k=>cache.delete(k)};
  async function sat(field,cloudy){
    const calls=[],updates=[];
    const fetch=async url=>{
      const ok=data=>({ok:true,status:200,json:async()=>data});
      if(url.includes('planetarycomputer'))calls.push(url);
      if(url.includes('stac/v1/search'))return ok({features:[{id:'a',properties:{datetime:'2026-07-14T00:00:00Z','eo:cloud_cover':9}}]});
      if(url.includes('item/statistics')){
        const stats=structuredClone(demo.sat.stats);
        if(cloudy)Object.assign(stats.properties.statistics.SCL_b1,{majority:9,histogram:[[0,10],[4,9]]});
        return ok(stats);
      }
      return {ok:false,status:404};
    };
    await loadLive({...field,satellite:true},{today,force:true,soilDelayMs:0,fetch,onUpdate:x=>updates.push(x.sat.status)});
    await new Promise(resolve=>setTimeout(resolve,35));
    return {calls,updates};
  }
  assert.ok((await sat(f,false)).updates.includes('ok'));
  // Weather refresh respects the satellite service's 24 h refresh interval.
  const saved=JSON.parse(cache.get('tomchi.live.a'));
  saved.sat.fetchedAt='2025-01-01T00:00:00Z';
  cache.set('tomchi.live.a',JSON.stringify(saved));
  assert.ok((await sat(f,true)).updates.includes('cloudy'));
  assert.equal((await sat(closed,true)).calls.length,0);
});

test('18. Qoplanmagan davrlarga faqat o‘sha kunlarning hajmi kiradi',()=>{
  const req={from:'2026-07-25',to:'2026-07-29',daily:[10,20,30,40,50].map((m3,i)=>({m3,date:'2026-07-'+(25+i)}))};
  const gap=remainingRequests([{from:'2026-07-26',to:'2026-07-27'}],req);
  assert.deepEqual(gap.map(g=>g.m3),[10,90]);
});
