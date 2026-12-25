import { diffDays, mapDepthText, weekday } from '../engine/index.mjs';

const ICON_PATHS = {
  drop: 'M12 3s6 7.1 6 11.5a6 6 0 0 1-12 0C6 10.1 12 3 12 3Z',
  clock: 'M12 7v5l3 2m5-2a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z',
  calendar: 'M5 6h14a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1Zm3-2v4m8-4v4M4 11h16',
  check: 'm8 12 2.6 2.6L16 9m4 3a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z',
  alert: 'M12 8v5m0 3h.01M10.4 4.8a1.8 1.8 0 0 1 3.2 0l7 12a1.8 1.8 0 0 1-1.6 2.7H5a1.8 1.8 0 0 1-1.6-2.7Z',
  stop: 'M9 9h6v6H9Zm11 3a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z',
  soil: 'M12 3s3 3.5 3 5.4a3 3 0 1 1-6 0C9 6.5 12 3 12 3ZM3 15c2 0 2.5 1 4.5 1s2.5-1 4.5-1 2.5 1 4.5 1 2.5-1 4.5-1M3 19c2 0 2.5 1 4.5 1s2.5-1 4.5-1 2.5 1 4.5 1 2.5-1 4.5-1',
  bell: 'M10 20a2.3 2.3 0 0 0 4 0M5 17h14l-2-3v-3a5 5 0 1 0-10 0v3Z',
  sun: 'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M19 5l-1.5 1.5m-11 11L5 19m11-7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  moon: 'M20.5 15A8.6 8.6 0 0 1 9 3.5 8.6 8.6 0 1 0 20.5 15Z',
  rain: 'M6 14a3 3 0 0 1 0-6 5 5 0 0 1 9.5-.2A3.3 3.3 0 1 1 17 14H6Zm3 3-1 2m5-2-1 2m5-2-1 2',
  wind: 'M3 8h12a2.5 2.5 0 1 0-2.4-3M3 12h16a2 2 0 1 0 0-4M3 16h10a2.5 2.5 0 1 1-2.4 3',
  evap: 'M4 20h16M7 16c-2-2 2-3 0-5m5 5c-3-3 3-5 0-9m5 9c-2-2 2-3 0-5',
  chevron: 'm7 10 5 5 5-5',
  person: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7.5 8.5c.6-3.6 3.6-5.5 7.5-5.5s6.9 1.9 7.5 5.5',
  phone: 'M8 3h8a1.5 1.5 0 0 1 1.5 1.5v15A1.5 1.5 0 0 1 16 21H8a1.5 1.5 0 0 1-1.5-1.5v-15A1.5 1.5 0 0 1 8 3Zm3 15h2',
  save: 'M12 4v10m0 0 4-4m-4 4-4-4M5 16v3a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3',
  book: 'M12 6.5C10 5 7.5 4.5 4 4.5v14c3.5 0 6 .5 8 2 2-1.5 4.5-2 8-2v-14c-3.5 0-6 .5-8 2Zm0 0v14',
  info: 'M12 11v5m0-8.5v.1M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z',
  calc: 'M7 3.5h10a1 1 0 0 1 1 1v15a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1Zm2 4h6m-6 5h.1m2.9 0h.1m2.9 0h.1M9 16.5h.1m2.9 0h.1m2.9 0h.1',
  pump: 'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10ZM3 12h4m10 0h4M12 3v4m0 10v4',
  leaf: 'M12 21V9m0 4c-4 0-6-3-6-6 3 0 6 2 6 6Zm0-3c4 0 6-3 6-6-3 0-6 2-6 6Z',
  gear: 'M4 7h10m4 0h2M4 17h2m4 0h10M16 9.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4Zm-8 10a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4Z',
};

export function icon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('class', `ui-icon icon-${name}`);
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', ICON_PATHS[name]);
  svg.appendChild(path);
  return svg;
}

