import { shoppinglist as api, settings as settingsApi, ai } from '../api.js';
import {
  el, esc, icon, catIcon, categorySections, amountText, openSheet, closeSheet, confirmDelete, toast,
  setTopActions, fab, printHtml, loadingHtml, emptyHtml, errorHtml, withBusy, fieldError,
} from '../ui.js';
import { shoppingListPdf } from '../pdf.js';
import { SHOP_CATEGORIES, CAT_EMOJI, catOptions } from '../constants.js';
import { productFields } from '../productFields.js';
import { loadSnapshot, saveSnapshot, applyPending, queueCheck, flushChecks } from '../offline.js';

let items = [];
let categoryOrder = null; // brugerdefineret butik-rækkefølge (fra settings)

/** Kategorier i brugerens rækkefølge; nye kategorier havner bagerst */
function orderedCategories() {
  if (!categoryOrder) return SHOP_CATEGORIES;
  return [...categoryOrder.filter(c => SHOP_CATEGORIES.includes(c)),
          ...SHOP_CATEGORIES.filter(c => !categoryOrder.includes(c))];
}

export async function renderShoppinglist(container) {
  setTopActions([
    { icon: 'printer', label: 'Print indkøbsliste', onClick: printShoppingList },
    { icon: 'more',    label: 'Flere muligheder',   onClick: () => showMenu(container) },
  ]);
  current = container;
  container.innerHTML = loadingHtml('Henter indkøbsliste…');

  const snapshot = loadSnapshot();
  // Med en gemt liste ventes der kun kort på et dårligt signal
  const opts = snapshot ? { timeout: 6000 } : undefined;
  offlineSince = null;
  try {
    const { offline } = await flushChecks();
    if (offline && snapshot) throw Object.assign(new Error('Ingen forbindelse'), { offline });
    const [list, settings] = await Promise.all([api.list(opts), settingsApi.getAll(opts).catch(() => null)]);
    items = applyPending(list);
    try { if (settings) categoryOrder = JSON.parse(settings.category_order || 'null'); } catch { /* behold */ }
  } catch (e) {
    if (!e.offline || !snapshot) {
      container.innerHTML = errorHtml(e.message);
      return;
    }
    items = applyPending(snapshot.items);
    categoryOrder = snapshot.categoryOrder;
    offlineSince = snapshot.savedAt;
  }
  renderList(container);
}

let current = null;      // den viste container — så listen kan hentes igen, når nettet er tilbage
let offlineSince = null; // tidspunkt for den gemte liste, når der ikke er forbindelse

addEventListener('online', async () => {
  if (current?.isConnected) renderShoppinglist(current);
  else flushChecks();
});

function renderList(container) {
  if (!offlineSince) saveSnapshot(items, categoryOrder);
  const add = fab('Tilføj vare', () => openAddItemSheet(container));

  if (items.length === 0) {
    container.innerHTML = emptyHtml('cart', 'Indkøbslisten er tom',
      'Sæt retter på madplanen, så kommer ingredienserne her. Du kan også tilføje varer selv.');
    container.appendChild(add);
    return;
  }

  const progress = el(`
    <div class="progress">
      <div class="progress-text" role="status"><span></span><span></span></div>
      <div class="progress-track" aria-hidden="true"><div class="progress-bar"></div></div>
    </div>`);
  const update = () => {
    const done = items.filter(i => i.checked).length;
    const left = items.length - done;
    const [a, b] = progress.querySelectorAll('span');
    a.textContent = left ? `${left} ${left === 1 ? 'vare' : 'varer'} tilbage` : 'Alt er i kurven';
    b.textContent = `${done} af ${items.length}`;
    progress.querySelector('.progress-bar').style.transform = `scaleX(${done / items.length})`;
  };
  update();

  const offline = offlineSince ? [el(`
    <div class="notice" role="status" style="margin-bottom:16px">${icon('alert')}<span>Ingen forbindelse. Du ser listen fra
      ${esc(new Date(offlineSince).toLocaleString('da-DK', { weekday: 'long', hour: '2-digit', minute: '2-digit' }))}.
      Afkrydsninger gemmes og sendes senere.</span></div>`)] : [];

  container.replaceChildren(
    ...offline,
    progress,
    categorySections(items, item => buildShopItem(item, container, update), orderedCategories()),
    add,
  );
}

