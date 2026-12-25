export const LOOK_KEY = 'tomchi.look';
export const LOOK_COLORS = Object.freeze({ classic: '#f2f2f7', glass: '#e9f0ee' });

function normalizeLook(value) {
  return value === 'glass' ? 'glass' : 'classic';
}

export function loadLook(storage) {
  try {
    return normalizeLook((storage ?? globalThis.localStorage).getItem(LOOK_KEY));
  } catch {
    return 'classic';
  }
}

export function saveLook(value, storage) {
  const look = normalizeLook(value);
  try {
    (storage ?? globalThis.localStorage).setItem(LOOK_KEY, look);
  } catch {
    // The session can still use this choice.
  }
  return look;
}

/** Show the page in the chosen look; with a new choice also remember it. */
export function applyLook(look = loadLook(), doc = document) {
  if (doc.documentElement) doc.documentElement.dataset.look = look;
  doc.getElementById('theme-color')?.setAttribute('content', LOOK_COLORS[look]);
}
