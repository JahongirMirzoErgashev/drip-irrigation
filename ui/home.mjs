import { accountRow } from './account.mjs';
import { installRow } from './install.mjs';
import {
  CROPS,
  FREEZING_C,
  SOILS,
  buildIcs,
  diffDays,
  hoursText,
  leachingRequirement,
  systemFlowM3h,
} from '../engine/index.mjs';
import { renderHourlyChart } from './charts.mjs';
import { renderBoxNote } from './pump.mjs';
import {
  CONFIDENCE_INFO,
  DAY_ALERT_MESSAGES,
  IMPROVE_MESSAGES,
  MOISTURE_LEVELS,
  STAGE_UZ,
  UNKNOWN_GROUNDWATER_TEXT,
  WARNING_MESSAGES,
  clear,
  navList,
  currentHourTashkent,
  el,
  formatDateFullUz,
  formatDateUz,
  formatDayLabelUz,
  formatLiters,
  formatM3,
  formatNum,
  groundwaterText,
  formatTimeFromLocalIso,
  helpControl,
  icon,
  isValidIsoDate,
  parseDecimal,
  triggerDownload,
  weatherUpdatedLine,
} from './dom.mjs';

function formatDateSpanUz(perDay) {
  if (!Array.isArray(perDay) || perDay.length === 0) return '';
  if (perDay.length === 1) return formatDateUz(perDay[0].date);
  if (perDay.length <= 4) return perDay.map((p) => formatDateUz(p.date)).join(', ');
  return `${formatDateUz(perDay[0].date)} — ${formatDateUz(perDay[perDay.length - 1].date)} (${perDay.length} kun)`;
}

function findRipeningStop(rec) {
  if (!rec) return null;
  if (Array.isArray(rec.reasons)) {
    const hit = rec.reasons.find((r) => r && r.code === 'ripening_stop');
    if (hit) return hit;
  }
  if (rec.status === 'ripening_stop') return { code: 'ripening_stop' };
  return null;
}

function hasCommissionedPump(pump, field) {
  if (!pump || pump.state !== 'paired' || !pump.status || !pump.status.commissioned) {
    return false;
  }
  const fieldId = field?.id;
  if (typeof fieldId !== 'string' || !fieldId || fieldId.includes('/')) {
    return false;
  }
  const comm = pump.status.commissioned;
  if (Array.isArray(field.shifts) && field.shifts.length > 0) {
    return field.shifts.some((s) => {
      const shiftId = s?.id;
      if (typeof shiftId !== 'string' || !shiftId || shiftId.includes('/')) return false;
      return comm[`${fieldId}/${shiftId}`] === true;
    });
  }
  return comm[`${fieldId}/all`] === true;
}

const NO_NEED_TEXTS = {
  enough: ['ok', 'Bugun sug‘orish shart emas', 'Yaqin kunlarda tuproqdagi namlik zaxirasi yetarli ko‘rinmoqda.'],
  rain: ['warn', 'Hozircha kuting', 'Keyingi suv kunigacha yomg‘ir namlikni to‘ldirishi kutilmoqda. Yomg‘ir yog‘masa, reja o‘zgaradi.'],
  season_end: ['ok', 'Boshqa sug‘orish rejada yo‘q', 'Keyingi suv kunigacha ekin pishadi va sug‘orish davri tugaydi.'],
};

function buildVerdictInfo(rec, today, isPumpRunningHere, silent = false) {
  if (isPumpRunningHere) {
    return {
      isPumpRunning: true,
      tone: 'bad',
      headline: silent ? 'Nasos holati noma’lum' : 'Nasos ishlayapti',
      sub: silent
        ? 'Rele javob bermayapti, quti qayta urinyapti. Aloqa tiklanmasa, nasos o‘zi o‘chadi.'
        : 'Hozir bu dalaga suv berilmoqda. Zarur bo‘lsa, pastdagi qizil tugma bilan to‘xtating.',
      showVolume: true,
      isRipeningStop: false,
      isMultiDay: false,
      isRainWait: false,
      hoursLabel: rec && Number.isFinite(rec.hours) && rec.hours > 0 ? rec.hoursText || hoursText(rec.hours) : null,
      dateSpanText: '',
    };
  }
  const ripening = findRipeningStop(rec);
  if (ripening) {
    const fromIso = ripening.from || ripening.date || null;
    const fromText = fromIso && isValidIsoDate(fromIso) ? formatDateUz(fromIso) : null;
    return {
      tone: 'ok',
      headline: 'Endi sug‘ormang — paxta pishyapti',
      sub: fromText
        ? `Oxirgi suv muddati ${fromText} kuni tugadi. Ortiqcha suv ko‘sak ochilishini kechiktiradi.`
        : 'Oxirgi suv muddati tugadi. Ortiqcha suv ko‘sak ochilishini kechiktiradi.',
      showVolume: false,
      isRipeningStop: true,
      isMultiDay: false,
      isRainWait: false,
      hoursLabel: null,
      dateSpanText: '',
    };
  }
  const daysUntil = rec.date && isValidIsoDate(today) ? diffDays(today, rec.date) : null;
  const perDay = Array.isArray(rec.perDay) ? rec.perDay : [];
  const isMultiDay = perDay.length > 1;
  const nDays = perDay.length;
  const hasHours = Number.isFinite(rec.hours) && rec.hours > 0;
  const hoursLabel = rec.hoursText || (hasHours ? hoursText(rec.hours) : null);
  const dateSpanText = isMultiDay ? formatDateSpanUz(perDay) : '';

  switch (rec.status) {
    case 'overdue':
      return {
        tone: 'bad',
        headline:
          daysUntil !== null && daysUntil > 0
            ? `Sug‘orish kechikdi — ${formatDayLabelUz(rec.date, today)}`
            : isMultiDay
              ? `Sug‘orish kechikdi — ${nDays} kunga bo‘ling`
              : 'Sug‘orish kechikdi',
        sub: isMultiDay
          ? `Tuproq namligi me’yordan past. Reja: ${dateSpanText}.`
          : 'Tuproq namligi me’yordan pastga tushgan. Imkon qadar tezroq suv bering.',
        showVolume: true,
        isMultiDay,
        isRainWait: false,
        hoursLabel,
        dateSpanText,
      };
    case 'irrigate_today':
      return {
        tone: 'accent',
        headline: isMultiDay ? `Bugundan ${nDays} kun sug‘oring` : 'Bugun sug‘oring',
        sub: isMultiDay
          ? `Suv bir kunda ulgurmaydi — reja sanalari: ${dateSpanText}.`
          : rec.depletionPct < 100
            ? 'Namlik keyingi suv kunigacha yetmaydi — shuning uchun bugun suv bering.'
            : 'Ildiz zonasidagi namlik sug‘orish chegarasiga yetdi.',
        showVolume: true,
        isMultiDay,
        isRainWait: false,
        hoursLabel,
        dateSpanText,
      };
    case 'rain_wait':
      return {
        tone: 'ok',
        headline: 'Bugun kuting — ertaga yomg‘ir kutilmoqda',
        sub: 'Yog‘in kam tushsa, tuproq namligini qaytadan tekshiring.',
        showVolume: rec.volumeM3 > 0,
        isRainWait: true,
        isMultiDay: false,
        hoursLabel,
        dateSpanText: '',
      };
    case 'upcoming':
      return {
        tone: 'warn',
        headline:
          daysUntil === 1
            ? 'Ertaga sug‘oring'
            : daysUntil !== null && daysUntil > 1
              ? `${daysUntil} kundan keyin sug‘oring`
              : `${formatDateUz(rec.date)} kuni sug‘oring`,
        sub: `${isMultiDay ? `Reja sanalari: ${dateSpanText}.` : `Boshlash: ${formatDateFullUz(rec.date)}.`} ${
          soilGaugeState(rec).cls === 'is-dry' ? 'Tuproq quruq — boshlashni kechiktirmang.' : 'Bugun sug‘orish shart emas.'}`,
        showVolume: true,
        isMultiDay,
        isRainWait: false,
        hoursLabel,
        dateSpanText,
      };
    case 'no_need': {
      const [tone, headline, sub] = NO_NEED_TEXTS[rec.reasons?.find((reason) => reason.code === 'no_need')?.waitFor]
        ?? NO_NEED_TEXTS.enough;
      return {
        tone,
        headline,
        sub,
        showVolume: false,
        isMultiDay: false,
        isRainWait: false,
        hoursLabel: null,
        dateSpanText: '',
      };
    }
    default:
      return {
        tone: 'accent',
        headline: 'Bugungi sug‘orish rejasi',
        sub: '',
        showVolume: rec.volumeM3 > 0,
        isMultiDay,
        isRainWait: false,
        hoursLabel,
        dateSpanText,
      };
  }
}

