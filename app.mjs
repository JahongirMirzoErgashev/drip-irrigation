import {shapeKey} from './ui/boundary.mjs';
import {carryToPending,fieldQueue,keepLost,newSeason,startedSeason,correctSeason,readingsOverlap,seasonEnd} from './ui/ledger.mjs';
import { diffDays } from './engine/index.mjs';
import {
  clear,
  el,
  icon,
  formatDateUz,
  formatM3,
  isValidIsoDate,
  makeId,
  todayTashkent,
  tashkentDateFromIso,
} from './ui/dom.mjs';
import {
  loadActiveFieldId,
  engineEvents,
  isDatasetStorageKey,
  loadDataset,
  buildBackupPayload,
  mergeDeletedIds,
  saveActiveFieldId,
  saveDataset,
  setStorageErrorHandler,
} from './ui/storage.mjs';
import { loadClimateRegions } from './ui/weather.mjs';
import { demoLive, dropLive, loadLive, newRunAvailable } from './ui/live.mjs';
import { buildModel } from './ui/model.mjs';
import { loadGmrMap } from './ui/gmr-map.mjs';
import { renderHome } from './ui/home.mjs';
import { renderForecast } from './ui/forecast.mjs';
import { renderField } from './ui/field.mjs';
import { renderOnboarding } from './ui/onboarding.mjs';
import { renderFieldForm } from './ui/field-form.mjs';
import { renderBackup, renderHistory } from './ui/history.mjs';
import { renderSettings } from './ui/settings.mjs';
import { renderAccount } from './ui/account.mjs';
import { createAccount } from './ui/account-client.mjs';
import { onInstallChange, renderInstall } from './ui/install.mjs';
import { renderQuick } from './ui/quick.mjs';
import { renderAbout } from './ui/about.mjs';
import { renderGuide } from './ui/guide.mjs';
import { renderCrop } from './ui/crop.mjs';
import { renderBoxNote, renderPump, renderRunningBar, shouldShowRunningBar } from './ui/pump.mjs';
import { createPump } from './ui/bridge-client.mjs';

const DEMO_TODAY = '2026-07-15';
const DEMO_FIELD = {
  id: 'demo-andijon-cotton',
  name: 'Namuna: Andijon g‘o‘za',
  lat: 40.81,
  lon: 72.36,
  regionId: 'andijon',
  cropId: 'cotton',
  startDate: '2026-04-15',
  areaHa: 1,
  soilId: 'silt_loam',
  soilAuto: false,
  mulch: false,
  canopyPct: null,
  youngOrchard: false,
  maturity: 'mid',
  gwDepthM: 2.4,
  gwSource: null,
  ecw: null,
  salinity: null,
  stonePct: null,
  profile: null,
  layering: null,
  gmr: null,
  waterSource: 'canal',
  shifts: [
    { id: 's1', name: '1-navbat', areaHa: 0.5 },
    { id: 's2', name: '2-navbat', areaHa: 0.5 },
  ],
  startHour: null,
  level: 'mid',
  pClass: null,
  kClass: null,
  flowM3h: 20,
  emitter: null,
  eu: null,
  maxHoursPerDay: null,
  waterDays: null,
};

const VALID_ROUTES = new Set([
  'today',
  'forecast',
  'crop',
  'pump',
  'field',
  'field-edit',
  'field-new',
  'quick',
  'history',
  'about',
  'guide',
  'settings',
  'backup',
  'account',
  'install',
]);

const SUB_ROUTES_OF_FIELD = new Set([
  'field',
  'field-edit',
  'field-new',
]);

const THREE_HOURS_MS = 3 * 60 * 60 * 1000;
const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;

const state = {
  gmrMap: null,
  route: 'today',
  regions: [],
  fields: [],
  events: [],
  deleted: { fields: [], events: [] },
  activeFieldId: null,
  isDemo: false,
  demoEvents: [],
  demoLiveState: null,
  liveByField: new Map(),
  model: null,
  loading: false,
  keepOpen: false,
  renderPending: false,
  lastToday: todayTashkent(),
  fieldFormOptions: {},
  pump: null,
  lastPumpState: 'unknown',
  lastPumpView: '',
  lastRunning: false,
  lastSyncSignature: '',
  lastSyncSuccessAt: 0,
  pendingPairedSync: false,
  syncSaveFailed: false,
};

const mainEl = document.getElementById('app-main');
const bannerEl = document.getElementById('status-banner');
const fieldSlotEl = document.getElementById('header-field-slot');
const refreshBtnEl = document.getElementById('btn-refresh');
const refreshDotEl = document.getElementById('refresh-dot');
const runningBarEl = document.getElementById('running-bar');
const navButtons = Array.from(document.querySelectorAll('.nav-btn[data-route]'));
let offlineText = 'Internetsiz ishlash tekshirilmoqda…';

if (runningBarEl && typeof ResizeObserver === 'function') {
  new ResizeObserver(() => {
    document.documentElement.style.setProperty('--running-h', `${runningBarEl.offsetHeight}px`);
  }).observe(runningBarEl);
}

let bannerTimer = null;
let syncTimer = null;
let settingHash = false;
let refreshSeq = 0;
let routeVersion = 0;
let syncInFlight = false;
let justAdded = [];
let syncQueued = false;

function showBanner(text, kind = 'error') {
  if (!bannerEl) return;
  if (bannerTimer) {
    window.clearTimeout(bannerTimer);
    bannerTimer = null;
  }
  bannerEl.className =
    kind === 'ok'
      ? 'status-banner is-ok'
      : kind === 'info'
        ? 'status-banner is-info'
        : kind === 'warn'
          ? 'status-banner is-warn'
          : 'status-banner';
  bannerEl.textContent = text;
  bannerEl.hidden = false;
  if (kind === 'ok' || kind === 'info') {
    bannerTimer = window.setTimeout(() => {
      bannerEl.hidden = true;
    }, 5500);
  }
}

setStorageErrorHandler((msg) => showBanner(msg, 'error'));

function stripComputed(field) {
  if (!field || typeof field !== 'object') return field;
  const { stageDays: _omit, seasonEnd: _end, ...rest } = field;
  return rest;
}

