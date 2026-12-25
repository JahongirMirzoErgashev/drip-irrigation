import {
  CROPS,
  GMR,
  SOILS,
  bucketTest,
  makeShifts,
  suggestShifts,
  systemFlowM3h,
} from '../engine/index.mjs';
import {
  GPS_INSECURE_TEXT,
  LAYER_OPTIONS,
  PROFILE_OPTIONS,
  SALINITY_OPTIONS,
  SOIL_HINTS,
  SOIL_TEST_CLASS_OPTIONS,
  WATER_SOURCE_OPTIONS,
  WEEKDAYS_UZ,
  YIELD_LEVEL_OPTIONS,
  clear,
  coordinateInputs,
  el,
  formatNum,
  isStartDate,
  makeId,
  maturityField,
  parseDecimal,
  shiftSuggestionText,
  pageHead,
} from './dom.mjs';
import { findNearestRegion } from './weather.mjs';

const GMR_IDS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX'];

function defaultStartForCrop(crop, today) {
  const year = (today || '2026-04-15').slice(0, 4);
  if (crop && typeof crop.defaultStart === 'string' && /^\d{2}-\d{2}$/.test(crop.defaultStart)) {
    return `${year}-${crop.defaultStart}`;
  }
  return `${year}-04-15`;
}

export function renderFieldForm(container, ctx, options = {}) {
  clear(container);
  if (typeof ctx.keepOpen === 'function') ctx.keepOpen(true);

  const storedField = options.fieldId
    ? ctx.fields.find((f) => f.id === options.fieldId) || null
    : null;
  // Changing a planned season starts from the plan; the field itself stays as it is until that season begins.
  const editingPlan = Boolean(options.planned && storedField?.pendingSeason);
  const editingField = editingPlan
    ? { ...storedField, ...storedField.pendingSeason, id: storedField.id, boundary: null }
    : storedField;
  const isEdit = Boolean(editingField);

  const regions = Array.isArray(ctx.regions) ? ctx.regions : [];
  const cropList = Object.values(CROPS);
  const soilList = Object.values(SOILS);

  const initialRegion = editingField
    ? (ctx.getRegion ? ctx.getRegion(editingField.regionId) : regions.find((r) => r.id === editingField.regionId))
    : regions.find((r) => r.id === 'andijon') || regions[0] || null;

  const lat = editingField?.lat ?? initialRegion?.lat ?? 40.81;
  const lon = editingField?.lon ?? initialRegion?.lon ?? 72.36;

  const wrap = el('div', { className: 'view' });

  function exitForm(targetRoute = 'field') {
    if (typeof ctx.keepOpen === 'function') ctx.keepOpen(false);
    ctx.navigate(targetRoute);
  }

  // Top bar
  wrap.appendChild(
    pageHead(editingPlan ? 'Kelgusi mavsum rejasi' : isEdit ? 'Dalani tahrirlash' : 'Yangi dala', null,
      el('button', { type: 'button', className: 'btn', text: 'Bekor qilish', onClick: () => exitForm(isEdit ? 'field' : 'today') }))
  );

  // --- 1. Basic ---
  const nameInput = el('input', {
    id: 'f-name',
    type: 'text',
    maxlength: '120',
    value: editingField ? editingField.name : '',
    placeholder: 'Masalan: Katta paykal',
  });
  const regionSelect = el(
    'select',
    { id: 'f-region' },
    regions.map((r) =>
      el('option', { value: r.id, selected: initialRegion ? r.id === initialRegion.id : false, text: r.name })
    )
  );
  const coordNote = el('p', { className: 'field-hint', role: 'status' });
  const gpsBtn = el('button', { type: 'button', className: 'btn btn-secondary', text: 'Joylashuvimni aniqlash' });
  const soilConfirm = el('input', { id: 'f-soil-confirm', type: 'checkbox' });
  let positionRevision = 0;
  let manualPosition = false;
  function positionChanged() {
    positionRevision += 1;
    soilConfirm.checked = false;
    coordNote.textContent = '';
  }
  const coords = coordinateInputs('f', lat, lon, () => {
    positionChanged();
    manualPosition = true;
  });

  regionSelect.addEventListener('change', () => {
    const r = regions.find((x) => x.id === regionSelect.value);
    if (!r) return;
    positionChanged();
    manualPosition = false;
    coords.set(r.lat, r.lon);
    coordNote.textContent = `Tanlangan hudud: ${r.name}.`;
  });
  gpsBtn.addEventListener('click', () => {
    if (window.isSecureContext === false) {
      coordNote.textContent = GPS_INSECURE_TEXT;
      coords.node.open = true;
      return;
    }
    if (!navigator.geolocation) {
      coordNote.textContent = 'Bu qurilmada joylashuv ishlamaydi. Viloyatni tanlang yoki xaritadagi raqamlarni yozing.';
      return;
    }
    gpsBtn.disabled = true;
    gpsBtn.textContent = 'Aniqlanmoqda...';
    const requestedAt = positionRevision;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        gpsBtn.disabled = false;
        gpsBtn.textContent = 'Joylashuvimni aniqlash';
        if (requestedAt !== positionRevision) return;
        const { latitude, longitude } = pos.coords;
        positionChanged();
        manualPosition = false;
        coords.set(latitude, longitude);
        const nearest = findNearestRegion(latitude, longitude, regions);
        if (nearest) regionSelect.value = nearest.id;
        coordNote.textContent = nearest ? `Joylashuv topildi: ${nearest.name}.` : 'Joylashuv topildi.';
      },
      () => {
        gpsBtn.disabled = false;
        gpsBtn.textContent = 'Joylashuvimni aniqlash';
        if (requestedAt === positionRevision) coordNote.textContent = 'Joylashuv olinmadi. Viloyatni tanlang.';
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 600000 }
    );
  });

  const initialCropId = editingField ? editingField.cropId : 'cotton';
  const cropSelect = el(
    'select',
    { id: 'f-crop' },
    cropList.map((c) => el('option', { value: c.id, selected: c.id === initialCropId, text: c.nameUz }))
  );
  const startLabel = el('label', { for: 'f-start' });
  const startInput = el('input', {
    id: 'f-start',
    type: 'date',
    value: editingField ? editingField.startDate : defaultStartForCrop(CROPS[initialCropId], ctx.today),
  });

  const seasonMode=el('select',{id:'f-season-mode'},
    el('option',{value:'correct',text:'Sanani tuzatish · hisobni saqlash'}),
    el('option',{value:'new',text:'Yangi mavsum boshlash'}));
  if(isEdit && (editingPlan || options.focusSection==='field-start')) seasonMode.value='new';
  let areaUnit = 'ha';
  const areaInput = el('input', {
    id: 'f-area',
    type: 'text',
    inputmode: 'decimal',
    value: editingField ? String(editingField.areaHa).replace('.', ',') : '1',
    placeholder: '1',
  });
  const areaUnitTag = el('span', { className: 'unit-tag', text: 'gektar' });
  const btnHa = el('button', { type: 'button', className: 'choice', 'aria-pressed': 'true', text: 'Gektar' });
  const btnSotix = el('button', { type: 'button', className: 'choice', 'aria-pressed': 'false', text: 'Sotix' });

  function getAreaHa() {
    const val = parseDecimal(areaInput.value);
    if (!Number.isFinite(val) || val <= 0) return NaN;
    return areaUnit === 'sotix' ? val / 100 : val;
  }
  function setAreaUnit(next) {
    if (next === areaUnit) return;
    const cur = parseDecimal(areaInput.value);
    areaUnit = next;
    btnHa.setAttribute('aria-pressed', String(areaUnit === 'ha'));
    btnSotix.setAttribute('aria-pressed', String(areaUnit === 'sotix'));
    areaUnitTag.textContent = areaUnit === 'ha' ? 'gektar' : 'sotix';
    if (Number.isFinite(cur) && cur > 0) {
      areaInput.value = String(areaUnit === 'sotix' ? cur * 100 : cur / 100).replace('.', ',');
    }
    updateFlowPreviews();
  }
  btnHa.addEventListener('click', () => setAreaUnit('ha'));
  btnSotix.addEventListener('click', () => setAreaUnit('sotix'));

  const mulchCheck = el('input', { id: 'f-mulch', type: 'checkbox', checked: Boolean(editingField?.mulch) });
  const mulchGroup = el(
    'div',
    { className: 'field-group' },
    el('label', { className: 'check-row', for: 'f-mulch' }, mulchCheck, el('span', { text: 'Plyonka (mulcha) ishlatilgan' })),
    el('p', { className: 'field-hint', text: 'Yerdan bug‘lanishni kamaytiradi. G‘o‘zada asosiy foydasi mavsum boshida: barglar yerni yopgach, plyonka deyarli suv tejamaydi.' })
  );

  const maturity = maturityField('f-maturity', editingField?.maturity);

  const canopyUnknownCheck = el('input', {
    id: 'f-canopy-unknown',
    type: 'checkbox',
    checked: editingField ? editingField.canopyPct === null || editingField.canopyPct === undefined : true,
  });
  const canopyInput = el('input', {
    id: 'f-canopy',
    type: 'text',
    inputmode: 'decimal',
    value: editingField?.canopyPct !== null && editingField?.canopyPct !== undefined ? formatNum(editingField.canopyPct, 0) : '',
    placeholder: '70',
    disabled: editingField ? editingField.canopyPct === null || editingField.canopyPct === undefined : true,
  });
  canopyUnknownCheck.addEventListener('change', () => {
    canopyInput.disabled = canopyUnknownCheck.checked;
    if (canopyUnknownCheck.checked) canopyInput.value = '';
  });
  const youngOrchardCheck = el('input', {
    id: 'f-young',
    type: 'checkbox',
    checked: Boolean(editingField?.youngOrchard),
  });
  const canopyGroup = el(
    'div',
    { className: 'form-stack' },
    el('label', { className: 'check-row', for: 'f-young' }, youngOrchardCheck, el('span', { text: 'Yosh bog‘ (to‘liq hosilga kirmagan)' })),
    el(
      'div',
      { className: 'field-group' },
      el('label', { for: 'f-canopy', text: 'Soya qoplashi (%)' }),
      el('div', { className: 'input-with-unit' }, canopyInput, el('span', { className: 'unit-tag', text: '%' })),
      el('label', { className: 'check-row', for: 'f-canopy-unknown' }, canopyUnknownCheck, el('span', { text: 'Bilmayman (to‘liq soya)' }))
    )
  );

  function syncCropUi(resetDate = false) {
    const crop = CROPS[cropSelect.value];
    const isPer = Boolean(crop && crop.perennial);
    startLabel.textContent = isPer ? 'Kurtak yozish sanasi' : 'Ekish sanasi';
    mulchGroup.hidden = isPer;
    maturity.node.hidden = cropSelect.value !== 'cotton';
    canopyGroup.hidden = !isPer;
    if (resetDate && crop) startInput.value = defaultStartForCrop(crop, ctx.today);
  }
  cropSelect.addEventListener('change', () => syncCropUi(!isEdit));
  syncCropUi(false);

  // --- 2. Soil & layers ---
  const soilSelect = el(
    'select',
    { id: 'f-soil' },
    soilList.map((s) => el('option', { value: s.id, selected: editingField ? s.id === editingField.soilId : s.id === 'silt_loam', text: s.nameUz }))
  );
  const soilHint = el('p', { className: 'field-hint', text: SOIL_HINTS[soilSelect.value] || '' });
  let soilAuto = Boolean(editingField?.soilAuto);
  soilSelect.addEventListener('change', () => {
    soilAuto = false;
    soilConfirmRow.hidden = true;
    soilHint.textContent = SOIL_HINTS[soilSelect.value] || '';
  });

  const stoneInput = el('input', {
    id: 'f-stone',
    type: 'text',
    inputmode: 'decimal',
    value: editingField?.stonePct !== null && editingField?.stonePct !== undefined ? formatNum(editingField.stonePct, 0) : '',
    placeholder: 'Masalan: 10 (0–80%)',
  });
  const profileSelect = el(
    'select',
    { id: 'f-profile' },
    el('option', { value: '', selected: !editingField?.profile, text: 'Bilmayman (chuqur deb olinadi)' }),
    PROFILE_OPTIONS.map((p) => el('option', { value: p.id, selected: editingField?.profile === p.id, text: p.label }))
  );
  const layerSelect = el(
    'select',
    { id: 'f-layer' },
    el('option', { value: '', selected: !editingField?.layering, text: 'Bilmayman (bir xil deb olinadi)' }),
    LAYER_OPTIONS.map((l) => el('option', { value: l.id, selected: editingField?.layering === l.id, text: l.label }))
  );

  // --- 3. Hydromodule & Groundwater ---
  const gmrSelect = el(
    'select',
    { id: 'f-gmr' },
    el('option', { value: '', selected: !editingField?.gmr, text: 'Bilmayman — ilova hisoblasin' }),
    GMR_IDS.map((id) => {
      const info = GMR && GMR[id] ? ` (${GMR[id].gwText})` : '';
      return el('option', { value: id, selected: editingField?.gmr === id, text: `${id}-rayon${info}` });
    })
  );
  const gwUnknown = el('input', {
    id: 'f-gw-unknown',
    type: 'checkbox',
    checked: editingField ? editingField.gwDepthM === null || editingField.gwDepthM === undefined : true,
  });
  const gwInput = el('input', {
    id: 'f-gw',
    type: 'text',
    inputmode: 'decimal',
    value: editingField?.gwDepthM !== null && editingField?.gwDepthM !== undefined ? formatNum(editingField.gwDepthM, 1) : '',
    placeholder: 'Masalan: 2,5',
    disabled: editingField ? editingField.gwDepthM === null || editingField.gwDepthM === undefined : true,
  });
  const gwSourceSelect = el(
    'select',
    { id: 'f-gw-src', disabled: gwUnknown.checked },
    el('option', { value: '', selected: !editingField?.gwSource, text: 'Noma’lum' }),
    el('option', { value: 'measured', selected: editingField?.gwSource === 'measured', text: 'Quduqda / zovurda o‘lchangan' }),
    el('option', { value: 'guess', selected: editingField?.gwSource === 'guess', text: 'Taxminiy' }),
    editingField?.gwSource === 'map' ? el('option', { value: 'map', selected: true, text: 'Gidromodul xaritasidan' }) : null
  );
  gwInput.addEventListener('input', () => {
    if (gwSourceSelect.value === 'map') gwSourceSelect.value = 'guess'; // the farmer's own number now
  });
  gwUnknown.addEventListener('change', () => {
    gwInput.disabled = gwUnknown.checked;
    gwSourceSelect.disabled = gwUnknown.checked;
    if (gwUnknown.checked) {
      gwInput.value = '';
      gwSourceSelect.value = '';
    }
  });

  // --- 4. Water source, shifts, startHour, maxHours, waterDays ---
  let waterSource = editingField?.waterSource || null;
  const wsButtons = WATER_SOURCE_OPTIONS.map((o) =>
    el('button', {
      type: 'button',
      className: 'choice',
      'aria-pressed': String(waterSource === o.id),
      text: o.label,
      onClick: () => {
        waterSource = o.id;
        for (const b of wsButtons) {
          b.setAttribute('aria-pressed', String(b.dataset.ws === waterSource));
        }
      },
      dataset: { ws: o.id },
    })
  );

  // Start with the saved division so that an unrelated edit keeps every shift.
  const savedShifts = editingField?.shifts ?? [];
  let shiftsMode = savedShifts.length ? 'custom' : 'none';
  const customShifts = savedShifts.map((shift) => ({ ...shift, areaHa: String(shift.areaHa) }));
  const shiftsSlot = el('div', { className: 'form-stack' });
  const shiftCountInput = el('input', {
    id: 'f-shift-n', type: 'number', min: 2, max: 24, step: 1,
    value: String(savedShifts.length || 2),
  });
  const shiftCountRow = el('div', { className: 'field-group' },
    el('label', { for: 'f-shift-n', text: 'Navbatlar soni (2–24 ta)' }), shiftCountInput
  );

  function readShiftCount() {
    const count = Number(shiftCountInput.value);
    return Number.isInteger(count) && count >= 2 && count <= 24 ? count : null;
  }

  const shiftModeButtons = [
    { id: 'none', label: 'Butun dala' },
    { id: 'equal', label: 'Teng navbat' },
    { id: 'custom', label: 'O‘z maydoni' },
  ].map((option) =>
    el('button', {
      type: 'button',
      className: 'choice',
      'aria-pressed': String(shiftsMode === option.id),
      text: option.label,
      dataset: { sm: option.id },
      onClick: () => {
        shiftsMode = option.id;
        for (const button of shiftModeButtons) button.setAttribute('aria-pressed', String(button.dataset.sm === shiftsMode));
        renderShiftsUi();
      },
    })
  );

  function renderShiftsUi() {
    clear(shiftsSlot);
    shiftCountRow.hidden = shiftsMode === 'none';
    if (shiftsMode === 'none') {
      shiftsSlot.appendChild(el('p', { className: 'field-hint', text: 'Butun dala birga sug‘oriladi.' }));
      return;
    }
    const count = readShiftCount();
    if (count === null) return;

    const areaHa = getAreaHa();
    if (shiftsMode === 'equal') {
      const eachText = Number.isFinite(areaHa) ? `Har biri taxminan ${formatNum(areaHa / count, 6)} ga.` : '';
      shiftsSlot.appendChild(el('p', { className: 'field-hint num', text: `Maydon teng ${count} bo‘lakka bo‘linadi. ${eachText}` }));
      return;
    }
    if (customShifts.length === 0 && Number.isFinite(areaHa)) {
      customShifts.push(...makeShifts(areaHa, count).map((shift) => ({ ...shift, areaHa: String(shift.areaHa) })));
    }
    while (customShifts.length < count) {
      const index = customShifts.length + 1;
      const id = `s${index}`;
      customShifts.push({
        id: customShifts.some((shift) => shift.id === id) ? makeId('shift') : id,
        name: `${index}-navbat`,
        areaHa: '',
      });
    }
    for (const [index, shift] of customShifts.slice(0, count).entries()) {
      const nameInput = el('input', {
        type: 'text', maxlength: 120, value: shift.name,
        'aria-label': `${index + 1}-shift nomi`,
        onInput: (ev) => { shift.name = ev.target.value; },
      });
      const areaInput = el('input', {
        type: 'text', inputmode: 'decimal', value: shift.areaHa, placeholder: 'ga',
        'aria-label': `${index + 1}-shift maydoni (ga)`,
        onInput: (ev) => { shift.areaHa = ev.target.value; },
      });
      shiftsSlot.appendChild(
        el('div', { className: 'shift-edit-row' }, nameInput, areaInput, el('span', { className: 'unit-tag', text: 'ga' }))
      );
    }
  }
  shiftCountInput.addEventListener('input', renderShiftsUi);
  areaInput.addEventListener('input', () => {
    if (shiftsMode === 'equal') renderShiftsUi();
  });
  renderShiftsUi();

  const startHourSelect = el(
    'select',
    { id: 'f-start-hour' },
    el('option', { value: '', selected: !Number.isInteger(editingField?.startHour), text: 'Avtomatik (eng salqin soat)' }),
    Array.from({ length: 24 }, (_, h) =>
      el('option', { value: String(h), selected: editingField?.startHour === h, text: `${String(h).padStart(2, '0')}:00` })
    )
  );

  const maxHUnknown = el('input', {
    id: 'f-maxh-unknown',
    type: 'checkbox',
    checked: editingField ? editingField.maxHoursPerDay === null || editingField.maxHoursPerDay === undefined : true,
  });
  const maxHInput = el('input', {
    id: 'f-maxh',
    type: 'text',
    inputmode: 'decimal',
    value: editingField?.maxHoursPerDay !== null && editingField?.maxHoursPerDay !== undefined ? formatNum(editingField.maxHoursPerDay, 1) : '',
    placeholder: '8',
    disabled: editingField ? editingField.maxHoursPerDay === null || editingField.maxHoursPerDay === undefined : true,
  });
  maxHUnknown.addEventListener('change', () => {
    maxHInput.disabled = maxHUnknown.checked;
    if (maxHUnknown.checked) maxHInput.value = '';
  });

  const waterDaysUnknown = el('input', {
    id: 'f-wd-unknown',
    type: 'checkbox',
    checked: editingField ? !Array.isArray(editingField.waterDays) || editingField.waterDays.length === 0 : true,
  });
  const existingDays = new Set(Array.isArray(editingField?.waterDays) ? editingField.waterDays : []);
  const wdChecks = [1, 2, 3, 4, 5, 6, 0].map((d) => {
    const cb = el('input', { type: 'checkbox', value: String(d), checked: existingDays.has(d), disabled: waterDaysUnknown.checked });
    return { day: d, cb, label: el('label', { className: 'day-chip' }, cb, el('span', { text: WEEKDAYS_UZ[d] })) };
  });
  waterDaysUnknown.addEventListener('change', () => {
    for (const item of wdChecks) {
      item.cb.disabled = waterDaysUnknown.checked;
      if (waterDaysUnknown.checked) item.cb.checked = false;
    }
  });

  // --- 5. Flow, emitter & bucket test ---
  let flowMode = 'unknown';
  if (editingField) {
    if (editingField.flowM3h) flowMode = 'meter';
    else if (editingField.emitter) flowMode = 'emitter';
  }
  let savedEu = editingField?.eu ?? null;
  let euEditedAfterBucket = false;

  const meterInput = el('input', {
    id: 'f-flow-meter',
    type: 'text',
    inputmode: 'decimal',
    value: editingField?.flowM3h ?? '',
    placeholder: '10',
  });
  const euOverrideUnknown = el('input', { id: 'f-eu-unknown', type: 'checkbox', checked: savedEu === null });
  const euOverrideInput = el('input', {
    id: 'f-eu',
    type: 'text',
    inputmode: 'decimal',
    value: savedEu !== null ? formatNum(savedEu * 100, 0) : '',
    placeholder: '85',
    disabled: savedEu === null,
  });
  euOverrideInput.addEventListener('input', () => { euEditedAfterBucket = true; });
  euOverrideUnknown.addEventListener('change', () => {
    euEditedAfterBucket = true;
    euOverrideInput.disabled = euOverrideUnknown.checked;
    if (euOverrideUnknown.checked) {
      euOverrideInput.value = '';
      savedEu = null;
    }
  });

  const emLph = el('input', { id: 'f-em-lph', type: 'text', inputmode: 'decimal', value: editingField?.emitter?.lph ?? '', placeholder: '2' });
  const emRow = el('input', { id: 'f-em-row', type: 'text', inputmode: 'decimal', value: editingField?.emitter?.rowSpacingM ?? '', placeholder: '0,9' });
  const emSpacing = el('input', { id: 'f-em-space', type: 'text', inputmode: 'decimal', value: editingField?.emitter?.emitterSpacingM ?? '', placeholder: '0,3' });
  const emPreview = el('p', { className: 'field-hint' });

  function readEmitter() {
    const lph = parseDecimal(emLph.value);
    const rowSpacingM = parseDecimal(emRow.value);
    const emitterSpacingM = parseDecimal(emSpacing.value);
    return [lph, rowSpacingM, emitterSpacingM].every((value) => value > 0)
      ? { lph, rowSpacingM, emitterSpacingM } : null;
  }

  const suggestBtn = el('button', {
    type: 'button',
    className: 'btn btn-secondary',
    text: 'Kerakli navbatlar sonini hisoblash',
    onClick: () => {
      const areaHa = getAreaHa();
      const pumpFlow = parseDecimal(meterInput.value);
      const emitter = readEmitter();
      if (!(areaHa > 0) || !(pumpFlow > 0) || !emitter) {
        ctx.showBanner('Avval maydon, hisoblagich sarfi va tomizgich o‘lchamlarini kiriting.', 'info');
        return;
      }
      try {
        const sug = suggestShifts({ areaHa, emitter, pumpFlowM3h: pumpFlow });
        ctx.showBanner(shiftSuggestionText(sug), sug.feasible ? 'ok' : 'info');
      } catch {
        ctx.showBanner('Navbat sonini hisoblab bo‘lmadi.', 'error');
      }
    },
  });

  const bucketSamples = [{ ml: '', seconds: '' }, { ml: '', seconds: '' }, { ml: '', seconds: '' }, { ml: '', seconds: '' }];
  const bucketRowInput = el('input', { id: 'f-bk-row', type: 'text', inputmode: 'decimal', value: editingField?.emitter?.rowSpacingM ?? '', placeholder: '0,9' });
  const bucketSpaceInput = el('input', { id: 'f-bk-space', type: 'text', inputmode: 'decimal', value: editingField?.emitter?.emitterSpacingM ?? '', placeholder: '0,3' });
  const bucketListEl = el('div', { className: 'form-stack' });
  const bucketResultEl = el('div', { className: 'note is-info', hidden: true });

  function getValidBucketSamples() {
    return bucketSamples
      .map((s) => ({ ml: parseDecimal(s.ml), seconds: parseDecimal(s.seconds) }))
      .filter((s) => Number.isFinite(s.ml) && s.ml > 0 && Number.isFinite(s.seconds) && s.seconds > 0);
  }
  function renderBucketRows() {
    clear(bucketListEl);
    bucketSamples.forEach((sample, idx) => {
      const mlInput = el('input', {
        id: `bk-ml-${idx}`,
        type: 'text',
        inputmode: 'decimal',
        value: sample.ml,
        placeholder: '500',
        onInput: (ev) => { sample.ml = ev.target.value; euEditedAfterBucket = false; updateBucketResult(); },
      });
      const secInput = el('input', {
        id: `bk-sec-${idx}`,
        type: 'text',
        inputmode: 'decimal',
        value: sample.seconds,
        placeholder: '900',
        onInput: (ev) => { sample.seconds = ev.target.value; euEditedAfterBucket = false; updateBucketResult(); },
      });
      bucketListEl.appendChild(
        el('div', { className: 'bucket-row' },
          el('div', { className: 'field-group' }, el('label', { for: `bk-ml-${idx}`, text: `${idx + 1}-o‘lchov (ml)` }), mlInput),
          el('div', { className: 'field-group' }, el('label', { for: `bk-sec-${idx}`, text: 'Soniya' }), secInput),
          bucketSamples.length > 1
            ? el('button', { type: 'button', className: 'btn btn-danger bucket-del', text: 'O‘chir', onClick: () => { bucketSamples.splice(idx, 1); renderBucketRows(); updateBucketResult(); } })
            : el('span', { className: 'sr-only', text: '' })
        )
      );
    });
  }
  function updateBucketResult() {
    const valid = getValidBucketSamples();
    clear(bucketResultEl);
    if (valid.length === 0) { bucketResultEl.hidden = true; return null; }
    let res;
    try { res = bucketTest(valid); } catch { bucketResultEl.hidden = true; return null; }
    const rowM = parseDecimal(bucketRowInput.value);
    const spM = parseDecimal(bucketSpaceInput.value);
    const areaHa = getAreaHa();
    let totalFlow = null;
    if (Number.isFinite(rowM) && rowM > 0 && Number.isFinite(spM) && spM > 0 && Number.isFinite(areaHa) && areaHa > 0) {
      totalFlow = systemFlowM3h({ areaHa, emitter: { lph: res.lph, rowSpacingM: rowM, emitterSpacingM: spM } });
    }
    const euClamped = Math.max(0.5, Math.min(1, res.uniformity));
    bucketResultEl.hidden = false;
    bucketResultEl.appendChild(el('strong', { text: `O‘rtacha: ${formatNum(res.lph, 2)} litr/soat · Tekislik: ${formatNum(res.uniformity * 100, 0)}%` }));
    if (totalFlow !== null) bucketResultEl.appendChild(el('span', { text: `Jami sarf: ${formatNum(totalFlow, 2)} m³/soat` }));
    return { lph: res.lph, uniformity: res.uniformity, euClamped, totalFlow, rowM, spM };
  }
  function updateEmitterPreview() {
    const lph = parseDecimal(emLph.value);
    const rowM = parseDecimal(emRow.value);
    const spM = parseDecimal(emSpacing.value);
    const areaHa = getAreaHa();
    if (Number.isFinite(lph) && lph > 0 && Number.isFinite(rowM) && rowM > 0 && Number.isFinite(spM) && spM > 0 && Number.isFinite(areaHa) && areaHa > 0) {
      try {
        const q = systemFlowM3h({ areaHa, emitter: { lph, rowSpacingM: rowM, emitterSpacingM: spM } });
        emPreview.textContent = `Hisoblangan jami sarf: ${formatNum(q, 2)} m³/soat.`;
        return;
      } catch { /* ignore */ }
    }
    emPreview.textContent = 'Uchta qiymat kiritilganda jami sarf chiqadi.';
  }
  function updateFlowPreviews() { updateEmitterPreview(); updateBucketResult(); }
  for (const inp of [emLph, emRow, emSpacing, areaInput]) inp.addEventListener('input', updateFlowPreviews);
  for (const inp of [bucketRowInput, bucketSpaceInput]) inp.addEventListener('input', updateBucketResult);
  renderBucketRows();

  const meterPane = el('div', { className: 'field-group' },
    el('label', { for: 'f-flow-meter', text: 'Umumiy suv sarfi (bitta navbat)' }),
    el('div', { className: 'input-with-unit' }, meterInput, el('span', { className: 'unit-tag', text: 'm³/soat' }))
  );
  const emitterPane = el('div', { className: 'form-stack' },
    el('div', { className: 'field-group' }, el('label', { for: 'f-em-lph', text: 'Tomizgich sarfi' }), el('div', { className: 'input-with-unit' }, emLph, el('span', { className: 'unit-tag', text: 'litr/soat' }))),
    el('div', { className: 'field-group' }, el('label', { for: 'f-em-row', text: 'Qator oralig‘i' }), el('div', { className: 'input-with-unit' }, emRow, el('span', { className: 'unit-tag', text: 'm' }))),
    el('div', { className: 'field-group' }, el('label', { for: 'f-em-space', text: 'Tomizgich oralig‘i' }), el('div', { className: 'input-with-unit' }, emSpacing, el('span', { className: 'unit-tag', text: 'm' }))),
    emPreview
  );
  const bucketPane = el('div', { className: 'form-stack' },
    el('p', { className: 'field-hint', text: 'Tomizgich tagiga idish qo‘yib, necha soniyada necha ml suv tushganini yozing.' }),
    bucketListEl,
    el('button', { type: 'button', className: 'btn', text: '+ Yana o‘lchov qo‘shish', onClick: () => { bucketSamples.push({ ml: '', seconds: '' }); renderBucketRows(); } }),
    el('div', { className: 'field-group' }, el('label', { for: 'f-bk-row', text: 'Qator oralig‘i' }), el('div', { className: 'input-with-unit' }, bucketRowInput, el('span', { className: 'unit-tag', text: 'm' }))),
    el('div', { className: 'field-group' }, el('label', { for: 'f-bk-space', text: 'Tomizgich oralig‘i' }), el('div', { className: 'input-with-unit' }, bucketSpaceInput, el('span', { className: 'unit-tag', text: 'm' }))),
    bucketResultEl,
    el('button', {
      type: 'button',
      className: 'btn btn-secondary btn-block',
      text: 'Natijani sarf va tekislikka qo‘llash',
      onClick: () => {
        const res = updateBucketResult();
        if (!res) { ctx.showBanner('Avval kamida bitta idish o‘lchovini kiriting.', 'error'); return; }
        euOverrideUnknown.checked = false;
        euOverrideInput.disabled = false;
        euOverrideInput.value = formatNum(res.euClamped * 100, 0);
        savedEu = res.euClamped;
        euEditedAfterBucket = false;
        if (res.totalFlow !== null) {
          emLph.value = formatNum(res.lph, 2);
          emRow.value = formatNum(res.rowM, 2);
          emSpacing.value = formatNum(res.spM, 2);
        }
        ctx.showBanner(`Qo‘llandi: tekislik ${formatNum(res.euClamped * 100, 0)}%.`, 'ok');
      },
    })
  );

  const flowSlot = el('div', { className: 'form-stack' });
  const flowModeButtons = [
    { id: 'meter', label: 'Hisoblagich' },
    { id: 'emitter', label: 'Tomizgich' },
    { id: 'bucket', label: 'Idish sinovi' },
    { id: 'unknown', label: 'Bilmayman' },
  ].map((o) =>
    el('button', {
      type: 'button',
      className: 'choice',
      dataset: { mode: o.id },
      'aria-pressed': String(flowMode === o.id),
      text: o.label,
      onClick: () => setFlowMode(o.id),
    })
  );
  function setFlowMode(next) {
    flowMode = next;
    for (const b of flowModeButtons) b.setAttribute('aria-pressed', String(b.dataset.mode === flowMode));
    clear(flowSlot);
    if (flowMode === 'meter' || flowMode === 'emitter') {
      const meterFirst = flowMode === 'meter';
      flowSlot.appendChild(meterFirst ? meterPane : emitterPane);
      flowSlot.appendChild(el('details', { className: 'form-stack' },
        el('summary', { text: meterFirst ? 'Tomizgich ma’lumoti (ixtiyoriy)' : 'Nasos suv sarfi (ixtiyoriy)' }),
        meterFirst ? emitterPane : meterPane
      ));
      flowSlot.appendChild(suggestBtn);
    } else if (flowMode === 'bucket') {
      flowSlot.appendChild(bucketPane);
    }
    updateFlowPreviews();
  }
  setFlowMode(flowMode);

  // --- 6. Salinity & Soil test classes & Yield goal ---
  let selectedSalinity = editingField?.salinity ?? null;
  const salinityChoices = el(
    'div',
    { className: 'choice-list' },
    SALINITY_OPTIONS.map((o) =>
      el('label', { className: 'choice-item' },
        el('input', { type: 'radio', name: 'f-salinity', value: o.id, checked: o.value === selectedSalinity, onChange: () => { selectedSalinity = o.value; } }),
        el('span', { className: 'choice-body' }, el('span', { className: 'choice-title', text: o.label }), el('span', { className: 'choice-desc', text: o.desc }))
      )
    )
  );
  const ecwUnknown = el('input', { id: 'f-ecw-unknown', type: 'checkbox', checked: editingField ? editingField.ecw === null || editingField.ecw === undefined : true });
  const ecwInput = el('input', {
    id: 'f-ecw',
    type: 'text',
    inputmode: 'decimal',
    value: editingField?.ecw !== null && editingField?.ecw !== undefined ? formatNum(editingField.ecw, 2) : '',
    placeholder: '1,2',
    disabled: editingField ? editingField.ecw === null || editingField.ecw === undefined : true,
  });
  ecwUnknown.addEventListener('change', () => { ecwInput.disabled = ecwUnknown.checked; if (ecwUnknown.checked) ecwInput.value = ''; });

  let yieldLevel = editingField?.level || 'mid';
  const levelButtons = YIELD_LEVEL_OPTIONS.map((o) =>
    el('button', {
      type: 'button',
      className: 'choice',
      dataset: { lv: o.id },
      'aria-pressed': String(yieldLevel === o.id),
      text: o.label,
      onClick: () => {
        yieldLevel = o.id;
        for (const b of levelButtons) b.setAttribute('aria-pressed', String(b.dataset.lv === yieldLevel));
      },
    })
  );
  const pClassSelect = el(
    'select',
    { id: 'f-pclass' },
    SOIL_TEST_CLASS_OPTIONS.map((o) => el('option', { value: o.value, selected: String(editingField?.pClass ?? '') === o.value, text: o.label }))
  );
  const kClassSelect = el(
    'select',
    { id: 'f-kclass' },
    SOIL_TEST_CLASS_OPTIONS.map((o) => el('option', { value: o.value, selected: String(editingField?.kClass ?? '') === o.value, text: o.label }))
  );

  // Folded sections
  const focus = options.focusSection || null;
  const secBasic = el('details', { className: 'fold', id: 'field-basic', open: !focus || focus === 'field-start' || focus === 'field-place' },
    el('summary', { text: 'Asosiy ma’lumotlar' }),
    el('div', { className: 'fold-body' },
      el('div', { className: 'field-group' }, el('label', { for: 'f-name', text: 'Dala nomi' }), nameInput),
      el('div', { className: 'field-group' }, el('label', { for: 'f-region', text: 'Viloyat' }), regionSelect, gpsBtn, coordNote, coords.node),
      el('div', { className: 'field-group' }, el('label', { for: 'f-crop', text: 'Ekin' }), cropSelect),
      maturity.node,
      el('div', { className: 'field-group' }, startLabel, startInput),
      isEdit && !editingPlan?el('div',{className:'field-group'},el('label',{for:'f-season-mode',text:'Ekish sanasi o‘zgarganda'}),seasonMode,
        el('p',{className:'field-hint',text:'Sanani tuzatishda limit, hosil va buyurtmalar saqlanadi. Yangi mavsum alohida hisob ochadi.'})):null,
      el('div', { className: 'field-group' },
        el('span', { className: 'group-title', text: 'Maydon birligi' }),
        el('div', { className: 'choice-grid' }, btnHa, btnSotix),
        el('label', { for: 'f-area', text: 'Maydon' }),
        el('div', { className: 'input-with-unit' }, areaInput, areaUnitTag)
      ),
      mulchGroup,
      canopyGroup
    )
  );

  const soilConfirmRow = el('label', { className: 'check-row', for: 'f-soil-confirm', hidden: true },
    soilConfirm, el('span', { text: 'Eski xarita nuqtasidagi tuproq turi yangi joyga ham mos.' })
  );
  const secSoil = el('details', { className: 'fold', id: 'field-soil', open: focus === 'field-soil' },
    el('summary', { text: 'Tuproq, tosh va qatlamlar' }),
    el('div', { className: 'fold-body' },
      soilAuto ? el('p', { className: 'pill is-info', text: 'Xaritadan olingan tuproq' }) : null,
      el('div', { className: 'field-group' }, el('label', { for: 'f-soil', text: 'Tuproq turi' }), soilSelect, soilHint, soilConfirmRow),
      el('div', { className: 'field-group' }, el('label', { for: 'f-stone', text: 'Tosh va shag‘al ulushi (ixtiyoriy)' }), el('div', { className: 'input-with-unit' }, stoneInput, el('span', { className: 'unit-tag', text: '%' }))),
      el('div', { className: 'field-group' }, el('label', { for: 'f-profile', text: 'Shag‘algacha bo‘lgan tuproq qalinligi' }), profileSelect),
      el('div', { className: 'field-group' }, el('label', { for: 'f-layer', text: 'Pastki qatlamlar' }), layerSelect)
    )
  );

  const secGmr = el('details', { className: 'fold', id: 'field-gmr', open: focus === 'field-gmr' || focus === 'field-optional' },
    el('summary', { text: 'Gidromodul va sizot suvi' }),
    el('div', { className: 'fold-body' },
      el('div', { className: 'field-group' }, el('label', { for: 'f-gmr', text: 'Gidromodul rayoni (I–IX)' }), gmrSelect, el('p', { className: 'field-hint', text: 'Rasmiy xaritadan bilsangiz tanlang, aks holda ilova o‘zi hisoblaydi.' })),
      el('div', { className: 'field-group' },
        el('label', { for: 'f-gw', text: 'Sizot suvi chuqurligi' }),
        el('div', { className: 'input-with-unit' }, gwInput, el('span', { className: 'unit-tag', text: 'm' })),
        el('label', { className: 'check-row', for: 'f-gw-unknown' }, gwUnknown, el('span', { text: 'Bilmayman' }))
      ),
      el('div', { className: 'field-group' }, el('label', { for: 'f-gw-src', text: 'Chuqurlik manbai' }), gwSourceSelect)
    )
  );

  const secWater = el('details', { className: 'fold', id: 'field-water', open: focus === 'field-water' },
    el('summary', { text: 'Suv manbai va navbatlar' }),
    el('div', { className: 'fold-body' },
      el('div', { className: 'field-group' }, el('span', { className: 'group-title', text: 'Suv manbai' }), el('div', { className: 'choice-grid cols-3' }, wsButtons)),
      el('div', { className: 'field-group' }, el('span', { className: 'group-title', text: 'Navbatlar' }), el('div', { className: 'choice-grid cols-3' }, shiftModeButtons), shiftCountRow, shiftsSlot),
      el('div', { className: 'field-group' }, el('label', { for: 'f-start-hour', text: 'Boshlash soati' }), startHourSelect),
      el('div', { className: 'field-group' },
        el('label', { for: 'f-maxh', text: 'Bir kunda eng ko‘p soat' }),
        el('div', { className: 'input-with-unit' }, maxHInput, el('span', { className: 'unit-tag', text: 'soat' })),
        el('label', { className: 'check-row', for: 'f-maxh-unknown' }, maxHUnknown, el('span', { text: 'Cheklovsiz' }))
      ),
      el('div', { className: 'field-group' },
        el('span', { className: 'group-title', text: 'Suv keladigan kunlar' }),
        el('label', { className: 'check-row', for: 'f-wd-unknown' }, waterDaysUnknown, el('span', { text: 'Har kuni mumkin' })),
        el('div', { className: 'day-grid' }, wdChecks.map((w) => w.label))
      )
    )
  );

  const secFlow = el('details', { className: 'fold', id: 'field-flow', open: focus === 'field-flow' },
    el('summary', { text: 'Nasos, sarf va idish sinovi' }),
    el('div', { className: 'fold-body' },
      el('div', { className: 'choice-grid' }, flowModeButtons),
      flowSlot,
      el('hr', { className: 'divider' }),
      el('div', { className: 'field-group' },
        el('label', { for: 'f-eu', text: 'Tizim tekisligi / samaradorligi (%)' }),
        el('div', { className: 'input-with-unit' }, euOverrideInput, el('span', { className: 'unit-tag', text: '%' })),
        el('label', { className: 'check-row', for: 'f-eu-unknown' }, euOverrideUnknown, el('span', { text: 'Bilmayman (standart 85%)' }))
      )
    )
  );

  const secSalinity = el('details', { className: 'fold', id: 'field-salinity', open: focus === 'field-salinity' },
    el('summary', { text: 'Sho‘rlanish, hosil maqsadi va tuproq tahlili' }),
    el('div', { className: 'fold-body' },
      el('div', { className: 'field-group' }, el('span', { className: 'group-title', text: 'Yer yuzida oq tuz dog‘lari' }), salinityChoices),
      el('div', { className: 'field-group' },
        el('label', { for: 'f-ecw', text: 'Suv sho‘rligi (ECw)' }),
        el('div', { className: 'input-with-unit' }, ecwInput, el('span', { className: 'unit-tag', text: 'dS/m' })),
        el('label', { className: 'check-row', for: 'f-ecw-unknown' }, ecwUnknown, el('span', { text: 'Bilmayman' }))
      ),
      el('hr', { className: 'divider' }),
      el('div', { className: 'field-group' }, el('span', { className: 'group-title', text: 'Hosil maqsadi (o‘g‘it rejasi uchun)' }), el('div', { className: 'choice-grid cols-3' }, levelButtons)),
      el('div', { className: 'field-group' }, el('label', { for: 'f-pclass', text: 'Fosfor tahlili (sinf 1–5)' }), pClassSelect),
      el('div', { className: 'field-group' }, el('label', { for: 'f-kclass', text: 'Kaliy tahlili (sinf 1–5)' }), kClassSelect)
    )
  );

  const errorBox = el('p', { className: 'field-error', hidden: true });
  const deleteSlot = el('div');
  if (isEdit) {
    deleteSlot.appendChild(
      el('button', {
        type: 'button',
        className: 'btn btn-danger btn-block',
        text: 'Bu dalani o‘chirish',
        onClick: () => {
          clear(deleteSlot);
          deleteSlot.appendChild(
            el('div', { className: 'note is-bad' },
              el('p', { text: `«${editingField.name}» dalasi va uning barcha yozuvlari o‘chiriladi.` }),
              el('div', { className: 'btn-row' },
                el('button', {
                  type: 'button',
                  className: 'btn btn-danger',
                  text: 'Ha, o‘chirish',
                  onClick: () => {
                    if (ctx.deleteField(editingField.id)) ctx.keepOpen?.(false);
                  },
                }),
                el('button', { type: 'button', className: 'btn', text: 'Bekor qilish', onClick: () => clear(deleteSlot) })
              )
            )
          );
        },
      })
    );
  }

  const form = el(
    'form',
    {
      className: 'view',
      novalidate: true,
      onSubmit: (ev) => {
        ev.preventDefault();
        errorBox.hidden = true;
        const showErr = (msg, secToOpen = null) => {
          errorBox.textContent = msg;
          errorBox.hidden = false;
          if (secToOpen) secToOpen.open = true;
          errorBox.scrollIntoView({ behavior: 'auto', block: 'center' });
        };

        const name = nameInput.value.trim();
        if (!name) return showErr('Dala nomini kiriting.', secBasic);
        const point = coords.read();
        if (!point) {
          coords.node.open = true;
          return showErr('Kenglik va uzunlik raqamlarini tekshiring.', secBasic);
        }
        const positionMoved = isEdit && (point.lat !== lat || point.lon !== lon);
        const nearest = manualPosition && (!isEdit || positionMoved)
          ? findNearestRegion(point.lat, point.lon, regions) : null;
        const regionId = nearest?.id ?? regionSelect.value;
        const cropId = cropSelect.value;
        const crop = CROPS[cropId];
        if (!crop) return showErr('Ekinni tanlang.', secBasic);
        if (!isStartDate(startInput.value)) return showErr('To‘g‘ri sanani kiriting.', secBasic);
        const areaHa = getAreaHa();
        if (!Number.isFinite(areaHa) || areaHa < 0.0001 || areaHa > 100000) return showErr('Maydonni to‘g‘ri kiriting.', secBasic);
        const soilId = soilSelect.value;
        if (!SOILS[soilId]) return showErr('Tuproq turini tanlang.', secSoil);

        let stonePct = null;
        if (stoneInput.value.trim() !== '') {
          const st = parseDecimal(stoneInput.value);
          if (!Number.isFinite(st) || st < 0 || st > 80) return showErr('Tosh ulushini 0–80% oralig‘ida kiriting.', secSoil);
          stonePct = Math.round(st);
        }

        let canopyPct = null;
        if (crop.perennial && !canopyUnknownCheck.checked) {
          const c = parseDecimal(canopyInput.value);
          if (!Number.isFinite(c) || c < 0 || c > 100) return showErr('Soya foizini 0–100% kiriting.', secBasic);
          canopyPct = c;
        }

        let gwDepthM = null;
        let gwSource = null;
        if (!gwUnknown.checked) {
          const g = parseDecimal(gwInput.value);
          if (!Number.isFinite(g) || g < 0 || g > 100) return showErr('Sizot suvi chuqurligini 0–100 m oralig‘ida kiriting.', secGmr);
          gwDepthM = g;
          gwSource = gwSourceSelect.value || null;
        }

        let shifts = null;
        if (shiftsMode !== 'none') {
          const count = readShiftCount();
          if (count === null) return showErr('Navbatlar sonini 2 tadan 24 tagacha kiriting.', secWater);
          if (shiftsMode === 'equal') {
            shifts = makeShifts(areaHa, count);
          } else {
            shifts = [];
            for (const [index, shift] of customShifts.slice(0, count).entries()) {
              const area = parseDecimal(shift.areaHa);
              if (!(area > 0)) return showErr(`${index + 1}-shift maydonini to‘g‘ri kiriting.`, secWater);
              shifts.push({ id: shift.id, name: shift.name.trim() || `${index + 1}-navbat`, areaHa: area });
            }
          }
          const total = shifts.reduce((sum, shift) => sum + shift.areaHa, 0);
          if (shifts.length !== count || Math.abs(total - areaHa) > areaHa * 0.02) {
            return showErr(`Navbatlar maydonining yig‘indisi dala maydoniga teng bo‘lishi kerak: navbatlar ${formatNum(total, 3)} ga, dala ${formatNum(areaHa, 3)} ga.`, secWater);
          }
        }

        let maxHoursPerDay = null;
        if (!maxHUnknown.checked) {
          const mh = parseDecimal(maxHInput.value);
          if (!Number.isFinite(mh) || mh <= 0 || mh > 24) return showErr('Kunlik soat cheklovini 0–24 oralig‘ida kiriting.', secWater);
          maxHoursPerDay = mh;
        }
        let waterDays = null;
        if (!waterDaysUnknown.checked) {
          const chosen = wdChecks.filter((w) => w.cb.checked).map((w) => w.day).sort();
          if (chosen.length === 0) return showErr('Kamida bitta suv keladigan kunni belgilang.', secWater);
          waterDays = chosen;
        }

        let flowM3h = null;
        let emitter = null;
        let eu = null;
        if (!(flowMode === 'bucket' && !euEditedAfterBucket) && !euOverrideUnknown.checked) {
          const euPct = parseDecimal(euOverrideInput.value);
          if (!Number.isFinite(euPct) || euPct < 50 || euPct > 100) return showErr('Samaradorlikni 50–100% oralig‘ida kiriting.', secFlow);
          eu = euPct / 100;
        }
        if (flowMode === 'meter' || flowMode === 'emitter') {
          const flow = parseDecimal(meterInput.value);
          if ((flowMode === 'meter' || meterInput.value.trim()) && !(flow > 0)) {
            return showErr('Suv sarfini 0 m³/soatdan katta kiriting.', secFlow);
          }
          flowM3h = Number.isFinite(flow) ? flow : null;
          emitter = readEmitter();
          if (!emitter && (flowMode === 'emitter' || [emLph, emRow, emSpacing].some((input) => input.value.trim()))) {
            return showErr('Tomizgich o‘lchamlarini musbat raqamlar bilan kiriting.', secFlow);
          }
        } else if (flowMode === 'bucket') {
          const bk = updateBucketResult();
          if (!bk || !Number.isFinite(bk.rowM) || !Number.isFinite(bk.spM)) {
            return showErr('Idish sinovida o‘lchov va oraliqlarni kiriting.', secFlow);
          }
          if (!euEditedAfterBucket) eu = bk.euClamped;
          emitter = { lph: bk.lph, rowSpacingM: bk.rowM, emitterSpacingM: bk.spM };
        }

        let ecw = null;
        if (!ecwUnknown.checked) {
          const e = parseDecimal(ecwInput.value);
          if (!Number.isFinite(e) || e < 0 || e > 30) return showErr('Suv sho‘rligini 0–30 dS/m oralig‘ida kiriting.', secSalinity);
          ecw = e;
        }

        soilConfirmRow.hidden = !(positionMoved && soilAuto);
        if (!soilConfirmRow.hidden && !soilConfirm.checked) {
          return showErr('Dala joyi o‘zgardi. Eski xarita nuqtasidagi tuproqni tasdiqlang yoki yangi tuproq turini tanlang.', secSoil);
        }

        // stageDays is never stored (computed by ui/model.mjs)
        if (isEdit && positionMoved && editingField.boundary && !window.confirm('Joy o‘zgarsa, eski kontur olib tashlanadi va yo‘ldosh tahlili o‘chadi. Davom etasizmi?')) return;
        const saved = {
          id: isEdit ? editingField.id : makeId('field'),
          name,
          ...point,
          regionId,
          cropId,
          startDate: startInput.value,
          areaHa,
          soilId,
          soilAuto: soilAuto && !positionMoved,
          stonePct,
          profile: profileSelect.value || null,
          layering: layerSelect.value || null,
          gmr: gmrSelect.value || null,
          gwDepthM,
          gwSource,
          waterSource,
          shifts,
          startHour: startHourSelect.value === '' ? null : Number(startHourSelect.value),
          mulch: crop.perennial ? false : Boolean(mulchCheck.checked),
          canopyPct,
          youngOrchard: crop.perennial ? Boolean(youngOrchardCheck.checked) : false,
          maturity: cropId === 'cotton' ? maturity.select.value || null : null,
          ecw,
          salinity: selectedSalinity,
          level: yieldLevel,
          pClass: pClassSelect.value === '' ? null : Number(pClassSelect.value),
          kClass: kClassSelect.value === '' ? null : Number(kClassSelect.value),
          flowM3h,
          emitter,
          eu,
          maxHoursPerDay,
          waterDays,
        };

        if(isEdit && seasonMode.value==='new'){
          if(saved.startDate<=storedField.startDate)return showErr('Yangi mavsum uchun keyinroq sanani tanlang.',secBasic);
          const future = saved.startDate > ctx.today;
          const message = future
            ? 'Joriy mavsum saqlanadi. '+saved.startDate+' dan yangi mavsumni boshlash rejalashtirilsinmi?'
            : 'Joriy hisob arxivlanadi. '+saved.startDate+' dan yangi mavsum ochilsinmi?';
          if(!window.confirm((editingField.pendingSeason ? 'Avvalgi kelgusi reja almashtiriladi. ' : '')+message))return;
        }
        if (ctx.saveField(saved, !isEdit, null,seasonMode.value)) ctx.keepOpen?.(false);
      },
    },
    secBasic,
    secSoil,
    secGmr,
    secWater,
    secFlow,
    secSalinity,
    el('section', { className: 'sec' },
      errorBox,
      el('div', { className: 'btn-stack' },
        el('button', { type: 'submit', className: 'btn btn-primary btn-block', text: isEdit ? 'O‘zgarishlarni saqlash' : 'Dalani saqlash' }),
        el('button', { type: 'button', className: 'btn btn-block', text: 'Bekor qilish', onClick: () => exitForm(isEdit ? 'field' : 'today') }),
        deleteSlot
      )
    )
  );

  wrap.appendChild(form);
  container.appendChild(wrap);

  if (focus === 'field-start') {
    startInput.focus();
  } else if (focus === 'field-place') {
    coords.node.open = true;
    gpsBtn.focus();
  }
}
