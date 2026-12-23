import { CROPS, addDays, diffDays } from '../engine/index.mjs';
import {
  clear,
  el,
  formatDateFullUz,
  formatDateUz,
  formatNum,
  isValidIsoDate,
  triggerDownload,
} from './dom.mjs';

const UTF8_ENCODER = new TextEncoder();
let tipCounter = 0;

const STAGE_ORDER = ['ini', 'dev', 'mid', 'late'];

const PHASE_SHORT_UZ = {
  ini: 'Boshi',
  dev: 'O‘sish',
  mid: 'Gullash',
  late: 'Pishish',
};

const FERT_STATUS_INFO = {
  due: { label: 'Bajarish vaqti', cls: 'is-warn' },
  next: { label: 'Keyingi', cls: 'is-info' },
  future: { label: 'Oldinda', cls: 'is-muted' },
  past: { label: 'O‘tgan', cls: 'is-muted' },
};

const SOWING_STATUS_INFO = {
  wait: { label: 'Kuting', cls: 'is-muted' },
  soon: { label: 'Yaqin', cls: 'is-warn' },
  ready: { label: 'Ekish mumkin', cls: 'is-ok' },
  passed: { label: 'O‘tib ketdi', cls: 'is-bad' },
};

const MILESTONE_UZ = {
  emergence: 'Unib chiqish',
  square: 'Shonalash',
  flower: 'Gullash',
  boll_open: 'Ko‘sak ochilishi',
  ready: 'Terimga tayyor',
};

const FERT_NOTE_UZ = {
  no_soil_test: {
    cls: 'is-warn',
    text: 'Tuproq tahlili kiritilmagan — fosfor va kaliy o‘rtacha ta’minlangan yer uchun taxminan olindi. Imkon bo‘lsa, tuproq tahlilini kiriting.',
  },
  low_confidence: {
    cls: 'is-warn',
    text: 'Bu ekin uchun o‘g‘it me’yori past ishonchli (umumiy taxminiy yo‘l-yo‘riq). Mahalliy agronom bilan maslahatlashing.',
  },
  salt_caution: {
    cls: 'is-warn',
    text: 'Sho‘rlangan dala: o‘g‘itni katta dozada birdaniga bermang, kichik bo‘lib bering va xlorli o‘g‘itdan ehtiyot bo‘ling.',
  },
  stop_nitrogen: {
    cls: 'is-info',
    text: 'Bu mavsum uchun azotli o‘g‘it berish muddati tugagan. Kech berilgan azot hosilning pishishini kechiktiradi.',
  },
};

