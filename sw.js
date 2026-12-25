const CACHE_PREFIX = 'tomchi:' + new URL('./', self.location.href).pathname + ':';
const CACHE_NAME = CACHE_PREFIX + 'tomchi-v44';

const PRECACHE_URLS = [
  './',
  './index.html',
  './styles.css',
  './app.mjs',
  './look-boot.js',
  './manifest.webmanifest',
  './icon.svg',
  './icon-180.png',
  './icon-192.png',
  './icon-512.png',
  './ui/crop-pump.css',
  './ui/dom.mjs',
  './ui/boundary.mjs',
  './ui/ledger.mjs',
  './ui/station.mjs',
  './ui/vendor/leaflet.css',
  './ui/vendor/leaflet.js',
  './ui/look.mjs',
  './ui/settings.mjs',
  './ui/account.mjs',
  './ui/account-client.mjs',
  './ui/install.mjs',
  './ui/charts.mjs',
  './ui/home.mjs',
  './ui/forecast.mjs',
  './ui/field.mjs',
  './ui/onboarding.mjs',
  './ui/field-form.mjs',
  './ui/history.mjs',
  './ui/quick.mjs',
  './ui/about.mjs',
  './ui/guide.mjs',
  './ui/guide/ariza.jpg',
  './ui/guide/bugun.jpg',
  './ui/guide/ekin.jpg',
  './ui/guide/joy.jpg',
  './ui/guide/namlik.jpg',
  './ui/guide/prognoz.jpg',
  './ui/guide/sarf.jpg',
  './ui/guide/sugordim.jpg',
  './ui/guide/tugmalar.jpg',
  './ui/guide/tuproq.jpg',
  './ui/model.mjs',
  './ui/live.mjs',
  './ui/gmr-map.mjs',
  './ui/storage.mjs',
  './ui/weather.mjs',
  './ui/crop.mjs',
  './ui/pump.mjs',
  './ui/bridge-client.mjs',
  './data/climate.json',
  './data/demo-v2.json',
  './data/gmr-fergana.json',
  './data/gmr-fergana.bin',
  './engine/index.mjs',
  './engine/dates.mjs',
  './engine/crops.mjs',
  './engine/soils.mjs',
  './engine/weather.mjs',
  './engine/hydraulics.mjs',
  './engine/schedule.mjs',
  './engine/ics.mjs',
  './engine/climate-temp.mjs',
  './engine/gmr.mjs',
  './engine/gmr-map.mjs',
  './engine/soildata.mjs',
  './engine/atmos.mjs',
  './engine/phenology.mjs',
  './engine/shifts.mjs',
  './engine/plan15.mjs',
  './engine/satellite.mjs',
  './engine/agronomy.mjs',
];

const core = PRECACHE_URLS.filter((path) => !path.endsWith('.jpg') && !path.endsWith('leaflet.js'));
const optional = PRECACHE_URLS.filter((path) => !core.includes(path));
self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      // Bypass the HTTP cache so an updated version never pulls stale files.
      await cache.addAll(core.map((url) => new Request(url, { cache: 'reload' })));
      // A new version waits until the app asks for it at its next opening (see app.mjs), so that an open page
      // never gets modules of two versions. Pages before v30 cannot ask.
      // Hech bir boshqa loyiha keshini o‘zgartirmaymiz.
    })(),
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'activate') self.skipWaiting();
  if (event.data === 'check-core')
    event.waitUntil(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        const ready = (await Promise.all(core.map((path) => cache.match(path)))).every(Boolean);
        event.ports[0]?.postMessage(ready);
        // Guide pictures and the map library: fetched while the app is open, never while a version is being switched.
        await Promise.allSettled(
          optional.map(async (path) => (await cache.match(path)) || cache.addAll([new Request(path, { cache: 'reload' })])),
        );
      })(),
    );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME).map((key) => caches.delete(key)),
      );
      // Nothing from the network here: until this is done the browser holds back every opening of the app.
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Never intercept /api/ requests or cross-origin requests.
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) {
    return;
  }

  // The page and its modules come from one and the same cache: the app opens at once on a weak signal.
  let key = request;
  if (request.mode === 'navigate') {
    const root = new URL('./', self.location.href).pathname;
    if (url.pathname !== root && url.pathname !== `${root}index.html`) return;
    // Not index.html: a host may redirect it, and a redirected answer cannot open a page.
    key = './';
  }
  event.respondWith(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.match(key))
      .then((cached) => cached || fetch(request)),
  );
});
