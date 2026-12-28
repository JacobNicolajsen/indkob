// Fælles UI-byggesten: escaping, sheets, toast, felter og varegrupper.
// Ingen afhængighed til app.js/views, så alle kan importere herfra.
import { icon } from './icons.js';
import { SHOP_CATEGORIES, CAT_KEYS } from './constants.js';

export { icon };

// ── HTML-escaping — brug ved AL interpolation af data i innerHTML ──

export function esc(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Kun http/https-links må bruges i href/src — alt andet giver '' */
export function safeUrl(v) {
  try {
    const u = new URL(String(v ?? ''), document.baseURI);
    if (u.protocol === 'http:' || u.protocol === 'https:') return esc(u.href);
  } catch { /* ugyldig URL */ }
  return '';
}

/** Bygger et element ud fra en HTML-streng */
export function el(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

/**
 * Opskriftens billede: foto, brugerens eget emoji eller et neutralt ikon.
 * Størrelsen styres af CSS via klassen (fx .thumb eller .recipe-card-img).
 */
export function recipeImage(image, cls = 'thumb') {
  const v = String(image || '').trim();
  const isUrl = /^https?:\/\//i.test(v) || v.includes('/');
  const url = isUrl ? safeUrl(v) : '';
  let inner = icon('utensils');
  if (url) inner = `<img src="${url}" alt="" loading="lazy" decoding="async">`;
  else if (v && /^\p{Emoji}/u.test(v)) inner = esc(v);
  return `<span class="${cls}" aria-hidden="true">${inner}</span>`;
}

// ── Varekategorier ───────────────────────────────────────────────

export function catIcon(cat, size = 'md') {
  const key = CAT_KEYS[cat] || 'other';
  return `<span class="cat-icon cat-${key}">${icon(key, size)}</span>`;
}

/** Sektioner pr. varekategori; buildRow(item) returnerer et <li> */
export function categorySections(items, buildRow, order = SHOP_CATEGORIES) {
  const groups = {};
  for (const item of items) {
    const cat = SHOP_CATEGORIES.includes(item.shop_category) ? item.shop_category : 'Andet';
    (groups[cat] ||= []).push(item);
  }
  const wrap = el('<div class="cat-sections"></div>');
  for (const cat of order) {
    if (!groups[cat]) continue;
    const section = el(`
      <section class="cat-section">
        <h2 class="cat-title">${catIcon(cat, 'sm')}${esc(cat)}</h2>
        <ul class="list"></ul>
      </section>`);
    section.querySelector('ul').append(...groups[cat].map(buildRow));
    wrap.appendChild(section);
  }
  return wrap;
}

export function amountText(item) {
  return item.amount ? `${item.amount} ${item.unit || ''}`.trim() : (item.unit || '');
}

// ── Tilstande: indlæser, tom, fejl ───────────────────────────────

export function loadingHtml(label, rows = 5) {
  return `<div class="skeletons" role="status"><span class="sr-only">${esc(label)}</span>${'<div class="skeleton"></div>'.repeat(rows)}</div>`;
}

export function emptyHtml(iconName, title, text) {
  return `<div class="empty-state">${icon(iconName, 'lg')}<h2>${esc(title)}</h2><p>${esc(text)}</p></div>`;
}

export function errorHtml(message) {
  return `<div class="notice notice--error" role="alert">${icon('alert')}<span>${esc(message)}</span></div>`;
}

// ── Sheets (to lag: formular + vælger ovenpå) ────────────────────
// Browserens/telefonens tilbage-knap lukker øverste sheet: mens mindst ét
// sheet er åbent, ligger der én ekstra post i historikken ({ sheet: true }).

const layers = [null, null];
let goingBack = false; // vores egen history.back() er på vej — må ikke lukke et nyåbnet sheet

function openLayer(i, title, content, onClose, opts = {}) {
  const opener = layers[i]?.opener ?? document.activeElement;
  const root = document.getElementById(i ? 'modal-root2' : 'modal-root');
  const titleId = `sheet-title-${i}`;

  root.innerHTML = `
    <div class="overlay${opts.tall ? ' overlay--tall' : ''}">
      <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="${titleId}" tabindex="-1">
        <div class="sheet-head">
          <h2 class="sheet-title" id="${titleId}">${esc(title)}</h2>
          <button class="icon-btn sheet-close" type="button" aria-label="Luk">${icon('x')}</button>
        </div>
        <div class="sheet-body"></div>
      </div>
    </div>`;
  root.querySelector('.sheet-body').appendChild(content);

  layers[i] = { opener, onClose };
  updateInert();
  if (!history.state?.sheet) history.pushState({ ...history.state, sheet: true }, '');

  const overlay = root.firstElementChild;
  overlay.addEventListener('click', e => { if (e.target === overlay) dismiss(i); });
  root.querySelector('.sheet-close').addEventListener('click', () => dismiss(i));
  root.querySelector('.sheet').focus({ preventScroll: true });
}

function closeLayer(i) {
  const layer = layers[i];
  if (!layer) return;
  layers[i] = null;
  document.getElementById(i ? 'modal-root2' : 'modal-root').innerHTML = '';
  updateInert();
  if (layer.opener?.isConnected) layer.opener.focus({ preventScroll: true });
  // Vent til næste tick: ofte åbnes et nyt sheet med det samme
  setTimeout(() => {
    if (!layers[0] && !layers[1] && history.state?.sheet && !goingBack) {
      goingBack = true;
      history.back();
    }
  }, 0);
}

/** Brugeren lukker selv (kryds, Escape, baggrund, tilbage) */
function dismiss(i) {
  const onClose = layers[i]?.onClose;
  closeLayer(i);
  onClose?.();
}

/** Alt bag det øverste sheet er inert — det holder også fokus inde i dialogen */
function updateInert() {
  document.getElementById('app').inert = !!(layers[0] || layers[1]);
  document.getElementById('modal-root').inert = !!layers[1];
}

document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if (layers[1]) dismiss(1);
  else if (layers[0]) dismiss(0);
});