export function el(tag, attrs = null, ...children) {
  const node = document.createElement(tag);
  if (attrs) {
    for (const [key, value] of Object.entries(attrs)) {
      if (value === null || value === undefined || value === false) continue;
      if (key === 'className') {
        node.className = value;
      } else if (key === 'text') {
        node.textContent = String(value);
      } else if (key === 'dataset' && typeof value === 'object') {
        for (const [dk, dv] of Object.entries(value)) {
          if (dv !== null && dv !== undefined) {
            node.dataset[dk] = String(dv);
          }
        }
      } else if (key.startsWith('on') && typeof value === 'function') {
        node.addEventListener(key.slice(2).toLowerCase(), value);
      } else if (value === true) {
        node.setAttribute(key, '');
      } else {
        node.setAttribute(key, String(value));
      }
    }
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    if (child instanceof Node) {
      node.appendChild(child);
    } else {
      node.appendChild(document.createTextNode(String(child)));
    }
  }
  return node;
}

/** Large page title above the cards, with an optional line under it and one action. */
export function pageHead(title, sub = null, action = null) {
  return el('header', { className: 'page-head' },
    el('div', null, el('h1', { text: title }), sub ? el('p', { text: sub }) : null), action);
}

/** Grouped list of places to go: [{ icon, tone, label, sub, value, onClick }]. */
export function navList(rows) {
  return el('ul', { className: 'nav-list' }, rows.filter(Boolean).map((row) => el('li', null,
    el('button', { type: 'button', className: `nav-row${row.tone ? ` is-${row.tone}` : ''}`, onClick: row.onClick },
      row.icon ? icon(row.icon) : null,
      el('span', { className: 'nav-row-text' }, row.label, row.sub ? el('small', { text: row.sub }) : null),
      row.value ? el('span', { className: 'nav-row-value', text: row.value }) : null,
      icon('chevron')))));
}

export function clear(node) {
  while (node.firstChild) {
    node.removeChild(node.firstChild);
  }
}

export function parseDecimal(raw) {
  if (raw === null || raw === undefined) return NaN;
  const cleaned = String(raw).trim().replace(/\s+/g, '').replace(/,/g, '.');
  if (!cleaned) return NaN;
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) return NaN;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : NaN;
}

export const GPS_INSECURE_TEXT = 'Bu manzilda telefon joylashuvni bermaydi. Viloyatni tanlang yoki xaritadagi raqamlarni yozing.';
/** Stored groundwater depth as the farmer should read it: a class from the map is not a measured number. */
export function groundwaterText(field) {
  const fromMap = field.gwSource === 'map' ? mapDepthText(field.gwDepthM) : null;
  return fromMap ? `${fromMap} (xarita)` : `${formatNum(field.gwDepthM, 1)} m${field.gwSource === 'guess' ? ' (taxmin)' : ''}`;
}

export const UNKNOWN_GROUNDWATER_TEXT = 'Sizot suvi chuqurligi noma’lum, hisobda pastdan suv kelishi 0 deb olindi.';

export function coordinateInputs(prefix, lat, lon, onInput) {
  const latitude = el('input', { id: `${prefix}-lat`, type: 'text', inputmode: 'decimal', value: lat, onInput });
  const longitude = el('input', { id: `${prefix}-lon`, type: 'text', inputmode: 'decimal', value: lon, onInput });
  return {
    node: el('details', { className: 'form-stack' },
      el('summary', { text: 'Xaritadagi raqamlarni yozish' }),
      el('div', { className: 'field-group' },
        el('label', { for: `${prefix}-lat`, text: 'Kenglik (°)' }), latitude,
        el('label', { for: `${prefix}-lon`, text: 'Uzunlik (°)' }), longitude
      )
    ),
    read() {
      const lat = parseDecimal(latitude.value);
      const lon = parseDecimal(longitude.value);
      return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null;
    },
    set(lat, lon) {
      latitude.value = String(lat);
      longitude.value = String(lon);
    },
  };
}

export function shiftSuggestionText({ required, feasible }) {
  if (!feasible) {
    return `${formatIntSpaced(required)} ta navbat kerak bo‘ladi. Kiritilgan nasos sarfi yoki dala maydoni mos kelmaydi.`;
  }
  return required === 1 ? 'Tavsiya: dalani bo‘lish shart emas.' : `Tavsiya: ${required} ta navbat.`;
}

