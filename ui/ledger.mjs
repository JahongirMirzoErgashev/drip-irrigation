import { addDays } from '../engine/index.mjs';
import {
  el,
  formatM3,
  formatNum,
  parseDecimal,
  isValidIsoDate,
  formatDateFullUz,
  formatDateUz,
  todayTashkent,
} from './dom.mjs';

const statuses = ['Qoralama', 'Topshirildi', 'Tasdiqlandi', 'Suv olindi'];
export const fold = (label, ...body) =>
  el(
    'details',
    { className: 'fold' },
    el('summary', { text: label }),
    el('div', { className: 'fold-body form-stack' }, ...body),
  );
const line = (label, value) =>
  el(
    'div',
    { className: 'row' },
    el('span', { className: 'row-main', text: label }),
    el('strong', { className: 'row-side num', text: value }),
  );
const note = (text, tone = 'info') => el('p', { className: 'note is-' + tone, text });
const button = (text, fn) =>
  el('button', { type: 'button', className: 'btn btn-secondary', text, onClick: fn });
function input(id, label, value = '', type = 'text') {
  const node = el('input', {
    id,
    value,
    type,
    maxlength: 120,
    inputmode: type === 'text' ? 'decimal' : null,
  });
  return { node, box: el('div', { className: 'field-group' }, el('label', { for: id, text: label }), node) };
}
const amount = (n) => n == null || (Number.isFinite(n) && n >= 0);
const text = (s) => typeof s === 'string' && s.length <= 160;
export function validOrder(o, today = todayTashkent()) {
  if (
    !o ||
    !isValidIsoDate(o.from) ||
    !isValidIsoDate(o.to) ||
    o.to < o.from ||
    !isValidIsoDate(o.season) ||
    !text(o.point) ||
    !text(o.supplier) ||
    !amount(o.m3) ||
    !(o.m3 > 0) ||
    !isValidIsoDate(o.updated)
  )
    return false;
  const stage = statuses.indexOf(o.status);
  if (
    stage < 0 ||
    !amount(o.approved) ||
    !amount(o.received) ||
    stage >= 2 != (o.approved != null) ||
    (stage === 3) != (o.received != null)
  )
    return false;
  if (stage !== 3) return o.receivedOn == null && !o.earlyReason;
  // Eski fayllarda qabul sanasi alohida saqlanmagan.
  if (o.receivedOn == null) return !o.earlyReason && o.updated <= today;
  return (
    isValidIsoDate(o.receivedOn) &&
    o.receivedOn <= today &&
    o.receivedOn <= o.updated &&
    (!o.earlyReason || text(o.earlyReason)) &&
    (o.receivedOn >= o.from || Boolean(o.earlyReason?.trim()))
  );
}
export function validBook(b) {
  if (!b || !Array.isArray(b.orders) || !Array.isArray(b.seasons)) return false;
  return (
    text(b.point) &&
    text(b.supplier) &&
    text(b.pump) &&
    b.seasons.every(
      (s) =>
        s &&
        isValidIsoDate(s.start) &&
        (!s.end || (isValidIsoDate(s.end) && s.end >= s.start)) &&
        amount(s.limit) &&
        amount(s.kg),
    ) &&
    new Set(b.seasons.map((s) => s.start)).size === b.seasons.length &&
    b.orders.every((o) => validOrder(o))
  );
}
export const bookFor = (f) => f.book || { seasons: [], orders: [], point: '', supplier: '', pump: '' };
export const current = (f) =>
  bookFor(f).seasons.find((s) => s.start === f.startDate) || { start: f.startDate };
