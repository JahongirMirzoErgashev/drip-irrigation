import { el, formatDateUz, formatNum } from './dom.mjs';

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl(tag, attrs = null, ...children) {
  const node = document.createElementNS(SVG_NS, tag);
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
    if (child instanceof Node) {
      node.appendChild(child);
    } else {
      node.appendChild(document.createTextNode(String(child)));
    }
  }
  return node;
}

// Shared tangents keep adjacent segments smooth. Limit each tangent to put
// both Bézier controls in order between the samples, even beside a sharp peak.
function monotonePath(points) {
  const slopes = points.slice(1).map(([x, y], i) => (y - points[i][1]) / (x - points[i][0]));
  const tangents = points.map((_, i) => {
    const left = slopes[i - 1];
    const right = slopes[i];
    if (left === undefined || right === undefined) return left ?? right ?? 0;
    if (left * right <= 0) return 0;
    const mean = 2 * left * right / (left + right);
    return Math.sign(mean) * Math.min(Math.abs(mean), 1.5 * Math.min(Math.abs(left), Math.abs(right)));
  });
  let path = `M${points[0].join(' ')}`;
  for (let i = 1; i < points.length; i += 1) {
    const [x0, y0] = points[i - 1];
    const [x1, y1] = points[i];
    const dx = (x1 - x0) / 3;
    path += ` C${x0 + dx} ${y0 + tangents[i - 1] * dx} ${x1 - dx} ${y1 - tangents[i] * dx} ${x1} ${y1}`;
  }
  return path;
}

function makeHatchPattern(id, fg, bg, step = 6, angle = 45) {
  return svgEl(
    'pattern',
    {
      id,
      patternUnits: 'userSpaceOnUse',
      width: step,
      height: step,
      patternTransform: `rotate(${angle})`,
    },
    svgEl('rect', { width: step, height: step, fill: bg }),
    svgEl('line', { x1: 0, y1: 0, x2: 0, y2: step, stroke: fg, 'stroke-width': 2 })
  );
}

let patternSeq = 0;
function nextPid(prefix) {
  patternSeq += 1;
  return `${prefix}-${patternSeq}`;
}

/**
 * Hourly temperature curve with shaded thirsty hours + thin evaporation bars.
 * Readable at 320px (viewBox width 296 => 14 SVG units >= 14px).
 */
