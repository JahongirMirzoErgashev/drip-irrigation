import { CROPS, compensate, hoursText } from '../engine/index.mjs';
import { clear, el, formatM3, formatLiters, formatNum, helpControl, parseDecimal } from './dom.mjs';

export function renderQuick(container, ctx) {
  clear(container);
  ctx?.keepOpen?.(true);

  const lostInput = el('input', { id: 'q-lost', type: 'text', inputmode: 'decimal', value: '50', placeholder: '50' });
  const rainInput = el('input', { id: 'q-rain', type: 'text', inputmode: 'decimal', value: '0', placeholder: '0' });
  const flowInput = el('input', { id: 'q-flow', type: 'text', inputmode: 'decimal', value: '10', placeholder: '10' });
  const euInput = el('input', { id: 'q-eu', type: 'text', inputmode: 'decimal', value: '90', placeholder: '90' });

  const estAreaInput = el('input', { id: 'q-est-area', type: 'text', inputmode: 'decimal', value: '1', placeholder: '1' });
  const estEt0Input = el('input', { id: 'q-est-et0', type: 'text', inputmode: 'decimal', value: '7', placeholder: '7' });
  const estCropSelect = el(
    'select',
    { id: 'q-est-crop' },
    Object.values(CROPS).map((c) =>
      el('option', { value: c.id, selected: c.id === 'cotton', text: `${c.nameUz} (koeffitsiyent ${formatNum(c.kc[1], 2)})` })
    )
  );
  const estOut = el('p', { className: 'field-hint num' });
  const et0Help = helpControl('et0');

  const resultBox = el('section', { className: 'sec sec-decision tone-accent', 'aria-live': 'polite' });
  const errorBox = el('p', { className: 'field-error', hidden: true });

  function updateEstimate() {
    const area = parseDecimal(estAreaInput.value);
    const et0 = parseDecimal(estEt0Input.value);
    const crop = CROPS[estCropSelect.value];
    if (!Number.isFinite(area) || area <= 0 || !Number.isFinite(et0) || et0 <= 0 || !crop) {
      estOut.textContent = 'Maydon va havoning bug‘latish kuchi uchun musbat raqam kiriting.';
      return null;
    }
    const kcMid = crop.kc[1];
    const m3 = et0 * kcMid * 10 * area;
    estOut.textContent = `Taxminiy kunlik bug‘lanish (gullash davri): ${formatM3(m3)} (${formatLiters(m3)}).`;
    return m3;
  }

  function calculate() {
    errorBox.hidden = true;
    clear(resultBox);

    const lostM3 = parseDecimal(lostInput.value);
    const rainM3 = rainInput.value.trim() === '' ? 0 : parseDecimal(rainInput.value);
    const flowM3h = flowInput.value.trim() === '' ? null : parseDecimal(flowInput.value);
    const euPct = parseDecimal(euInput.value);

    const fail = (msg) => {
      errorBox.textContent = msg;
      errorBox.hidden = false;
      resultBox.appendChild(el('p', { className: 'field-hint', text: 'Natija shu yerda chiqadi.' }));
    };
    if (!Number.isFinite(lostM3) || lostM3 < 0) return fail('Bug‘langan suv hajmini to‘g‘ri kiriting.');
    if (!Number.isFinite(rainM3) || rainM3 < 0) return fail('Yomg‘ir hajmini to‘g‘ri kiriting.');
    if (flowM3h !== null && (!Number.isFinite(flowM3h) || flowM3h <= 0)) return fail('Suv sarfini 0 dan katta kiriting yoki bo‘sh qoldiring.');
    if (!Number.isFinite(euPct) || euPct < 50 || euPct > 100) return fail('Samaradorlikni 50 dan 100 gacha (%) kiriting.');

    let res;
    try {
      res = compensate({ lostM3, rainM3, eu: euPct / 100, lr: 0, flowM3h });
    } catch {
      return fail('Qiymatlarni tekshiring.');
    }

    resultBox.appendChild(el('span', { className: 'row-sub', text: 'Beriladigan suv' }));
    resultBox.appendChild(el('p', { className: 'big num', text: `${formatM3(res.grossM3)}` }));
    resultBox.appendChild(el('p', { className: 'target-line', text: `${res.grossM3>0&&res.grossM3<0.1?'Hajm litrda':formatLiters(res.grossM3)}${res.hours !== null ? ` · ${hoursText(res.hours)}` : ''}` }));
    resultBox.appendChild(
      el('p', {
        className: 'row-sub num',
        text: `Sof ehtiyoj: ${formatM3(res.netM3)}. Samaradorlik: ${formatNum(euPct, 0)}%.${res.hours === null ? ' Soat uchun suv sarfini kiriting.' : ''}`,
      })
    );
  }

  for (const inp of [lostInput, rainInput, flowInput, euInput]) inp.addEventListener('input', calculate);
  for (const inp of [estAreaInput, estEt0Input]) inp.addEventListener('input', updateEstimate);
  estCropSelect.addEventListener('change', updateEstimate);

  container.appendChild(
    el('div', { className: 'view' },
      el('section', { className: 'sec' },
        el('div', { className: 'gauge-header' },
          el('h1', { className: 'sec-title', text: 'Tez hisob' }),
          ctx ? el('button', { type: 'button', className: 'btn', text: 'Dala', onClick: () => ctx.navigate('field') }) : null
        ),
        el('p', { className: 'sec-lead', text: 'Dala qo‘shmasdan ham tez hisoblashingiz mumkin.' }),
        el('div', { className: 'form-stack' },
          el('div', { className: 'field-group' }, el('label', { for: 'q-lost', text: 'Bug‘langan suv' }), el('div', { className: 'input-with-unit' }, lostInput, el('span', { className: 'unit-tag', text: 'm³' }))),
          el('div', { className: 'field-group' }, el('label', { for: 'q-rain', text: 'Tushgan yomg‘ir' }), el('div', { className: 'input-with-unit' }, rainInput, el('span', { className: 'unit-tag', text: 'm³' }))),
          el('div', { className: 'field-group' }, el('label', { for: 'q-flow', text: 'Tizim suv sarfi (ixtiyoriy)' }), el('div', { className: 'input-with-unit' }, flowInput, el('span', { className: 'unit-tag', text: 'm³/soat' }))),
          el('div', { className: 'field-group' }, el('label', { for: 'q-eu', text: 'Tizim samaradorligi' }), el('div', { className: 'input-with-unit' }, euInput, el('span', { className: 'unit-tag', text: '%' })), el('p', { className: 'field-hint', text: 'Yangi tizim odatda 85–90%, eskiroq tizim 70–80%.' }))
        ),
        errorBox
      ),
      resultBox,
      el('details', { className: 'fold' },
        el('summary', { text: 'Bug‘lanishni taxminlash' }),
        el('div', { className: 'fold-body' },
          el('div', { className: 'field-group' }, el('label', { for: 'q-est-area', text: 'Dala maydoni' }), el('div', { className: 'input-with-unit' }, estAreaInput, el('span', { className: 'unit-tag', text: 'gektar' }))),
          el('div', { className: 'field-group' },
            el('div', { className: 'gauge-label' }, el('label', { for: 'q-est-et0', text: 'Havoning kunlik bug‘latish kuchi (ET₀)' }), et0Help.btn),
            et0Help.panel,
            el('div', { className: 'input-with-unit' }, estEt0Input, el('span', { className: 'unit-tag', text: 'mm' }))
          ),
          el('div', { className: 'field-group' }, el('label', { for: 'q-est-crop', text: 'Ekin' }), estCropSelect),
          estOut,
          el('button', {
            type: 'button',
            className: 'btn btn-secondary btn-block',
            text: 'Bug‘lanish katagiga ko‘chirish',
            onClick: () => {
              const val = updateEstimate();
              if (val !== null) {
                lostInput.value = formatNum(val, 5);
                calculate();
                lostInput.scrollIntoView({ behavior: 'auto', block: 'center' });
              }
            },
          })
        )
      )
    )
  );

  updateEstimate();
  calculate();
}
