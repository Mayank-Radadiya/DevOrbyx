/* global document, getComputedStyle, localStorage, matchMedia */
(() => {
  const preference = matchMedia('(prefers-color-scheme: dark)');

  function storedTheme() {
    try { return localStorage.getItem('devorbyx-preview-theme'); }
    catch { return null; }
  }

  function apply(theme) {
    document.documentElement.dataset.theme = theme;
    const dark = theme === 'dark';
    document.querySelector('.theme')?.setAttribute('aria-pressed', String(dark));
    const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
    if (bg) document.querySelector('meta[name="theme-color"]').content = bg;
  }

  apply(storedTheme() || (preference.matches ? 'dark' : 'light'));
  preference.addEventListener('change', () => {
    if (!storedTheme()) apply(preference.matches ? 'dark' : 'light');
  });

  document.addEventListener('DOMContentLoaded', () => {
    const button = document.querySelector('.theme');
    apply(document.documentElement.dataset.theme);
    button.addEventListener('click', () => {
      const theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      try { localStorage.setItem('devorbyx-preview-theme', theme); }
      catch { /* Local-file previews can still switch themes for the page. */ }
      apply(theme);
    });
  }, { once: true });
})();
