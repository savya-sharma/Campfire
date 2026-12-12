/**
 * Small, reusable UI building blocks. They know nothing about Three.js:
 * each control only gets a definition with get() / set() functions.
 *
 *   slider  { label, tip?, min, max, step, get, set, format? }
 *   toggle  { label, tip?, get, set }
 */

export const ICONS = {
  settings: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  chevron: '<svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg>',
  hide: '<svg viewBox="0 0 24 24"><path d="M17.9 17.9A10 10 0 0 1 12 20c-7 0-10-8-10-8a18 18 0 0 1 4.1-5.9M9.9 4.2A9 9 0 0 1 12 4c7 0 10 8 10 8a18 18 0 0 1-2.2 3.2M14.1 14.1a3 3 0 1 1-4.2-4.2M2 2l20 20"/></svg>',
  show: '<svg viewBox="0 0 24 24"><path d="M2 12s3-8 10-8 10 8 10 8-3 8-10 8-10-8-10-8z"/><circle cx="12" cy="12" r="3"/></svg>',
  reset: '<svg viewBox="0 0 24 24"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>',
  flame: '<svg viewBox="0 0 24 24"><path d="M12 22c4 0 7-3 7-7 0-4-3-6-4-9-1 2-2 3-3.5 3.5C11 7 11 4 9 2c0 4-4 6-4 12 0 4 3 8 7 8z"/></svg>',
  leaf: '<svg viewBox="0 0 24 24"><path d="M4 20c0-9 6-15 16-16-1 10-7 16-16 16z"/><path d="M4 20l8-8"/></svg>',
  moon: '<svg viewBox="0 0 24 24"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>',
  sound: '<svg viewBox="0 0 24 24"><path d="M11 5L6 9H2v6h4l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/></svg>',
};

const decimals = (step) => (String(step).split('.')[1] ?? '').length;

/** Brief warm flash on a value readout: "this changed". */
function pulse(el) {
  el.classList.remove('pulse');
  void el.offsetWidth;   // restart the CSS animation
  el.classList.add('pulse');
}

export function createSlider(def) {
  const row = document.createElement('div');
  row.className = 'ep-row ep-slider';
  const id = `ep-${def.id}`;
  row.innerHTML = `
    <div class="ep-row-head">
      <label for="${id}" class="ep-label"${def.tip ? ` data-tip="${def.tip}"` : ''}>${def.label}</label>
      <output for="${id}" class="ep-value"></output>
    </div>
    <input id="${id}" type="range" min="${def.min}" max="${def.max}" step="${def.step}">`;

  const input = row.querySelector('input');
  const output = row.querySelector('output');
  const format = def.format ?? ((v) => v.toFixed(decimals(def.step)));
  let tween = 0;
  let settle = 0;

  function render(value) {
    input.value = value;
    input.style.setProperty('--pct', `${((value - def.min) / (def.max - def.min)) * 100}%`);
    output.textContent = format(value);
  }

  input.addEventListener('input', () => {
    cancelAnimationFrame(tween);
    clearTimeout(settle);
    const value = Number(input.value);
    def.set(value);
    render(value);
    pulse(output);
  });
  // Drag feedback (thumb grows, value highlights) while the pointer is down.
  input.addEventListener('pointerdown', () => row.classList.add('dragging'));
  const release = () => row.classList.remove('dragging');
  input.addEventListener('pointerup', release);
  input.addEventListener('pointercancel', release);
  input.addEventListener('blur', release);

  render(def.get());

  return {
    el: row,
    def,
    refresh: () => render(def.get()),
    /** Ease to a value over `ms`, applying it to the scene every frame (used by Reset). */
    animateTo(target, ms = 450) {
      cancelAnimationFrame(tween);
      clearTimeout(settle);
      const from = def.get();
      if (from === target) return;
      const t0 = performance.now();
      const finish = () => { cancelAnimationFrame(tween); def.set(target); render(target); };
      const step = (now) => {
        const k = Math.min(1, (now - t0) / ms);
        if (k === 1) { clearTimeout(settle); finish(); return; }
        const value = from + (target - from) * (1 - (1 - k) ** 3);   // ease-out cubic
        def.set(value);
        render(value);
        tween = requestAnimationFrame(step);
      };
      tween = requestAnimationFrame(step);
      // rAF pauses in background tabs: make sure the value always lands.
      settle = setTimeout(finish, ms + 100);
      pulse(output);
    },
  };
}

export function createToggle(def) {
  const row = document.createElement('div');
  row.className = 'ep-row ep-toggle';
  row.innerHTML = `
    <span class="ep-label"${def.tip ? ` data-tip="${def.tip}"` : ''}>${def.label}</span>
    <button type="button" role="switch" class="ep-switch" aria-label="${def.label}"><i></i></button>`;
  const button = row.querySelector('button');

  const render = () => button.setAttribute('aria-checked', String(Boolean(def.get())));
  button.addEventListener('click', () => {
    def.set(!def.get());
    render();
  });
  render();

  return {
    el: row,
    def,
    refresh: render,
    animateTo(value) { if (def.get() !== value) { def.set(value); render(); } },
  };
}

export function createSection({ title, icon, open = false }) {
  const section = document.createElement('section');
  section.className = 'ep-section';
  section.dataset.open = String(open);
  section.innerHTML = `
    <button type="button" class="ep-section-head" aria-expanded="${open}">
      <span class="ep-section-icon">${ICONS[icon] ?? ''}</span>
      <span class="ep-section-title">${title}</span>
      <span class="ep-chevron">${ICONS.chevron}</span>
    </button>
    <div class="ep-section-body"><div class="ep-section-inner"></div></div>`;

  const head = section.querySelector('.ep-section-head');
  const setOpen = (value) => {
    section.dataset.open = String(value);
    head.setAttribute('aria-expanded', String(value));
  };
  head.addEventListener('click', () => setOpen(section.dataset.open !== 'true'));

  return { el: section, body: section.querySelector('.ep-section-inner'), setOpen };
}

export function createIconButton({ icon, label, onClick, className = '' }) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `ep-icon-btn ${className}`;
  button.setAttribute('aria-label', label);
  button.dataset.tip = label;
  button.innerHTML = ICONS[icon];
  button.addEventListener('click', onClick);
  return button;
}
