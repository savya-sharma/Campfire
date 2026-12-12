import './panel.css';
import {
  createSlider, createToggle, createSection, createIconButton, ICONS,
} from './components.js';

/**
 * The floating glass control panel: header (name, live status, settings,
 * hide, collapse), collapsible sections built from the controls config, and
 * a footer with Reset / Hide controls.
 *
 * Desktop: compact card top-right. Phones and portrait tablets: a bottom
 * sheet. Wherever the panel would cover a large share of the scene (sheet,
 * touch tablets, short landscape phones) it starts collapsed to its header,
 * so the fire is the first thing seen. `onLayoutChange` fires whenever its
 * on-screen area changes (the camera keeps the subject clear of it).
 */
export const SHEET_QUERY = '(max-width: 700px), (max-width: 900px) and (orientation: portrait)';
const COLLAPSED_QUERY = `${SHEET_QUERY}, (max-width: 1100px) and (pointer: coarse), (max-height: 560px)`;

export function createControlPanel({ sections, onReset, onToggleAdvanced, onLayoutChange }) {
  const isSheet = window.matchMedia(SHEET_QUERY).matches;
  const startCollapsed = window.matchMedia(COLLAPSED_QUERY).matches;

  const panel = document.createElement('aside');
  panel.className = 'ep';
  panel.dataset.collapsed = String(startCollapsed);
  panel.setAttribute('aria-label', 'Environment controls');

  // ---------------------------------------------------------------- header
  const header = document.createElement('header');
  header.className = 'ep-header';
  header.innerHTML = `
    <div class="ep-brand">
      <span class="ep-name">EMBER <b>/</b> NIGHTFALL</span>
      <span class="ep-status" data-tip="Renderer status"><i></i><span class="ep-status-text">LIVE</span></span>
    </div>
    <div class="ep-actions"></div>`;
  const actionsEl = header.querySelector('.ep-actions');
  const statusText = header.querySelector('.ep-status-text');

  const settingsBtn = createIconButton({
    icon: 'settings',
    label: 'Advanced settings',
    onClick: () => settingsBtn.classList.toggle('active', onToggleAdvanced()),
  });
  const hideBtn = createIconButton({ icon: 'hide', label: 'Hide controls (H)', onClick: () => setHidden(true) });
  const collapseBtn = createIconButton({
    icon: 'chevron', label: 'Collapse panel', className: 'ep-collapse',
    onClick: () => setCollapsed(panel.dataset.collapsed !== 'true'),
  });
  actionsEl.append(settingsBtn, hideBtn, collapseBtn);

  // ---------------------------------------------------------------- sections
  const body = document.createElement('div');
  body.className = 'ep-body';
  const controls = [];

  for (const section of sections) {
    const s = createSection({ title: section.title, icon: section.icon, open: section.open && !isSheet });
    for (const def of section.controls) {
      const control = def.type === 'toggle' ? createToggle(def) : createSlider(def);
      controls.push(control);
      s.body.appendChild(control.el);
    }
    body.appendChild(s.el);
  }

  // Defaults = the values at start-up; Reset eases back to them.
  const defaults = controls.map((c) => c.def.get());

  // ---------------------------------------------------------------- footer
  const footer = document.createElement('footer');
  footer.className = 'ep-footer';
  footer.innerHTML = `
    <button type="button" class="ep-text-btn" data-action="reset">${ICONS.reset}<span>Reset</span></button>
    <button type="button" class="ep-text-btn" data-action="hide">${ICONS.hide}<span>Hide controls</span></button>`;
  footer.querySelector('[data-action="reset"]').addEventListener('click', () => {
    controls.forEach((c, i) => c.animateTo(defaults[i]));
    onReset?.();
  });
  footer.querySelector('[data-action="hide"]').addEventListener('click', () => setHidden(true));
  body.appendChild(footer);

  // Mobile sheet handle (tap to expand / collapse).
  const handle = document.createElement('button');
  handle.type = 'button';
  handle.className = 'ep-handle';
  handle.setAttribute('aria-label', 'Toggle controls');
  handle.addEventListener('click', () => setCollapsed(panel.dataset.collapsed !== 'true'));

  const bodyWrap = document.createElement('div');
  bodyWrap.className = 'ep-body-wrap';
  bodyWrap.appendChild(body);
  panel.append(handle, header, bodyWrap);
  document.body.appendChild(panel);

  // Restore button shown while the UI is hidden.
  const restore = createIconButton({ icon: 'show', label: 'Show controls (H)', className: 'ep-restore', onClick: () => setHidden(false) });
  document.body.appendChild(restore);

  // ---------------------------------------------------------------- state
  function setCollapsed(value) {
    panel.dataset.collapsed = String(value);
    collapseBtn.setAttribute('aria-label', value ? 'Expand panel' : 'Collapse panel');
    collapseBtn.dataset.tip = value ? 'Expand panel' : 'Collapse panel';
    onLayoutChange?.();
  }

  function setHidden(value) {
    document.body.classList.toggle('ui-hidden', value);
    if (value) restore.focus({ preventScroll: true });
    onLayoutChange?.();
  }
  // Size changes (expand/collapse animation, sections opening, layout switch on rotate).
  const resizeObserver = new ResizeObserver(() => onLayoutChange?.());
  resizeObserver.observe(panel);
  setCollapsed(startCollapsed);

  const onKey = (event) => {
    if (event.key.toLowerCase() !== 'h' || event.target.closest?.('input, textarea, select')) return;
    setHidden(!document.body.classList.contains('ui-hidden'));
  };
  window.addEventListener('keydown', onKey);

  const tooltip = createTooltip([panel, restore]);

  // Live status: a smoothed FPS readout, updated twice a second.
  let frames = 0;
  let since = performance.now();
  let raf = 0;
  const count = (now) => {
    frames++;
    if (now - since >= 500) {
      statusText.textContent = `LIVE · ${Math.round((frames * 1000) / (now - since))} FPS`;
      frames = 0;
      since = now;
    }
    raf = requestAnimationFrame(count);
  };
  raf = requestAnimationFrame(count);

  return {
    /** Re-read every control from the scene (e.g. after mute was toggled elsewhere). */
    refresh: () => controls.forEach((c) => c.refresh()),
    /** The panel's area on screen, or null while the UI is hidden. */
    visibleRect: () => (document.body.classList.contains('ui-hidden') ? null : panel.getBoundingClientRect()),
    dispose() {
      cancelAnimationFrame(raf);
      resizeObserver.disconnect();
      window.removeEventListener('keydown', onKey);
      tooltip.dispose();
      panel.remove();
      restore.remove();
    },
  };
}

