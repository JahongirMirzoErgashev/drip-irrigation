// Keep this early, dependency-free script in sync with ui/look.mjs.
(() => {
  try {
    let look = 'classic';
    try {
      if (localStorage.getItem('tomchi.look') === 'glass') look = 'glass';
    } catch {
      // Storage can be unavailable even when reading the property itself.
    }
    document.documentElement.dataset.look = look;
    document.getElementById('theme-color')?.setAttribute('content', look === 'glass' ? '#dfe9d7' : '#f4f4ea');
  } catch {
    // The document already declares the classic look.
  }
})();