function getRegion(regionId) {
  return (
    state.regions.find((r) => r.id === regionId) ||
    state.regions.find((r) => r.id === 'andijon') ||
    state.regions[0] ||
    null
  );
}

/** A province picked from the list stands at its centre: not the farmer's field. */
function isRegionCentre(lat, lon) {
  return state.regions.some((r) => r.lat === lat && r.lon === lon);
}

/** What the zoning map says about a place; null without the map, outside it, or for a province centre. */
function placeAt(lat, lon) {
  return isRegionCentre(lat, lon) ? null : state.gmrMap?.at(lat, lon) ?? null;
}

function getToday() {
  return state.isDemo ? DEMO_TODAY : todayTashkent();
}

function getActiveField() {
  if (state.isDemo) return DEMO_FIELD;
  if (state.fields.length === 0) return null;
  return state.fields.find((f) => f.id === state.activeFieldId) || state.fields[0];
}

function getEvents() {
  return state.isDemo ? state.demoEvents : state.events;
}

function getEventsForField(fieldId) {
  return getEvents().filter((e) => e.fieldId === fieldId);
}

function getActiveLive() {
  const field = getActiveField();
  if (!field) return null;
  if (state.isDemo) return state.demoLiveState;
  return state.liveByField.get(field.id) || null;
}

function buildAnchorEvent(field, today, events) {
  if (!field || !isValidIsoDate(field.startDate) || field.startDate > today) return null;
  const hasOnOrAfter = events.some(
    (e) => e.fieldId === field.id && e.date >= field.startDate
  );
  if (hasOnOrAfter) return null;
  const daysSinceStart = diffDays(field.startDate, today);
  return {
    id: makeId('ev'),
    fieldId: field.id,
    date: daysSinceStart <= 10 ? field.startDate : today,
    type: 'moisture',
    level: daysSinceStart <= 10 ? 'moist' : 'half',
    assumed: true,
  };
}

function readDataset() {
  try {
    return loadDataset();
  } catch {
    showBanner('Saqlangan ma’lumotlarni o‘qib bo‘lmadi.');
    return null;
  }
}

function applyDataset(dataset) {
  for (const field of state.fields) {
    const next = dataset.fields.find((f) => f.id === field.id);
    const moved = !next || next.lat !== field.lat || next.lon !== field.lon || shapeKey(next)!==shapeKey(field);
    if (moved || seasonEnd(next) !== seasonEnd(field) || next.areaHa !== field.areaHa || next.cropId !== field.cropId ||
        next.startDate !== field.startDate) state.liveByField.delete(field.id);
    if (moved) dropLive(field.id);
  }
  state.fields = dataset.fields;
  state.events = dataset.events;
  state.deleted = dataset.deleted;
  if (!state.fields.some((f) => f.id === state.activeFieldId)) {
    state.activeFieldId = state.fields[0]?.id ?? null;
  }
}

function changeDataset(change, baseline) {
  const data = readDataset();
  if (!data || !change(data)) return false;
  if (baseline && JSON.stringify(readDataset()) !== baseline) {
    showBanner('Orada yangi yozuv qo‘shildi. Qayta tekshiring.', 'error');
    return false;
  }
  if (!saveDataset(data)) return false;
  applyDataset(data);
  account.schedule();
  return true;
}

function addAnchor(data, field) {
  const anchor = buildAnchorEvent(field, todayTashkent(), data.events);
  if (anchor) data.events.push(anchor);
  return Boolean(anchor);
}

function ensureAnchor(fieldId) {
  if (state.isDemo || !fieldId) return;
  changeDataset((data) => addAnchor(data, data.fields.find((f) => f.id === fieldId)));
}

function repaint() {
  if (state.keepOpen) state.renderPending = true;
  else render();
}

function rebuildModel() {
  const field = getActiveField();
  if (!field) {
    state.model = null;
    return null;
  }
  const region = getRegion(field.regionId);
  const live = getActiveLive();
  const fieldEvents = getEventsForField(field.id);
  const today = getToday();
  try {
    state.model = buildModel({
      field,
      region,
      live,
      events: fieldEvents,
      today,
      now: state.isDemo ? '2026-07-15T14:00:00+05:00' : new Date().toISOString(),
      place: placeAt(field.lat, field.lon),
    });
  } catch {
    state.model = null;
  }
  return state.model;
}

function updateHeader() {
  if (fieldSlotEl) {
    clear(fieldSlotEl);
    if (state.isDemo) {
      fieldSlotEl.appendChild(el('span', { className: 'demo-pill', text: 'Namuna' }));
    } else if (state.fields.length > 0) {
      const active = getActiveField();
      const select = el(
        'select',
        {
          className: 'field-pill-select',
          'aria-label': 'Faol dalani tanlang',
          onChange: (ev) => {
            if (ev.target.value === '__new__') {
              goToNewField();
            } else {
              selectField(ev.target.value);
            }
          },
        },
        state.fields.map((f) =>
          el('option', {
            value: f.id,
            selected: active && f.id === active.id,
            text: f.name,
          })
        ),
        el('option', { value: '__new__', text: '+ Yangi dala' })
      );
      fieldSlotEl.appendChild(
        el(
          'div',
          { className: 'field-pill-wrap' },
          select,
          el('span', { className: 'field-pill-caret', 'aria-hidden': 'true' }, icon('chevron'))
        )
      );
    }
  }

  if (refreshDotEl && refreshBtnEl) {
    const live = getActiveLive();
    let cls = 'is-muted';
    let label = 'Ob-havoni yangilash';
    if (state.loading) {
      cls = 'is-info';
      label = 'Ob-havo yangilanmoqda';
    } else if (state.isDemo) {
      cls = 'is-warn';
      label = 'Namuna rejimi';
    } else if (!live) {
      cls = 'is-muted';
      label = 'Ob-havo hali yuklanmagan — yangilash';
    } else if (live.offline || live.source === 'climate') {
      cls = 'is-warn';
      label = 'Oflayn yoki o‘rtacha iqlim — yangilash';
    } else if (live.source === 'live' || live.source === 'cache') {
      cls = 'is-ok';
      label = 'Ob-havo yangilangan — qayta yuklash';
    }
    refreshDotEl.className = `status-dot ${cls}`;
    refreshBtnEl.setAttribute('aria-label', label);
    refreshBtnEl.title = label;
  }
}

