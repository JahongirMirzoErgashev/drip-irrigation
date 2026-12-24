const STORAGE_CODE_KEY = 'tomchi.bridge.code';
const DEFAULT_TIMEOUT_MS = 6000;
const STOP_TIMEOUT_MS = 10000;
const STOP_MAX_TRIES = 3;
const STOP_CONFIRM_POLL_MS = 2000;
const STOP_CONFIRM_TIMEOUT_MS = 12000;
const POLL_ACTIVE_MS = 2000;
const POLL_RUNNING_MS = 5000;
const POLL_PUMP_TAB_MS = 30000;
const POLL_IDLE_MS = 120000;

const STOP_WAIT_TEXT_UZ = 'To‘xtatilmoqda. Nasos o‘chganini tekshiryapmiz…';
const STOP_UNCONFIRMED_TEXT_UZ = 'Nasos o‘chgani tasdiqlanmadi. Nasosni qo‘lda o‘chiring!';
const STOP_OFFLINE_TEXT_UZ = 'Aloqa yo‘q. Nasosni qo‘lda o‘chiring!';

function defaultStorage() {
  try {
    return typeof globalThis.localStorage === 'object' && globalThis.localStorage
      ? globalThis.localStorage
      : null;
  } catch {
    return null;
  }
}

function defaultDocument() {
  return typeof globalThis.document === 'object' && globalThis.document
    ? globalThis.document
    : null;
}

function readCode(storage) {
  if (!storage) return null;
  try {
    const val = storage.getItem(STORAGE_CODE_KEY);
    return typeof val === 'string' && val.trim() ? val.trim() : null;
  } catch {
    return null;
  }
}

function writeCode(storage, code) {
  if (!storage) return;
  try {
    if (code) storage.setItem(STORAGE_CODE_KEY, code);
    else storage.removeItem(STORAGE_CODE_KEY);
  } catch {
    // Ignore storage quota/privacy mode failures; in-memory code still works.
  }
}

function normalizeCode(raw) {
  return String(raw ?? '').replace(/\s+/g, '');
}