/** Hvilke retter varen hører til, fx "Lasagne (man 4.1)" */
function sourcesText(item) {
  if (item.source !== 'recipe' || !item.sources) return '';
  try {
    const srcs = typeof item.sources === 'string' ? JSON.parse(item.sources) : item.sources;
    const DAY = ['søn', 'man', 'tir', 'ons', 'tor', 'fre', 'lør'];
    return srcs.map(s => {
      const d = new Date(s.date + 'T00:00:00');
      return `${s.recipe_name} (${DAY[d.getDay()]} ${d.toLocaleDateString('da-DK', { day: 'numeric', month: 'numeric' })})`;
    }).join(', ');
  } catch { return ''; }
}

function buildShopItem(item, container, update) {
  const amount  = amountText(item);
  const sources = sourcesText(item);
  const li = el(`
    <li class="shop-item">
      <label class="shop-label">
        <input type="checkbox" ${item.checked ? 'checked' : ''}>
        <span class="shop-box">${icon('check', 'sm')}</span>
        <span class="list-main">${esc(item.name)}${sources ? `<span class="list-sub">${esc(sources)}</span>` : ''}</span>
        ${amount ? `<span class="list-meta">${esc(amount)}</span>` : ''}
      </label>
      <button class="icon-btn" type="button" aria-label="Fjern ${esc(item.name)}">${icon('x', 'sm')}</button>
    </li>`);

  const box = li.querySelector('input');
  box.addEventListener('change', async () => {
    item.checked = box.checked;
    update();
    queueCheck(item.id, item.checked);
    if (!offlineSince) saveSnapshot(items, categoryOrder);
    const { failed } = await flushChecks();
    if (failed.length) {
      // Fx fjernet på en anden telefon — hent den rigtige liste
      toast('Listen er ændret et andet sted og hentes igen');
      if (container.isConnected) renderShoppinglist(container);
    }
  });

  li.querySelector('.icon-btn').addEventListener('click', async () => {
    try { await api.deleteItem(item.id); }
    catch (e) { toast('Kunne ikke fjerne: ' + e.message); return; }
    items = items.filter(i => i.id !== item.id);
    renderList(container);
  });
  return li;
}

function openAddItemSheet(container) {
  const fields = productFields();
  const frag = el(`
    <div>
      <button class="btn btn-primary btn-full" type="button" id="btn-add-item">Tilføj vare</button>
      <details class="disclosure">
        <summary>${icon('sparkles')}Skriv flere varer på én gang</summary>
        <div class="form-group">
          <label class="form-label" for="quick-text">Hvad mangler I?</label>
          <textarea class="form-textarea" id="quick-text" rows="3"
            placeholder="fx 2 L mælk, rugbrød og 400 g hakket oksekød"></textarea>
        </div>
        <button class="btn btn-secondary btn-full" type="button" id="btn-quick-go">Tilføj varerne</button>
      </details>
    </div>`);
  frag.prepend(fields.el);
  openSheet('Tilføj vare', frag);

  const addBtn = frag.querySelector('#btn-add-item');
  addBtn.addEventListener('click', () => {
    const data = fields.read();
    if (!data) return;
    withBusy(addBtn, 'Tilføjer…', async () => {
      try {
        const { id } = await api.addItem(data);
        items.push({ ...data, id, checked: false, source: 'custom' });
        closeSheet();
        renderList(container);
        toast(`${data.name} tilføjet`);
      } catch (e) { toast('Fejl: ' + e.message); }
    });
  });

  // ── AI hurtig-tilføj: fritekst → varer ──────────────────────────
  const text    = frag.querySelector('#quick-text');
  const quickGo = frag.querySelector('#btn-quick-go');
  frag.querySelector('details').addEventListener('toggle', e => { if (e.target.open) text.focus(); });
  quickGo.addEventListener('click', () => {
    if (!text.value.trim()) return fieldError(text, 'Skriv hvad du mangler');
    withBusy(quickGo, 'Claude læser din tekst…', async () => {
      try {
        const { items: parsed } = await ai.parseItems(text.value.trim());
        for (const it of parsed) await api.addItem(it);
        closeSheet();
        toast(`${parsed.length} ${parsed.length === 1 ? 'vare' : 'varer'} tilføjet`);
        renderShoppinglist(container);
      } catch (e) { fieldError(text, e.message); }
    });
  });
}

