import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const source = readFileSync(new URL('sw.js', root), 'utf8');
const listed = [...source.matchAll(/^ {2}'(\.\/[^']*)',$/gm)].map((match) => match[1]);
const version = Number(/'tomchi-v(\d+)'/.exec(source)[1]);
const BASE = 'https://tomchi.example/app/';
const PREFIX = 'tomchi:/app/:';

/** Cache storage as in a browser: named caches, keys resolved against the worker's address. */
function cacheStorage() {
  const stores = new Map();
  const address = (key) => new URL(typeof key === 'string' ? key : key.url, BASE).href;
  return {
    stores,
    async open(name) {
      if (!stores.has(name)) stores.set(name, new Map());
      const store = stores.get(name);
      return {
        match: async (key) => store.get(address(key)),
        put: async (key, value) => { store.set(address(key), value); },
        addAll: async (requests) => { for (const request of requests) store.set(address(request), `${name}:${address(request)}`); },
      };
    },
    keys: async () => [...stores.keys()],
    delete: async (name) => stores.delete(name),
    match: async (key) => [...stores.values()].map((store) => store.get(address(key))).find(Boolean),
  };
}

function worker({ caches = cacheStorage(), fetch = () => new Promise(() => {}), code = source } = {}) {
  const handlers = {};
  const calls = [];
  const self = {
    location: new URL('sw.js', BASE),
    addEventListener: (name, handler) => { handlers[name] = handler; },
    skipWaiting: () => { calls.push('skipWaiting'); },
    clients: { claim: () => { calls.push('claim'); } },
  };
  class Request { constructor(url) { this.url = new URL(url, BASE).href; } }
  vm.runInNewContext(code, { self, URL, Request, fetch, caches });
  const phase = async (name) => {
    let work;
    handlers[name]({ waitUntil: (promise) => { work = promise; } });
    await work;
  };
  return {
    caches, calls, install: () => phase('install'), activate: () => phase('activate'),
    message(data, reply) {
      let work;
      handlers.message({ data, ports: reply ? [{ postMessage: reply }] : [], waitUntil: (promise) => { work = promise; } });
      return work;
    },
    open(path, mode = 'navigate') {
      let answer = null;
      handlers.fetch({
        request: { method: 'GET', mode, url: new URL(path, BASE).href },
        respondWith: (promise) => { answer = promise; },
      });
      return answer;
    },
  };
}

test('after one visit the whole app opens from the phone while the server never answers', { timeout: 2000 }, async () => {
  const app = worker();
  await app.install();
  await app.activate();
  await app.message('check-core', () => {});
  for (const path of ['', '?v=3', 'index.html']) {
    assert.equal(await app.open(path), `${PREFIX}tomchi-v${version}:${BASE}`, path);
  }
  for (const path of listed) assert.ok(await app.open(path, 'cors'), path);
});

test('a first visit goes to the network, other pages and the pump are left alone', async () => {
  const app = worker({ fetch: async () => 'network' });
  assert.equal(await app.open(''), 'network');
  assert.equal(app.open('docs/other.html'), null);
  assert.equal(app.open('/api/status', 'cors'), null);
  assert.equal(app.open('https://api.open-meteo.com/v1/forecast', 'cors'), null);
});

test('an update waits until the app asks for it, so that a page never mixes two versions', async () => {
  const caches = cacheStorage();
  const old = worker({ caches });
  await old.install();
  await old.activate();
  const next = worker({ caches, code: source.replace(`tomchi-v${version}`, `tomchi-v${version + 1}`) });
  await next.install();
  assert.deepEqual(next.calls, []);
  assert.match(await old.open(''), new RegExp(`^${PREFIX}tomchi-v${version}:`));
  assert.match(await old.open('ui/home.mjs', 'cors'), new RegExp(`^${PREFIX}tomchi-v${version}:`));
  next.message('activate');
  assert.deepEqual(next.calls, ['skipWaiting']);
  await next.activate();
  assert.match(await next.open(''), new RegExp(`^${PREFIX}tomchi-v${version + 1}:`));
  assert.match(await next.open('ui/home.mjs', 'cors'), new RegExp(`^${PREFIX}tomchi-v${version + 1}:`));
  assert.deepEqual([...caches.stores.keys()], [`${PREFIX}tomchi-v${version + 1}`]);
});

test('an update removes only its own old versions, never the cache of another app or address', async () => {
  const caches = cacheStorage();
  for (const name of [`${PREFIX}tomchi-v12`, 'tomchi:/other/:tomchi-v12', 'boshqa-ilova']) await caches.open(name);
  const app = worker({ caches });
  await app.install();
  assert.deepEqual(app.calls, []);
  await app.activate();
  assert.deepEqual([...caches.stores.keys()].sort(),
    ['boshqa-ilova', 'tomchi:/other/:tomchi-v12', `${PREFIX}tomchi-v${version}`].sort());
});

test('switching to a new version never waits for the pictures: a waiting switch keeps the app from opening', { timeout: 2000 }, async () => {
  const caches = cacheStorage();
  const { open } = caches;
  let pictures = 0;
  caches.open = async (name) => {
    const cache = await open(name);
    return { ...cache, addAll: (requests) => requests.some(({ url }) => /\.jpg$|leaflet\.js$/.test(url))
      ? (pictures++, new Promise(() => {})) : cache.addAll(requests) };
  };
  const app = worker({ caches });
  await app.install();
  await app.activate();
  assert.equal(pictures, 0);
  assert.ok(await app.open(''));
  // The open page asks for them; it gets its answer although no picture arrives.
  assert.equal(await new Promise((resolve) => { void app.message('check-core', resolve); }), true);
  assert.ok(await app.open(''));
});

test('pictures already stored are not downloaded again', async () => {
  const caches = cacheStorage();
  const app = worker({ caches });
  await app.install();
  await app.activate();
  await app.message('check-core', () => {});
  const { open } = caches;
  let again = 0;
  caches.open = async (name) => ({ ...(await open(name)), addAll: async () => { again++; } });
  await app.message('check-core', () => {});
  assert.equal(again, 0);
});

test('every file of the app is stored for offline use', () => {
  for (const path of listed) assert.ok(existsSync(new URL(path, root)), path);
  for (const path of ['./', './index.html', './app.mjs', './styles.css', './manifest.webmanifest', './icon.svg']) {
    assert.ok(listed.includes(path), path);
  }
  for (const folder of ['ui', 'ui/guide', 'engine', 'data']) {
    for (const name of readdirSync(new URL(folder, root)).filter((name) => /\.(mjs|css|json|jpg)$/.test(name))) {
      assert.ok(listed.includes(`./${folder}/${name}`), `${folder}/${name}`);
    }
  }
});
