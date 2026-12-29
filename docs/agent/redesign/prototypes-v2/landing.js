/* global document, runTrack */
(() => {
  const demo = document.querySelector('.demo');
  const repo = demo.querySelector('.repo');
  runTrack.simulate(demo, (run) => {
    repo.textContent = run.repo;
  });
})();