function updateRunningBar() {
  const boxSlot = document.getElementById('home-box');
  if (boxSlot) renderBoxNote(boxSlot, buildCtx());
  if (!runningBarEl) return;
  const isRunning = shouldShowRunningBar(state.pump);
  if (isRunning) {
    document.body.classList.add('has-running-bar');
    runningBarEl.hidden = false;
    try {
      renderRunningBar(runningBarEl, buildCtx());
    } catch {
      clear(runningBarEl);
    }
  } else {
    document.body.classList.remove('has-running-bar');
    runningBarEl.hidden = true;
    clear(runningBarEl);
  }
}

function updateNavActive() {
  const hasPump=['paired','offline'].includes(state.pump?.state)||shouldShowRunningBar(state.pump);
  for(const btn of navButtons) {
    if(btn.dataset.route==='pump')btn.hidden=!hasPump;
    if(btn.dataset.route==='history')btn.hidden=hasPump;
  }
  const navTab = (state.route==='pump'&&!hasPump || state.route==='history'&&hasPump) ? 'field' : SUB_ROUTES_OF_FIELD.has(state.route) ? 'field' : state.route;
  for (const btn of navButtons) {
    btn.setAttribute('aria-current', btn.dataset.route === navTab ? 'page' : 'false');
  }
}