/** Whole numbers from 100, one decimal from 10, two below: a farmer cannot measure more exactly. */
const m3Decimals = (value) => (Math.abs(value) >= 99.95 ? 0 : Math.abs(value) >= 9.995 ? 1 : 2);

export function formatNum(value, decimals = 1) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) {
    return '—';
  }
  const n = Number(value);
  const fixed = n.toFixed(decimals);
  const trimmed =
    decimals > 0 ? fixed.replace(/\.0+$/, '').replace(/(\.\d*[1-9])0+$/, '$1') : fixed;
  return trimmed === '-0' ? '0' : trimmed.replace('.', ',');
}

export function formatIntSpaced(value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) {
    return '—';
  }
  const rounded = Math.round(Number(value));
  const sign = rounded < 0 ? '−' : '';
  const abs = Math.abs(rounded);
  return sign + String(abs).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00A0');
}

export function formatLiters(m3) {
  if (m3 === null || m3 === undefined || !Number.isFinite(Number(m3))) return '—';
  if (m3 > 0 && m3 < 0.001) return "1 litrdan kam";
  const litres = Math.round(Number(m3)*1000);
  return `${formatIntSpaced(litres)} litr`;
}

export function formatM3(m3) {
  if (m3 === null || m3 === undefined || !Number.isFinite(Number(m3))) return '—';
  // On a small bed "0 m³" would read as no water at all.
  if (Number(m3)<0 && Number(m3)>-0.1) return '−'+formatLiters(-Number(m3));
  if (Number(m3) > 0 && Number(m3) < 0.1) return formatLiters(m3);
  const digits = m3Decimals(Number(m3));
  return `${digits ? formatNum(m3, digits) : formatIntSpaced(m3)} m³`;
}

export function tashkentDateFromIso(iso) {
  if (!iso) return null;
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return null;
  const dt = new Date(ts);
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Tashkent',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(dt);
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // Fallback to UTC+5 calculation.
  }
  const shifted = new Date(ts + 5 * 3600 * 1000);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function todayTashkent() {
  return tashkentDateFromIso(new Date().toISOString());
}

export function formatClockUz(iso) {
  if (!iso) return null;
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return null;
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Tashkent',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(new Date(ts));
    const h = parts.find((p) => p.type === 'hour')?.value;
    const m = parts.find((p) => p.type === 'minute')?.value;
    if (h && m) return `${h === '24' ? '00' : h}:${m}`;
  } catch {
    // Fallback to UTC+5.
  }
  const shifted = new Date(ts + 5 * 3600 * 1000);
  return `${String(shifted.getUTCHours()).padStart(2, '0')}:${String(shifted.getUTCMinutes()).padStart(2, '0')}`;
}

export function currentHourTashkent() {
  const clock = formatClockUz(new Date().toISOString());
  if (!clock) return 12;
  const h = Number(clock.slice(0, 2));
  return Number.isInteger(h) && h >= 0 && h <= 23 ? h : 12;
}

export const WEEKDAYS_UZ = [
  'Yakshanba',
  'Dushanba',
  'Seshanba',
  'Chorshanba',
  'Payshanba',
  'Juma',
  'Shanba',
];

export const WEEKDAYS_SHORT_UZ = [
  'Yak',
  'Dush',
  'Sesh',
  'Chor',
  'Pay',
  'Jum',
  'Shan',
];

export const MONTHS_UZ = [
  'yanvar',
  'fevral',
  'mart',
  'aprel',
  'may',
  'iyun',
  'iyul',
  'avgust',
  'sentabr',
  'oktabr',
  'noyabr',
  'dekabr',
];

const FIRST_START_DATE = '2000-01-01';
const LAST_START_DATE = '2100-12-31';

/** A season start the engine and the pump box accept (P32): a slipped year would mean simulating centuries. */
export function isStartDate(value) {
  return isValidIsoDate(value) && value >= FIRST_START_DATE && value <= LAST_START_DATE;
}

export function isValidIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() + 1 === m &&
    dt.getUTCDate() === d
  );
}

export function formatDateUz(iso) {
  if (!isValidIsoDate(iso)) return String(iso || '');
  const [, m, d] = iso.split('-').map(Number);
  return `${d}-${MONTHS_UZ[m - 1]}`;
}