/** Moisture bar. Its sentence follows the decision above it: `verdict` is what buildVerdictInfo said. */
function soilGaugeState(rec, verdict = null) {
  const pct = Number.isFinite(rec.depletionPct) ? Math.max(0, rec.depletionPct) : 0;
  const remainingPct = Math.max(0, Math.min(100, Math.round(100 - pct)));
  const watering = verdict?.isPumpRunning || rec.status === 'irrigate_today' || rec.status === 'overdue';
  const isOverRaw = rec.row && Number.isFinite(rec.row.raw) && rec.row.drEnd > rec.row.raw;

  if (pct <= 35 && !isOverRaw) {
    return {
      text: 'Ho‘l',
      cls: 'is-wet',
      remainingPct,
      fillPct: Math.max(remainingPct, 68),
      desc: watering ? 'Tuproqda hozir namlik ko‘p.' : 'Tuproqda namlik ko‘p — hozir suv bermang.',
    };
  }
  if (pct < 100 && !isOverRaw) {
    const low = pct >= 75; // the last quarter: the marker stands in the dry part of the bar
    return {
      text: low ? 'Kam qoldi' : 'Yetarli',
      cls: low ? 'is-low' : 'is-ok',
      remainingPct: Math.max(1, remainingPct),
      fillPct: Math.max(remainingPct, 14),
      desc: `Sug‘orish vaqtigacha namlik zaxirasining ${Math.max(1, remainingPct)} foizi qoldi.`,
    };
  }
  return {
    text: 'Quruq',
    cls: 'is-dry',
    fillPct: Math.max(remainingPct, 7),
    desc: verdict?.isPumpRunning
      ? 'Zaxira tugagan — hozir suv berilmoqda.'
      : verdict?.isRipeningStop
        ? 'Zaxira tugagan, lekin paxta pishyapti — endi suv bermang.'
        : rec.status === 'rain_wait'
          ? 'Zaxira tugagan — yomg‘ir yog‘masa, ertaga sug‘oring.'
          : rec.status === 'no_need'
            ? 'Zaxira tugagan.'
            : pct > 100
              ? 'Zaxira tugagan — suvni kechiktirmang.'
              : 'Zaxira tugadi — suv berish vaqti.',
  };
}

/** Rain notice for one forecast day; a high chance of a few drops must not read as watering. */
function rainAlert(start, row) {
  const amount = Number.isFinite(row?.rain) ? row.rain : null;
  const chance = Number.isFinite(row?.rainProb) ? row.rainProb : null;
  if (!(amount >= 3) && !(chance >= 60)) return null;
  const chanceText = chance === null ? '' : ` (${Math.round(chance)}%)`;
  const text = amount === null
    ? `${start}${chanceText}.`
    : amount < 0.5
      ? `${start}${chanceText}, lekin juda kam.`
      : `${start}: taxminan ${formatNum(amount, 1)} mm${chanceText}.`;
  return { severity: 'info', text };
}

function collectImmediateAlerts(model, today) {
  const seen = new Set();
  const forecast = Array.isArray(model?.forecast) ? model.forecast : [];
  const todayRow = forecast[0] || null;
  const rain = rainAlert('Bugun yomg‘ir kutilmoqda', todayRow) ?? rainAlert('Ertaga yomg‘ir ehtimoli bor', forecast[1]);
  const out = rain ? [rain] : [];

  // Day weather alerts (heat >= 40, frost, wind, dry_air)
  let dayInfo = null;
  if (model && typeof model.day === 'function') {
    try {
      dayInfo = model.day(today);
    } catch {
      dayInfo = null;
    }
  }
  const alerts = Array.isArray(dayInfo?.alerts) ? dayInfo.alerts : [];
  for (const code of alerts) {
    if (seen.has(code)) continue;
    seen.add(code);
    const info = DAY_ALERT_MESSAGES[code];
    if (info) out.push(info);
  }

  // Fallback heat/frost check from daily forecast when hourly is missing
  if (!alerts.length && todayRow) {
    if (Number.isFinite(todayRow.tmax) && todayRow.tmax >= 40 && !seen.has('heat')) {
      out.push(DAY_ALERT_MESSAGES.heat);
    }
    if (Number.isFinite(todayRow.tmin) && todayRow.tmin <= 0 && !seen.has('frost')) {
      out.push(DAY_ALERT_MESSAGES.frost);
    }
  }

  return out;
}

function dateFromLocalIso(localIso) {
  if (typeof localIso !== 'string') return '';
  const m = /^(\d{4}-\d{2}-\d{2})T/.exec(localIso);
  return m ? m[1] : '';
}

function formatRunClock(iso, refDate) {
  const time = formatTimeFromLocalIso(iso);
  if (!time) return '';
  const isoDate = dateFromLocalIso(iso);
  if (refDate && isoDate && isoDate > refDate) {
    return `ertasi kuni ${time}`;
  }
  return time;
}

function renderShiftRunRow(run, baseDate) {
  const refStartDate = dateFromLocalIso(run.start) || baseDate;
  const startLabel = formatRunClock(run.start, baseDate);
  const endLabel = formatRunClock(run.end, refStartDate);
  const rangeText = startLabel && endLabel ? `${startLabel}–${endLabel}` : '';
  const m3Val = Number(run.m3);
  const middle = new Date((Date.parse(run.start) + Date.parse(run.end)) / 2).getHours(); // mostly by night or by day

  return el(
    'li',
    { className: 'row shift-run' },
    icon(middle < 6 || middle >= 19 ? 'moon' : 'sun'),
    el(
      'div',
      { className: 'row-main' },
      el('span', { text: run.name || 'Navbat' }),
      rangeText ? el('span', { className: 'row-sub num', text: rangeText }) : null
    ),
    el('span', { className: 'row-side num', text: formatM3(m3Val) })
  );
}

function renderShiftTargets(model, rec, today) {
  const perDay = Array.isArray(rec.perDay) ? rec.perDay : [];
  const shiftPlan = Array.isArray(model?.shiftPlan) ? model.shiftPlan : [];
  const planByDate = new Map();
  for (const p of shiftPlan) {
    if (p && p.date) planByDate.set(p.date, p);
  }

  const firstDate = perDay[0]?.date || rec.date || today;
  const firstPlan = planByDate.get(firstDate) || null;
  let firstRuns = Array.isArray(firstPlan?.runs) ? firstPlan.runs : null;
  if (!firstRuns && model?.shiftsToday) {
    if (Array.isArray(model.shiftsToday)) firstRuns = model.shiftsToday;
    else if (Array.isArray(model.shiftsToday.runs)) firstRuns = model.shiftsToday.runs;
  }

  const hasVolume = Number.isFinite(rec.volumeM3) && rec.volumeM3 > 0;
  if (!hasVolume) return null;

  const hasHours = Number.isFinite(rec.hours) && rec.hours > 0;
  const totalDur = rec.hoursText || (hasHours ? hoursText(rec.hours) : '—');
  const firstStartTime = firstRuns?.[0]?.start ? formatTimeFromLocalIso(firstRuns[0].start) : '';
  const firstDayText = firstDate ? formatDayLabelUz(firstDate, today) : '—';
  const startLabel = firstStartTime ? `${firstDayText}, ${firstStartTime}` : firstDayText;

  const blocks = [];

  // 1. Summary: start (day + hour), hours, m³
  const start = el('p', { className: 'decision-start num' },
    icon('calendar'), el('span', null, el('strong', { text: 'Boshlash' }), ' · ', startLabel));
  const measure = (symbol, value, label) => el('div', { className: 'decision-measure' },
    icon(symbol), el('div', null, el('span', { className: 'kv-num', text: value }),
      el('span', { className: 'kv-label', text: label })));
  const dose = el('div', { className: 'decision-dose' },
    measure('drop', formatM3(rec.volumeM3), 'Suv hajmi'),
    measure('clock', totalDur, 'Davomiyligi'));

  if (!hasHours) {
    blocks.push(
      el('p', {
        className: 'row-sub',
        text: 'Soatni ko‘rish uchun suv sarfini kiriting.',
      })
    );
  }

  // 2. Days as rows (multi-day), with shifts if present; or shifts directly for single-day
  if (rec.status !== 'rain_wait') {
    if (perDay.length > 1) {
      const dayItems = [];
      for (const p of perDay) {
        const dayPlan = planByDate.get(p.date) || null;
        const runs = Array.isArray(dayPlan?.runs) ? dayPlan.runs : [];
        const dayDur = Number.isFinite(p.hours) && p.hours > 0 ? hoursText(p.hours) : '';
        const dayStart = runs[0]?.start ? formatTimeFromLocalIso(runs[0].start) : '';
        const dayMetaParts = [];
        if (dayStart) dayMetaParts.push(dayStart);
        if (dayDur) dayMetaParts.push(dayDur);

        dayItems.push(
          el(
            'li',
            { className: runs.length > 1 ? 'row row-stack' : 'row' },
            el(
              'div',
              { className: runs.length > 1 ? 'gauge-header' : 'row-main' },
              el('span', { text: formatDayLabelUz(p.date, today) }),
              dayMetaParts.length > 0 && runs.length <= 1
                ? el('span', { className: 'row-sub num', text: dayMetaParts.join(' · ') })
                : runs.length > 1
                  ? el('span', { className: 'num', text: formatM3(p.m3) })
                  : null
            ),
            runs.length <= 1
              ? el('span', { className: 'row-side num', text: formatM3(p.m3) })
              : el(
                  'ul',
                  { className: 'row-list' },
                  runs.map((r) => renderShiftRunRow(r, p.date))
                )
          )
        );
      }
      blocks.push(el('ul', { className: 'row-list' }, dayItems));
    } else if (firstRuns && firstRuns.length > 0) {
      blocks.push(
        el(
          'ul',
          { className: 'row-list' },
          firstRuns.map((r) => renderShiftRunRow(r, firstDate))
        )
      );
    }
  }

  const cold = rec.status === 'rain_wait' ? null : model?.planCold ?? null;
  if (cold !== null && cold <= FREEZING_C) {
    blocks.push(
      el('p', {
        className: 'note is-bad',
        text: `Sug‘orish vaqtida havo ${formatNum(cold, 0)} °C gacha sovishi mumkin. Suvni kunduzi, havo iliq paytda bering. Tugagach, filtr va quvurdagi suvni to‘kib qo‘ying: muzlasa, yorilishi mumkin.`,
      })
    );
  }

  // 3. Litres in small text
  blocks.push(
    el('p', {
      className: 'row-sub num',
      text: `Jami litrda: ${formatLiters(rec.volumeM3)}`,
    })
  );

  return {
    start: rec.status === 'rain_wait' ? [el('p', { className: 'row-sub', text: 'Yomg‘ir yog‘masa:' }), start] : start,
    dose,
    details: el('section', { className: 'sec shift-card' }, blocks),
  };
}

