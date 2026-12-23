export const LOOK_KEY = 'tomchi.look';
export const LOOK_COLORS = Object.freeze({ classic: '#f4f4ea', glass: '#dfe9d7' });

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

export function initLookControls(doc = document) {
  const trigger = doc.getElementById('btn-look');
  const sheet = doc.getElementById('look-sheet');
  const backdrop = doc.getElementById('look-backdrop');
  if (!trigger || !sheet || !backdrop) return;

  const root = doc.documentElement;
  const theme = doc.getElementById('theme-color');
  const options = [...sheet.querySelectorAll('input[name="look"]')];
  function apply(look) {
    root.dataset.look = look;
    theme?.setAttribute('content', LOOK_COLORS[look]);
    for (const option of options) option.checked = option.value === look;
  }

  apply(loadLook());
  for (const option of options) {
    option.addEventListener('change', () => {
      if (option.checked) apply(saveLook(option.value));
    });
  }
  trigger.addEventListener('click', () => {
    apply(normalizeLook(root.dataset.look));
    // A nonmodal sheet leaves the persistent emergency stop operable.
    sheet.show();
    backdrop.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    options.find((option) => option.checked)?.focus();
  });
  backdrop.addEventListener('click', () => sheet.close());
  doc.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !sheet.open) return;
    event.preventDefault();
    sheet.close();
  });
  sheet.addEventListener('close', () => {
    backdrop.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
    trigger.focus();
  });
}