export function formatDateFullUz(iso) {
  if (!isValidIsoDate(iso)) return String(iso || '');
  const [y, m, d] = iso.split('-').map(Number);
  return `${y}-yil ${d}-${MONTHS_UZ[m - 1]}`;
}

export function formatDayLabelUz(iso, today) {
  if (!isValidIsoDate(iso)) return String(iso || '');
  const delta = isValidIsoDate(today) ? diffDays(today, iso) : null;
  if (delta === 0) return `Bugun, ${formatDateUz(iso)}`;
  if (delta === 1) return `Ertaga, ${formatDateUz(iso)}`;
  const wd = WEEKDAYS_SHORT_UZ[weekday(iso)];
  return `${wd}, ${formatDateUz(iso)}`;
}

export function formatTimeFromLocalIso(localIso) {
  if (typeof localIso !== 'string') return '';
  const m = /T(\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)/.exec(localIso);
  return m ? m[1] : '';
}

export const STAGE_UZ = {
  ini: 'Boshlang‘ich davr',
  dev: 'Rivojlanish davri',
  mid: 'Gullash va hosil davri',
  late: 'Pishish davri',
};

export const TERM_DICT = Object.freeze({
  et0: {
    label: 'Havoning bug‘latish kuchi',
    short: 'Havoning bug‘latish kuchi (ET₀)',
    def: 'Suv yetarli bo‘lgan etalon maysazor bir kunda sarflashi mumkin bo‘lgan suv.',
  },
  etc: {
    label: 'Daladan bug‘langan suv',
    short: 'Daladan bug‘langan suv',
    def: 'Tuproqdan bug‘langan va o‘simlik orqali havoga chiqqan suvning kunlik yig‘indisi.',
  },
  vpd: {
    label: 'Havoning quruqligi',
    short: 'Havoning quruqligi',
    def: 'Havo o‘simlikdan namni qanchalik tez tortishi.',
  },
  kc: {
    label: 'Ekin suv koeffitsiyenti',
    short: 'Ekin suv koeffitsiyenti',
    def: 'Yosh ekin kam, gullagan ekin ko‘p suv ichadi.',
  },
  depletion: {
    label: 'Sarflangan namlik',
    short: 'Sarflangan namlik',
    def: 'Ildiz zonasidagi zaxiradan qanchasi tugagani.',
  },
  gmr: {
    label: 'Gidromodul rayoni (I–IX)',
    short: 'Gidromodul rayoni',
    def: 'Tuproq va sizot suvi bo‘yicha suv me’yori guruhi.',
  },
  sun: {
    label: 'Quyosh kuchi',
    short: 'Quyosh kuchi (MJ/m²)',
    def: 'Bir kunda yerga tushgan quyosh issiqligi.',
  },
  leaching: {
    label: 'Sho‘r yuvish',
    short: 'Sho‘r yuvish',
    def: 'Tuzni ildizdan pastga haydaydigan qo‘shimcha suv.',
  },
  groundwater: {
    label: 'Sizot suvi',
    short: 'Sizot suvi',
    def: 'Yer ostidagi doimiy suv qatlami chuqurligi.',
  },
  cec: {
    label: 'Ozuqa ushlashi',
    def: 'Tuproq kaliy va kalsiy kabi ozuqalarni qanchalik ushlab turishi. Son qancha katta bo‘lsa, tuproq shuncha ko‘p ushlaydi.',
  },
});

export function helpControl(termKeyOrDef, label = null) {
  const term = TERM_DICT[termKeyOrDef];
  const def = term?.def ?? String(termKeyOrDef || '');
  const panel = el('p', { className: 'help-panel', hidden: true, text: def });
  const btn = el('button', {
    type: 'button',
    className: 'help-btn',
    'aria-label': `${label || term?.short || term?.label || def} — bu nima?`,
    'aria-expanded': 'false',
    text: '?',
    onClick: (ev) => {
      ev.stopPropagation();
      const willOpen = panel.hidden;
      panel.hidden = !willOpen;
      btn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    },
  });
  return { btn, panel };
}

export function termWithHelp(label, termKeyOrDef) {
  const { btn, panel } = helpControl(termKeyOrDef, label);
  return el(
    'span',
    { className: 'help-wrap' },
    el('span', { text: label }),
    btn,
    panel
  );
}

