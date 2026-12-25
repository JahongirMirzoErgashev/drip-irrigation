import { accountMessage } from './account-client.mjs';
import { clear, el, formatClockUz, formatDateUz, pageHead, tashkentDateFromIso } from './dom.mjs';

const PROBLEMS = {
  signed_out: 'Hisobdan chiqilgan. Qayta kiring.',
  copy: 'Hisobdagi nusxani o‘qib bo‘lmadi. Ilovani yangilab, qayta urinib ko‘ring. Telefondagi yozuvlar joyida.',
  phone: 'Telefon xotirasiga saqlab bo‘lmadi. Joy bo‘shatib, qayta urinib ko‘ring.',
  offline: 'Internet yo‘q. Ulangach o‘zi saqlanadi.',
  too_big: 'Yozuvlar juda ko‘p, hisobga sig‘madi. Faylga zaxira nusxa oling.',
  server: 'Hisob xizmati javob bermadi. Keyinroq o‘zi qayta urinadi.',
};

function savedLine(account) {
  if (account.status === 'saving') return 'Saqlanmoqda…';
  if (account.status === 'choose') return 'Tanlov kerak';
  if (account.status === 'problem') return account.problem === 'offline' ? 'Internet kutilmoqda' : 'Saqlanmadi';
  if (!account.savedAt) return '';
  return `Saqlandi: ${formatDateUz(tashkentDateFromIso(account.savedAt))}, ${formatClockUz(account.savedAt)}`;
}

/** Row on the settings page; null while no account server is set. */
export function accountRow(ctx) {
  const { account } = ctx;
  if (!account?.available) return null;
  return account.email
    ? { icon: 'person', label: account.email, sub: savedLine(account), onClick: () => ctx.navigate('account') }
    : { icon: 'person', label: 'Hisobga kirish', sub: 'Yozuvlar yo‘qolmaydi, yangi telefonda qaytadi', onClick: () => ctx.navigate('account') };
}

export function renderAccount(container, ctx) {
  clear(container);
  const { account } = ctx;
  const view = el('div', { className: 'view' }, pageHead('Hisob'));
  container.appendChild(view);
  if (!account?.available) {
    view.appendChild(el('p', { className: 'note is-info', text: 'Hisob xizmati hali ulanmagan. Yozuvlarni «Sozlamalar» → «Zaxira nusxa» orqali saqlang.' }));
  } else if (ctx.isDemo) {
    view.appendChild(el('p', { className: 'note is-warn', text: 'Avval namunadan chiqing.' }));
  } else if (!account.email) {
    renderLogin(view, ctx);
  } else if (account.waiting === 'both' || account.waiting === 'phone') {
    renderChoice(view, ctx);
  } else {
    renderSignedIn(view, ctx);
  }
}

function form(ctx, { fields, submit, run }) {
  const problem = el('p', { className: 'field-error', role: 'alert', hidden: true });
  const button = el('button', { type: 'submit', className: 'btn btn-primary btn-block', text: submit });
  return el('form', {
    className: 'sec',
    novalidate: true,
    onInput: () => ctx.keepOpen(true), // a weather update must not wipe what is being typed
    onSubmit: async (event) => {
      event.preventDefault();
      if (button.disabled) return;
      button.disabled = true;
      problem.hidden = true;
      const reply = await run();
      button.disabled = false;
      if (reply?.ok) {
        ctx.keepOpen(false);
        ctx.redraw();
        return;
      }
      problem.textContent = accountMessage(reply?.error);
      problem.hidden = false;
    },
  }, fields, problem, button);
}