/** Kaldes af routeren ved popstate. Returnerer true hvis et sheet slugte tilbage-trykket. */
export function sheetHandlesBack() {
  if (goingBack) {
    goingBack = false;
    if (layers[0] || layers[1]) history.pushState({ ...history.state, sheet: true }, '');
    return true;
  }
  const top = layers[1] ? 1 : layers[0] ? 0 : -1;
  if (top < 0) return false;
  if (history.state?.sheet) return false;
  dismiss(top);
  if (layers[0] || layers[1]) history.pushState({ ...history.state, sheet: true }, '');
  return true;
}

export const openSheet   = (title, content, onClose, opts) => openLayer(0, title, content, onClose, opts);
export const closeSheet  = () => closeLayer(0);
export const openSheet2  = (title, content, onClose, opts) => openLayer(1, title, content, onClose, opts);
export const closeSheet2 = () => closeLayer(1);

/** Bekræftelse før noget slettes. Resolver true/false. */
export function confirmDelete(title, text, confirmLabel = 'Slet') {
  return new Promise(resolve => {
    const body = el(`
      <div class="stack">
        <p class="hint">${esc(text)}</p>
        <div class="btn-row">
          <button class="btn btn-secondary" type="button" data-no>Annuller</button>
          <button class="btn btn-danger" type="button" data-yes>${esc(confirmLabel)}</button>
        </div>
      </div>`);
    const done = answer => { closeSheet2(); resolve(answer); };
    body.querySelector('[data-no]').addEventListener('click', () => done(false));
    body.querySelector('[data-yes]').addEventListener('click', () => done(true));
    openSheet2(title, body, () => resolve(false));
  });
}

// ── Toast (læses op via role=status i index.html) ────────────────

export function toast(msg, duration = 3000) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = msg;
  document.getElementById('toast-root').replaceChildren(t);
  setTimeout(() => t.remove(), duration);
}

// ── Top-bar og flydende handling ─────────────────────────────────

/** actions: [{ icon, label, onClick, pressed? }] */
export function setTopActions(actions = []) {
  document.getElementById('top-actions').replaceChildren(...actions.map(a => {
    const btn = el(`<button class="top-action" type="button" aria-label="${esc(a.label)}" title="${esc(a.label)}">${icon(a.icon)}</button>`);
    if (a.pressed !== undefined) btn.setAttribute('aria-pressed', a.pressed);
    btn.addEventListener('click', a.onClick);
    return btn;
  }));
}

export function fab(label, onClick) {
  const btn = el(`<button class="fab" type="button">${icon('plus')}<span>${esc(label)}</span></button>`);
  btn.addEventListener('click', onClick);
  return btn;
}

// ── Felter ───────────────────────────────────────────────────────

export function searchField(id, label, value = '') {
  return el(`
    <div class="search-bar">
      ${icon('search')}
      <input type="search" id="${id}" value="${esc(value)}" placeholder="${esc(label)}" aria-label="${esc(label)}"
        autocomplete="off" enterkeyhint="search">
    </div>`);
}

/** Viser fejl ved feltet og flytter fokus dertil; fejlen forsvinder når der skrives */
export function fieldError(input, message) {
  const id = `${input.id}-error`;
  document.getElementById(id)?.remove();
  const err = el(`<p class="field-error" id="${id}" role="alert">${icon('alert', 'sm')}${esc(message)}</p>`);
  input.after(err);
  input.setAttribute('aria-invalid', 'true');
  input.setAttribute('aria-describedby', id);
  input.addEventListener('input', () => {
    err.remove();
    input.removeAttribute('aria-invalid');
    input.removeAttribute('aria-describedby');
  }, { once: true });
  input.focus();
}