export const CONFIDENCE_INFO = {
  high: {
    label: 'Yuqori ishonch',
    desc: 'Hisob uchun asosiy ma’lumotlar yetarli.',
    badgeClass: 'pill is-ok',
  },
  medium: {
    label: 'O‘rtacha ishonch',
    desc: 'Ba’zi ma’lumotlar taxminiy. Imkon bo‘lsa, pastdagi qadamlarni bajaring.',
    badgeClass: 'pill is-warn',
  },
  low: {
    label: 'Past ishonch',
    desc: 'Muhim ma’lumotlar yetishmayapti. Natijani daladagi haqiqiy namlik bilan qo‘lda tekshiring.',
    badgeClass: 'pill is-bad',
  },
};

export const AGREEMENT_INFO = {
  good: {
    label: 'Ishonchli',
    cls: 'is-ok',
    desc: 'Ob-havo manbalari bir xil fikrda.',
  },
  fair: {
    label: 'O‘rtacha ishonchli',
    cls: 'is-warn',
    desc: 'Manbalar biroz farq qilmoqda — yomg‘ir va issiqlikni kuzatib turing.',
  },
  poor: {
    label: 'Farqli',
    cls: 'is-bad',
    desc: 'Manbalar har xil — sug‘orishdan oldin tuproq namligini qo‘lda tekshiring.',
  },
  single: {
    label: 'Bitta manba',
    cls: 'is-muted',
    desc: 'Faqat bitta ob-havo manbasi keldi — natijani daladagi namlik bilan solishtiring.',
  },
  climate: {
    label: 'O‘rtacha iqlim',
    cls: 'is-warn',
    desc: 'Hozircha prognoz yo‘q — ko‘p yillik viloyat o‘rtachasi ko‘rsatildi.',
  },
};

export const MOISTURE_LEVELS = [
  {
    id: 'dry',
    label: 'Quruq',
    desc: '20 sm chuqurlikdan olingan tuproq siqganda sochilib ketadi, qo‘lda yumaloqlanmaydi.',
  },
  {
    id: 'half',
    label: 'Yarim nam',
    desc: 'Qo‘lda birlashadi, lekin sal bosganda yoki urganda uvalanib ketadi.',
  },
  {
    id: 'moist',
    label: 'Nam',
    desc: 'Yaxshi shakl oladi, barmoqlarda biroz nam izi va salqinlik seziladi.',
  },
  {
    id: 'wet',
    label: 'Ho‘l',
    desc: 'Siqqanda suv tomchilaydi yoki qo‘lga loy bo‘lib yopishadi.',
  },
];

export const MOISTURE_BY_ID = Object.fromEntries(MOISTURE_LEVELS.map((m) => [m.id, m]));

export const SOIL_HINTS = {
  sand: 'Qum: siqganda umuman ushlab turmaydi, darrov sochilib ketadi.',
  sandy_loam: 'Qumloq: nam bo‘lsa zo‘rg‘a birlashadi, bosganda tez uvalanadi.',
  light_loam: 'Yengil qumoq: yumshoq birlashadi, lekin qattiq tasma bo‘lmay tez sinadi.',
  loam: 'O‘rta qumoq: yumshoq shakl oladi, barmoqda biroz qum seziladi.',
  silt_loam: 'Changli qumoq (bo‘z tuproq): mayin, unga o‘xshaydi, yaxshi shakl oladi.',
  silty_clay_loam: 'Og‘ir qumoq: yopishqoqroq, qattiq shakl oladi, tasma qilsa sinadi.',
  clay: 'Gil (soz): juda yopishqoq, pishiq tasma va halqa yasash mumkin.',
};

export const TEXTURE_UZ = {
  sand: 'Qum',
  'loamy sand': 'Qumloq',
  'sandy loam': 'Qumloq',
  loam: 'O‘rta qumoq',
  'sandy clay loam': 'O‘rta qumoq',
  'silt loam': 'Changli qumoq (bo‘z)',
  silt: 'Changli tuproq',
  'clay loam': 'Og‘ir qumoq',
  'silty clay loam': 'Og‘ir qumoq',
  'sandy clay': 'Gil aralash qum',
  'silty clay': 'Gil',
  clay: 'Gil (soz)',
};

