import { buildBackupPayload, mergeDeletedIds, parseAndValidateBackup } from './storage.mjs';

const KEY = 'tomchi.account';
const KEY_LAST = 'tomchi.account.last';
const MESSAGES = {
  bad_email: 'Email manzilini tekshiring. Masalan: ism@gmail.com',
  bad_code: 'Kod noto‘g‘ri. Xatdagi 6 ta raqamni tekshiring.',
  code_expired: 'Bu kod endi ishlamaydi. Yangi kod oling.',
  too_many: 'Juda ko‘p urinish bo‘ldi. 15 daqiqadan keyin qayta urinib ko‘ring.',
  mail_failed: 'Xat yuborilmadi. Birozdan keyin qayta urinib ko‘ring.',
  offline: 'Internet yo‘q yoki xizmat javob bermadi. Keyinroq qayta urinib ko‘ring.',
};
export const accountMessage = (code) => MESSAGES[code] ?? 'Xizmatda xato. Keyinroq qayta urinib ko‘ring.';

/** The same content gives the same text, whatever the order of its keys. */
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).filter((k) => value[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

const revision = (field) => Date.parse(field?.updatedAt) || 0;

/** Two copies of one farmer's records: nothing written on either phone is lost, a deletion on one counts on both. */
export function mergeCopies(mine, theirs) {
  const gone = { fields: new Set([...mine.deleted.fields, ...theirs.deleted.fields]), events: new Set([...mine.deleted.events, ...theirs.deleted.events]) };
  const pick = (own, other, newer) => {
    const all = new Map(own.map((item) => [item.id, item]));
    for (const item of other) if (!all.has(item.id) || newer(item, all.get(item.id))) all.set(item.id, item);
    return [...all.values()];
  };
  // Equal age and different content: both phones must choose the same one, or they would overwrite each other for ever.
  const larger = (a, b) => canonical(a) > canonical(b);
  const fields = pick(mine.fields, theirs.fields, (a, b) => revision(a) > revision(b) || (revision(a) === revision(b) && larger(a, b)))
    .filter((field) => !gone.fields.has(field.id));
  const known = new Set(fields.map((field) => field.id));
  return {
    fields,
    events: pick(mine.events, theirs.events, larger).filter((event) => known.has(event.fieldId) && !gone.events.has(event.id)),
    deleted: {
      fields: mergeDeletedIds(mine.deleted.fields, theirs.deleted.fields),
      events: mergeDeletedIds(mine.deleted.events, theirs.deleted.events),
    },
  };
}

/** A copy in the form both sides compare and store, or the reason why it cannot be stored. */
export function readCopy(value, regions, today) {
  const check = parseAndValidateBackup(JSON.stringify(buildBackupPayload(value ?? {})), regions, today);
  if (!check.ok) return check;
  const byId = (list) => [...list].sort((a, b) => (a.id < b.id ? -1 : 1));
  return { ok: true, copy: { fields: byId(check.fields), events: byId(check.events),
    deleted: { fields: mergeDeletedIds(value.deleted?.fields), events: mergeDeletedIds(value.deleted?.events) } } };
}

const signature = (copy) => canonical({ ...copy, deleted: { fields: [...copy.deleted.fields].sort(), events: [...copy.deleted.events].sort() } });

/**
 * @param {object} host what the app gives: read() -> dataset, save(dataset) -> boolean, regions(), today(), onChange()
 * @param {string} url address of the account server; empty means sign-in is not offered
 */
export function createAccount({ url, host, storage = localStorage, request = (...args) => fetch(...args), setTimer = setTimeout, clearTimer = clearTimeout }) {
  let saved = null;
  try { saved = JSON.parse(storage.getItem(KEY)); } catch { /* signed out */ }
  if (!saved?.token || !saved.email) saved = null;
  let busy = null;
  let again = false;
  let timer = null;

  const account = {
    available: Boolean(url),
    get email() { return saved?.email ?? null; },
    get savedAt() { return saved?.savedAt ?? null; },
    get waiting() { return saved?.waiting ?? null; }, // the farmer has to choose what to do with two sets of fields
    status: saved ? 'idle' : 'out',
    problem: null,
    draft: { email: '', sent: false },
    start, verify, choose, sync, schedule, logout, remove,
  };

  function remember(change) {
    saved = change === null ? null : { ...saved, ...change };
    try {
      if (saved) storage.setItem(KEY, JSON.stringify(saved));
      else storage.removeItem(KEY);
      return true;
    } catch { return false; }
  }

  function show(status, problem = null) {
    account.status = status;
    account.problem = problem;
    host.onChange?.();
  }

  async function call(method, path, body) {
    let answer;
    try {
      answer = await request(url + path, {
        method,
        headers: { ...(saved ? { Authorization: `Bearer ${saved.token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(20_000),
      });
    } catch { return { ok: false, error: 'offline' }; }
    const reply = await answer.json().catch(() => ({ error: 'server' }));
    return { ok: answer.ok, ...reply };
  }

  async function start(email) {
    const reply = await call('POST', '/api/login/start', { email });
    account.draft = { email, sent: reply.ok || account.draft.sent && account.draft.email === email };
    return reply;
  }

  async function verify(code) {
    const { email } = account.draft;
    const reply = await call('POST', '/api/login/verify', { email, code });
    if (!reply.ok) return reply;
    const name = email.trim().toLowerCase();
    let last = null;
    try { last = storage.getItem(KEY_LAST); } catch { /* asks below */ }
    // Fields of another person's account, or two separate sets of fields, are never mixed without asking.
    remember({ email: name, token: reply.token, version: 0, signature: null, savedAt: null, waiting: last === name ? null : last ? 'other' : 'first' });
    account.draft = { email: '', sent: false };
    account.status = 'idle';
    await sync();
    return reply;
  }

  function done() {
    try { storage.setItem(KEY_LAST, saved.email); } catch { /* asked again next time */ }
    remember({ waiting: null });
  }

  /** 'join' keeps both sets of fields, 'account' leaves only those of the account on this phone. */
  async function choose(what) {
    if (what === 'account') {
      const reply = await call('GET', '/api/data');
      if (!reply.ok) return show('problem', reply.error);
      const theirs = open(reply.data);
      if (!theirs.ok) return show('problem', theirs.error);
      if (!host.replace(theirs.copy)) return undefined;
    }
    done();
    return sync();
  }

  function open(text) {
    let value;
    try { value = JSON.parse(text); } catch { value = undefined; }
    if (value === null) return { ok: true, copy: { fields: [], events: [], deleted: { fields: [], events: [] } } };
    if (!value || typeof value !== 'object') return { ok: false, error: 'copy' };
    const read = readCopy(value, host.regions(), host.today());
    return read.ok ? read : { ok: false, error: 'copy' };
  }

  function sync() {
    if (!saved || !url) return Promise.resolve();
    if (busy) {
      again = true;
      return busy;
    }
    busy = (async () => {
      show('saving');
      do {
        again = false;
        await exchange();
      } while (again && saved);
    })().finally(() => { busy = null; });
    return busy;
  }

  async function exchange() {
    for (let round = 0; round < 4; round += 1) {
      const token = saved?.token;
      // Only a phone that still holds exactly the saved copy may skip reading it. Records that vanished here
      // without being deleted by the farmer come back from the account instead of being wiped there too.
      const held = host.read();
      const same = held && readCopy(held, host.regions(), host.today());
      const known = same?.ok && !saved.waiting && signature(same.copy) === saved.signature ? saved.version : 0;
      const reply = await call('GET', `/api/data?version=${known}`);
      if (saved?.token !== token) return undefined;
      if (!reply.ok) return failed(reply.error);
      if ('data' in reply) {
        const theirs = open(reply.data);
        if (!theirs.ok) return show('problem', theirs.error);
        const mine = host.read();
        if (!mine) return show('problem', 'phone');
        if (saved.waiting) {
          const shared = theirs.copy.fields.some((field) => mine.fields.some((own) => own.id === field.id));
          if (mine.fields.length && !shared && (theirs.copy.fields.length || saved.waiting !== 'first')) {
            remember({ waiting: theirs.copy.fields.length ? 'both' : 'phone' });
            return show('choose');
          }
          done();
        }
        const merged = mergeCopies(mine, theirs.copy);
        if (canonical(merged) !== canonical(mine) && !host.save(merged)) return show('problem', 'phone');
        remember({ version: reply.version, signature: signature(theirs.copy) });
      }
      const now = host.read();
      const ready = now && readCopy(now, host.regions(), host.today());
      if (!ready) return show('problem', 'phone');
      if (!ready.ok) return show('problem', ready.error);
      const mark = signature(ready.copy);
      if (mark === saved.signature) {
        remember({ savedAt: new Date().toISOString() });
        return show('idle');
      }
      const put = await call('PUT', '/api/data', { version: saved.version, data: JSON.stringify(ready.copy) });
      if (saved?.token !== token) return undefined;
      if (put.ok) {
        remember({ version: put.version, signature: mark, savedAt: new Date().toISOString() });
        return show('idle');
      }
      if (put.error !== 'changed') return failed(put.error);
      // Another phone saved in between: take its copy first.
    }
    return failed('server');
  }

  function failed(error) {
    if (error === 'signed_out') {
      remember(null);
      return show('out', 'signed_out');
    }
    return show('problem', error);
  }

  /** After a change on the phone: wait until the farmer has finished typing. */
  function schedule() {
    if (!saved || saved.waiting === 'both' || saved.waiting === 'phone') return;
    clearTimer(timer);
    timer = setTimer(() => { void sync(); }, 4000);
  }

  async function logout() {
    clearTimer(timer);
    await call('POST', '/api/logout');
    remember(null);
    show('out');
  }

  async function remove() {
    const reply = await call('DELETE', '/api/account');
    if (!reply.ok) return reply;
    clearTimer(timer);
    remember(null);
    show('out');
    return reply;
  }

  return account;
}
