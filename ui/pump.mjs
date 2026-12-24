import { clear, el, formatDayLabelUz, formatM3, formatNum, icon, tashkentDateFromIso } from './dom.mjs';
import { isPumpOffConfirmed } from './bridge-client.mjs';
import { hoursText } from '../engine/hydraulics.mjs';

const BLOCK_INFO = {
  auto_off: {
    title: 'Avto rejim o‘chirilgan',
    todo: 'Avtomatik sug‘orish uchun yuqoridagi «Avto sug‘orish» tugmasini yoqing va tasdiqlang.',
  },
  not_commissioned: {
    title: 'Jo‘mraklar sinovdan o‘tmagan',
    todo: 'Har bir navbat uchun «1 daqiqa sinash» tugmasini bosib, suv haqiqatan ham kerakli joyga borishini tekshiring.',
  },
  no_plan: {
    title: 'Sug‘orish rejasi yo‘q',
    todo: 'Dala ma’lumotlari to‘liqligini va suv sarfi kiritilganini tekshiring.',
  },
  not_today: {
    title: 'Rejadagi sug‘orish bugun emas',
    todo: 'Keyingi sug‘orish kunini «Bugun» yoki «Reja» bo‘limida ko‘ring.',
  },
  already_done: {
    title: 'Bu dala bugun allaqachon sug‘orilgan',
    todo: 'Ortiqcha suv bermaslik uchun bugun qayta yoqilmaydi; ertaga yangi reja tuziladi.',
  },
  stale_weather: {
    title: 'Ob-havo 30 soatdan eski',
    todo: 'Internet aloqasini tekshiring va ob-havoni yangilang.',
  },
  daily_cap: {
    title: 'Bugungi suv chegarasi tugagan',
    todo: 'Chegara «Qurilma manzillari va limitlar» bo‘limida qo‘yilgan. Qolgan suv ertangi rejaga o‘tadi.',
  },
  low_confidence: {
    title: 'Hisob ishonchi past',
    todo: 'Tuproq namligini qo‘lda tekshiring va yetishmayotgan ma’lumotlarni «Dala» bo‘limida kiriting.',
  },
  rain_wait: {
    title: 'Yomg‘ir kutilmoqda',
    todo: 'Bugun kutamiz. Yomg‘ir yog‘masa, ertaga yangi reja tuziladi.',
  },
  freezing: {
    title: 'Sug‘orish vaqtida havo muzlaydi',
    todo: 'Filtr va quvurdagi suv muzlab yorilmasligi uchun avtomatik yoqilmaydi. Suv kerak bo‘lsa, kunduzi havo 0 °C dan iliq paytda qo‘lda yoqing.',
  },
  clock_wrong: {
    title: 'Nasos qutisining soati noto‘g‘ri',
    todo: 'Avtomat noto‘g‘ri vaqtda suv bermasligi uchun kutyapti. Qutini internetga ulang: soat o‘zi to‘g‘rilanadi.',
  },
  no_flow: {
    title: 'Tizim suv sarfi noma’lum',
    todo: '«Dala» bo‘limida soatlik suv sarfini (hisoblagich yoki idish sinovi bilan) kiriting.',
  },
  fault: {
    title: 'Tizimda xatolik bor',
    todo: 'Yuqoridagi xato sababini bartaraf etib, «Tekshirdim — xatoni tozalash» tugmasini bosing.',
  },
  busy: {
    title: 'Nasos hozir band',
    todo: 'Joriy sug‘orish yoki sinov tugashini kuting, kerak bo‘lsa «To‘xtatish» ni bosing.',
  },
  just_tested: {
    title: 'Hozirgina jo‘mrak sinaldi',
    todo: 'Usta xavfsiz uzoqlashishi uchun sinovdan keyin 10 daqiqa avtomatik yoqilmaydi. Hech narsa qilish shart emas.',
  },
  device_offline: {
    title: 'Rele qurilmasi javob bermayapti',
    todo: 'Rele elektr manbai va mahalliy Wi-Fi tarmog‘ini tekshiring.',
  },
  missed_window: {
    title: 'Boshlash vaqti o‘tib ketgan (3 soatdan ko‘p)',
    todo: 'Xavfsizlik uchun kechikib avtomatik yoqilmaydi. Kerak bo‘lsa qo‘lda yoqing yoki ertaga yangi reja kuting.',
  },
};

const FAULT_INFO = {
  burst: {
    title: 'Quvur yorilgan bo‘lishi mumkin',
    todo: 'Suv oqimi kutilganidan ancha katta bo‘ldi. Nasosni qo‘lda o‘chiring, quvur va ulanishlarni ko‘zdan kechiring, so‘ng xatoni tozalang.',
  },
  low_flow: {
    title: 'Suv kelmayapti yoki oqim juda past',
    todo: 'Manbadagi suvni, filtr tiqilmaganini va jo‘mraklar ochiqligini tekshiring. Nosozlik tuzatilgach xatoni tozalang.',
  },
  flow_sensor: {
    title: 'Suv o‘lchagich javobi noto‘g‘ri',
    todo: 'Suv o‘lchagich simi va tozaligini elektrik bilan tekshiring.',
  },
  device_offline: {
    title: 'Rele bilan aloqa uzildi',
    todo: 'Rele elektr ta’minoti va Wi-Fi signalini tekshiring. Nasos joyida o‘chirilganiga ishonch hosil qiling.',
  },
  relay_on: {
    title: 'Rele ilovadan tashqari yoqilgan',
    todo: 'Kimdir uni qo‘lda yoki boshqa ilovadan yoqqan bo‘lishi mumkin. Quti hammasini o‘chirdi: nasosni joyida tekshiring, so‘ng xatoni tozalang.',
  },
  relay_setup: {
    title: 'Rele sozlamasi tasdiqlanmadi',
    todo: 'Elektr qaytganda rele o‘chiq turishi kerak, aks holda nasos o‘zi yonib ketadi. Elektrik rele sozlamasini tekshirsin, so‘ng xatoni tozalab, sinovni qaytaring.',
  },
  clock_jump: {
    title: 'Nasos qutisining soati keskin o‘zgardi',
    todo: 'Xavfsizlik uchun sug‘orish to‘xtatildi. Qutining vaqtini tekshiring va kerak bo‘lsa nasosni qo‘lda o‘chiring.',
  },
  restart: {
    title: 'Elektr yoki dastur uzilib qayta ishga tushdi',
    todo: 'Nasos va jo‘mraklar o‘chirilganini ko‘z bilan tekshiring, so‘ng xatoni tozalang.',
  },
  state_corrupt: {
    title: 'Quti sozlamalari buzilgan',
    todo: 'Nasosni joyida o‘chiring va rele manzillarini qaytadan sozlang.',
  },
  storage: {
    title: 'Sug‘orish yozuvini saqlab bo‘lmadi',
    todo: 'Nasos qutisi xotirasi to‘lgan bo‘lishi mumkin. Mutaxassisga murojaat qiling.',
  },
  unconfigured: {
    title: 'Nasos yoki jo‘mrak relesi sozlanmagan',
    todo: 'Pastdagi «Qurilma manzillari va limitlar» bo‘limida manzillarni kiriting.',
  },
  internal: {
    title: 'Quti dasturida xato yuz berdi',
    todo: 'Nasosni joyida tekshiring va o‘chirilganiga ishonch hosil qiling.',
  },
};

const DRIVER_LABELS = {
  sim: 'Sinov rejimi (virtual rele)',
  shelly: 'Shelly rele (mahalliy tarmoq)',
  tasmota: 'Tasmota rele (mahalliy tarmoq)',
};

const SIM_STRIP_TEXT_UZ = 'Sinov rejimi: haqiqiy nasos yoqilmaydi';
const OLD_BRIDGE_MSG_UZ = 'Nasos qutisi eskirgan — saqlash uchun qutini yangilang.';
const UNCONNECTED_FIELD_MSG_UZ = 'Bu dala nasosga ulanmagan';
const WAITING_TEXT_UZ = 'Bu dala navbatda turibdi. Nasos bo‘shashi bilan avtomat unga suv beradi.';
const SILENT_TEXT_UZ = 'Rele javob bermayapti, quti qayta urinyapti.';
const STARTING_TEXT_UZ = 'Jo‘mrak ochilyapti, keyin nasos yonadi (taxminan yarim daqiqa)';
const STOP_CONFIRMED_TEXT_UZ = 'Nasos to‘xtatildi (quti tasdiqladi). Avto sug‘orish ham o‘chdi: kerak bo‘lsa, qayta yoqing.';
const STOP_WAIT_TEXT_UZ = 'To‘xtatilmoqda. Nasos o‘chganini tekshiryapmiz…';
const VALVE_CLOSING_TEXT_UZ = 'Nasos o‘chdi. Jo‘mrak yopilmoqda…';
// The valve closes 20 s after the pump: do not keep the farmer in doubt about the pump for that long.
const stoppingText = (status) => (isPumpOffConfirmed(status) ? VALVE_CLOSING_TEXT_UZ : STOP_WAIT_TEXT_UZ);
const STOP_UNCONFIRMED_TEXT_UZ = 'Nasos o‘chgani tasdiqlanmadi. Nasosni qo‘lda o‘chiring!';
const CONNECTION_NOTE_UZ = 'Telefon aloqasi uzilsa ham nasos ishlashda davom etadi. Quti bilan rele aloqasi uzilsa, nasos 10 daqiqada, jo‘mrak 12 daqiqada o‘zi o‘chadi.';
const STOP_OFFLINE_TEXT_UZ = 'Aloqa yo‘q. Nasosni qo‘lda o‘chiring!';

// Module-level UI state so polling re-renders never wipe an active stop alert
// or an open confirmation prompt.
const uiState = {
  stopPhase: 'idle', // 'idle' | 'sending' | 'confirmed' | 'failed'
  stopText: '',
  stopAttempted: false,
  confirmAutoOn: false,
  manualShiftId: null,
  manualMinutes: '60',
  manualError: '',
  pairCodeDraft: '',
  pairBusy: false,
  pairError: '',
  actionMsg: '',
  actionKind: 'info',
  actionIsStarting: false,
  deviceMsg: '',
  deviceKind: 'info',
  confirmUnpair: false,
  deviceDraft: null,
  deviceDraftFieldId: null,
  deviceDraftSig: '',
  deviceDraftDirty: false,
  deviceSetupOpen: false,
  scrollToDeviceSetup: false,
};