function renderEmptyState(ctx) {
  return el(
    'div',
    { className: 'view' },
    el(
      'section',
      { className: 'sec sec-decision tone-accent' },
      el('div', { className: 'decision-symbol' }, icon('drop')),
      el('h1', { className: 'big', text: 'Xush kelibsiz!' }),
      el('p', {
        className: 'sec-lead',
        text: 'Drip Irrigation qachon, necha litr va necha soat sug‘orishni oddiy tilda aytadi. Boshlash uchun dalangizni qo‘shing yoki namunani ko‘ring.',
      }),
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
          text: 'Namunani ko‘rish',
          onClick: () => ctx.enterDemo(),
        }),
      )
    ),
    navList([
      accountRow(ctx),
      installRow(ctx),
      { icon: 'book', label: 'Qo‘llanma: qanday ishlatiladi?', onClick: () => ctx.navigate('guide') },
      { icon: 'calc', tone: 'gray', label: 'Tez hisob (dalasiz)', onClick: () => ctx.navigate('quick') },
    ])
  );
}

function renderIrrigatePanel(ctx, field, rec, today, onClose) {
  const flow = systemFlowM3h(field);
  const hasFlow = flow !== null && Number.isFinite(flow) && flow > 0;
  const perDayList = Array.isArray(rec.perDay) ? rec.perDay : [];
  const todayShare = perDayList.find((p) => p && p.date === today) || null;
  const prefillHours =
    todayShare && Number.isFinite(todayShare.hours) && todayShare.hours > 0
      ? todayShare.hours
      : perDayList.length === 0 && rec.date===today && Number.isFinite(rec.hours) && rec.hours > 0
        ? rec.hours
        : null;
  const prefillM3 =
    todayShare && Number.isFinite(todayShare.m3) && todayShare.m3 > 0
      ? todayShare.m3
      : perDayList.length === 0 && rec.date===today && Number.isFinite(rec.volumeM3) && rec.volumeM3 > 0
        ? rec.volumeM3
        : null;

  let mode = hasFlow && prefillHours !== null ? 'hours' : 'm3';

  const dateInput = el('input', {
    id: 'log-irr-date',
    type: 'date',
    value: today,
    max: today,
  });

  const before=el('input',{id:'meter-before',inputmode:'decimal'});
  const after=el('input',{id:'meter-after',inputmode:'decimal'});
  const reason=el('input',{id:'water-reason',maxlength:160,placeholder:'Masalan, suv erta to‘xtadi'});
  const plan=el('input',{id:'water-plan',inputmode:'decimal',value:todayShare?formatNum(todayShare.m3,todayShare.m3<10?4:1):''});
  const filled = new Set();
  function changeLogDate() {
    plan.value = dateInput.value === today && todayShare ? formatNum(todayShare.m3,todayShare.m3<10?4:1) : '';
    for (const key of filled) amounts[key] = '';
    if (filled.has(mode)) amountInput.value = '';
    filled.clear();
    updatePlanHint();
  }
  dateInput.addEventListener('input',changeLogDate);
  dateInput.addEventListener('change',changeLogDate);
  const meterId = el('input',{id:'meter-id',maxlength:60,placeholder:'Masalan, A yoki A-2'});
  const meterOut=el('p',{className:'field-hint','aria-live':'polite'});
  const amountInput = el('input', {
    id: 'log-irr-amount',
    type: 'text',
    inputmode: 'decimal',
    value: '',
    placeholder: mode === 'hours' ? 'Masalan: 5,5' : 'Masalan: 55',
  });
  const unitLabel = el('span', { className: 'unit-tag', text: mode === 'hours' ? 'soat' : 'm³' });
  const amountLabel = el('label', {
    for: 'log-irr-amount',
    text: mode === 'hours' ? 'Necha soat sug‘ordingiz?' : 'Necha m³ suv berdingiz?',
  });
  const errorBox = el('p', { className: 'field-error', hidden: true });
  const meterPanel=el('details',{className:'fold'},el('summary',{text:'Hisoblagich orqali yozish'}),el('div',{className:'fold-body form-stack'},
    el('label',{for:'meter-id',text:'Hisoblagich nomi (ixtiyoriy)'}), meterId,
    el('p',{className:'field-hint',text:'Boshqa hisoblagich yoki nolga qaytarilgan qurilma uchun alohida nom kiriting.'}),
    el('label',{for:'meter-before',text:'Oldingi ko‘rsatkich, m³'}),before,el('label',{for:'meter-after',text:'Keyingi ko‘rsatkich, m³'}),after,meterOut));
  for(const node of [before,after])node.addEventListener('input',()=>{
    const active=Boolean(before.value||after.value);
    amountInput.disabled=active;
    const m=parseDecimal(after.value)-parseDecimal(before.value);
    meterOut.textContent=!active?'':m>0?'Hisoblagich bo‘yicha '+formatM3(m)+' yoziladi.':'Ikkala ko‘rsatkichni tekshiring.';
  });
  const amounts = { hours: '', m3: '' };
  amountInput.addEventListener('input', () => filled.delete(mode));
  const planHint = el('p', { className: 'field-hint' });
  const usePlan = el('button', {
    type: 'button',
    className: 'btn btn-secondary',
    text: 'Rejadagini yozish',
    onClick: () => {
      if (dateInput.value !== today || amountInput.disabled) return;
      filled.add(mode);
      amountInput.value = String(mode === 'hours' ? prefillHours : prefillM3).replace('.', ',');
      amountInput.focus();
    },
  });
  const planRow = el('div', { className: 'gauge-header' }, planHint, usePlan);

  function updatePlanHint() {
    const planned = mode === 'hours' ? prefillHours : prefillM3;
    planRow.hidden = planned === null || dateInput.value !== today;
    usePlan.disabled = planRow.hidden;
    if (planned !== null) {
      const display = formatNum(planned, mode === 'hours' ? 2 : 1);
      planHint.textContent = `Rejada: ${display === '0' ? String(planned).replace('.', ',') : display} ${unitLabel.textContent}`;
    }
  }
  updatePlanHint();

  const btnHours = el('button', {
    type: 'button',
    className: 'choice',
    'aria-pressed': String(mode === 'hours'),
    disabled: !hasFlow,
    text: 'Soat bilan',
  });
  const btnM3 = el('button', {
    type: 'button',
    className: 'choice',
    'aria-pressed': String(mode === 'm3'),
    text: 'm³ bilan',
  });

  function switchMode(next) {
    if ((next === 'hours' && !hasFlow) || next === mode) return;
    amounts[mode] = amountInput.value;
    mode = next;
    btnHours.setAttribute('aria-pressed', String(mode === 'hours'));
    btnM3.setAttribute('aria-pressed', String(mode === 'm3'));
    unitLabel.textContent = mode === 'hours' ? 'soat' : 'm³';
    amountLabel.textContent = mode === 'hours' ? 'Necha soat sug‘ordingiz?' : 'Necha m³ suv berdingiz?';
    amountInput.value = amounts[mode];
    amountInput.placeholder = mode === 'hours' ? 'Masalan: 5,5' : 'Masalan: 55';
    updatePlanHint();
  }

  btnHours.addEventListener('click', () => switchMode('hours'));
  btnM3.addEventListener('click', () => switchMode('m3'));

  return el(
    'form',
    {
      className: 'action-panel',
      novalidate: true,
      onSubmit: (ev) => {
        ev.preventDefault();
        errorBox.hidden = true;
        const date = dateInput.value;
        if (!isValidIsoDate(date) || date > today) {
          errorBox.textContent = date > today ? 'Kelajakdagi sanaga yozib bo‘lmaydi.' : 'To‘g‘ri sanani tanlang.';
          errorBox.hidden = false;
          return;
        }
        const measured=Boolean(before.value||after.value);
        const start=parseDecimal(before.value),end=parseDecimal(after.value);
        const val = measured ? end-start : parseDecimal(amountInput.value);
        const planned=plan.value.trim()?parseDecimal(plan.value):null;
        if((measured && !(start>=0 && end>start)) || (planned!==null && !(planned>=0))){
          errorBox.textContent='Hisoblagich va reja qiymatlarini tekshiring.';errorBox.hidden=false;return;
        }
        if (!Number.isFinite(val) || val <= 0) {
          errorBox.textContent = '0 dan katta raqam kiriting (masalan: 5,5).';
          errorBox.hidden = false;
          return;
        }
        if (!measured && mode === 'hours' && val > 72) {
          errorBox.textContent = 'Soat qiymatini tekshiring (72 soatdan oshmasin).';
          errorBox.hidden = false;
          return;
        }
        let payload;
        if (!measured && mode === 'hours') {
          const currentFlow = systemFlowM3h(field);
          if (!currentFlow || !Number.isFinite(currentFlow) || currentFlow <= 0) {
            errorBox.textContent = 'Suv sarfi noma’lum. m³ bilan kiriting.';
            errorBox.hidden = false;
            return;
          }
          payload = {
            fieldId: field.id,
            date,
            type: 'irrigation',
            hours: val,
            m3: val * currentFlow,
          };
        } else {
          payload = { fieldId: field.id, date, type: 'irrigation', m3: val };
        }
        if(measured)Object.assign(payload,{meterBefore:start,meterAfter:end,...(meterId.value.trim()?{meterId:meterId.value.trim()}:{})});
        if(planned!==null)payload.planM3=planned;
        if(reason.value.trim())payload.reason=reason.value.trim();
        if (!ctx.addEvent(payload)) return;
        ctx.showBanner(
          ctx.isDemo ? 'Namuna uchun sug‘orish yozildi.' : 'Sug‘orish saqlandi — hisob yangilandi.',
          'ok'
        );
        onClose();
      },
    },
    el(
      'div',
      { className: 'panel-header' },
      el('h2', { className: 'sec-title', text: 'Sug‘orishni yozish' }),
      el('button', { type: 'button', className: 'btn', text: 'Yopish', onClick: onClose })
    ),
    ctx.pump?.state === 'paired' || ctx.pump?.state === 'offline'
      ? el('p', { className: 'field-hint', text: 'Nasos qutisi orqali sug‘orilgan suv o‘zi yoziladi.' })
      : null,
    !hasFlow
      ? el('p', { className: 'field-hint', text: 'Suv sarfi kiritilmagani uchun hozircha faqat m³ bilan yozishingiz mumkin.' })
      : el('div', { className: 'choice-grid', role: 'group', 'aria-label': 'Kiritish birligi' }, btnHours, btnM3),
    el(
      'div',
      { className: 'field-group' },
      amountLabel,
      el('div', { className: 'input-with-unit' }, amountInput, unitLabel),
      planRow
    ),
    meterPanel,
    el('details',{className:'fold'},el('summary',{text:'Reja va farq sababi'}),el('div',{className:'fold-body form-stack'},
      el('label',{for:'water-plan',text:'Shu sug‘orish rejasi, m³ (ixtiyoriy)'}),plan,el('label',{for:'water-reason',text:'Farq sababi (ixtiyoriy)'}),reason)),
    el('div', { className: 'field-group' }, el('label', { for: 'log-irr-date', text: 'Sana' }), dateInput),
    errorBox,
    el(
      'div',
      { className: 'btn-row' },
      el('button', { type: 'submit', className: 'btn btn-primary', text: 'Saqlash' }),
      el('button', { type: 'button', className: 'btn', text: 'Bekor qilish', onClick: onClose })
    )
  );
}