export const SOIL_NOTE_LABELS = {
  alkaline: { label: 'Ishqoriy', cls: 'is-warn' },
  high_ph: { label: 'Ishqoriyroq', cls: 'is-muted' },
  low_humus: { label: 'Chirindi kam', cls: 'is-warn' },
  stony: { label: 'Toshloq', cls: 'is-warn' },
};

export const PROFILE_OPTIONS = [
  { id: 'deep', label: 'Chuqur (1 m dan ko‘p)', desc: 'Tagida shag‘al yoki gips yaqin emas.' },
  { id: 'medium', label: 'O‘rtacha (0,5–1 m)', desc: '0,5–1 m dan pastda shag‘al yoki qattiq qatlam bor.' },
  { id: 'thin', label: 'Yupqa (0,2–0,5 m)', desc: 'Yuzaga yaqin shag‘al yoki gips qatlami bor.' },
];

export const LAYER_OPTIONS = [
  { id: 'uniform', label: 'Bir xil' },
  { id: 'lighter_below', label: 'Pasti yengilroq (qumloq)' },
  { id: 'heavier_below', label: 'Pasti og‘irroq (gilroq)' },
  { id: 'layered', label: 'Qatlam-qatlam aralash' },
  { id: 'gravel_below', label: 'Pastda shag‘al bor' },
];

export const WATER_SOURCE_OPTIONS = [
  { id: 'canal', label: 'Kanal / ariq' },
  { id: 'well', label: 'Quduq' },
  { id: 'pond', label: 'Hovuz / suv ombori' },
];

export const WATER_SOURCE_LABELS = Object.fromEntries(
  WATER_SOURCE_OPTIONS.map((o) => [o.id, o.label])
);

export const YIELD_LEVEL_OPTIONS = [
  { id: 'low', label: 'Oddiy / pastroq' },
  { id: 'mid', label: 'O‘rtacha' },
  { id: 'high', label: 'Yuqori' },
];

export const SOIL_TEST_CLASS_OPTIONS = [
  { value: '', label: 'Bilmayman (o‘rtacha olinadi)' },
  { value: '1', label: '1 — juda kam' },
  { value: '2', label: '2 — kam' },
  { value: '3', label: '3 — o‘rtacha' },
  { value: '4', label: '4 — yetarli' },
  { value: '5', label: '5 — ko‘p' },
];

export const VIGOUR_INFO = {
  ahead: { label: 'Oldinda', cls: 'is-info', desc: 'Ko‘karmasi bu davr uchun kutilganidan qalinroq ko‘rinadi.' },
  normal: { label: 'Me’yorda', cls: 'is-ok', desc: 'Ko‘karmasi bu davr uchun odatiy darajada.' },
  behind: { label: 'Orqada', cls: 'is-warn', desc: 'Ko‘karmasi biroz siyrakroq — dalani ko‘zdan kechiring.' },
  unknown: { label: 'Noma’lum', cls: 'is-muted', desc: 'Solishtirish uchun ma’lumot yetarli emas.' },
};

export const SALINITY_OPTIONS = [
  {
    id: 'unknown',
    value: null,
    label: 'Bilmayman',
    desc: 'Sho‘rlanish holati tekshirilmagan.',
  },
  {
    id: 'none',
    value: 'none',
    label: 'Yo‘q',
    desc: 'Yer yuzida oq dog‘ yoki tuz qatlami ko‘rinmaydi.',
  },
  {
    id: 'light',
    value: 'light',
    label: 'Yengil',
    desc: 'Faqat ba’zi joylarda yupqa oq iz bor.',
  },
  {
    id: 'medium',
    value: 'medium',
    label: 'O‘rtacha',
    desc: 'Egatlarda yoki nam chetida oq dog‘lar aniq ko‘rinadi.',
  },
  {
    id: 'strong',
    value: 'strong',
    label: 'Kuchli',
    desc: 'Ko‘p joyda qalin oq qobiq bor, o‘simlik siyrak yoki past o‘sgan.',
  },
];

