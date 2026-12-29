/* global window, document */
/** Shared, dependency-free markup for the three fixture previews. */
window.ui = (() => {
  const paths = {
    check: 'm3.5 8 3 3 6-6',
    clock: 'M8 3.5V8l3 1.5',
    stop: 'M5 1.5h6L14.5 5v6L11 14.5H5L1.5 11V5zM8 5v3.5m0 2.5h.01',
    play: 'm6 4 6 4-6 4z',
    pause: 'M6 4v8m4-8v8',
    replay: 'M2.5 7a5.5 5.5 0 1 1 1 4m-1-8v4h4',
    search: 'M11 11l3 3M12.3 7A5.3 5.3 0 1 1 1.7 7a5.3 5.3 0 0 1 10.6 0Z',
    close: 'm4 4 8 8m0-8-8 8',
    moon: 'M7.2 2a6 6 0 1 0 6.8 7 5 5 0 0 1-6.8-7Z',
    sun: 'M8 1v1m0 12v1M1 8h1m12 0h1M3 3l1 1m8 8 1 1M3 13l1-1m8-8 1-1M11 8a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
    file: 'M4 2h5l3 3v9H4zm5 0v4h3M6 9h4m-4 2h4',
    chevron: 'm6 4 4 4-4 4',
    back: 'M12.5 8h-9m4-4-4 4 4 4',
    switch: 'm5 6 3-3 3 3m-6 4 3 3 3-3',
    overview: 'M2.5 2.5h4v4h-4zm7 0h4v4h-4zm0 7h4v4h-4zm-7 0h4v4h-4z',
    approvals: 'M5 3H3v11h10V3h-2M6 2h4v3H6zm-.5 8 1.5 1.5 3.5-3.5',
    spend: 'M2 4h12v9H2zm0 3h12m-9 3h2',
    activity: 'M1.5 8h3l2-4 2.5 8 2-4h3.5',
    branch: 'M5 5v6m6-6a4 4 0 0 1-4 4H5m1.5-5.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Zm6 0a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Zm-6 9a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Z',
    lock: 'M5 7V5a3 3 0 0 1 6 0v2M3 7h10v7H3z',
  };

  function icon(name) {
    return `<svg class="icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"
      stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
  }

  function escape(value) {
    const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
    return String(value).replace(/[&<>"]/g, (character) => entities[character]);
  }

  const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
  const time = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });
  const money = (value) => usd.format(value);
  const utc = (timestamp) => time.format(new Date(timestamp));
  const code = (value) => `<code translate="no">${escape(value)}</code>`;
  const field = (label, value) => `<div><dt>${label}</dt><dd>${value}</dd></div>`;
  const pill = (label, tone = 'neutral') => `<span class="pill" data-tone="${tone}">${label}</span>`;

  function diff(run, label) {
    if (!run.diff) return '';
    const lines = run.diff.map((line) => {
      const sign = line[0];
      const added = sign === '+';
      return `<div class="diff-line" data-change="${added ? 'add' : 'delete'}">
        <span class="line-number">${run.line}</span>
        <span class="line-sign ${added ? 'diff-pos' : 'diff-neg'}" aria-hidden="true">${sign}</span>
        <code translate="no"><span class="sr-only">${added ? 'Added' : 'Removed'} </span>${escape(line.slice(1))}</code>
      </div>`;
    });
    return `<figure class="diff">
      <figcaption class="diff-head">
        <span class="diff-file">${icon('file')}${code(run.observed || run.path)}</span>
        <span class="diff-meta">${pill(label)}<code><span class="diff-pos">+1</span> <span class="diff-neg">−1</span></code></span>
      </figcaption>
      ${lines.join('')}
    </figure>`;
  }

  function meter({ spent, cap, label }) {
    const fraction = spent / cap;
    const value = Math.round(Math.min(1, fraction) * 100);
    const tone = fraction >= 1 ? 'blocked' : fraction >= .9 ? 'waiting' : 'normal';
    return `<div class="meter" role="meter" data-tone="${tone}" aria-label="${label}"
      aria-valuemin="0" aria-valuemax="100" aria-valuenow="${value}">
      <span class="meter-fill" style="transform: scaleX(${value / 100})"></span>
    </div>`;
  }

  document.querySelectorAll('[data-icon]').forEach((element) => {
    element.innerHTML = icon(element.dataset.icon);
  });

  return { icon, escape, money, utc, code, field, pill, diff, meter };
})();
