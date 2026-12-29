(() => {
  const { workspace, approvals, running, blocked, activity, steps } = fixtures;
  const { code, money, utc, entry, diff, meter, icon, ruleText } = preview;
  const one = (selector) => document.querySelector(selector);
  const stacked = document.body.classList.contains('direction-a');
  const queue = one('.approval-queue');
  const slot = one('.approval-evidence');
  const search = one('#run-search');
  const dialog = one('#review-dialog');
  let selected = approvals[0].id;
  let trigger;

  function identity(run) {
    return `<span class="row-title">${run.title}</span>
      <span class="row-meta caption muted">${code(run.repo)} <span aria-hidden="true">/</span> ${code(run.id)}</span>`;
  }

  function openButton(run, label, primary = false) {
    return `<button class="ctl ${primary ? 'primary' : ''}" type="button" data-review="${run.id}">
      ${label}<span class="sr-only"> ${run.id}</span>${icon('arrow')}</button>`;
  }

  function approvalRow(run) {
    const context = stacked ? `<span class="reviewer">${run.reviewer}<small class="caption muted">${run.age}m awaiting review</small></span>
      <span class="estimate">${money(run.estimate)}<small class="caption muted">Estimated</small></span>` : '';
    const action = stacked ? `<div class="row-review">${openButton(run, 'Review', true)}</div>` : '';
    return `<div class="approval-item" data-run="${run.id}">
      <div class="approval-row">
        <button class="proposal" type="button" data-select="${run.id}" aria-controls="proposal-evidence">
          <span>${identity(run)}</span>
          <span class="selector-state caption" aria-hidden="true">${stacked ? icon('down') : ''}</span>
        </button>
        ${context}${action}
      </div>
    </div>`;
  }

  function showApproval() {
    const run = approvals.find((item) => item.id === selected);
    queue.querySelectorAll('[data-select]').forEach((button) => {
      const active = button.dataset.select === selected;
      button.setAttribute(stacked ? 'aria-expanded' : 'aria-pressed', String(active));
      if (!stacked) button.querySelector('.selector-state').textContent = active ? 'Selected' : '';
    });
    slot.hidden = !run;
    if (!run) return;
    if (stacked) queue.querySelector(`[data-run="${run.id}"]`).append(slot);

    slot.innerHTML = `<div class="proposal-proof">
      <p class="proof-heading"><strong>Proposed edit</strong> ${code(run.id)}</p>
      ${diff(run, 'Proposal')}
    </div>
    <div class="approval-details">
      <p class="gate-badge caption" data-tone="passed">${icon('check')} Gate 1 Intent passed</p>
      <dl class="breakdown">
        ${entry('Reviewer', run.reviewer)}
        ${entry('Awaiting review', `${run.age}m`)}
        ${entry('Estimated', money(run.estimate))}
        ${entry('Projected headroom', money(run.projected))}
      </dl>
      <p class="caption muted approval-rule">${code(run.rule)} · Human review required</p>
    </div>
    <div class="approval-action">${openButton(run, 'Review', true)}</div>`;
  }

  queue.innerHTML = approvals.map(approvalRow).join('');
  showApproval();

  one('.running-list').innerHTML = `<div class="work-row" data-run="${running.id}">
    <div>${identity(running)}</div>
    <div class="row-stage"><strong>Sandbox testing</strong><span class="caption muted">Next: agent checks Gate 2 Outcome</span></div>
    <div class="row-metric"><strong>${money(running.spend)} so far</strong><span class="caption muted">${running.age}m elapsed</span></div>
    ${openButton(running, 'View run')}
  </div>`;

  const { budget } = workspace;
  one('.spend-content').innerHTML = `<div class="meter-heading">
    <span class="caption muted">${budget.period} · Workspace settled spend</span><strong>${budget.percent}% used</strong>
  </div>
  ${meter({ percent: budget.percent, label: 'December 2026 workspace cap used' })}
  <dl class="spend-amounts">
    ${entry('Settled', money(budget.settled))}
    ${entry('Cap', money(budget.cap))}
    ${entry('Remaining', money(budget.remaining))}
  </dl>`;

  one('.blocked-list').innerHTML = blocked.map((run) => `<div class="work-row" data-run="${run.id}">
    <div>${identity(run)}</div>
    <div class="row-stage"><strong data-tone="blocked">${steps[run.end]}</strong>
      <span class="caption muted">${code(run.rule)} · ${run.end === 2 ? 'No-Go Zone' : 'Diff drift'}</span></div>
    <div class="row-metric"><strong>${money(run.spend)} ${run.end === 2 ? 'sandbox spend' : 'incurred'}</strong>
      <span class="caption muted">${run.age}m ago</span></div>
    ${openButton(run, 'Evidence')}
  </div>`).join('');

  one('.activity-list').innerHTML = activity.map(({ run, actor = run.actor, action }) => `<li data-run="${run.id}">
    <time class="caption muted" datetime="${run.timestamp}">${utc(run.timestamp)}</time>
    <span><strong>${actor}</strong> ${action} ${code(run.id)}</span>
  </li>`).join('');

  const runs = new Map([...approvals, running, ...blocked, fixtures.completed].map((run) => [run.id, run]));

  function filter() {
    const query = search.value.trim().toLowerCase();
    const matches = new Set([...runs.values()].filter((run) =>
      `${run.id} ${run.repo} ${run.title}`.toLowerCase().includes(query)).map((run) => run.id));
    document.querySelectorAll('[data-run]').forEach((row) => {
      row.hidden = !matches.has(row.dataset.run);
    });

    const current = approvals.find((run) => run.id === selected);
    queue.hidden = !approvals.some((run) => matches.has(run.id));
    if ((!current && !stacked) || (current && !matches.has(current.id))) {
      selected = approvals.find((run) => matches.has(run.id))?.id;
      showApproval();
    }
    document.querySelectorAll('[data-empty]').forEach((message) => {
      const section = message.closest('section');
      message.hidden = Boolean(section.querySelector('[data-run]:not([hidden])'));
    });
    one('.search-status').textContent = query ? `${matches.size} matching ${matches.size === 1 ? 'run' : 'runs'}` : '';
    one('.clear-search').hidden = !search.value;
  }

  function review(run, button) {
    trigger = button;
    one('#review-title').textContent = run.title;
    one('.dialog-identity').innerHTML = `${code(run.id)} · ${code(run.repo)}`;
    one('.dialog-status').dataset.tone = run.state;
    one('.dialog-status').textContent = {
      waiting: 'Awaiting approval', blocked: `Blocked at ${steps[run.end]}`, running: 'Sandbox testing',
    }[run.state];
    one('.dialog-context').innerHTML = `Dispatched by ${run.actor} at ${utc(run.timestamp)} UTC.
      ${run.reviewer ? `Reviewer: ${run.reviewer}.` : ''}`;
    one('.dialog-rule').hidden = !run.rule;
    one('.dialog-rule').innerHTML = run.rule ? `${code(run.rule)} · ${ruleText(run)}` : '';
    one('.dialog-proposal').innerHTML = run.state === 'waiting' ? diff(run, 'Proposed change') : '';
    one('.dialog-preview').textContent = '15 December 2026 · Read-only evidence';
    runTrack.readOnly(one('#review-track'), run);
    dialog.showModal();
    one('.close-review').focus();
  }

  queue.addEventListener('click', (event) => {
    const button = event.target.closest('[data-select]');
    if (!button) return;
    selected = stacked && selected === button.dataset.select ? undefined : button.dataset.select;
    showApproval();
  });

  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-review]');
    if (button) review(runs.get(button.dataset.review), button);
  });
  one('.close-review').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => trigger?.focus());
  search.addEventListener('input', filter);
  search.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') event.preventDefault();
    if (event.key === 'Escape' && search.value) clearSearch();
  });
  function clearSearch() {
    search.value = '';
    filter();
    search.focus();
  }
  one('.clear-search').addEventListener('click', clearSearch);
  filter();
})();