export const SALINITY_LABELS = Object.fromEntries(
  SALINITY_OPTIONS.map((o) => [String(o.value), o.label])
);

export const WARNING_MESSAGES = {
  no_flow: {
    severity: 'warn',
    text: 'Tizim suv sarfi noma’lum. Shuning uchun ilova faqat m³ ni ko‘rsatdi, soatni hisoblay olmadi. Dala bo‘limida sarfni kiriting.',
  },
  low_capacity: {
    severity: 'bad',
    text: 'Tizim quvvati issiq kunlardagi ehtiyojga yetmasligi mumkin. Sug‘orishni ertaroq boshlang, maydonni navbatlarga bo‘ling yoki filtr va nasosni tekshiring.',
  },
  shallow_salty_gw: {
    severity: 'bad',
    text: 'Sizot suvi sayoz (2 m dan yuqori) va sho‘r. Bu yerdan ko‘tarilgan suv tuzni ildiz zonasiga olib chiqadi. Zovurlarni tekshiring va agronom bilan maslahatlashing.',
  },
  shallow_gw: {
    severity: 'warn',
    text: 'Sizot suvi juda sayoz (1 m dan yuqori). Ortiqcha sug‘ormang: ildizlar havosiz qolishi va tuproq botqoqlanishi mumkin.',
  },
  salty_water: {
    severity: 'bad',
    text: 'Sug‘orish suvi bu ekin uchun sho‘rroq. Tuz ildiz chetida yig‘ilmasligi uchun qo‘shimcha yuvish suvi va qishki sho‘r yuvish zarur.',
  },
  late_water: {
    severity: 'warn',
    text: 'Suv navbati yoki kunlik soat cheklovi sababli kerakli suv o‘z vaqtida berilmaydi. Imkon bo‘lsa, navbatdan oldinroq boshlang.',
  },
  stress: {
    severity: 'bad',
    text: 'Tuproq haddan tashqari quruq. O‘simlik suv tanqisligida — imkon qadar tezroq sug‘oring.',
  },
  deep_loss: {
    severity: 'warn',
    text: 'Oxirgi sug‘orishda suvning bir qismi ildizdan pastga oqib ketgan bo‘lishi mumkin. Keyingi safar bir martada beriladigan suvni kamaytiring.',
  },
  climate_only: {
    severity: 'warn',
    text: 'Internet yoki ob-havo ma’lumoti yo‘q. Hisob viloyatning o‘rtacha ko‘p yillik ko‘rsatkichiga tayandi — daladagi namlikni qo‘lda tekshiring.',
  },
};

export const DAY_ALERT_MESSAGES = {
  heat: {
    severity: 'bad',
    text: 'Kuchli issiq (40 °C va undan yuqori). Sug‘orishni kechki yoki tungi salqin soatlarga qo‘ying.',
  },
  frost: {
    severity: 'bad',
    text: 'Sovuq xavfi bor. Yosh nihol va kurtaklarni himoya qiling.',
  },
  wind: {
    severity: 'warn',
    text: 'Kuchli shamol kutilmoqda (54 km/soatdan yuqori). Quvur va yengil plyonkalarni tekshiring.',
  },
  dry_air: {
    severity: 'warn',
    text: 'Havo juda quruq — o‘simlik odatdagidan tezroq suv sarflaydi.',
  },
};

export const IMPROVE_MESSAGES = {
  check_soil: {
    text: 'Tuproqni 20 sm chuqurdan olib qo‘lda tekshiring — shunda hisob haqiqiy namlikdan boshlanadi.',
    actionLabel: 'Tuproqni tekshirish',
    target: 'moisture',
  },
  measure_flow: {
    text: 'Tizimning haqiqiy suv sarfini (hisoblagich yoki idish sinovi bilan) kiriting — ilova aniq soatni aytadi.',
    actionLabel: 'Sarfni kiritish',
    target: 'field-flow',
  },
  ask_groundwater: {
    text: 'Sizot suvi chuqurligini qo‘shni quduq yoki zovurdan bilib kiriting — bu yer ostidan keladigan suvni hisobga oladi.',
    actionLabel: 'Chuqurlikni kiritish',
    target: 'field-gmr',
  },
  test_uniformity: {
    text: 'Bir nechta tomizgichda idish sinovini o‘tkazing — suv qanchalik tekis berilayotgani aniqlanadi.',
    actionLabel: 'Idish sinovi',
    target: 'field-flow',
  },
  check_salinity: {
    text: 'Yer yuzida oq tuz dog‘lari bor-yo‘qligini yoki suv sho‘rligini kiriting — tuz xavfini oldindan ko‘rasiz.',
    actionLabel: 'Sho‘rlikni kiritish',
    target: 'field-salinity',
  },
};

