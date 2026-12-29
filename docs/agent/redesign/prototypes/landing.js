(() => {
  const walkthrough = document.querySelector('#how-it-works');
  const passages = Array.from(walkthrough.querySelectorAll('.walk-passages section'));
  const panel = walkthrough.querySelector('.walk-panel .track-evidence');
  const title = walkthrough.querySelector('.walk-stage');
  const scrollLinked = matchMedia('(min-width: 769px) and (prefers-reduced-motion: no-preference)');
  let active = -1;

  function followPassages() {
    if (!scrollLinked.matches) return;
    const reached = passages.findLastIndex((section) => section.getBoundingClientRect().top <= innerHeight / 2);
    const position = Math.max(0, reached);
    if (position === active) return;
    active = position;
    title.textContent = passages[position].querySelector('h3').textContent;
    panel.innerHTML = passages[position].querySelector('.walk-inline .track-evidence').innerHTML;
  }

  function setExample(run) {
    walkthrough.querySelector('.walk-example').textContent = `${run.title} · ${run.id}`;
    passages.forEach((section) => {
      const step = Number(section.dataset.step);
      const panel = section.querySelector('.walk-inline .track-evidence');
      if (step > run.end) {
        panel.textContent = `${fixtures.steps[step]} was not reached. This ${run.whatIf ? 'what-if' : 'run'} stopped at ${fixtures.steps[run.end]}.`;
        return;
      }
      panel.innerHTML = preview.evidence(run, step, step === run.end ? run.state : 'passed');
    });
    active = -1;
    followPassages();
  }

  addEventListener('scroll', followPassages, { passive: true });
  addEventListener('resize', followPassages);
  scrollLinked.addEventListener('change', followPassages);
  runTrack.simulate(document.querySelector('.demo'), setExample);
})();
