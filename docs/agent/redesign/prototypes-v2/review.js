/* global document, fixtures, location, runTrack, ui, URLSearchParams */
(() => {
  const run = fixtures.blocked[1];
  const { code, field, utc } = ui;
  const one = (selector) => document.querySelector(selector);

  one('.review-meta').innerHTML = `${code(run.id)} · ${run.repo} · ${run.actor} · ${utc(run.timestamp)} UTC`;
  one('.scope-fields').innerHTML = field('Approved file', code(run.path)) + field('Extra observed file', code(run.observed));
  one('.approved-by').textContent = `${run.reviewer} approved the proposed file.`;
  runTrack.readOnly(one('#review-track'), run);

  const lookup = new URLSearchParams(location.search);
  const viewer = Object.hasOwn(fixtures.workspace.members, lookup.get('viewer'))
    ? fixtures.workspace.members[lookup.get('viewer')]
    : fixtures.workspace.members.Mina;
  const canAcknowledge = ['Owner', 'Maintainer'].includes(viewer.role);
  one('.decision-role').textContent = viewer.role;
  one('.decision-body').innerHTML = canAcknowledge
    ? `<p class="muted">Record that you saw the block. A new plan needs review before the extra file can be changed.</p>
       <button type="button" class="control primary" id="acknowledge">Acknowledge block</button>`
    : '<p class="muted">An owner or maintainer can acknowledge this block. Your role can view the evidence.</p>';

  one('#acknowledge')?.addEventListener('click', (event) => {
    event.currentTarget.textContent = 'Block acknowledged';
    event.currentTarget.setAttribute('aria-disabled', 'true');
    one('.decision-status').textContent = 'Acknowledged for this preview session.';
  }, { once: true });
})();
