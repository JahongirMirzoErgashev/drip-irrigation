import { hoursText } from '../engine/index.mjs';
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
import { prepareExport, parseAndValidateBackup } from './storage.mjs';

import {matches,eventVolumeM3,eventHours,accountedEvents} from './ledger.mjs';
import {navList,formatDateUz,formatM3,pageHead,taskLabel} from './dom.mjs';

function buildCsv(events, fieldMap) {
  const header = ['sana', 'dala', 'tur', 'manba', 'hajm_m3', 'soat', 'yomgir_mm', 'izoh', 'reja_m3', 'farq_m3', 'oldingi_m3','keyingi_m3','hisoblagich'];
  const rows = [header.join(',')];
  const sorted = accountedEvents(events).sort((a, b) => a.date.localeCompare(b.date));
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
        escapeCsvCell(m3 > 0 ? m3 : ''),
        escapeCsvCell(eventHours(e) ?? ''),
        '',escapeCsvCell(e.reason||''),e.planM3??'',e.planM3!=null && m3>0?Number((m3-e.planM3).toFixed(5)):'',e.meterBefore??'',e.meterAfter??'',escapeCsvCell(e.meterId||''),
      ].join(','));
    } else if (e.type === 'moisture') {
      const base = e.level ? (MOISTURE_BY_ID[e.level]?.label || e.level) : `${e.vwcPct}%`;
      const label = e.assumed ? `${base} (taxminiy)` : base;
      rows.push([escapeCsvCell(e.date), escapeCsvCell(name), escapeCsvCell('tuproq_tekshiruvi'), '', '', '', '', escapeCsvCell(label), '', '', '', '', ''].join(','));
    } else if (e.type === 'rain') {
      rows.push([escapeCsvCell(e.date), escapeCsvCell(name), escapeCsvCell('yomgir'), '', '', '', escapeCsvCell(e.mm ?? ''), '', '', '', '', '', ''].join(','));
    } else if (e.type === 'stage') {
      rows.push([escapeCsvCell(e.date), escapeCsvCell(name), escapeCsvCell('bosqich'), '', '', '', '', escapeCsvCell(STAGE_UZ[e.stage] || e.stage || ''), '', '', '', '', ''].join(','));
    } else if (e.type === 'task') {
      rows.push([escapeCsvCell(e.date), escapeCsvCell(name), escapeCsvCell('bajarilgan_ish'), '', '', '', '', escapeCsvCell(taskLabel(e)), '', '', '', '', ''].join(','));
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
  let period='season';
  function filtered(){
    return currentEvents().filter(e=>fieldMap.has(e.fieldId)&&(filterFieldId==='all'||filterFieldId===e.fieldId)&&matches(e,fieldMap.get(e.fieldId),period));
  }

  function currentEvents() {
    return Array.isArray(ctx.events) ? ctx.events : [];
  }

  function renderEntries() {
    clear(summarySlot);
    clear(listSlot);
    const sourceEvents=filtered();
    if(csvBtn) csvBtn.disabled=!sourceEvents.length;
    const sorted = accountedEvents(sourceEvents).sort((a, b) => b.date.localeCompare(a.date));

    let totalM3 = 0;
    let irrCount = 0;
    let unknownFlowCount = 0;
    for (const e of sorted) {
      if (e.type === 'irrigation' && e.date <= ctx.today) {
        irrCount += 1;
        const m3 = eventVolumeM3(e, fieldMap.get(e.fieldId));
        if (m3 > 0) totalM3 += m3;
        else if (eventHours(e)!=null) unknownFlowCount += 1;
      }
    }

    summarySlot.appendChild(
      el('section', { className: 'sec' },
        el('span', { className: 'row-sub', text:period==='season'?'Mavsum jami suvi':period==='all'?'Barcha davrlar jami':period+'-yil jami' }),
        el('span', { className: 'summary-num', text: formatM3(totalM3) }),
        el('span', { className: 'field-hint', text: `${irrCount} ta sug‘orish yozuvi${unknownFlowCount > 0 ? ` (${unknownFlowCount} tasida sarf noma’lum)` : ''}.` })
      )
    );

    if (sorted.length === 0) {
      listSlot.appendChild(
        el('section', { className: 'sec' },
          el('p', { className: 'field-hint', text: 'Tanlangan davrda yozuv yo‘q. Boshqa davrni tekshiring. Bugun bo‘limidan «Sug‘ordim» yoki «Tuproqni tekshirdim» tugmasini bosing.' })
        )
      );
      return;
    }

    const ul = el('ul', { className: 'row-list' });
    for (const e of sorted) {
      const field = fieldMap.get(e.fieldId);
      let title = 'Yozuv';
      let detail = '';

      if (e.type === 'irrigation') {
        const m3 = eventVolumeM3(e, field);
        title = 'Sug‘orish';
        const parts = [];
        if (m3 > 0) parts.push(formatM3(m3));
        else if (eventHours(e)!=null) parts.push('Hajm noma’lum · jamiga kiritilmagan');
        if(e.meterId) parts.push(e.meterId);
        if(e.overlapping) parts.push('Oraliq kesishgan · faqat takrorlanmagan hajm hisoblandi');
        if (eventHours(e)!=null) parts.push(hoursText(eventHours(e)));
        if(e.planM3!=null)parts.push('Reja '+formatM3(e.planM3),m3>0?'Farq '+formatM3(m3-e.planM3):'Sarf noma’lum');
        if(e.meterBefore!=null)parts.push(e.meterBefore+' → '+e.meterAfter);
        if(e.reason)parts.push(e.reason);
        detail = parts.join(' · ');
      } else if (e.type === 'moisture') {
        title = 'Tuproq tekshiruvi';
        const base = e.level ? (MOISTURE_BY_ID[e.level]?.label || e.level) : `${formatNum(e.vwcPct, 1)}%`;
        detail = e.assumed ? `${base} (taxminiy)` : base;
      } else if (e.type === 'rain') {
        title = 'Yomg‘ir o‘lchovi';
        detail = Number.isFinite(e.mm) ? `${formatNum(e.mm, 1)} mm` : '';
      } else if (e.type === 'stage') {
        title = 'Bosqich belgisi';
        detail = STAGE_UZ[e.stage] || e.stage || '';
      } else if (e.type === 'task') {
        title = 'Bajarilgan ish';
        detail = taskLabel(e);
      }

      const confirmSlot = el('div');
      const delBtn = el('button', {
        type: 'button',
        className: 'btn btn-quiet is-danger',
        'aria-label': `O‘chirish: ${title}, ${formatDateUz(e.date)}`,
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
              e.source === 'bridge' ? el('span', { className: 'pill is-info', text: 'Nasos' }) : null,
              delBtn
            )
          ),
          confirmSlot
        )
      );
    }
    listSlot.appendChild(el('section', { className: 'sec' }, ul));
  }

  wrap.appendChild(
    el('div', { className: 'view' },
      pageHead('Tarix'),
      isDemo
        ? el('p', { className: 'note is-warn', text: 'Namuna rejimi — yozuvlar vaqtinchalik.' })
        : ctx.fields.length > 1
          ? el('div', { className: 'sec field-group' },
              el('label', { for: 'hist-field-filter', text: 'Dala' }),
              el('select', { id: 'hist-field-filter', onChange: (ev) => { filterFieldId = ev.target.value; renderEntries(); } },
                el('option', { value: 'all', selected: filterFieldId === 'all', text: 'Barcha dalalar' }),
                ctx.fields.map((f) => el('option', { value: f.id, selected: filterFieldId === f.id, text: f.name }))
              )
            )
          : null
    )
  );

  wrap.appendChild(el('div',{className:'sec field-group'},el('label',{for:'history-period',text:'Davr'}),
    el('select',{id:'history-period',onChange:e=>{period=e.target.value;renderEntries();}},
      el('option',{value:'season',text:'Joriy mavsum'}),el('option',{value:'all',text:'Barcha davrlar'}),
      [...new Set(currentEvents().map(e=>e.date.slice(0,4)))].sort().reverse().map(y=>el('option',{value:y,text:y+'-yil'}))
    )));
  wrap.appendChild(summarySlot);
  wrap.appendChild(listSlot);

  if (!isDemo) {
    csvBtn = el('button', {
      type: 'button',
      className: 'btn btn-block',
      disabled: currentEvents().length === 0,
      text: 'Tanlangan yozuvlarni yuklash (CSV)',
      onClick: () => {
        const csv = buildCsv(filtered(), fieldMap);
        triggerDownload(`tomchi-${(fieldMap.get(filterFieldId)?.name||'barcha').replace(/[^a-z0-9_-]/gi,'-')}-${period}-${ctx.today}.csv`, csv, 'text/csv;charset=utf-8');
        ctx.showBanner('CSV jadval yuklab olindi.', 'ok');
      },
    });
    wrap.appendChild(el('details', { className: 'fold' },
      el('summary', { text: 'Excel uchun yuklab olish' }),
      el('div', { className: 'fold-body' }, csvBtn,
        el('button',{className:'btn btn-block',text:'Barcha dalalar va davrlar (CSV)',disabled:!currentEvents().length,onClick:()=>triggerDownload('tomchi-barcha-'+ctx.today+'.csv',buildCsv(currentEvents(),fieldMap),'text/csv;charset=utf-8')}))));
    wrap.appendChild(navList([{ icon: 'save', tone: 'water', label: 'Zaxira nusxa', sub: 'Telefon almashsa, hammasini qaytarish uchun', onClick: () => ctx.navigate('backup') }]));
  }

  container.appendChild(wrap);
  renderEntries();
}