function renderMoisturePanel(ctx, field, today, onClose) {
  let selected = 'moist';
  const dateInput = el('input', { id: 'log-soil-date', type: 'date', value: today, max: today });
  const errorBox = el('p', { className: 'field-error', hidden: true });

  return el(
    'form',
    {
      className: 'action-panel',
      novalidate: true,
      onSubmit: (ev) => {
        ev.preventDefault();
        errorBox.hidden = true;
        if (!isValidIsoDate(dateInput.value) || dateInput.value > today) {
          errorBox.textContent = dateInput.value > today ? 'Kelajakdagi sanaga yozib bo‘lmaydi.' : 'To‘g‘ri sanani tanlang.';
          errorBox.hidden = false;
          return;
        }
        if (!ctx.addEvent({ fieldId: field.id, date: dateInput.value, type: 'moisture', level: selected })) return;
        ctx.showBanner(
          ctx.isDemo ? 'Namuna uchun tuproq tekshiruvi yozildi.' : 'Tuproq namligi saqlandi — hisob qayta tuzildi.',
          'ok'
        );
        onClose();
      },
    },
    el(
      'div',
      { className: 'panel-header' },
      el('h2', { className: 'sec-title', text: 'Tuproqni tekshirish' }),
      el('button', { type: 'button', className: 'btn', text: 'Yopish', onClick: onClose })
    ),
    el('p', {
      className: 'field-hint',
      text: 'Tomizgich namlaydigan joydan, taxminan 20 sm chuqurlikdan bir hovuch tuproq olib qo‘lda siqib ko‘ring.',
    }),
    el(
      'div',
      { className: 'choice-list' },
      MOISTURE_LEVELS.map((m) =>
        el(
          'label',
          { className: 'choice-item' },
          el('input', {
            type: 'radio',
            name: 'moisture-level',
            value: m.id,
            checked: m.id === selected,
            onChange: () => {
              selected = m.id;
            },
          }),
          el(
            'span',
            { className: 'choice-body' },
            el('span', { className: 'choice-title', text: m.label }),
            el('span', { className: 'choice-desc', text: m.desc })
          )
        )
      )
    ),
    el('div', { className: 'field-group' }, el('label', { for: 'log-soil-date', text: 'Tekshirilgan sana' }), dateInput),
    errorBox,
    el(
      'div',
      { className: 'btn-row' },
      el('button', { type: 'submit', className: 'btn btn-primary', text: 'Saqlash' }),
      el('button', { type: 'button', className: 'btn', text: 'Bekor qilish', onClick: onClose })
    )
  );
}

function renderRainPanel(ctx, field, today, onClose) {
  const dateInput = el('input', { id: 'log-rain-date', type: 'date', value: today, max: today });
  const mmInput = el('input', {
    id: 'log-rain-mm',
    type: 'text',
    inputmode: 'decimal',
    placeholder: 'Masalan: 8',
  });
  const errorBox = el('p', { className: 'field-error', hidden: true });

  return el(
    'form',
    {
      className: 'action-panel',
      novalidate: true,
      onSubmit: (ev) => {
        ev.preventDefault();
        errorBox.hidden = true;
        if (!isValidIsoDate(dateInput.value) || dateInput.value > today) {
          errorBox.textContent = 'To‘g‘ri sanani tanlang (kelajak sanasi mumkin emas).';
          errorBox.hidden = false;
          return;
        }
        const mm = parseDecimal(mmInput.value);
        if (!Number.isFinite(mm) || mm < 0 || mm > 300) {
          errorBox.textContent = 'Yomg‘ir miqdorini 0 dan 300 mm gacha kiriting.';
          errorBox.hidden = false;
          return;
        }
        if (!ctx.addEvent({ fieldId: field.id, date: dateInput.value, type: 'rain', mm })) return;
        ctx.showBanner(
          ctx.isDemo ? 'Namuna uchun yomg‘ir o‘lchovi yozildi.' : 'Yomg‘ir o‘lchovi saqlandi.',
          'ok'
        );
        onClose();
      },
    },
    el(
      'div',
      { className: 'panel-header' },
      el('h2', { className: 'sec-title', text: 'Yomg‘ir o‘lchagich' }),
      el('button', { type: 'button', className: 'btn', text: 'Yopish', onClick: onClose })
    ),
    el('p', {
      className: 'field-hint',
      text: 'Agar dalangizda yomg‘ir o‘lchagich bo‘lsa, tushgan yog‘inni mm da yozing. Yog‘magan bo‘lsa 0 kiriting.',
    }),
    el(
      'div',
      { className: 'field-group' },
      el('label', { for: 'log-rain-mm', text: 'Yog‘gan yomg‘ir' }),
      el('div', { className: 'input-with-unit' }, mmInput, el('span', { className: 'unit-tag', text: 'mm' }))
    ),
    el('div', { className: 'field-group' }, el('label', { for: 'log-rain-date', text: 'Sana' }), dateInput),
    errorBox,
    el(
      'div',
      { className: 'btn-row' },
      el('button', { type: 'submit', className: 'btn btn-primary', text: 'Saqlash' }),
      el('button', { type: 'button', className: 'btn', text: 'Bekor qilish', onClick: onClose })
    )
  );
}

