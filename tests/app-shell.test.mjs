import { existsSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadDataset, saveDataset } from '../ui/storage.mjs';
import { addDays } from '../engine/index.mjs';
import { todayTashkent } from '../ui/dom.mjs';

const climate = JSON.parse(readFileSync(new URL('../data/climate.json', import.meta.url)));
const weather = JSON.parse(readFileSync(new URL('../data/demo-v2.json', import.meta.url)));
const field = {
  id: 'f1', name: 'Paxta', lat: 40.81, lon: 72.36, regionId: 'andijon',
  cropId: 'cotton', startDate: '2020-04-15', areaHa: 0.05, soilId: 'silt_loam',
  flowM3h: 20, shifts: [{ id: 's1', name: 'Birinchi', areaHa: 0.005 },
    { id: 's2', name: 'Ikkinchi', areaHa: 0.045 }],
};
const rain = { id: 'local-rain', fieldId: field.id, type: 'rain', date: todayTashkent(), mm: 12 };
const reply = (data, status = 200) => ({
  ok: status < 400, status, json: async () => data, text: async () => JSON.stringify(data),
});
const settled = () => new Promise((resolve) => setImmediate(resolve));

class Element extends EventTarget {
  constructor(tag) {
    super();
    this.tag = tag;
    this.childNodes = [];
    this.attributes = {};
    this.classList = { add() {}, remove() {}, toggle() {} };
    this.dataset = {};
    this.style = {};
    this.text = '';
    this.inputValue = '';
  }
  get value() {
    if (this.tag !== 'select') return this.inputValue;
    return (this.childNodes.find((option) => option.selected) ?? this.childNodes[0])?.value ?? '';
  }
  set value(value) {
    if (this.tag === 'select') {
      for (const option of this.childNodes) option.selected = option.value === String(value);
    } else this.inputValue = String(value);
  }
  get firstChild() { return this.childNodes[0] ?? null; }
  get textContent() { return this.text + this.childNodes.map((c) => c.textContent).join(' '); }
  set textContent(value) { this.text = value; this.childNodes = []; }
  setAttribute(name, value) {
    this.attributes[name] = value;
    if (name === 'value') this.value = value;
    if (['checked', 'disabled', 'hidden', 'open', 'selected'].includes(name)) this[name] = true;
  }
  getAttribute(name) { return this.attributes[name] ?? null; }
  appendChild(child) {
    child.parentNode?.removeChild(child);
    child.parentNode = this;
    this.childNodes.push(child);
    return child;
  }
  removeChild(child) {
    this.childNodes.splice(this.childNodes.indexOf(child), 1);
    child.parentNode = null;
  }
  contains(node) { return [...this.walk()].includes(node); }
  scrollIntoView() {}
  focus() { document.activeElement = this; }
  *walk() { yield this; for (const child of this.childNodes) yield* child.walk(); }
  querySelector(selector) {
    return [...this.walk()].find((n) => selector.split(/,\s*/).some((part) =>
      part.startsWith('#') ? n.attributes.id === part.slice(1) : n.tag === part)) ?? null;
  }
  button(text) { return [...this.walk()].find((n) => n.tag === 'button' && n.textContent.trim() === text); }
  fire(type) { return this.dispatchEvent(new Event(type, { cancelable: true })); }
}

let mountId = 0;
async function mount(t, { route, fields = [field], events = [rain], initial = [], request, geolocation, secure = true } = {}) {
  const root = new Element('body');
  const main = new Element('main');
  main.setAttribute('id', 'app-main');
  const banner = new Element('div');
  banner.setAttribute('id', 'status-banner');
  const skip = new Element('a');
  skip.setAttribute('href', '#app-main');
  root.appendChild(skip);
  root.appendChild(main);
  root.appendChild(banner);
  const bar = new Element('div');
  bar.setAttribute('id', 'running-bar');
  root.appendChild(bar);
  const tab = new EventTarget();
  const doc = new EventTarget();
  const timers = new Map();
  const intervals = new Map();
  const memory = new Map([
    ['tomchi.v1.fields', JSON.stringify(fields)], ['tomchi.v1.events', JSON.stringify(events)],
    ['tomchi.bridge.code', '12345678'], ...initial,
  ]);
  let full = false;
  const storage = {
    get length() { return memory.size; }, key: (i) => [...memory.keys()][i],
    getItem: (key) => memory.get(key) ?? null,
    setItem(key, value) { if (full) throw new Error('QuotaExceededError'); memory.set(key, value); },
    removeItem: (key) => memory.delete(key),
  };
  Object.assign(tab, {
    location: { hash: '#' + route }, scrollTo() {}, isSecureContext: secure,
    setTimeout(fn, ms) { const id = Symbol(); timers.set(id, { fn, ms }); return id; },
    clearTimeout(id) { timers.delete(id); },
    setInterval(fn, ms) { intervals.set(ms, fn); },
  });
  Object.assign(doc, {
    body: root, visibilityState: 'visible', querySelectorAll: () => [],
    querySelector: (selector) => selector.includes('skip-link') ? skip : root.querySelector(selector),
    getElementById: (id) => root.querySelector('#' + id),
    createElement: (tag) => new Element(tag),
    createElementNS: (_, tag) => new Element(tag),
    createTextNode: (s) => Object.assign(new Element('#text'), { text: s }),
  });
  const previous = new Map();
  for (const [key, value] of Object.entries({
    Node: Element, window: tab, document: doc, localStorage: storage, navigator: { onLine: true, geolocation },
    fetch: async (url, init) => {
      if (url === './data/climate.json') return reply(climate);
      if (url.includes('soilgrids')) return reply(weather.soil);
      return await request?.(url, init) ?? reply({}, 404);
    },
  })) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  t.after(() => {
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  });
  // The client's real timers get unref'ed so the simulated page cannot hold Node open.
  const realTimer = globalThis.setTimeout;
  t.mock.method(globalThis, 'setTimeout', (...args) => realTimer(...args).unref());
  await import('../app.mjs?shell-test=' + ++mountId);
  await settled();
  const runTimers = async (ms) => {
    for (const [id, timer] of [...timers]) {
      if (timer.ms !== ms) continue;
      timers.delete(id);
      await timer.fn();
    }
    await settled();
  };
  const go = async (routeName) => {
    await runTimers(0);
    tab.location.hash = '#' + routeName;
    tab.dispatchEvent(new Event('hashchange'));
  };
  return { main, banner, skip, tab, doc, storage, intervals, go, runTimers, full: (value) => { full = value; } };
}

test('U15/U27: quick draft survives a background refresh and the skip link keeps the current route', async (t) => {
  let release;
  const pending = new Promise((resolve) => { release = resolve; });
  const app = await mount(t, { route: 'quick', request: (url) =>
    url.includes('daily=') && url.includes('forecast') ? pending : null,
  });
  const input = app.main.querySelector('#q-lost');
  input.value = '123';
  input.fire('input');
  release(reply(weather.daily));
  await settled();
  assert.equal(app.main.querySelector('#q-lost').value, '123');
  assert.equal(app.skip.fire('click'), false);
  assert.equal(app.tab.location.hash, '#quick');
  assert.equal(app.doc.activeElement, app.main);
  await app.go('history');
  assert.equal(app.doc.activeElement, app.main.querySelector('h1'));
});