export function renderHourlyChart({ rows, summary, nowHour = null, updatedLine = null }) {
  const list = Array.isArray(rows)
    ? rows.filter((r) => r && Number.isInteger(r.hour) && Number.isFinite(r.temp))
    : [];
  if (list.length === 0) return null;

  const W = 296;
  const H = 136;
  const padL = 50;
  const padR = 8;
  const padT = 18;
  const padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const temps = list.map((r) => r.temp);
  const rawMin = Math.min(...temps);
  const rawMax = Math.max(...temps);
  const tMin = Math.floor(rawMin - 1);
  const tMax = Math.ceil(rawMax + 1);
  const tSpan = Math.max(2, tMax - tMin);

  const et0Vals = list.map((r) => (Number.isFinite(r.et0) && r.et0 > 0 ? r.et0 : 0));
  const et0Max = Math.max(0.2, ...et0Vals);

  const xOf = (hour) => padL + (Math.max(0, Math.min(23, hour)) / 23) * plotW;
  const yTemp = (t) => padT + ((tMax - t) / tSpan) * plotH;
  const baseLine = padT + plotH;

  const hatchId = nextPid('thirst-hatch');
  const heatId = nextPid('hourly-heat');
  const areaId = nextPid('hourly-area');
  const titleId = nextPid('hourly-title');
  const thirstFrom = summary && Number.isInteger(summary.thirstFrom) ? summary.thirstFrom : null;
  const thirstTo = summary && Number.isInteger(summary.thirstTo) ? summary.thirstTo : null;

  const summaryText =
    thirstFrom !== null && thirstTo !== null
      ? `Soatlik harorat ${formatNum(rawMin, 0)} °C dan ${formatNum(rawMax, 0)} °C gacha. Eng chanqoq soatlar: ${String(thirstFrom).padStart(2, '0')}:00–${String(thirstTo).padStart(2, '0')}:00.`
      : `Soatlik harorat ${formatNum(rawMin, 0)} °C dan ${formatNum(rawMax, 0)} °C gacha.`;

  const svg = svgEl(
    'svg',
    {
      class: 'chart-svg',
      viewBox: `0 0 ${W} ${H}`,
      role: 'img',
      'aria-labelledby': titleId,
    },
    svgEl('title', { id: titleId }, summaryText),
    svgEl('defs', null,
      makeHatchPattern(hatchId, 'var(--chart-hatch)', 'var(--warn-bg)', 7, 45),
      svgEl('linearGradient', { id: heatId, x1: 0, x2: 0, y1: padT, y2: baseLine, gradientUnits: 'userSpaceOnUse' },
        svgEl('stop', { offset: 0, 'stop-color': 'var(--chart-hot)' }),
        svgEl('stop', { offset: 0.5, 'stop-color': 'var(--chart-green)' }),
        svgEl('stop', { offset: 1, 'stop-color': 'var(--water)' })),
      svgEl('linearGradient', { id: areaId, x1: 0, x2: 0, y1: padT, y2: baseLine, gradientUnits: 'userSpaceOnUse' },
        svgEl('stop', { offset: 0, 'stop-color': 'var(--chart-green)', 'stop-opacity': 0.2 }),
        svgEl('stop', { offset: 1, 'stop-color': 'var(--water)', 'stop-opacity': 0.03 })))
  );

  // Thirsty hours shaded band.
  if (thirstFrom !== null && thirstTo !== null && thirstTo > thirstFrom) {
    const bx = xOf(thirstFrom);
    const bx2 = xOf(Math.min(23, thirstTo));
    const bw = Math.max(8, bx2 - bx);
    svg.appendChild(
      svgEl('rect', {
        x: bx,
        y: padT,
        width: bw,
        height: plotH,
        rx: 5,
        fill: `url(#${hatchId})`,
      })
    );
  }

  const sorted = [...list].sort((a, b) => a.hour - b.hour);
  const points = sorted.map((r) => [xOf(r.hour), yTemp(r.temp)])
    .filter(([x], i, all) => i === 0 || x !== all[i - 1][0]);
  const curve = monotonePath(points);
  svg.appendChild(svgEl('path', {
    d: `${curve} L${points.at(-1)[0]} ${baseLine} H${points[0][0]} Z`,
    fill: `url(#${areaId})`,
  }));

  // Thin evaporation bars along bottom (up to 42% of plot height)
  const barMaxH = plotH * 0.42;
  for (const r of list) {
    const v = Number.isFinite(r.et0) && r.et0 > 0 ? r.et0 : 0;
    if (v <= 0) continue;
    const bh = Math.max(2, (v / et0Max) * barMaxH);
    svg.appendChild(
      svgEl('rect', {
        x: xOf(r.hour) - 2.2,
        y: baseLine - bh,
        width: 4.4,
        height: bh,
        rx: 2,
        fill: 'var(--chart-evap)',
      })
    );
  }

  // Baseline axis
  svg.appendChild(
    svgEl('line', {
      x1: padL,
      y1: baseLine,
      x2: W - padR,
      y2: baseLine,
      stroke: 'var(--chart-axis)',
      'stroke-width': 1.5,
    })
  );

  // The vertical gradient follows the actual temperature of each point.
  svg.appendChild(
    svgEl('path', {
      d: curve,
      fill: 'none',
      stroke: `url(#${heatId})`,
      'stroke-width': 3,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    })
  );
  const peak = sorted.find((row) => row.temp === rawMax);
  const peakX = xOf(peak.hour);
  const peakY = yTemp(peak.temp);
  svg.appendChild(svgEl('rect', {
    x: peakX - 4, y: peakY - 4, width: 8, height: 8, rx: 1,
    transform: `rotate(45 ${peakX} ${peakY})`,
    fill: 'var(--chart-hot)', stroke: 'var(--paper)', 'stroke-width': 1.5,
  }));

  // Current hour dot marker
  if (Number.isInteger(nowHour)) {
    const match = sorted.find((r) => r.hour === nowHour);
    if (match) {
      const x = xOf(match.hour);
      svg.appendChild(svgEl('line', {
        x1: x, x2: x, y1: padT, y2: baseLine,
        stroke: 'var(--water)', 'stroke-width': 1, 'stroke-dasharray': '3 4',
      }));
      svg.appendChild(
        svgEl('circle', {
          cx: xOf(match.hour),
          cy: yTemp(match.temp),
          r: 6,
          fill: match === peak ? 'none' : 'var(--water)',
          stroke: match === peak ? 'var(--water)' : 'var(--paper)',
          'stroke-width': 2,
        })
      );
    }
  }

  // Y labels (min & max only, 14px)
  svg.appendChild(
    svgEl(
      'text',
      {
        x: 0,
        y: padT + 10,
        fill: 'var(--ink-2)',
        'font-size': 16,
        'font-weight': 700,
      },
      `${formatNum(rawMax, 0)} °C`
    )
  );
  svg.appendChild(
    svgEl(
      'text',
      {
        x: 0,
        y: baseLine - 2,
        fill: 'var(--ink-2)',
        'font-size': 16,
        'font-weight': 700,
      },
      `${formatNum(rawMin, 0)} °C`
    )
  );

  // Max 4 X-axis labels at 14px
  for (const h of [0, 6, 12, 18]) {
    svg.appendChild(
      svgEl(
        'text',
        {
          x: xOf(h),
          y: H - 5,
          fill: 'var(--ink-2)',
          'font-size': 16,
          'font-weight': 700,
          'text-anchor': h === 0 ? 'start' : 'middle',
        },
        String(h).padStart(2, '0')
      )
    );
  }

  return el(
    'figure',
    { className: 'chart-fig' },
    updatedLine ? el('p', { className: 'row-sub', text: updatedLine }) : null,
    svg,
    el(
      'figcaption',
      { className: 'chart-legend' },
      thirstFrom !== null && thirstTo !== null
        ? el(
            'span',
            { className: 'legend-item' },
            el('strong', {
              text: `Eng chanqoq soatlar: ${String(thirstFrom).padStart(2, '0')}:00–${String(thirstTo).padStart(2, '0')}:00`,
            })
          )
        : null,
      el(
        'span',
        { className: 'legend-item' },
        el('span', { className: 'swatch swatch-evap', 'aria-hidden': 'true' }),
        el('span', { text: 'Bug‘lanish ustunlari' })
      )
    )
  );
}