function renderReminderPanel(ctx, field, rec, onClose) {
  const starts = new Map((ctx.model?.shiftPlan ?? []).map(day=>[day.date,day.runs?.[0]?.start]));
  const firstTime = starts.get(rec.perDay?.[0]?.date || rec.date)?.slice(11,16) || '06:00';
  const timeInput = el('input', { id: 'reminder-time', type: 'time', value: firstTime });
  const items =
    rec.status === 'rain_wait'
      ? []
      : Array.isArray(rec.perDay) && rec.perDay.length > 0
        ? rec.perDay.map((p) => ({
            date: p.date,
            hours: Number.isFinite(p.hours) ? p.hours : null,
            m3: Number(p.m3 || 0),
          }))
        : rec.date && rec.volumeM3 > 0
          ? [{ date: rec.date, hours: Number.isFinite(rec.hours) ? rec.hours : null, m3: Number(rec.volumeM3) }]
          : [];

  const canNotify = typeof window !== 'undefined' && 'Notification' in window;
  const notifMsg = el('p', { className: 'field-hint', hidden: true });

  return el(
    'section',
    { className: 'action-panel' },
    el(
      'div',
      { className: 'panel-header' },
      el('h2', { className: 'sec-title', text: 'Eslatma qo‘yish' }),
      el('button', { type: 'button', className: 'btn', text: 'Yopish', onClick: onClose })
    ),
    el('p', {
      className: 'field-hint',
      text: 'Eslatmani telefoningiz kalendari beradi. Reja o‘zgarsa, eski eslatmani o‘chirib yangisini qo‘shing.',
    }),
    ctx.isDemo ? el('p',{className:'note is-warn',text:'Namuna sanalari arxivga tegishli. Kalendar fayli o‘tgan sanaga tushishi mumkin.'}) : null,
    items.some(i=>!i.hours) ? el('p',{className:'field-hint',text:'Sarf noma’lum bo‘lsa, faqat boshlanish eslatmasi saqlanadi.'}) : null,
    items.length === 0
      ? el('p', {
          className: 'note is-info',
          text:
            rec.status === 'rain_wait'
              ? 'Yomg‘ir kutilmoqda — hozircha sug‘orish eslatmasi shart emas.'
              : 'Yaqin kunlarda rejalashtirilgan sug‘orish yo‘q.',
        })
      : el('div', { className: 'field-group' }, el('label', { for: 'reminder-time', text: 'Boshlash vaqti (Toshkent vaqti)' }), timeInput),
    el(
      'div',
      { className: 'btn-stack' },
      el('button', {
        type: 'button',
        className: 'btn btn-primary btn-block',
        disabled: ctx.isDemo || items.length === 0,
        text: 'Kalendar faylini yuklab olish (.ics)',
        onClick: () => {
          try {
            if (ctx.isDemo) return;
            if (!timeInput.value) return ctx.showBanner('Boshlash vaqtini kiriting.', 'error');
            const icsText = buildIcs({
              futureOnly: true,
              cutoff: rec.cutoff,
              fieldId: field.id,
              fieldName: field.name,
              items: items.map(item=>{
                const start=starts.get(item.date);
                return start && timeInput.value===firstTime ? {...item,date:start.slice(0,10),time:start.slice(11,16)} : item;
              }),
              time: timeInput.value || '06:00',
              now: new Date().toISOString(),
            });
            const safe = (field.name || 'dala').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32) || 'dala';
            triggerDownload(`tomchi-${safe}.ics`, icsText, 'text/calendar;charset=utf-8');
            ctx.showBanner('Kalendar fayli yuklandi — uni ochib kalendarga saqlang.', 'ok');
          } catch (error) {
            const messages = {
              past:'Boshlanish vaqti o‘tgan. Keyinroq vaqt tanlang.',
              cutoff:'Ish mavsumdan tashqariga chiqadi. Ertaroq vaqt tanlang yoki rejani qayta hisoblang.',
              overlap:'Ish vaqtlari kesishadi. Boshlash vaqtini tekshiring.',
            };
            ctx.showBanner(messages[error.message] || 'Kalendar faylini yaratib bo‘lmadi.', 'error');
          }
        },
      }),
      canNotify
        ? el('button', {
            type: 'button',
            className: 'btn btn-secondary btn-block',
            disabled: items.length === 0,
            text: 'Brauzer bildirishnomasini sinash',
            onClick: async () => {
              try {
                let perm = Notification.permission;
                if (perm === 'default') perm = await Notification.requestPermission();
                if (perm === 'granted') {
                  const first = items[0];
                  new Notification(`Drip Irrigation: ${field.name}`, {
                    body: `${formatDateUz(first.date)} — ${formatM3(first.m3)}${Number.isFinite(first.hours) ? `, ${hoursText(first.hours)}` : ''}`,
                  });
                  notifMsg.textContent = 'Bildirishnoma yuborildi (faqat ilova ochiq paytda ishlaydi).';
                } else {
                  notifMsg.textContent = 'Ruxsat berilmadi. Kalendar faylidan (.ics) foydalaning.';
                }
                notifMsg.hidden = false;
              } catch {
                notifMsg.textContent = 'Bu brauzerda bildirishnoma ishlamaydi.';
                notifMsg.hidden = false;
              }
            },
          })
        : null
    ),
    notifMsg
  );
}

function renderWhyFold(ctx, rec, field, crop, soil, openPanel, mField) {
  const conf = CONFIDENCE_INFO[rec.confidence] || CONFIDENCE_INFO.medium;
  const area = field.areaHa;
  const row = rec.row || null;
  const lines = [];

  const etcMm = Number.isFinite(rec.etcTodayMm) ? rec.etcTodayMm : row?.etc ?? 0;
  const etcM3 = Number.isFinite(rec.etcTodayM3) ? rec.etcTodayM3 : etcMm * 10 * area;
  lines.push(`Bugun daladan bug‘lanadigan suv: ${formatNum(etcMm, 1)} mm (${formatM3(etcM3)}).`);

  const rainMm = row?.rain ?? 0;
  lines.push(`Yomg‘irning ildizga yetadigan qismi: ${formatNum(rainMm, 1)} mm (${formatM3(rainMm * 10 * area)}).`);

  const crMm = row?.cr ?? 0;
  if (field.gwDepthM === null || field.gwDepthM === undefined) {
    lines.push(UNKNOWN_GROUNDWATER_TEXT);
  } else if (crMm > 0) {
    lines.push(`Sizot suvidan (${groundwaterText(field)}) ko‘tarilgan suv: kuniga ${formatNum(crMm, 2)} mm.`);
  } else {
    lines.push(`Sizot suvi ${groundwaterText(field)} — ildizga sezilarli suv ko‘tarilmaydi.`);
  }

  const eu = field.eu ?? 0.85;
  const lr = crop ? leachingRequirement(field.ecw ?? null, crop.eceThreshold ?? null) : 0;
  lines.push(
    `Tizim samaradorligi: ${formatNum(eu * 100, 0)}%${field.eu === null || field.eu === undefined ? ' (standart taxmin)' : ''}${lr > 0 ? `, sho‘r yuvish ulushi: ${formatNum(lr * 100, 1)}%` : ''}.`
  );

  if (row && Number.isFinite(row.taw) && Number.isFinite(row.drEnd)) {
    const trig = row.trigger ?? row.raw ?? 0;
    const leftMm = Math.max(0, trig - row.drEnd);
    lines.push(
      `Tuproq zaxirasi (${soil ? soil.nameUz : ''}): foydali suv ${formatNum(row.taw, 1)} mm, sarflangan ${formatNum(row.drEnd, 1)} mm, chegaragacha qoldi ${formatNum(leftMm, 1)} mm.`
    );
  }

  const phaseLabel =
    mField?.phaseUz ||
    (mField?.phaseCode && STAGE_UZ[mField.phaseCode]) ||
    (rec.stage && STAGE_UZ[rec.stage]) ||
    null;
  if (phaseLabel) {
    lines.push(`Ekin davri: ${phaseLabel}, mavsumning ${Number.isFinite(rec.dayIndex) ? rec.dayIndex + 1 : 1}-kuni.`);
  }

  const warnings = (Array.isArray(rec.warnings) ? rec.warnings : []).filter(
    (code) => !(rec.status === 'rain_wait' && code === 'stress')
  );
  const improve = Array.isArray(rec.improve) ? rec.improve : [];

  return el(
    'details',
    { className: 'fold' },
    el('summary', { text: 'Nega shunday?' }),
    el(
      'div',
      { className: 'fold-body' },
      el(
        'div',
        { className: 'pill-row' },
        el('span', { className: conf.badgeClass, text: conf.label })
      ),
      el('p', { className: 'field-hint', text: conf.desc }),
      el(
        'ul',
        { className: 'row-list' },
        lines.map((t) => el('li', { className: 'row' }, el('span', { className: 'row-sub', text: t })))
      ),
      warnings.length > 0
        ? el(
            'div',
            { className: 'form-stack' },
            el('h3', { className: 'group-title', text: 'Diqqat qiling' }),
            warnings.map((code) => {
              const info = WARNING_MESSAGES[code] || { severity: 'warn', text: `Ogohlantirish: ${code}.` };
              return el('p', {
                className: `note ${info.severity === 'bad' ? 'is-bad' : 'is-warn'}`,
                text: info.text,
              });
            })
          )
        : null,
      improve.length > 0
        ? el(
            'div',
            { className: 'form-stack' },
            el('h3', { className: 'group-title', text: 'Hisobni aniqroq qilish' }),
            el(
              'ul',
              { className: 'row-list' },
              improve.map((code) => {
                const info = IMPROVE_MESSAGES[code] || {
                  text: 'Qo‘shimcha ma’lumot kiriting.',
                  actionLabel: 'Dalani ochish',
                  target: 'field-gmr',
                };
                return el(
                  'li',
                  { className: 'row row-stack' },
                  el('span', { className: 'row-sub', text: info.text }),
                  el('button', {
                    type: 'button',
                    className: 'btn btn-secondary',
                    text: info.actionLabel,
                    onClick: () => {
                      if (info.target === 'moisture') {
                        openPanel('moisture');
                      } else if (!ctx.isDemo) {
                        ctx.editField(field.id, info.target);
                      } else {
                        ctx.showBanner('Namuna dalani tahrirlab bo‘lmaydi — o‘z dalangizni qo‘shing.', 'info');
                      }
                    },
                  })
                );
              })
            )
          )
        : null
    )
  );
}