export function seasonEnd(f) {
  const s = current(f);
  const next = bookFor(f)
    .seasons.map((row) => row.start).concat(f.pendingSeason?.startDate || [])
    .filter((start) => start > f.startDate)
    .sort()[0];
  const defaultEnd = addDays(f.startDate, 364);
  const chosen = s.end || defaultEnd;
  return next && next <= chosen ? addDays(next, -1) : chosen;
}
export function correctSeason(f, start) {
  const b = bookFor(f),
    old = current(f);
  if ((old.end && old.end < start) || b.seasons.some((s) => s.start !== f.startDate && s.start >= start))
    return null;
  return {
    ...b,
    seasons: [...b.seasons.filter((s) => s.start !== f.startDate), { ...old, start }],
    orders: b.orders.map((o) => (o.season === f.startDate ? { ...o, season: start } : o)),
  };
}
export function newSeason(f, start) {
  const b = bookFor(f),
    s = current(f);
  const seasons = b.seasons.filter((x) => x.start !== f.startDate && x.start !== start);
  seasons.push({ ...s, end: seasonEnd(f) });
  seasons.push(b.seasons.find((x) => x.start === start) || { start });
  return { ...b, seasons };
}
/** The field as it is once its planned season begins. */
export function startedSeason(previous) {
  const next = previous.pendingSeason;
  const moved = previous.lat !== next.lat || previous.lon !== next.lon;
  return { ...previous, ...next, id: previous.id, book: newSeason(previous, next.startDate), pendingSeason: null,
    ...(moved ? { boundary: null, satellite: false } : {}) };
}
/** Records of this window that a save from another window, made at the same moment, has overwritten. */
export function keepLost(data, mine) {
  const known = new Set([...data.events.map((e) => e.id), ...data.deleted.events]);
  return mine.filter((e) => !known.has(e.id) && data.fields.some((f) => f.id === e.fieldId));
}
// A planned season is a copy of the settings on the day it was planned. What the farmer corrects about the
// place, soil or equipment afterwards belongs to that season too, unless it was set differently in the plan.
const CARRIED = [['lat','lon','regionId'],['name'],['areaHa','shifts'],['soilId','soilAuto'],['stonePct'],['profile'],
  ['layering'],['gmr'],['gwDepthM','gwSource'],['waterSource'],['startHour'],['ecw'],['salinity'],['pClass'],['kClass'],
  ['flowM3h','emitter'],['eu'],['maxHoursPerDay'],['waterDays']];
const sameSetting = (a, b, key) => {
  const norm = (v) => (v == null || v === false || (key === 'stonePct' && v === 0) ? null : v);
  return JSON.stringify(norm(a[key])) === JSON.stringify(norm(b[key]));
};
export function carryToPending(previous, field) {
  const plan = field?.pendingSeason;
  if (!previous || !plan) return field;
  const changed = {};
  for (const group of CARRIED) {
    if (group.every((key) => sameSetting(previous, field, key))) continue;
    if (group.every((key) => sameSetting(previous, plan, key)))
      for (const key of group) changed[key] = field[key] ?? null;
  }
  return Object.keys(changed).length ? { ...field, pendingSeason: { ...plan, ...changed } } : field;
}
export const matches = (e, f, period) =>
  period === 'all' ||
  (period === 'season' ? e.date >= f.startDate && e.date <= seasonEnd(f) : e.date.slice(0, 4) === period);
export const readingKey = (e) => JSON.stringify([e.fieldId, e.date, (e.meterId || '').trim().toLowerCase()]);
export const readingsOverlap = (a,b) => a.type === 'irrigation' && b.type === 'irrigation' &&
  Number.isFinite(a.meterBefore) && Number.isFinite(b.meterBefore) &&
  readingKey(a) === readingKey(b) && a.meterBefore < b.meterAfter && b.meterBefore < a.meterAfter;
export const sameReading = (a, b) =>
  a.type === 'irrigation' &&
  b.type === 'irrigation' &&
  readingKey(a) === readingKey(b) &&
  Number.isFinite(a.meterBefore) &&
  a.meterBefore === b.meterBefore &&
  a.meterAfter === b.meterAfter;