/**
 * One shared tooltip for every [data-tip] element inside the given roots.
 * Positioned in JS so it is never clipped by the scrolling panel body.
 * Hover / keyboard focus only (touch users get the labels as-is).
 */
function createTooltip(roots) {
  const tip = document.createElement('div');
  tip.id = 'ep-tooltip';
  tip.setAttribute('role', 'tooltip');
  document.body.appendChild(tip);
  let timer = 0;

  const show = (target) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      tip.textContent = target.dataset.tip;
      const r = target.getBoundingClientRect();
      const w = tip.offsetWidth;
      const h = tip.offsetHeight;
      const left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), window.innerWidth - w - 8);
      const top = r.top - h - 8 > 8 ? r.top - h - 8 : r.bottom + 8;
      tip.style.left = `${left}px`;
      tip.style.top = `${top}px`;
      tip.classList.add('visible');
    }, 350);
  };
  const hide = () => { clearTimeout(timer); tip.classList.remove('visible'); };

  const over = (event) => {
    const target = event.target.closest?.('[data-tip]');
    if (target && event.pointerType !== 'touch') show(target); else hide();
  };
  const focus = (event) => {
    const target = event.target.closest?.('[data-tip]');
    if (target?.matches(':focus-visible')) show(target);
  };
  for (const root of roots) {
    root.addEventListener('pointerover', over);
    root.addEventListener('pointerleave', hide);
    root.addEventListener('focusin', focus);
    root.addEventListener('focusout', hide);
  }
  window.addEventListener('pointerdown', hide);

  return {
    dispose() {
      clearTimeout(timer);
      window.removeEventListener('pointerdown', hide);
      tip.remove();
    },
  };
}