function guideLink(ctx) {
  return navList([
    installRow(ctx),
    { icon: 'book', label: 'Qo‘llanma: qanday ishlatiladi?', onClick: () => ctx.navigate('guide') },
  ]);
}

/** Today's evaporation, rain, humidity, sun and wind: shown all year, with or without a crop in the field. */
function renderWeather(ctx, field) {
  const { today, live } = ctx;
  const model = ctx.model || null;
  const rec = model?.rec || null;
  const offSeason = ['before', 'after'].includes(model?.field?.stage);
  const todayUse = model?.todayUse || null;
  const etcM3 = Number.isFinite(todayUse?.etcM3)
    ? todayUse.etcM3
    : Number.isFinite(rec?.etcTodayM3)
      ? rec.etcTodayM3
      : null;
  const etcMmToday = Number.isFinite(todayUse?.etcMm)
    ? todayUse.etcMm
    : Number.isFinite(rec?.etcTodayMm)
      ? rec.etcTodayMm
      : null;
  const et0Today = Number.isFinite(todayUse?.et0)
    ? todayUse.et0
    : Number.isFinite(model?.forecast?.[0]?.et0)
      ? model.forecast[0].et0
      : null;
  const litersM2Today = Number.isFinite(todayUse?.litersPerM2)
    ? todayUse.litersPerM2
    : etcMmToday;
  const yestM3 = Number.isFinite(todayUse?.yesterdayM3) ? todayUse.yesterdayM3 : null;
  const etcHelp = helpControl('etc');
  const sunHelp = helpControl('sun');

  const etDetailParts = [];
  if (offSeason) {
    etDetailParts.push('Yer quruq bo‘lsa, bundan ancha kam bug‘lanadi.');
  } else if (etcMmToday !== null && litersM2Today !== null) {
    etDetailParts.push(`Bu ${formatNum(etcMmToday, 1)} mm, ya’ni har 1 m² dan ${formatNum(litersM2Today, 1)} litr.`);
  }
  if (!offSeason && et0Today !== null) etDetailParts.push(`Havoning bug‘latish kuchi (ET₀): ${formatNum(et0Today, 1)} mm.`);
  const etDetailLine = etDetailParts.join(' ');

  let dayInfo = null;
  if (model && typeof model.day === 'function') {
    try {
      dayInfo = model.day(today);
    } catch {
      dayInfo = null;
    }
  }

  const nowHour = ctx.isDemo ? 14 : (Number.isInteger(model?.nowRow?.hour) ? model.nowRow.hour : currentHourTashkent());
  const hourlyChart =
    dayInfo && Array.isArray(dayInfo.rows) && dayInfo.rows.length > 0
      ? renderHourlyChart({
          rows: dayInfo.rows,
          summary: offSeason ? { ...dayInfo.summary, thirstFrom: null, thirstTo: null } : dayInfo.summary, // no plant, no thirst
          nowHour,
          updatedLine: weatherUpdatedLine(live, ctx.isDemo, today, true),
        })
      : null;

  const summary = dayInfo?.summary || null;
  const forecast0 = Array.isArray(model?.forecast) ? model.forecast[0] : null;
  const sunVal = Number.isFinite(summary?.sunMJ) ? summary.sunMJ : Number.isFinite(forecast0?.sunMJ) ? forecast0.sunMJ : null;
  const rhVal = Number.isFinite(summary?.rhMean) ? summary.rhMean : Number.isFinite(forecast0?.rh) ? forecast0.rh : null;
  const rhLow = Number.isFinite(summary?.rhMin) ? Math.round(summary.rhMin) : null;
  const windVal = Number.isFinite(summary?.windMax) ? summary.windMax : null;

  const rain = forecast0?.source === 'climate' ? null : forecast0; // a climate average is not today's rain
  const rainProb = Number.isFinite(rain?.rainProb) ? `ehtimoli ${Math.round(rain.rainProb)}%` : null;
  const { days7 = null, days30 = null } = model?.pastRain ?? {};
  const mm = (value) => (Number.isFinite(value) ? `${formatNum(value, 1)} mm` : '—');
  const headline = offSeason
    ? et0Today !== null
      ? `Bugun havo daladan ${formatM3(et0Today * 10 * field.areaHa)} gacha suv bug‘lata oladi (${formatNum(et0Today, 1)} mm)`
      : 'Bugungi bug‘lanish hisoblanmadi'
    : etcM3 !== null
      ? `Bugun daladan ${formatNum(etcM3, 1)} m³ suv bug‘lanadi`
      : 'Bugungi bug‘lanish hisoblanmadi';
  const figure = (symbol, label, value, note = null, help = null) => el('div', { className: 'weather-tile' },
    el('span', { className: 'kv-label' }, icon(symbol), el('span', { text: label }), help),
    el('span', { className: 'kv-num', text: value }),
    note ? el('span', { className: 'weather-note num', text: note }) : null);
  const evapMm = offSeason ? et0Today : etcMmToday;

  return el(
    'div',
    { className: 'weather-section' },
    el('h2', { className: 'sec-title', text: 'Bugungi ob-havo' }),
    el(
      'section',
      { className: 'sec weather-card' },
      el(
        'div',
        { className: 'weather-figures' },
        figure('evap', 'Bug‘lanish', mm(evapMm)),
        figure('rain', 'Yomg‘ir', mm(rain?.rain), rainProb),
        figure('drop', 'Havo namligi', rhVal !== null ? `${Math.round(rhVal)}%` : '—', rhLow !== null ? `eng pasti ${rhLow}%` : null),
        figure('sun', 'Quyosh', sunVal !== null ? `${formatNum(sunVal, 1)} MJ/m²` : '—', null, sunHelp.btn),
        figure('wind', 'Shamol', windVal !== null ? `${Math.round(windVal)} km/soat` : '—', 'eng kuchlisi'),
        figure('rain', 'Yomg‘ir, 7 kun', mm(days7), `30 kun: ${mm(days30)}`)
      ),
      sunHelp.panel,
      el(
        'div',
        { className: 'gauge-header' },
        el('p', {
          className: 'evap-line',
          text: headline,
        }),
        offSeason ? null : etcHelp.btn
      ),
      offSeason ? null : etcHelp.panel,
      etDetailLine
        ? el('p', { className: 'row-sub num', text: etDetailLine })
        : null,
      !offSeason && yestM3 !== null
        ? el('p', { className: 'row-sub num', text: `Kecha: ${formatNum(yestM3, 1)} m³` })
        : null,
      el('p', { className: 'field-hint', text: 'Yomg‘ir miqdori ob-havo modelidan. Dalada yomg‘ir o‘lchagich bo‘lsa, o‘sha raqam aniqroq.' })
    ),
    el('section', { className: 'sec' }, hourlyChart
        ? hourlyChart
        : el('p', { className: 'note is-muted', text: 'Soatlik issiqlik uchun internet kerak.' }))
  );
}