async function parseJsonSafe(res) {
  try {
    const text = await res.text();
    if (!text) return null;
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function sanitizeErrorText(text, fallback) {
  if (typeof text === 'string' && text.trim()) return text.trim();
  return fallback;
}

function defaultErrorMessage(status, data) {
  if (status === 401) {
    return 'Kod noto‘g‘ri yoki eskirgan. Nasos qutisini qayta ulang.';
  }
  if (status === 429) {
    return '5 marta xato — 10 daqiqa kuting.';
  }
  if (status === 409) {
    return sanitizeErrorText(data?.textUz, 'Nasos hozir band — amal bajarilmadi.');
  }
  if (status === 400) {
    return sanitizeErrorText(data?.textUz, 'So‘rov ma’lumotlari noto‘g‘ri.');
  }
  return sanitizeErrorText(data?.textUz, 'Nasos qutisidan javob olinmadi.');
}

/**
 * The pump itself is off, read back by the box. While phase is 'stopping' the valves of the stopped run
 * are still closing (up to valveLeadSec) and `running` still names that run; a new run is 'starting' or 'running'.
 */
export function isPumpOffConfirmed(status) {
  return status?.pumpOff === true && (status.phase === 'stopping' || isAllOff(status));
}

/** Pump off and every valve closed. */
function isAllOff(status) {
  return status?.pumpOff === true && status.running === null && status.phase === 'idle';
}

/**
 * Create same-origin bridge client singleton.
 * All requests go to `/api/...`. Never logs the pairing code.
 *
 * @param {object} [opts]
 * @param {(pump: object) => void} [opts.onChange]
 * @param {typeof fetch} [opts.fetchImpl]
 * @param {Storage|null} [opts.storage]
 * @param {Document|null} [opts.documentRef]
 * @param {() => number} [opts.now]
 */
export function createPump(opts = {}) {
  const onChange = typeof opts.onChange === 'function' ? opts.onChange : () => {};
  const fetchFn = opts.fetchImpl ?? ((...args) => globalThis.fetch(...args));
  const storage = opts.storage === undefined ? defaultStorage() : opts.storage;
  const doc = opts.documentRef === undefined ? defaultDocument() : opts.documentRef;
  const setTimer = opts.setTimeoutImpl ?? ((fn, ms) => globalThis.setTimeout(fn, ms));
  const clearTimer = opts.clearTimeoutImpl ?? ((id) => globalThis.clearTimeout(id));
  const nowFn = opts.now ?? (() => Date.now());

  let state = 'unknown';
  let status = null;
  let error = null;
  let code = readCode(storage);
  let everConnected = false;
  let onPumpTab = false;
  let destroyed = false;
  let pollTimer = null;
  let statusInFlight = null;
  let lastStopFailed = false;
  let stopVerifying = false;
  let stopError = null;
  let stopRunId = 0;
  let reqSeq = 0;
  let lastAppliedSeq = 0;
  let lastSyncedAt = null;
  let syncError = null;
  let pendingStarts = 0;
  let mayBeRunning = false;

  function isHidden() {
    if (!doc) return false;
    return doc.visibilityState === 'hidden';
  }

  function isOnPumpTabNow() {
    if (onPumpTab) return true;
    try {
      const hash = globalThis.location?.hash ?? '';
      return hash === '#pump' || hash.startsWith('#pump?');
    } catch {
      return false;
    }
  }

  function emit() {
    try {
      onChange(pump);
    } catch {
      // Never break bridge state updates because of UI callback errors.
    }
  }

  function clearPoll() {
    if (pollTimer !== null) {
      clearTimer(pollTimer);
      pollTimer = null;
    }
  }

  function pollIntervalMs() {
    const phase = status?.phase;
    if (stopVerifying || phase === 'starting' || phase === 'stopping') {
      return POLL_ACTIVE_MS;
    }
    if (lastStopFailed || mayBeRunning) {
      return POLL_RUNNING_MS;
    }
    if (isOnPumpTabNow()) return POLL_PUMP_TAB_MS;
    return POLL_IDLE_MS;
  }

  function schedulePoll() {
    clearPoll();
    if (destroyed || isHidden() || stopVerifying) return;
    if (state !== 'paired' && state !== 'offline') return;
    pollTimer = setTimer(() => {
      pollTimer = null;
      if (destroyed || isHidden() || stopVerifying) return;
      refresh().finally(() => {
        if (!destroyed && !isHidden() && !stopVerifying) schedulePoll();
      });
    }, pollIntervalMs());
  }

  async function requestJson(path, { method = 'GET', body, timeoutMs = DEFAULT_TIMEOUT_MS, authCode } = {}) {
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    let timedOut = false;
    const timer = controller
      ? setTimer(() => {
          timedOut = true;
          controller.abort();
        }, timeoutMs)
      : null;

    const headers = {};
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    if (authCode) {
      headers.Authorization = `Bearer ${authCode}`;
    }

    try {
      const init = {
        method,
        headers,
        cache: 'no-store',
        redirect: 'error',
      };
      if (body !== undefined) {
        init.body = JSON.stringify(body);
      }
      if (controller) {
        init.signal = controller.signal;
      }
      const res = await fetchFn(path, init);
      const data = await parseJsonSafe(res);
      const ok = typeof res.ok === 'boolean' ? res.ok : (res.status >= 200 && res.status < 300);
      return { ok, status: res.status, data, networkError: false, timedOut: false };
    } catch (err) {
      const aborted = timedOut || err?.name === 'AbortError';
      return { ok: false, status: 0, data: null, networkError: true, timedOut: aborted };
    } finally {
      if (timer !== null) clearTimer(timer);
    }
  }

  function handleUnauthorized() {
    code = null;
    writeCode(storage, null);
    state = 'unpaired';
    error = {
      code: 'unauthorized',
      status: 401,
      textUz: 'Kod noto‘g‘ri yoki eskirgan. Nasos qutisini qayta ulang.',
    };
    clearPoll();
    emit();
  }

  function handleRateLimited(data) {
    error = {
      code: 'rate_limited',
      status: 429,
      textUz: sanitizeErrorText(data?.textUz, '5 marta xato — 10 daqiqa kuting.'),
    };
    emit();
  }

  function isStatusPayload(data) {
    return Boolean(
      data &&
        typeof data === 'object' &&
        ('auto' in data || 'running' in data || 'fault' in data || 'driver' in data || 'phase' in data || 'pumpOff' in data)
    );
  }

  function applyStatus(data, seq) {
    if (seq < lastAppliedSeq) return false;
    if (!isStatusPayload(data)) return false;
    lastAppliedSeq = seq;
    status = data;
    if (isPumpOffConfirmed(data)) {
      if (isAllOff(data)) mayBeRunning = false;
      if (!stopVerifying) {
        lastStopFailed = false;
        stopError = null;
      }
    } else if (data.running || data.pumpOff === false ||
        ['starting', 'running', 'stopping'].includes(data.phase)) {
      mayBeRunning = true;
    }
    return true;
  }

  function sleepMs(ms) {
    return new Promise((resolve) => {
      setTimer(resolve, Math.max(0, ms));
    });
  }

  async function fetchStatusInternal() {
    if (!code) {
      state = 'unpaired';
      if (!mayBeRunning) status = null;
      error = null;
      clearPoll();
      emit();
      return { ok: false, state, status, error };
    }

    const seq = ++reqSeq;
    const res = await requestJson('/api/status', {
      method: 'GET',
      timeoutMs: DEFAULT_TIMEOUT_MS,
      authCode: code,
    });

    if (seq < lastAppliedSeq) {
      return { ok: false, stale: true, state, status, error };
    }

    if (res.ok && applyStatus(res.data, seq)) {
      everConnected = true;
      state = 'paired';
      if (!lastStopFailed) {
        error = null;
      }
      schedulePoll();
      emit();
      return { ok: true, state, status, error: lastStopFailed ? stopError : null };
    }

    if (res.status === 401) {
      handleUnauthorized();
      return { ok: false, state, status, error };
    }

    if (res.status === 429) {
      handleRateLimited(res.data);
      return { ok: false, state, status, error };
    }

    if (res.networkError || res.status >= 500 || res.status === 0) {
      state = 'offline';
      error = lastStopFailed && stopError
        ? stopError
        : {
            code: res.timedOut ? 'timeout' : 'offline',
            status: res.status || 0,
            textUz: 'Nasos qutisiga ulanib bo‘lmadi — mahalliy Wi-Fi ni tekshiring.',
          };
      schedulePoll();
      emit();
      return { ok: false, state, status, error };
    }

    error = {
      code: res.data?.error || 'request_failed',
      status: res.status,
      textUz: defaultErrorMessage(res.status, res.data),
    };
    emit();
    return { ok: false, state, status, error };
  }

  async function refresh() {
    if (statusInFlight) {
      return statusInFlight;
    }

    const task = (async () => {
      if (state === 'paired' || state === 'offline') {
        if (code) {
          return fetchStatusInternal();
        }
      }

      const ping = await requestJson('/api/ping', {
        method: 'GET',
        timeoutMs: DEFAULT_TIMEOUT_MS,
      });

      if (ping.networkError) {
        if (everConnected || code) {
          state = 'offline';
          error = {
            code: ping.timedOut ? 'timeout' : 'offline',
            status: 0,
            textUz: 'Nasos qutisiga ulanib bo‘lmadi — mahalliy Wi-Fi ni tekshiring.',
          };
          schedulePoll();
        } else {
          state = 'absent';
          if (!mayBeRunning) status = null;
          error = null;
          clearPoll();
        }
        emit();
        return { ok: false, state, status, error };
      }

      if (!ping.ok || ping.data?.app !== 'tomchi-bridge') {
        state = 'absent';
        if (!mayBeRunning) status = null;
        error = null;
        clearPoll();
        emit();
        return { ok: false, state, status, error };
      }

      everConnected = true;
      if (!code) {
        state = 'unpaired';
        if (!mayBeRunning) status = null;
        error = null;
        clearPoll();
        emit();
        return { ok: true, state, status: null, error: null };
      }

      return fetchStatusInternal();
    })();

    statusInFlight = task.finally(() => {
      statusInFlight = null;
    });
    return statusInFlight;
  }

  async function pair(rawCode) {
    const cleaned = normalizeCode(rawCode);
    if (!/^\d{8}$/.test(cleaned)) {
      const errObj = {
        code: 'invalid_code',
        status: 0,
        textUz: '8 xonali raqamli kodni kiriting.',
      };
      error = errObj;
      emit();
      return { ok: false, error: errObj };
    }

    const seq = ++reqSeq;
    const res = await requestJson('/api/status', {
      method: 'GET',
      timeoutMs: DEFAULT_TIMEOUT_MS,
      authCode: cleaned,
    });

    if (seq < lastAppliedSeq) return { ok: false, stale: true, error };
    if (res.ok && applyStatus(res.data, seq)) {
      code = cleaned;
      writeCode(storage, cleaned);
      everConnected = true;
      state = 'paired';
      error = lastStopFailed ? stopError : null;
      schedulePoll();
      emit();
      return { ok: true, status: res.data };
    }

    if (res.status === 401) {
      const errObj = {
        code: 'unauthorized',
        status: 401,
        textUz: 'Kod noto‘g‘ri. Nasos qutisi ekranidagi 8 xonali kodni tekshiring.',
      };
      state = 'unpaired';
      error = errObj;
      emit();
      return { ok: false, error: errObj };
    }

    if (res.status === 429) {
      const errObj = {
        code: 'rate_limited',
        status: 429,
        textUz: sanitizeErrorText(res.data?.textUz, '5 marta xato — 10 daqiqa kuting.'),
      };
      error = errObj;
      emit();
      return { ok: false, error: errObj };
    }

    if (res.networkError || res.status === 0) {
      const errObj = {
        code: res.timedOut ? 'timeout' : 'offline',
        status: 0,
        textUz: 'Nasos qutisiga ulanib bo‘lmadi — mahalliy Wi-Fi ni tekshiring.',
      };
      state = everConnected ? 'offline' : 'unpaired';
      error = errObj;
      emit();
      return { ok: false, error: errObj };
    }

    const errObj = {
      code: res.data?.error || 'pair_failed',
      status: res.status,
      textUz: defaultErrorMessage(res.status, res.data),
    };
    error = errObj;
    emit();
    return { ok: false, error: errObj };
  }

  function canUnpair() {
    return state === 'paired' && isAllOff(status) &&
      !stopVerifying && !lastStopFailed && pendingStarts === 0;
  }

  async function unpair() {
    if (!canUnpair() || !(await refresh()).ok || !canUnpair()) {
      return { ok: false, error: { textUz: 'Telefonni uzish uchun avval nasos o‘chganini qutidan tasdiqlang.' } };
    }
    code = null;
    writeCode(storage, null);
    reqSeq += 1;
    lastAppliedSeq = reqSeq;
    stopRunId += 1;
    status = null;
    error = null;
    lastStopFailed = false;
    stopVerifying = false;
    stopError = null;
    state = everConnected ? 'unpaired' : 'unknown';
    syncError = null;
    clearPoll();
    emit();
    return { ok: true };
  }

  async function authedAction(path, { method = 'POST', body } = {}) {
    if (!code) {
      const errObj = {
        code: 'unpaired',
        status: 401,
        textUz: 'Avval nasos qutisini 8 xonali kod bilan ulang.',
      };
      state = 'unpaired';
      error = errObj;
      emit();
      return { ok: false, error: errObj };
    }

    const seq = ++reqSeq;
    const res = await requestJson(path, {
      method,
      body,
      timeoutMs: DEFAULT_TIMEOUT_MS,
      authCode: code,
    });

    if (seq < lastAppliedSeq) {
      return { ok: false, stale: true, error };
    }

    if (res.ok) {
      everConnected = true;
      state = 'paired';
      if (res.data) {
        if (!applyStatus(res.data, seq)) {
          lastAppliedSeq = Math.max(lastAppliedSeq, seq);
        }
      } else {
        lastAppliedSeq = Math.max(lastAppliedSeq, seq);
      }
      error = lastStopFailed ? stopError : null;
      schedulePoll();
      emit();
      return { ok: true, data: res.data, status, httpStatus: res.status };
    }

    if (res.status === 401) {
      handleUnauthorized();
      return { ok: false, error };
    }

    if (res.status === 429) {
      handleRateLimited(res.data);
      return { ok: false, error };
    }

    if (res.networkError || res.status === 0) {
      state = 'offline';
      const errObj = {
        code: res.timedOut ? 'timeout' : 'offline',
        status: 0,
        textUz: 'Nasos qutisiga ulanib bo‘lmadi — mahalliy Wi-Fi ni tekshiring.',
      };
      error = errObj;
      schedulePoll();
      emit();
      return { ok: false, error: errObj };
    }

    const errObj = {
      code: res.data?.error || 'request_failed',
      status: res.status,
      textUz: defaultErrorMessage(res.status, res.data),
    };
    error = errObj;
    emit();
    return { ok: false, error: errObj };
  }

  /**
   * Emergency stop: 10 s timeout per try, up to 3 tries.
   * Success requires the newest applied status to confirm the pump is off and no run is active.
   * If HTTP 2xx returns pumpOff false/null (or omitted), polls /api/status every 2 s
   * for at most 12 s until pumpOff === true; otherwise returns ok: false.
   * Never blocked by a status request.
   */
  async function stop() {
    const myRunId = ++stopRunId;
    if (!code) {
      lastStopFailed = true;
      stopVerifying = false;
      const errObj = {
        code: 'unpaired',
        status: 401,
        textUz: STOP_OFFLINE_TEXT_UZ,
      };
      stopError = errObj;
      error = errObj;
      emit();
      return { ok: false, error: errObj };
    }

    stopVerifying = true;
    schedulePoll();
    emit();
    const confirmed = (tries) => {
      lastStopFailed = false;
      stopVerifying = false;
      stopError = null;
      error = null;
      schedulePoll();
      emit();
      return { ok: true, status, tries };
    };

    let lastErr = null;
    for (let attempt = 1; attempt <= STOP_MAX_TRIES; attempt++) {
      if (myRunId !== stopRunId) {
        return { ok: false, superseded: true, error: stopError || error };
      }

      const stopSeq = ++reqSeq;
      const res = await requestJson('/api/stop', {
        method: 'POST',
        timeoutMs: STOP_TIMEOUT_MS,
        authCode: code,
      });

      if (myRunId !== stopRunId) {
        return { ok: false, superseded: true, error: stopError || error };
      }

      const superseded = stopSeq < lastAppliedSeq;
      if (res.ok || superseded) {
        if (res.ok && applyStatus(res.data, stopSeq)) {
          everConnected = true;
          state = 'paired';
          if (isPumpOffConfirmed(status)) return confirmed(attempt);
        }

        // A superseded reply requires another read, even if the cached status was off.
        const verifyAfter = Math.max(stopSeq, lastAppliedSeq);
        const startMs = nowFn();
        const deadline = startMs + STOP_CONFIRM_TIMEOUT_MS;
        let waitedMs = 0;

        while (!destroyed && myRunId === stopRunId) {
          if (lastAppliedSeq > verifyAfter && isPumpOffConfirmed(status)) return confirmed(attempt);

          const remainingByClock = deadline - nowFn();
          const remainingByCount = STOP_CONFIRM_TIMEOUT_MS - waitedMs;
          const remaining = Math.min(remainingByClock, remainingByCount);
          if (remaining <= 0) break;

          const waitMs = Math.min(STOP_CONFIRM_POLL_MS, remaining);
          await sleepMs(waitMs);
          waitedMs += waitMs;

          if (destroyed || myRunId !== stopRunId) break;

          const pollSeq = ++reqSeq;
          const pollRes = await requestJson('/api/status', {
            method: 'GET',
            timeoutMs: DEFAULT_TIMEOUT_MS,
            authCode: code,
          });

          if (myRunId !== stopRunId) {
            return { ok: false, superseded: true, error: stopError || error };
          }

          if (pollSeq < lastAppliedSeq) {
            continue;
          }

          if (pollRes.ok && applyStatus(pollRes.data, pollSeq)) {
            everConnected = true;
            state = 'paired';
            if (isPumpOffConfirmed(status)) return confirmed(attempt);
            emit();
            continue;
          }

          if (pollRes.status === 401) {
            lastStopFailed = true;
            stopVerifying = false;
            const errObj = {
              code: 'unauthorized',
              status: 401,
              textUz: STOP_OFFLINE_TEXT_UZ,
            };
            stopError = errObj;
            handleUnauthorized();
            return { ok: false, tries: attempt, error: errObj };
          }

          // Network errors / 5xx during confirmation wait: keep retrying until 12 s deadline.
        }

        if (myRunId !== stopRunId) {
          return { ok: false, superseded: true, error: stopError || error };
        }

        lastStopFailed = true;
        stopVerifying = false;
        const unconfirmedErr = {
          code: 'stop_unconfirmed',
          status: res.status,
          textUz: STOP_UNCONFIRMED_TEXT_UZ,
        };
        stopError = unconfirmedErr;
        error = unconfirmedErr;
        schedulePoll();
        emit();
        return { ok: false, error: unconfirmedErr, status, tries: attempt };
      }

      if (res.status === 401) {
        lastStopFailed = true;
        stopVerifying = false;
        const errObj = {
          code: 'unauthorized',
          status: 401,
          textUz: STOP_OFFLINE_TEXT_UZ,
        };
        stopError = errObj;
        handleUnauthorized();
        return { ok: false, tries: attempt, error: errObj };
      }

      if (res.status === 429) {
        lastStopFailed = true;
        stopVerifying = false;
        lastErr = {
          code: 'rate_limited',
          status: 429,
          textUz: STOP_OFFLINE_TEXT_UZ,
        };
        break;
      }

      if (res.status >= 400 && res.status < 500) {
        lastStopFailed = true;
        stopVerifying = false;
        lastErr = {
          code: res.data?.error || 'stop_failed',
          status: res.status,
          textUz: sanitizeErrorText(res.data?.textUz, STOP_UNCONFIRMED_TEXT_UZ),
        };
        break;
      }

      lastErr = {
        code: res.timedOut ? 'timeout' : 'offline',
        status: res.status || 0,
        textUz: STOP_OFFLINE_TEXT_UZ,
      };
    }

    lastStopFailed = true;
    stopVerifying = false;
    state = 'offline';
    const finalErr = lastErr || {
      code: 'offline',
      status: 0,
      textUz: STOP_OFFLINE_TEXT_UZ,
    };
    stopError = finalErr;
    error = finalErr;
    schedulePoll();
    emit();
    return { ok: false, error: finalErr, tries: STOP_MAX_TRIES };
  }

  function invalidIdError(fieldId, shiftId) {
    if (
      typeof fieldId !== 'string' || !fieldId || fieldId.includes('/') ||
      typeof shiftId !== 'string' || !shiftId || shiftId.includes('/')
    ) {
      return {
        code: 'invalid_id',
        status: 0,
        textUz: 'Dala yoki navbat belgisi noto‘g‘ri ("/" bo‘lishi mumkin emas).',
      };
    }
    return null;
  }

  async function start({ fieldId, shiftId, minutes }) {
    const idErr = invalidIdError(fieldId, shiftId);
    if (idErr) {
      error = idErr;
      emit();
      return { ok: false, error: idErr };
    }
    return startAction('/api/start', { fieldId, shiftId, minutes });
  }

  async function test({ fieldId, shiftId } = {}) {
    const idErr = invalidIdError(fieldId, shiftId);
    if (idErr) {
      error = idErr;
      emit();
      return { ok: false, error: idErr };
    }
    return startAction('/api/test', { fieldId, shiftId });
  }

  async function startAction(path, body) {
    pendingStarts += 1;
    try {
      return await authedAction(path, { body });
    } finally {
      pendingStarts -= 1;
    }
  }

  async function setAuto(on) {
    if (on && status?.seasonLimits !== true)
      return {ok:false,error:{textUz:'Avto rejim uchun mavsum chegarasini qo‘llaydigan server kerak.'}};
    return authedAction('/api/auto', {
      method: 'POST',
      body: { on: Boolean(on) },
    });
  }

  async function setDevices(cfg) {
    return authedAction('/api/devices', {
      method: 'PUT',
      body: cfg,
    });
  }

  async function clearFault() {
    return authedAction('/api/fault/clear', {
      method: 'POST',
    });
  }

  async function refreshWeather() {
    return authedAction('/api/refresh', {
      method: 'POST',
    });
  }

  async function sync({ fields = [], events = [], deletedFieldIds = [], deletedEventIds = [] } = {}) {
    if (!code || state !== 'paired') return { ok: false, newEvents: [] };
    const authCode = code;
    const res = await requestJson('/api/fields', {
      method: 'PUT',
      body: { fields, events, deletedFieldIds, deletedEventIds, updatedAt: new Date(nowFn()).toISOString() },
      timeoutMs: DEFAULT_TIMEOUT_MS,
      authCode,
    });
    if (authCode !== code) return { ok: false, newEvents: [] };

    if (res.ok && res.data && typeof res.data === 'object') {
      const list = (value) => Array.isArray(value) ? value : [];
      const data = res.data;
      const received = Array.isArray(data) ? data : list(data.events ?? data.newEvents);
      const seen = new Set(events.map((event) => event?.id));
      const newEvents = received.filter((event) => {
        if (typeof event?.id !== 'string' || seen.has(event.id)) return false;
        seen.add(event.id);
        return true;
      });
      const hadError = syncError !== null;
      syncError = null;
      lastSyncedAt = new Date(nowFn()).toISOString();
      if (hadError) emit();
      return {
        ok: true, newEvents, fields: list(data.fields),
        deletedFieldIds: list(data.deletedFieldIds), deletedEventIds: list(data.deletedEventIds),
      };
    }

    syncError = {
      status: res.status,
      textUz: res.networkError
        ? 'Nasos qutisiga ulanib bo‘lmadi — mahalliy Wi-Fi ni tekshiring.'
        : defaultErrorMessage(res.status, res.data),
    };
    if (res.status === 401) handleUnauthorized();
    else if (res.status === 429) handleRateLimited(res.data);
    else {
      if (res.networkError) {
        state = 'offline';
        schedulePoll();
      }
      emit();
    }
    return { ok: false, newEvents: [], error: syncError };
  }

  function setOnPumpTab(active) {
    const next = Boolean(active);
    if (onPumpTab === next) return;
    onPumpTab = next;
    // The box may have been switched on since the last look.
    if (next && (state === 'unknown' || state === 'absent')) void refresh();
    else schedulePoll();
  }

  function handleVisibility() {
    if (destroyed) return;
    if (isHidden()) {
      clearPoll();
    } else if (state === 'paired' || state === 'offline') {
      refresh().finally(() => schedulePoll());
    }
  }

  if (doc && typeof doc.addEventListener === 'function') {
    doc.addEventListener('visibilitychange', handleVisibility);
  }

  function destroy() {
    destroyed = true;
    clearPoll();
    if (doc && typeof doc.removeEventListener === 'function') {
      doc.removeEventListener('visibilitychange', handleVisibility);
    }
  }

  const pump = {
    get state() {
      return state;
    },
    get status() {
      return status;
    },
    get error() {
      return error;
    },
    get hasCode() {
      return Boolean(code);
    },
    get mayBeRunning() {
      return mayBeRunning;
    },
    get lastStopFailed() {
      return lastStopFailed;
    },
    get stopVerifying() {
      return stopVerifying;
    },
    get stopError() {
      return stopError;
    },
    get syncError() {
      return syncError;
    },
    canUnpair,
    get lastSyncedAt() {
      return lastSyncedAt;
    },
    pair,
    unpair,
    refresh,
    stop,
    start,
    test,
    setAuto,
    setDevices,
    clearFault,
    refreshWeather,
    sync,
    setOnPumpTab,
    destroy,
  };

  return pump;
}