/**
 * 15-day mini bar chart: evaporation, rain, and irrigation day triangles.
 */
export function renderPlanChart({ days, evapLabel = 'Bug‘lanish (mm)' }) {
  const list = Array.isArray(days) ? days.slice(0, 15) : [];
  if (list.length === 0) return null;

  const W = 296;
  const H = 140;
  const padL = 26;
  const padR = 6;
  const padT = 22;
  const padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const baseLine = padT + plotH;

  const evapVals = list.map((d) => (Number.isFinite(d.etcMm) ? Math.max(0, d.etcMm) : 0));
  const rainVals = list.map((d) => (Number.isFinite(d.rain) ? Math.max(0, d.rain) : 0));
  const maxVal = Math.max(2, ...evapVals, ...rainVals);

  const step = plotW / list.length;
  const barW = Math.max(5, Math.min(11, step * 0.44));
  const titleId = nextPid('plan-title');
  const rainHatchId = nextPid('rain-hatch');

  const irrCount = list.filter((d) => (Number(d.irrigationM3 ?? d.irrigations) || 0) > 0).length;
  const summaryText = `Keyingi ${list.length} kun: eng ko‘p bug‘lanish ${formatNum(Math.max(...evapVals), 1)} mm, jami sug‘orish kunlari: ${irrCount} ta.`;

  const svg = svgEl(
    'svg',
    {
      class: 'chart-svg',
      viewBox: `0 0 ${W} ${H}`,
      role: 'img',
      'aria-labelledby': titleId,
    },
    svgEl('title', { id: titleId }, summaryText),
    svgEl('defs', null, makeHatchPattern(rainHatchId, 'var(--paper)', 'var(--water)', 4, 45))
  );

  // Baseline
  svg.appendChild(
    svgEl('line', {
      x1: padL,
      y1: baseLine,
      x2: W - padR,
      y2: baseLine,
      stroke: 'var(--chart-axis)',
      'stroke-width': 1.5,
    })
  );

  list.forEach((d, idx) => {
    const cx = padL + idx * step + step / 2;
    const ev = Number.isFinite(d.etcMm) ? Math.max(0, d.etcMm) : 0;
    const rn = Number.isFinite(d.rain) ? Math.max(0, d.rain) : 0;
    const isIrr = (Number(d.irrigationM3 ?? d.irrigations) || 0) > 0;

    if (ev > 0) {
      const h = Math.max(2, (ev / maxVal) * (plotH - 6));
      svg.appendChild(
        svgEl('rect', {
          x: cx - barW - 0.5,
          y: baseLine - h,
          width: barW,
          height: h,
          fill: 'var(--chart-evap)',
          rx: 2.5,
        })
      );
    }

    if (rn > 0) {
      const h = Math.max(4, (rn / maxVal) * (plotH - 6));
      svg.appendChild(
        svgEl('rect', {
          x: cx + 0.5,
          y: baseLine - h,
          width: barW,
          height: h,
          fill: `url(#${rainHatchId})`,
          rx: 2.5,
        })
      );
    }

    // Irrigation day marker: solid triangle pointing down at top + thick bottom rail
    if (isIrr) {
      svg.appendChild(
        svgEl('polygon', {
          points: `${cx - 5},6 ${cx + 5},6 ${cx},16`,
          fill: 'var(--ok-border)',

        })
      );
      svg.appendChild(
        svgEl('line', {
          x1: cx - step * 0.4,
          y1: baseLine + 2,
          x2: cx + step * 0.4,
          y2: baseLine + 2,
          stroke: 'var(--ok-border)',
          'stroke-width': 3.5,
        })
      );
    }
  });

  // Y max & 0 labels
  svg.appendChild(
    svgEl(
      'text',
      { x: 0, y: padT + 10, fill: 'var(--ink-2)', 'font-size': 16, 'font-weight': 700 },
      String(Math.round(maxVal))
    )
  );
  svg.appendChild(
    svgEl(
      'text',
      { x: 0, y: baseLine, fill: 'var(--ink-2)', 'font-size': 16, 'font-weight': 700 },
      '0'
    )
  );

  // Max 3 X-axis labels (start, middle, end) in short Uzbek form
  const idxs = [0, Math.floor((list.length - 1) / 2), list.length - 1];
  const uniqueIdxs = [...new Set(idxs)];
  for (const i of uniqueIdxs) {
    const cx = padL + i * step + step / 2;
    const shortDate = list[i].date ? formatDateUz(list[i].date).replace(/(-\p{L}{3})\p{L}{3,}$/u, '$1.') : String(i + 1);
    svg.appendChild(
      svgEl(
        'text',
        {
          x: cx,
          y: H - 5,
          fill: 'var(--ink-2)',
          'font-size': 16,
          'font-weight': 700,
          'text-anchor': i === 0 ? 'start' : i === list.length - 1 ? 'end' : 'middle',
        },
        shortDate
      )
    );
  }

  return el(
    'figure',
    { className: 'chart-fig' },
    svg,
    el(
      'figcaption',
      { className: 'chart-legend' },
      el('span', { className: 'legend-item' }, el('span', { className: 'swatch swatch-evap', 'aria-hidden': 'true' }), el('span', { text: evapLabel })),
      el('span', { className: 'legend-item' }, el('span', { className: 'swatch swatch-rain', 'aria-hidden': 'true' }), el('span', { text: 'Yomg‘ir (mm)' })),
      el('span', { className: 'legend-item' }, el('span', { className: 'swatch swatch-irr', 'aria-hidden': 'true' }), el('span', { text: 'Sug‘orish kuni' }))
    ),
    el('p', { className: 'sr-only', text: summaryText })
  );
}

