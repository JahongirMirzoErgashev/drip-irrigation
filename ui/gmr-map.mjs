import { openGmrMap } from '../engine/index.mjs';

let loading = null;

async function read() {
  const [meta, file] = await Promise.all(['../data/gmr-fergana.json', '../data/gmr-fergana.bin'].map(async (path) => {
    const res = await fetch(new URL(path, import.meta.url));
    if (!res.ok) throw new Error(`${path}: ${res.status}`);
    return res;
  }));
  const packed = await file.arrayBuffer();
  const head = new Uint8Array(packed, 0, 2);
  const bytes = head[0] === 0x1f && head[1] === 0x8b // a host may have unpacked it already
    ? await new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
    : packed;
  return openGmrMap(await meta.json(), new Uint8Array(bytes));
}

/** The zoning map, or null when it cannot be read (an old browser, no network at the first visit). */
export function loadGmrMap() {
  loading ??= read().catch(() => {
    loading = null;
    return null;
  });
  return loading;
}
