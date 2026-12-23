import { CROPS, hoursText } from '../engine/index.mjs';
import { renderPlanChart } from './charts.mjs';
import {
  AGREEMENT_INFO,
  clear,
  el,
  formatDateUz,
  formatDayLabelUz,
  formatIntSpaced,
  formatM3,
  formatNum,
  helpControl,
  icon,
  weatherUpdatedLine,
} from './dom.mjs';

function buildAgreementSummary(forecastRows) {
  const realRows = forecastRows.filter((r) => r && r.source && r.source !== 'climate');
  if (realRows.length === 0) {
    return { info: AGREEMENT_INFO.climate, maxSpread: 0, rangeRow: null, maxModels: 0, forecastCount: 0, climateCount: forecastRows.length };
  }
  const order = { poor: 3, fair: 2, single: 1, good: 0 };
  let worstKey = 'good';
  let maxSpread = 0;
  let rangeRow = null;
  let maxModels = 0;
  for (const r of realRows) {
    const key = r.agreement && AGREEMENT_INFO[r.agreement] ? r.agreement : 'single';
    if ((order[key] ?? 0) > (order[worstKey] ?? 0)) worstKey = key;
    // Two models at 0.1 and 0.2 mm agree well enough, whatever the percentage says.
    if (key !== 'good' && Number.isFinite(r.spreadPct) && r.spreadPct > maxSpread) {
      maxSpread = r.spreadPct;
      rangeRow = Number.isFinite(r.et0Min) && Number.isFinite(r.et0Max) ? r : null;
    }
    if (Number.isFinite(r.models) && r.models > maxModels) maxModels = r.models;
  }
  return {
    info: AGREEMENT_INFO[worstKey] || AGREEMENT_INFO.single,
    maxSpread,
    rangeRow,
    maxModels,
    forecastCount: realRows.length,
    climateCount: forecastRows.length - realRows.length,
  };
}

/** Water request amounts: whole m³, one decimal for a small plot, where rounding would swallow the range. */
const requestM3 = (m3) => (m3 < 10 ? formatNum(m3, 1) : formatIntSpaced(m3));

function buildRequestCopyText(field, crop, req) {
  const cropName = crop ? crop.nameUz : field.cropId;
  const fromStr = formatDateUz(req.from);
  const toStr = formatDateUz(req.to);
  return `Suv olish arizasi: ${field.name} (${formatNum(field.areaHa, 2)} ga, ${cropName}). Muddat: ${fromStr}–${toStr}. Kerakli suv: ${requestM3(req.m3)} m³ (ob-havoga qarab ${requestM3(req.lowM3)}–${requestM3(req.highM3)} m³). Maqsad: tomchilatib sug‘orish.`;
}

/** One figure of a forecast day. The label comes first for screen readers, the number is shown above it. */
function dayFigure(label, value) {
  return el('span', { className: 'day-figure' }, el('span', { className: 'day-label', text: label }), ' ', el('strong', { className: 'num', text: value }));
}