function svgEl(tag, attrs = null, ...children) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined || v === false) continue;
      if (String(v).startsWith('var(')) {
        node.setAttribute('style', `${node.getAttribute('style') ?? ''}${k}:${v};`);
      } else {
        node.setAttribute(k, String(v));
      }
    }
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    node.appendChild(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

function escapeIcsText(str) {
  return String(str ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function foldIcsLine(line) {
  if (UTF8_ENCODER.encode(line).length <= 75) return line;
  const parts = [];
  let cur = '';
  let curBytes = 0;
  for (const ch of line) {
    const b = UTF8_ENCODER.encode(ch).length;
    if (curBytes + b > 75) {
      parts.push(cur);
      cur = ` ${ch}`;
      curBytes = 1 + b;
    } else {
      cur += ch;
      curBytes += b;
    }
  }
  if (cur.length > 0) parts.push(cur);
  return parts.join('\r\n');
}

function formatUtcStamp(iso) {
  const ms = Date.parse(iso);
  const dt = new Date(Number.isFinite(ms) ? ms : 0);
  const y = String(dt.getUTCFullYear()).padStart(4, '0');
  const mo = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  const hh = String(dt.getUTCHours()).padStart(2, '0');
  const mm = String(dt.getUTCMinutes()).padStart(2, '0');
  const ss = String(dt.getUTCSeconds()).padStart(2, '0');
  return `${y}${mo}${d}T${hh}${mm}${ss}Z`;
}

function compactDate(iso) {
  return iso.replace(/-/g, '');
}

/**
 * Build RFC 5545 calendar text for coming crop tasks as all-day events with a morning alarm (07:00).
 * @param {{ fieldId: string, fieldName: string, items: Array<{ id: string, date: string, titleUz: string, howUz?: string, whyUz?: string }>, now: string }} params
 * @returns {string}
 */
export function buildTasksIcs({ fieldId, fieldName, items, now }) {
  const dtstamp = formatUtcStamp(now);
  const safeFieldId = String(fieldId || 'dala').replace(/[^a-zA-Z0-9_-]+/g, '-');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Tomchi//Crop Tasks//UZ',
    'CALSCALE:GREGORIAN',
  ];

  for (const item of items || []) {
    if (!item || !isValidIsoDate(item.date)) continue;
    const endIso = addDays(item.date, 1);
    const uid = `tomchi-task-${safeFieldId}-${String(item.id || item.date).replace(/[^a-zA-Z0-9_-]+/g, '-')}@tomchi`;
    const summary = `${fieldName || 'Dala'}: ${item.titleUz || 'Ekin ishi'}`;
    const descParts = [];
    if (item.howUz) descParts.push(item.howUz);
    if (item.whyUz) descParts.push(item.whyUz);
    const description = descParts.join(' ');

    lines.push(
      'BEGIN:VEVENT',
      `UID:${uid}`,
      `DTSTAMP:${dtstamp}`,
      `DTSTART;VALUE=DATE:${compactDate(item.date)}`,
      `DTEND;VALUE=DATE:${compactDate(endIso)}`,
      `SUMMARY:${escapeIcsText(summary)}`,
      description ? `DESCRIPTION:${escapeIcsText(description)}` : null,
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      'TRIGGER:PT7H',
      `DESCRIPTION:${escapeIcsText(summary)}`,
      'END:VALARM',
      'END:VEVENT'
    );
  }

  lines.push('END:VCALENDAR');
  return `${lines.filter(Boolean).map(foldIcsLine).join('\r\n')}\r\n`;
}

function getFieldEvents(ctx, field) {
  const list = Array.isArray(ctx?.events)
    ? ctx.events
    : typeof ctx?.getEvents === 'function'
      ? ctx.getEvents()
      : [];
  return list.filter((e) => e && e.fieldId === field.id);
}

function helpChip(label, tipText) {
  tipCounter += 1;
  const tipId = `cp-tip-${tipCounter}`;
  const tip = el('div', {
    id: tipId,
    className: 'cp-help-tip',
    hidden: true,
    role: 'note',
    text: tipText,
  });
  const btn = el('button', {
    type: 'button',
    className: 'cp-help-btn',
    'aria-label': label,
    'aria-expanded': 'false',
    'aria-controls': tipId,
    text: '?',
    onClick: () => {
      const next = tip.hidden;
      tip.hidden = !next;
      btn.setAttribute('aria-expanded', String(next));
    },
  });
  return el(
    'div',
    { className: 'cp-stack-sm' },
    el('div', { className: 'cp-help-wrap' }, el('span', { className: 'field-hint', text: label }), btn),
    tip
  );
}

function stageButtonsFor(crop) {
  if (crop?.id === 'cotton') {
    return [
      { stage: 'dev', label: 'Shonaladi' },
      { stage: 'mid', label: 'Gulladi' },
      { stage: 'late', label: 'Ko‘sak ochildi' },
    ];
  }
  if (crop?.perennial) {
    return [
      { stage: 'dev', label: 'Meva tugdi' },
      { stage: 'mid', label: 'Meva o‘sdi' },
      { stage: 'late', label: 'Pishdi' },
    ];
  }
  return [
    { stage: 'dev', label: 'Shoxladi' },
    { stage: 'mid', label: 'Gulladi' },
    { stage: 'late', label: 'Pishdi' },
  ];
}

function formatKg(val) {
  if (!Number.isFinite(Number(val))) return '—';
  const n = Number(val);
  return `${formatNum(n, n < 10 && n % 1 !== 0 ? 1 : 0)} kg`;
}

function formatDaysDelta(today, targetDate) {
  if (!isValidIsoDate(today) || !isValidIsoDate(targetDate)) return '';
  const d = diffDays(today, targetDate);
  if (d === 0) return 'bugun';
  if (d === 1) return 'ertaga';
  if (d > 1) return `${d} kundan keyin`;
  if (d === -1) return 'kecha';
  return `${Math.abs(d)} kun oldin`;
}

function hasValidPhases(phases) {
  return (
    Array.isArray(phases) &&
    phases.length === 4 &&
    phases.every((p) => p && STAGE_ORDER.includes(p.code) && isValidIsoDate(p.from) && isValidIsoDate(p.to))
  );
}

function renderSeasonTrack(phases, phaseCode, today, fallbackStageDays, fallbackStage, fallbackProgress) {
  const usePhases = hasValidPhases(phases);
  const w = 296;
  const barX = 4;
  const barW = w - 8;
  const barY = 24;
  const barH = 20;

  const fills = {
    ini: 'var(--surface-muted)',
    dev: 'var(--water-soft)',
    mid: 'var(--chart-green)',
    late: 'var(--phase-late)',
  };

  let items;
  let activeCode = null;
  let total = 0;
  let markerRatio = null;

  if (usePhases) {
    const startIso = phases[0].from;
    const endIso = phases[3].to;
    total = Math.max(1, diffDays(startIso, endIso));
    activeCode = phaseCode && STAGE_ORDER.includes(phaseCode) ? phaseCode : null;
    items = phases.map((p) => {
      const xOff = Math.max(0, diffDays(startIso, p.from));
      const span = Math.max(0, diffDays(p.from, p.to));
      return {
        code: p.code,
        label: p.shortUz || PHASE_SHORT_UZ[p.code] || p.code,
        days: Number.isFinite(Number(p.days)) ? Number(p.days) : span,
        xRatio: xOff / total,
        wRatio: span / total,
      };
    });
    if (activeCode && isValidIsoDate(today)) {
      markerRatio = Math.max(0, Math.min(1, diffDays(startIso, today) / total));
    }
  } else {
    const days = Array.isArray(fallbackStageDays) && fallbackStageDays.length === 4 ? fallbackStageDays : [30, 40, 45, 30];
    total = days.reduce((s, d) => s + Math.max(1, Number(d) || 1), 0);
    activeCode = fallbackStage && STAGE_ORDER.includes(fallbackStage) ? fallbackStage : null;
    let acc = 0;
    items = STAGE_ORDER.map((code, idx) => {
      const d = Math.max(1, Number(days[idx]) || 1);
      const item = {
        code,
        label: PHASE_SHORT_UZ[code],
        days: d,
        xRatio: acc / total,
        wRatio: d / total,
      };
      acc += d;
      return item;
    });
    const p = Number.isFinite(Number(fallbackProgress)) ? Math.max(0, Math.min(1, Number(fallbackProgress))) : null;
    if (p !== null && activeCode) markerRatio = p;
  }

  const rects = items.map((it) => {
    const isCur = it.code === activeCode;
    return svgEl('rect', {
      x: (barX + it.xRatio * barW).toFixed(1),
      y: barY + (isCur ? 0 : 3),
      width: Math.max(2, it.wRatio * barW - 1.5).toFixed(1),
      height: barH - (isCur ? 0 : 6),
      rx: 6,
      fill: fills[it.code] || 'var(--surface-muted)',
    });
  });

  let marker = null;
  if (markerRatio !== null && activeCode) {
    const mx = barX + markerRatio * barW;
    marker = [
      svgEl('line', {
        x1: mx.toFixed(1),
        y1: 10,
        x2: mx.toFixed(1),
        y2: barY + barH + 8,
        stroke: 'var(--accent-dark)',
        'stroke-width': 3,
        'stroke-linecap': 'round',
      }),
      svgEl('circle', {
        cx: mx.toFixed(1),
        cy: 10,
        r: 5,
        fill: 'var(--accent-dark)',
      }),
    ];
  }

  const svg = svgEl(
    'svg',
    {
      class: 'cp-season-svg track',
      viewBox: `0 0 ${w} 62`,
      role: 'img',
      'aria-label': `Mavsum chizig‘i: jami ${total} kun`,
    },
    svgEl('title', null, `Ekin mavsumi — 4 ta davr, jami ${total} kun`),
    ...rects,
    marker
  );

  const legend = el(
    'div',
    { className: 'cp-phase-legend' },
    items.map((it) =>
      el(
        'div',
        { className: `cp-phase-legend-item${it.code === activeCode ? ' is-current' : ''}` },
        el('span', { className: `cp-phase-swatch is-${it.code}` }),
        el('span', null, `${it.label} · `, el('span', { className: 'nowrap', text: `${it.days} kun` }))
      )
    )
  );

  return el('div', { className: 'cp-stack-sm' }, svg, legend);
}

function renderStatusCard(field, mField, advice, crop, today, isOffline, ctx) {
  const stage = mField?.stage ?? null;
  const phases = hasValidPhases(mField?.phases) ? mField.phases : null;
  const phaseCode = mField?.phaseCode ?? null;
  const currentPhase = phases && phaseCode ? phases.find((p) => p.code === phaseCode) || null : null;
  const stageDays = mField?.stages?.stageDays ?? crop?.stageDays ?? null;
  const starts = mField?.stages?.starts ?? null;
  const phaseLabel = currentPhase?.nameUz || mField?.phaseUz || PHASE_SHORT_UZ[phaseCode || stage] || '';

  let heading = phaseLabel || 'Mavsum holati';
  let sub = '';
  let pillText = '';
  let pillCls = 'is-info';

  if (stage === 'before' || (phases && phaseCode === null && isValidIsoDate(today) && today < phases[0].from)) {
    heading = crop?.perennial ? 'Mavsum hali boshlanmagan' : 'Ekin hali ekilmagan';
    pillText = 'Tayyorgarlik';
    pillCls = 'is-warn';
    const left = isValidIsoDate(field.startDate) ? diffDays(today, field.startDate) : null;
    sub =
      left !== null && left > 0
        ? `${crop?.perennial ? 'Kurtak yozishi' : 'Ekish sanasi'}: ${formatDateFullUz(field.startDate)} (${left} kun qoldi). Keyingi qadam: pastdagi ekish va tayyorgarlik ishlarini ko‘ring.`
        : 'Keyingi qadam: tuproq haroratini tekshiring va mavsum oldi ishlarni bajaring.';
  } else if (stage === 'after' || (phases && phaseCode === null && isValidIsoDate(today) && today > phases[3].to)) {
    heading = 'Mavsum tugagan';
    pillText = 'Yakunlangan';
    pillCls = 'is-ok';
    sub = 'Keyingi qadam: quvurlarni sovuqdan oldin bo‘shating, sho‘r dala bo‘lsa kuzgi-qishki sho‘r yuvishni rejalang va keyingi mavsum ekish muddatini pastdan ko‘ring.';
  } else if (phaseCode || stage) {
    heading = phaseLabel || 'Faol mavsum';
    let pct = null;
    if (phases && isValidIsoDate(today)) {
      const totalSpan = Math.max(1, diffDays(phases[0].from, phases[3].to));
      pct = Math.round(Math.max(0, Math.min(1, diffDays(phases[0].from, today) / totalSpan)) * 100);
    } else if (Number.isFinite(Number(mField?.stageProgress))) {
      pct = Math.round(mField.stageProgress * 100);
    }
    pillText = pct !== null ? `${pct}% o‘tdi` : 'Faol';
    pillCls = 'is-ok';
    if (Number.isFinite(Number(mField?.daysToNextStage)) && mField.daysToNextStage > 0) {
      sub = `Keyingi davrgacha taxminan ${mField.daysToNextStage} kun qoldi.`;
    } else if (phases?.[3]?.to && isValidIsoDate(phases[3].to)) {
      sub = `Mavsum oxiri: ${formatDateUz(phases[3].to)} (${formatDaysDelta(today, phases[3].to)}).`;
    } else if (starts?.end && isValidIsoDate(starts.end)) {
      sub = `Mavsum oxiri: ${formatDateUz(starts.end)} (${formatDaysDelta(today, starts.end)}).`;
    }
  } else {
    heading = crop?.nameUz || 'Ekin';
    sub = 'Ekin muddatini tekshiring.';
    pillText = 'Ma’lumot yo‘q';
    pillCls = 'is-muted';
  }

  return el(
    'div',
    { className: 'crop-status' },
    el('section', { className: 'sec sec-decision tone-accent' },
      isOffline
        ? el('div', {
            className: 'note is-warn',
            text: 'Internet yo‘q — o‘rtacha harorat bo‘yicha hisoblandi.',
          })
        : null,
      el(
        'div',
        { className: 'cp-item-head' },
        el('div', { className: 'cp-stack-sm' },
          el('span', { className: 'field-hint', text: `${crop?.nameUz || 'Ekin'} · ${formatNum(field.areaHa, 2)} ga` }),
          el('h1', { text: heading })
        ),
        el('span', { className: `pill ${pillCls}`, text: pillText })
      ),
      sub ? el('p', { className: 'sec-lead', text: sub }) : null
    ),
    el('section', { className: 'sec crop-status-details' },
      phases || stageDays ? renderSeasonTrack(phases, phaseCode, today, stageDays, stage, mField?.stageProgress) : null,
      advice && (advice.waterUz || advice.careUz)
        ? el(
            'div',
            { className: 'cp-advice-grid' },
            advice.waterUz
              ? el(
                  'div',
                  { className: 'cp-advice-row' },
                  el('span', { className: 'cp-advice-label', text: 'Suvga ehtiyoj' }),
                  advice.waterUz
                )
              : null,
            advice.careUz
              ? el(
                  'div',
                  { className: 'cp-advice-row' },
                  el('span', { className: 'cp-advice-label', text: 'Nimaga e’tibor bering' }),
                  advice.careUz
                )
              : null
          )
        : null,
      !isValidIsoDate(field.startDate)
        ? el('button', {
            type: 'button',
            className: 'btn btn-secondary btn-block',
            text: 'Sanani tekshirish',
            onClick: () => ctx.editField?.(field.id),
          })
        : null
    )
  );
}

function renderTaskItem(task, field, today, ctx, { showDone = true } = {}) {
  const isDue = task.status === 'due';
  const dateText =
    task.until && isValidIsoDate(task.until) && task.until !== task.date
      ? `${formatDateUz(task.date)} – ${formatDateUz(task.until)}`
      : isValidIsoDate(task.date)
        ? `${formatDateUz(task.date)} (${formatDaysDelta(today, task.date)})`
        : '';

  return el(
    'li',
    { className: 'cp-list-item row' },
    el(
      'div',
      { className: 'cp-item-head' },
      el('div', { className: 'cp-item-title row-main', text: task.titleUz || 'Ish' }),
      el('span', {
        className: `pill ${isDue ? 'is-warn' : task.status === 'past' ? 'is-muted' : 'is-info'}`,
        text: isDue ? 'Bajarish vaqti' : task.status === 'past' ? 'O‘tgan' : 'Yaqin',
      })
    ),
    dateText ? el('div', { className: 'cp-item-meta', text: dateText }) : null,
    task.howUz ? el('p', { className: 'row-sub', text: task.howUz }) : null,
    task.whyUz ? el('p', { className: 'field-hint', text: `Nega: ${task.whyUz}` }) : null,
    showDone ? taskDoneButton(task, field, today, ctx) : null
  );
}

function taskDoneButton(task, field, today, ctx) {
  return el('button', {
    type: 'button',
    className: 'btn btn-secondary',
    text: 'Bajarildi',
    'aria-label': `Bajarildi: ${task.titleUz || 'ish'}`,
    onClick: () => {
      if (!ctx.addEvent?.({ fieldId: field.id, date: today, type: 'task', taskId: task.id })) return;
      ctx.showBanner?.('Ish bajarilgan deb yozildi.', 'ok');
    },
  });
}

function productMethodLabel(product, item) {
  const method = product?.method || item?.method;
  if (method === 'fertigation') return 'suv bilan';
  if (method === 'soil') return 'tuproqqa';
  return '';
}

function formatPortionsText(item, products, areaHa) {
  const portions = Number(item?.portions);
  if (!Number.isFinite(portions) || portions <= 1) return '';
  const dripped = products.filter((p) => (p?.method || item?.method) === 'fertigation');
  const drippedKgField = dripped.reduce((sum, p) => {
    const kg = Number(p?.kgField);
    return Number.isFinite(kg) && kg > 0 ? sum + kg : sum;
  }, 0);
  if (drippedKgField > 0) {
    const rawEach = drippedKgField / portions;
    const each = areaHa != null && Number(areaHa) < 0.1
      ? Math.round(rawEach * 10) / 10
      : Math.round(rawEach);
    return `${portions} ta sug‘orishga bo‘lib, har safar ${formatKg(each)}`;
  }
  return `${portions} ta sug‘orishga bo‘lib`;
}

function renderFertProductRow(p, item, { showHa = true } = {}) {
  const methodLabel = productMethodLabel(p, item);
  return el(
    'div',
    { className: 'cp-prod-row' },
    el(
      'span',
      { className: 'cp-stack-sm' },
      el('span', { text: p.nameUz || 'O‘g‘it' }),
      methodLabel
        ? el('span', { className: 'cp-prod-method', text: methodLabel })
        : null
    ),
    el(
      'span',
      { className: 'cp-stack-sm cp-prod-amt' },
      el('span', { className: 'cp-prod-kg', text: showHa ? `${formatKg(p.kgField)} (shu dalaga)` : formatKg(p.kgField) }),
      showHa && Number.isFinite(Number(p.kgHa))
        ? el('span', { className: 'cp-prod-sub', text: `1 gektarga: ${formatKg(p.kgHa)}` })
        : null
    )
  );
}

function renderFertCautions(item) {
  const list = Array.isArray(item?.cautionsUz)
    ? item.cautionsUz.filter((s) => typeof s === 'string' && s.trim())
    : [];
  if (list.length === 0) return null;
  return el(
    'div',
    { className: 'cp-cautions', role: 'note' },
    list.map((sentence) => el('p', { className: 'cp-caution-line', text: sentence }))
  );
}

function itemMethodSummary(item, products) {
  const methods = new Set(
    products.map((p) => p?.method || item?.method).filter(Boolean)
  );
  if (methods.size > 1) {
    return 'Aralash — har bir o‘g‘it yonida ko‘rsatilgan (tuproqqa yoki suv bilan)';
  }
  const single = methods.size === 1 ? [...methods][0] : item?.method;
  return single === 'fertigation'
    ? 'Tomchilatib (sug‘orish suvida eritib bering)'
    : 'Tuproqqa solib (haydov yoki ekish oldidan)';
}

function renderWhatNowSection(dueItems, field, today, ctx) {
  const tasksOnly = dueItems.filter((item) => item && !Array.isArray(item.products));
  const fertDue = dueItems.filter((item) => item && Array.isArray(item.products) && !item.done);

  return el(
    'section',
    { id: 'crop-now', className: 'sec card' },
    el('h2', { className: 'sec-title', tabindex: '-1', text: 'Hozir nima qilish kerak' }),
    dueItems.length === 0
      ? el('p', {
          className: 'sec-lead',
          text: 'Bugunga shoshilinch ish yo‘q. Keyingi sanalarni pastda ko‘ring.',
        })
      : el(
          'ul',
          { className: 'cp-list' },
          tasksOnly.map((task) => renderTaskItem(task, field, today, ctx)),
          fertDue.map((fItem) => {
            if (fItem.waterNote) return el('li',{className:'cp-list-item'},el('strong',{text:fItem.titleUz}),el('p',{className:'note is-warn',text:fItem.waterNote}),el('button',{className:'btn',text:'Suv rejasini ko‘rish',onClick:()=>ctx.navigate('forecast')}));
            const products = Array.isArray(fItem.products) ? fItem.products : [];
            const portionsText = formatPortionsText(fItem, products, field?.areaHa);
            const methodText = itemMethodSummary(fItem, products);
            const dateText = isValidIsoDate(fItem.date)
              ? `${formatDateUz(fItem.date)} (${formatDaysDelta(today, fItem.date)})`
              : '';
            return el(
              'li',
              { className: 'cp-list-item row' },
              el(
                'div',
                { className: 'cp-item-head' },
                el('div', { className: 'cp-item-title', text: fItem.titleUz || 'O‘g‘itlash' }),
                el('span', { className: 'pill is-warn', text: 'Bajarish vaqti' })
              ),
              dateText ? el('div', { className: 'cp-item-meta', text: dateText }) : null,
              fItem.whenUz ? el('p', { className: 'field-hint', text: fItem.whenUz }) : null,
              portionsText ? el('p', { className: 'cp-fert-portions', text: portionsText }) : null,
              products.length > 0
                ? el(
                    'div',
                    { className: 'cp-prod-list' },
                    products.map((p) => renderFertProductRow(p, fItem, { showHa: true }))
                  )
                : null,
              el('p', { className: 'row-sub', text: `Qanday beriladi: ${methodText}` }),
              fItem.whyUz ? el('p', { className: 'field-hint', text: `Nega: ${fItem.whyUz}` }) : null,
              renderFertCautions(fItem),
              taskDoneButton(fItem, field, today, ctx)
            );
          })
        )
  );
}

function renderFertRow(item, today, areaHa) {
  const stInfo = item.done
    ? { label: 'Bajarilgan', cls: 'is-ok' }
    : FERT_STATUS_INFO[item.status] || { label: 'Reja', cls: 'is-muted' };
  const products = Array.isArray(item.products) ? item.products : [];
  const portionsText = formatPortionsText(item, products, areaHa);
  const methodText = itemMethodSummary(item, products);
  const showCautions = !item.done && ['due', 'next', 'future'].includes(item.status);

  return el(
    'li',
    { className: 'cp-list-item' },
    el(
      'div',
      { className: 'cp-item-head' },
      el('div', { className: 'cp-item-title', text: item.titleUz || 'O‘g‘itlash' }),
      el('span', { className: `pill ${stInfo.cls}`, text: stInfo.label })
    ),
    el(
      'div',
      { className: 'cp-item-meta', text: isValidIsoDate(item.date) ? `${formatDateUz(item.date)} (${formatDaysDelta(today, item.date)})` : item.whenUz || '' }
    ),
    portionsText ? el('p', { className: 'cp-fert-portions', text: portionsText }) : null,
    products.length > 0
      ? el(
          'div',
          { className: 'cp-prod-list' },
          products.map((p) => renderFertProductRow(p, item, { showHa: true }))
        )
      : null,
    showCautions ? renderFertCautions(item) : null,
    el('p', { className: 'field-hint', text: `Qanday beriladi: ${methodText}` })
  );
}

function renderFertilizerSection(fert, field, today, dueIds) {
  if (!fert) return null;
  const items = Array.isArray(fert.items) ? fert.items : [];
  const dueItems = items.filter(
    (i) => i && !i.done && (dueIds?.has(i.id) || i.status === 'due')
  );
  const laterItems = items.filter(
    (i) => i && !i.done && i.status !== 'past' && i.status !== 'due' && !dueIds?.has(i.id)
  );
  const doneItems = items.filter((i) => i && i.done);
  const statusOrder = { next: 0, future: 1 };
  laterItems.sort((a, b) => (statusOrder[a.status] ?? 2) - (statusOrder[b.status] ?? 2));

  const totals = fert.totals || null;
  const areaHa = Number(field.areaHa) || 1;
  const showTotals =
    totals &&
    (Number.isFinite(Number(totals.n)) ||
      Number.isFinite(Number(totals.p)) ||
      Number.isFinite(Number(totals.k)));

  const notes = Array.isArray(fert.notes) ? fert.notes : [];
  const hasSoilTestMissing =
    notes.includes('no_soil_test') || (field.pClass == null && field.kClass == null);

  return el(
    'section',
    { className: 'sec card' },
    el('h2', { className: 'sec-title', text: 'Bu dala uchun o‘g‘itlar' }),
    el('p', {
      className: 'sec-lead',
      text: `${formatNum(field.areaHa, 2)} ga dala uchun mavsumiy reja.`,
    }),
    showTotals
      ? el('p', {
          className: 'field-hint',
          text: 'Bu — sof ozuqa moddasi, o‘g‘it qopining og‘irligi emas. O‘g‘itning o‘zi necha kilogramm ekani har bir ishda yozilgan.',
        })
      : null,
    showTotals
      ? el(
          'div',
          { className: 'kv' },
          [
            { key: 'n', label: 'Azot (N)' },
            { key: 'p', label: 'Fosfor (P)' },
            { key: 'k', label: 'Kaliy (K)' },
          ].map(({ key, label }) => {
            const perHa = Number(totals[key]);
            const ok = Number.isFinite(perHa) && perHa >= 0;
            const fieldKg = ok ? Math.round(perHa * areaHa) : null;
            return el(
              'div',
              { className: 'kv-item' },
              el('span', { className: 'kv-num', text: ok ? `${formatNum(perHa, 0)} kg/ga` : '—' }),
              el('span', {
                className: 'kv-label',
                text: fieldKg !== null && Math.abs(areaHa - 1) > 0.001
                  ? `${label} · ${formatKg(fieldKg)}`
                  : label,
              })
            );
          })
        )
      : null,
    notes.length > 0
      ? el(
          'div',
          { className: 'cp-stack-sm' },
          notes.map((code) => {
            const info = FERT_NOTE_UZ[code];
            if (!info) return null;
            return el('div', { className: `note ${info.cls}`, text: info.text });
          })
        )
      : null,
    hasSoilTestMissing && !notes.includes('no_soil_test')
      ? el('div', {
          className: 'note is-warn',
          text: FERT_NOTE_UZ.no_soil_test.text,
        })
      : null,
    helpChip(
      'Tomchilatib o‘g‘itlash qanday qilinadi?',
      'O‘g‘itni avval chelakda to‘liq eriting, suzib olib tizimga yuboring. Oxirida 20–30 daqiqa toza suv yuborib quvurlarni chaying.'
    ),
    dueItems.length > 0
      ? el(
          'div',
          { className: 'cp-stack-sm' },
          dueItems.map((i) =>
            el(
              'div',
              { className: 'cp-due-link-row' },
              el('span', { text: `${i.titleUz || 'O‘g‘itlash'} — hozir bajarish vaqti.` }),
              el('button', {
                type: 'button',
                className: 'btn btn-quiet cp-inline-link',
                text: 'Yuqorida ko‘rish ↑',
                onClick: () => {
                  const target = document.getElementById('crop-now');
                  if (target) {
                    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    target.querySelector('h2')?.focus({ preventScroll: true });
                  }
                },
              })
            )
          )
        )
      : null,
    laterItems.length === 0
      ? el('p', {
          className: 'field-hint',
          text: dueItems.length > 0
            ? 'Keyingi o‘g‘itlash ishlari yo‘q.'
            : 'Bu mavsum uchun qolgan o‘g‘itlash ishlari yo‘q.',
        })
      : el('ul', { className: 'cp-list' }, laterItems.map((i) => renderFertRow(i, today, field?.areaHa))),
    doneItems.length > 0
      ? el(
          'details',
          { className: 'fold disclosure' },
          el('summary', { text: `Bajarilgan (${doneItems.length})` }),
          el('div', { className: 'disclosure-body' },
            el('ul', { className: 'cp-list' }, doneItems.map((i) => renderFertRow(i, today, field?.areaHa)))
          )
        )
      : null
  );
}

function renderNextDatesSection(milestones, tasks, field, today, ctx, dueIds) {
  const comingTasks = (Array.isArray(tasks) ? tasks : []).filter(
    (t) => t && t.status !== 'past' && t.status !== 'due' && !dueIds?.has(t.id) && isValidIsoDate(t.date)
  );
  const nextMilestone = Array.isArray(milestones)
    ? milestones.find((m) => m && isValidIsoDate(m.from) && m.from >= today)
    : null;

  return el(
    'section',
    { className: 'sec card' },
    el('h2', { className: 'sec-title', text: 'Keyingi sanalar' }),
    nextMilestone
      ? el('div', {
          className: 'note is-info',
          text: `Keyingisi: ${MILESTONE_UZ[nextMilestone.code] || 'Bosqich'} — ${formatDateUz(nextMilestone.from)} (${formatDaysDelta(today, nextMilestone.from)}).`,
        })
      : null,
    Array.isArray(milestones) && milestones.length > 0
      ? el(
          'div',
          { className: 'cp-stack-sm' },
          milestones.map((m) => {
            const label = MILESTONE_UZ[m.code] || 'Bosqich';
            const range =
              m.from && m.to && isValidIsoDate(m.from) && isValidIsoDate(m.to)
                ? m.from === m.to
                  ? formatDateUz(m.from)
                  : `${formatDateUz(m.from)} – ${formatDateUz(m.to)}`
                : m.from && isValidIsoDate(m.from)
                  ? formatDateUz(m.from)
                  : '—';
            const isNext = nextMilestone && nextMilestone.code === m.code;
            return el(
              'div',
              { className: `cp-milestone-row${isNext ? ' is-next' : ''}` },
              el('span', { text: label }),
              el('span', { className: 'cp-milestone-date', text: range })
            );
          })
        )
      : null,
    comingTasks.length > 0
      ? el(
          'ul',
          { className: 'cp-list' },
          comingTasks.slice(0, 6).map((t) => renderTaskItem(t, field, today, ctx))
        )
      : el('p', {
          className: 'field-hint',
          text: 'Yaqin kunlarda rejalashtirilgan ishlar yo‘q.',
        }),
    el('button', {
      type: 'button',
      className: 'btn btn-secondary btn-block',
      disabled: comingTasks.length === 0,
      text: 'Ishlarni telefon kalendariga saqlash (.ics)',
      onClick: () => {
        try {
          const ics = buildTasksIcs({
            fieldId: field.id,
            fieldName: field.name,
            items: comingTasks,
            now: new Date().toISOString(),
          });
          const slug = String(field.name || 'dala')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .slice(0, 32) || 'dala';
          triggerDownload(`tomchi-ishlar-${slug}.ics`, ics, 'text/calendar;charset=utf-8');
          ctx.showBanner?.('Kalendar fayli yuklandi. Uni ochib telefon kalendariga saqlang.', 'ok');
        } catch {
          ctx.showBanner?.('Kalendar faylini yaratib bo‘lmadi.', 'error');
        }
      },
    })
  );
}

function renderStageButtons(crop, field, fieldEvents, today, ctx, ignoredObservations) {
  const buttons = stageButtonsFor(crop);
  const ignored = new Map();
  for (const ev of ignoredObservations) {
    if (!ignored.has(ev.stage) || ignored.get(ev.stage) < ev.date) ignored.set(ev.stage, ev.date);
  }
  const recorded = new Map();
  for (const ev of fieldEvents) {
    if (ev.type === 'stage' && ev.stage && isValidIsoDate(ev.date) &&
        !ignoredObservations.some((item) => item.stage === ev.stage && item.date === ev.date)) {
      recorded.set(ev.stage, ev.date);
    }
  }

  return el(
    'section',
    { className: 'sec card' },
    el('h2', { className: 'sec-title', text: 'Ekin holatini belgilang' }),
    el('p', {
      className: 'field-hint',
      text: 'Ekin qaysi davrga o‘tganini ko‘rsangiz, shu tugmani bosing. Bu ilovaga suv va o‘g‘it vaqtini aynan sizning dalangizga moslab to‘g‘rilashga yordam beradi.',
    }),
    el(
      'div',
      { className: 'cp-stage-grid' },
      buttons.map((b) => {
        const seenDate = recorded.get(b.stage);
        const ignoredDate = ignored.get(b.stage);
        return el(
          'button',
          {
            type: 'button',
            className: 'cp-stage-btn',
            'aria-pressed': String(Boolean(seenDate)),
            onClick: () => {
              if (!ctx.addEvent?.({
                fieldId: field.id,
                date: today,
                type: 'stage',
                stage: b.stage,
              })) return;
              ctx.showBanner?.(`«${b.label}» sanasi yozildi.`, 'ok');
            },
          },
          el('span', { text: b.label }),
          el('span', {
            className: `pill ${seenDate ? 'is-ok' : 'is-muted'}`,
            text: seenDate ? formatDateUz(seenDate) : 'Bugun ko‘rdim',
          }),
          ignoredDate ? el('span', {
            className: 'field-hint cp-stage-note',
            text: `Belgilangan sana (${formatDateFullUz(ignoredDate)}) mavsumga to‘g‘ri kelmaydi va hisobda ishlatilmadi.`,
          }) : null
        );
      })
    )
  );
}

function renderSowingCard(cropName, info, isMain = false, isStandingInField = false) {
  if (!info) return null;
  const hideNowStatus = isMain && isStandingInField;
  const st = SOWING_STATUS_INFO[info.status] || { label: 'Kuting', cls: 'is-muted' };
  const typical =
    isValidIsoDate(info.typicalFrom) && isValidIsoDate(info.typicalTo)
      ? `${formatDateUz(info.typicalFrom)} – ${formatDateUz(info.typicalTo)}`
      : '—';
  const soilText =
    info.soilNowC !== null && info.soilNowC !== undefined && Number.isFinite(Number(info.soilNowC))
      ? `${formatNum(info.soilNowC, 1)} °C (kerak: ${formatNum(info.thresholdC, 0)} °C)`
      : `Internet kerak (kerak: ${formatNum(info.thresholdC, 0)} °C)`;
  const trend = Number(info.trendDaysPerDecade);
  const trendText =
    Number.isFinite(trend) && trend < 0
      ? `Ekish uchun yetarli issiqlik har 10 yilda taxminan ${formatNum(Math.abs(trend), 1)} kun ertaroq kelyapti.`
      : null;

  return el(
    'div',
    { className: isMain ? 'cp-stack-sm' : 'cp-list-item' },
    el(
      'div',
      { className: 'cp-item-head' },
      el('div', { className: 'cp-item-title', text: cropName }),
      hideNowStatus ? null : el('span', { className: `pill ${st.cls}`, text: st.label })
    ),
    el('div', { className: 'cp-item-meta', text: `Odatiy muddat: ${typical}` }),
    hideNowStatus ? null : el('div', { className: 'cp-item-meta', text: `Tuproq harorati: ${soilText}` }),
    !hideNowStatus && info.frostRisk
      ? el('div', { className: 'note is-bad', text: 'Yaqin 10 kunda sovuq urishi xavfi bor — ekishni biroz kechiktiring.' })
      : null,
    isValidIsoDate(info.frostTypical)
      ? el('p', {
          className: 'field-hint',
          text: `Oxirgi bahorgi sovuq odatda ${formatDateUz(info.frostTypical)} atrofida${isValidIsoDate(info.frostLate) ? ` (kech kelishi: ${formatDateUz(info.frostLate)})` : ''}.`,
        })
      : null,
    isMain && trendText ? el('p', { className: 'field-hint', text: trendText }) : null
  );
}

function renderSowingSection(crop, sowing, model, isStandingInField) {
  const otherCrops = Object.values(CROPS).filter((c) => !c.perennial && c.id !== crop?.id);
  const otherCards =
    typeof model?.sowingFor === 'function'
      ? otherCrops
          .map((c) => {
            try {
              const info = model.sowingFor(c.id);
              return info ? renderSowingCard(c.nameUz, info, false, false) : null;
            } catch {
              return null;
            }
          })
          .filter(Boolean)
      : [];

  return el(
    'section',
    { className: 'sec card' },
    el('h2', { className: 'sec-title', text: 'Ekish muddati' }),
    sowing
      ? renderSowingCard(`${crop?.nameUz || 'Shu ekin'} (keyingi mavsum)`, sowing, true, isStandingInField)
      : el('p', {
          className: 'field-hint',
          text: crop?.perennial
            ? 'Ko‘p yillik bog‘ va toklar har yili qayta ekilmaydi. Pastda boshqa ekinlar uchun ekish muddatlarini ko‘rishingiz mumkin.'
            : 'Ekish muddati ma’lumoti hozircha tayyor emas.',
        }),
    el('div', {
      className: 'note is-info',
      text: 'Bahor yildan-yilga ertaroq isimoqda, shuning uchun eski kalendarga ko‘r-ko‘rona ishonmang. Urug‘ qadash vaqtini kalendar emas, 10 sm chuqurlikdagi tuproq termometri hal qiladi.',
    }),
    otherCards.length > 0
      ? el(
          'details',
          { className: 'fold disclosure' },
          el('summary', { text: 'Boshqa ekinlarni qachon ekish mumkin?' }),
          el('div', { className: 'disclosure-body cp-list' }, otherCards)
        )
      : null
  );
}

function renderFullSeasonFold(mField, crop) {
  let rows;
  if (hasValidPhases(mField?.phases)) {
    rows = mField.phases.map((p) =>
      el(
        'div',
        { className: 'cp-milestone-row' },
        el('span', { text: `${p.nameUz || PHASE_SHORT_UZ[p.code]} (${p.days} kun)` }),
        el('span', { className: 'cp-milestone-date', text: `${formatDateUz(p.from)} – ${formatDateUz(p.to)}` })
      )
    );
  } else {
    const stageDays = mField?.stages?.stageDays ?? crop?.stageDays;
    const starts = mField?.stages?.starts;
    if (!Array.isArray(stageDays) || stageDays.length !== 4) return null;

    rows = STAGE_ORDER.map((st, idx) => {
      const startDate = starts?.[st];
      const nextDate = idx < 3 ? starts?.[STAGE_ORDER[idx + 1]] : starts?.end;
      const range =
        isValidIsoDate(startDate) && isValidIsoDate(nextDate)
          ? `${formatDateUz(startDate)} – ${formatDateUz(nextDate)}`
          : isValidIsoDate(startDate)
            ? `${formatDateUz(startDate)} dan`
            : '';
      return el(
        'div',
        { className: 'cp-milestone-row' },
        el('span', { text: `${PHASE_SHORT_UZ[st]} (${stageDays[idx]} kun)` }),
        el('span', { className: 'cp-milestone-date', text: range || '—' })
      );
    });
  }

  return el(
    'details',
    { className: 'fold disclosure' },
    el('summary', { text: 'To‘liq mavsum jadvali' }),
    el('div', { className: 'disclosure-body cp-stack-sm' }, rows)
  );
}

function taskLabelFromId(taskId) {
  if (!taskId) return 'Bajarilgan ish';
  const id = String(taskId).toLowerCase();
  if (id.includes('filter')) return 'Filtrni yuvish';
  if (id.includes('bucket') || id.includes('emitter')) return 'Idish sinovi';
  if (id.includes('flush') || id.includes('drain')) return 'Quvurni yuvish yoki bo‘shatish';
  if (id.includes('leach')) return 'Sho‘r yuvish';
  if (id.includes('water_request') || id.includes('application')) return 'Suv arizasi';
  if (id.includes('sow')) return 'Ekish';
  if (id.includes('prune') || id.includes('pruning')) return 'Butash';
  if (id.includes('frost')) return 'Sovuqdan himoya nazorati';
  if (id.includes('thin')) return 'Meva siyraklash';
  if (id.includes('pest') || id.includes('thrip') || id.includes('mite') || id.includes('scout')) return 'Zararkunanda nazorati';
  if (id.includes('top') || id.includes('chilp')) return 'Chilpish';
  if (id.includes('defol')) return 'Defoliatsiya nazorati';
  if (id.includes('harvest')) return 'Hosil yig‘ish';
  if (id.includes('hoe') || id.includes('cultiv')) return 'Qator orasi ishlovi';
  if (id.includes('emerg') || id.includes('gap')) return 'Unib chiqish tekshiruvi';
  return 'Bajarilgan ish';
}

function renderPastFold(fert, fieldEvents, today, areaHa) {
  const pastFert = Array.isArray(fert?.items)
    ? fert.items.filter((i) => i && i.status === 'past' && !i.done)
    : [];
  const doneFert = Array.isArray(fert?.items)
    ? fert.items.filter((i) => i && i.done)
    : [];
  const doneTasks = fieldEvents.filter((e) => e.type === 'task');
  if (pastFert.length === 0 && doneFert.length === 0 && doneTasks.length === 0) return null;

  return el(
    'details',
    { className: 'fold disclosure' },
    el('summary', { text: 'O‘tgan ishlar' }),
    el(
      'div',
      { className: 'disclosure-body cp-stack' },
      pastFert.length > 0
        ? el(
            'div',
            { className: 'cp-stack-sm' },
            el('strong', { text: 'O‘tgan o‘g‘itlashlar' }),
            el('ul', { className: 'cp-list' }, pastFert.map((i) => renderFertRow(i, today, areaHa)))
          )
        : null,
      doneFert.length > 0 || doneTasks.length > 0
        ? el(
            'div',
            { className: 'cp-stack-sm' },
            el('strong', { text: 'Bajarilgan' }),
            el(
              'ul',
              { className: 'cp-list' },
              doneFert.map((i) =>
                el(
                  'li',
                  { className: 'cp-list-item' },
                  el(
                    'div',
                    { className: 'cp-item-head' },
                    el('div', { className: 'cp-item-title', text: i.titleUz || 'O‘g‘itlash' }),
                    el('span', { className: 'pill is-ok', text: 'Bajarilgan' })
                  ),
                  isValidIsoDate(i.date) ? el('div', { className: 'cp-item-meta', text: formatDateUz(i.date) }) : null
                )
              ),
              doneTasks.slice(-20).reverse().map((ev) =>
                el(
                  'li',
                  { className: 'cp-list-item' },
                  el('div', { className: 'cp-item-meta', text: formatDateUz(ev.date) }),
                  el('div', { text: taskLabelFromId(ev.taskId) })
                )
              )
            )
          )
        : null
    )
  );
}

/**
 * Render the Ekin (Crop) tab.
 * @param {HTMLElement} container
 * @param {object} ctx
 */
export function renderCrop(container, ctx) {
  clear(container);
  const view = el('div', { className: 'view cp-stack' });
  container.appendChild(view);

  const field = ctx?.activeField;
  if (!field) {
    view.appendChild(
      el(
        'section',
        { className: 'sec sec-decision tone-accent empty-state' },
        el('h1', { text: 'Avval dala qo‘shing' }),
        el('p', {
          className: 'sec-lead',
          text: 'Dala qo‘shsangiz, ekinning rivojlanish davri, o‘g‘it miqdori, bajariladigan ishlar va ekish muddati shu yerda chiqadi.',
        }),
        el('button', {
          type: 'button',
          className: 'btn btn-primary btn-block',
          text: 'Yangi dala qo‘shish',
          onClick: () => ctx.goToNewField?.(),
        })
      )
    );
    return;
  }

  const model = ctx.model || null;
  const crop = model?.field?.crop || CROPS[field.cropId] || null;
  if (!crop) {
    view.appendChild(
      el(
        'section',
        { className: 'sec sec-decision tone-bad' },
        el('h1', { text: 'Ekin ma’lumoti topilmadi' }),
        el('p', { className: 'sec-lead', text: 'Dala sozlamalarida ekin turi va ekish sanasini tekshiring.' }),
        el('button', {
          type: 'button',
          className: 'btn btn-primary btn-block',
          text: 'Sanani tekshirish',
          onClick: () => ctx.editField?.(field.id),
        })
      )
    );
    return;
  }

  const today = ctx.today;
  const fieldEvents = getFieldEvents(ctx, field);
  const isOffline = !ctx.loading && Boolean(ctx.live?.offline || ctx.live?.source === 'climate' || ctx.weatherState?.source === 'climate');

  // Safely access lazy model getters
  const readPart = (key) => {
    try {
      return model ? model[key] : null;
    } catch {
      return null;
    }
  };

  const mField = readPart('field');
  const advice = readPart('advice');
  const fert = readPart('fert');
  const tasks = readPart('tasks');
  const rawDue = readPart('dueToday');
  const dueToday = Array.isArray(rawDue) && rawDue.length > 0
    ? rawDue.filter((item) => item && !item.done)
    : [
        ...(Array.isArray(tasks) ? tasks.filter((t) => t && t.status === 'due') : []),
        ...(Array.isArray(fert?.items) ? fert.items.filter((i) => i && i.status === 'due' && !i.done) : []),
      ].slice(0, 5);
  const milestones = readPart('milestones');
  const sowing = readPart('sowing');

  const dueIds = new Set(dueToday.map((item) => item.id));
  for (const item of fert?.items ?? []) {
    if (item.status === 'due' && !item.done && !dueIds.has(item.id)) {
      dueToday.push(item);
      dueIds.add(item.id);
    }
  }
  const isStandingInField =
    Boolean(mField?.phaseCode) ||
    (Boolean(mField?.stage) && mField.stage !== 'before' && mField.stage !== 'after');

  // 1. Where the crop is now
  view.appendChild(renderStatusCard(field, mField, advice, crop, today, isOffline, ctx));

  // 2. What to do now
  view.appendChild(renderWhatNowSection(dueToday, field, today, ctx));

  // 3. Fertilizer for this field in kg
  const fertSec = renderFertilizerSection(fert, field, today, dueIds);
  if (fertSec) view.appendChild(el('details',{className:'fold'},el('summary',{text:'Mavsumiy o‘g‘it rejasi'}),fertSec));

  // 4. Next dates + .ics calendar export
  view.appendChild(renderNextDatesSection(milestones, tasks, field, today, ctx, dueIds));

  // 5. Stage observation buttons
  // Without a crop in the field there is nothing to observe, and such a date would not count.
  if (mField?.stage !== 'before' && mField?.stage !== 'after') {
    view.appendChild(renderStageButtons(crop, field, fieldEvents, today, ctx, mField?.ignoredObservations ?? []));
  }

  // 6. Sowing time (next season + other crops)
  view.appendChild(el('details',{className:'fold'},el('summary',{text:'Ekish va tuproq harorati'}),renderSowingSection(crop, sowing, model, isStandingInField)));

  // 7. Folded: full season + past work
  const fullFold = renderFullSeasonFold(mField, crop);
  if (fullFold) view.appendChild(fullFold);
  const pastFold = renderPastFold(fert, fieldEvents, today, field?.areaHa);
  if (pastFold) view.appendChild(pastFold);
}
