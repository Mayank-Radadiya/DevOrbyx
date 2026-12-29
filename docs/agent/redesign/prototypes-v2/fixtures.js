/* global window */
/** Frozen, synthetic workspace used by the three preview pages. */
window.fixtures = (() => {
  const clock = '2026-12-15T14:00:00Z';
  const workspace = {
    slug: 'orchard-lab',
    name: 'Orchard Lab',
    members: {
      Mina: { name: 'Mina Patel', role: 'Owner' },
      Jules: { name: 'Jules Park', role: 'Maintainer' },
      Ivo: { name: 'Ivo Chen', role: 'Contributor' },
      Bea: { name: 'Bea Ortiz', role: 'Contributor' },
    },
    repositories: ['orchard-lab/api', 'orchard-lab/web', 'orchard-lab/worker'],
    budget: { period: 'December 2026', cap: 500, settled: 420, remaining: 80, percent: 84 },
  };
  const rules = {
    'scope-01': 'Gate 1 forbids edits matching infra/prod/**.',
    'review-02': 'A maintainer or owner reviews the proposed edit before sandbox execution.',
    'cap-03': 'Pause further sandbox work at the monthly cap.',
    'drift-04': 'Gate 2 blocks a PR if the observed diff includes a path outside the approved list.',
  };

  function run(id, repo, actor, time, fields) {
    const timestamp = `2026-12-15T${time}:00Z`;
    return {
      id, repo: workspace.repositories.find((name) => name.endsWith(`/${repo}`)),
      actor: workspace.members[actor].name, timestamp,
      age: (Date.parse(clock) - Date.parse(timestamp)) / 60_000,
      ...fields,
    };
  }

  const approvals = [
    run('run-1842', 'api', 'Ivo', '13:42', {
      title: 'Limit webhook retries', path: 'src/hooks/retry.ts',
      rule: 'review-02', reviewer: 'Mina Patel', estimate: 6.4, projected: 73.6, end: 3, state: 'waiting',
      line: 18, diff: ['-const maxRetries = 5', '+const maxRetries = 3'],
    }),
    run('run-1843', 'web', 'Bea', '13:53', {
      title: 'Label the retry button', path: 'src/views/Retry.tsx',
      rule: 'review-02', reviewer: 'Jules Park', estimate: 2.1, projected: 77.9, end: 3, state: 'waiting',
      line: 27, diff: ['-<button>Retry</button>', '+<button>Retry request</button>'],
    }),
  ];
  const running = run('run-1844', 'worker', 'Jules', '13:56', {
    title: 'Check queue backoff', path: 'src/queue/backoff.ts', reviewer: 'Mina Patel', spend: 1.2, end: 4, state: 'running',
  });
  const blocked = [
    run('run-1841', 'api', 'Bea', '13:36', {
      title: 'Change production replicas', path: 'infra/prod/api.yaml',
      rule: 'scope-01', spend: 0, end: 2, state: 'blocked',
    }),
    run('run-1840', 'api', 'Ivo', '13:19', {
      title: 'Adjust hook timeout', path: 'src/hooks/timeout.ts',
      observed: 'src/auth/session.ts', reviewer: 'Jules Park', rule: 'drift-04',
      spend: 4.8, end: 5, state: 'blocked',
      line: 64, diff: ['-const ttlMinutes = 30', '+const ttlMinutes = 90'],
    }),
  ];
  const completed = run('run-1839', 'api', 'Ivo', '13:08', {
    title: 'Limit webhook retries in tests', path: 'test/hooks/retry.ts',
    reviewer: 'Mina Patel', spend: 3.2, pr: 318, end: 6, state: 'passed',
    line: 42, diff: ['-expect(attempts).toBe(5)', '+expect(attempts).toBe(3)'],
  });
  const whatIf = run('sim-1845', 'worker', 'Jules', '14:00', {
    title: 'Check queue backoff (what-if)', path: 'src/queue/backoff.ts', reviewer: 'Mina Patel',
    rule: 'cap-03', estimate: 90, spend: 80, refused: 10, end: 4, state: 'blocked', whatIf: true,
  });
  const scenarios = {
    safe: { label: 'Safe change', run: completed, verdict: 'PR 318 created' },
    nogo: { label: 'Touches a No-Go Zone', run: blocked[0], verdict: 'Blocked at Gate 1 Intent' },
    budget: { label: 'Over budget', run: whatIf, verdict: 'Blocked at Sandbox' },
    drift: { label: 'Diff drifts from plan', run: blocked[1], verdict: 'Blocked at Gate 2 Outcome' },
  };
  const steps = ['Trigger', 'Draft Plan', 'Gate 1 Intent', 'Approval', 'Sandbox', 'Gate 2 Outcome', 'PR Created'];
  const activity = [
    { run: running, action: 'started' },
    { run: approvals[1], action: 'requested review on' },
    { run: approvals[0], action: 'requested review on' },
    { run: completed, actor: 'The agent', action: 'opened PR 318 for' },
  ];

  return { clock, workspace, rules, steps, approvals, running, blocked, completed, whatIf, scenarios, activity };
})();