test('U11/U12/U15: History keeps a selected backup across storage events and failed restore', async (t) => {
  const app = await mount(t, { route: 'backup' });
  const input = app.main.querySelector('#backup-file-input');
  input.files = [{ text: async () => JSON.stringify({
    app: 'tomchi', version: 2, fields: [{ ...field, id: 'restore' }], events: [],
  }) }];
  input.fire('change');
  await settled();
  const confirm = app.main.button('Tiklashni tasdiqlash');
  assert.ok(confirm);
  app.storage.setItem('tomchi.v1.events', JSON.stringify([rain, { ...rain, id: 'other-tab' }]));
  app.tab.dispatchEvent(Object.assign(new Event('storage'), { key: 'tomchi.v1.events' }));
  assert.equal(app.main.button('Tiklashni tasdiqlash'), confirm);
  app.full(true);
  confirm.fire('click');
  assert.equal(app.tab.location.hash, '#backup');
  assert.equal(app.main.button('Tiklashni tasdiqlash'), confirm);
  assert.match(app.banner.textContent, /saqlab bo‘lmadi/);
  app.full(false);
  confirm.fire('click');
  assert.equal(app.tab.location.hash, '#today');
  await settled();
});

test('U15/P16: a late pump refresh leaves Dala open, and pump times and small areas are readable', async (t) => {
  let release;
  let reads = 0;
  const pending = new Promise((resolve) => { release = resolve; });
  const status = {
    auto: false, pumpOff: true, phase: 'idle', weather: { ageHours: null },
    fields: { f1: { blocks: ['auto_off', 'stale_weather'], next: { runs: [
      { shiftId: 's2', m3: 1, minutes: 15, start: '2026-07-15T22:00', end: '2026-07-15T22:15' },
    ] } } },
  };
  const app = await mount(t, { route: 'pump', request: (url) => {
    if (url === '/api/ping') return reply({ app: 'tomchi-bridge' });
    if (url === '/api/status') return ++reads === 1 ? reply(status) : pending;
  } });
  const text = app.main.textContent;
  app.main.button('Holatni yangilash').fire('click');
  await app.go('field');
  release(reply({ ...status, auto: true }));
  await settled();
  assert.equal(app.tab.location.hash, '#field');
  assert.doesNotMatch(app.main.textContent, /Nasos boshqaruvi/);
  assert.match(text, /0,5 sotix/);
  assert.match(text, /22:00–22:15.*15 daqiqa/);
  assert.doesNotMatch(text, /Ob-havo yoshi|Nega hozir avto/);
  assert.match(text, /Mavsum tugagan/);
});

test('P12/U10/U11: an empty phone pulls fields, and a stale tab can delete a bridge event without losing another record', async (t) => {
  const irrigation = { id: 'pump-water', fieldId: field.id, date: rain.date, type: 'irrigation', source: 'bridge', m3: 3 };
  const status = { phase: 'idle', running: null, pumpOff: true };
  const revision = '2026-07-15T13:20:00.000Z';
  const received = [];
  const app = await mount(t, { route: 'history', fields: [], events: [], request: (url, init) => {
    if (url === '/api/ping') return reply({ app: 'tomchi-bridge' });
    if (url === '/api/status') return reply(status);
    if (url !== '/api/fields') return;
    received.push(JSON.parse(init.body));
    if (received.length > 1) {
      return reply({ fields: [], events: [irrigation], deletedFieldIds: [], deletedEventIds: [] });
    }
    return reply({
      fields: [{ ...field, updatedAt: revision, stageDays: [20, 40, 50, 25] }],
      events: [irrigation, rain, { ...rain, id: 'orphan', fieldId: 'missing' }],
      deletedFieldIds: ['remote-deleted'], deletedEventIds: [],
    });
  } });
  await app.runTimers(2000);
  assert.deepEqual(received[0].fields, []);
  assert.deepEqual(loadDataset().events, [irrigation, rain]);
  assert.equal(loadDataset().fields[0].updatedAt, revision);
  assert.equal('stageDays' in loadDataset().fields[0], false);

  const fromOtherTab = { ...rain, id: 'other-tab' };
  // The list opens on the current season; this field's season ended long ago.
  const period = app.main.querySelector('#history-period');
  period.value = 'all';
  period.fire('change');
  const staleView = loadDataset();
  assert.equal(saveDataset({ ...staleView, events: [...staleView.events, fromOtherTab] }), true);
  const irrigRow = [...app.main.walk()].find((el) => el.tag === 'li' && el.textContent.includes('Sug‘orish'));
  irrigRow.button('O‘chirish').fire('click');
  irrigRow.button('Ha, o‘chir').fire('click');
  await app.runTimers(2000);
  assert.deepEqual(loadDataset().events, [rain, fromOtherTab]);
  assert.deepEqual(received[1].deletedFieldIds, ['remote-deleted']);
  assert.deepEqual(received[1].deletedEventIds, ['pump-water']);
  assert.deepEqual(received[1].events, [rain, fromOtherTab]);
  assert.deepEqual(JSON.parse(app.storage.getItem('tomchi.v1.deleted')), {
    fields: ['remote-deleted'], events: ['pump-water'],
  });

  await app.go('backup');
  const input = app.main.querySelector('#backup-file-input');
  input.files = [{ text: async () => JSON.stringify({
    app: 'tomchi', version: 2, fields: [{ ...field, id: 'remote-deleted', updatedAt: revision }],
    events: [{ ...irrigation, fieldId: 'remote-deleted' }],
  }) }];
  input.fire('change');
  await settled();
  app.main.button('Tiklashni tasdiqlash').fire('click');
  await settled();
  const restored = loadDataset();
  assert.notEqual(restored.fields[0].id, 'remote-deleted');
  assert.ok(restored.fields[0].updatedAt > revision, 'a restored field is the newest version (U20)');
  assert.notEqual(restored.events[0].id, 'pump-water');
  assert.equal(restored.events[0].fieldId, restored.fields[0].id);
});

test('U12: quota failure leaves the Bugun rain form intact and retry uses the other tab’s latest events', async (t) => {
  const active = { ...field, startDate: addDays(todayTashkent(), -20) };
  const app = await mount(t, { route: 'today', fields: [active] });
  const button = app.main.button('Yomg‘ir o‘lchagichim bor — yozish');
  assert.ok(button, app.main.textContent);
  button.fire('click');
  const amount = app.main.querySelector('#log-rain-mm');
  amount.value = '28';
  const form = app.main.querySelector('#home-action-slot').firstChild;
  const data = loadDataset();
  const fromOtherTab = { ...rain, id: 'other-tab' };
  saveDataset({ ...data, events: [...data.events, fromOtherTab] });

  app.full(true);
  form.fire('submit');
  await settled();
  assert.equal(app.main.querySelector('#log-rain-mm'), amount);
  assert.equal(amount.value, '28');
  assert.match(app.banner.textContent, /saqlab bo‘lmadi/);
  assert.deepEqual(loadDataset().events, [rain, fromOtherTab]);
  app.full(false);
  form.fire('submit');
  await settled();
  assert.equal(app.main.querySelector('#log-rain-mm'), null);
  assert.ok(app.main.button('Yomg‘ir o‘lchagichim bor — yozish'), app.main.textContent);
  assert.deepEqual(loadDataset().events.slice(0, 2), [rain, fromOtherTab]);
  assert.equal(loadDataset().events[2].mm, 28);
});

