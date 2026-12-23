import { hoursText, systemFlowM3h } from '../engine/index.mjs';
import {
  MOISTURE_BY_ID,
  STAGE_UZ,
  clear,
  el,
  escapeCsvCell,
  formatDateFullUz,
  formatNum,
  triggerDownload,
} from './dom.mjs';
import { buildBackupPayload, parseAndValidateBackup } from './storage.mjs';

function eventVolumeM3(event, field) {
  if (event.type !== 'irrigation') return 0;
  if (Number.isFinite(event.m3)) return event.m3;
  if (Number.isFinite(event.hours) && field) {
    const flow = systemFlowM3h(field);
    if (flow !== null && Number.isFinite(flow)) return event.hours * flow;
  }
  return 0;
}

function buildCsv(events, fieldMap) {
  const header = ['sana', 'dala', 'tur', 'manba', 'hajm_m3', 'soat', 'yomgir_mm', 'izoh'];
  const rows = [header.join(',')];
  const sorted = [...events].sort((a, b) => a.date.localeCompare(b.date));
  for (const e of sorted) {
    const field = fieldMap.get(e.fieldId);
    const name = field ? field.name : e.fieldId;
    const src = e.source === 'bridge' ? 'nasos' : '';
    if (e.type === 'irrigation') {
      const m3 = eventVolumeM3(e, field);
      rows.push([
        escapeCsvCell(e.date),
        escapeCsvCell(name),
        escapeCsvCell('sug‘orish'),
        escapeCsvCell(src),
        escapeCsvCell(m3 > 0 ? Math.round(m3 * 10) / 10 : ''),
        escapeCsvCell(Number.isFinite(e.hours) ? e.hours : ''),
        '',
        '',
      ].join(','));
    } else if (e.type === 'moisture') {
      const base = e.level ? (MOISTURE_BY_ID[e.level]?.label || e.level) : `${e.vwcPct}%`;
      const label = e.assumed ? `${base} (taxminiy)` : base;
      rows.push([escapeCsvCell(e.date), escapeCsvCell(name), escapeCsvCell('tuproq_tekshiruvi'), '', '', '', '', escapeCsvCell(label)].join(','));
    } else if (e.type === 'rain') {
      rows.push([escapeCsvCell(e.date), escapeCsvCell(name), escapeCsvCell('yomgir'), '', '', '', escapeCsvCell(e.mm ?? ''), ''].join(','));
    } else if (e.type === 'stage') {
      rows.push([escapeCsvCell(e.date), escapeCsvCell(name), escapeCsvCell('bosqich'), '', '', '', '', escapeCsvCell(STAGE_UZ[e.stage] || e.stage || '')].join(','));
    } else if (e.type === 'task') {
      rows.push([escapeCsvCell(e.date), escapeCsvCell(name), escapeCsvCell('bajarilgan_ish'), '', '', '', '', escapeCsvCell(e.taskId || '')].join(','));
    }
  }
  return '\uFEFF' + rows.join('\r\n');
}