function showMenu(container) {
  const entries = [
    { icon: 'share',    title: 'Del liste',              sub: 'Send som tekst til fx Beskeder',        run: shareList },
    { icon: 'sort',     title: 'Butik-rækkefølge',       sub: 'Sortér efter din rute i butikken',      run: () => openOrderSheet(container) },
    { icon: 'bookmark', title: 'Varebibliotek',          sub: 'Administrer faste varer',               run: openLibrarySheet },
    { icon: 'checks',   title: 'Fjern afkrydsede varer', sub: 'Beholder det, I mangler',               run: () => clearList(container, true) },
    { icon: 'trash',    title: 'Ryd hele listen',        sub: 'Sletter alle varer',      danger: true, run: () => clearList(container, false) },
  ];
  const frag = el('<ul class="list"></ul>');
  frag.append(...entries.map(m => {
    const li = el(`
      <li><button class="list-item${m.danger ? ' list-item--danger' : ''}" type="button">
        ${icon(m.icon)}<span class="list-main">${m.title}<span class="list-sub">${m.sub}</span></span>
      </button></li>`);
    li.firstElementChild.addEventListener('click', () => { closeSheet(); m.run(); });
    return li;
  }));
  openSheet('Indkøbsliste', frag);
}

async function clearList(container, onlyChecked) {
  if (!onlyChecked && !await confirmDelete('Ryd hele listen?', `Alle ${items.length} varer bliver slettet.`, 'Ryd listen')) return;
  try { await api.clear(onlyChecked); }
  catch (e) { toast('Fejl: ' + e.message); return; }
  items = onlyChecked ? items.filter(i => !i.checked) : [];
  renderList(container);
  toast(onlyChecked ? 'Afkrydsede varer fjernet' : 'Listen er ryddet');
}

// ── Del liste som tekst (Web Share API med clipboard-fallback) ────
async function shareList() {
  const unchecked = items.filter(i => !i.checked);
  if (unchecked.length === 0) { toast('Ingen varer at dele'); return; }

  const groups = {};
  for (const item of unchecked) {
    const cat = SHOP_CATEGORIES.includes(item.shop_category) ? item.shop_category : 'Andet';
    (groups[cat] ||= []).push(item);
  }

  const lines = [`🛒 Indkøbsliste ${new Date().toLocaleDateString('da-DK', { day: 'numeric', month: 'numeric' })}`];
  for (const cat of orderedCategories()) {
    if (!groups[cat]) continue;
    lines.push('', `${CAT_EMOJI[cat] || '📦'} ${cat}:`);
    for (const item of groups[cat]) {
      const amt = item.amount ? ` — ${item.amount} ${item.unit || ''}`.trimEnd() : (item.unit ? ` — ${item.unit}` : '');
      lines.push(`• ${item.name}${amt}`);
    }
  }
  const text = lines.join('\n');

  if (navigator.share) {
    try { await navigator.share({ text }); return; }
    catch (e) { if (e.name === 'AbortError') return; /* ellers fallback */ }
  }
  try {
    await navigator.clipboard.writeText(text);
    toast('Listen er kopieret til udklipsholderen');
  } catch {
    toast('Kunne ikke dele listen');
  }
}

