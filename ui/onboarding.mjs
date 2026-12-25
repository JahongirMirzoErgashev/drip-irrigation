import { COTTON_MATURITY, CROPS, SOILS, addDays, makeShifts, parseSoilGrids, soilGridPoints, soilGridUrl, suggestShifts } from '../engine/index.mjs';
import {
  GPS_INSECURE_TEXT,
  SOIL_HINTS,
  TEXTURE_UZ,
  clear,
  coordinateInputs,
  el,
  formatDateFullUz,
  formatNum,
  isStartDate,
  isValidIsoDate,
  makeId,
  maturityField,
  parseDecimal,
  round2,
  shiftSuggestionText,
} from './dom.mjs';
import { findNearestRegion } from './weather.mjs';

function defaultStartForCrop(crop, today) {
  const year = Number(today.slice(0, 4));
  const start = `${year}-${crop.defaultStart}`;
  const table = crop.id === 'cotton' ? COTTON_MATURITY.mid : crop;
  const seasonDays = table.stageDays.reduce((sum, days) => sum + days, 0);
  return today >= addDays(start, seasonDays) ? `${year + 1}-${crop.defaultStart}` : start;
}

function sleepMs(ms, signal) {
  return new Promise((resolve) => {
    const t = window.setTimeout(resolve, ms);
    if (signal) {
      signal.addEventListener('abort', () => {
        window.clearTimeout(t);
        resolve();
      }, { once: true });
    }
  });
}

async function fetchSoilGuess(lat, lon, signal) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { status: 'offline', data: null, distanceKm: null };
  }
  const rLat = round2(lat);
  const rLon = round2(lon);
  let points;
  try {
    points = soilGridPoints(rLat, rLon);
  } catch {
    return { status: 'error', data: null, distanceKm: null };
  }
  for (let i = 0; i < points.length; i += 1) {
    if (signal?.aborted) return { status: 'aborted', data: null, distanceKm: null };
    if (i > 0) await sleepMs(1250, signal);
    if (signal?.aborted) return { status: 'aborted', data: null, distanceKm: null };
    const pt = points[i];
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 45000);
    const onParentAbort = () => ctrl.abort();
    signal?.addEventListener('abort', onParentAbort, { once: true });
    try {
      const url = soilGridUrl(round2(pt.lat), round2(pt.lon));
      const res = await fetch(url, { signal: ctrl.signal, cache: 'no-store' });
      if (!res.ok) continue;
      const json = await res.json();
      const parsed = parseSoilGrids(json);
      if (parsed && parsed.soilId && SOILS[parsed.soilId]) {
        return { status: 'ok', data: parsed, distanceKm: pt.distanceKm ?? 0 };
      }
    } catch {
      if (signal?.aborted) return { status: 'aborted', data: null, distanceKm: null };
    } finally {
      window.clearTimeout(timer);
      signal?.removeEventListener('abort', onParentAbort);
    }
  }
  return { status: 'none', data: null, distanceKm: null };
}