export function eventHours(e) {
  return Number.isFinite(e.hours) ? e.hours : Number.isFinite(e.minutes) ? e.minutes / 60 : null;
}
export function eventVolumeM3(e, f) {
  if (e.type !== 'irrigation') return 0;
  if (Number.isFinite(e.m3)) return e.m3;
  // Current pump settings cannot determine a past delivery.
  return Number.isFinite(e.flowAtTime) && eventHours(e) != null ? eventHours(e) * e.flowAtTime : 0;
}
// Older devices may already have intersecting readings. Preserve every raw
// record but count each interval only once in totals and the water balance.
export function accountedEvents(events) {
  const groups = new Map();
  const result = [...events];
  events.forEach((event, i) => {
    if (event?.type !== 'irrigation' || !Number.isFinite(event.meterBefore) ||
        !(event.meterAfter > event.meterBefore)) return;
    const key = readingKey(event);
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(i);
  });
  for (const indices of groups.values()) {
    indices.sort((a,b)=>events[a].meterBefore-events[b].meterBefore);
    let end = -Infinity;
    for (const i of indices) {
      const e = events[i];
      if (e.meterBefore < end)
        result[i] = {...e,m3:Math.max(0,e.meterAfter-end),overlapping:true};
      end = Math.max(end,e.meterAfter);
    }
  }
  return result;
}