function renderOffSeason(ctx, field, crop, stage, dataTimeText) {
  const before = stage === 'before';
  const sowing = crop?.perennial ? null : ctx.model?.sowing;
  const plan = before ? null : field.pendingSeason;
  let nextDate = before ? field.startDate : plan?.startDate ?? sowing?.typicalFrom;
  if (!before && !plan && crop && (!nextDate || sowing.typicalTo < ctx.today)) {
    const year = Number(ctx.today.slice(0, 4));
    const thisYear = `${year}-${crop.defaultStart}`;
    nextDate = thisYear > ctx.today ? thisYear : `${year + 1}-${crop.defaultStart}`;
  }
  const dateLabel = crop?.perennial
    ? before || plan ? 'Kurtak yozish sanasi' : 'Keyingi kurtak yozish taxmini'
    : before || plan ? 'Ekish sanasi' : 'Keyingi ekish taxmini';
  const saline = ['light', 'medium', 'strong'].includes(field.salinity);

  return el(
    'section',
    { className: 'sec sec-decision tone-ok' },
    el('div', { className: 'decision-symbol' }, icon('calendar')),
    el('h1', { className: 'sec-title', text: before ? 'Mavsum boshlanmagan' : plan ? 'Kelgusi mavsum rejalashtirildi' : 'Mavsum tugagan' }),
    el('p', { className: 'row-sub', text: dataTimeText }),
    plan ? el('p', { text: `Ekin: ${CROPS[plan.cropId]?.nameUz ?? '—'}.` }) : null,
    isValidIsoDate(nextDate) ? el('p', { text: `${dateLabel}: ${formatDateFullUz(nextDate)}.` }) : null,
    el('p', { text: before ? 'Ekishdan oldin tuproq namligini tekshiring.' : 'Tuproq holatini tekshirib, dalani keyingi mavsumga tayyorlang.' }),
    saline ? el('p', { className: 'note is-warn', text: 'Qishki sho‘r yuvish muddatini va suv me’yorini mahalliy suv mutaxassisi bilan aniqlang.' }) : null,
    !before && !ctx.isDemo
      ? el('button', {
          type: 'button',
          className: 'btn btn-secondary btn-block',
          text: plan ? 'Kelgusi mavsumni o‘zgartirish' : 'Yangi mavsum sanasini kiritish',
          onClick: () => ctx.editField(field.id, 'field-start', { planned: Boolean(plan) }),
        })
      : null,
    el('p', {
      className: 'note is-info',
      text: 'Dalada ekin yo‘q, shuning uchun sug‘orish kuni chiqmaydi. Bugungi ob-havo pastda. Mavsumda shu yerda sug‘orish kuni, soati va suv hajmi ko‘rinadi.',
    }),
    ctx.isDemo
      ? null
      : el('button', { type: 'button', className: 'btn btn-block', text: 'Yozda qanday bo‘lishini ko‘rish', onClick: () => ctx.enterDemo() })
  );
}