test('U8: a new run clears a confirmed stop banner, and unknown run times stay hidden', async (t) => {
  let status = { phase: 'running', running: { fieldId: field.id, shiftId: 's1' }, pumpOff: false };
  const app = await mount(t, { route: 'pump', request: (url) => {
    if (url === '/api/ping') return reply({ app: 'tomchi-bridge' });
    if (url === '/api/status') return reply(status);
    if (url === '/api/stop') {
      status = { phase: 'idle', running: null, pumpOff: true };
      return reply(status);
    }
  } });
  assert.ok(app.main.button('To‘xtatish'));
  assert.doesNotMatch(app.main.textContent, /Boshlangan:|Tugashi:/);
  app.main.button('To‘xtatish').fire('click');
  await settled();
  assert.match(app.main.textContent, /to‘xtatildi \(quti tasdiqladi\)/);
  status = { phase: 'running', running: { fieldId: field.id, shiftId: 's2' }, pumpOff: false };
  app.main.button('Holatni yangilash').fire('click');
  await settled();
  assert.doesNotMatch(app.main.textContent, /to‘xtatildi \(quti tasdiqladi\)/);
});

test('U14: model metadata forces new weather inside the TTL without refreshing soil', async (t) => {
  const now = new Date().toISOString();
  const initial = [['tomchi.live.f1', JSON.stringify({
    pos2: '40.81,72.36', pos5: '40.81000,72.36000', satAreaHa: field.areaHa,
    daily: weather.daily, hourly: weather.hourly, fetchedAt: now, dailyFetchedAt: now,
    soil: { status: 'ok', data: {}, fetchedAt: now },
    archive: { daily: { time: [], temperature_2m_mean: [] } },
    archiveStartDate: field.startDate, archiveTo: todayTashkent(),
  })]];
  let daily = 0;
  let hourly = 0;
  let soil = 0;
  const app = await mount(t, { route: 'quick', initial, request: (url) => {
    if (url.includes('meta.json')) return reply({ last_run_availability_time: Math.floor(Date.now() / 1000) + 60 });
    if (url.includes('/v1/forecast') && url.includes('daily=')) { daily += 1; return reply(weather.daily); }
    if (url.includes('/v1/forecast') && url.includes('hourly=')) { hourly += 1; return reply(weather.hourly); }
    if (url.includes('soilgrids')) soil += 1;
  } });
  assert.equal(daily, 0);
  app.intervals.get(30 * 60 * 1000)();
  await settled();
  assert.equal(daily, 1);
  assert.equal(hourly, 1);
  assert.equal(soil, 0);
});

test('U10: a rejected sync is visible on Nasos after an ordinary status refresh', async (t) => {
  const app = await mount(t, { route: 'pump', request: (url) => {
    if (url === '/api/ping') return reply({ app: 'tomchi-bridge' });
    if (url === '/api/status') return reply({ phase: 'idle', pumpOff: true });
    if (url === '/api/fields') return reply({ textUz: 'Yozuvlar qabul qilinmadi.' }, 409);
  } });
  await app.runTimers(2000);
  assert.match(app.main.textContent, /Yozuvlar qabul qilinmadi/);
  app.main.button('Holatni yangilash').fire('click');
  await settled();
  assert.match(app.main.textContent, /Yozuvlar qabul qilinmadi/);
});

test('U10: restoring an old backup keeps the water the pump gave since then', async (t) => {
  const water = { id: 'pump-later', fieldId: field.id, date: rain.date, type: 'irrigation', source: 'bridge', m3: 40 };
  const app = await mount(t, { route: 'backup', fields: [field], events: [water, rain] });
  const input = app.main.querySelector('#backup-file-input');
  input.files = [{ text: async () => JSON.stringify({ app: 'tomchi', version: 2, fields: [field], events: [] }) }];
  input.fire('change');
  await settled();
  app.main.button('Tiklashni tasdiqlash').fire('click');
  await settled();
  const restored = loadDataset();
  assert.ok(restored.events.some((event) => event.id === 'pump-later'));
  assert.equal(restored.deleted.events.includes('pump-later'), false);
  assert.equal(restored.events.some((event) => event.id === rain.id), false, 'other records follow the backup');
});

const summerField = { ...field, startDate: '2026-04-15' };
const weatherReply = (url) => {
  if (url.includes('/v1/forecast') && url.includes('daily=')) return reply(weather.daily);
  if (url.includes('/v1/forecast') && url.includes('hourly=')) return reply(weather.hourly);
};
const setInput = (app, id, value) => {
  const input = app.main.querySelector('#' + id);
  input.value = value;
  input.fire('input');
  return input;
};

for (const [stage, startDate, headline] of [
  ['before', '2027-04-15', 'Mavsum boshlanmagan'],
  ['after', '2020-04-15', 'Mavsum tugagan'],
]) {
  test(`Bugun shows only relevant season guidance for stage ${stage}`, async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-07-15T08:00:00Z') });
    const app = await mount(t, {
      route: 'today',
      fields: [{ ...field, startDate, salinity: 'medium', waterSource: 'canal' }],
      events: [],
      request: (url) => url.includes('hourly=')
        ? reply({ ...weather.hourly, hourly: { ...weather.hourly.hourly, temperature_2m: weather.hourly.hourly.time.map(() => -2) } })
        : weatherReply(url),
    });

    assert.equal(app.main.querySelector('h1').textContent, headline);
    assert.match(app.main.textContent, /[Ee]kish|ekish/);
    assert.match(app.main.textContent, /[Tt]uproq|tuproq/);
    assert.match(app.main.textContent, /Qishki sho‘r yuvish/);
    assert.doesNotMatch(app.main.textContent, /Sug‘ordim|Bugun daladan|Eng chanqoq soatlar|Yosh nihol/);
    // U26: the weather is there all year, with or without a crop.
    assert.match(app.main.textContent, /Bugun havo daladan [\d,]+ m³ gacha suv bug‘lata oladi/);
    for (const label of ['Bug‘lanish\\s*[\\d—]', 'Yomg‘ir\\s*[\\d—]', 'Havo namligi\\s*[\\d—]', 'Quyosh', 'Shamol\\s*[\\d—]', 'Yomg‘ir, 7 kun\\s*[\\d—]', '30 kun: [\\d—]']) {
      assert.match(app.main.textContent, new RegExp(label));
    }
    await app.go('forecast');
    assert.match(app.main.textContent, /Havo bug‘lata oladi\s+[\d,]+ mm/);
    assert.doesNotMatch(app.main.textContent, /Bug‘lanadi:?\s+0 mm/);
    assert.match(app.main.textContent, /Bu davr uchun suv so‘rash shart emas/);
    assert.equal(app.main.button('Ariza matnini nusxalash'), undefined);
  });
}