function parseRouteFromHash() {
  const raw = (window.location.hash || '').replace(/^#/, '').trim();
  if (!raw || raw === 'home') return 'today';
  return VALID_ROUTES.has(raw) ? raw : 'today';
}

function writeHash(route) {
  const target = `#${route}`;
  if (window.location.hash === target) return;
  settingHash = true;
  window.location.hash = target;
  window.setTimeout(() => {
    settingHash = false;
  }, 0);
}

function fieldMatchesLiveInput(field) {
  const current = state.fields.find((f) => f.id === field.id);
  return Boolean(current && current.lat === field.lat && current.lon === field.lon &&
    current.areaHa === field.areaHa && current.startDate === field.startDate &&
    current.cropId === field.cropId && current.satellite === field.satellite &&
    seasonEnd(current) === seasonEnd(field) && shapeKey(current)===shapeKey(field));
}

function buildSyncPayload() {
  const today = todayTashkent();
  const forBox = ({book,boundary,satellite,pendingSeason,...rest}, source) => ({...rest, seasonEnd:seasonEnd(source)});
  const prepare = (f) => {
    const region = getRegion(f.regionId);
    const live = state.liveByField.get(f.id) || null;
    const fieldEvents = state.events.filter((e) => e.fieldId === f.id);
    try {
      const m = buildModel({ field: f, region, live, events: fieldEvents, today });
      if (m && typeof m.bridgeField === 'function') {
        return m.bridgeField() || stripComputed(f);
      }
    } catch {
      // Fall back to stored field
    }
    return stripComputed(f);
  };
  const preparedFields = state.fields.map((f) => {
    const field = forBox(prepare(f), f);
    if (!f.pendingSeason) return field;
    // The box starts a planned season by itself on its sowing day, also when nobody opens the app.
    const next = startedSeason(f);
    return { ...field, nextSeason: forBox(prepare(next), next) };
  });
  const fieldIds = new Set(preparedFields.map((field) => field.id));
  const payload = {
    fields: preparedFields,
    events: engineEvents(state.events).filter((event) => fieldIds.has(event.fieldId)),
    deletedFieldIds: state.deleted.fields,
    deletedEventIds: state.deleted.events,
  };
  return { payload, signature: JSON.stringify(payload) };
}

function fieldRevision(field) {
  const time = Date.parse(field?.updatedAt);
  return Number.isFinite(time) ? time : -Infinity;
}

// The box gets overlapping meter readings with the shared part taken off; a stored record keeps its full reading.
function wholeReading({ overlapping, ...event }) {
  return event.type === 'irrigation' && event.meterAfter > event.meterBefore
    ? { ...event, m3: event.meterAfter - event.meterBefore } : event;
}

function mergeSyncReply(data, reply) {
  const deletedFields = new Set([...data.deleted.fields, ...(reply.deletedFieldIds ?? [])]);
  const deletedEvents = new Set([...data.deleted.events, ...(reply.deletedEventIds ?? [])]);
  const fields = new Map(data.fields.filter((field) => !deletedFields.has(field.id)).map((field) => [field.id, field]));
  for (const field of reply.fields) {
    if (typeof field?.id !== 'string' || !field.id || deletedFields.has(field.id)) continue;
    const local = fields.get(field.id);
    if (!local || fieldRevision(field) > fieldRevision(local)) {
      // These stay on the phone: a reply must never switch on satellite sharing or replace the farmer's book.
      const {book:_book,boundary:_boundary,satellite:_satellite,pendingSeason:_plan,nextSeason:_next,...incoming} = stripComputed(field);
      const merged = {...local,...incoming};
      // A planned season cuts the current one short for the box; that is not the end the farmer has set.
      const known = local?.startDate === field.startDate && field.seasonEnd === seasonEnd(local);
      if (!known && isValidIsoDate(field.seasonEnd) && field.seasonEnd >= field.startDate) {
        const book = merged.book ?? {seasons:[],orders:[],supplier:'',point:'',pump:''};
        const current = book.seasons.find(s=>s.start===field.startDate);
        merged.book = {...book,seasons:[...book.seasons.filter(s=>s!==current),{...current,start:field.startDate,end:field.seasonEnd}]};
      }
      if (merged.pendingSeason?.startDate <= merged.startDate) delete merged.pendingSeason;
      if (local && (local.lat!==field.lat||local.lon!==field.lon)) Object.assign(merged,{boundary:null,satellite:false});
      fields.set(field.id, carryToPending(local, merged));
    }
  }
  const events = new Map(data.events
    .filter((event) => fields.has(event.fieldId) && !deletedEvents.has(event.id))
    .map((event) => [event.id, event]));
  for (const event of engineEvents(reply.newEvents)) {
    if (!fields.has(event.fieldId) || deletedEvents.has(event.id) || events.has(event.id)) continue;
    events.set(event.id, wholeReading(event));
  }
  return {
    fields: [...fields.values()],
    events: [...events.values()],
    deleted: {
      fields: mergeDeletedIds(data.deleted.fields, reply.deletedFieldIds),
      events: mergeDeletedIds(data.deleted.events, reply.deletedEventIds),
    },
  };
}

function currentDataset() {
  return { fields: state.fields, events: state.events, deleted: state.deleted };
}

function scheduleSync({ force = false } = {}) {
  if (state.isDemo || state.pump?.state !== 'paired') return;
  if (force) state.pendingPairedSync = true;
  if (syncInFlight) {
    syncQueued = true;
    return;
  }
  if (syncTimer) window.clearTimeout(syncTimer);
  syncTimer = window.setTimeout(async () => {
    syncTimer = null;
    if (state.isDemo || state.pump?.state !== 'paired') return;
    const data = readDataset();
    if (!data) return;
    if (JSON.stringify(data) !== JSON.stringify(currentDataset())) {
      applyDataset(data);
      rebuildModel();
      repaint();
    }
    const { payload, signature } = buildSyncPayload();
    const stale = Date.now() - state.lastSyncSuccessAt >= FIFTEEN_MINUTES_MS;
    if (!state.pendingPairedSync && signature === state.lastSyncSignature && !stale) return;

    syncInFlight = true;
    state.pendingPairedSync = false;
    const sent = JSON.stringify(currentDataset());
    try {
      const reply = await state.pump.sync(payload);
      if (!reply.ok) return;
      const latest = readDataset();
      if (!latest) return;
      if (JSON.stringify(latest) !== sent) syncQueued = true; // another tab wrote meanwhile
      const merged = mergeSyncReply(latest, reply);
      const changed = JSON.stringify(merged) !== JSON.stringify(latest);
      if (changed && !saveDataset(merged)) {
        state.syncSaveFailed = true;
        if (state.route === 'pump') repaint();
        return;
      }
      const syncSaveFailed = state.syncSaveFailed;
      state.syncSaveFailed = false;
      state.lastSyncSignature = signature;
      if (changed) account.schedule();
      state.lastSyncSuccessAt = Date.now();
      if (JSON.stringify(merged) !== JSON.stringify(currentDataset())) {
        applyDataset(merged);
        rebuildModel();
        repaint();
        if (!getActiveLive()) refresh(false);
      } else if (syncSaveFailed && state.route === 'pump') {
        repaint();
      }
    } finally {
      syncInFlight = false;
      if (syncQueued) {
        syncQueued = false;
        scheduleSync();
      }
    }
  }, 2000);
}

function isLiveStale(live) {
  const timestamp = live?.dailyFetchedAt ?? live?.fetchedAt;
  if (!timestamp) return true;
  const ts = Date.parse(timestamp);
  return !Number.isFinite(ts) || Date.now() - ts >= THREE_HOURS_MS ||
    tashkentDateFromIso(timestamp) !== todayTashkent();
}

async function refresh(force = false, { weatherOnly = false } = {}) {
  if (state.isDemo) {
    if (force) showBanner('Namuna rejimida tayyor ma’lumotlar ishlatilmoqda.', 'info');
    return;
  }
  const field = getActiveField();
  if (!field || state.regions.length === 0) return;

  const reqSeq = ++refreshSeq;
  const reqFieldId = field.id;
  const isValidTarget = () => !state.isDemo && fieldMatchesLiveInput(field);
  const isCurrentActive = () => !state.isDemo && getActiveField()?.id === reqFieldId;

  const applyLiveUpdate = (liveState) => {
    if (!liveState || !isValidTarget() || reqSeq !== refreshSeq) return;
    state.liveByField.set(reqFieldId, liveState);
    if (!isCurrentActive()) return;
    rebuildModel();
    updateHeader();
    if (!state.keepOpen) {
      render();
    } else {
      state.renderPending = true;
    }
  };

  state.loading = true;
  updateHeader();
  if (!getActiveLive() && isCurrentActive() && !state.keepOpen) render(); // "loading", not "no internet"

  let result = null;
  try {
    result = await loadLive(field, {
      today: todayTashkent(),
      force,
      onUpdate: applyLiveUpdate,
    });
  } catch {
    result = null;
  }

  const isLatest = reqSeq === refreshSeq;
  if (isLatest) {
    state.loading = false;
  }

  if (result && isValidTarget() && isLatest) {
    state.liveByField.set(reqFieldId, result);
  }

  if (!isCurrentActive()) {
    if (isLatest) updateHeader();
    return;
  }

  rebuildModel();
  updateHeader();
  scheduleSync();

  if (force && !weatherOnly && isLatest && result) {
    if (result.source === 'live' && !result.offline) {
      showBanner('Ob-havo ma’lumotlari yangilandi.', 'ok');
    } else if (result.source === 'cache' || result.offline) {
      showBanner('Internet yo‘q yoki javob kelmadi — saqlangan ma’lumot ishlatilmoqda.', 'info');
    } else {
      showBanner('Internet yo‘q — viloyat o‘rtachasi ishlatilmoqda.', 'info');
    }
  }

  if (!state.keepOpen) {
    render();
  } else {
    state.renderPending = true;
  }
}

function focusRouteHeading() {
  const heading = mainEl.querySelector('h1, h2') || mainEl;
  heading.setAttribute('tabindex', '-1');
  heading.focus();
}

function navigate(route, opts = {}) {
  const safeRoute = route === 'home' ? 'today' : VALID_ROUTES.has(route) ? route : 'today';
  const changed = state.route !== safeRoute;
  routeVersion += 1;
  state.route = safeRoute;
  state.keepOpen = false;
  state.renderPending = false;
  state.fieldFormOptions = safeRoute === 'field-edit' ? opts : {};
  updateNavActive();
  writeHash(safeRoute);
  render();
  if (changed) focusRouteHeading();
  window.scrollTo(0, 0);

  if (!state.isDemo && (safeRoute === 'today' || safeRoute === 'forecast') && state.regions.length > 0) {
    const field = getActiveField();
    if (field && isLiveStale(getActiveLive())) {
      refresh(false);
    }
  }
}

function selectField(fieldId) {
  if (state.isDemo) return;
  if (!state.fields.some((f) => f.id === fieldId)) return;
  state.activeFieldId = fieldId;
  saveActiveFieldId(fieldId);
  ensureAnchor(getActiveField()?.id);
  rebuildModel();
  updateHeader();
  render();
  refresh(false);
}

function goToNewField() {
  if (state.isDemo) {
    state.isDemo = false;
    state.demoEvents = [];
  }
  navigate('field-new');
}

function editField(fieldId, section = null, { planned = false } = {}) {
  if (state.isDemo) {
    showBanner('Namuna dalani tahrirlab bo‘lmaydi — o‘z dalangizni qo‘shing.', 'info');
    return;
  }
  navigate('field-edit', { fieldId, focusSection: section, planned });
}

function stampField(field, previous) {
  const now = Math.max(Date.now(), fieldRevision(previous) + 1);
  return stripComputed({ ...field, updatedAt: new Date(now).toISOString() });
}

function staleEdit(field,original) {
  if (original && fieldRevision(field) === fieldRevision(original) &&
      JSON.stringify(field)===JSON.stringify(original)) return false;
  showBanner('Boshqa oynada dala o‘zgargan. Saqlanmadi. Sahifani yangilab qayta kiriting.', 'error');
  return true;
}

function saveField(rawField, isNew, initialEvent = null, mode='correct',original=null) {
  if (rawField.gwSource === 'map' && state.gmrMap) { // the field may have moved
    const place = placeAt(rawField.lat, rawField.lon);
    rawField = { ...rawField, gwDepthM: place?.gwDepthM ?? null, gwSource: place ? 'map' : null };
  }
  if (!changeDataset((data) => {
    const index = data.fields.findIndex((field) => field.id === rawField.id);
    const previous = data.fields[index];
    if (isNew ? previous || data.deleted.fields.includes(rawField.id) : !previous) {
      showBanner('Dala o‘zgargan. Dalalar ro‘yxatini tekshiring.');
      return false;
    }
    if(!isNew && staleEdit(previous,original))return false;
    const moved=previous&&(previous.lat!==rawField.lat||previous.lon!==rawField.lon);
    if (previous && mode === 'new' && rawField.startDate > todayTashkent()) {
      data.fields[index] = stampField({...previous, pendingSeason:rawField}, previous);
      return true;
    }
    if (previous?.pendingSeason && rawField.startDate >= previous.pendingSeason.startDate && mode !== 'new') {
      showBanner('Avval kelgusi mavsumni tekshiring.', 'error');
      return false;
    }
    const seasonChange=mode === 'new' ? {pendingSeason:null} : {};
    if(previous && previous.startDate!==rawField.startDate){
      seasonChange.book=mode==='new'?newSeason(previous,rawField.startDate):correctSeason(previous,rawField.startDate);
      if(!seasonChange.book){
        showBanner('Yangi sana boshqa mavsumga to‘g‘ri keladi yoki mavsum yakunidan keyin.', 'error');
        return false;
      }
    }
    const field = stampField(carryToPending(previous,{...previous,...rawField,...seasonChange,...(moved?{boundary:null,satellite:false}:{})}), previous);
    if (isNew) {
      data.fields.push(field);
      if (initialEvent) data.events.push({ ...initialEvent, id: makeId('ev'), fieldId: field.id });
    } else {
      data.fields[index] = field;
    }
    if (isNew || previous.startDate !== field.startDate) addAnchor(data, field);
    return true;
  })) return false;

  state.activeFieldId = rawField.id;
  saveActiveFieldId(rawField.id);
  rebuildModel();
  scheduleSync();
  showBanner(mode === 'new' && rawField.startDate > todayTashkent()
    ? 'Kelgusi mavsum saqlandi. '+rawField.startDate+' kuni ilova ochilganda boshlanadi.'
    : isNew ? 'Yangi dala qo‘shildi.' : 'Dala saqlandi.', 'ok');
  navigate('today');
  return true;
}

function activateDueSeasons() {
  const today = todayTashkent();
  const due = field => field.pendingSeason && field.pendingSeason.startDate <= today;
  if (!state.fields.some(due)) return false;
  const started = changeDataset(data => {
    for (const [i, previous] of data.fields.entries()) {
      if (!due(previous)) continue;
      const field = stampField(startedSeason(previous),previous);
      data.fields[i] = field;
      addAnchor(data,field);
    }
    return true;
  });
  if (started) scheduleSync({force:true});
  return started;
}

function patchField(id, props, original) {
  if (state.isDemo || !props || typeof props !== 'object') return false;
  if (!changeDataset((data) => {
    const index = data.fields.findIndex((field) => field.id === id);
    if (index < 0) return false;
    const field = data.fields[index];
    if(staleEdit(field,original))return false;
    data.fields[index] = stampField(carryToPending(field, { ...field, ...props, id }), field);
    return true;
  })) return false;
  rebuildModel();
  scheduleSync();
  repaint();
  if (!getActiveLive()) refresh(false);
  return true;
}

function deleteField(fieldId) {
  if (!changeDataset((data) => {
    if (!data.fields.some((field) => field.id === fieldId)) return false;
    data.deleted.fields = mergeDeletedIds(data.deleted.fields, [fieldId]);
    data.fields = data.fields.filter((field) => field.id !== fieldId);
    data.events = data.events.filter((event) => event.fieldId !== fieldId);
    return true;
  })) return false;
  saveActiveFieldId(state.activeFieldId);
  rebuildModel();
  scheduleSync();
  showBanner('Dala va uning yozuvlari o‘chirildi.', 'ok');
  navigate('today');
  return true;
}

function addEvent(eventPayload) {
  if (!eventPayload) return false;
  if (typeof eventPayload.date === 'string' && eventPayload.date > getToday()) {
    showBanner('Kelajakdagi sanaga yozuv qo‘shib bo‘lmaydi.', 'error');
    return false;
  }
  const entry = { ...eventPayload, id: eventPayload.id || makeId('ev') };
  function duplicate(events) {
    const prior=events.find(e=>readingsOverlap(e,entry));
    if(!prior)return false;
    showBanner('Hisoblagich oralig‘i avvalgi yozuv bilan kesishadi · '+prior.date+' · '+prior.meterBefore+' → '+prior.meterAfter+' m³. Tarixni tekshiring.', 'error');
    return true;
  }
  if (state.isDemo) {
    if(duplicate(state.demoEvents))return false;
    state.demoEvents = [...state.demoEvents, entry];
  } else {
    if (!changeDataset((data) => {
      if (!data.fields.some((field) => field.id === entry.fieldId)) {
        showBanner('Bu dala o‘chirilgan. Yozuv saqlanmadi.');
        return false;
      }
      if (duplicate(data.events)) return false;
      if (data.deleted.events.includes(entry.id)) {
        showBanner('Bu yozuv o‘chirilgan. Yangi yozuv kiriting.');
        return false;
      }
      if (!data.events.some((event) => event.id === entry.id)) data.events.push(entry);
      return true;
    })) return false;
    justAdded = [...justAdded.filter((item) => Date.now() - item.at < 5000), { at: Date.now(), entry }];
    scheduleSync();
  }
  rebuildModel();
  repaint();
  return true;
}

function deleteEvent(eventId) {
  if (state.isDemo) {
    state.demoEvents = state.demoEvents.filter((event) => event.id !== eventId);
  } else {
    if (!changeDataset((data) => {
      const target = data.events.find((event) => event.id === eventId);
      if (!target) return false;
      data.events = data.events.filter((event) => event.id !== eventId);
      data.deleted.events = mergeDeletedIds(data.deleted.events, [eventId]);
      addAnchor(data, data.fields.find((field) => field.id === target.fieldId));
      return true;
    })) return false;
    scheduleSync();
  }
  rebuildModel();
  showBanner('Yozuv o‘chirildi.', 'ok');
  repaint();
  return true;
}

function fingerprint({ fields, events }) {
  let hash = 0;
  const text = JSON.stringify([fields, events]);
  for (let i = 0; i < text.length; i++) hash = (Math.imul(hash, 31) + text.charCodeAt(i)) | 0;
  return `${text.length}:${hash}`;
}

function restoreBackup(fields, events, baseline) {
  if (!changeDataset((data) => {
    if (JSON.stringify(data) !== baseline) {
      showBanner('Boshqa oynada o‘zgarish bor. Zaxirani saqlab bo‘lmadi. Yangi yozuvlarni tekshiring.', 'error');
      return false;
    }
    try {
      // Restoring again with nothing new in between must not replace the copy that still has the farmer's records.
      if (!localStorage.getItem('tomchi.beforeRestore') || localStorage.getItem('tomchi.afterRestore') !== fingerprint(data)) {
        localStorage.setItem('tomchi.beforeRestore', JSON.stringify(buildBackupPayload(data)));
      }
    } catch {
      showBanner('Qaytish nusxasini saqlab bo‘lmadi. Tiklash bekor qilindi.', 'error');
      return false;
    }
    const fieldIds = new Map(fields.map((field) => [
      field.id, data.deleted.fields.includes(field.id) ? makeId('f') : field.id,
    ]));
    // Newer than what is here now, or the pump box would send that version back.
    const nextFields = fields.map((field) => stampField({ ...field, id: fieldIds.get(field.id),
      ...(field.pendingSeason ? { pendingSeason: { ...field.pendingSeason, id: fieldIds.get(field.id) } } : {}) },
      [field, ...data.fields.filter((current) => current.id === field.id)]
        .filter((item) => fieldRevision(item) <= Date.now() + 24 * 60 * 60 * 1000)
        .reduce((a, b) => (fieldRevision(b) > fieldRevision(a) ? b : a), {})));
    const nextEvents = events.map((event) => {
      const fieldId = fieldIds.get(event.fieldId);
      const renewId = fieldId !== event.fieldId || data.deleted.events.includes(event.id);
      return { ...event, fieldId, id: renewId ? makeId('ev') : event.id };
    });
    const retainedFields = new Set(nextFields.map((field) => field.id));
    // Water the pump gave after the backup was made is in the soil: forgetting it would irrigate twice.
    const inBackup = new Set(nextEvents.map((event) => event.id));
    nextEvents.push(...data.events.filter((event) => event.source === 'bridge'
      && retainedFields.has(event.fieldId) && !inBackup.has(event.id)));
    const retainedEvents = new Set(nextEvents.map((event) => event.id));
    data.deleted.fields = mergeDeletedIds(data.deleted.fields,
      data.fields.filter((field) => !retainedFields.has(field.id)).map((field) => field.id));
    data.deleted.events = mergeDeletedIds(data.deleted.events,
      data.events.filter((event) => !retainedEvents.has(event.id)).map((event) => event.id));
    data.fields = nextFields;
    data.events = nextEvents;
    for (const field of data.fields) addAnchor(data, field);
    return true;
  }, baseline)) return false;

  activateDueSeasons();
  try { localStorage.setItem('tomchi.afterRestore', fingerprint(readDataset())); } catch { /* the next restore makes a new copy */ }
  state.activeFieldId = state.fields[0]?.id ?? null;
  saveActiveFieldId(state.activeFieldId);
  rebuildModel();
  scheduleSync();
  showBanner(`Tiklandi: ${state.fields.length} ta dala va ${state.events.length} ta yozuv.`, 'ok');
  navigate('today');
  return true;
}

async function enterDemo() {
  if (!state.demoLiveState) {
    try {
      state.demoLiveState = await demoLive();
    } catch {
      state.demoLiveState = null;
      showBanner('Namuna fayli yuklanmadi — iqlim o‘rtachasi ishlatiladi.', 'info');
    }
  }
  state.isDemo = true;
  state.demoEvents = [];
  rebuildModel();
  navigate('today');
}

function exitDemo() {
  state.isDemo = false;
  state.demoEvents = [];
  rebuildModel();
  navigate('today');
}

function keepOpen(flag) {
  state.keepOpen = Boolean(flag);
  if (!state.keepOpen && state.renderPending) {
    state.renderPending = false;
    render();
  }
}

function buildCtx() {
  const ctxFields=state.fields.slice();
  const activeField = getActiveField();
  const version = routeVersion;
  return {
    regions: state.regions,
    fields: state.fields,
    get events() {
      return getEvents();
    },
    activeField,
    modelFor(f){
      if(f.id===activeField?.id)return state.model;
      try{return buildModel({field:f,region:getRegion(f.regionId),live:state.liveByField.get(f.id)||null,events:getEventsForField(f.id),today:getToday(),place:placeAt(f.lat,f.lon)});}catch{return null;}
    },
    sourceFor(f){
      const live=state.liveByField.get(f.id);
      return !live?.daily?'Hududiy iqlim · taxmin':isLiveStale(live)?'Saqlangan prognoz · yangilang':'Prognoz';
    },
    isDemo: state.isDemo,
    today: getToday(),
    model: state.model,
    live: getActiveLive(),
    loading: state.loading,
    pump: state.pump,
    getRegion,
    placeAt,
    isRegionCentre,
    getEvents,
    getEventsForField,
    navigate,
    selectField,
    goToNewField,
    editField,
    saveField:(raw,isNew,initial,mode)=>saveField(raw,isNew,initial,mode,ctxFields.find(f=>f.id===raw.id)),
    patchField:(id,props)=>patchField(id,props,ctxFields.find(f=>f.id===id)),
    deleteField,
    addEvent,
    deleteEvent,
    restoreBackup,
    backupBaseline: () => JSON.stringify(readDataset()),
    refresh,
    offlineText,
    account,
    redraw: render,
    enterDemo,
    exitDemo,
    showBanner,
    keepOpen: (flag) => {
      if (version === routeVersion) keepOpen(flag);
    },
    redrawPump: () => {
      if (state.route === 'pump') render();
      else updateRunningBar();
    },
    syncSaveFailed: state.syncSaveFailed,
  };
}

function render() {
  const focusedHeading = mainEl.querySelector('h1, h2');
  const preserveFocus = focusedHeading && focusedHeading === document.activeElement;
  state.renderPending = false;
  updateHeader();
  updateNavActive();
  updateRunningBar();
  state.pump?.setOnPumpTab(state.route === 'pump');
  const ctx = buildCtx();
  switch (state.route) {
    case 'today':
      renderHome(mainEl, ctx);
      break;
    case 'forecast':
      renderForecast(mainEl, ctx);
      break;
    case 'crop':
      renderCrop(mainEl, ctx);
      break;
    case 'pump':
      renderPump(mainEl, ctx);
      break;
    case 'field':
      renderField(mainEl, ctx);
      break;
    case 'field-edit': {
      const current = state.isDemo ? null : getActiveField();
      const opts = state.fieldFormOptions && state.fieldFormOptions.fieldId !== undefined
        ? state.fieldFormOptions
        : { fieldId: current ? current.id : null };
      renderFieldForm(mainEl, ctx, opts);
      break;
    }
    case 'field-new':
      renderOnboarding(mainEl, ctx);
      break;
    case 'quick':
      renderQuick(mainEl, ctx);
      break;
    case 'history':
      renderHistory(mainEl, ctx);
      break;
    case 'guide':
      renderGuide(mainEl, ctx);
      break;
    case 'settings':
      renderSettings(mainEl, ctx);
      break;
    case 'backup':
      renderBackup(mainEl, ctx);
      break;
    case 'account':
      renderAccount(mainEl, ctx);
      break;
    case 'install':
      renderInstall(mainEl, ctx);
      break;
    case 'about':
      renderAbout(mainEl, ctx);
      break;
    default:
      renderHome(mainEl, ctx);
  }
  if(state.route==='today'&&ctx.activeField&&mainEl.firstElementChild){
    const view=mainEl.firstElementChild;
    view.classList.add('today-layout');
    const side=el('aside',{className:'day-side'});
    const queue=fieldQueue(ctx);if(queue)side.appendChild(queue);
    const days=(ctx.model?.plan?.days||[]).filter(d=>d.irrigationM3>0);
    if(days.length)side.appendChild(el('section',{className:'sec wide-plan'},el('h2',{className:'sec-title',text:'15 kunlik suv rejasi'}),days.map(day=>el('div',{className:'row'},el('span',{className:'row-main',text:formatDateUz(day.date)}),el('strong',{text:formatM3(day.irrigationM3)}))),el('button',{className:'btn',text:'Rejani ochish',onClick:()=>navigate('forecast')})));
    if(side.childNodes.length)view.appendChild(side);
  }
  if (preserveFocus) focusRouteHeading();
}

for (const btn of navButtons) {
  btn.addEventListener('click', () => {
    navigate(btn.dataset.route);
  });
}

document.getElementById('btn-settings')?.addEventListener('click', () => navigate('settings'));

if (refreshBtnEl) {
  refreshBtnEl.addEventListener('click', () => refresh(true));
}

document.querySelector('.skip-link')?.addEventListener('click', (event) => {
  event.preventDefault();
  mainEl.focus();
});

window.addEventListener('storage', (event) => {
  if (!isDatasetStorageKey(event.key)) return;
  const data = readDataset();
  if (!data) return;
  const lost = keepLost(data, justAdded.filter((item) => Date.now() - item.at < 5000).map((item) => item.entry));
  if (lost.length) {
    data.events.push(...lost);
    saveDataset(data);
  }
  if (JSON.stringify(data) === JSON.stringify(currentDataset())) return;
  const previouslyActive = getActiveField()?.id;
  applyDataset(data);
  rebuildModel();
  repaint();
  scheduleSync();
  if (!getActiveLive() || previouslyActive !== getActiveField()?.id) refresh(false);
});

window.addEventListener('hashchange', () => {
  if (window.location.hash === '#app-main') {
    window.history?.replaceState(null, '', `#${state.route}`);
    mainEl.focus();
    return;
  }
  if (settingHash) return;
  const target = parseRouteFromHash();
  if (target !== state.route) {
    routeVersion += 1;
    state.route = target;
    state.fieldFormOptions = {};
    state.keepOpen = false;
    state.renderPending = false;
    updateNavActive();
    render();
    focusRouteHeading();
    window.scrollTo(0, 0);
  }
});

function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', async () => {
      try {
        const registration = await navigator.serviceWorker.register('./sw.js');
        navigator.serviceWorker.ready.then(reg=>{
          const channel=new MessageChannel();
          channel.port1.onmessage=e=>{
            offlineText=e.data?'Ilova internetsiz ham ochiladi.':'Internetsiz ishlash fayllari hali to‘liq yuklanmadi.';
            if(state.route==='settings')repaint();
            channel.port1.close();
          };
          reg.active?.postMessage('check-core',[channel.port2]);
        });
        // A version downloaded last time is waiting: switch now, before the farmer starts typing.
        if (registration.waiting && navigator.serviceWorker.controller) {
          navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload(), { once: true });
          registration.waiting.postMessage('activate');
        }
      } catch {
        // Offline cache is optional outside HTTPS/localhost
      }
    });
  }
}

