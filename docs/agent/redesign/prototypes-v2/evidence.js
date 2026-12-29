/* global window, fixtures, ui */
/** Run stage evidence shared by the simulation, drawer, and deep review. */
window.preview = (() => {
  const { workspace, rules } = fixtures;
  const { icon, code, field, money, utc, diff, meter, pill } = ui;

  function budget(run, stopped) {
    const { cap, settled } = workspace.budget;
    const balance = stopped ? cap : settled;
    return `<div class="budget-evidence">
      <div><span class="muted">December 2026 · Simulated spend</span><strong>${money(balance)} / ${money(cap)}</strong></div>
      ${meter({ spent: balance, cap, label: 'Simulated monthly cap used' })}
      <div><span class="muted">${money(cap - balance)} remaining</span>
        ${stopped ? pill(`${money(run.refused)} refused`, 'blocked') : pill(`${money(run.estimate)} requested`)}</div>
    </div>`;
  }

  function stepEvidence(run, index, state) {
    const blocked = state === 'blocked';
    const path = code(run.path);

    switch (index) {
      case 0:
        return { title: run.title, detail: [field('Dispatched by', run.actor), field('Repository', code(run.repo)),
          field('Dispatched at', `${utc(run.timestamp)} UTC`)] };
      case 1:
        return { title: 'One file in scope', detail: [field('Proposed file', path),
          ...(run.estimate ? [field('Estimate', money(run.estimate))] : [])],
          extra: run.state === 'waiting' ? diff(run, 'Proposal') : '' };
      case 2:
        return { title: blocked ? 'Production path is protected' : 'Proposed path is allowed',
          description: blocked ? `${code('scope-01')} forbids edits matching ${code('infra/prod/**')}.` : '',
          detail: [field('Proposed file', path), field('Sandbox spend', money(0))] };
      case 3:
        return { title: state === 'waiting' ? 'Human review required' : 'Proposed edit approved',
          description: `${code('review-02')} requires a maintainer or owner to review.`,
          detail: [field('Reviewer', run.reviewer ?? 'Unavailable'), field('Proposed file', path)] };
      case 4:
        if (run.whatIf) {
          return { title: blocked ? 'Monthly cap reached' : 'Applying the monthly cap',
            description: `${code('cap-03')} pauses further sandbox work at the cap.`,
            extra: budget(run, blocked) };
        }
        return { title: state === 'running' ? 'Sandbox testing' : 'Sandbox execution finished',
          description: state === 'running' ? 'The agent checks Gate 2 Outcome next.' : '',
          detail: [field('Approved file', path), field(state === 'running' ? 'Spend so far' : 'Sandbox spend', money(run.spend))] };
      case 5:
        return { title: blocked ? 'Change outside approved scope' : 'Actual diff stays in scope',
          description: blocked ? `${code('drift-04')} blocked the pull request.` : '',
          detail: [field('Approved file', path), field('Cost incurred', money(run.spend)),
            ...(blocked ? [field('Extra file', `<span class="extra-path">${code(run.observed)}</span>`)] : [])],
          extra: diff(run, blocked ? 'Observed drift' : 'Observed change') };
      default:
        return { title: 'Approved scope verified', description: `Gate 2 passed and the agent opened PR ${run.pr}.`,
          detail: [field('Verified file', path), field('Run cost', money(run.spend))],
          extra: diff(run, 'Verified change') };
    }
  }

  function evidence(run, index, state) {
    const { title, description, detail = [], extra = '' } = stepEvidence(run, index, state);
    return `<div class="evidence-copy">
      <h3>${title}</h3>
      ${description ? `<p class="muted">${description}</p>` : ''}
      ${detail.length ? `<dl class="evidence-fields">${detail.join('')}</dl>` : ''}
    </div>${extra}`;
  }

  return { icon, pill, evidence, ruleText: (run) => rules[run.rule] };
})();
