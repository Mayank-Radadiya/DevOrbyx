/* global document, fixtures, runTrack, ui */
(() => {
  const { workspace, approvals, running, blocked, activity, completed } = fixtures;
  const { icon, code, diff, money, meter, utc, field, pill } = ui;
  const one = (selector) => document.querySelector(selector);
  const queue = one('.approval-queue');
  const evidence = one('#proposal-evidence');
  const search = one('#search-dialog');
  const drawer = one('#run-drawer');
  const runs = [running, ...approvals, ...blocked, completed];
  const runById = new Map(runs.map((run) => [run.id, run]));

  function identity(run) {
    return `<span class="row-title">${run.title}</span>
      <span class="row-meta">${run.repo} · ${code(run.id)}</span>`;
  }

  function view(run, label, style = 'secondary') {
    const attrs = `class="control ${style}" aria-label="${label} ${run.id}"`;
    return run === blocked[1]
      ? `<a ${attrs} href="review.html">${label}</a>`
      : `<button ${attrs} type="button" data-view="${run.id}" aria-haspopup="dialog">${label}</button>`;
  }

  queue.innerHTML = approvals.map((run) => `<button class="proposal" type="button" data-select="${run.id}"
    aria-controls="proposal-evidence" aria-pressed="false"><span>${identity(run)}</span>${icon('chevron')}</button>`).join('');

  function select(run) {
    queue.querySelectorAll('[data-select]').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.select === run.id));
    });
    evidence.innerHTML = `<div class="proposal-head">
      <h3>Proposed edit <span class="muted">${code(run.id)}</span></h3>
      ${pill('Gate 1 passed', 'passed')}
    </div>
    ${diff(run, 'Proposal')}
    <div class="proposal-foot">
      <dl class="proposal-facts">
        ${field('Reviewer', run.reviewer)}
        ${field('Waiting', `${run.age} min`)}
        ${field('Estimate', money(run.estimate))}
        ${field('Projected left', money(run.projected))}
      </dl>
      ${view(run, 'Review', 'primary')}
    </div>`;
  }
  select(approvals[0]);

  one('.running-list').innerHTML = `<div class="work-row">
    <div>${identity(running)}</div>
    <div class="row-stage">${pill('Sandbox testing', 'running')}<span class="caption muted">Next up: Gate 2 Outcome</span></div>
    <div class="row-metric"><strong>${money(running.spend)}</strong><span class="caption muted">Spent so far</span></div>
    ${view(running, 'View run')}
  </div>`;

  const { budget } = workspace;
  one('.spend-panel').innerHTML = `<div class="spend-head">
    <p class="muted">${budget.period} · Workspace spend</p>
    <strong>${money(budget.settled)} / ${money(budget.cap)} <span>· ${money(budget.remaining)} left</span></strong>
  </div>
  ${meter({ spent: budget.settled, cap: budget.cap, label: 'December 2026 workspace cap used' })}
  <p class="caption muted">${budget.percent}% of monthly cap · ${money(budget.remaining)} remaining · <span class="nowrap">Estimates excluded</span></p>`;

  one('.blocked-list').innerHTML = blocked.map((run) => `<div class="work-row">
    <div>${identity(run)}</div>
    <div class="row-stage">${pill(run === blocked[0] ? 'No-Go Zone' : 'Diff drift', 'blocked')}<span class="muted">${code(run.rule)}</span></div>
    <div class="row-metric"><strong>${money(run.spend)}</strong><span class="caption muted">Incurred</span></div>
    ${view(run, 'Evidence')}
  </div>`).join('');

  one('.activity-list').innerHTML = activity.map(({ run, actor = run.actor, action }) => `<li>
    <time class="caption muted" datetime="${run.timestamp}">${utc(run.timestamp)}</time><span class="activity-dot" aria-hidden="true"></span>
    <span><strong>${actor}</strong> ${action} ${code(run.id)}</span>
  </li>`).join('');

  function openRun(run) {
    one('#drawer-title').textContent = run.title;
    one('.drawer-meta').innerHTML = `${code(run.id)} · ${run.repo} · ${run.actor}`;
    one('.drawer-proposal').innerHTML = run.state === 'waiting' ? diff(run, 'Proposal') : '';
    runTrack.readOnly(one('#drawer-track'), run);
    drawer.showModal();
  }

  const searchInput = one('#search');
  const searchResults = one('.search-results');

  function updateResults() {
    const query = searchInput.value.toLowerCase().trim();
    const results = runs.filter((run) => `${run.id} ${run.title} ${run.repo}`.toLowerCase().includes(query));
    one('.search-status').textContent = results.length
      ? `${results.length} ${results.length === 1 ? 'run' : 'runs'}`
      : 'No matching runs. Try a different ID, repository or title.';
    searchResults.innerHTML = results.map((run) => {
      const content = `<span>${run.title}</span>${code(run.id)}`;
      const style = 'class="control search-result"';
      return run === blocked[1]
        ? `<a ${style} href="review.html">${content}</a>`
        : `<button ${style} type="button" data-view="${run.id}">${content}</button>`;
    }).join('');
  }

  const searchLaunch = one('.search-launch');

  function showSearch() {
    searchInput.value = '';
    updateResults();
    searchLaunch.focus();
    search.showModal();
  }

  queue.addEventListener('click', (event) => {
    const button = event.target.closest('[data-select]');
    if (button) select(runById.get(button.dataset.select));
  });

  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-view]');
    if (!button) return;
    if (search.open) search.close();
    openRun(runById.get(button.dataset.view));
  });

  [drawer, search].forEach((dialog) => {
    dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close());
  });
  search.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    search.close();
    searchLaunch.focus();
  });
  searchLaunch.addEventListener('click', showSearch);
  searchInput.addEventListener('input', updateResults);
  searchInput.addEventListener('keydown', (event) => {
    const first = searchResults.querySelector('.search-result');
    if (!first) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      first.focus();
    }
    if (event.key === 'Enter') first.click();
  });

  const switcher = one('.workspace-switcher');
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && switcher.open && !search.open && !drawer.open) {
      switcher.open = false;
      switcher.querySelector('summary').focus();
    }
    if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'k' || drawer.open) return;
    event.preventDefault();
    if (search.open) search.close();
    else showSearch();
  });
})();