/** Kører en async handling med knappen låst; teksten gendannes bagefter */
export async function withBusy(btn, busyLabel, fn) {
  const original = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = `<span class="spinner"></span>${esc(busyLabel)}`;
  try { return await fn(); }
  finally { btn.disabled = false; btn.innerHTML = original; }
}

export function stepperHtml(value) {
  return `
    <div class="stepper" role="group" aria-label="Antal portioner">
      <button class="icon-btn" type="button" data-step="-1" aria-label="Færre portioner">${icon('minus')}</button>
      <output>${esc(value)}</output>
      <button class="icon-btn" type="button" data-step="1" aria-label="Flere portioner">${icon('plus')}</button>
    </div>`;
}

/** Kobler en stepper til en værdi. onChange(ny værdi) — minimum 1 */
export function wireStepper(root, value, onChange) {
  const out = root.querySelector('output');
  root.querySelectorAll('[data-step]').forEach(btn => btn.addEventListener('click', () => {
    const next = value + Number(btn.dataset.step);
    if (next < 1) return;
    value = next;
    out.textContent = value;
    onChange(value);
  }));
}

// ── Printvisning ─────────────────────────────────────────────────
// Vises som et lag i selve appen: installerede apps og flere browsere afviser
// at navigere til en blob:-side. Shadow DOM holder appens og printets CSS adskilt;
// app.css skjuler resten af appen, når der printes.
//
// Åbnet fra hjemmeskærmen på iPhone/iPad gør window.print() ingenting. Dér sendes
// en PDF til delemenuen, som har "Udskriv". makePdf() returnerer PDF'en som Blob.

export async function printHtml(bodyHtml, filename, makePdf) {
  const viaShare = navigator.standalone === true; // findes kun på iOS

  // Luk sheets og lad deres history.back() falde på plads, ellers lukker den printvisningen igen
  if (history.state?.sheet) {
    const settled = new Promise(r => {
      addEventListener('popstate', r, { once: true });
      setTimeout(r, 400);
    });
    closeSheet2();
    closeSheet();
    await settled;
  }
  if (document.getElementById('print-root')) return;

  const host = el('<div id="print-root" role="dialog" aria-modal="true" aria-label="Printvisning"></div>');
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `
  <style>
    .ptb{
      position:sticky;top:0;
      background:#064E3B;color:#fff;
      display:flex;align-items:center;gap:12px;
      padding:calc(env(safe-area-inset-top,0px) + 8px) 16px 8px;z-index:100;
    }
    .ptb button{
      background:none;border:1px solid rgba(255,255,255,.5);
      color:#fff;border-radius:10px;padding:0 16px;min-height:44px;
      font:600 1rem system-ui,sans-serif;cursor:pointer;
    }
    .ptb .pbtn{background:#fff;color:#064E3B;border-color:#fff}
    .ptb span{font:.875rem/1.3 system-ui,sans-serif}
    @media print{.ptb{display:none}}
  </style>
  <div class="ptb">
    <button type="button" data-back>Tilbage</button>
    <button type="button" class="pbtn">Print</button>
    ${viaShare ? '<span>Vælg “Udskriv” i menuen, der åbner</span>' : ''}
  </div>
  <div id="print-overlay">${bodyHtml}</div>`;

  const opener = document.activeElement;
  const app = document.getElementById('app');
  const onKey = e => { if (e.key === 'Escape') history.back(); };

  // Egen post i historikken, så telefonens tilbage-knap lukker visningen
  history.pushState({ ...history.state, print: true }, '');
  addEventListener('popstate', () => {
    removeEventListener('keydown', onKey);
    host.remove();
    app.inert = false;
    if (opener?.isConnected) opener.focus({ preventScroll: true });
  }, { once: true });
  addEventListener('keydown', onKey);

  root.querySelector('[data-back]').addEventListener('click', () => history.back());
  // PDF'en laves på forhånd: iOS kræver, at delemenuen åbnes direkte fra trykket
  let file = null;
  if (viaShare) {
    try { file = new File([makePdf()], filename, { type: 'application/pdf' }); } catch (e) { console.error(e); }
  }
  root.querySelector('.pbtn').addEventListener('click', async () => {
    if (!viaShare) return window.print();
    if (!file || !navigator.canShare?.({ files: [file] })) {
      return toast('Kan ikke printe herfra. Åbn appen i Safari og print derfra.', 6000);
    }
    try { await navigator.share({ files: [file] }); }
    catch (e) { if (e.name !== 'AbortError') toast('Delemenuen kunne ikke åbnes: ' + e.message, 6000); }
  });
  app.inert = true;
  document.body.appendChild(host);
  root.querySelector('.pbtn').focus({ preventScroll: true });
}