export function renderForecast(container, ctx) {
  clear(container);
  const field = ctx.activeField;
  if (!field) {
    container.appendChild(
      el(
        'div',
        { className: 'view' },
        el(
          'section',
          { className: 'sec sec-decision tone-accent' },
          el('h1', { className: 'big', text: '15 kunlik reja' }),
          el('p', { className: 'sec-lead', text: 'Dala qo‘shing — 15 kunlik ob-havo va sug‘orish rejasi shu yerda chiqadi.' }),
          el('button', {
            type: 'button',
            className: 'btn btn-primary btn-block',
            text: 'Yangi dala qo‘shish',
            onClick: () => ctx.goToNewField(),
          })
        )
      )
    );
    return;
  }

  const wrap = el('div', { className: 'view' });
  const model = ctx.model || null;
  const live = ctx.live || null;
  const today = ctx.today;
  const crop = CROPS[field.cropId] || null;
  const forecast = Array.isArray(model?.forecast) ? model.forecast : [];
  const forecastByDate = new Map(forecast.map((r) => [r.date, r]));
  const plan = model?.plan || null;
  const req = model?.request ?? null;
  const needsWater = Number.isFinite(req?.m3) && req.m3 >= 0.05;
  const planDaysList = Array.isArray(plan?.days) ? plan.days.slice(0, 15) : [];
  const agr = buildAgreementSummary(forecast.slice(0, 15));

  const et0Help = helpControl('et0');
  const etcHelp = helpControl('etc');

  // Header & Agreement strip
  wrap.appendChild(
    el(
      'section',
      { className: 'sec sec-decision tone-accent' },
      el(
        'div',
        { className: 'gauge-header' },
        el('h1', { className: 'sec-title', text: 'Keyingi 15 kun' }),
        !ctx.isDemo
          ? el('button', {
              type: 'button',
              className: 'btn',
              disabled: ctx.loading,
              text: ctx.loading ? 'Yuklanmoqda...' : 'Yangilash',
              onClick: () => ctx.refresh(true),
            })
          : null
      ),
      el('p', { className: 'row-sub', text: ctx.loading && !live?.daily ? 'Ob-havo yangilanmoqda…' : weatherUpdatedLine(live, ctx.isDemo, today) }),
      el(
        'div',
        { className: 'pill-row' },
        el('span', { className: `pill ${agr.info.cls}`, text: agr.info.label })
      ),
      el('p', { className: 'field-hint', text: agr.info.desc }),
      agr.maxSpread > 25 && agr.rangeRow
        ? el('p', {
            className: 'note is-warn num',
            text: `Eng katta farq ${formatDateUz(agr.rangeRow.date)} kuni: havoning bug‘latish kuchi (ET₀) ${formatNum(agr.rangeRow.et0Min, 1)} mm dan ${formatNum(agr.rangeRow.et0Max, 1)} mm gacha.`,
          })
        : null,
      live?.offline && planDaysList.length > 0
        ? el('p', { className: 'note is-warn', text: 'Internet yo‘q — saqlangan reja va o‘rtacha iqlim ko‘rsatildi.' })
        : null
    )
  );

  // Without a crop its water use is 0, but the air still takes water from the ground: show that.
  const noCrop = planDaysList.length > 0 && !planDaysList.some((d) => d.etcMm > 0);

  // 15-day mini chart
  if (planDaysList.length > 0) {
    const miniChart = renderPlanChart({
      days: planDaysList.map((d) => {
        const fRow = forecastByDate.get(d.date);
        return { ...d, etcMm: noCrop ? fRow?.et0 : d.etcMm, rain: fRow?.rain };
      }),
      evapLabel: noCrop ? 'Havoning bug‘latish kuchi (mm)' : undefined,
    });
    if (miniChart) {
      wrap.appendChild(
        el(
          'section',
          { className: 'sec' },
          miniChart
        )
      );
    }
  }

  // 15-day compact hairline list
  if (noCrop) {
    wrap.appendChild(el('p', { className: 'note is-info', text: 'Hozir dalada ekin yo‘q, shuning uchun sug‘orish rejasi bo‘sh. Pastda har kungi yomg‘ir, havo namligi va havo qancha suv bug‘lata olishi ko‘rsatilgan.' }));
  }
  if (planDaysList.length === 0) {
    wrap.appendChild(
      el(
        'section',
        { className: 'sec' },
        el('p', { className: 'note is-bad', text: 'Rejani hisoblab bo‘lmadi.' }),
        !ctx.isDemo
          ? el('button', {
              type: 'button',
              className: 'btn btn-secondary btn-block',
              text: 'Qayta yuklash',
              onClick: () => ctx.refresh(true),
            })
          : null
      )
    );
  } else {
    wrap.appendChild(
      el(
        'section',
        { className: 'sec' },
        el(
          'ul',
          { className: 'row-list' },
          planDaysList.map((d) => {
            const fRow = forecastByDate.get(d.date) || null;
            const isToday = d.date === today;
            const irrM3 = Number(d.irrigationM3 ?? d.irrigations) || 0;
            const isIrr = irrM3 > 0;
            const isClimate = (d.source || fRow?.source) === 'climate';
            const cls = ['row forecast-day', isToday ? 'is-today' : '', isIrr ? 'is-irrigate' : ''].filter(Boolean).join(' ');
            const tempText =
              fRow && Number.isFinite(fRow.tmin) && Number.isFinite(fRow.tmax)
                ? `${Math.round(fRow.tmin)} °C / ${Math.round(fRow.tmax)} °C`
                : null;
            const probText =
              fRow && Number.isFinite(fRow.rainProb) ? ` (${Math.round(fRow.rainProb)}%)` : '';
            const rainText = Number.isFinite(fRow?.rain) ? `${formatNum(fRow.rain, 1)} mm` : 'miqdori noma’lum';

            const evapVerb = d.date >= today ? 'Bug‘lanadi' : 'Bug‘landi';

            return el(
              'li',
              { className: cls },
              el(
                'div',
                { className: 'row-main' },
                el('span', { text: formatDayLabelUz(d.date, today) }),
                isIrr ? el('span', { className: 'irr-amount' }, icon('drop'), 'Sug‘orish kuni') : null
              ),
              el(
                'div',
                { className: 'row-side' },
                tempText ? el('span', { className: 'num', text: tempText }) : null,
                isIrr
                  ? el('span', { className: 'irr-amount num', text: formatM3(irrM3) })
                  : null,
                isIrr && Number.isFinite(d.hours)
                  ? el('span', { className: 'row-sub num', text: hoursText(d.hours) })
                  : null
              ),
              el(
                'div',
                { className: 'forecast-day-details' },
                dayFigure(d.etcMm > 0 ? evapVerb : 'Havo bug‘lata oladi', `${formatNum(d.etcMm > 0 ? d.etcMm : fRow?.et0, 1)} mm`),
                dayFigure(`Yomg‘ir${probText}`, rainText),
                Number.isFinite(fRow?.rh) ? dayFigure('Havo namligi', `${Math.round(fRow.rh)}%`) : null,
                isClimate ? el('span', { className: 'pill is-muted', text: 'O‘rtacha iqlim' }) : null
              )
            );
          })
        )
      )
    );
  }

  // Water application (Water Code art. 33)
  if (field.waterSource === 'well') {
    wrap.appendChild(
      el(
        'section',
        { className: 'sec' },
        el('h2', { className: 'sec-title', text: 'Suv arizasi' }),
        el('p', { className: 'note is-ok', text: 'Quduq suvi uchun ariza shart emas.' })
      )
    );
  } else if (needsWater) {
    const copyText = buildRequestCopyText(field, crop, req);
    const fallbackBox = el('textarea', {
      className: 'input copy-area',
      readonly: true,
      hidden: true,
      value: copyText,
      'aria-label': 'Ariza matni',
    });
    const copyBtn = el('button', {
      type: 'button',
      className: 'btn btn-primary btn-block',
      text: 'Ariza matnini nusxalash',
      onClick: async () => {
        try {
          if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
            await navigator.clipboard.writeText(copyText);
            ctx.showBanner('Ariza matni nusxalandi.', 'ok');
            return;
          }
        } catch {
          // Fall through to manual textarea selection
        }
        fallbackBox.hidden = false;
        fallbackBox.focus();
        fallbackBox.select();
        ctx.showBanner('Matnni belgilab nusxalang.', 'info');
      },
    });

    wrap.appendChild(
      el(
        'section',
        { className: 'sec' },
        el('h2', { className: 'sec-title', text: 'Suv arizasi (Suv kodeksi, 33-modda)' }),
        el('p', { className: 'sec-lead', text: 'Suv olishdan 10 kun oldin topshiring.' }),
        el(
          'div',
          { className: 'row' },
          el(
            'div',
            { className: 'row-main' },
            el('span', { text: `${formatDateUz(req.from)} – ${formatDateUz(req.to)}` }),
            el('span', { className: 'row-sub num', text: `1 gektarga: ${formatIntSpaced(req.m3PerHa)} m³` }),
            req.submitBy === today
              ? el('span', { className: 'pill is-warn', text: 'Bugun topshiring' })
              : el('span', { className: 'row-sub', text: `Topshirish muddati: ${formatDateUz(req.submitBy)}` })
          ),
          el(
            'div',
            { className: 'row-side' },
            el('span', { className: 'kv-num', text: `${requestM3(req.m3)} m³` })
          )
        ),
        el('p', {
          className: 'row-sub num',
          text: `Ob-havo o‘zgarsa, kerakli suv ${requestM3(req.lowM3)}–${requestM3(req.highM3)} m³ orasida bo‘ladi (±${req.uncertaintyPct}%).`,
        }),
        req.uncertaintyPct >= 30
          ? el('p', { className: 'note is-warn', text: 'Prognoz kunlari kam — ±30% farq bo‘lishi mumkin.' })
          : null,
        copyBtn,
        fallbackBox
      )
    );
  } else {
    wrap.appendChild(
      el('section', { className: 'sec' },
        el('h2', { className: 'sec-title', text: 'Suv arizasi' }),
        el('p', { className: 'note is-ok', text: 'Bu davr uchun suv so‘rash shart emas.' })
      )
    );
  }

  // Folded model details
  const tenDayForecast = req?.sources?.forecastDays ?? Math.min(10, agr.forecastCount);
  const tenDayClimate = req?.sources?.climateDays ?? Math.max(0, 10 - tenDayForecast);
  const isFerganaValley =
    field.regionId === 'andijon' || field.regionId === 'fargona' || field.regionId === 'namangan';
  const stationNoteText = isFerganaValley
    ? 'Farg‘ona vodiysida ob-havo modellari havoni haqiqiydan quruqroq ko‘rsatadi. Shuning uchun may–avgust oylarida bug‘lanish Farg‘ona meteostansiyasining 1970–2003 yillardagi o‘lchoviga moslab 10–16% kamaytirildi.'
    : 'Bu viloyat uchun stansiya bilan solishtirish topilmadi, bug‘lanish biroz yuqori chiqishi mumkin.';
  wrap.appendChild(
    el(
      'details',
      { className: 'fold' },
      el('summary', { text: 'Model tafsilotlari' }),
      el(
        'div',
        { className: 'fold-body' },
        el('p', {
          className: 'row-sub',
          text: stationNoteText,
        }),
        el('p', {
          className: 'row-sub num',
          text: `Ob-havo manbalari soni: ${agr.maxModels > 0 ? agr.maxModels : (agr.forecastCount > 0 ? 1 : 0)}.`,
        }),
        needsWater ? el('p', {
          className: 'row-sub num',
          text: `10 kunlik ariza oynasida: ${tenDayForecast} kun prognoz, ${tenDayClimate} kun o‘rtacha iqlim.`,
        }) : null,
        needsWater ? el('p', {
          className: 'row-sub',
          text: 'Kamida 4 kun prognoz bo‘lsa ±20%, aks holda ±30% noaniqlik qo‘shiladi.',
        }) : null,
        el('div', { className: 'gauge-label' }, el('span', { text: 'Havoning bug‘latish kuchi (ET₀)' }), et0Help.btn),
        et0Help.panel,
        el('div', { className: 'gauge-label' }, el('span', { text: 'Daladan bug‘langan suv' }), etcHelp.btn),
        etcHelp.panel
      )
    )
  );

  container.appendChild(wrap);
}
