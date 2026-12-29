/** Shared labels, amounts and evidence markup for the local fixture data. */
window.preview = (() => {
  const { workspace, rules } = fixtures;
  const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
  const time = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });

  const paths = {
    arrow: 'M4 8h8m-4-4 4 4-4 4',
    down: 'm4 6 4 4 4-4',
    check: 'm3.5 8 3 3 6-6',
    clock: 'M8 3.5V8l3 1.5',
    stop: 'M5 1.5h6L14.5 5v6L11 14.5H5L1.5 11V5zM8 5v3.5m0 2.5h.01',
    play: 'm6 4 6 4-6 4z',
    search: 'M11 11l3 3M12.3 7A5.3 5.3 0 1 1 1.7 7a5.3 5.3 0 0 1 10.6 0Z',
    close: 'm4 4 8 8m0-8-8 8',
  };

  function icon(name) {
    return `<svg class="icon" viewBox="0 0 16 16" fill="none" aria-hidden="true"
      stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
  }

  function escape(value) {
    const escapes = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
    return String(value).replace(/[&<>"]/g, (char) => escapes[char]);
  }

  const money = (value) => currency.format(value);
  const utc = (timestamp) => time.format(new Date(timestamp));
  const code = (value) => `<code translate="no">${escape(value)}</code>`;
  const entry = (label, value) => `<div><dt>${label}</dt><dd>${value}</dd></div>`;

  function diff(run, label) {
    if (!run.diff) return '';
    return `<figure class="diff"><figcaption>${label} · ${code(run.observed || run.path)}</figcaption>
      <code class="diff-remove" translate="no">${escape(run.diff[0])}</code>
      <code class="diff-add" translate="no">${escape(run.diff[1])}</code></figure>`;
  }

  function meter({ percent, label, blocked = false }) {
    return `<div class="meter" role="meter" aria-label="${label}" aria-valuemin="0"
      aria-valuemax="100" aria-valuenow="${percent}"><span class="meter-fill" ${blocked ? 'data-tone="blocked"' : ''}
      style="transform:scaleX(${percent / 100})"></span></div>`;
  }

  function budgetMeter(blocked) {
    const { budget } = workspace;
    return `<div class="meter-detail">
      ${meter({ percent: blocked ? 100 : budget.percent, label: 'Simulated December 2026 cap used', blocked })}
      <dl>
        ${entry('Starting balance', money(budget.settled))}
        ${entry('Available before run', money(budget.remaining))}
        ${entry('Refused', blocked ? `<span data-tone="blocked">${money(10)}</span>` : 'Pending')}
        ${entry('Remaining', blocked ? money(0) : 'In simulation')}
      </dl></div>`;
  }

  function stepEvidence(run, index, state) {
    const blocked = state === 'blocked';
    const path = code(run.path);
    const reviewRule = code('review-02');
    const spend = run.spend === undefined ? 'No sandbox spend' : money(run.spend);

    switch (index) {
      case 0:
        return { label: 'Dispatched by', detail: run.actor, fileLabel: 'Repository', file: code(run.repo),
          verdict: run.title, costLabel: 'Dispatched at', cost: `${utc(run.timestamp)} UTC` };
      case 1:
        return { label: 'Plan', detail: run.title, fileLabel: 'Proposed file', file: path,
          verdict: 'One file in scope', costLabel: run.estimate ? 'Estimate' : 'Scope',
          cost: run.estimate ? money(run.estimate) : 'One file',
          extra: run.state === 'waiting' ? diff(run, 'Proposed change') : '' };
      case 2:
        return { label: 'Rule', detail: code('scope-01'), fileLabel: 'Proposed file', file: path,
          verdict: blocked ? `Matches ${code('infra/prod/**')}. Execution stopped.` : 'Proposed path is allowed.',
          costLabel: 'Sandbox spend', cost: money(0) };
      case 3:
        return { label: 'Reviewer', detail: run.reviewer, fileLabel: 'Proposed file', file: path,
          verdict: state === 'waiting' ? `Awaiting review under ${reviewRule}.` : `Approved under ${reviewRule}.`,
          costLabel: run.estimate ? 'Estimate' : 'Sandbox spend', cost: money(run.estimate || 0) };
      case 4:
        if (run.whatIf) {
          return { label: 'What-if rule', detail: code('cap-03'), fileLabel: 'Approved file', file: path,
            verdict: blocked ? 'Monthly cap reached. Further work paused.' : 'Applying the $90.00 request to the monthly cap.',
            costLabel: 'December 2026 cap',
            cost: money(workspace.budget.cap), extra: budgetMeter(blocked) };
        }
        return { label: 'Sandbox', detail: state === 'running' ? 'Testing' : 'Execution finished',
          fileLabel: 'Approved file', file: path,
          verdict: state === 'running' ? 'Next: agent checks Gate 2 Outcome.' : 'Test results sent to Gate 2.',
          costLabel: state === 'running' ? 'Spend so far' : 'Sandbox spend', cost: spend };
      case 5:
        return { label: blocked ? 'Rule' : 'Scope check', detail: blocked ? code('drift-04') : 'Approved paths match',
          fileLabel: 'Approved file', file: path,
          verdict: blocked ? `Extra file ${code(run.observed)}. PR blocked.` : 'Actual diff stays in scope.',
          costLabel: 'Incurred', cost: spend, extra: diff(run, blocked ? 'Observed drift' : 'Observed change') };
      default:
        return { label: 'Pull request', detail: `PR ${run.pr}`, fileLabel: 'Approved and observed file', file: path,
          verdict: 'Approved scope verified', costLabel: 'Settled for this run', cost: spend };
    }
  }

  function evidence(run, index, state) {
    const { label, detail, fileLabel, file, verdict, costLabel, cost, extra = '' } = stepEvidence(run, index, state);
    return `<dl>${entry(label, detail)}${entry(fileLabel, file)}
      ${entry('Verdict', `<span data-tone="${state}">${verdict}</span>`)}${entry(costLabel, cost)}</dl>${extra}`;
  }

  return { icon, escape, money, utc, code, entry, diff, meter, evidence, ruleText: (run) => rules[run.rule] };
})();
