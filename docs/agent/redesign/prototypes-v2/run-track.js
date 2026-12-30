/* global clearTimeout, document, fixtures, getComputedStyle, matchMedia, performance, preview, setTimeout, window */
/** Render the same seven positions for a simulation or a frozen, read-only run. */
window.runTrack = (() => {
  const { steps, scenarios } = fixtures;
  const { icon, evidence } = preview;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const labels = {
    passed: 'Passed', waiting: 'Awaiting approval', blocked: 'Blocked',
    running: 'Running', inactive: 'Not reached',
  };
  const icons = { passed: 'check', waiting: 'clock', blocked: 'stop', running: 'play' };

  function mount(list, getFrame, inspect) {
    const evidenceId = `${list.id}-evidence`;
    list.innerHTML = steps.map((name, index) => `<li>
      <button class="track-step" type="button" data-index="${index}" aria-controls="${evidenceId}">
        <span class="track-node" aria-hidden="true"></span>
        <span class="track-name">${name}</span><span class="track-state"></span>
      </button></li>`).join('');
    const rows = Array.from(list.children);
    const buttons = rows.map((row) => row.querySelector('button'));
    const panel = document.createElement('div');
    panel.className = 'track-evidence';
    panel.id = evidenceId;
    panel.setAttribute('role', 'region');
    let lastEvidence;

    function render() {
      const { run, index, selected, state } = getFrame();
      const focused = buttons.indexOf(document.activeElement);
      const tabStop = focused >= 0 && focused <= index ? focused : selected;
      const inspectedState = selected === index ? state : 'passed';
      rows.forEach((row, position) => {
        const button = buttons[position];
        const status = position < index ? 'passed' : position === index ? state : 'inactive';
        row.dataset.link = position < index ? 'traveled' : 'ahead';
        if (button.dataset.state !== status) {
          button.dataset.state = status;
          button.querySelector('.track-state').textContent = labels[status];
          button.querySelector('.track-node').innerHTML = icons[status] ? icon(icons[status]) : '';
        }
        button.tabIndex = position === tabStop ? 0 : -1;
        button.setAttribute('aria-expanded', String(position === selected));
        button.setAttribute('aria-disabled', String(position > index));
        if (position === index) button.setAttribute('aria-current', 'step');
        else button.removeAttribute('aria-current');
      });

      const key = `${run.id}/${selected}/${inspectedState}`;
      if (key !== lastEvidence) {
        lastEvidence = key;
        panel.setAttribute('aria-label', `${steps[selected]} evidence`);
        panel.innerHTML = evidence(run, selected, inspectedState);
        rows[selected].append(panel);
      }
      return panel;
    }

    buttons.forEach((button, position) => {
      button.addEventListener('click', () => {
        if (position <= getFrame().index) inspect(position);
      });
      button.addEventListener('keydown', (event) => {
        const { index } = getFrame();
        const targets = {
          ArrowRight: position + 1, ArrowDown: position + 1,
          ArrowLeft: position - 1, ArrowUp: position - 1, Home: 0, End: index,
        };
        const target = targets[event.key];
        if (target === undefined) return;
        event.preventDefault();
        const next = Math.min(index, Math.max(0, target));
        button.tabIndex = -1;
        buttons[next].tabIndex = 0;
        buttons[next].focus();
      });
    });

    return render;
  }

  /** Mount the shared track at a frozen run's current step. */
  function readOnly(list, run) {
    let selected = run.end;
    const render = mount(list, () => ({ run, index: run.end, selected, state: run.state }), (position) => {
      selected = position;
      render();
    });
    render();
  }

  /** Play the landing fixture with interruptible stage and meter timing. */
  function simulate(demo, scenarioChanged) {
    const list = demo.querySelector('.track');
    const play = demo.querySelector('.play-pause');
    const replay = demo.querySelector('.replay');
    const identity = demo.querySelector('.demo-id');
    const summary = demo.querySelector('.demo-summary');
    const announcement = demo.querySelector('.demo-announcement');
    let scenario, run, index, selected, state, phase, paused, remaining, deadline, timer, animation;
    const duration = (token) => parseFloat(getComputedStyle(demo).getPropertyValue(token));

    const render = mount(list, () => ({ run, index, selected, state }), (position) => {
      if (phase !== 'done') pause();
      selected = position;
      update();
    });

    function update() {
      const panel = render();
      demo.dataset.phase = phase;
      const finished = phase === 'done';
      play.setAttribute('aria-disabled', String(finished));
      play.setAttribute('aria-label', paused ? 'Resume run' : 'Pause run');
      play.innerHTML = icon(paused ? 'play' : 'pause');
      let message = steps[index];
      if (finished) message = scenario.verdict;
      else if (state === 'waiting') message = `Awaiting ${run.reviewer}`;
      else if (phase === 'meter') message = 'Applying December cap';
      summary.textContent = paused && !finished ? `Paused · ${message}` : message;
      summary.dataset.tone = state;
      return panel;
    }

    function stopTimer() {
      clearTimeout(timer);
      timer = undefined;
    }

    function finish() {
      stopTimer();
      animation?.cancel();
      animation = undefined;
      index = selected = run.end;
      phase = 'done';
      state = run.state;
      paused = false;
      update();
      announcement.textContent = `${scenario.label}. ${scenario.verdict}.`;
    }

    function tick() {
      timer = undefined;
      if (phase === 'meter' || index === run.end) {
        finish();
        return;
      }
      index += 1;
      selected = index;
      state = index === 3 ? 'waiting' : 'running';
      if (index === run.end && !run.whatIf) {
        finish();
        return;
      }
      phase = run.whatIf && index === run.end ? 'meter' : 'step';
      remaining = phase === 'meter' ? duration('--dur-slow') :
        duration('--dur-base') + (index === 3 ? duration('--dur-slow') : 0);
      schedule();
    }

    function schedule() {
      const panel = update();
      if (phase === 'meter') {
        animation?.cancel();
        const fill = panel.querySelector('.meter-fill');
        const total = duration('--dur-slow');
        animation = fill.animate([{ transform: 'scaleX(.84)' }, { transform: 'scaleX(1)' }], {
          duration: total, easing: getComputedStyle(demo).getPropertyValue('--ease-out-cubic').trim(),
          fill: 'both',
        });
        animation.currentTime = total - remaining;
      }
      deadline = performance.now() + remaining;
      timer = setTimeout(tick, remaining);
    }

    function pause() {
      if (paused) return;
      remaining = Math.max(0, deadline - performance.now());
      stopTimer();
      animation?.pause();
      paused = true;
    }

    function start() {
      stopTimer();
      animation?.cancel();
      animation = undefined;
      scenario = scenarios[demo.querySelector(':checked').value];
      run = scenario.run;
      identity.textContent = run.whatIf ? `${run.id} · What-if` : run.id;
      announcement.textContent = '';
      scenarioChanged(run);
      if (motion.matches) {
        finish();
        return;
      }
      index = selected = 0;
      phase = 'step';
      state = 'running';
      paused = false;
      remaining = duration('--dur-base');
      schedule();
    }

    play.addEventListener('click', () => {
      if (phase === 'done') return;
      if (paused) {
        selected = index;
        paused = false;
        schedule();
      } else {
        pause();
        update();
      }
    });
    replay.addEventListener('click', start);
    const scenariosControl = demo.querySelector('.scenarios');
    scenariosControl.addEventListener('change', start);
    scenariosControl.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || event.target.type !== 'radio') return;
      event.preventDefault();
      if (!event.target.checked) event.target.click();
    });
    motion.addEventListener('change', () => {
      if (motion.matches && phase !== 'done') finish();
    });
    start();
  }

  return { readOnly, simulate };
})();