test('onboarding keeps precise GPS, suggests shifts, and retries a failed save with the same draft', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-23T08:00:00Z') });
  const gps = { latitude: 40.8123456789, longitude: 72.3678912345 };
  const app = await mount(t, {
    route: 'field-new', fields: [], events: [],
    geolocation: { getCurrentPosition: (resolve) => resolve({ coords: gps }) },
  });
  app.main.button('Joylashuvimni aniqlash').fire('click');
  app.main.button('Keyingisi').fire('click');
  assert.equal(app.main.querySelector('#ob-start').value, '2027-04-15');
  assert.match(app.main.textContent, /2027-yil/);
  app.main.button('Keyingisi').fire('click');
  setInput(app, 'ob-area', '0.123456789');
  setInput(app, 'ob-name', 'Qo‘rg‘on');
  app.main.button('Keyingisi').fire('click');
  await settled();
  app.main.button('Keyingisi').fire('click');
  assert.match(app.main.textContent, /Dala necha navbatga bo‘linadi/);
  for (const label of ['Bo‘linmaydi', '2 ta', '3 ta', '4 ta', 'Boshqa', 'Bilmayman']) {
    assert.ok(app.main.button(label), label);
  }
  app.main.button('Hisoblagich').fire('click');
  setInput(app, 'ob-flow', '0.01');
  setInput(app, 'ob-em-lph', '2');
  setInput(app, 'ob-em-row', '1');
  setInput(app, 'ob-em-space', '0.5');
  assert.match(app.main.textContent, /494 ta navbat kerak bo‘ladi/);
  assert.doesNotMatch(app.main.textContent, /Tavsiya: 24/);
  setInput(app, 'ob-flow', '2');
  assert.match(app.main.textContent, /Tavsiya: 3 ta navbat/);
  app.main.button('Boshqa').fire('click');
  const count = setInput(app, 'ob-shift-count', '5');

  app.full(true);
  app.main.button('Saqlash').fire('click');
  await settled();
  assert.equal(app.main.querySelector('#ob-shift-count'), count);
  assert.equal(count.value, '5');
  assert.match(app.banner.textContent, /saqlab bo‘lmadi/);
  assert.equal(loadDataset().fields.length, 0);
  app.full(false);
  app.main.button('Saqlash').fire('click');
  await settled();
  assert.equal(app.tab.location.hash, '#today');
  const [saved] = loadDataset().fields;
  assert.equal(saved.name, 'Qo‘rg‘on');
  assert.equal(saved.lat, gps.latitude);
  assert.equal(saved.lon, gps.longitude);
  assert.equal(saved.areaHa, 0.123456789);
  assert.equal(saved.shifts.length, 5);
  assert.equal(saved.shifts.reduce((sum, shift) => sum + shift.areaHa, 0), saved.areaHa);
  assert.equal(saved.flowM3h, 2);
  assert.deepEqual(saved.emitter, { lph: 2, rowSpacingM: 1, emitterSpacingM: 0.5 });
});

test('field edits keep saved coordinates and shifts, and verify moved soil and shift areas before saving', async (t) => {
  const original = {
    ...field, lat: 40.8123456789, lon: 72.3678912345, areaHa: 0.123456789, soilAuto: true,
    shifts: [
      { id: 'valve-a', name: 'Ariq tomoni', areaHa: 0.0617283944 },
      { id: 'valve-b', name: 'Yo‘l tomoni', areaHa: 0.0617283946 },
    ],
  };
  const app = await mount(t, { route: 'field-edit', fields: [original], events: [], secure: false });
  app.main.button('Joylashuvimni aniqlash').fire('click');
  assert.match(app.main.textContent, /Bu manzilda telefon joylashuvni bermaydi/);
  const name = setInput(app, 'f-name', 'Yangi nom');
  app.full(true);
  app.main.querySelector('form').fire('submit');
  await settled();
  assert.equal(app.main.querySelector('#f-name'), name);
  assert.equal(name.value, 'Yangi nom');
  assert.match(app.banner.textContent, /saqlab bo‘lmadi/);
  app.full(false);
  app.main.querySelector('form').fire('submit');
  await settled();
  let [saved] = loadDataset().fields;
  assert.equal(saved.name, 'Yangi nom');
  assert.equal(saved.lat, original.lat);
  assert.equal(saved.lon, original.lon);
  assert.deepEqual(saved.shifts, original.shifts);

  await app.go('field-edit');
  setInput(app, 'f-lat', '40.81987654321');
  setInput(app, 'f-area', '0.25');
  app.main.querySelector('form').fire('submit');
  assert.match(app.main.textContent, /yig‘indisi dala maydoniga teng bo‘lishi kerak: navbatlar [\d,]+ ga, dala [\d,]+ ga/);
  setInput(app, 'f-area', '0.123456789');
  app.main.querySelector('form').fire('submit');
  assert.match(app.main.textContent, /Eski xarita nuqtasidagi tuproqni tasdiqlang/);
  assert.equal(loadDataset().fields[0].lat, original.lat);
  app.main.querySelector('#f-soil-confirm').checked = true;
  app.main.querySelector('form').fire('submit');
  await settled();
  [saved] = loadDataset().fields;
  assert.equal(saved.lat, 40.81987654321);
  assert.equal(saved.lon, original.lon);
  assert.equal(saved.soilAuto, false);
  assert.deepEqual(saved.shifts, original.shifts);
});

test('three shifts of 0,333 ha are accepted for one hectare', async (t) => {
  const app = await mount(t, { route: 'field-edit', events: [], fields: [{ ...field, areaHa: 1, shifts: [1, 2, 3]
    .map((n) => ({ id: `s${n}`, name: `${n}-shift`, areaHa: 0.333 })) }] });
  setInput(app, 'f-name', 'Uch bo‘lak');
  app.main.querySelector('form').fire('submit');
  await settled();
  assert.equal(loadDataset().fields[0].name, 'Uch bo‘lak');
});

test('manual irrigation starts blank, fills only on request, and stays open when the field was deleted', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-07-15T08:00:00Z') });
  const app = await mount(t, {
    route: 'today', fields: [summerField], events: [drySoil], request: (url) => {
      if (url === '/api/ping') return reply({ app: 'tomchi-bridge' });
      if (url === '/api/status') return reply({ phase: 'idle', running: null, pumpOff: true });
      return weatherReply(url);
    },
  });
  assert.match(app.main.textContent, /Sug‘orishgacha namlik zaxirasi · hisobiy/);
  app.main.button('Sug‘ordim').fire('click');
  const amount = app.main.querySelector('#log-irr-amount');
  assert.equal(amount.value, '');
  assert.match(app.main.textContent, /Nasos qutisi orqali sug‘orilgan suv o‘zi yoziladi/);
  app.main.button('Rejadagini yozish').fire('click');
  assert.ok(Number(amount.value.replace(',', '.')) > 0);
  app.main.button('m³ bilan').fire('click');
  assert.equal(amount.value, '');
  amount.value = '2,75';
  const form = app.main.querySelector('#home-action-slot').firstChild;
  saveDataset({ fields: [], events: [], deleted: { fields: [field.id], events: [] } });
  form.fire('submit');
  await settled();
  assert.equal(app.main.querySelector('#log-irr-amount'), amount);
  assert.equal(amount.value, '2,75');
  assert.match(app.banner.textContent, /dala o‘chirilgan/);
  assert.equal(loadDataset().events.length, 0);
});

test('due fertilizer saves as a task and never shows a due badge after completion', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-07-15T08:00:00Z') });
  const app = await mount(t, { route: 'crop', fields: [{ ...summerField, maturity: 'late' }], events: [drySoil], request: weatherReply });
  const title = '5-azotli oziqlantirish';
  const fertilizerRow = () => [...app.main.walk()].find((node) => node.tag === 'li' && node.textContent.includes(title));
  const row = fertilizerRow();
  assert.ok(row.button('Bajarildi'));
  app.full(true);
  row.button('Bajarildi').fire('click');
  await settled();
  assert.equal(fertilizerRow(), row);
  assert.match(app.banner.textContent, /saqlab bo‘lmadi/);
  assert.equal(loadDataset().events.some((event) => event.type === 'task'), false);
  app.full(false);
  row.button('Bajarildi').fire('click');
  await settled();
  assert.ok(loadDataset().events.some((event) => event.type === 'task' && event.taskId === 'cotton_n5'));
  assert.match(fertilizerRow().textContent, /Bajarilgan/);
  for (const item of [...app.main.walk()].filter((node) => node.tag === 'li' && node.textContent.includes(title))) {
    assert.doesNotMatch(item.textContent, /Bajarish vaqti/);
    assert.equal(item.button('Bajarildi'), undefined);
  }
});