function renderLogin(view, ctx) {
  const { account } = ctx;
  if (account.problem) view.appendChild(el('p', { className: 'note is-warn', text: PROBLEMS[account.problem] ?? accountMessage(account.problem) }));
  if (!account.draft.sent) {
    const email = el('input', { id: 'account-email', type: 'email', className: 'input', autocomplete: 'email', inputmode: 'email', autocapitalize: 'none', placeholder: 'ism@gmail.com', value: account.draft.email });
    view.appendChild(form(ctx, {
      fields: [
        el('p', { className: 'sec-lead', text: 'Emailingizni yozing. Unga 6 xonali kod boradi. Parol kerak emas.' }),
        el('div', { className: 'field-group' }, el('label', { for: 'account-email', text: 'Email' }), email),
      ],
      submit: 'Kod olish',
      run: () => account.start(email.value.trim()),
    }));
    view.appendChild(el('p', { className: 'field-hint', text: 'Kirish shart emas: ilova hisobsiz ham to‘liq ishlaydi. Kirsangiz, dala joyi va yozuvlaringiz hisob serverida ham saqlanadi. Telefon almashsa yoki yo‘qolsa, hammasi qaytadi.' }));
    return;
  }
  const code = el('input', { id: 'account-code', type: 'text', className: 'cp-code-input', autocomplete: 'one-time-code', inputmode: 'numeric', maxlength: 7, placeholder: '000000' });
  view.appendChild(form(ctx, {
    fields: [
      el('p', { className: 'sec-lead', text: `Kod ${account.draft.email} manziliga yuborildi. Kelmasa, «Spam» papkasini ham qarang.` }),
      el('div', { className: 'field-group' }, el('label', { for: 'account-code', text: 'Xatdagi 6 xonali kod' }), code),
    ],
    submit: 'Kirish',
    run: async () => {
      const reply = await account.verify(code.value);
      if (reply.ok && account.status === 'idle') ctx.showBanner('Hisobga kirdingiz. Yozuvlar saqlandi.', 'ok');
      return reply;
    },
  }));
  view.appendChild(el('button', { type: 'button', className: 'btn btn-quiet', text: 'Emailni o‘zgartirish yoki yangi kod olish',
    onClick: () => { account.draft = { ...account.draft, sent: false }; ctx.redraw(); } }));
}

function renderChoice(view, ctx) {
  const { account, fields } = ctx;
  const names = fields.map((field) => field.name).join(', ');
  const both = account.waiting === 'both';
  view.appendChild(el('section', { className: 'sec' },
    el('h2', { className: 'sec-title', text: both ? 'Telefonda ham, hisobda ham dala bor' : 'Telefondagi dalalar shu hisobga saqlansinmi?' }),
    el('p', { text: `Telefonda: ${names}.` }),
    account.problem ? el('p', { className: 'field-error', text: PROBLEMS[account.problem] ?? accountMessage(account.problem) }) : null,
    el('button', { type: 'button', className: 'btn btn-primary btn-block', text: both ? 'Hammasini birlashtirish' : 'Ha, saqlansin', onClick: () => account.choose('join') }),
    both ? el('button', { type: 'button', className: 'btn btn-block', text: 'Faqat hisobdagilar qolsin', onClick: () => account.choose('account') }) : null,
    both ? el('p', { className: 'field-hint', text: 'Bunda telefondagi dalalar olib tashlanadi. Ularning nusxasi «Zaxira nusxa» bo‘limidagi «Oxirgi tiklashdan oldingi nusxa»da qoladi.' }) : null,
    el('button', { type: 'button', className: 'btn btn-quiet', text: 'Bekor qilish va chiqish', onClick: () => account.logout() })));
}

function renderSignedIn(view, ctx) {
  const { account } = ctx;
  view.appendChild(el('section', { className: 'sec' },
    el('h2', { className: 'sec-title', text: account.email }),
    el('p', { className: 'row-sub', role: 'status', text: savedLine(account) || 'Hali saqlanmagan' }),
    account.status === 'problem' ? el('p', { className: 'note is-warn', text: PROBLEMS[account.problem] ?? account.problem }) : null,
    el('p', { className: 'field-hint', text: 'Har o‘zgarishdan keyin o‘zi saqlanadi. Boshqa telefonda shu email bilan kirsangiz, dalalaringiz u yerda ham chiqadi.' }),
    el('button', { type: 'button', className: 'btn btn-block', disabled: account.status === 'saving', text: 'Hozir saqlash', onClick: () => account.sync() })));
  view.appendChild(el('button', { type: 'button', className: 'btn btn-block', text: 'Hisobdan chiqish',
    onClick: () => { if (window.confirm('Hisobdan chiqasizmi? Dalalar va yozuvlar shu telefonda qoladi.')) void account.logout(); } }));
  view.appendChild(el('button', { type: 'button', className: 'btn btn-quiet is-danger', text: 'Hisobni butunlay o‘chirish',
    onClick: async () => {
      if (!window.confirm('Hisob va serverdagi nusxa butunlay o‘chiriladi, qaytarib bo‘lmaydi. Telefondagi yozuvlar qoladi. O‘chirilsinmi?')) return;
      const reply = await account.remove();
      ctx.showBanner(reply.ok ? 'Hisob o‘chirildi.' : accountMessage(reply.error), reply.ok ? 'ok' : 'error');
    } }));
}