// ── Butik-rækkefølge ─────────────────────────────────────────────
function openOrderSheet(container) {
  const order = [...orderedCategories()];
  const frag = el(`
    <div class="stack">
      <p class="hint">Flyt kategorierne, så de følger din rute gennem butikken. Rækkefølgen bruges i listen og ved print.</p>
      <ol class="list"></ol>
    </div>`);
  const list = frag.querySelector('ol');

  const move = async (idx, dir) => {
    const cat = order[idx];
    [order[idx], order[idx + dir]] = [order[idx + dir], order[idx]];
    renderRows();
    // Fokus følger kategorien, så den kan flyttes flere gange i træk
    const row = list.children[idx + dir];
    (row.querySelector(`[data-dir="${dir}"]:not(:disabled)`) || row.querySelector('button:not(:disabled)')).focus();
    categoryOrder = [...order];
    renderList(container);
    try { await settingsApi.set('category_order', JSON.stringify(order)); }
    catch (e) { toast(`Kunne ikke gemme ${cat}: ${e.message}`); }
  };

  const renderRows = () => list.replaceChildren(...order.map((cat, idx) => {
    const li = el(`
      <li><div class="list-item">
        ${catIcon(cat, 'sm')}<span class="list-main">${esc(cat)}</span>
        <button class="icon-btn" type="button" data-dir="-1" ${idx === 0 ? 'disabled' : ''} aria-label="Flyt ${esc(cat)} op">${icon('up')}</button>
        <button class="icon-btn" type="button" data-dir="1" ${idx === order.length - 1 ? 'disabled' : ''} aria-label="Flyt ${esc(cat)} ned">${icon('down')}</button>
      </div></li>`);
    li.querySelectorAll('button').forEach(b => b.addEventListener('click', () => move(idx, Number(b.dataset.dir))));
    return li;
  }));

  openSheet('Butik-rækkefølge', frag);
  renderRows();
}

function printShoppingList() {
  if (items.length === 0) { toast('Indkøbslisten er tom'); return; }

  const groups = {};
  for (const item of items) {
    const cat = SHOP_CATEGORIES.includes(item.shop_category) ? item.shop_category : 'Andet';
    if (!groups[cat]) groups[cat] = [];
    groups[cat].push(item);
  }

  const activeCats = orderedCategories().filter(c => groups[c]);

  const makeCatHtml = cat => {
    const rowsHtml = groups[cat].map(item => {
      const amt = item.amount
        ? `${item.amount} ${item.unit || ''}`.trim()
        : (item.unit || '');
      return `<div class="item${item.checked ? ' done' : ''}">
        <span class="chk">${item.checked ? '☑' : '☐'}</span>
        <span class="nm">${esc(item.name)}</span>
        ${amt ? `<span class="am">${esc(amt)}</span>` : ''}
      </div>`;
    }).join('');
    return `<div class="cat">
      <div class="ch">${cat}</div>
      ${rowsHtml}
    </div>`;
  };

  // Split manuelt i to kolonner så iOS print-renderer respekterer layoutet
  const mid = Math.ceil(activeCats.length / 2);
  const leftHtml  = activeCats.slice(0, mid).map(makeCatHtml).join('');
  const rightHtml = activeCats.slice(mid).map(makeCatHtml).join('');

  const unchecked = items.filter(i => !i.checked).length;
  const dateStr   = new Date().toLocaleDateString('da-DK', { weekday:'long', day:'numeric', month:'long' });

  const html = `
<style>
*{box-sizing:border-box;margin:0;padding:0}
body,#print-overlay{font-family:Arial,Helvetica,sans-serif;color:#111;font-size:13px}
.pr-wrap{max-width:900px;margin:0 auto;padding:20px 24px}
h1{font-size:1.4rem;font-weight:700;margin-bottom:2px}
.sub{font-size:.85rem;color:#555;margin-bottom:16px}
.cols{display:table;width:100%;table-layout:fixed}.col{display:table-cell;width:50%;vertical-align:top;padding-right:20px}.col+.col{padding-right:0;padding-left:12px}
.cat{margin-bottom:16px;break-inside:avoid}
.ch{font-size:.75rem;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:#555;margin-bottom:5px;padding-bottom:4px;border-bottom:2px solid #ccc}
.item{display:flex;align-items:baseline;gap:8px;padding:5px 0;border-bottom:1px solid #eee}
.chk{font-size:.95rem;flex-shrink:0;color:#444;width:16px}
.nm{flex:1;font-size:.92rem;line-height:1.3}
.am{font-size:.88rem;color:#444;font-weight:600;text-align:right;flex-shrink:0;white-space:nowrap}
.done .nm{text-decoration:line-through;opacity:.35}
.foot{margin-top:20px;font-size:.7rem;color:#666;border-top:1px solid #eee;padding-top:8px}
</style>
<div class="pr-wrap">
<h1>Indkøbsliste</h1>
<p class="sub">${unchecked} af ${items.length} varer mangler · ${dateStr}</p>
<div class="cols"><div class="col">${leftHtml}</div><div class="col">${rightHtml}</div></div>
<p class="foot">Udskrevet ${new Date().toLocaleDateString('da-DK', {weekday:'long',day:'numeric',month:'long',year:'numeric'})}</p>
</div>`;

  const pdfCats = cats => cats.map(cat => ({
    title: cat,
    items: groups[cat].map(i => ({ name: i.name, amount: amountText(i), checked: !!i.checked })),
  }));
  printHtml(html, 'Indkøbsliste.pdf', () => shoppingListPdf({
    title: 'Indkøbsliste',
    sub: `${unchecked} af ${items.length} varer mangler · ${dateStr}`,
    columns: [pdfCats(activeCats.slice(0, mid)), pdfCats(activeCats.slice(mid))],
  }));
}