export function renderHistory(container, ctx) {
  clear(container);

  const isDemo = ctx.isDemo;
  const fieldMap = new Map();
  if (isDemo && ctx.activeField) {
    fieldMap.set(ctx.activeField.id, ctx.activeField);
  } else {
    for (const f of ctx.fields) fieldMap.set(f.id, f);
  }

  let filterFieldId = ctx.activeField ? ctx.activeField.id : 'all';
  if (!isDemo && filterFieldId !== 'all' && !fieldMap.has(filterFieldId)) filterFieldId = 'all';

  const wrap = el('div', { className: 'view' });
  const summarySlot = el('div');
  const listSlot = el('div');
  let csvBtn = null;

  function currentEvents() {
    return Array.isArray(ctx.events) ? ctx.events : [];
  }

  function renderEntries() {
    clear(summarySlot);
    clear(listSlot);
    const allEvents = currentEvents();
    if (csvBtn) csvBtn.disabled = allEvents.length === 0;

    const sourceEvents = isDemo || filterFieldId === 'all'
      ? allEvents.filter((e) => (isDemo && ctx.activeField ? e.fieldId === ctx.activeField.id : true))
      : allEvents.filter((e) => e.fieldId === filterFieldId);

    const sorted = [...sourceEvents].sort((a, b) => b.date.localeCompare(a.date));

    let totalM3 = 0;
    let irrCount = 0;
    let unknownFlowCount = 0;
    for (const e of sorted) {
      if (e.type === 'irrigation') {
        irrCount += 1;
        const m3 = eventVolumeM3(e, fieldMap.get(e.fieldId));
        if (m3 > 0) totalM3 += m3;
        else if (Number.isFinite(e.hours)) unknownFlowCount += 1;
      }
    }

    summarySlot.appendChild(
      el('section', { className: 'sec' },
        el('span', { className: 'row-sub', text: 'Mavsum jami suvi' }),
        el('span', { className: 'summary-num', text: `${formatNum(totalM3, 1)} m³` }),
        el('span', { className: 'field-hint', text: `${irrCount} ta sug‘orish yozuvi${unknownFlowCount > 0 ? ` (${unknownFlowCount} tasida sarf noma’lum)` : ''}.` })
      )
    );

    if (sorted.length === 0) {
      listSlot.appendChild(
        el('section', { className: 'sec' },
          el('p', { className: 'field-hint', text: 'Hozircha yozuv yo‘q. Bugun bo‘limidan «Sug‘ordim» yoki «Tuproqni tekshirdim» tugmasini bosing.' })
        )
      );
      return;
    }

    const ul = el('ul', { className: 'row-list' });
    for (const e of sorted) {
      const field = fieldMap.get(e.fieldId);
      let title = 'Yozuv';
      let detail = '';
      let badgeCls = 'is-muted';
      let badgeText = 'Yozuv';

      if (e.type === 'irrigation') {
        const m3 = eventVolumeM3(e, field);
        title = 'Sug‘orish';
        badgeCls = 'is-info';
        badgeText = e.source === 'bridge' ? 'Nasos' : 'Suv';
        const parts = [];
        if (m3 > 0) parts.push(`${formatNum(m3, 1)} m³`);
        if (Number.isFinite(e.hours)) parts.push(hoursText(e.hours));
        detail = parts.join(' · ');
      } else if (e.type === 'moisture') {
        title = 'Tuproq tekshiruvi';
        badgeCls = 'is-ok';
        badgeText = 'Tuproq';
        const base = e.level ? (MOISTURE_BY_ID[e.level]?.label || e.level) : `${formatNum(e.vwcPct, 1)}%`;
        detail = e.assumed ? `${base} (taxminiy)` : base;
      } else if (e.type === 'rain') {
        title = 'Yomg‘ir o‘lchovi';
        badgeCls = 'is-info';
        badgeText = 'Yomg‘ir';
        detail = Number.isFinite(e.mm) ? `${formatNum(e.mm, 1)} mm` : '';
      } else if (e.type === 'stage') {
        title = 'Bosqich belgisi';
        badgeCls = 'is-muted';
        badgeText = 'Bosqich';
        detail = STAGE_UZ[e.stage] || e.stage || '';
      } else if (e.type === 'task') {
        title = 'Bajarilgan ish';
        badgeCls = 'is-ok';
        badgeText = 'Ish';
        detail = e.taskId || '';
      }

      const confirmSlot = el('div');
      const delBtn = el('button', {
        type: 'button',
        className: 'btn btn-danger',
        text: 'O‘chirish',
        onClick: () => {
          clear(confirmSlot);
          confirmSlot.appendChild(
            el('div', { className: 'btn-row' },
              el('button', {
                type: 'button',
                className: 'btn btn-danger',
                text: 'Ha, o‘chir',
                onClick: () => {
                  if (ctx.deleteEvent(e.id)) renderEntries();
                },
              }),
              el('button', { type: 'button', className: 'btn', text: 'Yo‘q', onClick: () => clear(confirmSlot) })
            )
          );
        },
      });

      ul.appendChild(
        el('li', { className: 'row row-stack' },
          el('div', { className: 'gauge-header' },
            el('div', { className: 'row-main' },
              el('span', { text: title }),
              el('span', { className: 'row-sub', text: `${formatDateFullUz(e.date)}${field ? ` · ${field.name}` : ''}` }),
              detail ? el('span', { className: 'row-sub num', text: detail }) : null
            ),
            el('div', { className: 'pill-row' },
              el('span', { className: `pill ${badgeCls}`, text: badgeText }),
              e.type === 'moisture' && e.assumed ? el('span', { className: 'pill is-warn', text: 'taxminiy' }) : null
            )
          ),
          delBtn,
          confirmSlot
        )
      );
    }
    listSlot.appendChild(el('section', { className: 'sec' }, ul));
  }

  wrap.appendChild(
    el('section', { className: 'sec sec-decision tone-accent' },
      el('div', { className: 'gauge-header' },
        el('h1', { className: 'sec-title', text: 'Tarix' }),
        el('button', { type: 'button', className: 'btn', text: 'Dala', onClick: () => ctx.navigate('field') })
      ),
      isDemo
        ? el('p', { className: 'note is-warn', text: 'Namuna rejimi — yozuvlar vaqtinchalik.' })
        : ctx.fields.length > 0
          ? el('div', { className: 'field-group' },
              el('label', { for: 'hist-field-filter', text: 'Dala bo‘yicha' }),
              el('select', { id: 'hist-field-filter', onChange: (ev) => { filterFieldId = ev.target.value; renderEntries(); } },
                el('option', { value: 'all', selected: filterFieldId === 'all', text: 'Barcha dalalar' }),
                ctx.fields.map((f) => el('option', { value: f.id, selected: filterFieldId === f.id, text: f.name }))
              )
            )
          : null
    )
  );

  wrap.appendChild(summarySlot);
  wrap.appendChild(listSlot);

  if (!isDemo) {
    const importMsg = el('p', { className: 'field-hint', hidden: true });
    const fileInput = el('input', { id: 'backup-file-input', type: 'file', accept: '.json,application/json', className: 'file-input' });
    const importConfirmSlot = el('div');

    let selection = 0;
    fileInput.addEventListener('change', async () => {
      const request = ++selection;
      importMsg.hidden = true;
      clear(importConfirmSlot);
      const file = fileInput.files && fileInput.files[0];
      ctx.keepOpen?.(Boolean(file));
      if (!file) return;
      try {
        const text = await file.text();
        if (request !== selection) return;
        const check = parseAndValidateBackup(text, ctx.regions);
        if (!check.ok) {
          importMsg.className = 'field-error';
          importMsg.textContent = check.error;
          importMsg.hidden = false;
          fileInput.value = '';
          ctx.keepOpen?.(false);
          return;
        }
        importConfirmSlot.appendChild(
          el('div', { className: 'note is-warn' },
            el('p', { text: `Zaxirada ${check.fields.length} ta dala va ${check.events.length} ta yozuv bor. Tiklash hozirgi ma’lumotlarni almashtiradi.` }),
            el('div', { className: 'btn-row' },
              el('button', {
                type: 'button',
                className: 'btn btn-primary',
                text: 'Tiklashni tasdiqlash',
                onClick: () => {
                  if (!ctx.restoreBackup(check.fields, check.events)) return;
                  fileInput.value = '';
                  clear(importConfirmSlot);
                },
              }),
              el('button', { type: 'button', className: 'btn', text: 'Bekor qilish', onClick: () => {
                  fileInput.value = '';
                  clear(importConfirmSlot);
                  ctx.keepOpen?.(false);
                } })
            )
          )
        );
      } catch {
        if (request !== selection) return;
        importMsg.className = 'field-error';
        importMsg.textContent = 'Faylni o‘qib bo‘lmadi.';
        importMsg.hidden = false;
        fileInput.value = '';
        ctx.keepOpen?.(false);
      }
    });

    csvBtn = el('button', {
      type: 'button',
      className: 'btn btn-secondary btn-block',
      disabled: currentEvents().length === 0,
      text: 'Jadval qilib yuklab olish (CSV)',
      onClick: () => {
        const csv = buildCsv(currentEvents(), fieldMap);
        triggerDownload(`tomchi-tarix-${ctx.today}.csv`, csv, 'text/csv;charset=utf-8');
        ctx.showBanner('CSV jadval yuklab olindi.', 'ok');
      },
    });

    wrap.appendChild(
      el('section', { className: 'sec' },
        el('h2', { className: 'sec-title', text: 'Yuklab olish va zaxira' }),
        el('div', { className: 'btn-stack' },
          csvBtn,
          el('button', {
            type: 'button',
            className: 'btn btn-block',
            text: 'Zaxira nusxa saqlash (JSON)',
            onClick: () => {
              const payload = buildBackupPayload({ fields: ctx.fields, events: currentEvents() });
              triggerDownload(`tomchi-zaxira-${ctx.today}.json`, JSON.stringify(payload, null, 2), 'application/json;charset=utf-8');
              ctx.showBanner('Zaxira fayli yuklab olindi.', 'ok');
            },
          })
        ),
        el('hr', { className: 'divider' }),
        el('div', { className: 'field-group' },
          el('label', { for: 'backup-file-input', text: 'Zaxiradan tiklash (JSON fayl)' }),
          fileInput,
          importMsg,
          importConfirmSlot
        )
      )
    );
  }

  container.appendChild(wrap);
  renderEntries();
}