/**
 * Stacked horizontal soil composition bar (Sand, Silt, Clay, optional Stones).
 */
export function renderSoilBar({ sand, silt, clay, stonePct = 0 }) {
  const s = Number.isFinite(Number(sand)) ? Math.max(0, Number(sand)) : 0;
  const si = Number.isFinite(Number(silt)) ? Math.max(0, Number(silt)) : 0;
  const c = Number.isFinite(Number(clay)) ? Math.max(0, Number(clay)) : 0;
  const st = Number.isFinite(Number(stonePct)) ? Math.max(0, Number(stonePct)) : 0;
  const soilSum = s + si + c;
  if (soilSum <= 0) return null;

  const W = 296;
  const H = 36;
  // Sand, silt and clay are shares of the fine earth (100 % together); stones are a share of the whole soil.
  const fine = (100 - Math.min(st, 100)) / soilSum;
  const stoneHatchId = nextPid('stone-hatch');
  const titleId = nextPid('soil-title');
  const parts = [
    { key: 'sand', label: 'Qum', pct: s, share: s * fine, fill: 'var(--soil-sand)' },
    { key: 'silt', label: 'Chang', pct: si, share: si * fine, fill: 'var(--soil-silt)' },
    { key: 'clay', label: 'Gil', pct: c, share: c * fine, fill: 'var(--soil-clay)' },
    { key: 'stone', label: 'Tosh (alohida)', pct: st, share: Math.min(st, 100), fill: `url(#${stoneHatchId})` },
  ].filter((p) => p.share > 0);

  const summary = parts.map((p) => `${p.label} ${formatNum(p.pct, 0)}%`).join(', ');

  const svg = svgEl(
    'svg',
    {
      class: 'chart-svg',
      viewBox: `0 0 ${W} ${H}`,
      role: 'img',
      'aria-labelledby': titleId,
    },
    svgEl('title', { id: titleId }, `Tuproq tarkibi: ${summary}`),
    svgEl('defs', null, makeHatchPattern(stoneHatchId, 'var(--soil-stone)', 'var(--surface-muted)', 6, 45))
  );

  let x = 1;
  // A thin part stays visible, the whole bar keeps its length.
  const widths = parts.map((p) => Math.max(1.5, p.share));
  const scale = (W - 2) / widths.reduce((sum, width) => sum + width, 0);
  parts.forEach((p, i) => {
    const w = widths[i] * scale;
    svg.appendChild(
      svgEl('rect', {
        x,
        y: 6,
        width: w,
        height: 24,
        fill: p.fill,
        stroke: 'currentColor',
        'stroke-width': 1,
        rx: 4,
      })
    );
    x += w;
  });

  const legend = el(
    'figcaption',
    { className: 'chart-legend' },
    parts.map((p) =>
      el(
        'span',
        { className: 'legend-item' },
        el('span', { className: `swatch swatch-${p.key}`, 'aria-hidden': 'true' }),
        el('span', { className: 'num', text: `${p.label}: ${formatNum(p.pct, 0)}%` })
      )
    )
  );

  return el('figure', { className: 'chart-fig' }, svg, legend,
    st > 0 && st < 100
      ? el('p', { className: 'field-hint', text: 'Qum, chang va gil birga 100%. Tosh — butun tuproqdagi ulushi.' })
      : null);
}

