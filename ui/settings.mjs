import { clear, el, navList, pageHead } from './dom.mjs';
import { applyLook, loadLook, saveLook } from './look.mjs';
import { accountRow } from './account.mjs';
import { installRow } from './install.mjs';

const group = (title) => el('h2', { className: 'sec-title group-head', text: title });

function lookChoice() {
  const buttons = [['classic', 'Klassik'], ['glass', 'Shaffof']].map(([look, text]) => el('button', {
    type: 'button',
    text,
    'aria-pressed': String(loadLook() === look),
    onClick: () => {
      applyLook(saveLook(look));
      for (const button of buttons) button.setAttribute('aria-pressed', String(button.textContent === text));
    },
  }));
  return el('section', { className: 'sec' },
    el('div', { className: 'segmented', role: 'group', 'aria-label': 'Ko‘rinish' }, buttons),
    el('p', { className: 'field-hint', text: '«Klassik» quyoshda aniqroq o‘qiladi. «Shaffof» da pastki menyu oynasimon bo‘ladi.' }));
}

export function renderSettings(container, ctx) {
  clear(container);
  const go = (route) => () => ctx.navigate(route);
  const account = accountRow(ctx);
  container.appendChild(el('div', { className: 'view' },
    pageHead('Sozlamalar'),
    navList([account, installRow(ctx),
      { icon: 'save', tone: 'water', label: 'Zaxira nusxa', sub: 'Telefonni almashtirishdan oldin saqlang', onClick: go('backup') }]),
    group('Ko‘rinish'),
    lookChoice(),
    group('Yordam'),
    navList([
      { icon: 'book', label: 'Qo‘llanma: qanday ishlatiladi?', onClick: go('guide') },
      ctx.isDemo ? null : { icon: 'sun', tone: 'amber', label: 'Namunani ko‘rish', sub: 'Yozgi dala qanday ko‘rinishi', onClick: () => ctx.enterDemo() },
      { icon: 'calc', tone: 'gray', label: 'Tez hisob (dalasiz)', onClick: go('quick') },
      { icon: 'info', tone: 'gray', label: 'Ma’lumot va manbalar', onClick: go('about') },
    ]),
    group('Uskuna'),
    navList([{ icon: 'pump', tone: 'water', label: 'Nasos', sub: 'Nasos yoniga quti o‘rnatilgan bo‘lsa', onClick: go('pump') }]),
    el('p', { className: 'field-hint group-head', role: 'status', text: ctx.offlineText })));
}
