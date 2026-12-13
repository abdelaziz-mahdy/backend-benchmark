// The phase chart's walk-through (render/phase.ts phaseSteps): one sentence
// per phase with Back (or Pause) and Next, a click on a bar shows that
// phase, and on How we test ([data-steps="auto"]) it plays through once the
// chart scrolls into view. With reduced motion nothing plays by itself.
// Charts drawn later (another run picked) are found by the observer.

const STEP_MS = 4500;
const calm = matchMedia('(prefers-reduced-motion: reduce)');

interface State {
  i: number;
  n: number;
  playing: boolean;
  inView: boolean;
  timer: number | undefined;
}

const states = new WeakMap<HTMLElement, State>();

function show(fig: HTMLElement, i: number): void {
  const st = states.get(fig)!;
  st.i = Math.max(0, Math.min(st.n - 1, i));
  for (const el of fig.querySelectorAll<Element>('[data-phase-i]')) {
    const k = Number((el as HTMLElement).dataset.phaseI);
    el.classList.toggle('now', k === st.i);
    el.classList.toggle('before', k < st.i);
    el.classList.toggle('later', k > st.i);
  }
  const count = fig.querySelector('.phase-count');
  if (count) count.textContent = `${st.i + 1} of ${st.n}`;
  const back = fig.querySelector<HTMLButtonElement>('[data-phase-act="back"]');
  if (back) back.disabled = st.i === 0;
  const next = fig.querySelector<HTMLButtonElement>('[data-phase-act="next"]');
  if (next) next.disabled = st.i === st.n - 1;
}

function setPlaying(fig: HTMLElement, on: boolean): void {
  const st = states.get(fig)!;
  st.playing = on;
  const b = fig.querySelector<HTMLButtonElement>('[data-phase-act="play"]');
  if (b) b.textContent = on ? 'Pause' : st.i === st.n - 1 ? 'Play again' : 'Play';
  schedule(fig);
}

function schedule(fig: HTMLElement): void {
  const st = states.get(fig)!;
  clearTimeout(st.timer);
  st.timer = undefined;
  if (!st.playing || !st.inView) return;
  st.timer = window.setTimeout(() => {
    if (st.i >= st.n - 1) return setPlaying(fig, false);
    show(fig, st.i + 1);
    if (st.i === st.n - 1) setPlaying(fig, false);
    else schedule(fig);
  }, STEP_MS);
}

const seen = new IntersectionObserver(
  (entries) => {
    for (const e of entries) {
      const fig = e.target as HTMLElement;
      const st = states.get(fig);
      if (!st) continue;
      const first = e.isIntersecting && !fig.classList.contains('stepping');
      st.inView = e.isIntersecting;
      // The walk-through starts from the first phase the first time the
      // chart is in view; leaving the view holds it where it is.
      if (first) {
        fig.classList.add('stepping');
        show(fig, 0);
      }
      schedule(fig);
    }
  },
  { threshold: 0.5 },
);

function setUp(fig: HTMLElement): void {
  if (states.has(fig)) return;
  const n = fig.querySelectorAll('.phase-list li').length;
  if (!n) return;
  const auto = fig.dataset.steps === 'auto' && !calm.matches;
  states.set(fig, { i: 0, n, playing: auto, inView: false, timer: undefined });
  fig.querySelector<HTMLElement>('.phase-controls')?.removeAttribute('hidden');
  const play = fig.querySelector<HTMLButtonElement>('[data-phase-act="play"]');
  // Without motion the left button steps back instead of playing.
  if (play && !auto) {
    play.dataset.phaseAct = 'back';
    play.textContent = 'Back';
  }
  show(fig, 0);
  if (auto) seen.observe(fig);
}

function scan(): void {
  for (const fig of document.querySelectorAll<HTMLElement>('figure.phase[data-steps]')) setUp(fig);
}

document.addEventListener('click', (e) => {
  const t = e.target as Element;
  const fig = t.closest<HTMLElement>('figure.phase[data-steps]');
  const st = fig && states.get(fig);
  if (!fig || !st) return;
  const act = t.closest<HTMLElement>('[data-phase-act]')?.dataset.phaseAct;
  if (act === 'play') {
    if (!st.playing && st.i === st.n - 1) show(fig, 0);
    return setPlaying(fig, !st.playing);
  }
  let to: number | null = null;
  if (act === 'next') to = st.i + 1;
  else if (act === 'back') to = st.i - 1;
  else {
    const hit = t.closest<HTMLElement>('[data-phase-i]');
    if (hit) to = Number(hit.dataset.phaseI);
  }
  if (to === null) return;
  // A reader who picks a phase takes over from the walk-through.
  if (fig.dataset.steps === 'auto') fig.classList.add('stepping');
  if (st.playing) setPlaying(fig, false);
  show(fig, to);
});

scan();
new MutationObserver(scan).observe(document.body, { childList: true, subtree: true });