test('fertilizer given with water waits for a day with watering', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-07-15T08:00:00Z') });
  const app = await mount(t, { route: 'crop', fields: [{ ...summerField, maturity: 'late' }], events: [], request: weatherReply });
  const row = [...app.main.walk()].find((node) => node.tag === 'li' && node.textContent.includes('5-azotli oziqlantirish'));
  assert.match(row.textContent, /Bugun sug‘orish rejalashtirilmagan\. Keyingi suv: 16-iyul/);
  assert.equal(row.button('Bajarildi'), undefined);
});

test('cached daily and hourly forecasts show their own times and rain probability goes with forecast rain', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-07-15T08:00:00Z') });
  const daily = structuredClone(weather.daily);
  const date = daily.daily.time.indexOf('2026-07-15');
  for (const [key, values] of Object.entries(daily.daily)) {
    if (key.startsWith('precipitation_sum')) values[date] = 12;
    if (key.startsWith('precipitation_probability_max')) values[date] = 80;
  }
  const initial = [['tomchi.live.f1', JSON.stringify({
    pos2: '40.81,72.36', pos5: '40.81000,72.36000', satAreaHa: field.areaHa,
    daily, hourly: weather.hourly, dailyFetchedAt: '2026-07-15T07:40:00Z',
    hourlyFetchedAt: '2026-07-14T05:00:00Z',
    soil: { status: 'ok', data: {}, fetchedAt: '2026-07-15T07:40:00Z' },
  })]];
  const app = await mount(t, { route: 'today', fields: [summerField], events: [], initial });
  assert.match(app.main.textContent, /Ob-havo 12:40 da yangilangan/);
  assert.match(app.main.textContent, /Soatlik ob-havo 2026-yil 14-iyul soat 10:00 da yangilangan/);
  assert.match(app.main.textContent, /ildizga yetadigan qismi/);
  await app.go('forecast');
  assert.match(app.main.textContent, /Yomg‘ir \(80%\)\s+12 mm/);
  assert.match(app.main.textContent, /\d+ °C \/ \d+ °C/);
  assert.doesNotMatch(app.main.textContent, /ildizga yetadigan qismi/);
});

/** The app opened on Wednesday 15 July 2026, 13:00, on a phone that already holds this weather. */
const openInJuly = (t, { daily = weather.daily, temperature = null, events = [], ...options } = {}) => {
  t.mock.timers.reset();
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-07-15T08:00:00Z') });
  const hourly = structuredClone(weather.hourly);
  if (temperature) hourly.hourly.temperature_2m = hourly.hourly.time.map(temperature);
  return mount(t, {
    route: 'today', fields: [summerField], events, ...options,
    initial: [['tomchi.live.f1', JSON.stringify({
      pos2: '40.81,72.36', pos5: '40.81000,72.36000', satAreaHa: options.fields?.[0].areaHa ?? field.areaHa, daily, hourly,
      dailyFetchedAt: '2026-07-15T07:40:00Z', hourlyFetchedAt: '2026-07-15T07:40:00Z',
      soil: { status: 'ok', data: {}, fetchedAt: '2026-07-15T07:40:00Z' },
    })]],
  });
};
const drySoil = { id: 'dry', fieldId: field.id, date: '2026-07-15', type: 'moisture', level: 'dry' };
const rainOnly = (date, mm) => {
  const daily = structuredClone(weather.daily);
  for (const [key, values] of Object.entries(daily.daily)) {
    if (key.startsWith('precipitation_sum')) daily.daily[key] = daily.daily.time.map((day) => (day === date ? mm : 0));
    if (key.startsWith('precipitation_probability')) daily.daily[key] = values.map(() => 90);
  }
  return daily;
};

test('U19: dry soil never reads as no need today, and a watering through freezing hours warns', async (t) => {
  const show = async (temp) => (await openInJuly(t, {
    fields: [{ ...summerField, waterDays: [4] }], events: [drySoil], temperature: () => temp, // water comes on Thursday
  })).main.textContent;
  const cold = await show(-3);
  assert.match(cold, /Ertaga sug‘oring/);
  assert.match(cold, /Tuproq quruq — boshlashni kechiktirmang/);
  assert.doesNotMatch(cold, /Bugun sug‘orish shart emas/);
  assert.match(cold, /Sug‘orish vaqtida havo -3 °C gacha sovishi mumkin/);
  assert.doesNotMatch(await show(3), /gacha sovishi mumkin/);
});

test('U20: frost on a later day of a split watering warns today, and nobody reads "-0 °C"', async (t) => {
  const slow = { ...summerField, flowM3h: 0.5, shifts: null }; // 29 m³ take three days
  const show = async (later) => (await openInJuly(t, {
    fields: [slow], events: [drySoil], temperature: (time) => (time < '2026-07-17' ? 6 : later),
  })).main.textContent;
  assert.match(await show(-2), /Bugundan \d kun sug‘oring|Sug‘orish kechikdi — \d kunga/);
  assert.match(await show(-2), /Sug‘orish vaqtida havo -2 °C gacha/);
  assert.match(await show(-0.3), /Sug‘orish vaqtida havo 0 °C gacha/);
  assert.doesNotMatch(await show(6), /gacha sovishi mumkin/);
});

test('U20: the moisture sentence never contradicts the decision above it', async (t) => {
  const show = async (options) => (await openInJuly(t, options)).main.textContent;
  // Seasons follow the temperature: take a start date for which nothing is planned on dry soil for this reason.
  const { buildModel } = await import('../ui/model.mjs');
  const region = climate.find(({ id }) => id === field.regionId);
  const dryCase = (waitFor, waterDay, daily) => {
    for (let days = 60; days < 200; days += 1) {
      const plot = { ...summerField, waterDays: [waterDay], startDate: addDays('2026-07-15', -days) };
      const { rec } = buildModel({ field: plot, region, live: { daily }, events: [drySoil], today: '2026-07-15' });
      if (rec?.reasons.some((reason) => reason.waitFor === waitFor)) return { fields: [plot], events: [drySoil], daily };
    }
    return assert.fail(waitFor);
  };
  // The only water day left in the season is Monday 20 July, and it will be very wet.
  const rainy = await show(dryCase('rain', 1, rainOnly('2026-07-20', 90)));
  assert.match(rainy, /Hozircha kuting Keyingi suv kunigacha yomg‘ir/);
  assert.match(rainy, /Bugun yomg‘ir kutilmoqda \(90%\), lekin juda kam\./);
  // The next water day comes when the crop needs no more water.
  const ripening = await show(dryCase('season_end', 2, rainOnly(null, 0)));
  assert.match(ripening, /Boshqa sug‘orish rejada yo‘q Keyingi suv kunigacha ekin pishadi/);
  for (const text of [rainy, ripening]) {
    assert.match(text, /Zaxira tugagan\. /);
    assert.doesNotMatch(text, /zaxirasi yetarli ko‘rinmoqda|kechiktirmang|shart emas/);
  }

  // Water comes on Wednesdays only: today is watered early, on moist soil.
  const early = await show({
    fields: [{ ...summerField, waterDays: [3] }], events: [{ ...drySoil, level: 'wet' }],
  });
  assert.match(early, /Bugun sug‘oring/);
  assert.match(early, /Tuproqda hozir namlik ko‘p/);
  assert.doesNotMatch(early, /hozir suv bermang/);
});