/** Backup file: save everything, or put a saved copy back. */
export function renderBackup(container, ctx) {
  clear(container);
  const wrap = el('div', { className: 'view' }, pageHead('Zaxira nusxa'));
  if (ctx.isDemo) {
    wrap.appendChild(el('p', { className: 'note is-warn', text: 'Namuna rejimida zaxira olinmaydi. Avval namunadan chiqing.' }));
  } else {
    const importMsg = el('p', { className: 'field-hint', hidden: true });
    const fileInput = el('input', { id: 'backup-file-input', type: 'file', accept: '.json,application/json', className: 'file-hidden' });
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
        if (file.size > 10 * 1024 * 1024) throw new Error('too_big');
        let baseline = ctx.backupBaseline();
        const text = await file.text();
        if (request !== selection) return;
        const check = parseAndValidateBackup(text, ctx.regions, ctx.today);
        if (!check.ok) {
          importMsg.className = 'field-error';
          importMsg.textContent = check.error;
          ctx.showBanner(check.error, 'error');
          importMsg.hidden = false;
          fileInput.value = '';
          ctx.keepOpen?.(false);
          return;
        }
        importConfirmSlot.appendChild(
          el('div', { className: 'note is-warn' },
            el('p', { text: `Zaxirada ${check.fields.length} ta dala va ${check.events.length} ta yozuv bor. Tiklash hozirgi ma’lumotlarni almashtiradi.` }),
            check.fields.some((f) => f.satellite === true)
              ? el('p', { text: 'Zaxirada yo‘ldosh tahlili yoqilgan dala bor: uning aniq joyi Microsoft xizmatiga yuboriladi. Istamasangiz, tiklagach «Dala» bo‘limida o‘chiring.' })
              : null,
            el('div', { className: 'btn-row' },
              el('button', {
                type: 'button',
                className: 'btn btn-primary',
                text: 'Tiklashni tasdiqlash',
                onClick: () => {
                  if (!ctx.restoreBackup(check.fields, check.events, baseline)) {
                    const now = ctx.backupBaseline();
                    if (now !== baseline && now !== 'null') {
                      const latest = JSON.parse(now);
                      importMsg.className = 'note is-warn';
                      importMsg.textContent = 'Orada ma’lumotlar o‘zgardi. Hozir '+ latest.fields.length +
                        ' ta dala va '+latest.events.length+' ta yozuv bor. Yangi yozuvlar ham almashtiriladi. Qayta tekshirib tasdiqlang.';
                      importMsg.hidden = false;
                      baseline = now;
                    }
                    return;
                  }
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

    const lastBackup=el('p',{className:'field-hint'});
    function backupStatus(){
      let stamp;
      try {stamp=localStorage.getItem('tomchi.lastBackup');} catch {}
      lastBackup.textContent=stamp?'Oxirgi zaxira: '+formatDateFullUz(stamp)+'.':'Hali zaxira olinmagan.';
    }
    backupStatus();
    const chosen = el('p', { className: 'field-hint', text: 'Fayl nomi «tomchi-zaxira» bilan boshlanadi.' });
    fileInput.addEventListener('change', () => {
      if (fileInput.files?.[0]) chosen.textContent = `Tanlangan fayl: ${fileInput.files[0].name}`;
    });
    wrap.appendChild(el('section', { className: 'sec' },
      el('h2', { className: 'sec-title', text: 'Saqlash' }),
      el('p', { className: 'field-hint', text: 'Hamma dala va yozuvlar bitta faylga saqlanadi. Uni Telegram’da o‘zingizga yuborib qo‘ying.' }),
      el('button', {
        type: 'button',
        className: 'btn btn-primary btn-block',
        text: 'Zaxira nusxa saqlash',
        onClick: () => {
          const snapshot = JSON.parse(ctx.backupBaseline());
          if (!snapshot) return;
          const check = prepareExport(snapshot,ctx.regions,ctx.today);
          if (!check.ok) {
            ctx.showBanner('Zaxira tekshiruvdan o‘tmadi. '+check.error, 'error');
            if (window.confirm(check.error+' Tuzatish uchun xom ma’lumotni yuklaysizmi?'))
              triggerDownload('tomchi-tekshirish-'+ctx.today+'.json',check.json,'application/json');
            return;
          }
          triggerDownload(`tomchi-zaxira-${ctx.today}.json`, check.json, 'application/json;charset=utf-8');
          try {localStorage.setItem('tomchi.lastBackup',ctx.today);} catch {}
          backupStatus();
          ctx.showBanner('Zaxira fayli yuklab olindi.', 'ok');
        },
      }),
      lastBackup));
    wrap.appendChild(el('section', { className: 'sec' },
      el('h2', { className: 'sec-title', text: 'Qaytarish' }),
      el('label', { className: 'btn btn-block file-btn', for: 'backup-file-input' }, 'Zaxira faylini tanlash', fileInput),
      chosen,
      importMsg,
      importConfirmSlot,
      el('button',{type:'button',className:'btn btn-quiet',text:'Oxirgi tiklashdan oldingi nusxani olish',onClick:()=>{
        let raw;
        try { raw = localStorage.getItem('tomchi.beforeRestore'); }
        catch { return ctx.showBanner('Qurilmadagi nusxani o‘qib bo‘lmadi.', 'error'); }
        if (!raw) return ctx.showBanner('Bu qurilmada hali zaxiradan tiklanmagan.', 'info');
        triggerDownload('tomchi-avvalgi.json',raw,'application/json');
      }})));
  }

  container.appendChild(wrap);
}