async function openLibrarySheet() {
  let library = [];
  try { library = await api.library.list(); } catch (e) { toast(e.message); return; }

  const frag = el(`
    <div>
      <div class="form-group">
        <label class="form-label" for="lib-name">Varenavn</label>
        <input class="form-input" id="lib-name" placeholder="fx Havregryn" autocomplete="off">
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label" for="lib-unit">Enhed</label>
          <input class="form-input" id="lib-unit" placeholder="stk, L, kg" autocomplete="off">
        </div>
        <div class="form-group">
          <label class="form-label" for="lib-cat">Kategori</label>
          <select class="form-select" id="lib-cat">${catOptions(SHOP_CATEGORIES[0])}</select>
        </div>
      </div>
      <button class="btn btn-primary btn-full" type="button" id="lib-add">Tilføj til bibliotek</button>
      <h3>Gemte varer</h3>
      <div id="lib-list"></div>
    </div>`);

  const renderLib = () => {
    const holder = frag.querySelector('#lib-list');
    if (!library.length) { holder.innerHTML = '<p class="hint">Biblioteket er tomt.</p>'; return; }
    const list = el('<ul class="list"></ul>');
    list.append(...library.map(item => {
      const li = el(`
        <li><div class="list-item">
          ${catIcon(item.shop_category, 'sm')}
          <span class="list-main">${esc(item.name)}${item.unit ? `<span class="list-sub">${esc(item.unit)}</span>` : ''}</span>
          <button class="icon-btn" type="button" aria-label="Fjern ${esc(item.name)}">${icon('x', 'sm')}</button>
        </div></li>`);
      li.querySelector('button').addEventListener('click', async () => {
        try { await api.library.delete(item.id); } catch (e) { toast(e.message); return; }
        library = library.filter(i => i.id !== item.id);
        renderLib();
      });
      return li;
    }));
    holder.replaceChildren(list);
  };

  openSheet('Varebibliotek', frag);
  renderLib();

  frag.querySelector('#lib-add').addEventListener('click', async () => {
    const name = frag.querySelector('#lib-name');
    const unit = frag.querySelector('#lib-unit');
    if (!name.value.trim()) return fieldError(name, 'Skriv et varenavn');
    try {
      await api.library.add({
        name:          name.value.trim(),
        unit:          unit.value.trim(),
        shop_category: frag.querySelector('#lib-cat').value,
      });
      library = await api.library.list();
      toast(`${name.value.trim()} tilføjet til biblioteket`);
      name.value = unit.value = '';
      renderLib();
    } catch (e) { fieldError(name, e.message); }
  });
}