/**
 * Horizontal season progress track (4 crop phases + current day marker).
 */
export function renderSeasonTrack({ stageDays, stage, progress = 0, phaseLabels = null }) {
  const days =
    Array.isArray(stageDays) && stageDays.length === 4 && stageDays.every((d) => d > 0)
      ? stageDays
      : [30, 40, 45, 30];
  const total = days.reduce((a, b) => a + b, 0);
  const clamped = Math.max(0, Math.min(1, Number.isFinite(Number(progress)) ? Number(progress) : 0));

  const W = 296;
  const H = 64;
  const barY = 26;
  const barH = 18;
  const titleId = nextPid('season-title');
  const fills = ['var(--surface-muted)', 'var(--accent-soft)', 'var(--chart-green)', 'var(--phase-late)'];
  const stageKeys = ['ini', 'dev', 'mid', 'late'];

  const summary =
    stage === 'before'
      ? 'Mavsum hali boshlanmagan.'
      : stage === 'after'
        ? 'Mavsum tugagan.'
        : `Mavsumning ${Math.round(clamped * 100)}% qismi o‘tdi.`;

  const svg = svgEl(
    'svg',
    {
      class: 'chart-svg',
      viewBox: `0 0 ${W} ${H}`,
      role: 'img',
      'aria-labelledby': titleId,
    },
    svgEl('title', { id: titleId }, summary)
  );

  let x = 2;
  const innerW = W - 4;
  days.forEach((d, idx) => {
    const w = (d / total) * innerW;
    svg.appendChild(
      svgEl('rect', {
        x,
        y: barY,
        width: Math.max(1, w - 2),
        height: barH,
        fill: fills[idx],
        rx: 5,
      })
    );
    svg.appendChild(
      svgEl(
        'text',
        {
          x: x + w / 2,
          y: barY + barH + 16,
          fill: 'var(--ink)',
          'font-size': 16,
          'font-weight': stage === stageKeys[idx] ? 800 : 600,
          'text-anchor': 'middle',
        },
        String(idx + 1)
      )
    );
    x += w;
  });

  // Current day pin marker (triangle + circle)
  const mx = 2 + clamped * innerW;
  if (stage !== 'before') {
    svg.appendChild(
      svgEl('polygon', {
        points: `${mx - 7},4 ${mx + 7},4 ${mx},20`,
        fill: 'var(--ink)',
      })
    );
    svg.appendChild(
      svgEl('line', {
        x1: mx,
        y1: barY - 2,
        x2: mx,
        y2: barY + barH + 2,
        stroke: 'var(--ink)',
        'stroke-width': 3,
      })
    );
  }

  const names = Array.isArray(phaseLabels) && phaseLabels.length === 4
    ? phaseLabels
    : ['Boshlanish', 'Rivojlanish', 'Gullash', 'Pishish'];

  return el(
    'figure',
    { className: 'chart-fig track' },
    svg,
    el(
      'figcaption',
      { className: 'chart-legend' },
      names.map((n, i) =>
        el('span', {
          className: 'legend-item',
          text: `${i + 1}: ${n}`,
        })
      )
    )
  );
}