export function orderInSeason(f, order, end = seasonEnd(f)) {
  if (order.season !== f.startDate || order.from < f.startDate || order.to > end) return false;
  const receipt = order.status === 'Suv olindi' ? order.receivedOn ?? order.updated : null;
  return !receipt || (receipt >= f.startDate && receipt <= end);
}
export function seasonTotals(f, events, today = todayTashkent()) {
  const list = accountedEvents(events).filter((e) => e.date <= today && e.fieldId === f.id && matches(e, f, 'season') && e.type === 'irrigation');
  const orders = bookFor(f).orders.filter((o) => orderInSeason(f,o) && statuses.indexOf(o.status) >= 2 &&
    (o.status !== 'Suv olindi' || (o.receivedOn ?? o.updated) <= today));
  const comparable = list.filter((e) => Number.isFinite(e.planM3) && eventVolumeM3(e, f) > 0);
  const used = list.reduce((a, e) => a + eventVolumeM3(e, f), 0);
  const received = orders.reduce((a, o) => a + (o.status === 'Suv olindi' ? (o.received ?? 0) : 0), 0);
  const approved = orders.reduce((a, o) => a + (o.approved ?? 0), 0);
  return {
    used,
    received,
    approved,
    plan: comparable.reduce((a, e) => a + (e.planM3 ?? 0), 0),
    actual: comparable.reduce((a, e) => a + eventVolumeM3(e, f), 0),
    compared: comparable.length,
  };
}
function update(ctx, field, props) {
  if (ctx.patchField(field.id, { book: { ...bookFor(field), ...props } })) {
    ctx.keepOpen(false);
    ctx.showBanner('Ma’lumotlar saqlandi.', 'ok');
  }
}
export function ledger(ctx, f) {
  const b = bookFor(f),
    s = current(f);
  const { used, approved, received, plan, actual, compared } = seasonTotals(f, ctx.events, ctx.today);
  const limit = input('water-limit', 'Suv olish limiti, m³', s.limit ?? '');
  const kg = input('crop-kg', 'Yig‘ilgan hosil, kg', s.kg ?? '');
  const end = input('season-end', 'Mavsum yakuni', seasonEnd(f), 'date');
  if (f.pendingSeason) end.node.max = addDays(f.pendingSeason.startDate,-1);
  const point = input('water-point', 'Suv olish nuqtasi', b.point);
  const supplier = input('water-supplier', 'Suv yetkazib beruvchi', b.supplier);
  const pump = input('pump-group', 'Umumiy nasos nomi', b.pump);
  for (const v of [point, supplier, pump]) v.node.setAttribute('inputmode', 'text');
  const balance = s.limit == null ? 'Limit kiritilmagan' : formatM3(s.limit - received);
  const save = button('Mavsumni saqlash', () => {
    const limitM3 = limit.node.value.trim() ? parseDecimal(limit.node.value) : null;
    const yieldKg = kg.node.value.trim() ? parseDecimal(kg.node.value) : null;
    if (
      !amount(limitM3) ||
      !amount(yieldKg) ||
      !isValidIsoDate(end.node.value) ||
      end.node.value < f.startDate || (f.pendingSeason && end.node.value >= f.pendingSeason.startDate)
    )
      return ctx.showBanner('Sana, hosil va limitni tekshiring.');
    const outside = b.orders.filter(o => o.season === f.startDate && !orderInSeason(f,o,end.node.value));
    if (outside.length && !window.confirm(outside.map(o=>o.from+' – '+o.to).join(', ')+
        ' davridagi buyurtmalar mavsumdan tashqarida. Ular saqlanadi va joriy limitdan chiqariladi. Davom etilsinmi?')) return;
    update(ctx, f, {
      point: point.node.value.trim(),
      supplier: supplier.node.value.trim(),
      pump: pump.node.value.trim(),
      seasons: [
        ...b.seasons.filter((x) => x.start !== f.startDate),
        { start: f.startDate, end: end.node.value, limit: limitM3, kg: yieldKg },
      ],
    });
  });
  return el(
    'section',
    { className: 'sec' },
    el('h2', { className: 'sec-title', text: 'Mavsum suv hisobi' }),
    el('p', { className: 'row-sub', text: formatDateFullUz(f.startDate) + ' – ' + formatDateFullUz(seasonEnd(f)) }),
    f.pendingSeason ? el('div',{className:'form-stack'},
      note('Kelgusi mavsum: '+formatDateUz(f.pendingSeason.startDate)+' · '+f.pendingSeason.name),
      button('Kelgusi rejani bekor qilish',()=>{
        if(window.confirm('Kelgusi mavsum rejasini bekor qilasizmi?')) ctx.patchField(f.id,{pendingSeason:null});
      })) : null,
    b.orders.some(o=>o.season===f.startDate && !orderInSeason(f,o))
      ? note('Mavsumdan tashqaridagi buyurtma limitga kirmadi. Reja bo‘limida tekshiring.', 'warn') : null,
    line('Limit qoldig‘i', balance),
    s.limit != null && received > s.limit ? note('Olingan suv limitdan oshdi.', 'warn') : null,
    line('Tasdiqlangan / olingan', formatM3(approved) + ' / ' + formatM3(received)),
    line('Dalaga berilgan', formatM3(used)),
    ctx.events.some(
      (e) =>
        e.fieldId === f.id &&
        e.type === 'irrigation' &&
        matches(e, f, 'season') &&
        !Number.isFinite(e.m3) &&
        !eventVolumeM3(e, f),
    )
      ? note('Sarfi noma’lum yozuvlar hajmga kiritilmadi.', 'warn')
      : null,
    line('Suv sarfi', formatNum(used / f.areaHa, 2) + ' m³/ga'),
    s.kg > 0 ? line('Hosilga suv sarfi', formatNum(used / s.kg, 3) + ' m³/kg') : null,
    compared
      ? line('Reja / amalda · ' + compared + ' yozuv', formatM3(plan) + ' / ' + formatM3(actual))
      : null,
    compared ? line('Farq', formatM3(actual - plan)) : null,
    el('p', {
      className: 'field-hint',
      text: 'Qoldiqdan faqat buyurtmada olingan suv ayiriladi. Sug‘orish yozuvlari alohida hisoblanadi.',
    }),
    fold(
      'Limit, hosil va suv manbai',
      el(
        'div',
        { className: 'form-stack', onInput: () => ctx.keepOpen(true) },
        end.box,
        el('p', {
          className: 'field-hint',
          text: 'Shu kundan keyin sug‘orish rejasi va yangi suv buyurtmalari to‘xtaydi.',
        }),
        limit.box,
        kg.box,
        point.box,
        supplier.box,
        pump.box,
        el('p', {
          className: 'field-hint',
          text: 'Bitta nasosdan foydalanadigan dalalarga bir xil nom yozing. Yangi mavsumni Dala → Tahrirlash orqali boshlang.',
        }),
        save,
      ),
    ),
    b.seasons.some((x) => x.start !== f.startDate)
      ? fold(
          'Avvalgi mavsumlar',
          b.seasons
            .filter((x) => x.start !== f.startDate)
            .map((x) => {
              const sums = seasonTotals({ ...f, startDate: x.start }, ctx.events);
              return line(x.start, formatM3(sums.used) + ' · ' + (x.kg ?? '—') + ' kg');
            }),
        )
      : null,
  );
}
export const overlap = (orders, r) => orders.find((o) => o.from <= r.to && o.to >= r.from);
export function uncovered(orders, req) {
  const missing = [];
  for (let d = req.from; d <= req.to; d = addDays(d, 1))
    if (!orders.some((o) => o.from <= d && d <= o.to)) missing.push(d);
  return missing;
}
export function remainingRequests(orders, req) {
  const parts = [];
  for (const day of uncovered(orders, req)) {
    const last = parts.at(-1);
    if (!last || addDays(last.to,1) !== day) parts.push({from:day,to:day,m3:0});
    const part = parts.at(-1);
    part.to = day;
    part.m3 += req.daily?.find(item=>item.date===day)?.m3 ?? 0;
  }
  return parts.filter(part=>part.m3>0);
}