test('U20: Bugun says when the pump box cannot water by itself, and follows it without a redraw', async (t) => {
  const next = { date: '2026-07-15', start: '2026-07-15T19:00', runs: [] };
  const idle = { auto: true, phase: 'idle', running: null, pumpOff: true, fault: null };
  let status = { ...idle, fields: { f1: { blocks: ['not_today', 'low_confidence'], next } } };
  const app = await openInJuly(t, { request: (url) => {
    if (url === '/api/ping') return reply({ app: 'tomchi-bridge' });
    if (url === '/api/status') return reply(status);
  } });
  const heading = app.main.querySelector('h1');
  const line = async (change) => {
    status = { ...idle, ...change };
    app.doc.dispatchEvent(new Event('visibilitychange'));
    await settled();
    await settled();
    return app.main.querySelector('#home-box').textContent;
  };
  assert.match(await line(status), /Avtomat hozir suv bera olmaydi: Hisob ishonchi past/);
  assert.match(await line({ fields: { f1: { blocks: [], next } } }), /Avtomat yoqilgan: Bugun, 15-iyul, 19:00 da suvni o‘zi boshlaydi/);
  assert.match(await line({ auto: false, fault: { code: 'low_flow' }, fields: {} }),
    /Nasosda xatolik: Suv kelmayapti yoki oqim juda past\. Avto sug‘orish to‘xtagan/);
  assert.match(await line({ auto: false, resumeAt: '2026-07-15T08:10:00Z' }), /Avto sug‘orish 13:10 da o‘zi davom etadi/);
  assert.equal(await line({ auto: false, fields: { f1: { blocks: ['auto_off'], next } } }), '');
  assert.equal(app.main.querySelector('h1'), heading, 'the page under the finger stays');
});

test('U21: Nasos keeps the power-cut option, lets the waiting be cancelled and admits an unknown amount', async (t) => {
  const relay = (channel) => ({ host: '192.168.1.10', channel });
  const devices = { driver: 'sim', pump: relay(0), valves: { 'f1/s1': relay(1), 'f1/s2': relay(2) },
    valveLeadSec: 20, maxRunMinutes: 600, dailyCapM3: 80, flowSensor: null, resumeAuto: false };
  const idle = { auto: false, phase: 'idle', running: null, pumpOff: true, commissioned: {}, devices,
    fields: { f1: { blocks: ['daily_cap'], next: null } } };
  let status = { ...idle, now: '2026-07-15T08:02:00Z', resumeAt: '2026-07-15T08:10:00Z' };
  const sent = {};
  const app = await openInJuly(t, { route: 'pump', request: (url, init) => {
    if (url === '/api/ping') return reply({ app: 'tomchi-bridge' });
    if (init?.body) sent[url] = JSON.parse(init.body);
    if (url.startsWith('/api/')) return reply(status);
  } });
  assert.match(app.main.textContent, /Avto sug‘orish 13:10 da o‘zi davom etadi/);
  assert.match(app.main.textContent, /Bugungi suv chegarasi tugagan/);
  status = idle;
  app.main.button('Davom ettirmaslik').fire('click');
  await settled();
  assert.deepEqual(sent['/api/auto'], { on: false });
  assert.doesNotMatch(app.main.textContent, /o‘zi davom etadi/);

  const option = app.main.querySelector('#pump-resume');
  assert.ok(!option.checked, 'off unless the farmer asks for it');
  option.checked = true;
  option.fire('change');
  const form = [...app.main.walk()].find((node) => node.tag === 'form' && node.contains(option));
  form.fire('submit');
  await settled();
  assert.deepEqual(sent['/api/devices'], { ...devices, resumeAuto: true });

  status = { ...idle, phase: 'running', pumpOff: false, running: { fieldId: 'f1', shiftId: 's1', deliveredM3: null } };
  app.doc.dispatchEvent(new Event('visibilitychange'));
  await settled();
  await settled();
  assert.match(app.main.textContent, /berilgan suv hisoblanmaydi/);
  assert.doesNotMatch(app.main.textContent, /0 m³\s+Berilgan suv/);
});

test('U22: a silent relay, a field in line and an unchecked clock are told as they are', async (t) => {
  const status = { auto: true, phase: 'running', running: { fieldId: 'f2', shiftId: 'all', deliveredM3: 3, silentSince: '2026-07-15T07:20:00Z' },
    pumpOff: null, now: '2026-07-15T07:25:00Z', commissioned: {}, fields: { f1: { blocks: ['busy'], next: null, waiting: true } } };
  const other = { ...summerField, id: 'f2', name: 'Ikkinchi dala' };
  const app = await openInJuly(t, { fields: [summerField, other], request: (url) => {
    if (url === '/api/ping') return reply({ app: 'tomchi-bridge' });
    if (url.startsWith('/api/')) return reply(status);
  } });
  const again = async () => { app.doc.dispatchEvent(new Event('visibilitychange')); await settled(); await settled(); };
  const line = () => app.main.querySelector('#home-box').textContent;
  assert.match(line(), /Bu dala navbatda turibdi/);
  assert.match(app.doc.getElementById('running-bar').textContent, /Oxirgi javob: 12:20/);
  // A reason that stops the watering is more important than the place in line, also while the other field runs.
  status.fields.f1.blocks = ['busy', 'clock_wrong'];
  await again();
  assert.match(line(), /soati noto‘g‘ri/);
  status.phase = 'idle'; status.running = null; status.pumpOff = true;
  await again();
  assert.match(line(), /soati noto‘g‘ri/);
  Object.assign(status, { auto: false, resumeAt: '2026-07-15T07:30:00Z' });
  await again();
  assert.match(line(), /12:30 da o‘zi davom etadi/);
  status.now = '2026-07-15T07:40:00Z';
  await again();
  assert.match(line(), /relelar va soatni tekshiryapti/);
  assert.doesNotMatch(line(), /12:30/);
  // Nothing on the pump page may tell the farmer meanwhile to switch auto on by hand.
  status.fields.f1.blocks = ['auto_off'];
  await app.go('pump');
  await again();
  assert.match(app.main.textContent, /Vaqtincha to‘xtab turibdi/);
  assert.doesNotMatch(app.main.textContent, /siz aytmasangiz|Avto rejim o‘chirilgan|Hamma shartlar tayyor/);
  await app.go('today');
  // No promised hour that will not come.
  Object.assign(status, { auto: true, resumeAt: null });
  status.fields.f1 = { blocks: ['already_done'], waiting: false, next: { date: '2026-07-15', start: '2026-07-15T20:00', runs: [] } };
  await again();
  assert.doesNotMatch(line(), /o‘zi boshlaydi/);
  status.fields.f1.blocks = ['not_today', 'rain_wait'];
  await again();
  assert.doesNotMatch(line(), /o‘zi boshlaydi/);
  status.fields.f1 = { blocks: ['already_done', 'not_today'], waiting: false, next: { date: '2026-07-16', start: '2026-07-16T20:00', runs: [] } };
  await again();
  assert.match(line(), /20:00 da suvni o‘zi boshlaydi/);
  // The silent relay is this field's own.
  Object.assign(status, { phase: 'running', pumpOff: null, running: { fieldId: 'f1', shiftId: 'all', deliveredM3: 3, silentSince: '2026-07-15T07:20:00Z' } });
  await app.go('pump'); await app.go('today'); await again();
  assert.match(app.main.textContent, /Nasos holati noma’lum/);
  assert.doesNotMatch(app.main.textContent, /Nasos ishlayapti/);
  status.fields.f1 = { blocks: ['busy'], waiting: true, next: null };

  Object.assign(status, { auto: true, resumeAt: null, phase: 'running', pumpOff: null,
    running: { fieldId: 'f2', shiftId: 'all', deliveredM3: 3, silentSince: '2026-07-15T07:20:00Z' } });
  status.fields.f1.blocks = ['busy'];
  await app.go('pump');
  await again();
  assert.match(app.main.textContent, /Rele javob bermayapti, quti qayta urinyapti\. Oxirgi javob: 12:20/);
  assert.match(app.main.textContent, /Nasos holati noma’lum/);
  assert.doesNotMatch(app.main.textContent, /Nasos ishlayapti/);
  assert.match(app.main.textContent, /Bu dala navbatda turibdi/);
  assert.doesNotMatch(app.main.textContent, /Nasos hozir band/);
});