async function checkFreshnessAndRefresh() {
  const nowToday = todayTashkent();
  // Also on later checks of the same day: the first try may have failed on a full phone.
  const started = !state.isDemo && activateDueSeasons();
  if (started || nowToday !== state.lastToday) {
    state.lastToday = nowToday;
    rebuildModel();
    if (!state.keepOpen) render();
    else state.renderPending = true;
  }
  if (state.isDemo || state.regions.length === 0 || state.loading) return;
  const field = getActiveField();
  if (!field) return;
  const live = getActiveLive();
  if (isLiveStale(live)) {
    refresh(false);
  } else if (await newRunAvailable(field) && getActiveField() === field && !state.loading) {
    refresh(true, { weatherOnly: true });
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    checkFreshnessAndRefresh();
    account.schedule();
  }
});
window.addEventListener('online', () => account.schedule());

// Check Tashkent midnight rollover every minute.
window.setInterval(() => {
  if (todayTashkent() !== state.lastToday) {
    checkFreshnessAndRefresh();
  }
}, 60 * 1000);

// Check weather freshness every 30 minutes while visible.
window.setInterval(() => {
  if (document.visibilityState === 'visible') {
    checkFreshnessAndRefresh();
  }
}, 30 * 60 * 1000);

/** Keep a copy of what is on the phone, then put other records in its place. */
function replaceDataset(next) {
  return changeDataset((data) => {
    try {
      localStorage.setItem('tomchi.beforeRestore', JSON.stringify(buildBackupPayload(data)));
    } catch {
      showBanner('Qaytish nusxasini saqlab bo‘lmadi. Hech narsa almashtirilmadi.', 'error');
      return false;
    }
    Object.assign(data, next);
    return true;
  });
}