export function requests(ctx, f, req, copyText) {
  const b = bookFor(f),
    ordersThisSeason = b.orders.filter((o) => orderInSeason(f,o)),
    existing = req && overlap(ordersThisSeason, req);
  const missing = existing ? uncovered(ordersThisSeason, req) : [];
  const content = [el('h2', { className: 'sec-title', text: 'Suv buyurtmalari' })];
  if (req?.m3 > 0 && f.waterSource === 'canal') {
    if (existing)
      content.push(
        note(
          'Ushbu davr bilan kesishadigan buyurtma bor · ' +
            existing.from +
            ' – ' +
            existing.to +
            ' · ' +
            existing.status +
            '. Takroran hisoblanmaydi.' +
            (missing.length
              ? ' Buyurtma berilmagan kunlar · ' + missing.map((d) => formatDateUz(d)).join(', ')
              : ''),
          'warn',
        ),
      );
    else if (!b.point || !b.supplier)
      content.push(
        note('Avval suv olish nuqtasi va yetkazib beruvchini kiriting.'),
        button('Dalada to‘ldirish', () => ctx.navigate('field')),
      );
    else
      content.push(
        button('Qoralamani saqlash · ' + formatM3(req.m3), () =>
          update(ctx, f, {
            orders: [
              ...b.orders,
              {
                season: f.startDate,
                from: req.from,
                to: req.to,
                point: b.point,
                supplier: b.supplier,
                m3: req.m3,
                status: statuses[0],
                updated: ctx.today,
              },
            ],
          }),
        ),
      );
  }
  if (existing && missing.length && f.waterSource === 'canal') {
    const parts = remainingRequests(ordersThisSeason, req);
    if (!parts.length) content.push(note('Qolgan kunlarga qo‘shimcha suv kerak emas.'));
    for (const part of parts) {
      const text = copyText?.(part) || '';
      const fallback = el('textarea',{className:'input copy-area',hidden:true,readonly:true,'aria-label':'Qo‘shimcha ariza'});
      fallback.value = text;
      const order = {...part,season:f.startDate,point:b.point,supplier:b.supplier,status:statuses[0],updated:ctx.today};
      content.push(el('div',{className:'form-stack'},
        line(part.from+' – '+part.to,formatM3(part.m3)),
        !b.point || !b.supplier ? button('Suv manbaini to‘ldirish',()=>ctx.navigate('field'))
        : button('Qolgan kunlar uchun qoralama saqlash',()=>update(ctx,f,{orders:[...b.orders,order]})),
        text ? button('Qolgan kunlar arizasini nusxalash',async()=>{
          try {
            await navigator.clipboard.writeText(text);
            ctx.showBanner('Ariza nusxalandi.', 'ok');
          } catch {
            fallback.hidden=false;
            fallback.focus();
            fallback.select();
          }
        }) : null, fallback));
    }
  }
  for (const [idx, o] of [...b.orders.entries()].reverse()) {
    const stage = statuses.indexOf(o.status);
    const vol = input(
      'amount-' + idx,
      stage === 2 ? 'Haqiqiy olingan suv, m³' : 'Tasdiqlangan hajm, m³',
      formatNum(o.approved ?? o.m3, 3),
    );
    const controls = [];
    const owner = {...f,startDate:o.season};
    if (!orderInSeason(owner,o)) {
      controls.push(note('Mavsumdan tashqarida · limitga kiritilmagan.', 'warn'));
      const target = {...o,season:f.startDate};
      if (o.season !== f.startDate && orderInSeason(f,target) && !overlap(ordersThisSeason,target))
        controls.push(button('Joriy mavsumga o‘tkazish',()=>{
          if (window.confirm('Buyurtma joriy limitga o‘tkazilsinmi?'))
            update(ctx,f,{orders:b.orders.map(row=>row===o?target:row)});
        }));
    }
    const receivedOn = input('received-on-' + idx, 'Suv olingan sana', ctx.today, 'date');
    receivedOn.node.max = ctx.today;
    receivedOn.node.min = o.season;
    const reason = input('early-reason-' + idx, 'Erta yetkazilgan suv sababi');
    reason.node.inputMode = 'text';
    if (stage === 2) {
      const sync = () => {
        reason.box.hidden = receivedOn.node.value >= o.from;
      };
      receivedOn.node.addEventListener('input', sync);
      sync();
      controls.push(receivedOn.box, reason.box);
    }
    if (stage === 1 || stage === 2) controls.push(vol.box);
    if (stage < 3)
      controls.push(
        button(
          ['Topshirildi deb belgilash', 'Tasdiqlangan hajmni saqlash', 'Olingan suvni saqlash'][stage],
          () => {
            const value = parseDecimal(vol.node.value);
            if (stage > 0 && !(value >= 0)) return ctx.showBanner('Hajmni tekshiring.');
            if (
              stage === 2 &&
              value > o.approved &&
              !window.confirm('Olingan suv tasdiqlangan hajmdan ko‘p. Yozilsinmi?')
            )
              return;
            const receipt = {};
            if (stage === 2) {
              const day = receivedOn.node.value;
              if (!isValidIsoDate(day) || day > ctx.today || day < o.season || day > seasonEnd(owner))
                return ctx.showBanner('Qabul sanasi mavsum doirasida bo‘lsin va bugundan oshmasin.');
              receipt.receivedOn = day;
              if (day < o.from) {
                receipt.earlyReason = reason.node.value.trim();
                if (!receipt.earlyReason) return ctx.showBanner('Erta yetkazib berish sababini kiriting.');
                if (!window.confirm(day + ' kuni muddatidan oldin olingan suvni yozasizmi?')) return;
              }
            }
            const orders = b.orders.slice();
            orders[idx] = {
              ...o,
              status: statuses[stage + 1],
              updated: ctx.today,
              ...(stage === 1 ? { approved: value } : stage === 2 ? { received: value, ...receipt } : {}),
            };
            update(ctx, f, { orders });
          },
        ),
      );
    if (stage === 0)
      controls.push(
        button('Qoralamani olib tashlash', () => update(ctx, f, { orders: b.orders.filter((x) => x !== o) })),
      );
    else
      controls.push(
        button('Oldingi holatga qaytarish', () => {
          if (!window.confirm('Oxirgi holat o‘zgarishini bekor qilasizmi?')) return;
          const orders = b.orders.slice();
          orders[idx] = {
            ...o,
            status: statuses[stage - 1],
            updated: ctx.today,
            received: null,
            receivedOn: null,
            earlyReason: null,
            ...(stage === 2 ? { approved: null } : {}),
          };
          update(ctx, f, { orders });
        }),
      );
    content.push(
      fold(
        o.from + ' – ' + o.to + ' · ' + o.status,
        el(
          'div',
          { className: 'form-stack', onInput: () => ctx.keepOpen(true) },
          el('p', { text: o.supplier + ' · ' + o.point + ' · ' + o.updated }),
          o.season !== f.startDate ? note('Avvalgi mavsum · ' + o.season) : null,
          stage === 3
            ? note(
                'Qabul sanasi · ' +
                  (o.receivedOn || 'eski yozuvda ko‘rsatilmagan') +
                  (o.earlyReason ? ' · ' + o.earlyReason : ''),
              )
            : null,
          line('So‘ralgan', formatM3(o.m3)),
          o.approved != null ? line('Tasdiqlangan', formatM3(o.approved)) : null,
          o.received != null ? line('Olingan', formatM3(o.received)) : null,
          ...controls,
        ),
      ),
    );
  }
  if (content.length === 1) return null;
  return el(
    'section',
    { className: 'sec' },
    content,
    el('p', {
      className: 'field-hint',
      text: 'Holatlar faqat shu ilovada yuritiladi. Buyurtma tashkilotga avtomatik yuborilmaydi.',
    }),
  );
}
export function conflicts(rows) {
  const ids = new Set();
  for (const x of rows)
    for (const y of rows) {
      if (
        x.id !== y.id &&
        x.pump &&
        x.pump === y.pump &&
        x.start &&
        y.start &&
        (x.startMs ?? Date.parse(x.start + '+05:00')) < (y.endMs ?? Date.parse(y.end + '+05:00')) &&
        (y.startMs ?? Date.parse(y.start + '+05:00')) < (x.endMs ?? Date.parse(x.end + '+05:00'))
      ) {
        ids.add(x.id);
        ids.add(y.id);
      }
    }
  return ids;
}
export function fieldQueue(ctx) {
  if (ctx.isDemo || ctx.fields.length < 2) return null;
  const rows = ctx.fields
    .map((f) => {
      const model = ctx.modelFor(f),
        r = model?.rec;
      const planned = r?.status === 'rain_wait' ? [] : model?.shiftPlan || [];
      const day = planned[0],
        runs = day?.runs || [];
      return {
        id: f.id,
        name: f.name,
        pump: bookFor(f).pump.trim().toLowerCase(),
        date: day?.date || r?.date,
        planned,
        start: runs[0]?.start,
        end: runs.at(-1)?.end,
        volume: r?.perDay?.[0]?.m3 ?? r?.volumeM3,
        source: ctx.sourceFor(f),
        runs,
      };
    })
    .sort((a, b) => (a.start || a.date || 'Z').localeCompare(b.start || b.date || 'Z'));
  const clash = conflicts(
    rows.flatMap((x) =>
      x.planned.map((d) => ({ id: x.id, pump: x.pump, start: d.runs[0]?.start, end: d.runs.at(-1)?.end, startMs:d.runs[0]?.startMs, endMs:d.runs.at(-1)?.endMs })),
    ),
  );
  return el(
    'section',
    { className: 'sec' },
    el('h2', { className: 'sec-title', text: 'Dalalar navbati' }),
    clash.size
      ? note('Bir nasos uchun vaqtlar kesishadi. Dala sozlamasida boshlash soatini o‘zgartiring.', 'warn')
      : null,
    rows.map((x) =>
      el(
        'div',
        { className: 'row' },
        el(
          'div',
          { className: 'row-main' },
          el('strong', { text: x.name }),
          el('span', {
            className: 'row-sub',
            text:
              x.date && x.volume > 0
                ? (x.date === ctx.today ? 'Bugun' : formatDateUz(x.date)) +
                  ' · ' +
                  formatM3(x.volume) +
                  (x.start
                    ? ' · ' +
                      x.start.slice(11) +
                      ' – ' +
                      (x.end.slice(0, 10) !== x.start.slice(0, 10) ? 'ertasi ' : '') +
                      x.end.slice(11)
                    : '')
                : 'Yaqin sug‘orish sanasi yo‘q',
          }),
          el('span', {
            className: 'row-sub',
            text: x.source + (x.runs.length ? ' · ' + x.runs.length + ' navbat' : ''),
          }),
          clash.has(x.id) ? el('span', { className: 'pill is-warn', text: 'Vaqt kesishadi' }) : null,
        ),
        button('Ochish', () => {
          ctx.selectField(x.id);
          ctx.navigate('today');
        }),
      ),
    ),
  );
}