export function renderOnboarding(container, ctx) {
  clear(container);
  if (typeof ctx.keepOpen === 'function') ctx.keepOpen(true);

  const regions = Array.isArray(ctx.regions) ? ctx.regions : [];
  const defaultRegion = regions.find((r) => r.id === 'andijon') || regions[0] || { id: 'andijon', name: 'Andijon', lat: 40.81, lon: 72.36 };
  const cropList = Object.values(CROPS);
  const soilList = Object.values(SOILS);

  const draft = {
    regionId: defaultRegion.id,
    lat: defaultRegion.lat,
    lon: defaultRegion.lon,
    cropId: 'cotton',
    startDate: defaultStartForCrop(CROPS.cotton, ctx.today),
    youngOrchard: false,
    maturity: '',
    areaUnit: 'ha',
    areaRaw: '1',
    name: '',
    soilId: 'silt_loam',
    soilAuto: false,
    soilConfirmed: false,
    soilManualOpen: false,
    stonePct: null,
    gwRaw: '',
    gwUnknown: true,
    ownSoilAt: null, // the place where the farmer answers instead of the zoning map
    flowMode: 'unknown', // 'meter' | 'emitter' | 'later' | 'unknown'
    flowRaw: '', waterSource:'', lastDate:'', lastVolume:'',
    emLph: '',
    emRow: '',
    emSpace: '',
    shiftChoice: 'unknown',
    shiftRaw: '',
  };

  let step = 1;
  let soilCacheKey = null;
  let soilState = { status: 'idle', data: null, distanceKm: null };
  let soilAbort = null;
  let stepError = '';

  const root = el('div', { className: 'view' });
  container.appendChild(root);

  function cleanup() {
    if (soilAbort) {
      soilAbort.abort();
      soilAbort = null;
    }
  }

  function finishCancel() {
    cleanup();
    if (typeof ctx.keepOpen === 'function') ctx.keepOpen(false);
    ctx.navigate(ctx.fields.length > 0 ? 'field' : 'today');
  }

  const placeKey = () => `${draft.lat},${draft.lon}`;
  const mapPlace = () => (draft.ownSoilAt === placeKey() ? null : ctx.placeAt?.(draft.lat, draft.lon) ?? null);

  function areaHaFromDraft() {
    const v = parseDecimal(draft.areaRaw);
    if (!Number.isFinite(v) || v <= 0) return NaN;
    return draft.areaUnit === 'sotix' ? v / 100 : v;
  }

  function ensureSoilFetch() {
    const key = `${round2(draft.lat).toFixed(2)},${round2(draft.lon).toFixed(2)}`;
    if (soilCacheKey === key) return;
    if (soilAbort) soilAbort.abort();
    soilAbort = new AbortController();
    soilCacheKey = key;
    if (draft.soilAuto) {
      draft.soilAuto = false;
      draft.soilConfirmed = false;
      draft.soilId = 'silt_loam';
      draft.stonePct = null;
    }
    soilState = { status: 'loading', data: null, distanceKm: null };
    fetchSoilGuess(draft.lat, draft.lon, soilAbort.signal).then((res) => {
      if (res.status === 'aborted' || soilCacheKey !== key) return;
      soilState = res;
      if (res.status === 'ok' && res.data?.soilId && SOILS[res.data.soilId]) {
        if (!draft.soilManualOpen && !draft.soilConfirmed) {
          draft.soilId = res.data.soilId;
          draft.soilAuto = true;
          if (Number.isFinite(res.data.stonePct) && res.data.stonePct > 0) {
            draft.stonePct = Math.round(res.data.stonePct);
          }
        }
      }
      if (step === 4) draw();
    });
  }

  function renderHeader() {
    const dots = [];
    for (let i = 1; i <= 5; i += 1) {
      dots.push(
        el('span', {
          className: `step-dot ${i < step ? 'is-done' : i === step ? 'is-now' : ''}`,
          'aria-hidden': 'true',
        })
      );
    }
    return el(
      'div',
      { className: 'step-head' },
      el('div', { className: 'step-dots', role: 'progressbar', 'aria-valuemin': '1', 'aria-valuemax': '5', 'aria-valuenow': String(step), 'aria-label': `Savol ${step} / 5` }, dots),
      el('span', { className: 'step-label', text: `${step} / 5` })
    );
  }

  function readEmitter() {
    const lph = parseDecimal(draft.emLph);
    const rowSpacingM = parseDecimal(draft.emRow);
    const emitterSpacingM = parseDecimal(draft.emSpace);
    return [lph, rowSpacingM, emitterSpacingM].every((value) => value > 0)
      ? { lph, rowSpacingM, emitterSpacingM } : null;
  }

  function saveOnboarding() {
    const areaHa = areaHaFromDraft();
    const crop = CROPS[draft.cropId] || CROPS.cotton;
    const region = ctx.getRegion ? ctx.getRegion(draft.regionId) : regions.find((r) => r.id === draft.regionId);
    const autoName = `${region ? region.name : 'Dala'} ${crop.nameUz.toLowerCase()}`;
    const name = draft.name.trim() || autoName;

    let flowM3h = null;
    let emitter = null;
    if (draft.flowMode === 'meter' || draft.flowMode === 'emitter') {
      flowM3h = parseDecimal(draft.flowRaw);
      if ((draft.flowMode === 'meter' || draft.flowRaw.trim()) && !(flowM3h > 0)) {
        stepError = 'Suv sarfini 0 m³/soatdan katta kiriting yoki «Bilmayman» ni tanlang.';
        draw();
        return;
      }
      if (!Number.isFinite(flowM3h)) flowM3h = null;
      emitter = readEmitter();
      if (!emitter && (draft.flowMode === 'emitter' || [draft.emLph, draft.emRow, draft.emSpace].some((value) => value.trim()))) {
        stepError = 'Tomizgich sarfi, qator va tomizgich oralig‘ini musbat raqamlar bilan kiriting.';
        draw();
        return;
      }
    }

    const count = draft.shiftChoice === 'other' ? parseDecimal(draft.shiftRaw) : Number(draft.shiftChoice);
    if (draft.shiftChoice === 'other' && !(Number.isInteger(count) && count >= 2 && count <= 24)) {
      stepError = 'Navbatlar sonini 2 tadan 24 tagacha kiriting.';
      draw();
      return;
    }
    const shifts = count >= 2 ? makeShifts(areaHa, count) : null;

    const place = mapPlace();
    let gwDepthM = place?.gwDepthM ?? null;
    let gwSource = place ? 'map' : null;
    if (!place && !draft.gwUnknown && draft.gwRaw.trim() !== '') {
      const g = parseDecimal(draft.gwRaw);
      if (Number.isFinite(g) && g >= 0 && g <= 100) {
        gwDepthM = g;
        gwSource = 'guess';
      }
    }

    const field = {
      id: makeId('field'),
      name,
      lat: draft.lat,
      lon: draft.lon,
      regionId: draft.regionId,
      cropId: draft.cropId,
      startDate: draft.startDate,
      areaHa,
      soilId: SOILS[place?.soilId] ? place.soilId : SOILS[draft.soilId] ? draft.soilId : 'silt_loam',
      soilAuto: Boolean(place || draft.soilAuto),
      mulch: false,
      canopyPct: null,
      youngOrchard: crop.perennial ? Boolean(draft.youngOrchard) : false,
      maturity: draft.cropId === 'cotton' ? draft.maturity || null : null,
      gwDepthM,
      gwSource,
      ecw: null,
      salinity: null,
      stonePct: Number.isFinite(draft.stonePct) ? draft.stonePct : null,
      profile: null,
      layering: null,
      gmr: null,
      waterSource: draft.waterSource || null,
      shifts,
      startHour: null,
      level: 'mid',
      pClass: null,
      kClass: null,
      flowM3h,
      emitter,
      eu: null,
      maxHoursPerDay: null,
      waterDays: null,
    };

    if (field.startDate>ctx.today) draft.lastDate=draft.lastVolume="";
    const last = parseDecimal(draft.lastVolume);
    if ((draft.lastDate || draft.lastVolume) && (!isValidIsoDate(draft.lastDate) || draft.lastDate > ctx.today || draft.lastDate < field.startDate || !(last>0))) {
      stepError = 'Oxirgi sug‘orish uchun mavsum ichidagi sana va musbat hajm kiriting yoki ikkisini ham bo‘sh qoldiring.';
      draw(); return;
    }
    const initialEvent = draft.lastDate ? {fieldId:field.id, date:draft.lastDate, type:'irrigation',m3:last} :
      isValidIsoDate(field.startDate) && field.startDate <= ctx.today
        ? {
            fieldId: field.id,
            date: ctx.today,
            type: 'moisture',
            level: 'half',
            assumed: true,
          }
        : null;

    if (ctx.saveField(field, true, initialEvent)) {
      cleanup();
      ctx.keepOpen?.(false);
    }
  }

  function draw() {
    clear(root);
    const sec = el('section', { className: 'sec' });
    const hero = el('section', { className: 'sec sec-decision tone-accent onboarding-hero' }, renderHeader());

    let readPosition;
    if (step === 1) {
      let positionRevision = 0;
      const coords = coordinateInputs('ob', draft.lat, draft.lon, () => {
        positionRevision += 1;
        coordNote.textContent = '';
      });
      readPosition = () => {
        const point = coords.read();
        if (!point) {
          coordNote.textContent = 'Kenglik va uzunlik raqamlarini tekshiring.';
          coords.node.open = true;
          return false;
        }
        if (point.lat !== draft.lat || point.lon !== draft.lon) {
          const nearest = findNearestRegion(point.lat, point.lon, regions);
          if (nearest) draft.regionId = nearest.id;
          Object.assign(draft, point);
        }
        return true;
      };
      const regionSelect = el(
        'select',
        {
          id: 'ob-region',
          onChange: (ev) => {
            draft.regionId = ev.target.value;
            const r = regions.find((x) => x.id === draft.regionId);
            if (r) {
              draft.lat = r.lat;
              draft.lon = r.lon;
              positionRevision += 1;
              coords.set(r.lat, r.lon);
            }
            coordNote.textContent = r ? `Tanlangan hudud: ${r.name}.` : '';
          },
        },
        regions.map((r) => el('option', { value: r.id, selected: r.id === draft.regionId, text: r.name }))
      );
      const curReg = regions.find((x) => x.id === draft.regionId);
      const coordNote = el('p', {
        className: 'field-hint num',
        text: `Tanlangan hudud: ${curReg ? curReg.name : draft.regionId}.`,
        role: 'status',
      });
      const mapHint = el('p', { className: 'field-hint', text: 'Dalaning aniq joyini bersangiz, Andijon, Namangan va Farg‘onada gidromodul rayoni, tuproq va sizot suvi xaritadan o‘zi chiqadi.' });
      const gpsBtn = el('button', {
        type: 'button',
        className: 'btn btn-secondary btn-block',
        text: 'Joylashuvimni aniqlash',
        onClick: () => {
          if (window.isSecureContext === false) {
            coordNote.textContent = GPS_INSECURE_TEXT;
            coords.node.open = true;
            return;
          }
          if (!navigator.geolocation) {
            coordNote.textContent = 'Bu qurilmada joylashuvni aniqlash ishlamaydi — viloyatni tanlang.';
            return;
          }
          gpsBtn.disabled = true;
          gpsBtn.textContent = 'Aniqlanmoqda...';
          const requestedAt = positionRevision;
          navigator.geolocation.getCurrentPosition(
            (pos) => {
              gpsBtn.disabled = false;
              gpsBtn.textContent = 'Joylashuvimni aniqlash';
              if (step !== 1 || requestedAt !== positionRevision || !root.contains(sec)) return;
              draft.lat = pos.coords.latitude;
              draft.lon = pos.coords.longitude;
              coords.set(draft.lat, draft.lon);
              const nearest = findNearestRegion(draft.lat, draft.lon, regions);
              if (nearest) {
                draft.regionId = nearest.id;
                regionSelect.value = nearest.id;
                coordNote.textContent = `Joylashuv topildi: ${nearest.name}.`;
              } else {
                coordNote.textContent = 'Joylashuv topildi.';
              }
            },
            () => {
              gpsBtn.disabled = false;
              gpsBtn.textContent = 'Joylashuvimni aniqlash';
              if (requestedAt === positionRevision) coordNote.textContent = 'Joylashuv olinmadi. Viloyatni ro‘yxatdan tanlang.';
            },
            { enableHighAccuracy: false, timeout: 10000, maximumAge: 600000 }
          );
        },
      });

      hero.appendChild(el('h1', { className: 'big', text: 'Dala qayerda?' }));
      sec.appendChild(el('p', { className: 'sec-lead', text: 'Ob-havo va tuproqni shu joyga qarab topamiz.' }));
      sec.appendChild(el('p',{className:'field-hint',text:'Ob-havo va tuproq uchun yaxlitlangan nuqta Open-Meteo va SoilGrids xizmatlariga yuboriladi. Yo‘ldosh tahlili alohida yoqiladi.'}));
      sec.appendChild(gpsBtn);
      sec.appendChild(el('div', { className: 'field-group' }, el('label', { for: 'ob-region', text: 'Yoki viloyatni tanlang' }), regionSelect, coordNote, mapHint, coords.node));
    } else if (step === 2) {
      const selectedCrop = CROPS[draft.cropId] || CROPS.cotton;
      const dateHint = el('p', { className: 'field-hint', text: formatDateFullUz(draft.startDate) });
      const startInput = el('input', {
        id: 'ob-start',
        type: 'date',
        value: draft.startDate,
        onInput: (ev) => {
          draft.startDate = ev.target.value;
          dateHint.textContent = formatDateFullUz(draft.startDate);
        },
      });
      const youngCb = el('input', {
        id: 'ob-young',
        type: 'checkbox',
        checked: draft.youngOrchard,
        onChange: () => {
          draft.youngOrchard = youngCb.checked;
        },
      });

      hero.appendChild(el('h1', { className: 'big', text: 'Nima ekasiz va qachon?' }));
      sec.appendChild(
        el(
          'div',
          { className: 'choice-grid', role: 'group', 'aria-label': 'Ekinni tanlang' },
          cropList.map((c) =>
            el('button', {
              type: 'button',
              className: 'choice',
              'aria-pressed': String(c.id === draft.cropId),
              text: c.nameUz,
              onClick: () => {
                draft.cropId = c.id;
                draft.startDate = defaultStartForCrop(c, ctx.today);
                draft.youngOrchard = false;
                draft.maturity = '';
                stepError = '';
                draw();
              },
            })
          )
        )
      );
      sec.appendChild(
        el(
          'div',
          { className: 'field-group' },
          el('label', { for: 'ob-start', text: selectedCrop.perennial ? 'Kurtak yozish sanasi' : 'Ekish sanasi' }),
          startInput,
          dateHint
        )
      );
      if (draft.cropId === 'cotton') {
        sec.appendChild(maturityField('ob-maturity', draft.maturity, (value) => { draft.maturity = value; }).node);
      }
      if (selectedCrop.perennial) {
        sec.appendChild(
          el('label', { className: 'check-row', for: 'ob-young' }, youngCb, el('span', { text: 'Yosh bog‘ (hali to‘liq hosilga kirmagan)' }))
        );
      }
    } else if (step === 3) {
      const areaInput = el('input', {
        id: 'ob-area',
        type: 'text',
        inputmode: 'decimal',
        value: draft.areaRaw,
        placeholder: draft.areaUnit === 'ha' ? 'Masalan: 1' : 'Masalan: 50',
        onInput: (ev) => {
          draft.areaRaw = ev.target.value;
        },
      });
      const region = regions.find((r) => r.id === draft.regionId);
      const crop = CROPS[draft.cropId] || CROPS.cotton;
      const autoPlaceholder = `${region ? region.name : 'Dala'} ${crop.nameUz.toLowerCase()}`;
      const nameInput = el('input', {
        id: 'ob-name',
        type: 'text',
        maxlength: '120',
        value: draft.name,
        placeholder: autoPlaceholder,
        onInput: (ev) => {
          draft.name = ev.target.value;
        },
      });

      hero.appendChild(el('h1', { className: 'big', text: 'Maydoni qancha?' }));
      sec.appendChild(
        el(
          'div',
          { className: 'choice-grid', role: 'group', 'aria-label': 'Maydon birligi' },
          el('button', {
            type: 'button',
            className: 'choice',
            'aria-pressed': String(draft.areaUnit === 'ha'),
            text: 'Gektar',
            onClick: () => {
              if (draft.areaUnit !== 'ha') {
                const cur = parseDecimal(draft.areaRaw);
                draft.areaUnit = 'ha';
                if (Number.isFinite(cur) && cur > 0) draft.areaRaw = String(cur / 100).replace('.', ',');
                draw();
              }
            },
          }),
          el('button', {
            type: 'button',
            className: 'choice',
            'aria-pressed': String(draft.areaUnit === 'sotix'),
            text: 'Sotix',
            onClick: () => {
              if (draft.areaUnit !== 'sotix') {
                const cur = parseDecimal(draft.areaRaw);
                draft.areaUnit = 'sotix';
                if (Number.isFinite(cur) && cur > 0) draft.areaRaw = String(cur * 100).replace('.', ',');
                draw();
              }
            },
          })
        )
      );
      sec.appendChild(
        el(
          'div',
          { className: 'field-group' },
          el('label', { for: 'ob-area', text: 'Maydon' }),
          el('div', { className: 'input-with-unit' }, areaInput, el('span', { className: 'unit-tag', text: draft.areaUnit === 'ha' ? 'gektar' : 'sotix' })),
          el('p', { className: 'field-hint', text: '100 sotix = 1 gektar.' })
        )
      );
      sec.appendChild(
        el(
          'div',
          { className: 'field-group' },
          el('label', { for: 'ob-name', text: 'Dala nomi (ixtiyoriy)' }),
          nameInput,
          el('p', { className: 'field-hint', text: 'Bo‘sh qoldirsangiz, ilova o‘zi nom beradi.' })
        )
      );
    } else if (step === 4 && mapPlace()) {
      const place = mapPlace();
      hero.appendChild(el('h1', { className: 'big', text: 'Tuproq va sizot suvi?' }));
      sec.appendChild(el('div', { className: 'note is-ok' },
        el('strong', { text: `Xaritadan topildi: ${place.gmr}-gidromodul rayoni` }),
        place.district ? el('span', { text: `Joyi: ${place.district}.` }) : null,
        el('span', { text: `Tuproq: ${SOILS[place.soilId]?.nameUz.toLowerCase() ?? 'noma’lum'}.` }),
        el('span', { text: `Sizot suvi: ${place.gwText}.` }),
        place.surveyed ? null : el('span', { text: 'Bu joy tekshirilgan sug‘oriladigan yerga kirmaydi, ma’lumot taxminiy.' })
      ));
      sec.appendChild(el('p', { className: 'field-hint', text: 'To‘g‘ri bo‘lsa, «Keyingisi» ni bosing.' }));
      sec.appendChild(el('button', {
        type: 'button', className: 'btn btn-block', text: 'Noto‘g‘ri, o‘zim kiritaman',
        onClick: () => { draft.ownSoilAt = placeKey(); draw(); },
      }));
    } else if (step === 4) {
      ensureSoilFetch();
      hero.appendChild(el('h1', { className: 'big', text: 'Tuproq va sizot suvi?' }));

      if (['error','offline','none'].includes(soilState.status)) {
        sec.appendChild(el('p',{className:'note is-info', text:'Xarita ma’lumoti olinmadi. Tuproqni qo‘lda tanlang.'}));
        sec.appendChild(el('button',{type:'button', className:'btn', text:'Xaritani qayta tekshirish', onClick:()=>{soilCacheKey=null; draw();}}));
      }
      if (soilState.status === 'loading') {
        sec.appendChild(el('p', { className: 'note is-info', text: 'Xaritadan tuproq taxmini olinmoqda... Kutmasdan o‘zingiz ham tanlashingiz mumkin.' }));
      } else if (soilState.status === 'ok' && soilState.data && SOILS[soilState.data.soilId]) {
        const sObj = SOILS[soilState.data.soilId];
        const texUz = soilState.data.texture ? TEXTURE_UZ[String(soilState.data.texture).toLowerCase()] || soilState.data.texture : '';
        sec.appendChild(
          el(
            'div',
            { className: 'note is-ok' },
            el('strong', { text: `Xarita taxmini: ${sObj.nameUz}` }),
            el('span', {
              text: `${texUz ? `${texUz} · ` : ''}Qum ${formatNum(soilState.data.sand, 0)}%, Chang ${formatNum(soilState.data.silt, 0)}%, Gil ${formatNum(soilState.data.clay, 0)}%. Bu to‘g‘rimi?`,
            }),
            el(
              'div',
              { className: 'btn-row' },
              el('button', {
                type: 'button',
                className: draft.soilConfirmed && draft.soilAuto ? 'btn btn-primary' : 'btn btn-secondary',
                text: draft.soilConfirmed && draft.soilAuto ? 'Tasdiqlandi ✓' : 'Tasdiqlayman',
                onClick: () => {
                  draft.soilId = soilState.data.soilId;
                  draft.soilAuto = true;
                  draft.soilConfirmed = true;
                  draft.soilManualOpen = false;
                  draw();
                },
              }),
              el('button', {
                type: 'button',
                className: 'btn',
                text: 'Boshqa tuproq',
                onClick: () => {
                  draft.soilManualOpen = true;
                  draft.soilConfirmed = false;
                  draft.soilAuto = false;
                  draw();
                },
              })
            )
          )
        );
      } else if (soilState.status === 'offline' || soilState.status === 'none' || soilState.status === 'error') {
        sec.appendChild(el('p', { className: 'field-hint', text: 'Xaritadan tuproq olinmadi — pastdan o‘zingiz tanlang yoki keyinroq o‘zgartiring.' }));
      }

      const showManualSoil = draft.soilManualOpen || soilState.status !== 'ok' || !draft.soilConfirmed;
      if (showManualSoil) {
        const soilSelect = el(
          'select',
          {
            id: 'ob-soil',
            onChange: (ev) => {
              draft.soilId = ev.target.value;
              draft.soilAuto = false;
              draft.soilConfirmed = true;
              soilHint.textContent = SOIL_HINTS[draft.soilId] || '';
            },
          },
          soilList.map((s) => el('option', { value: s.id, selected: s.id === draft.soilId, text: s.nameUz }))
        );
        const soilHint = el('p', { className: 'field-hint', text: SOIL_HINTS[draft.soilId] || '' });
        sec.appendChild(el('div', { className: 'field-group' }, el('label', { for: 'ob-soil', text: 'Tuproq turi' }), soilSelect, soilHint));
      }

      const gwInput = el('input', {
        id: 'ob-gw',
        type: 'text',
        inputmode: 'decimal',
        value: draft.gwRaw,
        placeholder: 'Masalan: 2,5',
        disabled: draft.gwUnknown,
        onInput: (ev) => {
          draft.gwRaw = ev.target.value;
          if (ev.target.value.trim() !== '') draft.gwUnknown = false;
        },
      });
      const gwUnknownBtn = el('button', {
        type: 'button',
        className: 'choice',
        'aria-pressed': String(draft.gwUnknown),
        text: 'Bilmayman',
        onClick: () => {
          draft.gwUnknown = !draft.gwUnknown;
          if (draft.gwUnknown) draft.gwRaw = '';
          draw();
        },
      });

      sec.appendChild(el('hr', { className: 'divider' }));
      sec.appendChild(
        el(
          'div',
          { className: 'field-group' },
          el('label', { for: 'ob-gw', text: 'Sizot suvi chuqurligi (ixtiyoriy)' }),
          el('div', { className: 'input-with-unit' }, gwInput, el('span', { className: 'unit-tag', text: 'm' })),
          gwUnknownBtn,
          el('p', { className: 'field-hint', text: 'Yaqin quduq yoki zovurdagi suv chuqurligi.' })
        )
      );
    } else if (step === 5) {
      hero.appendChild(el('h1', { className: 'big', text: 'Nasos va suv sarfi?' }));
      sec.appendChild(el('p', { className: 'sec-lead', text: 'Soatni aniq hisoblash uchun kerak. Bilmasangiz ham hozir saqlay olasiz.' }));
      sec.appendChild(el('div',{className:'field-group'}, el('label',{for:'ob-source',text:'Suv qayerdan keladi?'}),
        el('select',{id:'ob-source', onChange:e=>{draft.waterSource=e.target.value;}},
          [['','Hozircha noma’lum'],['canal','Kanal yoki ariq'],['well','Quduq'],['pond','Hovuz']].map(([value,text])=>el('option',{value,text,selected:value===draft.waterSource})))));
      if (draft.startDate<=ctx.today) sec.appendChild(el('div',{className:'field-group'},
        el('label',{for:'ob-last',text:'Oxirgi sug‘orish sanasi (ixtiyoriy)'}),
        el('input',{id:'ob-last',type:'date',min:draft.startDate,max:ctx.today,value:draft.lastDate,onInput:e=>{draft.lastDate=e.target.value;}}),
        el('label',{for:'ob-volume',text:'Berilgan suv, m³'}),
        el('input',{id:'ob-volume',inputmode:'decimal',value:draft.lastVolume,onInput:e=>{draft.lastVolume=e.target.value;}}),
        el('p',{className:'field-hint',text:'Bilmasangiz ikkala katakni bo‘sh qoldiring. Boshlang‘ich namlik yarim nam deb olinadi.'})));
      const options = [
        { id: 'meter', label: 'Hisoblagich' },
        { id: 'emitter', label: 'Tomizgich' },
        { id: 'later', label: 'Keyinroq idish sinovi' },
        { id: 'unknown', label: 'Bilmayman' },
      ];
      sec.appendChild(
        el(
          'div',
          { className: 'choice-grid', role: 'group', 'aria-label': 'Suv sarfini kiritish' },
          options.map((o) =>
            el('button', {
              type: 'button',
              className: 'choice',
              'aria-pressed': String(draft.flowMode === o.id),
              text: o.label,
              onClick: () => {
                draft.flowMode = o.id;
                stepError = '';
                draw();
              },
            })
          )
        )
      );

      const suggestion = el('p', { className: 'field-hint', role: 'status', hidden: true });
      function updateSuggestion() {
        suggestion.hidden = true;
        const pumpFlowM3h = parseDecimal(draft.flowRaw);
        const emitter = readEmitter();
        if (!(pumpFlowM3h > 0) || !emitter) return;
        try {
          const result = suggestShifts({ areaHa: areaHaFromDraft(), emitter, pumpFlowM3h });
          suggestion.textContent = shiftSuggestionText(result);
          suggestion.hidden = false;
        } catch {
          suggestion.textContent = 'Navbat sonini hisoblab bo‘lmadi.';
          suggestion.hidden = false;
        }
      }

      function flowInput(key, id, label, unit, placeholder) {
        return el('div', { className: 'field-group' },
          el('label', { for: id, text: label }),
          el('div', { className: 'input-with-unit' },
            el('input', {
              id, type: 'text', inputmode: 'decimal', value: draft[key], placeholder,
              onInput: (ev) => {
                draft[key] = ev.target.value;
                updateSuggestion();
              },
            }),
            el('span', { className: 'unit-tag', text: unit })
          )
        );
      }

      if (draft.flowMode === 'meter' || draft.flowMode === 'emitter') {
        const meter = flowInput('flowRaw', 'ob-flow', 'Nasos suv sarfi', 'm³/soat', '10');
        const emitters = el('div', { className: 'form-stack' },
          flowInput('emLph', 'ob-em-lph', 'Bitta tomizgich sarfi', 'litr/soat', '2'),
          flowInput('emRow', 'ob-em-row', 'Qator oralig‘i', 'm', '0,9'),
          flowInput('emSpace', 'ob-em-space', 'Tomizgich oralig‘i', 'm', '0,3')
        );
        const meterFirst = draft.flowMode === 'meter';
        sec.appendChild(meterFirst ? meter : emitters);
        sec.appendChild(el('details', {
          className: 'form-stack',
          open: meterFirst ? [draft.emLph, draft.emRow, draft.emSpace].some(Boolean) : Boolean(draft.flowRaw),
        },
          el('summary', { text: meterFirst ? 'Tomizgich ma’lumoti (ixtiyoriy)' : 'Nasos suv sarfi (ixtiyoriy)' }),
          meterFirst ? emitters : meter
        ));
        updateSuggestion();
      } else if (draft.flowMode === 'later') {
        sec.appendChild(el('p', { className: 'note is-info', text: 'Dala saqlangach «Dala» → «Tahrirlash» bo‘limida idish sinovini kiritishingiz mumkin. Hozircha suv hajmi litr va m³ da ko‘rsatiladi.' }));
      } else {
        sec.appendChild(el('p', { className: 'field-hint', text: 'Hechqisi yo‘q — ilova suvni litr va m³ da aytadi,  qo‘lda tekshirishni eslatadi.' }));
      }

      const shiftOptions = [
        ['none', 'Bo‘linmaydi'], ['2', '2 ta'], ['3', '3 ta'], ['4', '4 ta'],
        ['other', 'Boshqa'], ['unknown', 'Bilmayman'],
      ];
      sec.appendChild(el('div', { className: 'field-group' },
        el('h2', { className: 'sec-title', id: 'ob-shifts-title', text: 'Dala necha navbatga bo‘linadi?' }),
        el('p', { className: 'field-hint', text: 'Dala qismlari birin-ketin sug‘orilsa, har bir qism bitta navbat bo‘ladi.' }),
        suggestion,
        el('div', { className: 'choice-grid', role: 'group', 'aria-labelledby': 'ob-shifts-title' },
          shiftOptions.map(([value, label]) => el('button', {
            type: 'button',
            className: 'choice',
            text: label,
            'aria-pressed': String(draft.shiftChoice === value),
            onClick: () => {
              draft.shiftChoice = value;
              stepError = '';
              draw();
              if (value === 'other') root.querySelector('#ob-shift-count')?.focus();
            },
          }))
        ),
        draft.shiftChoice === 'other' ? el('div', { className: 'field-group' },
          el('label', { for: 'ob-shift-count', text: 'Navbatlar soni (2–24 ta)' }),
          el('input', {
            id: 'ob-shift-count', type: 'number', min: 2, max: 24, step: 1, value: draft.shiftRaw,
            onInput: (ev) => { draft.shiftRaw = ev.target.value; },
          })
        ) : null
      ));
    }

    if (stepError) {
      sec.appendChild(el('p', { className: 'field-error', text: stepError }));
    }

    const navBtns = el(
      'div',
      { className: 'btn-row' },
      step > 1
        ? el('button', {
            type: 'button',
            className: 'btn',
            text: 'Orqaga',
            onClick: () => {
              stepError = '';
              step -= 1;
              draw();
            },
          })
        : el('button', {
            type: 'button',
            className: 'btn',
            text: 'Bekor qilish',
            onClick: finishCancel,
          }),
      step < 5
        ? el('button', {
            type: 'button',
            className: 'btn btn-primary',
            text: 'Keyingisi',
            onClick: () => {
              stepError = '';
              if (step === 1 && !readPosition()) return;
              if (step === 2 && !isStartDate(draft.startDate)) {
                stepError = 'To‘g‘ri sanani tanlang.';
                draw();
                return;
              }
              if (step === 3) {
                const areaHa = areaHaFromDraft();
                if (!Number.isFinite(areaHa) || areaHa < 0.0001 || areaHa > 100000) {
                  stepError = 'Maydonni to‘g‘ri kiriting (masalan: 1 gektar yoki 50 sotix).';
                  draw();
                  return;
                }
              }
              step += 1;
              draw();
            },
          })
        : el('button', {
            type: 'button',
            className: 'btn btn-primary',
            text: 'Saqlash',
            onClick: saveOnboarding,
          })
    );
    sec.appendChild(navBtns);

    root.appendChild(hero);
    root.appendChild(sec);
  }

  draw();
}