function showNewRecords() {
  rebuildModel();
  repaint();
  scheduleSync();
  if (!getActiveLive()) refresh(false);
}

const account = createAccount({
  url: document.querySelector('meta[name="account-server"]')?.getAttribute('content') ?? '',
  host: {
    read: readDataset,
    save(dataset) {
      if (!changeDataset((data) => Boolean(Object.assign(data, dataset)))) return false;
      showNewRecords();
      return true;
    },
    replace(dataset) {
      if (!replaceDataset(dataset)) return false;
      showNewRecords();
      return true;
    },
    regions: () => state.regions,
    today: todayTashkent,
    onChange() {
      if (state.route === 'account' || state.route === 'settings') repaint();
    },
  },
});

function initPump() {
  try {
    state.pump = createPump({
      onChange: () => {
        const wasRunning = state.lastRunning;
        const nowRunning = Boolean(state.pump?.status?.running);
        state.lastRunning = nowRunning;
        const prevPumpState = state.lastPumpState;
        const nowPumpState = state.pump?.state || 'unknown';
        state.lastPumpState = nowPumpState;

        updateRunningBar();
        updateNavActive();

        if (!state.isDemo && nowPumpState === 'paired') {
          const justPaired = prevPumpState !== 'paired';
          const staleByAge =
            state.lastSyncSuccessAt === 0 ||
            Date.now() - state.lastSyncSuccessAt >= FIFTEEN_MINUTES_MS;
          // A finished run has made a new irrigation event on the bridge: fetch it at once.
          const justFinished = wasRunning && !nowRunning;
          if (justPaired || justFinished || (staleByAge && !syncInFlight)) {
            scheduleSync({ force: justPaired || justFinished });
          }
        }

        // Redraw only on a real change: a redraw under the finger would swallow the tap.
        const p = state.pump;
        const st = p?.status;
        const view = JSON.stringify([
          nowPumpState, p?.error, p?.syncError, p?.mayBeRunning, p?.stopVerifying, p?.lastStopFailed, p?.stopError,
          st && { ...st, now: null, weather: { ...st.weather, ageHours: Math.round(st.weather?.ageHours ?? -1) } },
        ]);
        const changed = view !== state.lastPumpView;
        if (state.route === 'pump' && !state.keepOpen && changed) {
          state.lastPumpView = view;
          render();
        } else if (wasRunning !== nowRunning && state.route === 'today' && !state.keepOpen) {
          render();
        }
      },
    });
  } catch {
    state.pump = null;
  }
}

