const CACHE_NAME = 'tomchi-v36';

const PRECACHE_URLS = [
  './',
  './index.html',
  './styles.css',
  './app.mjs',
  './look-boot.js',
  './manifest.webmanifest',
  './icon.svg',
  './icon-180.png',
  './icon-512.png',
  './ui/crop-pump.css',
  './ui/dom.mjs',
  './ui/look.mjs',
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

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // Bypass the HTTP cache so an updated version never pulls stale files.
    await cache.addAll(PRECACHE_URLS.map((url) => new Request(url, { cache: 'reload' })));
    // A new version waits until the app asks for it at its next opening (see app.mjs), so that an open page
    // never gets modules of two versions. Pages before v30 cannot ask.
    const versions = (await caches.keys()).map((key) => Number(/^tomchi-v(\d+)$/.exec(key)?.[1]));
    if (versions.some((version) => version < 30)) self.skipWaiting();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data === 'activate') self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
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
    caches.open(CACHE_NAME)
      .then((cache) => cache.match(key))
      .then((cached) => cached || fetch(request))
  );
});
