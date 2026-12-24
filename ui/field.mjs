import {ledger,eventHours,eventVolumeM3} from './ledger.mjs';
import {boundaryEditor} from './boundary.mjs';
import { CROPS, SOILS, hoursText, systemFlowM3h } from '../engine/index.mjs';
import { renderCottonWick, renderSoilBar } from './charts.mjs';
import {
  MOISTURE_BY_ID,
  SOIL_NOTE_LABELS,
  STAGE_UZ,
  TEXTURE_UZ,
  UNKNOWN_GROUNDWATER_TEXT,
  VIGOUR_INFO,
  WATER_SOURCE_LABELS,
  clear,
  el,
  formatDateFullUz,
  formatDateUz,
  formatIntSpaced,
  formatNum, formatM3,
  groundwaterText,
  helpControl,
} from './dom.mjs';

// The map gives organic carbon; soil tests in Uzbekistan give humus (carbon x 1.724, van Bemmelen).
const HUMUS_PER_CARBON = 1.724;

function renderEmptyField(ctx) {
  return el(
    'div',
    { className: 'view' },
    el(
      'section',
      { className: 'sec sec-decision tone-accent' },
      el('h1', { className: 'big', text: 'Dala' }),
      el('p', { className: 'sec-lead', text: 'Hali dala qo‘shilmagan. 5 ta oddiy savol bilan dalangizni qo‘shing.' }),
      el(
        'div',
        { className: 'btn-stack' },
        el('button', {
          type: 'button',
          className: 'btn btn-primary btn-block',
          text: 'Yangi dala qo‘shish',
          onClick: () => ctx.goToNewField(),
        }),
        el('button', {
          type: 'button',
          className: 'btn btn-secondary btn-block',
          text: 'Tez hisob (dalasiz)',
          onClick: () => ctx.navigate('quick'),
        }),
        el('button', {
          type: 'button',
          className: 'btn btn-block',
          text: 'Namunani ko‘rish',
          onClick: () => ctx.enterDemo(),
        }),
        el('button', {
          type: 'button',
          className: 'btn btn-quiet',
          text: 'Ma’lumot va manbalar',
          onClick: () => ctx.navigate('about'),
        })
      )
    )
  );
}

/** What the zoning map says about this field, and the way to use it in the water calculation. */
function renderPlace(ctx, field) {
  if (ctx.isDemo) return null;
  if (ctx.isRegionCentre?.(field.lat, field.lon)) {
    return el('div', { className: 'note is-warn' },
      el('span', { text: 'Dala joyi hozir viloyat markazi deb turibdi. Aniq joyni kiritsangiz, Andijon, Namangan va Farg‘onada rayon va sizot suvi xaritadan o‘zi chiqadi.' }),
      el('button', { type: 'button', className: 'btn btn-secondary', text: 'Dala joyini kiritish', onClick: () => ctx.editField(field.id, 'field-place') }));
  }
  const place = ctx.placeAt?.(field.lat, field.lon);
  if (!place) return null;
  const soil = SOILS[place.soilId]?.nameUz.toLowerCase();
  const known = Number.isFinite(field.gwDepthM);
  return el('div', { className: 'note is-info' },
    el('strong', { text: `Xaritada: ${place.gmr}-rayon${place.district ? `, ${place.district}` : ''}` }),
    el('span', { text: `Sizot suvi ${place.gwText}${soil ? `, tuproq: ${soil}` : ''}.` }),
    el('span', { text: place.surveyed
      ? 'Bu joyda sug‘oriladigan yer tekshirilgan.'
      : 'Bu joy tekshirilgan sug‘oriladigan yerga kirmaydi, ma’lumot taxminiy.' }),
    place.edge ? el('span', { text: 'Dala ikki rayon chegarasida — yaqin quduq yoki zovurdan tekshirib ko‘ring.' }) : null,
    known ? null : el('button', {
      type: 'button',
      className: 'btn btn-secondary',
      text: 'Sizot suvini hisobga qo‘shish',
      onClick: () => {
        if (ctx.patchField(field.id, { gwDepthM: place.gwDepthM, gwSource: 'map' })) {
          ctx.showBanner('Sizot suvi xaritadan olindi. Quduqda o‘lchasangiz, aniq raqamni kiriting.', 'ok');
        }
      },
    }));
}