/**
 * Cotton-wool wick ("paxta") illustration for groundwater capillary rise:
 * state = 'none' | 'weak' | 'good'.
 */
export function renderCottonWick({ state = 'none', gwDepthM = null, gwText = null, salinity = null }) {
  const safeState = state === 'good' || state === 'weak' ? state : 'none';
  const W = 296;
  const H = 136;
  const titleId = nextPid('wick-title');
  const gravelId = nextPid('gravel-pat');
  const isSalty = salinity === 'medium' || salinity === 'strong';

  const caption =
    safeState === 'good'
      ? 'Suv pastdan yaxshi ko‘tariladi'
      : safeState === 'weak'
        ? 'Suv pastdan kam ko‘tariladi'
        : 'Suv pastdan ko‘tarilmaydi';

  const detail =
    safeState === 'good'
      ? isSalty
        ? 'Diqqat: sizot suvi sho‘r bo‘lsa, ko‘tarilayotgan suv tuzni ildizga olib chiqadi.'
        : 'Sizot suvi ildiz zonasigacha ko‘tarilib, ekinni qisman namlaydi.'
      : safeState === 'weak'
        ? 'Qatlamlar yoki chuqurlik sababli namlik yuqoriga sekin va kam chiqadi.'
        : 'Sizot suvi chuqur yoki orada shag‘al/qum qatlami bor — ildizga yetmaydi.';

  const svg = svgEl(
    'svg',
    {
      class: 'chart-svg',
      viewBox: `0 0 ${W} ${H}`,
      role: 'img',
      'aria-labelledby': titleId,
    },
    svgEl('title', { id: titleId }, `${caption}. ${detail}`),
    svgEl('defs', null, makeHatchPattern(gravelId, 'var(--chart-axis)', 'var(--surface-muted)', 7, -45))
  );

  // Outer soil cross-section frame
  svg.appendChild(
    svgEl('rect', {
      x: 2,
      y: 2,
      width: W - 4,
      height: H - 4,
      rx: 8,
      fill: 'var(--canvas)',
    })
  );

  // Top soil band (root zone)
  svg.appendChild(
    svgEl('rect', {
      x: 4,
      y: 4,
      width: W - 8,
      height: 44,
      rx: 6,
      fill: 'var(--soil-layer)',

    })
  );

  // Groundwater band at bottom
  const waterY = safeState === 'good' ? 84 : safeState === 'weak' ? 92 : 98;
  svg.appendChild(
    svgEl('rect', {
      x: 4,
      y: waterY,
      width: W - 8,
      height: H - waterY - 4,
      rx: 6,
      fill: 'var(--water-soft)',

    })
  );
  // Subtle wave line
  svg.appendChild(
    svgEl('path', {
      d: `M12 ${waterY + 9} Q34 ${waterY + 4} 56 ${waterY + 9} T100 ${waterY + 9} T144 ${waterY + 9} T188 ${waterY + 9} T232 ${waterY + 9} T276 ${waterY + 9}`,
      fill: 'none',
      stroke: 'var(--water)',
      'stroke-width': 1.5,
    })
  );

  // Middle band: gravel gap for 'none', layered bar for 'weak', moist soil for 'good'
  if (safeState === 'none') {
    svg.appendChild(
      svgEl('rect', {
        x: 4,
        y: 52,
        width: W - 8,
        height: 36,
        fill: `url(#${gravelId})`,
        rx: 6,
      })
    );
    svg.appendChild(
      svgEl(
        'text',
        {
          x: 112,
          y: 75,
          fill: 'var(--ink)',
          'font-size': 16,
          'font-weight': 700,
        },
        'Uzilish / quruq'
      )
    );
  } else if (safeState === 'weak') {
    svg.appendChild(
      svgEl('line', {
        x1: 8,
        y1: 70,
        x2: W - 8,
        y2: 70,
        stroke: 'var(--chart-axis)',
        'stroke-width': 2.5,
        'stroke-dasharray': '8,4',
      })
    );
  }

  // Fluffy cotton-wool wick ("paxta") on the left side
  const wickBottom = safeState === 'good' ? waterY + 14 : safeState === 'weak' ? waterY + 2 : 52;
  const wickFill = safeState === 'good' ? 'var(--wick-wet)' : safeState === 'weak' ? 'var(--wick-damp)' : 'var(--paper)';
  svg.appendChild(
    svgEl('rect', {
      x: 40,
      y: 26,
      width: 34,
      height: wickBottom - 26,
      rx: 16,
      fill: wickFill,
    })
  );
  // Cotton puffs on top
  for (const [cx, cy, r] of [
    [46, 28, 10],
    [57, 22, 11],
    [68, 28, 10],
  ]) {
    svg.appendChild(
      svgEl('circle', {
        cx,
        cy,
        r,
        fill: 'var(--paper)',

      })
    );
  }

  // Upward arrows showing moisture rise
  if (safeState === 'good') {
    for (const ax of [57, 88]) {
      svg.appendChild(
        svgEl('line', {
          x1: ax,
          y1: waterY + 2,
          x2: ax,
          y2: 40,
          stroke: 'var(--water)',
          'stroke-width': 2.5,
          'stroke-dasharray': '5,3',
        })
      );
      svg.appendChild(
        svgEl('polygon', {
          points: `${ax - 5},45 ${ax + 5},45 ${ax},34`,
          fill: 'var(--water)',
        })
      );
    }
    if (isSalty) {
      svg.appendChild(
        svgEl('text', { x: 108, y: 70, fill: 'var(--bad-ink)', 'font-size': 16, 'font-weight': 800 }, 'Tuz xavfi!')
      );
    }
  } else if (safeState === 'weak') {
    svg.appendChild(
      svgEl('line', {
        x1: 57,
        y1: waterY - 2,
        x2: 57,
        y2: 56,
        stroke: 'var(--chart-green)',
        'stroke-width': 2,
        'stroke-dasharray': '4,4',
      })
    );
    svg.appendChild(
      svgEl('polygon', {
        points: '52,60 62,60 57,50',
        fill: 'var(--chart-green)',
      })
    );
  }

  // Plain labels >= 14px
  svg.appendChild(
    svgEl('text', { x: 112, y: 31, fill: 'var(--ink)', 'font-size': 16, 'font-weight': 700 }, 'Ildiz qatlami')
  );
  const depth = Number.isFinite(gwDepthM) ? gwText ?? `${formatNum(gwDepthM, 1)} m` : null;
  svg.appendChild(
    svgEl('text', { x: 16, y: waterY + 29, fill: 'var(--water)', 'font-size': 16, 'font-weight': 800 },
      depth ? 'Sizot suvi: ' : 'Sizot suvi',
      depth)
  );

  return el(
    'figure',
    { className: 'chart-fig' },
    svg,
    el(
      'figcaption',
      { className: 'field-hint' },
      el('strong', { text: caption }),
      ' — ',
      detail
    )
  );
}

/**
 * Helper to show short Uzbek date label inside SVG-adjacent summaries.
 */
export { formatDateUz };
