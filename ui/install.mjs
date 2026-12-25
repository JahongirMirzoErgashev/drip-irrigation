import { clear, el, pageHead } from './dom.mjs';

let prompt = null;
let onChange = () => {};
const browser = globalThis.window;
browser?.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  prompt = event;
  onChange();
});
browser?.addEventListener('appinstalled', () => {
  prompt = null;
  onChange();
});
export const onInstallChange = (fn) => { onChange = fn; };

export const isInstalled = () => Boolean(browser?.matchMedia?.('(display-mode: standalone)').matches || globalThis.navigator?.standalone);

/** 'telegram' and other in-app browsers cannot install: the page has to be opened in the real browser first. */
export function phoneKind(agent = globalThis.navigator?.userAgent ?? '', touches = globalThis.navigator?.maxTouchPoints ?? 0) {
  const apple = /iPhone|iPad|iPod/.test(agent) || (/Macintosh/.test(agent) && touches > 1);
  if (/Telegram|Instagram|FBAN|FBAV/i.test(agent) || (/Android/.test(agent) && /; wv\)/.test(agent))) return apple ? 'apple-inside' : 'android-inside';
  return apple ? 'apple' : /Android/.test(agent) ? 'android' : 'computer';
}

export function installRow(ctx) {
  return isInstalled() || browser?.isSecureContext === false ? null
    : { icon: 'phone', label: 'Telefonga o‘rnatish', sub: 'Internetsiz ham ochiladi', onClick: () => ctx.navigate('install') };
}

const STEPS = {
  apple: ['Shu sahifani Safari’da oching.', 'Pastdagi «Ulashish» (Поделиться) tugmasini bosing: kvadratdan chiqqan strelka.', '«Bosh ekranga qo‘shish» («На экран „Домой“») ni tanlang.', '«Qo‘shish» («Добавить») ni bosing.'],
  android: ['Shu sahifani Chrome’da oching.', 'Yuqoridagi uch nuqta ⋮ ni bosing.', '«Ilovani o‘rnatish» («Установить приложение») yoki «Bosh ekranga qo‘shish» («Добавить на гл. экран») ni tanlang.', '«O‘rnatish» («Установить») ni bosing.'],
};

export function renderInstall(container, ctx) {
  clear(container);
  const kind = phoneKind();
  const steps = (name) => el('ol', { className: 'guide-list' }, STEPS[name].map((text) => el('li', { text })));
  const card = (title, ...content) => el('section', { className: 'sec' }, title ? el('h2', { className: 'sec-title', text: title }) : null, content);
  let body;
  if (isInstalled()) {
    body = card(null, el('p', { className: 'note is-ok', text: 'Ilova bu telefonga o‘rnatilgan.' }));
  } else if (prompt) {
    body = card(null,
      el('p', { className: 'sec-lead', text: 'Bir marta bosasiz, ilova bosh ekranda belgi bo‘lib turadi.' }),
      el('button', { type: 'button', className: 'btn btn-primary btn-block', text: 'O‘rnatish', onClick: async () => {
        const event = prompt;
        prompt = null;
        await event.prompt();
        ctx.redraw();
      } }));
  } else if (kind === 'computer') {
    body = [card('iPhone', steps('apple')), card('Android', steps('android'))];
  } else {
    const name = kind.startsWith('apple') ? 'apple' : 'android';
    body = [
      kind.endsWith('-inside') ? el('p', { className: 'note is-warn', text: `Sahifa boshqa ilova ichida ochilgan. Avval menyudan «Brauzerda ochish» ni tanlang (${name === 'apple' ? 'Safari' : 'Chrome'}).` }) : null,
      card(name === 'apple' ? 'iPhone’da' : 'Android’da', steps(name)),
    ];
  }
  container.appendChild(el('div', { className: 'view' }, pageHead('Telefonga o‘rnatish'), body,
    isInstalled() ? null : el('p', { className: 'field-hint', text: 'O‘rnatgach, ilovani bosh ekrandagi belgidan oching va internet bor joyda yarim daqiqa ochiq qoldiring. Dalangizni shu belgidan ochilgan ilovada kiriting.' })));
}