test('U20: a restored backup stays, although the pump box still holds the version it replaced', async (t) => {
  const current = { ...field, name: 'Yangi nom', updatedAt: '2026-07-15T13:20:00.000Z' };
  const sent = [];
  const app = await mount(t, { route: 'backup', fields: [current], events: [], request: (url, init) => {
    if (url === '/api/ping') return reply({ app: 'tomchi-bridge' });
    if (url === '/api/status') return reply({ phase: 'idle', pumpOff: true });
    if (url !== '/api/fields') return;
    sent.push(JSON.parse(init.body).fields[0]);
    return reply({ fields: [current], events: [], deletedFieldIds: [], deletedEventIds: [] });
  } });
  const input = app.main.querySelector('#backup-file-input');
  input.files = [{ text: async () => JSON.stringify({ app: 'tomchi', version: 2, events: [],
    fields: [{ ...field, name: 'Eski nom', updatedAt: '2026-05-01T00:00:00.000Z' }] }) }];
  input.fire('change');
  await settled();
  app.main.button('Tiklashni tasdiqlash').fire('click');
  await app.runTimers(2000);
  assert.equal(sent.at(-1).name, 'Eski nom');
  assert.ok(sent.at(-1).updatedAt > current.updatedAt);
  assert.equal(loadDataset().fields[0].name, 'Eski nom');
});

test('U20: a small plot keeps the range of its water request, and close models raise no alarm', async (t) => {
  const daily = structuredClone(weather.daily);
  daily.daily.time.forEach((day, i) => {
    if (day < '2026-07-15') return;
    let model = 0;
    for (const key of Object.keys(daily.daily)) {
      if (key.startsWith('et0_fao_evapotranspiration')) daily.daily[key][i] = 0.1 + 0.1 * (model++ % 2);
    }
  });
  const calm = await openInJuly(t, { route: 'forecast', daily });
  assert.match(calm.main.textContent, /Ishonchli/);
  assert.doesNotMatch(calm.main.textContent, /manbalar har xil/);

  const garden = await openInJuly(t, { route: 'forecast', fields: [{ ...summerField, areaHa: 0.005, shifts: null, flowM3h: 1, waterSource: 'canal' }] });
  const text = garden.main.textContent;
  const [, low, high] = /Rejalash uchun ([\d,]+)–([\d,]+) m³/.exec(text);
  assert.ok(Number(low.replace(',', '.')) < Number(high.replace(',', '.')), text);
  assert.doesNotMatch(text, /[^\d,]0 m³|zaxira bilan/);
});

test('U20: the soil bar shows only what is known and never runs over its edge', async (t) => {
  await mount(t, { route: 'quick' });
  const { renderSoilBar } = await import('../ui/charts.mjs');
  assert.equal(renderSoilBar({ sand: null, silt: null, clay: null, stonePct: 20 }), null);
  for (const [soil, legend] of [
    [{ sand: 0.4, silt: 0.4, clay: 98.9, stonePct: 0.3 }, /Gil: 99%/],
    [{ sand: 40, silt: 40, clay: 20, stonePct: 100 }, /^\s*(Tuproq tarkibi: )?Tosh \(alohida\) 100%\s+Tosh \(alohida\): 100%\s*$/],
  ]) {
    const bar = renderSoilBar(soil);
    const rects = [...bar.walk()].filter((node) => node.tag === 'rect' && node.attributes.stroke);
    const ends = rects.map((rect) => Number(rect.attributes.x) + Number(rect.attributes.width));
    assert.ok(rects.every((rect) => Number(rect.attributes.width) > 1));
    assert.ok(Math.abs(Math.max(...ends) - 295) < 0.01, String(ends));
    assert.match(bar.textContent.replace(/\s+/g, ' '), legend);
  }
});

test('Ekin marks an out-of-season observation as unused', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-07-15T08:00:00Z') });
  const app = await mount(t, {
    route: 'crop', fields: [summerField],
    events: [{ id: 'early-stage', fieldId: field.id, date: '2026-04-16', type: 'stage', stage: 'late' }],
    request: weatherReply,
  });
  const button = [...app.main.walk()].find((node) => node.tag === 'button' && node.textContent.includes('hisobda ishlatilmadi'));
  assert.ok(button, app.main.textContent);
  assert.match(button.textContent, /2026-yil 16-aprel.*mavsumga to‘g‘ri kelmaydi/);
  assert.equal(button.getAttribute('aria-pressed'), 'false');
});

test('U24: while the weather is still loading no page claims that there is no internet', async (t) => {
  let answer;
  const waiting = new Promise((resolve) => { answer = resolve; });
  const app = await mount(t, { route: 'today', fields: [summerField], request: (url) => (url.startsWith('/api/') ? undefined : waiting) });
  for (const route of ['today', 'forecast', 'crop']) {
    await app.go(route);
    assert.doesNotMatch(app.main.textContent, /internet yo‘q/i, route);
  }
  await app.go('today');
  assert.match(app.main.textContent, /Ob-havo yuklanmoqda/);
  answer(reply({}, 500));
  for (let i = 0; i < 30; i++) await settled();
  assert.match(app.main.textContent, /Internet yo‘q/);
});

test('U25: the guide opens, its pictures exist, and it is reachable from Bugun and Sozlamalar', async (t) => {
  const app = await mount(t, { route: 'guide', fields: [summerField], request: weatherReply });
  assert.match(app.main.textContent, /Qo‘llanma/);
  const pictures = [];
  const walk = (node) => { if (node.tag === 'img') pictures.push(node.getAttribute('src')); for (const child of node.childNodes ?? []) walk(child); };
  walk(app.main);
  assert.ok(pictures.length >= 10, String(pictures.length));
  for (const src of pictures) assert.ok(existsSync(new URL('../' + src, import.meta.url)), src);
  for (const route of ['today', 'settings']) {
    await app.go(route);
    assert.match(app.main.textContent, /Qo‘llanma: qanday ishlatiladi/, route);
  }
});

const ended = { ...field, startDate: '2026-04-15', areaHa: 5, shifts: null, updatedAt: '2026-05-01T00:00:00.000Z',
  book: { seasons: [{ start: '2026-04-15', end: '2026-07-01' }], orders: [], supplier: '', point: '', pump: '' } };
const { book: _book, updatedAt: _updatedAt, ...endedSettings } = ended;
const maizePlan = { ...endedSettings, cropId: 'maize', areaHa: 3, startDate: '2027-04-10' };
const july = (t) => t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-07-15T08:00:00Z') });
const backupOf = (fields, events = []) => ({ app: 'tomchi', version: 2, fields, events });
async function restoreFile(app, backup) {
  await app.go('backup');
  const input = app.main.querySelector('#backup-file-input');
  input.files = [{ text: async () => JSON.stringify(backup) }];
  input.fire('change');
  await settled();
  app.main.button('Tiklashni tasdiqlash').fire('click');
  await settled();
}