export function renderHome(container, ctx) {
  clear(container);
  const field = ctx.activeField;
  if (!field) {
    container.appendChild(renderEmptyState(ctx));
    return;
  }

  const wrap = el('div', { className: 'view' });
  const today = ctx.today;
  const model = ctx.model || null;
  const live = ctx.live || null;
  const crop = CROPS[field.cropId] || null;
  const soil = SOILS[field.soilId] || null;

  // Demo banner
  if (ctx.isDemo) {
    wrap.appendChild(
      el(
        'section',
        { className: 'sec-strip is-row', 'aria-label': 'Namuna rejimi' },
        el('span', { text: 'Namuna dala: Andijon, g‘o‘za, 1 ga, 15-iyul' }),
        el('button', {
          type: 'button',
          className: 'btn',
          'aria-label': 'Namuna rejimidan chiqish',
          text: 'Chiqish',
          onClick: () => ctx.exitDemo(),
        })
      )
    );
  }

  // The pump box: a fault or a blocked automatic start must not stay hidden on the pump tab.
  const boxSlot = el('div', { id: 'home-box' });
  renderBoxNote(boxSlot, ctx);
  wrap.appendChild(boxSlot);

  if (!ctx.isDemo && ctx.isRegionCentre?.(field.lat,field.lon)) wrap.appendChild(el('div',{className:'sec-strip',text:'Hududiy ob-havo · viloyat markazi. Dala joyini aniqlashtiring.'}));
  // Offline strip
  const rec = model?.rec || null;
  const dataTimeText = ctx.loading && !live?.daily
    ? 'Ob-havo yangilanmoqda…' : weatherUpdatedLine(live, ctx.isDemo, today);
  const isOfflineClimate = !ctx.isDemo && (live?.offline || live?.source === 'climate' || rec?.warnings?.includes('climate_only'));
  if (isOfflineClimate) {
    wrap.appendChild(
      el('div', {
        className: 'sec-strip',
        text: ctx.loading
          ? 'Ob-havo yuklanmoqda — hozircha viloyat o‘rtachasi ko‘rsatildi.'
          : live?.source === 'cache'
          ? 'Internet yo‘q — saqlangan ob-havo ishlatildi.'
          : 'Internet yo‘q — viloyat o‘rtachasi ishlatildi.',
      })
    );
  }

  const stage = model?.field?.stage ??
    (rec?.status === 'before_season' ? 'before' : rec?.status === 'season_ended' ? 'after' : null);
  if (stage === 'before' || stage === 'after') {
    wrap.appendChild(renderOffSeason(ctx, field, crop, stage, dataTimeText));
    wrap.appendChild(el('details',{className:'fold'},el('summary',{text:'Bugungi ob-havo va soatlik grafik'}),renderWeather(ctx,field)));
    wrap.appendChild(guideLink(ctx));
    container.appendChild(wrap);
    return;
  }

  // Error recovery card if engine/model failed
  if (!rec) {
    const errMsg = model?.errors?.rec || 'Hisobni bajarib bo‘lmadi.';
    const isHourFlow = /hours/i.test(errMsg) && /flow/i.test(errMsg);
    const isEu = /\beu\b/i.test(errMsg);
    wrap.appendChild(
      el(
        'section',
        { className: 'sec sec-decision tone-bad' },
        el('div', { className: 'decision-symbol' }, icon('alert')),
        el('h1', { className: 'big', text: isHourFlow ? 'Suv sarfi kerak' : 'Hisobda xatolik' }),
        el('p', {
          className: 'sec-lead',
          text: isHourFlow
            ? 'Tarixda soat bilan yozilgan sug‘orish bor, lekin tizim suv sarfi kiritilmagan.'
            : isEu
              ? 'Tizim samaradorligi 50% dan 100% gacha bo‘lishi kerak.'
              : 'Dala yoki tarix ma’lumotlarini tekshiring.',
        }),
        el('p', { className: 'field-hint', text: errMsg }),
        !ctx.isDemo
          ? el(
              'div',
              { className: 'btn-stack' },
              el('button', {
                type: 'button',
                className: 'btn btn-primary btn-block',
                text: isHourFlow || isEu ? 'Sarfni kiritish' : 'Dalani tahrirlash',
                onClick: () => ctx.editField(field.id, isHourFlow || isEu ? 'field-flow' : null),
              }),
              isHourFlow
                ? el('button', {
                    type: 'button',
                    className: 'btn btn-secondary btn-block',
                    text: 'Tarixni ochish',
                    onClick: () => ctx.navigate('history'),
                  })
                : null
            )
          : null
      )
    );
    container.appendChild(wrap);
    return;
  }

  const running = ctx.pump?.status?.running || null;
  const isPumpRunningHere = Boolean(running && running.fieldId === field.id);
  const verdict = buildVerdictInfo(rec, today, isPumpRunningHere, Boolean(running?.silentSince));
  const showOpenPumpBtn =
    !verdict.isRipeningStop &&
    !isPumpRunningHere &&
    (rec.status === 'overdue' || rec.status === 'irrigate_today') &&
    hasCommissionedPump(ctx.pump, field);
  const gauge = soilGaugeState(rec, verdict);
  const immediateAlerts = collectImmediateAlerts(model, today);

  const panelSlot = el('div', { id: 'home-action-slot' });
  function openPanel(type) {
    clear(panelSlot);
    if (typeof ctx.keepOpen === 'function') ctx.keepOpen(true);
    const close = () => {
      clear(panelSlot);
      if (typeof ctx.keepOpen === 'function') ctx.keepOpen(false);
    };
    if (type === 'irrigate') panelSlot.appendChild(renderIrrigatePanel(ctx, field, rec, today, close));
    else if (type === 'moisture') panelSlot.appendChild(renderMoisturePanel(ctx, field, today, close));
    else if (type === 'rain') panelSlot.appendChild(renderRainPanel(ctx, field, today, close));
    else if (type === 'reminder') panelSlot.appendChild(renderReminderPanel(ctx, field, rec, close));
    panelSlot.scrollIntoView({ behavior: 'auto', block: 'nearest' });
  }

  // 1. Decision band
  const depletionHelp = helpControl('depletion');
  const hasMoistureReading = ctx.events?.some((event) =>
    event.fieldId === field.id && event.type === 'moisture' && !event.assumed &&
    event.date >= field.startDate && event.date <= today
  );
  const lastReading = hasMoistureReading && ctx.events.filter(e=>e.fieldId===field.id && e.type==='moisture' && !e.assumed && e.date<=today).map(e=>e.date).sort().pop();
  const moistureLabel = 'Sug‘orishgacha namlik zaxirasi · hisobiy';

  const target = verdict.showVolume ? renderShiftTargets(model, rec, today) : null;
  const verdictIcon = verdict.isPumpRunning || verdict.isRipeningStop
    ? 'stop' : { bad: 'alert', warn: 'clock', ok: 'check', accent: 'drop' }[verdict.tone];
  const alerts = [
    rec.unmetM3 > 0 ? el('p', { className:'note is-warn', text:'Mavsum tugashiga qadar ' + formatM3(rec.unmetM3) + ' suvni berishga vaqt yetmaydi. Bu hajm jadvalga kiritilmadi.' }) : null,
    immediateAlerts.length > 0
      ? el(
          'div',
          { className: 'form-stack' },
          immediateAlerts.map((a) =>
            el('p', {
              className: `note ${a.severity === 'bad' ? 'is-bad' : a.severity === 'info' ? 'is-info' : 'is-warn'}`,
            }, icon(a.severity === 'info' ? 'drop' : 'alert'), el('span', { text: a.text }))
          )
        )
      : null,
    rec.stage === 'late' && field.cropId === 'cotton' && verdict.showVolume
      ? el('p', {
          className: 'note is-warn',
          text: 'G‘o‘za pishish davrida. Ko‘saklar ochila boshlagan bo‘lsa, sug‘orishdan oldin agronom bilan maslahatlashing.',
        })
      : null,
  ];

  // The start line above already gives the date.
  const leadText = target?.start ? verdict.sub?.replace(/^Boshlash: [^.]+\.\s*/, '') : verdict.sub;

  const decisionChildren = [
    el('div', { className: 'decision-symbol' }, icon(verdictIcon)),
    el('h1', { className: 'big', text: verdict.headline }),
    target?.start,
    leadText ? el('p', { className: 'sec-lead', text: leadText }) : null,
    target?.dose,
    lastReading ? el('p',{className:'row-sub',text:'Tuproq oxirgi marta tekshirilgan: '+formatDateUz(lastReading)}) : null,
    !ctx.isDemo && (!field.waterSource || !hasMoistureReading) ? el('p',{className:'row-sub',text:'Dastlabki hisob. '+(!field.waterSource?'Suv manbasini kiriting. ':'')+(!hasMoistureReading?'Namlikni tekshiring.':'')}) : null,
    // Soil moisture bar
    el(
      'div',
      { className: 'gauge-block' },
      el(
        'div',
        { className: 'gauge-header' },
        el('span', { className: 'gauge-label' }, el('span', { text: moistureLabel }), depletionHelp.btn),
        el('span', { className: 'gauge-reading' },
          gauge.remainingPct === undefined ? null : el('strong', { className: 'moisture-pct num', text: `${gauge.remainingPct}% qoldi` }),
          el('span', { className: `gauge-status ${gauge.cls}` },
            icon(gauge.cls === 'is-wet' ? 'drop' : gauge.cls === 'is-ok' ? 'check' : 'alert'), gauge.text))
      ),
      depletionHelp.panel,
      el(
        'div',
        {
          className: 'gauge-track',
          role: 'meter',
          'aria-label': `${moistureLabel}: ${gauge.text}`,
          'aria-valuemin': '0',
          'aria-valuemax': '100',
          'aria-valuenow': String(gauge.fillPct),
        },
        el('div', { className: `gauge-fill ${gauge.cls}`, style: `width: ${gauge.fillPct}%;` })
      ),
      el('div', { className: 'gauge-scale' }, el('span', { text: 'Quruq' }), el('span', { text: 'Yetarli' }), el('span', { text: 'Ho‘l' })),
      ['is-ok','is-low'].includes(gauge.cls) ? null : el('p', { className: 'row-sub', text: gauge.desc })
    ),
    el('p', { className: 'row-sub decision-updated', text: dataTimeText }),
  ];

  const actions = el(
      'div',
      { className: 'btn-stack home-actions' },
      el('button', {
        type: 'button',
        className: 'btn btn-primary btn-block',
        onClick: () => openPanel('irrigate'),
      }, icon('check'), el('span', { text: 'Sug‘ordim' })),
      showOpenPumpBtn
        ? el('button', {
            type: 'button',
            className: 'btn btn-secondary btn-block',
            text: 'Nasosni ochish',
            onClick: () => ctx.navigate('pump'),
          })
        : null,
      el(
        'div',
        { className: 'btn-row home-secondary' },
        el('button', {
          type: 'button',
          className: 'btn btn-secondary',
          onClick: () => openPanel('moisture'),
        }, icon('soil'), el('span', { text: 'Tuproqni tekshirdim' })),
        ctx.isDemo ? el('span',{className:'field-hint',text:'Namuna sanalari shartli. Kalendar uchun o‘z dalangizni oching.'}) : el('button', {
          type: 'button',
          className: 'btn',
          onClick: () => openPanel('reminder'),
        }, icon('bell'), el('span', { text: 'Eslatma qo‘yish' }))
      ),
      el('button', {
        type: 'button',
        className: 'btn btn-quiet',
        text: 'Yomg‘ir o‘lchagichim bor — yozish',
        onClick: () => openPanel('rain'),
      })
  );

  wrap.appendChild(el('section', { className: `sec sec-decision tone-${verdict.tone}` }, decisionChildren));
  for (const alert of alerts) if (alert) wrap.appendChild(alert);

  wrap.appendChild(actions);
  wrap.appendChild(panelSlot);
  if (target) wrap.appendChild(target.details);

  // 2. Evaporation headline (Override #1) + hourly heat chart + weather figures
  wrap.appendChild(el('details',{className:'fold'},el('summary',{text:'Bugungi ob-havo va soatlik grafik'}),renderWeather(ctx,field)));

  // 3. Crop phase line + due tasks
  const phaseFromList =
    Array.isArray(model?.field?.phases) && model?.field?.phaseCode
      ? model.field.phases.find((p) => p && p.code === model.field.phaseCode)?.nameUz || null
      : null;
  const phaseUz =
    phaseFromList ||
    model?.field?.phaseUz ||
    (model?.field?.phaseCode && STAGE_UZ[model.field.phaseCode]) ||
    (rec.stage && STAGE_UZ[rec.stage]);

  const dueAll = Array.isArray(model?.dueToday) ? model.dueToday.filter((item) => !item.done) : [];
  const dueShown = dueAll.slice(0, 3);

  wrap.appendChild(
    el(
      'section',
      { className: 'sec' },
      el(
        'div',
        { className: 'row' },
        el(
          'div',
          { className: 'row-main' },
          el('span', { text: `Hozirgi davr: ${phaseUz || '—'}` }),
          crop ? el('span', { className: 'row-sub', text: crop.nameUz }) : null
        ),
        el('button', {
          type: 'button',
          className: 'btn btn-secondary',
          text: 'Ekin',
          onClick: () => ctx.navigate('crop'),
        })
      ),
      dueShown.length > 0
        ? el(
            'div',
            { className: 'form-stack' },
            el('h2', { className: 'sec-title', text: 'Bugungi ishlar' }),
            el(
              'ul',
              { className: 'row-list' },
              dueShown.map((item) => {
                const isFertilizer = item.kind === 'fert' || Array.isArray(item.products);
                return el(
                  'li',
                  { className: 'row' },
                  el(
                    'div',
                    { className: 'row-main' },
                    el('span', { text: item.titleUz || item.nameUz || 'Ish' }),
                    item.waterNote ? el('span',{className:'row-sub',text:item.waterNote}) : item.whenUz || item.howUz
                      ? el('span', { className: 'row-sub', text: item.whenUz || item.howUz })
                      : null
                  ),
                  item.waterNote ? el('button',{type:'button',className:'btn',text:'Reja',onClick:()=>ctx.navigate('forecast')}) : el('button', {
                    type: 'button',
                    className: isFertilizer ? 'btn btn-secondary' : 'task-check-btn',
                    'aria-label': `Bajarildi: ${item.titleUz || 'ish'}`,
                    text: isFertilizer ? 'Bajarildi' : '✓',
                    onClick: () => {
                      if (!ctx.addEvent({
                        fieldId: field.id,
                        date: today,
                        type: 'task',
                        taskId: item.id, taskTitle:item.titleUz || item.nameUz,
                      })) return;
                      ctx.showBanner('Ish bajarildi deb belgilandi.', 'ok');
                    },
                  })
                );
              })
            ),
            dueAll.length > 3
              ? el('button', {
                  type: 'button',
                  className: 'btn btn-quiet',
                  text: `Barcha ishlar Ekin bo‘limida (${dueAll.length} ta)`,
                  onClick: () => ctx.navigate('crop'),
                })
              : null
          )
        : null
    )
  );

  // 4. Folded "Nega shunday?" (breakdown, confidence, warnings, improve hints)
  wrap.appendChild(renderWhyFold(ctx, rec, field, crop, soil, openPanel, model?.field));
  wrap.appendChild(guideLink(ctx));

  container.appendChild(wrap);
}
