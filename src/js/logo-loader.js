/** Control the supplied logo animation. Each call owns one loading overlay. */
window.startLogoLoader = function startLoader(root = document.querySelector('.logo-loader')) {
  if (!root) return () => Promise.resolve();
  const svg = root.querySelector('svg');
  const spin = svg.querySelector('.ll-spin');
  const piece = svg.querySelector('g.ll-top');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let state = 'enter', steps = 0, requested = false, finished;
  const cancellations = new Set();
  const visible = () => !document.hidden && root.getClientRects().length > 0;
  function setState(next) {
    svg.classList.replace(`ll-${state}`, `ll-${next}`);
    state = next;
  }
  function waitFor(promise, maximum) {
    return new Promise(resolve => {
      const done = () => { clearTimeout(timer); cancellations.delete(done); resolve(); };
      const timer = setTimeout(done, maximum);
      cancellations.add(done);
      promise.then(done, done);
    });
  }
  const animations = (element, subtree = true) => Promise.all(
    element.getAnimations({subtree}).map(animation => animation.finished.catch(() => {})));
  const entered = waitFor(animations(svg), 1600).then(() => {
    if (!requested && !reduced.matches) setState('loop');
  });
  const step = event => { if (event.target === piece) steps++; };
  piece.addEventListener('animationiteration', step);
  return function finish() {
    if (finished) return finished;
    requested = true;
    finished = (async () => {
      let observer, changed, visibility;
      try {
        if (!visible() || reduced.matches) return;
        const hidden = new Promise(resolve => {
          visibility = () => { if (!visible() || reduced.matches) resolve(); };
          observer = new ResizeObserver(visibility);
          observer.observe(root);
          document.addEventListener('visibilitychange', visibility);
          reduced.addEventListener('change', visibility);
        });
        const exit = async () => {
          await entered;
          if (!root.isConnected) return;
          if (state === 'loop') {
            await waitFor(new Promise(resolve => {
              changed = event => { if (event.target === piece) resolve(); };
              piece.addEventListener('animationiteration', changed);
            }), 1300);
            spin.style.transform = `rotate(${(steps % 3) * 120}deg)`;
          }
          if (!root.isConnected) return;
          setState('exit');
          await waitFor(animations(svg), 1400);
          if (!root.isConnected) return;
          root.classList.add('is-hidden');
          await waitFor(animations(root, false), 500);
        };
        await Promise.race([exit(), hidden]);
      } finally {
        observer?.disconnect();
        document.removeEventListener('visibilitychange', visibility);
        reduced.removeEventListener('change', visibility);
        piece.removeEventListener('animationiteration', step);
        if (changed) piece.removeEventListener('animationiteration', changed);
        for (const cancel of [...cancellations]) cancel();
        root.remove();
      }
    })();
    return finished;
  };
}