test('v42: changing a planned season starts from the plan, not from the field as it is now', async (t) => {
  july(t);
  const app = await mount(t, { route: 'today', fields: [{ ...ended, pendingSeason: maizePlan }], events: [], request: weatherReply });
  globalThis.window.confirm = () => true;
  app.main.button('Kelgusi mavsumni o‘zgartirish').fire('click');
  await settled();
  assert.equal(app.main.querySelector('#f-crop').value, 'maize');
  assert.equal(app.main.querySelector('#f-area').value, '3');
  assert.equal(app.main.querySelector('#f-start').value, '2027-04-10');
  setInput(app, 'f-start', '2027-04-20');
  app.main.querySelector('form').fire('submit');
  await settled();
  const [saved] = loadDataset().fields;
  assert.deepEqual([saved.cropId, saved.areaHa, saved.startDate], ['cotton', 5, '2026-04-15']);
  assert.deepEqual([saved.pendingSeason.cropId, saved.pendingSeason.areaHa, saved.pendingSeason.startDate], ['maize', 3, '2027-04-20']);
});

test('v42: a planned season whose start could not be saved is tried again the same day', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2027-04-09T08:00:00Z') });
  const app = await mount(t, { route: 'today', fields: [{ ...ended, pendingSeason: maizePlan }], events: [], request: weatherReply });
  t.mock.timers.setTime(Date.parse('2027-04-09T19:05:00Z'));
  app.full(true);
  app.intervals.get(60_000)();
  await settled();
  assert.equal(loadDataset().fields[0].cropId, 'cotton');
  app.full(false);
  app.intervals.get(30 * 60_000)();
  await settled();
  assert.equal(loadDataset().fields[0].cropId, 'maize');
});

test('v42: a restored field that had been deleted keeps a plan that can be backed up again', async (t) => {
  july(t);
  const app = await mount(t, { route: 'history', fields: [field], events: [], request: weatherReply,
    initial: [['tomchi.v1.deleted', JSON.stringify({ fields: ['gone'], events: [] })]] });
  await restoreFile(app, backupOf([{ ...ended, id: 'gone', pendingSeason: { ...maizePlan, id: 'gone' } }]));
  const [saved] = loadDataset().fields;
  assert.notEqual(saved.id, 'gone');
  assert.equal(saved.pendingSeason.id, saved.id);
});

test('v42: restoring the same file twice does not wipe the copy made before the first restore', async (t) => {
  july(t);
  const water = { id: 'w1', fieldId: field.id, date: '2026-07-10', type: 'irrigation', m3: 5 };
  const app = await mount(t, { route: 'history', fields: [summerField], events: [water], request: weatherReply });
  const before = () => JSON.parse(app.storage.getItem('tomchi.beforeRestore')).events.map((event) => event.id);
  await restoreFile(app, backupOf([summerField]));
  assert.ok(before().includes('w1'));
  await restoreFile(app, backupOf([summerField]));
  assert.ok(before().includes('w1'));
  // Something new was written in between: that state is the one to keep.
  const data = loadDataset();
  saveDataset({ ...data, events: [...data.events, { ...water, id: 'w2' }] });
  await app.go('today');
  await restoreFile(app, backupOf([summerField]));
  assert.ok(before().includes('w2'));
});

test('v42: sync keeps the farmer’s own season end and the full volume of a meter reading', async (t) => {
  july(t);
  const own = { ...ended, book: { ...ended.book, seasons: [{ start: '2026-04-15', end: '2026-08-01' }] },
    pendingSeason: { ...maizePlan, startDate: '2026-07-20' } };
  const meter = { id: 'm2', fieldId: field.id, date: '2026-07-10', type: 'irrigation', m3: 50, meterBefore: 50, meterAfter: 150, overlapping: true };
  const app = await mount(t, { route: 'today', fields: [own], events: [], request: (url) => {
    if (url === '/api/ping') return reply({ app: 'tomchi-bridge' });
    if (url === '/api/status') return reply({ phase: 'idle', running: null, pumpOff: true });
    if (url === '/api/fields') return reply({ fields: [{ ...endedSettings, name: 'Yangi nom', satellite: true, boundary: [[1, 1]], pendingSeason: null, book: null, seasonEnd: '2026-07-19',
      updatedAt: '2026-07-14T00:00:00.000Z' }], events: [meter], deletedFieldIds: [], deletedEventIds: [] });
    return weatherReply(url);
  } });
  await app.runTimers(2000);
  const { fields: [saved], events } = loadDataset();
  assert.equal(saved.name, 'Yangi nom');
  assert.deepEqual([Boolean(saved.satellite), saved.boundary ?? null, saved.pendingSeason.cropId], [false, null, 'maize']);
  assert.equal(saved.book.seasons.find((season) => season.start === '2026-04-15').end, '2026-08-01');
  const reading = events.find((event) => event.id === 'm2');
  assert.deepEqual([reading.m3, 'overlapping' in reading], [100, false]);
});

test('v42: a backup from a phone with a wrong clock neither fails nor wins over every later edit', async (t) => {
  july(t);
  const app = await mount(t, { route: 'history', fields: [summerField], events: [], request: weatherReply });
  await restoreFile(app, backupOf([{ ...summerField, name: 'Zaxira', satellite: true, updatedAt: '9999-12-31T23:59:59.999Z' }]));
  const [saved] = loadDataset().fields;
  assert.equal(saved.name, 'Zaxira');
  assert.ok(saved.updatedAt.startsWith('2026-07-15'), saved.updatedAt);
});

test('v42: a huge file is refused before it is read', async (t) => {
  const app = await mount(t, { route: 'backup' });
  const input = app.main.querySelector('#backup-file-input');
  let read = false;
  input.files = [{ size: 50 * 1024 * 1024, text: async () => { read = true; return '{}'; } }];
  input.fire('change');
  await settled();
  assert.equal(read, false);
  assert.match(app.main.textContent, /Faylni o‘qib bo‘lmadi/);
});

test('v44: the box also gets the season that is planned, with its own settings', async (t) => {
  july(t);
  const sent = [];
  const planned = { ...ended, satellite: true, pendingSeason: { ...maizePlan } };
  const app = await mount(t, { route: 'pump', fields: [planned], events: [], request: (url, init) => {
    if (url === '/api/ping') return reply({ app: 'tomchi-bridge' });
    if (url === '/api/status') return reply({ phase: 'idle', running: null, pumpOff: true });
    if (url !== '/api/fields') return;
    sent.push(JSON.parse(init.body));
    return reply({ fields: [{ ...sent[0].fields[0], name: 'Quti', updatedAt: '2026-07-15T07:00:00.000Z' }], events: [], deletedFieldIds: [], deletedEventIds: [] });
  } });
  await app.runTimers(2000);
  const [{ nextSeason, ...now }] = sent[0].fields;
  assert.deepEqual([now.cropId, now.seasonEnd < nextSeason.startDate], [ended.cropId, true]);
  assert.deepEqual([nextSeason.id, nextSeason.cropId, nextSeason.startDate, nextSeason.areaHa], [ended.id, 'maize', '2027-04-10', 3]);
  assert.ok(nextSeason.seasonEnd > nextSeason.startDate && nextSeason.stageDays.length === 4);
  for (const key of ['book', 'boundary', 'satellite', 'pendingSeason']) assert.equal(key in nextSeason, false);
  const [saved] = loadDataset().fields;
  assert.deepEqual([saved.name, 'nextSeason' in saved, saved.pendingSeason.cropId], ['Quti', false, 'maize']);
});