async function init() {
  registerServiceWorker();
  initPump();

  try {
    state.regions = await loadClimateRegions();
  } catch (err) {
    state.regions = [];
    showBanner(err && err.message ? err.message : 'Iqlim ma’lumotlari yuklanmadi.', 'error');
  }

  const dataset = readDataset();
  if (dataset) applyDataset(dataset);
  activateDueSeasons();
  state.lastToday = todayTashkent();

  const savedActive = loadActiveFieldId();
  if (savedActive && state.fields.some((f) => f.id === savedActive)) {
    state.activeFieldId = savedActive;
  } else if (state.fields.length > 0) {
    state.activeFieldId = state.fields[0].id;
  }

  if (state.fields.length > 0) {
    ensureAnchor(getActiveField()?.id);
  }

  state.route = parseRouteFromHash();
  writeHash(state.route);
  rebuildModel();
  render();

  if (state.fields.length > 0 && state.regions.length > 0) {
    refresh(false);
  }
  onInstallChange(() => { if (state.route === 'install') repaint(); });
  // Ask the phone not to clear the records when it runs short of space.
  if (state.fields.length) void navigator.storage?.persist?.().catch(() => {});
  void account.sync();
  void loadGmrMap().then((map) => {
    if (!map) return;
    state.gmrMap = map;
    rebuildModel();
    repaint();
  });
  // Look for the pump box once at start; without a box this is one 404 or a failed request.
  if (!window.location.hostname?.endsWith('.github.io')) void state.pump?.refresh();
}

init();