export function triggerDownload(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function escapeCsvCell(value) {
  let str = value === null || value === undefined ? '' : String(value);
  // A spreadsheet runs text that begins like a formula; numbers stay numbers.
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(str)) str = `'${str}`;
  if (/[",\n\r;]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function makeId(prefix = 'id') {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function round2(n) {
  return Math.round(Number(n) * 100) / 100;
}

export function ageTextUz(fetchedAtIso) {
  if (!fetchedAtIso) return 'vaqti noma’lum';
  const ts = Date.parse(fetchedAtIso);
  if (!Number.isFinite(ts)) return 'vaqti noma’lum';
  const diffMin = Math.max(0, Math.round((Date.now() - ts) / 60000));
  if (diffMin < 2) return 'hozirgina yangilangan';
  if (diffMin < 60) return `${diffMin} daqiqa oldin yangilangan`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr} soat oldin yangilangan`;
  const diffDay = Math.round(diffHr / 24);
  return `${diffDay} kun oldin yangilangan`;
}

export function weatherUpdatedLine(live, isDemo = false, today = todayTashkent(), hourly = false) {
  const label = hourly ? 'Soatlik ob-havo' : 'Ob-havo';
  if (isDemo) {
    return `${label} (namuna) · ${formatDateFullUz(today)}`;
  }
  const updatedAt = hourly ? live?.hourlyFetchedAt : (live?.dailyFetchedAt ?? live?.fetchedAt);
  if (!hourly && (!live || live.source === 'climate')) {
    return 'O‘rtacha iqlim ma’lumoti (internet yo‘q)';
  }
  const clock = formatClockUz(updatedAt);
  const date = tashkentDateFromIso(updatedAt);
  if (!clock || !date) return `${label} qachon yangilangani noma’lum.`;
  const old = date !== today || Date.now() - Date.parse(updatedAt) >= 3 * 3600 * 1000;
  const when = old ? `${formatDateFullUz(date)} soat ${clock}` : clock;
  return `${label} ${when} da yangilangan${live.offline ? ' (saqlangan)' : ''}`;
}

export function taskLabel({taskId,taskTitle}) {
  if(taskTitle)return taskTitle;
  if(taskId==='cotton_pest_mite')return 'O‘rgimchakkanani kuzatish';
  if(taskId==='cotton_pest_thrips')return 'Tripsga qarshi haftalik ko‘rik';
  if(taskId?.endsWith('_leaf_check'))return 'Barglarni haftalik ko‘zdan kechirish';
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

/** Cotton variety group. Only the group matters: it sets how long the season lasts and when watering stops. */
export function maturityField(id, value, onChange = null) {
  const options = [
    ['', 'Bilmayman (o‘rtapishar deb olinadi)'],
    ['early', 'Tezpishar: Namangan-77, Buxoro-102, An-Boyovut-2, Omad'],
    ['mid', 'O‘rtapishar: C-6524, Buxoro-6, Buxoro-8, Andijon-36'],
    ['late', 'Kechpishar'],
  ];
  const select = el('select', { id }, options.map(([v, text]) => el('option', { value: v, selected: v === (value ?? ''), text })));
  if (onChange) select.addEventListener('change', () => onChange(select.value));
  const node = el('div', { className: 'field-group' },
    el('label', { for: id, text: 'G‘o‘za navi' }),
    select,
    el('p', { className: 'field-hint', text: 'Navingiz ro‘yxatda bo‘lmasa, qadoqdagi yozuvga qarang: 115 kungacha – tezpishar, 116–130 kun – o‘rtapishar, undan ko‘pi – kechpishar.' }));
  return { node, select };
}