export function renderField(container, ctx) {
  clear(container);
  const field = ctx.activeField;
  if (!field) {
    container.appendChild(renderEmptyField(ctx));
    container.appendChild(el('button',{type:'button',className:'btn btn-block',text:'Uskunalar · Nasos',onClick:()=>ctx.navigate('pump')}));
    return;
  }

  const wrap = el('div', { className: 'view' });
  const model = ctx.model || null;
  const crop = CROPS[field.cropId] || null;
  const soilObj = SOILS[field.soilId] || null;

  // 1. Field selector & actions
  const switcher = !ctx.isDemo && ctx.fields.length > 0
    ? el(
        'select',
        {
          id: 'field-view-select',
          'aria-label': 'Faol dalani tanlang',
          onChange: (ev) => ctx.selectField(ev.target.value),
        },
        ctx.fields.map((f) =>
          el('option', {
            value: f.id,
            selected: f.id === field.id,
            text: `${f.name} (${formatNum(f.areaHa, 2)} ga)`,
          })
        )
      )
    : null;

  wrap.appendChild(
    el(
      'section',
      { className: 'sec sec-decision tone-accent' },
      el('h1', { className: 'sec-title field-heading', text: field.name }),
      el('p', {
        className: 'row-sub num',
        text: `${crop ? crop.nameUz : field.cropId} · ${formatNum(field.areaHa, 2)} ga · ${soilObj ? soilObj.nameUz : field.soilId}`,
      }),
      switcher,
      el(
        'div',
        { className: 'btn-row' },
        !ctx.isDemo
          ? el('button', {
              type: 'button',
              className: 'btn btn-secondary',
              text: 'Tahrirlash',
              onClick: () => ctx.editField(field.id),
            })
          : null,
        el('button', {
          type: 'button',
          className: 'btn btn-secondary',
          text: '+ Yangi dala qo‘shish',
          onClick: () => ctx.goToNewField(),
        })
      )
    )
  );

  const place=renderPlace(ctx,field);if(place)wrap.appendChild(place);
  if(!ctx.isDemo)wrap.appendChild(boundaryEditor(ctx,field));
  const soilPanel=el('details',{className:'fold'},el('summary',{text:'Tuproq pasporti va gidromodul rayoni'}));
  // 2. Soil passport
  const soilInfo = model?.soil || null;
  const soilData = soilInfo?.data || null;
  const soilNotes = Array.isArray(soilInfo?.notes) ? soilInfo.notes : [];
  const cecHelp = helpControl('cec');
  const soilBar = soilData
    ? renderSoilBar({
        sand: soilData.sand,
        silt: soilData.silt,
        clay: soilData.clay,
        stonePct: field.stonePct ?? soilData.stonePct ?? 0,
      })
    : null;
  const texUz = soilData?.texture
    ? TEXTURE_UZ[String(soilData.texture).toLowerCase()] || soilData.texture
    : null;

  soilPanel.appendChild(
    el(
      'section',
      { className: 'sec' },
      el('h2', { className: 'sec-title', text: 'Tuproq pasporti' }),
      soilBar
        ? el(
            'div',
            { className: 'form-stack' },
            soilBar,
            el(
              'div',
              { className: 'pill-row' },
              texUz ? el('span', { className: 'pill is-muted', text: `Xarita bo‘yicha: ${texUz}` }) : null,
              soilNotes.map((code) => {
                const n = SOIL_NOTE_LABELS[code];
                return n ? el('span', { className: `pill ${n.cls}`, text: n.label }) : null;
              })
            ),
            el(
              'div',
              { className: 'kv cols-2' },
              el('div', { className: 'kv-item' }, el('span', { className: 'kv-num', text: Number.isFinite(soilData.ph) ? formatNum(soilData.ph, 1) : '—' }), el('span', { className: 'kv-label', text: 'Tuproq kislotaliligi (pH)' })),
              el('div', { className: 'kv-item' }, el('span', { className: 'kv-num', text: Number.isFinite(soilData.socGkg) ? `${formatNum((soilData.socGkg * HUMUS_PER_CARBON) / 10, 1)}%` : '—' }), el('span', { className: 'kv-label', text: 'Chirindi (gumus)' })),
              el('div', { className: 'kv-item' }, el('span', { className: 'kv-num', text: Number.isFinite(soilData.nitrogenGkg) ? `${formatNum(soilData.nitrogenGkg, 2)} g/kg` : '—' }), el('span', { className: 'kv-label', text: 'Umumiy azot' })),
              el('div', { className: 'kv-item' },
                el('span', { className: 'kv-num', text: Number.isFinite(soilData.cecCmolKg) ? `${formatNum(soilData.cecCmolKg, 1)} cmol(+)/kg` : '—' }),
                el('span', { className: 'kv-label' }, 'Ozuqa ', el('span', { className: 'nowrap' }, 'ushlashi ', cecHelp.btn))
              )
            ),
            cecHelp.panel,
            el('p', {
              className: 'row-sub',
              text: `Bu tuproq pasporti 0–60 sm xarita taxmini${Number.isFinite(soilInfo.distanceKm) && soilInfo.distanceKm > 0 ? ` (~${formatNum(soilInfo.distanceKm, 1)} km uzoqlikdan)` : ''}. Laboratoriya tahlili aniqroq natija beradi.`,
            }),
            soilInfo.differs && soilData.soilId && SOILS[soilData.soilId]
              ? el(
                  'div',
                  { className: 'note is-info' },
                  el('span', {
                    text: `Xarita: ${SOILS[soilData.soilId].nameUz}. Hisobda siz tanlagan tuproq ishlatiladi: ${soilObj ? soilObj.nameUz : field.soilId}.`,
                  }),
                  el('button', {
                    type: 'button',
                    className: 'btn btn-secondary',
                    text: 'Tuproqni o‘zgartirish',
                    onClick: () => {
                      if (ctx.isDemo) {
                        ctx.showBanner('Namuna dalani tahrirlab bo‘lmaydi — o‘z dalangizni qo‘shing.', 'info');
                      } else {
                        ctx.editField(field.id, 'field-soil');
                      }
                    },
                  })
                )
              : null
          )
        : el('p', {
            className: soilInfo?.status === 'loading' ? 'note is-info' : 'note is-muted',
            text:
              soilInfo?.status === 'loading'
                ? 'Tuproq ma’lumoti olinmoqda…'
                : soilInfo?.status === 'error'
                  ? 'Tuproq xizmati hozir javob bermadi — ilova keyinroq o‘zi qayta so‘raydi. Hisobda siz tanlagan tuproq ishlatiladi.'
                  : soilInfo?.status === 'none'
                    ? 'Bu joy uchun xarita tuprog‘i topilmadi — siz tanlagan tuproq ishlatilmoqda.'
                    : 'Internet ulanganda 0–60 sm xarita ma’lumoti yuklanadi. Hozir siz tanlagan tuproq ishlatilmoqda.',
          })
    )
  );

  // 3. Hydromodule district (GMR) + Cotton-wool wick picture
  const gmr = model?.gmr || null;
  const gmrHelp = helpControl('gmr');
  const gwHelp = helpControl('groundwater');
  const season = model?.season || null;
  const capState = gmr?.capillary || 'none';
  const knownGroundwater = Number.isFinite(field.gwDepthM);

  soilPanel.appendChild(
    el(
      'section',
      { className: 'sec' },
      el('div', { className: 'gauge-header' }, el('h2', { className: 'sec-title', text: 'Gidromodul rayoni (I–IX)' }), gmrHelp.btn),
      gmrHelp.panel,
      el(
        'div',
        { className: 'gmr-head' },
        el('div', { className: 'gmr-badge', text: gmr?.id || '?' }),
        el(
          'div',
          { className: 'form-stack' },
          el('div', { className: 'pill-row' },
            gmr?.source === 'farmer'
              ? el('span', { className: 'pill is-info', text: 'Siz kiritgan' })
              : gmr?.source === 'map'
                ? el('span', { className: 'pill is-ok', text: 'Gidromodul xaritasidan' })
              : gmr?.source === 'calc'
                ? el('span', { className: 'pill is-muted', text: 'Hisoblangan' })
                : el('span', { className: 'pill is-warn', text: 'Ma’lumot yetarli emas' })
          ),
          el('p', {
            className: 'row-sub',
            text: gmr?.textUz || 'Aniq aniqlash uchun sizot suvi chuqurligi va tuproq qatlamini kiriting.',
          })
        )
      ),

      season && Number.isFinite(season.m3PerHa)
        ? (() => {
            const normVal = Number.isFinite(season.normM3PerHa)
              ? season.normM3PerHa
              : (Number.isFinite(gmr?.norm) ? gmr.norm : null);
            const hasSaving = Number.isFinite(season.savingPct) && season.savingPct > 0;
            const isAboveNorm =
              Boolean(season.aboveNorm) ||
              (normVal !== null && season.m3PerHa > normVal);
            return el(
              'div',
              { className: 'form-stack' },
              el(
                'div',
                { className: 'kv cols-2' },
                el(
                  'div',
                  { className: 'kv-item' },
                  el('span', { className: 'kv-num', text: `${formatIntSpaced(season.m3PerHa)} m³/ga` }),
                  el('span', { className: 'kv-label', text: 'Mavsumiy hisob' })
                ),
                el(
                  'div',
                  { className: 'kv-item' },
                  el('span', {
                    className: 'kv-num',
                    text: normVal !== null ? `${formatIntSpaced(normVal)} m³/ga` : '—',
                  }),
                  el('span', { className: 'kv-label', text: 'Rayon me’yori' })
                )
              ),
              hasSaving
                ? el('p', {
                    className: 'note is-ok num',
                    text: season.savingPct < 5
                      ? 'Hisob rayon me’yoriga deyarli teng.'
                      : `Hisob rayon me’yoridan taxminan ${Math.round(season.savingPct)}% kam.`,
                  })
                : null,
              isAboveNorm
                ? el('p', {
                    className: 'note is-warn',
                    text: 'Hisob me’yordan ko‘p chiqdi. Me’yor o‘rtacha yil va eski usul uchun; aniq raqam uchun sizot suvi chuqurligi, tizim tekisligi va plyonkani kiriting.',
                  })
                : null
            );
          })()
        : null,
      Array.isArray(gmr?.warnings) && gmr.warnings.includes('too_shallow')
        ? el('p', { className: 'note is-bad', text: 'Sizot suvi 1 m dan ham sayoz — bu I–IX jadvalidan tashqarida, zovurlarni tekshiring.' })
        : null,
      el('hr', { className: 'divider' }),
      knownGroundwater ? renderCottonWick({ state: capState, gwDepthM: field.gwDepthM, gwText: field.gwSource === 'map' ? groundwaterText(field) : null, salinity: field.salinity }) : null,
      el(
        'div',
        { className: 'row' },
        el(
          'div',
          { className: 'row-main' },
          el('span', { className: 'gauge-label' }, el('span', { text: 'Sizot suvi chuqurligi' }), gwHelp.btn),
          gwHelp.panel
        ),
        knownGroundwater ? el('span', {
          className: 'row-side num',
          text: groundwaterText(field),
        }) : null
      ),
      knownGroundwater ? null : el('p', { className: 'row-sub', text: UNKNOWN_GROUNDWATER_TEXT })
    )
  );

  // 4. Shifts, water source & flow
  const flow = systemFlowM3h(field);
  const shiftsCount = Array.isArray(field.shifts) && field.shifts.length >= 2 ? field.shifts.length : 1;
  wrap.appendChild(
    el(
      'section',
      { className: 'sec' },
      el('h2', { className: 'sec-title', text: 'Suv va navbatlar' }),
      el(
        'ul',
        { className: 'row-list' },
        el('li', { className: 'row' }, el('span', { className: 'row-main', text: 'Suv manbai' }), el('span', { className: 'row-side', text: WATER_SOURCE_LABELS[field.waterSource] || 'Noma’lum' })),
        el('li', { className: 'row' }, el('span', { className: 'row-main', text: 'Navbatlar' }), el('span', { className: 'row-side num', text: shiftsCount > 1 ? `${shiftsCount} ta navbat` : 'Butun dala birga' })),
        el('li', { className: 'row' }, el('span', { className: 'row-main', text: 'Boshlash soati' }), el('span', { className: 'row-side num', text: Number.isInteger(field.startHour) ? `${String(field.startHour).padStart(2, '0')}:00` : 'Avtomatik (eng salqin)' })),
        el('li', { className: 'row' }, el('span', { className: 'row-main', text: 'Suv sarfi' }), el('span', { className: 'row-side num', text: Number.isFinite(flow) && flow > 0 ? `${formatNum(flow, 1)} m³/soat` : 'Kiritilmagan' }))
      )
    )
  );

  if(!ctx.isDemo)wrap.appendChild(ledger(ctx,field));
  wrap.appendChild(soilPanel);
  // 5. Satellite greenness
  const sat = model?.sat || null;
  const vInfo = VIGOUR_INFO[sat?.vigour || 'unknown'] || VIGOUR_INFO.unknown;
  wrap.appendChild(
    el(
      'section',
      { className: 'sec' },
      el('h2', { className: 'sec-title', text: 'Yo‘ldoshdan ko‘karish' }),
      !ctx.isDemo && !field.satellite ? el('p',{className:'row-sub',text:'O‘chiq. «Dala chegarasi va yo‘ldosh» bo‘limida yoqing.'}) : sat && sat.status === 'ok'
        ? el(
            'div',
            { className: 'form-stack' },
            el('div', { className: 'pill-row' },
              el('span', { className: `pill ${vInfo.cls}`, text: `Holat: ${vInfo.label}` }),
              sat.date ? el('span', { className: 'row-sub', text: formatDateUz(sat.date) }) : null
            ),
                          el('p',{className:'row-sub',text:field.boundary?'Chizilgan kontur bo‘yicha':'Taxminiy kvadrat bo‘yicha'}),
              el('p', { className: 'row-sub', text: vInfo.desc }),
            el(
              'details',
              { className: 'fold' },
              el('summary', { text: 'Batafsil ko‘rsatkichlar' }),
              el(
                'div',
                { className: 'fold-body' },
                el('p', { className: 'row-sub num', text: `Yashillik darajasi: ${Number.isFinite(sat.ndvi) ? formatNum(sat.ndvi, 2) : '—'}` }),
                el('p', { className: 'row-sub num', text: `Barg namligi darajasi: ${Number.isFinite(sat.ndmi) ? formatNum(sat.ndmi, 2) : '—'}` })
              )
            )
          )
        : el('p', {
            className: 'row-sub',
            text:
              ['before','after'].includes(model?.field?.stage) ? 'Hozir dalada ekin yo‘q. Rasm ekin o‘sayotgan paytda yuklanadi.'
                : globalThis.navigator?.onLine===false ? 'Internet yo‘q. Yo‘ldosh rasmini yuklab bo‘lmadi.'
                : sat?.status==='error' ? 'Yo‘ldosh xizmati javob bermadi. Keyinroq qayta urinib ko‘ring.'
                : sat?.status==='cloudy' ? 'Ko‘rilgan yo‘ldosh tasvirida bulut bor.'
                : sat?.status==='loading' ? 'Yo‘ldosh tasviri tekshirilmoqda.'
                : 'Tahlil uchun yaroqli yo‘ldosh tasviri topilmadi.',
          }),
      sat?.lastClear ? el('p',{className:'row-sub',text:'Oxirgi tiniq tasvir sanasi · '+sat.lastClear}) : null,
      el('p', { className: 'row-sub', text: 'Bu faqat belgi — suv me’yorini o‘zgartirmaydi.' })
    )
  );

  // 6. Recent history preview
  const recent = (ctx.events || [])
    .filter((e) => e.fieldId === field.id && e.type !== 'task')
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 5);

  wrap.appendChild(
    el(
      'section',
      { className: 'sec' },
      el('div', { className: 'gauge-header' }, el('h2', { className: 'sec-title', text: 'Oxirgi yozuvlar' }), el('button', { type: 'button', className: 'btn btn-quiet', text: 'Barchasi', onClick: () => ctx.navigate('history') })),
      recent.length === 0
        ? el('p', { className: 'row-sub', text: 'Hozircha yozuv yo‘q.' })
        : el(
            'ul',
            { className: 'row-list' },
            recent.map((e) => {
              let label = 'Yozuv';
              let sub = formatDateFullUz(e.date);
              if (e.type === 'irrigation') {
                label = 'Sug‘orish';
                const parts = [];
                const volume=eventVolumeM3(e,field);
                if(volume>0)parts.push(formatM3(volume));
                if(eventHours(e)!=null)parts.push(hoursText(eventHours(e)));
                if (parts.length) sub += ` · ${parts.join(' · ')}`;
              } else if (e.type === 'moisture') {
                label = 'Tuproq tekshiruvi';
                const mLabel = e.level ? (MOISTURE_BY_ID[e.level]?.label || e.level) : `${formatNum(e.vwcPct, 1)}%`;
                sub += ` · ${mLabel}${e.assumed ? ' (taxminiy)' : ''}`;
              } else if (e.type === 'rain') {
                label = 'Yomg‘ir';
                sub += ` · ${formatNum(e.mm, 1)} mm`;
              } else if (e.type === 'stage') {
                label = 'Bosqich belgisi';
                sub += ` · ${STAGE_UZ[e.stage] || e.stage || ''}`;
              }
              return el(
                'li',
                { className: 'row' },
                el('div', { className: 'row-main' }, el('span', { text: label }), el('span', { className: 'row-sub', text: sub })),
                e.source === 'bridge' ? el('span', { className: 'pill is-info', text: 'Nasos' }) : null
              );
            })
          )
    )
  );

  // 7. Tools & settings (Override #7 — reached from Dala)
  wrap.appendChild(
    el(
      'section',
      { className: 'sec' },
      el('h2', { className: 'sec-title', text: 'Qo‘shimcha bo‘limlar' }),
      el(
        'div',
        { className: 'btn-stack' },
        el('button',{type:'button',className:'btn btn-block',text:'Uskunalar · Nasos',onClick:()=>ctx.navigate('pump')}),
        el('button', { type: 'button', className: 'btn btn-block', text: 'Tarix, CSV va zaxira', onClick: () => ctx.navigate('history') }),
        el('button', { type: 'button', className: 'btn btn-block', text: 'Tez hisob (dalasiz)', onClick: () => ctx.navigate('quick') }),
        el('button', { type: 'button', className: 'btn btn-secondary btn-block', text: 'Qo‘llanma: qanday ishlatiladi?', onClick: () => ctx.navigate('guide') }),
        !ctx.isDemo
          ? el('button', { type: 'button', className: 'btn btn-block', text: 'Barcha dala sozlamalari', onClick: () => ctx.editField(field.id) })
          : null,
        el('button', { type: 'button', className: 'btn btn-block', text: 'Namunani ko‘rish', onClick: () => ctx.enterDemo() }),
        el('button', { type: 'button', className: 'btn btn-quiet', text: 'Ma’lumot va manbalar', onClick: () => ctx.navigate('about') })
      )
    )
  );

  container.appendChild(wrap);
}