function formatClockUz(iso) {
  if (!iso) return '—';
  const s = String(iso);
  // Local 'YYYY-MM-DDTHH:MM' strings (e.g. from shiftSchedule) have no timezone suffix.
  const localMatch = /^\d{4}-\d{2}-\d{2}T(\d{2}:\d{2})(?::\d{2})?$/.exec(s);
  if (localMatch) return localMatch[1];
  const ts = Date.parse(s);
  if (!Number.isFinite(ts)) return s;
  const shifted = new Date(ts + 5 * 3600 * 1000);
  const hh = String(shifted.getUTCHours()).padStart(2, '0');
  const mm = String(shifted.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function formatDateTimeUz(iso) {
  if (!iso) return '—';
  const d = tashkentDateFromIso(iso);
  const t = formatClockUz(iso);
  return d ? `${d} ${t}` : t;
}

function getMinutesLeft(running) {
  if (!running || !running.endsAt) return null;
  const endMs = Date.parse(running.endsAt);
  if (!Number.isFinite(endMs)) return null;
  return Math.max(0, Math.ceil((endMs - Date.now()) / 60000));
}

function isValidId(id) {
  return typeof id === 'string' && id.length > 0 && !id.includes('/');
}

function valveKey(fieldId, shiftId) {
  if (!isValidId(fieldId) || !isValidId(shiftId)) return null;
  return `${fieldId}/${shiftId}`;
}

function parseValveKey(key) {
  const s = String(key ?? '');
  const idx = s.indexOf('/');
  if (idx <= 0 || idx === s.length - 1) {
    return { fieldId: null, shiftId: s };
  }
  return { fieldId: s.slice(0, idx), shiftId: s.slice(idx + 1) };
}

function getFieldById(ctx, fieldId) {
  if (!fieldId) return null;
  if (Array.isArray(ctx?.fields)) {
    const found = ctx.fields.find((f) => f && f.id === fieldId);
    if (found) return found;
  }
  if (ctx?.activeField && ctx.activeField.id === fieldId) {
    return ctx.activeField;
  }
  return null;
}

function getFieldName(ctx, fieldId) {
  const field = getFieldById(ctx, fieldId);
  if (field && field.name) return field.name;
  return fieldId ? String(fieldId) : 'Noma’lum dala';
}

function getShiftListForField(field) {
  if (field && Array.isArray(field.shifts) && field.shifts.length > 0) {
    return field.shifts.map((s) => ({
      id: s.id,
      name: s.name || s.id,
      areaHa: s.areaHa ?? null,
    }));
  }
  return [{ id: 'all', name: 'Butun dala', areaHa: field?.areaHa ?? null }];
}

function getShiftList(ctx) {
  return getShiftListForField(ctx?.activeField);
}

function shiftNameFor(shifts, shiftId) {
  if (!shiftId) return 'Navbat';
  const match = Array.isArray(shifts) ? shifts.find((s) => s.id === shiftId) : null;
  if (match) return match.name;
  return shiftId === 'all' ? 'Butun dala' : String(shiftId);
}

function shiftNameForField(ctx, fieldId, shiftId) {
  if (!shiftId) return 'Navbat';
  const field = getFieldById(ctx, fieldId);
  if (field) {
    return shiftNameFor(getShiftListForField(field), shiftId);
  }
  return shiftId === 'all' ? 'Butun dala' : String(shiftId);
}

function relayOwnerLabel(ctx, ownerKey) {
  if (ownerKey === 'pump') return 'Nasos';
  const { fieldId, shiftId } = parseValveKey(ownerKey);
  if (fieldId) {
    return `${getFieldName(ctx, fieldId)} — ${shiftNameForField(ctx, fieldId, shiftId)}`;
  }
  return shiftId === 'all' ? 'Butun dala' : shiftId;
}

function isCommissioned(status, fieldId, shiftId) {
  const key = valveKey(fieldId, shiftId);
  if (!key) return false;
  return status?.commissioned?.[key] === true;
}

function getDeviceSnapshot(status) {
  if (status && status.devices && typeof status.devices === 'object' && !Array.isArray(status.devices)) {
    return status.devices;
  }
  return null;
}

function getFieldStatus(status, fieldId) {
  if (!status || !fieldId) return null;
  if (
    status.fields &&
    typeof status.fields === 'object' &&
    Object.prototype.hasOwnProperty.call(status.fields, fieldId)
  ) {
    return status.fields[fieldId] || null;
  }
  return null;
}

function relayId(host, channel) {
  return `${String(host).trim()}:${Number(channel)}`;
}

function pickFreeSimChannel(usedSet, start = 1) {
  for (let ch = start; ch <= 32; ch++) {
    if (!usedSet.has(`127.0.0.1:${ch}`)) {
      return ch;
    }
  }
  return start;
}

function isRipeningStop(rec) {
  if (!rec) return false;
  if (rec.status === 'ripening_stop') return true;
  return Array.isArray(rec.reasons) && rec.reasons.some((r) => r && r.code === 'ripening_stop');
}

function isPumpBusy(status) {
  const phase = status?.phase;
  return Boolean(status?.running) || phase === 'starting' || phase === 'running' || phase === 'stopping';
}

function syncStopUiState(pump) {
  if (!pump) return;
  const status = pump.status;
  if (pump.stopVerifying) {
    uiState.stopPhase = 'sending';
    uiState.stopText = STOP_WAIT_TEXT_UZ;
    uiState.stopAttempted = true;
  } else if (pump.lastStopFailed) {
    uiState.stopPhase = 'failed';
    uiState.stopText = pump.stopError?.textUz || uiState.stopText || STOP_OFFLINE_TEXT_UZ;
    uiState.stopAttempted = true;
  } else if (isPumpOffConfirmed(status) && (uiState.stopPhase === 'sending' || uiState.stopPhase === 'failed' || uiState.stopAttempted)) {
    uiState.stopPhase = 'confirmed';
    uiState.stopText = STOP_CONFIRMED_TEXT_UZ;
    uiState.stopAttempted = false;
  } else if (uiState.stopPhase === 'confirmed' && !isPumpOffConfirmed(status)) {
    uiState.stopPhase = 'idle';
    uiState.stopText = '';
  }
  if (
    uiState.actionIsStarting &&
    (status?.phase === 'running' || status?.fault || (status?.phase === 'idle' && status?.pumpOff === true))
  ) {
    uiState.actionMsg = '';
    uiState.actionIsStarting = false;
  }
}

export function shouldShowRunningBar(pump) {
  if (!pump) return false;
  syncStopUiState(pump);
  const status = pump.status;
  const phase = status?.phase;
  if (phase === 'starting' || phase === 'running' || phase === 'stopping') return true;
  if (status?.running || pump.mayBeRunning) return true;
  if (pump.stopVerifying || pump.lastStopFailed) return true;
  if (uiState.stopPhase === 'sending' || uiState.stopPhase === 'failed') return true;
  if (uiState.stopAttempted && status?.pumpOff !== true) return true;
  return false;
}

function maybeRunning(pump) {
  if (!pump) return false;
  if (shouldShowRunningBar(pump)) return true;
  if (pump.state === 'offline' && pump.hasCode) return true;
  if (pump.status && pump.status.fault) return true;
  return false;
}

async function handleEmergencyStop(pump, redraw, notify = null) {
  uiState.stopAttempted = true;
  uiState.stopPhase = 'sending';
  uiState.stopText = STOP_WAIT_TEXT_UZ;
  uiState.actionMsg = '';
  uiState.actionIsStarting = false;
  redraw();

  const res = await pump.stop();
  if (res && res.superseded) {
    redraw();
    return;
  }
  if (res?.ok && isPumpOffConfirmed(pump.status)) {
    uiState.stopAttempted = false;
    uiState.stopPhase = 'confirmed';
    uiState.stopText = STOP_CONFIRMED_TEXT_UZ;
    uiState.confirmAutoOn = false;
    notify?.(STOP_CONFIRMED_TEXT_UZ, 'ok');
  } else {
    uiState.stopPhase = res?.ok ? 'idle' : 'failed';
    uiState.stopAttempted = !res?.ok;
    uiState.stopText = res?.ok ? '' : (res?.error?.textUz || STOP_OFFLINE_TEXT_UZ);
  }
  redraw();
}

function renderStopFeedback() {
  if (uiState.stopPhase === 'idle' || !uiState.stopText) return null;
  const cls =
    uiState.stopPhase === 'confirmed'
      ? 'note is-ok'
      : uiState.stopPhase === 'sending'
        ? 'note is-warn'
        : 'note is-bad';
  return el('div', {
    className: cls,
    role: 'alert',
    text: uiState.stopText,
  });
}

function renderSimulatorBanner(status) {
  if (!status || status.driver !== 'sim') return null;
  return el('div', {
    className: 'cp-sim-banner',
    role: 'status',
    text: SIM_STRIP_TEXT_UZ,
  });
}

function renderElectricianWarning() {
  return el('div', {
    className: 'cp-electric-warn',
    role: 'note',
    text: 'Diqqat: elektr simlarini ulash faqat malakali elektrik ishidir. Nasos uchun issiqlik himoyali kontaktor va qo‘lda o‘chirish tugmasi (rubilnik) bo‘lishi shart.',
  });
}

/**
 * Persistent red running bar locked above the bottom navigation across all tabs.
 * @param {HTMLElement} container
 * @param {object} ctx
 */
export function renderRunningBar(container, ctx) {
  clear(container);
  const pump = ctx?.pump;
  if (!shouldShowRunningBar(pump)) {
    container.hidden = true;
    return;
  }
  container.hidden = false;
  container.className = 'running-bar cp-running-bar';

  const status = pump.status;
  const phase = status?.phase;
  const running = status?.running;
  const runFieldId = running?.fieldId ?? null;
  const activeFieldId = ctx?.activeField?.id ?? null;
  const isOtherField = Boolean(runFieldId && activeFieldId && runFieldId !== activeFieldId);
  const runFieldLabel = runFieldId ? getFieldName(ctx, runFieldId) : null;
  const shiftLabel = running?.shiftId ? shiftNameForField(ctx, runFieldId, running.shiftId) : null;
  const targetLabel =
    runFieldLabel && shiftLabel
      ? isOtherField
        ? `${runFieldLabel} — ${shiftLabel}`
        : shiftLabel
      : runFieldLabel || shiftLabel || 'Nasos';
  const minLeft = getMinutesLeft(running);
  const timeText = minLeft !== null
    ? `${minLeft} daqiqa qoldi`
    : running || phase === 'running' ? 'Ishlamoqda' : 'Nasos o‘chgani tasdiqlanmadi.';

  let titleText = targetLabel;
  let subText = running?.silentSince ? `Rele javob bermayapti. Oxirgi javob: ${formatClockUz(running.silentSince)}.` : isOtherField ? `Boshqa dala · ${timeText}` : timeText;

  if (pump.stopVerifying || uiState.stopPhase === 'sending') {
    titleText = isOtherField && runFieldLabel ? `${runFieldLabel} — to‘xtatilmoqda` : shiftLabel || 'To‘xtatilmoqda';
    subText = stoppingText(status);
  } else if (pump.lastStopFailed || uiState.stopPhase === 'failed') {
    titleText = isOtherField && runFieldLabel ? `${runFieldLabel} — to‘xtatish tasdiqlanmadi` : shiftLabel || 'To‘xtatish tasdiqlanmadi';
    subText = pump.stopError?.textUz || uiState.stopText || STOP_OFFLINE_TEXT_UZ;
  } else if (phase === 'stopping') {
    titleText = isOtherField && runFieldLabel ? `${runFieldLabel} — to‘xtatilmoqda` : shiftLabel || 'To‘xtatilmoqda';
    subText = stoppingText(status);
  } else if (phase === 'starting') {
    titleText = isOtherField && runFieldLabel ? `${runFieldLabel} — boshlanmoqda` : shiftLabel || 'Boshlanmoqda';
    subText = STARTING_TEXT_UZ;
  } else if (uiState.stopAttempted && status?.pumpOff !== true) {
    titleText = isOtherField && runFieldLabel ? `${runFieldLabel} — to‘xtatilmoqda` : shiftLabel || 'To‘xtatilmoqda';
    subText = uiState.stopText || STOP_UNCONFIRMED_TEXT_UZ;
  }

  const stopBtn = el('button', {
    type: 'button',
    className: 'cp-running-stop',
    text: 'To‘xtatish',
    'aria-label': 'Nasosni darhol to‘xtatish',
    onClick: () => {
      handleEmergencyStop(pump, ctx?.redrawPump ?? (() => renderRunningBar(container, ctx)), ctx?.showBanner);
    },
  });

  if (status?.driver === 'sim') {
    container.appendChild(
      el('div', {
        className: 'cp-running-sim',
        role: 'status',
        text: SIM_STRIP_TEXT_UZ,
      })
    );
  }

  container.appendChild(
    el(
      'div',
      { className: 'cp-running-inner' },
      el(
        'div',
        { className: 'cp-running-info' },
        el('div', { className: 'cp-running-title' }, icon('stop'), el('span', { text: titleText })),
        el('div', { className: 'cp-running-sub', text: subText })
      ),
      stopBtn
    )
  );
}

/** Blocks that need nothing from the farmer, or that the decision on Bugun already explains. */
const QUIET_BLOCKS = new Set(['auto_off', 'not_today', 'no_plan', 'already_done', 'busy', 'just_tested', 'rain_wait']);

function boxNote({ pump, activeField, isDemo, today }) {
  if (isDemo || !pump) return null;
  if (pump.state === 'offline') {
    return { tone: 'is-warn', text: 'Nasos qutisi bilan aloqa yo‘q. Avto sug‘orish holatini bilib bo‘lmadi.' };
  }
  const status = pump.state === 'paired' ? pump.status : null;
  if (!status) return null;
  if (status.fault) {
    const title = FAULT_INFO[status.fault.code]?.title ?? status.fault.textUz ?? 'nosozlik';
    return { tone: 'is-bad', text: `Nasosda xatolik: ${title}. Avto sug‘orish to‘xtagan.` };
  }
  if (status.resumeAt) return { tone: 'is-warn', text: resumeText(status) };
  const own = status.auto ? getFieldStatus(status, activeField?.id) : null;
  if (!own || status.running?.fieldId === activeField.id || pump.stopVerifying || pump.lastStopFailed) return null;
  const block = own.blocks?.find((code) => !QUIET_BLOCKS.has(code));
  if (block) {
    return { tone: 'is-warn', text: `Avtomat hozir suv bera olmaydi: ${BLOCK_INFO[block]?.title ?? 'cheklov bor'}.` };
  }
  if (own.waiting) return { tone: 'is-ok', text: WAITING_TEXT_UZ };
  if (shouldShowRunningBar(pump) || own.blocks?.includes('rain_wait')
    || (own.blocks?.includes('already_done') && own.next?.date === today)) return null;
  return own.next?.start
    ? { tone: 'is-ok', text: `Avtomat yoqilgan: ${formatDayLabelUz(own.next.date, today)}, ${formatClockUz(own.next.start)} da suvni o‘zi boshlaydi.` }
    : null;
}

/** One line on Bugun about the pump box: the farmer who relies on it must see there that it cannot water. */
export function renderBoxNote(container, ctx) {
  clear(container);
  const note = boxNote(ctx);
  if (!note) return;
  container.appendChild(el('div', { className: `note ${note.tone}`, role: 'status' },
    el('p', { text: note.text }),
    note.tone === 'is-ok' ? null : el('button', {
      type: 'button', className: 'btn btn-block', text: 'Nasos bo‘limini ochish', onClick: () => ctx.navigate('pump'),
    })));
}

function resumeText(status) {
  // Past its time the box is still waiting for every relay, or for the internet to confirm its clock.
  return Date.parse(status.resumeAt) > (Date.parse(status.now) || Date.now())
    ? `Elektr yoki aloqa uzilgan edi. Avto sug‘orish ${formatClockUz(status.resumeAt)} da o‘zi davom etadi.`
    : 'Elektr yoki aloqa uzilgan edi. Quti relelar va soatni tekshiryapti, keyin avto sug‘orish o‘zi davom etadi.';
}

function renderAbsent(ctx, redraw) {
  if (ctx?.pump?.state === 'unknown') {
    return [el('section', { className: 'sec sec-decision tone-accent' }, el('h1', { text: 'Nasos qutisi qidirilmoqda…' }))];
  }
  return [
    el(
      'section',
      { className: 'sec sec-decision tone-warn' },
      el('div', { className: 'cp-item-head' },
        el('h1', { text: 'Nasos qutisi topilmadi' }),
        el('span', { className: 'pill is-muted', text: 'Ulanmagan' })
      ),
      el('p', {
        className: 'sec-lead',
        text: 'Nasosni telefondan boshqarish uchun uning yonida kichik nasos qutisi bo‘lishi kerak.',
      }),
      el(
        'ol',
        { className: 'cp-steps' },
        el('li', { text: 'Nasos qutisi: nasos yonida doim yoqilgan kichik kompyuter.' }),
        el('li', { text: 'Rele: nasos va jo‘mraklarni yoqib-o‘chiradigan qurilma.' }),
        el('li', { text: 'Malakali elektrik: hammasini xavfsiz ulab beradi.' })
      ),
      el('p', {
        className: 'field-hint',
        text: 'Quti o‘rnatilgach, telefonni o‘sha Wi-Fi ga ulang va usta bergan manzilni brauzerda oching.',
      })
    ),
    el('section', { className: 'sec' },
      renderElectricianWarning(),
      el('details', { className: 'fold' },
        el('summary', { text: 'Usta uchun' }),
        el('div', { className: 'fold-body' },
          el('p', { className: 'row-sub', text: 'Kompyuter: Raspberry Pi yoki eski noutbuk, Node.js 20 yoki yangiroq. Rele: Shelly yoki Tasmota.' }),
          el('p', { className: 'row-sub', text: 'Quti manzili namunasi: http://192.168.1.20:8155. O‘rnatish tartibi bridge/README.md faylida.' })
        )
      ),
      el('button', {
        type: 'button',
        className: 'btn btn-secondary btn-block',
        text: 'Qayta tekshirish',
        onClick: async () => {
          await ctx.pump.refresh();
          redraw();
        },
      })
    ),
    el('p', {
      className: 'cp-safety-footer',
      text: CONNECTION_NOTE_UZ,
    }),
  ];
}

function renderUnpaired(ctx, redraw) {
  const pump = ctx.pump;
  const codeInput = el('input', {
    id: 'pump-pair-code',
    type: 'text',
    inputmode: 'numeric',
    autocomplete: 'off',
    maxlength: 12,
    className: 'cp-code-input',
    placeholder: '12345678',
    value: uiState.pairCodeDraft,
    onInput: (ev) => {
      uiState.pairCodeDraft = ev.target.value;
      ctx.keepOpen?.(true);
    },
    onFocus: () => ctx.keepOpen?.(true),
  });

  const errorText = uiState.pairError || pump.error?.textUz || '';
  const form = el(
    'form',
    {
      className: 'cp-stack',
      novalidate: true,
      onSubmit: async (ev) => {
        ev.preventDefault();
        uiState.pairBusy = true;
        uiState.pairError = '';
        redraw();
        const res = await pump.pair(codeInput.value);
        uiState.pairBusy = false;
        if (res && res.ok) {
          uiState.pairCodeDraft = '';
          uiState.pairError = '';
          ctx.keepOpen?.(false);
          ctx.showBanner?.('Nasos qutisi ulandi.', 'ok');
        } else {
          uiState.pairError = res?.error?.textUz || 'Ulashda xato yuz berdi.';
        }
        redraw();
      },
    },
    el(
      'div',
      { className: 'form-group' },
      el('label', { for: 'pump-pair-code', text: 'Nasos qutisidagi 8 xonali kod' }),
      codeInput,
      el('p', {
        className: 'field-hint',
        text: 'Kod nasos qutisining kompyuterida turadi: uni qutini o‘rnatgan ustadan so‘rang. 5 marta xato kiritilsa, 10 daqiqa kutish kerak bo‘ladi.',
      })
    ),
    errorText
      ? el('div', { className: 'note is-bad', role: 'alert', text: errorText })
      : null,
    el('button', {
      type: 'submit',
      className: 'btn btn-primary btn-block',
      disabled: uiState.pairBusy,
      text: uiState.pairBusy ? 'Ulanmoqda...' : 'Ulash',
    })
  );

  return [
    renderStopFeedback(),
    el(
      'section',
      { className: 'sec sec-decision tone-accent' },
      el('div', { className: 'cp-item-head' },
        el('h1', { text: 'Nasos qutisini ulash' }),
        el('span', { className: 'pill is-warn', text: 'Ulanmagan' })
      ),
      el('p', {
        className: 'sec-lead',
        text: 'Bu telefon nasos qutisini boshqarishi uchun uni 8 xonali kod bilan tasdiqlang.',
      })
    ),
    el('section', { className: 'sec' }, form, renderElectricianWarning()),
    el('p', {
      className: 'cp-safety-footer',
      text: CONNECTION_NOTE_UZ,
    }),
  ];
}

function renderFaultBanner(fault, pump, redraw) {
  if (!fault) return null;
  const info = FAULT_INFO[fault.code] || null;
  const title = info ? info.title : fault.textUz || 'Nasosda xatolik';
  const todo = info
    ? info.todo
    : 'Nasos va jo‘mraklarni joyida tekshiring. Xavf yo‘qligiga ishonch hosil qilgach, xatoni tozalang.';

  return el(
    'section',
    { className: 'cp-fault-banner', role: 'alert' },
    el('div', { className: 'cp-fault-title', text: title }),
    el('p', { text: todo }),
    fault.at
      ? el('p', { className: 'cp-log-time', text: `Vaqt: ${formatDateTimeUz(fault.at)}` })
      : null,
    el('button', {
      type: 'button',
      className: 'btn btn-danger btn-block',
      text: 'Tekshirdim — xatoni tozalash',
      onClick: async () => {
        const res = await pump.clearFault();
        if (res && res.ok) {
          uiState.actionMsg = 'Xato tozalandi.';
          uiState.actionKind = 'ok';
        } else {
          uiState.actionMsg = res?.error?.textUz || 'Xatoni tozalab bo‘lmadi.';
          uiState.actionKind = 'bad';
        }
        redraw();
      },
    })
  );
}

function renderPhaseCard(phase, status, pump, redraw) {
  const isStarting = phase === 'starting';
  return el(
    'section',
    { className: 'sec pump-active-card', 'aria-live': 'polite' },
    el('div', { className: 'cp-item-head' },
      el('h2', {
        className: 'sec-title',
        text: isStarting ? 'Nasos ishga tushmoqda' : 'Nasos to‘xtatilmoqda',
      }),
      el('span', {
        className: 'pill is-warn',
        text: isStarting ? 'Boshlanmoqda' : 'To‘xtatilmoqda',
      })
    ),
    el('p', {
      className: 'sec-lead',
      text: isStarting ? STARTING_TEXT_UZ : stoppingText(status),
    }),
    el('button', {
      type: 'button',
      className: 'cp-stop-btn',
      text: 'To‘xtatish',
      onClick: () => handleEmergencyStop(pump, redraw),
    }),
    status?.driver === 'sim'
      ? el('p', { className: 'field-hint', text: 'Sinov rejimida haqiqiy nasos yoqilmagan.' })
      : null
  );
}

function renderRunningCard(running, status, ctx, pump, redraw) {
  const phase = status?.phase;
  const runFieldId = running?.fieldId ?? null;
  const activeFieldId = ctx?.activeField?.id ?? null;
  const isOtherField = Boolean(runFieldId && activeFieldId && runFieldId !== activeFieldId);
  const runFieldLabel = runFieldId ? getFieldName(ctx, runFieldId) : null;
  const shiftLabel = shiftNameForField(ctx, runFieldId, running.shiftId);
  const headingLabel = isOtherField && runFieldLabel ? `${runFieldLabel} — ${shiftLabel}` : shiftLabel;
  const minLeft = getMinutesLeft(running);
  const delivered = Number.isFinite(running.deliveredM3) ? formatM3(running.deliveredM3) : null;
  const sourceLabel =
    running.source === 'test'
      ? '1 daqiqalik sinov'
      : running.source === 'auto'
        ? 'Avtomatik sug‘orish'
        : 'Qo‘lda yoqilgan';

  const times = [
    running.startedAt ? `Boshlangan: ${formatClockUz(running.startedAt)}` : null,
    running.endsAt ? `Tugashi: ${formatClockUz(running.endsAt)}` : null,
  ].filter(Boolean);

  const statusNote =
    phase === 'starting'
      ? el('div', { className: 'note is-warn', role: 'status', text: STARTING_TEXT_UZ })
      : phase === 'stopping'
        ? el('div', { className: 'note is-warn', role: 'status', text: stoppingText(status) })
        : running.silentSince
          ? el('div', {
              className: 'note is-warn',
              role: 'status',
              text: `${SILENT_TEXT_UZ} Oxirgi javob: ${formatClockUz(running.silentSince)}. Aloqa tiklanmasa, rele nasosni ko‘pi bilan 10 daqiqada o‘zi o‘chiradi.`,
            })
          : null;

  const otherFieldNote = isOtherField
    ? el('div', {
        className: 'note is-info',
        role: 'status',
        text: `Nasos boshqa dala uchun ishlamoqda: ${runFieldLabel}.`,
      })
    : null;
  const [heading, pill] = phase === 'starting' ? ['Nasos ishga tushmoqda', 'Boshlanmoqda']
    : phase === 'stopping' ? ['Nasos to‘xtatilmoqda', 'To‘xtatilmoqda']
      : running.silentSince ? ['Nasos holati noma’lum', 'Aloqa yo‘q']
        : ['Nasos ishlayapti', 'Ishlamoqda'];

  return el(
    'section',
    { className: 'sec pump-active-card', 'aria-live': 'polite' },
    el('div', { className: 'cp-item-head' },
      el('h2', {
        className: 'sec-title',
        text: heading,
      }),
      el('span', { className: `pill ${pill === 'Ishlamoqda' ? 'is-bad' : 'is-warn'}`, text: pill })
    ),
    otherFieldNote,
    statusNote,
    el('p', { className: 'big', text: headingLabel }),
    el('div', { className: 'kv' },
      el('div', { className: 'kv-item' },
        el('span', { className: 'kv-num', text: minLeft !== null ? `${minLeft} daq` : '—' }),
        el('span', { className: 'kv-label', text: 'Qolgan vaqt' })
      ),
      el('div', { className: 'kv-item' },
        el('span', { className: 'kv-num', text: delivered || '—' }),
        el('span', { className: 'kv-label', text: 'Berilgan suv' })
      )
    ),
    el('p', {
      className: 'field-hint',
      text: [sourceLabel, times.join(' · ')].filter(Boolean).join('. ') + '.',
    }),
    delivered ? null : el('p', { className: 'field-hint', text: 'Suv sarfi kiritilmagani uchun berilgan suv hisoblanmaydi.' }),
    el('button', {
      type: 'button',
      className: 'cp-stop-btn',
      text: 'To‘xtatish',
      onClick: () => handleEmergencyStop(pump, redraw),
    }),
    status?.driver === 'sim'
      ? el('p', { className: 'field-hint', text: SIM_STRIP_TEXT_UZ })
      : null
  );
}

function renderFieldErrorBanner(fieldError) {
  if (!fieldError) return null;
  const text =
    typeof fieldError === 'string'
      ? fieldError
      : fieldError.textUz || fieldError.message || 'Bu dala hisobida xato yuz berdi.';
  return el('div', {
    className: 'note is-bad',
    role: 'alert',
    text,
  });
}

function renderUnconnectedCard(onOpenSetup) {
  return el(
    'section',
    { className: 'sec card' },
    el('div', { className: 'cp-item-head' },
      el('h2', { className: 'sec-title', text: UNCONNECTED_FIELD_MSG_UZ }),
      el('span', { className: 'pill is-muted', text: 'Ulanmagan' })
    ),
    el('p', {
      className: 'field-hint',
      text: 'Bu dalani nasos qutisiga ulash uchun quyidagi bo‘limda jo‘mrak manzilini kiriting va sinovdan o‘tkazing.',
    }),
    el('button', {
      type: 'button',
      className: 'btn btn-secondary btn-block',
      text: 'Qurilma manzillarini sozlash',
      onClick: onOpenSetup,
    })
  );
}

function renderAutoSection(fieldStatus, status, pump, ctx, redraw) {
  const autoOn = Boolean(status?.auto);
  const supportsSeason = status?.seasonLimits === true;
  const resuming = Boolean(status?.resumeAt);
  // What the lines above already say is no separate reason.
  const blocks = (Array.isArray(fieldStatus?.blocks) ? fieldStatus.blocks : [])
    .filter((code) => !(code === 'busy' && fieldStatus.waiting) && !(code === 'auto_off' && resuming));

  const switchBtn = el('button', {
    type: 'button',
    role: 'switch',
    className: 'cp-auto-toggle',
    'aria-checked': String(autoOn),
    'aria-label': 'Avtomatik sug‘orish',
    disabled: !supportsSeason && !autoOn && !resuming,
    onClick: async () => {
      if (autoOn || resuming) {
        // Turning OFF is instant (safe direction).
        uiState.confirmAutoOn = false;
        ctx.keepOpen?.(false);
        const res = await pump.setAuto(false);
        if (res && res.ok) {
          uiState.actionMsg = 'Avto rejim o‘chirildi.';
          uiState.actionKind = 'ok';
        } else {
          uiState.actionMsg = res?.error?.textUz || 'Avto rejimni o‘chirib bo‘lmadi.';
          uiState.actionKind = 'bad';
        }
        redraw();
      } else {
        // Turning ON requires a second tap with a clear one-sentence explanation.
        uiState.confirmAutoOn = !uiState.confirmAutoOn;
        ctx.keepOpen?.(uiState.confirmAutoOn);
        redraw();
      }
    },
  });

  const confirmBox = supportsSeason && uiState.confirmAutoOn && !autoOn
    ? el(
        'div',
        { className: 'cp-auto-confirm', role: 'dialog', 'aria-label': 'Avto rejimni tasdiqlash' },
        el('p', {
          text: 'Avto rejim yoqilsa, ob-havo va barcha xavfsizlik shartlari mos kelganda nasos va jo‘mraklar o‘zi yoqiladi hamda vaqtida o‘zi o‘chadi.',
        }),
        el(
          'div',
          { className: 'btn-row' },
          el('button', {
            type: 'button',
            className: 'btn btn-primary',
            text: 'Ha, avto rejimni yoqish',
            onClick: async () => {
              uiState.confirmAutoOn = false;
              ctx.keepOpen?.(false);
              const res = await pump.setAuto(true);
              if (res && res.ok) {
                uiState.actionMsg = 'Avto rejim yoqildi.';
                uiState.actionKind = 'ok';
              } else {
                uiState.actionMsg = res?.error?.textUz || 'Avto rejimni yoqib bo‘lmadi.';
                uiState.actionKind = 'bad';
              }
              redraw();
            },
          }),
          el('button', {
            type: 'button',
            className: 'btn',
            text: 'Bekor qilish',
            onClick: () => {
              uiState.confirmAutoOn = false;
              ctx.keepOpen?.(false);
              redraw();
            },
          })
        )
      )
    : null;

  const seasonEnded = ctx.model?.field?.stage === 'after' || ctx.model?.rec?.status === 'season_ended';
  const blockItems = (seasonEnded ? [] : blocks).map((code) => {
    const info = BLOCK_INFO[code];
    const title = info ? info.title : 'Avto ishga tushish cheklangan';
    const todo = info ? info.todo : 'Nasos qutisi holatini tekshiring.';
    return el(
      'li',
      { className: 'cp-list-item' },
      el('div', { className: 'cp-item-title', text: title }),
      el('p', { className: 'field-hint', text: todo })
    );
  });

  return el(
    'section',
    { className: 'sec card' },
    el(
      'div',
      { className: 'cp-auto-row' },
      el(
        'div',
        { className: 'cp-stack-sm' },
        el('h2', { className: 'sec-title', text: 'Avto sug‘orish' }),
        !supportsSeason ? el('p',{className:'note is-warn',text:'Nasos serveri mavsum chegarasini tasdiqlamadi. Avto rejimni o‘chiring va serverni yangilang.'}) : null,
        el('p', {
          className: 'field-hint',
          text: autoOn
            ? 'Yoqilgan. Shartlar mos kelganda jadval bo‘yicha ishlaydi.'
            : resuming ? 'Vaqtincha to‘xtab turibdi.' : 'O‘chirilgan. Nasos siz aytmasangiz o‘zi yoqilmaydi.',
        })
      ),
      switchBtn
    ),
    status?.resumeAt
      ? el('div', { className: 'note is-warn', role: 'status' },
          el('p', { text: resumeText(status) }),
          el('button', {
            type: 'button',
            className: 'btn btn-block',
            text: 'Davom ettirmaslik',
            onClick: async () => {
              const res = await pump.setAuto(false);
              uiState.actionMsg = res?.ok ? 'Avto rejim o‘chiq qoladi.' : res?.error?.textUz || 'Bekor qilib bo‘lmadi.';
              uiState.actionKind = res?.ok ? 'ok' : 'bad';
              redraw();
            },
          }))
      : null,
    confirmBox,
    seasonEnded
      ? el('p', { text: 'Mavsum tugagan. Avto sug‘orish boshlanmaydi.' })
      : fieldStatus
      ? fieldStatus.waiting && !blocks.length
        ? el('div', { className: 'note is-ok', text: WAITING_TEXT_UZ })
        : blocks.length > 0
        ? el(
            'div',
            { className: 'cp-stack-sm' },
            el('p', {
              className: 'group-title',
              text: 'Nega hozir avto sug‘orish boshlanmaydi:',
            }),
            el('ul', { className: 'cp-list' }, blockItems)
          )
        : resuming ? null : el('div', {
            className: 'note is-ok',
            text: 'Hamma shartlar tayyor — navbat vaqti kelganda avtomatik boshlanadi.',
          })
      : null
  );
}

function renderShiftsSection(fieldStatus, status, shifts, ctx, pump, redraw) {
  const busy = isPumpBusy(status) || pump.lastStopFailed;
  const field = ctx.activeField;
  const fieldId = field?.id ?? null;
  const devices = getDeviceSnapshot(status);
  const running = status?.running || null;
  const otherFieldRunning = Boolean(running?.fieldId && fieldId && running.fieldId !== fieldId);
  const nextPlan = fieldStatus?.next || null;
  const nextRuns = nextPlan?.runs || [];

  const rows = shifts.map((shift) => {
    const key = valveKey(fieldId, shift.id);
    const isOk = isCommissioned(status, fieldId, shift.id);
    const hasValve = Boolean(key && devices?.valves && devices.valves[key]);
    const pillClass = devices && !hasValve ? 'is-muted' : isOk ? 'is-ok' : 'is-warn';
    const pillText = devices && !hasValve ? 'Manzil yo‘q' : isOk ? 'Sinovdan o‘tgan' : 'Sinov kerak';
    const isManualOpen = uiState.manualShiftId === shift.id;
    const nextMatch = Array.isArray(nextRuns)
      ? nextRuns.find((r) => r && r.shiftId === shift.id)
      : null;

    const subParts = [];
    if (nextMatch && nextMatch.start && nextMatch.end) {
      const sDate = /^\d{4}-\d{2}-\d{2}/.exec(String(nextMatch.start))?.[0] || '';
      const eDate = /^\d{4}-\d{2}-\d{2}/.exec(String(nextMatch.end))?.[0] || '';
      const endLabel =
        sDate && eDate && eDate > sDate
          ? `ertasi kuni ${formatClockUz(nextMatch.end)}`
          : formatClockUz(nextMatch.end);
      subParts.push(`${formatClockUz(nextMatch.start)}–${endLabel}`);
    }
    if (Number.isFinite(nextMatch?.minutes)) {
      subParts.push(hoursText(nextMatch.minutes / 60));
    }
    if (Number.isFinite(nextMatch?.m3)) {
      subParts.push(`${formatNum(nextMatch.m3, 1)} m³`);
    } else if (Number.isFinite(shift.areaHa)) {
      subParts.push(shift.areaHa < 0.1
        ? `${formatNum(shift.areaHa * 100, 3)} sotix`
        : `${formatNum(shift.areaHa, 2)} ga`);
    }

    const manualPanel = isManualOpen
      ? el(
          'form',
          {
            className: 'cp-valve-box',
            novalidate: true,
            onSubmit: async (ev) => {
              ev.preventDefault();
              if (!key) {
                uiState.manualError = 'Dala yoki navbat belgisi noto‘g‘ri ("/" bo‘lishi mumkin emas).';
                redraw();
                return;
              }
              const mins = Number(String(uiState.manualMinutes).trim());
              if (!Number.isInteger(mins) || mins < 1 || mins > 720) {
                uiState.manualError = '1 dan 720 gacha butun daqiqa kiriting.';
                redraw();
                return;
              }
              uiState.manualError = '';
              const res = await pump.start({
                fieldId,
                shiftId: shift.id,
                minutes: mins,
              });
              if (res && res.ok) {
                uiState.manualShiftId = null;
                uiState.stopPhase = 'idle';
                uiState.stopText = '';
                uiState.stopAttempted = false;
                if (res.status?.phase === 'starting' || res.data?.phase === 'starting') {
                  uiState.actionMsg = STARTING_TEXT_UZ;
                  uiState.actionKind = 'info';
                  uiState.actionIsStarting = true;
                } else {
                  uiState.actionMsg = `${shift.name} — ${mins} daqiqaga yoqildi.`;
                  uiState.actionKind = 'ok';
                  uiState.actionIsStarting = false;
                }
                ctx.keepOpen?.(false);
              } else {
                uiState.actionMsg = res?.error?.textUz || 'Nasosni yoqib bo‘lmadi.';
                uiState.actionKind = 'bad';
                uiState.actionIsStarting = false;
              }
              redraw();
            },
          },
          el('label', {
            for: `manual-min-${shift.id}`,
            text: 'Necha daqiqa ishlasin? (1–720)',
          }),
          el('input', {
            id: `manual-min-${shift.id}`,
            type: 'number',
            inputmode: 'numeric',
            min: 1,
            max: 720,
            className: 'input',
            value: uiState.manualMinutes,
            onInput: (ev) => {
              uiState.manualMinutes = ev.target.value;
            },
          }),
          uiState.manualError
            ? el('p', { className: 'field-error', text: uiState.manualError })
            : null,
          el(
            'div',
            { className: 'btn-row' },
            el('button', {
              type: 'submit',
              className: 'btn btn-primary',
              text: 'Yoqish',
            }),
            el('button', {
              type: 'button',
              className: 'btn',
              text: 'Bekor qilish',
              onClick: () => {
                uiState.manualShiftId = null;
                uiState.manualError = '';
                ctx.keepOpen?.(false);
                redraw();
              },
            })
          )
        )
      : null;

    return el(
      'li',
      { className: 'cp-list-item' },
      el(
        'div',
        { className: 'cp-item-head' },
        el(
          'div',
          { className: 'cp-stack-sm' },
          el('div', { className: 'cp-item-title', text: shift.name }),
          subParts.length > 0
            ? el('div', { className: 'cp-item-meta', text: subParts.join(' · ') })
            : null
        ),
        el('span', {
          className: `pill ${pillClass}`,
          text: pillText,
        })
      ),
      el(
        'div',
        { className: 'btn-row' },
        el('button', {
          type: 'button',
          className: 'btn btn-secondary',
          disabled: Boolean(busy),
          text: '1 daqiqa sinash',
          onClick: async () => {
            if (!key) {
              uiState.actionMsg = 'Dala yoki navbat belgisi noto‘g‘ri ("/" bo‘lishi mumkin emas).';
              uiState.actionKind = 'bad';
              uiState.actionIsStarting = false;
              redraw();
              return;
            }
            const res = await pump.test({ fieldId, shiftId: shift.id });
            if (res && res.ok) {
              uiState.stopPhase = 'idle';
              uiState.stopText = '';
              uiState.stopAttempted = false;
              if (res.status?.phase === 'starting' || res.data?.phase === 'starting') {
                uiState.actionMsg = STARTING_TEXT_UZ;
                uiState.actionKind = 'info';
                uiState.actionIsStarting = true;
              } else {
                uiState.actionMsg = `${shift.name} — 1 daqiqalik sinov boshlandi.`;
                uiState.actionKind = 'ok';
                uiState.actionIsStarting = false;
              }
            } else {
              uiState.actionMsg = res?.error?.textUz || 'Sinovni boshlab bo‘lmadi.';
              uiState.actionKind = 'bad';
              uiState.actionIsStarting = false;
            }
            redraw();
          },
        }),
        el('button', {
          type: 'button',
          className: 'btn',
          disabled: Boolean(busy),
          text: 'Qo‘lda yoqish',
          onClick: () => {
            uiState.manualShiftId = isManualOpen ? null : shift.id;
            uiState.manualError = '';
            ctx.keepOpen?.(Boolean(uiState.manualShiftId));
            redraw();
          },
        })
      ),
      manualPanel
    );
  });

  return el(
    'section',
    { className: 'sec card' },
    el('h2', { className: 'sec-title', text: 'Navbatlar va jo‘mraklar' }),
    otherFieldRunning
      ? el('p', {
          className: 'note is-info',
          text: `Nasos hozir «${getFieldName(ctx, running.fieldId)}» dalasi uchun band.`,
        })
      : null,
    isRipeningStop(ctx.model?.rec)
      ? el('p', {
          className: 'note is-warn',
          text: 'Endi sug‘ormang — paxta pishyapti. Ortiqcha suv ko‘sak ochilishini kechiktiradi. Baribir qo‘lda yoqishingiz mumkin.',
        })
      : null,
    nextPlan?.date
      ? el('p', {
          className: 'field-hint',
          text: `Keyingi reja: ${formatDayLabelUz(nextPlan.date, ctx.today)}${nextPlan.start ? `, ${formatClockUz(nextPlan.start)}` : ''}.`,
        })
      : el('p', {
          className: 'field-hint',
          text: 'Hozircha navbat vaqti belgilanmagan. Har bir jo‘mrakni qo‘lda sinashingiz mumkin.',
        }),
    el('ul', { className: 'cp-list' }, rows)
  );
}

function deviceSnapshotSig(status, fieldId, shifts) {
  const devices = getDeviceSnapshot(status);
  if (!devices) return `none:${fieldId || ''}:${shifts.map((s) => s.id).join(',')}`;
  const subset = {};
  if (devices.valves && typeof devices.valves === 'object' && fieldId) {
    for (const s of shifts) {
      const k = valveKey(fieldId, s.id);
      if (k && devices.valves[k]) subset[k] = devices.valves[k];
    }
  }
  return JSON.stringify({
    fieldId: fieldId || '',
    driver: devices.driver ?? status?.driver ?? 'sim',
    pump: devices.pump ?? null,
    valveLeadSec: devices.valveLeadSec ?? null,
    maxRunMinutes: devices.maxRunMinutes ?? null,
    dailyCapM3: devices.dailyCapM3 ?? null,
    resumeAuto: devices.resumeAuto === true,
    valves: subset,
    shifts: shifts.map((s) => s.id),
  });
}

function initDeviceDraft(status, field, shifts) {
  const devices = getDeviceSnapshot(status);
  const storedValves = devices?.valves && typeof devices.valves === 'object' ? devices.valves : {};
  const driver = devices?.driver || status?.driver || 'sim';
  const minCh = driver === 'tasmota' ? 1 : 0;
  const pumpHost = devices?.pump?.host ? String(devices.pump.host) : '';
  const pumpChannel =
    devices?.pump && Number.isInteger(Number(devices.pump.channel))
      ? String(devices.pump.channel)
      : String(minCh);

  const usedSim = new Set();
  if (driver === 'sim') {
    usedSim.add(relayId(pumpHost || '127.0.0.1', Number(pumpChannel)));
    for (const v of Object.values(storedValves)) {
      if (v && typeof v === 'object' && v.host) {
        usedSim.add(relayId(v.host, Number(v.channel)));
      }
    }
  }

  const valves = {};
  for (const s of shifts) {
    const k = valveKey(field?.id, s.id);
    const existing = k ? storedValves[k] : null;
    if (existing && typeof existing === 'object') {
      valves[s.id] = {
        host: String(existing.host ?? ''),
        channel: existing.channel != null ? String(existing.channel) : String(minCh),
      };
    } else if (driver === 'sim') {
      const ch = pickFreeSimChannel(usedSim, minCh === 1 ? 2 : 1);
      usedSim.add(relayId('127.0.0.1', ch));
      valves[s.id] = { host: '', channel: String(ch) };
    } else {
      valves[s.id] = { host: '', channel: String(minCh) };
    }
  }

  return {
    driver,
    pumpHost,
    pumpChannel,
    valveLeadSec: devices?.valveLeadSec != null ? String(devices.valveLeadSec) : '20',
    maxRunMinutes: devices?.maxRunMinutes != null ? String(devices.maxRunMinutes) : '1440',
    dailyCapM3: devices?.dailyCapM3 != null ? String(devices.dailyCapM3) : '',
    resumeAuto: devices?.resumeAuto === true,
    valves,
  };
}

function renderDeviceSetup(status, field, shifts, ctx, pump, redraw) {
  const fieldId = field?.id ?? null;
  const devices = getDeviceSnapshot(status);
  const sig = deviceSnapshotSig(status, fieldId, shifts);
  if (
    !uiState.deviceDraft ||
    uiState.deviceDraftFieldId !== fieldId ||
    (!uiState.deviceDraftDirty && uiState.deviceDraftSig !== sig)
  ) {
    uiState.deviceDraft = initDeviceDraft(status, field, shifts);
    uiState.deviceDraftFieldId = fieldId;
    uiState.deviceDraftSig = sig;
    uiState.deviceDraftDirty = false;
  }

  const draft = uiState.deviceDraft;
  const running = isPumpBusy(status);
  const minCh = draft.driver === 'tasmota' ? 1 : 0;
  const saveBlockedByOldBridge = !devices;

  const markDirty = () => {
    uiState.deviceDraftDirty = true;
    ctx.keepOpen?.(true);
  };

  const driverSelect = el(
    'select',
    {
      id: 'pump-driver',
      className: 'input',
      disabled: running || saveBlockedByOldBridge,
      onChange: (ev) => {
        draft.driver = ev.target.value;
        markDirty();
        redraw();
      },
    },
    ['sim', 'shelly', 'tasmota'].map((kind) =>
      el('option', {
        value: kind,
        selected: draft.driver === kind,
        text: DRIVER_LABELS[kind],
      })
    )
  );

  const valveBoxes = shifts.map((shift) => {
    if (!draft.valves[shift.id]) {
      draft.valves[shift.id] = { host: '', channel: String(minCh) };
    }
    const vd = draft.valves[shift.id];
    const key = valveKey(fieldId, shift.id);
    const tested = isCommissioned(status, fieldId, shift.id);
    return el(
      'div',
      { className: 'cp-valve-box' },
      el('div', { className: 'cp-item-head' },
        el('strong', { text: `${shift.name} jo‘mragi` }),
        el('span', {
          className: `pill ${tested ? 'is-ok' : 'is-warn'}`,
          text: tested ? 'Sinovdan o‘tgan' : 'Sinov kerak',
        })
      ),
      el(
        'div',
        { className: 'cp-inline-pair' },
        el(
          'div',
          { className: 'form-group' },
          el('label', { for: `v-host-${shift.id}`, text: 'IP manzil' }),
          el('input', {
            id: `v-host-${shift.id}`,
            type: 'text',
            className: 'input',
            disabled: running || saveBlockedByOldBridge,
            placeholder: draft.driver === 'sim' ? '127.0.0.1' : '192.168.1.51',
            value: vd.host,
            onInput: (ev) => {
              vd.host = ev.target.value;
              markDirty();
            },
          })
        ),
        el(
          'div',
          { className: 'form-group' },
          el('label', { for: `v-ch-${shift.id}`, text: 'Kanal' }),
          el('input', {
            id: `v-ch-${shift.id}`,
            type: 'number',
            className: 'input',
            disabled: running || saveBlockedByOldBridge,
            min: minCh,
            max: 32,
            value: vd.channel,
            onInput: (ev) => {
              vd.channel = ev.target.value;
              markDirty();
            },
          })
        )
      ),
      el('button', {
        type: 'button',
        className: 'btn btn-secondary btn-block',
        disabled: running || !key,
        text: `${shift.name}: 1 daqiqa sinash`,
        onClick: async () => {
          if (!key) {
            uiState.deviceMsg = 'Dala yoki navbat belgisi noto‘g‘ri ("/" bo‘lishi mumkin emas).';
            uiState.deviceKind = 'bad';
            redraw();
            return;
          }
          const res = await pump.test({ fieldId, shiftId: shift.id });
          if (res && res.ok) {
            uiState.stopAttempted = false;
            if (res.status?.phase === 'starting' || res.data?.phase === 'starting') {
              uiState.deviceMsg = STARTING_TEXT_UZ;
              uiState.deviceKind = 'info';
            } else {
              uiState.deviceMsg = `${shift.name} sinovi boshlandi.`;
              uiState.deviceKind = 'ok';
            }
          } else {
            uiState.deviceMsg = res?.error?.textUz || 'Sinovni boshlab bo‘lmadi.';
            uiState.deviceKind = 'bad';
          }
          redraw();
        },
      })
    );
  });

  const form = el(
    'form',
    {
      className: 'cp-stack',
      novalidate: true,
      onSubmit: async (ev) => {
        ev.preventDefault();
        const latestDevices = getDeviceSnapshot(pump.status);
        if (!latestDevices) {
          uiState.deviceMsg = OLD_BRIDGE_MSG_UZ;
          uiState.deviceKind = 'bad';
          redraw();
          return;
        }
        if (running) {
          uiState.deviceMsg = 'Nasos ishlayotganda sozlamalarni o‘zgartirib bo‘lmaydi.';
          uiState.deviceKind = 'bad';
          redraw();
          return;
        }
        if (!isValidId(fieldId)) {
          uiState.deviceMsg = 'Dala belgisi noto‘g‘ri ("/" bo‘lishi mumkin emas).';
          uiState.deviceKind = 'bad';
          redraw();
          return;
        }
        for (const shift of shifts) {
          if (!isValidId(shift.id)) {
            uiState.deviceMsg = `${shift.name} navbat belgisi noto‘g‘ri ("/" bo‘lishi mumkin emas).`;
            uiState.deviceKind = 'bad';
            redraw();
            return;
          }
        }

        const isSim = draft.driver === 'sim';
        const pumpHost = draft.pumpHost.trim() || (isSim ? '127.0.0.1' : '');
        const pumpChannel = Number(draft.pumpChannel);
        if (!pumpHost || !Number.isInteger(pumpChannel) || pumpChannel < minCh || pumpChannel > 32) {
          uiState.deviceMsg = 'Nasos relesi manzili va kanal raqamini to‘g‘ri kiriting.';
          uiState.deviceKind = 'bad';
          redraw();
          return;
        }

        // Preserve every other field's valves unchanged; replace only the open field's keys.
        const valvesPayload = {};
        const openPrefix = `${fieldId}/`;
        const storedValves =
          latestDevices.valves && typeof latestDevices.valves === 'object'
            ? latestDevices.valves
            : {};
        const seenRelays = new Map();

        for (const [k, v] of Object.entries(storedValves)) {
          if (k.startsWith(openPrefix)) continue;
          if (v && typeof v === 'object') {
            const copy = { host: v.host, channel: v.channel };
            valvesPayload[k] = copy;
            if (v.host !== undefined && v.host !== null && v.channel !== undefined && v.channel !== null) {
              const id = relayId(v.host, v.channel);
              if (!seenRelays.has(id)) {
                seenRelays.set(id, k);
              }
            }
          }
        }

        const pumpRelayId = relayId(pumpHost, pumpChannel);
        if (seenRelays.has(pumpRelayId)) {
          const owner = relayOwnerLabel(ctx, seenRelays.get(pumpRelayId));
          uiState.deviceMsg = `Bu manzil va kanal (${pumpHost}, kanal ${pumpChannel}) allaqachon ishlatilmoqda: ${owner}.`;
          uiState.deviceKind = 'bad';
          redraw();
          return;
        }
        seenRelays.set(pumpRelayId, 'pump');

        for (const shift of shifts) {
          const vd = draft.valves[shift.id] || {};
          const vHost = (vd.host || '').trim() || (isSim ? '127.0.0.1' : '');
          const vCh = Number(vd.channel);
          if (!vHost || !Number.isInteger(vCh) || vCh < minCh || vCh > 32) {
            uiState.deviceMsg = `${shift.name} jo‘mragi uchun manzil va kanalni to‘g‘ri kiriting.`;
            uiState.deviceKind = 'bad';
            redraw();
            return;
          }
          const vId = relayId(vHost, vCh);
          const fullKey = `${fieldId}/${shift.id}`;
          if (seenRelays.has(vId)) {
            const owner = relayOwnerLabel(ctx, seenRelays.get(vId));
            uiState.deviceMsg = `${shift.name}: bu manzil va kanal (${vHost}, kanal ${vCh}) allaqachon ishlatilmoqda: ${owner}.`;
            uiState.deviceKind = 'bad';
            redraw();
            return;
          }
          seenRelays.set(vId, fullKey);
          valvesPayload[fullKey] = { host: vHost, channel: vCh };
        }

        const valveLeadSec = Number(draft.valveLeadSec);
        const maxRunMinutes = Number(draft.maxRunMinutes);
        const dailyCapRaw = String(draft.dailyCapM3 || '').trim();
        const dailyCapM3 = dailyCapRaw ? Number(dailyCapRaw.replace(',', '.')) : null;
        if (
          !Number.isFinite(valveLeadSec) || valveLeadSec < 5 || valveLeadSec > 90 ||
          !Number.isFinite(maxRunMinutes) || maxRunMinutes < 1 || maxRunMinutes > 1440 ||
          (dailyCapM3 !== null && (!Number.isFinite(dailyCapM3) || dailyCapM3 <= 0))
        ) {
          uiState.deviceMsg = 'Vaqt yoki kunlik suv chegarasi noto‘g‘ri kiritilgan. Jo‘mrak ochilish vaqti 5–90 soniya, bir martalik ishlash 1–1440 daqiqa.';
          uiState.deviceKind = 'bad';
          redraw();
          return;
        }

        const res = await pump.setDevices({
          driver: draft.driver,
          pump: { host: pumpHost, channel: pumpChannel },
          valves: valvesPayload,
          valveLeadSec,
          maxRunMinutes,
          dailyCapM3,
          flowSensor: latestDevices.flowSensor ?? null,
          resumeAuto: draft.resumeAuto,
        });
        if (res && res.ok) {
          uiState.deviceDraftDirty = false;
          uiState.deviceDraft = initDeviceDraft(pump.status, field, shifts);
          uiState.deviceDraftFieldId = fieldId;
          uiState.deviceDraftSig = deviceSnapshotSig(pump.status, fieldId, shifts);
          uiState.deviceMsg = 'Sozlamalar saqlandi. Manzil o‘zgargan jo‘mraklarni qayta sinab ko‘ring.';
          uiState.deviceKind = 'ok';
          ctx.keepOpen?.(false);
        } else {
          uiState.deviceMsg = res?.error?.textUz || 'Sozlamalarni saqlab bo‘lmadi.';
          uiState.deviceKind = 'bad';
        }
        redraw();
      },
    },
    renderElectricianWarning(),
    saveBlockedByOldBridge
      ? el('div', {
          className: 'note is-bad',
          role: 'alert',
          text: OLD_BRIDGE_MSG_UZ,
        })
      : null,
    el(
      'ol',
      { className: 'cp-steps' },
      el('li', { text: 'Rele turini tanlang (avval sinov rejimida tekshirib ko‘ring).' }),
      el('li', { text: 'Nasos relesi IP manzili va kanal raqamini kiriting.' }),
      el('li', { text: 'Har bir jo‘mrak relesi manzilini kiriting.' }),
      el('li', { text: 'Saqlab, har bir jo‘mrakni «1 daqiqa sinash» bilan tekshiring.' })
    ),
    running
      ? el('div', {
          className: 'note is-warn',
          text: 'Nasos ishlayotganda qurilma manzillarini o‘zgartirib bo‘lmaydi.',
        })
      : null,
    el(
      'div',
      { className: 'form-group' },
      el('label', { for: 'pump-driver', text: '1. Rele turi' }),
      driverSelect
    ),
    el(
      'div',
      { className: 'cp-valve-box' },
      el('strong', { text: '2. Nasos relesi' }),
      el(
        'div',
        { className: 'cp-inline-pair' },
        el(
          'div',
          { className: 'form-group' },
          el('label', { for: 'pump-host', text: 'IP manzil' }),
          el('input', {
            id: 'pump-host',
            type: 'text',
            className: 'input',
            disabled: running || saveBlockedByOldBridge,
            placeholder: draft.driver === 'sim' ? '127.0.0.1' : '192.168.1.50',
            value: draft.pumpHost,
            onInput: (ev) => {
              draft.pumpHost = ev.target.value;
              markDirty();
            },
          })
        ),
        el(
          'div',
          { className: 'form-group' },
          el('label', { for: 'pump-ch', text: 'Kanal' }),
          el('input', {
            id: 'pump-ch',
            type: 'number',
            className: 'input',
            disabled: running || saveBlockedByOldBridge,
            min: minCh,
            max: 32,
            value: draft.pumpChannel,
            onInput: (ev) => {
              draft.pumpChannel = ev.target.value;
              markDirty();
            },
          })
        )
      )
    ),
    el(
      'div',
      { className: 'cp-stack-sm' },
      el('strong', { text: '3. Jo‘mrak relelari va sinov' }),
      valveBoxes
    ),
    el(
      'div',
      { className: 'cp-stack-sm' },
      el('strong', { text: '4. Xavfsizlik chegaralari' }),
      el(
        'div',
        { className: 'form-group' },
        el('label', { for: 'pump-lead', text: 'Nasosdan oldin jo‘mrak ochilish vaqti (soniya)' }),
        el('input', {
          id: 'pump-lead',
          type: 'number',
          className: 'input',
          disabled: running || saveBlockedByOldBridge,
          min: 5,
          max: 90,
          value: draft.valveLeadSec,
          onInput: (ev) => {
            draft.valveLeadSec = ev.target.value;
            markDirty();
          },
        })
      ),
      el(
        'div',
        { className: 'form-group' },
        el('label', { for: 'pump-max-min', text: 'Bir martalik eng ko‘p ishlash (daqiqa)' }),
        el('input', {
          id: 'pump-max-min',
          type: 'number',
          className: 'input',
          disabled: running || saveBlockedByOldBridge,
          min: 1,
          max: 1440,
          value: draft.maxRunMinutes,
          onInput: (ev) => {
            draft.maxRunMinutes = ev.target.value;
            markDirty();
          },
        })
      ),
      el(
        'div',
        { className: 'form-group' },
        el('label', { for: 'pump-daily-cap', text: 'Kunlik suv chegarasi (m³, ixtiyoriy)' }),
        el('input', {
          id: 'pump-daily-cap',
          type: 'text',
          inputmode: 'decimal',
          className: 'input',
          disabled: running || saveBlockedByOldBridge,
          placeholder: 'Chegarasiz qoldirish mumkin',
          value: draft.dailyCapM3,
          onInput: (ev) => {
            draft.dailyCapM3 = ev.target.value;
            markDirty();
          },
        })
      ),
      el(
        'div',
        { className: 'form-group' },
        el('label', { className: 'check-row', for: 'pump-resume' },
          el('input', {
            id: 'pump-resume',
            type: 'checkbox',
            disabled: running || saveBlockedByOldBridge,
            checked: draft.resumeAuto,
            onChange: (ev) => {
              draft.resumeAuto = ev.target.checked;
              markDirty();
            },
          }),
          el('span', { text: 'Elektr yoki aloqa uzilib qaytganda avto sug‘orish o‘zi davom etsin' })
        ),
        el('p', {
          className: 'field-hint',
          text: 'Hammasi tiklanganidan 10 daqiqa keyin davom etadi. Yoqsangiz, nasos yoniga «Diqqat! Nasos o‘zi yonishi mumkin» deb yozib qo‘ying.',
        })
      )
    ),
    uiState.deviceMsg
      ? el('div', {
          className: `note ${uiState.deviceKind === 'ok' ? 'is-ok' : uiState.deviceKind === 'info' ? 'is-info' : 'is-bad'}`,
          role: 'alert',
          text: uiState.deviceMsg,
        })
      : null,
    el('button', {
      type: 'submit',
      className: 'btn btn-primary btn-block',
      disabled: running || saveBlockedByOldBridge,
      text: 'Sozlamalarni saqlash',
    }),
    el('hr', { className: 'cp-divider' }),
    uiState.confirmUnpair
      ? el(
          'div',
          { className: 'cp-stack-sm' },
          el('p', {
            className: 'field-hint',
            text: 'Bu telefondan nasos qutisi ulanishi uziladi. Qayta ulash uchun 8 xonali kod kerak bo‘ladi.',
          }),
          el(
            'div',
            { className: 'btn-row' },
            el('button', {
              type: 'button',
              className: 'btn btn-danger',
              text: 'Ha, uzish',
              onClick: async () => {
                uiState.confirmUnpair = false;
                const result = await pump.unpair();
                if (!result.ok) {
                  uiState.deviceMsg = result.error.textUz;
                  uiState.deviceKind = 'bad';
                }
                redraw();
              },
            }),
            el('button', {
              type: 'button',
              className: 'btn',
              text: 'Bekor qilish',
              onClick: () => {
                uiState.confirmUnpair = false;
                redraw();
              },
            })
          )
        )
      : el('button', {
          type: 'button',
          className: 'btn btn-quiet btn-block',
          text: 'Telefonni nasos qutisidan uzish',
          onClick: () => {
            if (pump.canUnpair()) {
              uiState.confirmUnpair = true;
            } else {
              uiState.deviceMsg = 'Telefonni uzish uchun avval nasos o‘chganini qutidan tasdiqlang.';
              uiState.deviceKind = 'bad';
            }
            redraw();
          },
        })
  );

  const detailsEl = el(
    'details',
    {
      id: 'pump-device-setup',
      className: 'fold disclosure',
      open: uiState.deviceSetupOpen,
      onToggle: (ev) => {
        if (typeof ev?.target?.open === 'boolean') {
          uiState.deviceSetupOpen = ev.target.open;
        }
      },
    },
    el('summary', { text: 'Qurilma manzillari va limitlar' }),
    el('div', { className: 'disclosure-body' }, form)
  );
  return detailsEl;
}

function renderLogSection(status) {
  const entries = Array.isArray(status?.log) ? status.log.slice(-50).reverse() : [];
  return el(
    'details',
    { className: 'fold disclosure' },
    el('summary', { text: `Oxirgi 50 amal jurnali (${entries.length})` }),
    el(
      'div',
      { className: 'disclosure-body' },
      entries.length === 0
        ? el('p', { className: 'field-hint', text: 'Hozircha yozuvlar yo‘q.' })
        : el(
            'ul',
            { className: 'cp-log-list' },
            entries.map((item) =>
              el(
                'li',
                { className: 'cp-log-item' },
                el('span', { className: 'cp-log-time', text: formatDateTimeUz(item.at) }),
                el('span', { text: item.textUz || 'Tizim amali' })
              )
            )
          )
    )
  );
}

/**
 * Render the Nasos (Pump) tab.
 * @param {HTMLElement} container
 * @param {object} ctx
 */
export function renderPump(container, ctx) {
  const pump = ctx?.pump;
  syncStopUiState(pump);

  const redraw = ctx?.redrawPump ?? (() => renderPump(container, ctx));
  clear(container);

  const view = el('div', { className: 'view cp-stack' });
  container.appendChild(view);

  if (!pump || pump.state === 'unknown' || pump.state === 'absent') {
    for (const node of renderAbsent(ctx, redraw)) {
      if (node) view.appendChild(node);
    }
    return;
  }

  if (pump.syncError || ctx?.syncSaveFailed) {
    view.appendChild(el('p', {
      className: 'note is-bad',
      role: 'alert',
      text: ctx.syncSaveFailed
        ? 'Qutidan kelgan yozuvlarni telefonga saqlab bo‘lmadi.'
        : `Dala yozuvlari quti bilan yangilanmadi. ${pump.syncError.textUz}`,
    }));
  }

  if (pump.state === 'unpaired') {
    for (const node of renderUnpaired(ctx, redraw)) {
      if (node) view.appendChild(node);
    }
    return;
  }

  const status = pump.status;
  const field = ctx?.activeField || null;
  const fieldId = field?.id ?? null;
  const shifts = getShiftList(ctx);
  const fieldStatus = fieldId ? getFieldStatus(status, fieldId) : null;

  const openDeviceSetup = () => {
    uiState.deviceSetupOpen = true;
    uiState.scrollToDeviceSetup = true;
    redraw();
  };

  // Simulator banner always on top whenever driver === 'sim'
  const simBanner = renderSimulatorBanner(status);
  if (simBanner) view.appendChild(simBanner);

  // Stop feedback persists across refreshes so we never hide a failed stop
  const stopFb = renderStopFeedback();
  if (stopFb) view.appendChild(stopFb);

  // Offline state: show warning, manual-check advice, retry, and keep STOP working!
  if (pump.state === 'offline') {
    view.appendChild(
      el(
        'section',
        { className: 'cp-fault-banner', role: 'alert' },
        el('div', { className: 'cp-fault-title', text: 'Aloqa yo‘q' }),
        el('p', {
          text: 'Nasos qutisiga ulanib bo‘lmadi — mahalliy Wi-Fi ni tekshiring. Nasos ishlayotgan bo‘lsa, uni joyida qo‘lda tekshiring.',
        }),
        el('button', {
          type: 'button',
          className: 'cp-stop-btn',
          text: 'To‘xtatish',
          onClick: () => handleEmergencyStop(pump, redraw),
        }),
        el('button', {
          type: 'button',
          className: 'btn btn-secondary btn-block',
          text: 'Qayta ulanish',
          onClick: async () => {
            await pump.refresh();
            redraw();
          },
        })
      )
    );
  }

  // Fault banner (latched until farmer clears)
  const faultBanner = renderFaultBanner(status?.fault, pump, redraw);
  if (faultBanner) view.appendChild(faultBanner);

  // Field-specific error from status.fields[fieldId].error (P8)
  const fieldErrorBanner = renderFieldErrorBanner(fieldStatus?.error);
  if (fieldErrorBanner) view.appendChild(fieldErrorBanner);

  // Inline action message (avoid duplicating the starting banner already rendered in the phase card)
  if (uiState.actionMsg && !(uiState.actionIsStarting && status?.phase === 'starting')) {
    view.appendChild(
      el('div', {
        className: `note ${uiState.actionKind === 'ok' ? 'is-ok' : uiState.actionKind === 'bad' ? 'is-bad' : 'is-info'}`,
        role: 'status',
        text: uiState.actionMsg,
      })
    );
  }

  // Connection header summary (paired)
  if (pump.state === 'paired') {
    const weatherAge = Number.isFinite(status?.weather?.ageHours)
      ? ` · Ob-havo yoshi: ${formatNum(status.weather.ageHours, 1)} soat`
      : '';

    view.appendChild(
      el(
        'section',
        { className: 'sec sec-decision tone-accent' },
        el('div', { className: 'cp-item-head' },
          el('h1', { text: 'Nasos boshqaruvi' }),
          el('span', { className: 'pill is-ok', text: 'Ulangan' })
        ),
        el('p', {
          className: 'field-hint',
          text: `${DRIVER_LABELS[status?.driver] || 'Rele ulangan'}${weatherAge}.`,
        }),
        isPumpBusy(status) ? null : el('button', {
          type: 'button',
          className: 'btn btn-secondary btn-block',
          text: 'Holatni yangilash',
          onClick: async () => {
            await pump.refresh();
            redraw();
          },
        })
      )
    );
  }

  // Running / starting / stopping card OR always-available emergency stop whenever something might be running
  const phase = status?.phase;
  if (status?.running) {
    view.appendChild(renderRunningCard(status.running, status, ctx, pump, redraw));
  } else if (phase === 'starting' || phase === 'stopping') {
    view.appendChild(renderPhaseCard(phase, status, pump, redraw));
  } else if (maybeRunning(pump) && pump.state === 'paired') {
    view.appendChild(
      el('button', {
        type: 'button',
        className: 'cp-stop-btn',
        text: 'To‘xtatish',
        onClick: () => handleEmergencyStop(pump, redraw),
      })
    );
  }

  // No entry for the open field in status.fields -> unconnected card with button to device form (P8)
  if (status && !field) {
    view.appendChild(
      el('div', {
        className: 'note is-info',
        text: 'Avval dala qo‘shing yoki tanlang.',
      })
    );
  } else if (status && !fieldStatus) {
    view.appendChild(renderUnconnectedCard(openDeviceSetup));
  }

  // Auto mode & open field's own blocks
  if (status) {
    view.appendChild(renderAutoSection(fieldStatus, status, pump, ctx, redraw));
  }

  // Shifts / manual run / 1-min test (shift list strictly from the open field)
  if (status && field) {
    view.appendChild(renderShiftsSection(fieldStatus, status, shifts, ctx, pump, redraw));
  }

  // Safety reassurance footer
  view.appendChild(
    el('p', {
      className: 'cp-safety-footer',
      text: CONNECTION_NOTE_UZ,
    })
  );

  // Folded: device setup & electrician warning + log
  if (status) {
    const setupEl = field ? renderDeviceSetup(status, field, shifts, ctx, pump, redraw) : null;
    if (setupEl) {
      view.appendChild(setupEl);
      if (uiState.scrollToDeviceSetup) {
        uiState.scrollToDeviceSetup = false;
        setupEl.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
      }
    }
    view.appendChild(renderLogSection(status));
  }
}
