import { addDays, systemFlowM3h } from '../engine/index.mjs';
import { el, formatM3, formatNum, parseDecimal, isValidIsoDate, formatDateUz } from './dom.mjs';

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
const button = (text, fn) => el('button', { type: 'button', className: 'btn btn-secondary', text, onClick: fn });
function input(id, label, value = '', type = 'text') {
  const node = el('input', { id, value, type, maxlength: 120, inputmode: type === 'text' ? 'decimal' : null });
  return { node, box: el('div', { className: 'field-group' }, el('label', { for: id, text: label }), node) };
}
const amount = (n) => n == null || (Number.isFinite(n) && n >= 0);
const text = (s) => typeof s === 'string' && s.length <= 160;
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
    b.orders.every(
      (o) =>
        o &&
        isValidIsoDate(o.from) &&
        isValidIsoDate(o.to) &&
        o.to >= o.from &&
        isValidIsoDate(o.season) &&
        text(o.point) &&
        text(o.supplier) &&
        statuses.includes(o.status) &&
        amount(o.m3) &&
        o.m3 > 0 &&
        amount(o.approved) &&
        amount(o.received) &&
        isValidIsoDate(o.updated),
    )
  );
}
export const bookFor = (f) => f.book || { seasons: [], orders: [], point: '', supplier: '', pump: '' };
export const current = (f) => bookFor(f).seasons.find((s) => s.start === f.startDate) || { start: f.startDate };
export function seasonEnd(f) {
  const s = current(f);
  const next = bookFor(f)
    .seasons.map((row) => row.start)
    .filter((start) => start > f.startDate)
    .sort()[0];
  const defaultEnd = addDays(f.startDate, 364);
  const chosen = s.end || defaultEnd;
  return next && next <= chosen ? addDays(next, -1) : chosen;
}
export function newSeason(f, start) {
  const b = bookFor(f),
    s = current(f);
  const seasons = b.seasons.filter((x) => x.start !== f.startDate && x.start !== start);
  seasons.push({ ...s, end: seasonEnd(f) });
  seasons.push(b.seasons.find((x) => x.start === start) || { start });
  return { ...b, seasons };
}
export const matches = (e, f, period) =>
  period === 'all' ||
  (period === 'season' ? e.date >= f.startDate && e.date <= seasonEnd(f) : e.date.slice(0, 4) === period);
export function eventVolumeM3(e, f) {
  if (e.type !== 'irrigation') return 0;
  if (Number.isFinite(e.m3)) return e.m3;
  return f && Number.isFinite(e.hours) ? e.hours * (systemFlowM3h(f) || 0) : 0;
}
export function seasonTotals(f, events) {
  const list = events.filter((e) => e.fieldId === f.id && matches(e, f, 'season') && e.type === 'irrigation');
  const orders = bookFor(f).orders.filter((o) => o.season === f.startDate);
  const used = list.reduce((a, e) => a + eventVolumeM3(e, f), 0);
  const received = orders.reduce((a, o) => a + (o.received ?? 0), 0);
  const approved = orders.reduce((a, o) => a + (o.approved ?? 0), 0);
  return {
    used,
    received,
    approved,
    plan: list.reduce((a, e) => a + (e.planM3 ?? 0), 0),
    actual: list.filter((e) => Number.isFinite(e.planM3)).reduce((a, e) => a + eventVolumeM3(e, f), 0),
    compared: list.filter((e) => Number.isFinite(e.planM3)).length,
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
  const { used, approved, received, plan, actual, compared } = seasonTotals(f, ctx.events);
  const limit = input('water-limit', 'Suv olish limiti, m³', s.limit ?? '');
  const kg = input('crop-kg', 'Yig‘ilgan hosil, kg', s.kg ?? '');
  const end = input('season-end', 'Mavsum yakuni', seasonEnd(f), 'date');
  const point = input('water-point', 'Suv olish nuqtasi', b.point);
  const supplier = input('water-supplier', 'Suv yetkazib beruvchi', b.supplier);
  const pump = input('pump-group', 'Umumiy nasos nomi', b.pump);
  for (const v of [point, supplier, pump]) v.node.setAttribute('inputmode', 'text');
  const balance = s.limit == null ? 'Limit kiritilmagan' : formatM3(s.limit - received);
  const save = button('Mavsumni saqlash', () => {
    const limitM3 = limit.node.value.trim() ? parseDecimal(limit.node.value) : null;
    const yieldKg = kg.node.value.trim() ? parseDecimal(kg.node.value) : null;
    if (!amount(limitM3) || !amount(yieldKg) || !isValidIsoDate(end.node.value) || end.node.value < f.startDate)
      return ctx.showBanner('Sana, hosil va limitni tekshiring.');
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
    el('p', { className: 'row-sub', text: f.startDate + ' – ' + seasonEnd(f) }),
    line('Limit qoldig‘i', balance),
    s.limit != null && received > s.limit ? note('Olingan suv limitdan oshdi.', 'warn') : null,
    line('Tasdiqlangan / olingan', formatM3(approved) + ' / ' + formatM3(received)),
    line('Dalaga berilgan', formatM3(used)),
    line('Suv sarfi', formatNum(used / f.areaHa, 2) + ' m³/ga'),
    s.kg > 0 ? line('Hosilga suv sarfi', formatNum(used / s.kg, 3) + ' m³/kg') : null,
    compared ? line('Reja / amalda · ' + compared + ' yozuv', formatM3(plan) + ' / ' + formatM3(actual)) : null,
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
export function requests(ctx, f, req) {
  const b = bookFor(f),
    existing = overlap(b.orders, req || { from: '9999', to: '9999' });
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
            '. Takroran hisoblanmaydi.',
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
  for (const [idx, o] of [...b.orders.entries()].reverse()) {
    const stage = statuses.indexOf(o.status);
    const vol = input(
      'amount-' + idx,
      stage === 2 ? 'Haqiqiy olingan suv, m³' : 'Tasdiqlangan hajm, m³',
      formatNum(o.approved ?? o.m3, 3),
    );
    const controls = [];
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
            const orders = b.orders.slice();
            orders[idx] = {
              ...o,
              status: statuses[stage + 1],
              updated: ctx.today,
              ...(stage === 1 ? { approved: value } : stage === 2 ? { received: value } : {}),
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
        x.start < y.end &&
        y.start < x.end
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
      x.planned.map((d) => ({ id: x.id, pump: x.pump, start: d.runs[0]?.start, end: d.runs.at(-1)?.end })),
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
                      x.start.slice(11, 16) +
                      ' – ' +
                      (x.end.slice(0, 10) !== x.start.slice(0, 10) ? 'ertasi ' : '') +
                      x.end.slice(11, 16)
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
