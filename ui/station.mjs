import { et0Factor, CLIMATE_BY_ID } from '../engine/index.mjs';
import { clear, el, formatNum, isValidIsoDate, parseDecimal } from './dom.mjs';
import { fold } from './ledger.mjs';

export function compareStation(csv) {
  const lines = csv.trim().split(/\r?\n/);
  const columns = lines.shift()?.trim();
  const delimiter = columns?.includes(';') ? ';' : ',';
  if (columns?.split(delimiter).join(',') !== 'sana,viloyat,model,stansiya' || !lines.length)
    throw Error('Ustun nomlarini va satrlarni tekshiring.');
  const groups = new Map(),
    seen = new Set();
  for (const [i, row] of lines.entries()) {
    const [date, region, raw, obs, extra] = row.split(delimiter).map((x) => x.trim());
    const base = parseDecimal(raw),
      actual = parseDecimal(obs);
    if (
      extra != null ||
      !isValidIsoDate(date) ||
      !Object.hasOwn(CLIMATE_BY_ID, region) ||
      !(base >= 0 && actual >= 0 && base <= 40 && actual <= 40) ||
      seen.has(date + region)
    )
      throw Error(i + 2 + '-satrda sana, viloyat yoki qiymat xato, yoxud kun takrorlangan.');
    seen.add(date + region);
    const key = CLIMATE_BY_ID[region].name + ' · ' + date.slice(0, 7);
    const g = groups.get(key) || { key, n: 0, bias: 0, error: 0, corrected: 0, adjustedBias: 0 };
    const d = base - actual,
      adjusted = base * et0Factor(region, +date.slice(5, 7)) - actual;
    g.n++;
    g.bias += d;
    g.error += Math.abs(d);
    g.adjustedBias += adjusted;
    g.corrected += Math.abs(adjusted);
    groups.set(key, g);
  }
  return [...groups.values()].map((g) => ({
    ...g,
    bias: g.bias / g.n,
    adjustedBias: g.adjustedBias / g.n,
    error: g.error / g.n,
    corrected: g.corrected / g.n,
  }));
}
export function stationCheck(ctx) {
  const result = el('div', { className: 'form-stack', 'aria-live': 'polite' });
  const input = el('input', {
    id: 'station-file',
    type: 'file',
    accept: '.csv,text/csv',
    onChange: async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      ctx.keepOpen(true);
      clear(result);
      try {
        if (file.size > 2000000) throw Error('2 MB gacha fayl tanlang.');
        const rows = compareStation(await file.text());
        for (const row of rows) {
          const pair = (a, b) => formatNum(a, 3) + ' → ' + formatNum(b, 3) + ' mm/kun';
          result.appendChild(
            el(
              'div',
              { className: 'note is-info' },
              el(
                'div',
                null,
                el('strong', { text: row.key + ' · ' + row.n + ' kun' }),
                el('p', { text: 'O‘rtacha mutlaq xato ' + pair(row.error, row.corrected) }),
                el('p', { text: 'O‘rtacha og‘ish ' + pair(row.bias, row.adjustedBias) }),
              ),
            ),
          );
        }
      } catch (error) {
        result.textContent = error.message;
      }
    },
  });
  return fold(
    'ET₀ ni stansiya bilan tekshirish',
    el('p', {
      text: 'Bir joy va sana uchun tuzatishsiz model hamda mustaqil stansiya ET₀ qiymatlarini mm/kun birlikda kiriting. Bir viloyat uchun kuniga bitta qator. Misol satri shartli.',
    }),
    el('pre', { text: 'sana,viloyat,model,stansiya\n2026-07-15,andijon,7,6' }),
    el('p', { className: 'field-hint', text: 'Viloyat kodlari · ' + Object.keys(CLIMATE_BY_ID).join(', ') }),
    el('label', { for: 'station-file', text: 'CSV faylni tanlang' }),
    input,
    el('p', {
      className: 'field-hint',
      text: 'Avvalgi → tuzatilgan qiymat. Musbat og‘ish model yuqori baholaganini bildiradi. Fayl qurilmada tahlil qilinadi. Hisob koeffitsiyentlari o‘zgarmaydi.',
    }),
    result,
  );
}
