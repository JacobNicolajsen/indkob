import { products as api } from '../api.js';
import {
  el, esc, icon, catIcon, categorySections, openSheet, closeSheet, openSheet2, closeSheet2, confirmDelete,
  toast, fab, loadingHtml, emptyHtml, errorHtml, searchField, withBusy, fieldError,
} from '../ui.js';
import { UNITS, unitOptions, catOptions } from '../constants.js';

export async function renderCatalog(container) {
  const search = searchField('cat-search', 'Søg i kataloget');
  const input  = search.querySelector('input');
  const list   = el('<div></div>');

  const load = async () => {
    const q = input.value.trim();
    if (!list.childElementCount) list.innerHTML = loadingHtml('Henter katalog…');
    try {
      const found = await api.list(q ? { search: q } : {});
      if (input.value.trim() !== q) return; // et nyere søgeord er på vej
      if (found.length) list.replaceChildren(categorySections(found, buildRow));
      else list.innerHTML = q
        ? emptyHtml('search', 'Ingen produkter fundet', 'Prøv et andet ord, eller opret produktet.')
        : emptyHtml('other', 'Kataloget er tomt', 'Tilføj det første produkt med knappen nederst.');
    } catch (e) {
      list.innerHTML = errorHtml(e.message);
    }
  };

  const buildRow = p => {
    const li = el(`
      <li><button class="list-item" type="button">
        <span class="list-main">${esc(p.name)}</span>
        <span class="list-meta">${esc(UNITS.find(u => u.value === p.default_unit)?.label || p.default_unit)}</span>
        ${icon('right', 'sm')}
      </button></li>`);
    li.firstElementChild.addEventListener('click', () => openProductForm(p, load));
    return li;
  };

  let timer;
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(load, 280); });

  container.replaceChildren(search, list, fab('Nyt produkt', () => openProductForm(null, load)));
  await load();
}

/** Fælles felter til opret/rediger produkt */
function productForm(product, submitLabel) {
  const root = el(`
    <div>
      <div class="form-group">
        <label class="form-label" for="p-name">Produktnavn</label>
        <input class="form-input" id="p-name" value="${esc(product?.name || '')}" placeholder="fx Hakkede tomater" autocomplete="off" required>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label" for="p-unit">Standardenhed</label>
          <select class="form-select" id="p-unit">${unitOptions(product?.default_unit || 'stk')}</select>
        </div>
        <div class="form-group">
          <label class="form-label" for="p-cat">Kategori</label>
          <select class="form-select" id="p-cat">${catOptions(product?.shop_category || 'Andet')}</select>
        </div>
      </div>
      <button class="btn btn-primary btn-full" type="button" data-save>${submitLabel}</button>
    </div>`);
  const name = root.querySelector('#p-name');
  const save = root.querySelector('[data-save]');

  return {
    el: root,
    onSubmit(handler) {
      save.addEventListener('click', () => {
        if (!name.value.trim()) return fieldError(name, 'Skriv et produktnavn');
        withBusy(save, 'Gemmer…', async () => {
          try {
            await handler({
              name:          name.value.trim(),
              default_unit:  root.querySelector('#p-unit').value,
              shop_category: root.querySelector('#p-cat').value,
            });
          } catch (e) { fieldError(name, e.message); }
        });
      });
    },
  };
}

function openProductForm(product, onSave) {
  const form = productForm(product, product ? 'Gem ændringer' : 'Tilføj til katalog');
  form.onSubmit(async data => {
    if (product) await api.update(product.id, data);
    else         await api.create(data);
    closeSheet();
    toast(product ? 'Produkt gemt' : `${data.name} tilføjet til kataloget`);
    onSave();
  });

  if (product) {
    const del = el(`<button class="btn btn-danger btn-full" type="button" style="margin-top:12px">${icon('trash')}Slet produkt</button>`);
    del.addEventListener('click', async () => {
      if (!await confirmDelete('Slet produkt?', `"${product.name}" fjernes fra kataloget.`)) return;
      try {
        await api.delete(product.id);
        closeSheet();
        toast('Produkt slettet');
        onSave();
      } catch (e) { toast(e.message); }
    });
    form.el.appendChild(del);
  }
  openSheet(product ? 'Rediger produkt' : 'Nyt produkt', form.el);
}

/**
 * Åbner et produkt-picker-sheet til brug i opskrift-formularen.
 * Ligger i lag 2, så formularen nedenunder bevares.
 * @param {Function} onSelect  — kaldes med { product_id, name, shop_category, unit: default_unit }
 * @param {number}   [currentProductId]  — markerer allerede valgt produkt
 */
export async function openProductPicker(onSelect, currentProductId) {
  let allProducts;
  try { allProducts = await api.list(); } catch (e) { toast(e.message); return; }

  const MAX = 60; // kataloget kan rumme ~1000 varer — vis de første og lad søgning klare resten
  const frag = el(`
    <div>
      <div class="sheet-search"></div>
      <ul class="list"></ul>
      <p class="hint" style="margin-top:12px" role="status"></p>
      <button class="btn btn-secondary btn-full" type="button" style="margin-top:12px">${icon('plus')}Opret nyt produkt</button>
    </div>`);
  const search = searchField('product-search', 'Søg produkt');
  const input  = search.querySelector('input');
  const list   = frag.querySelector('ul');
  const status = frag.querySelector('[role="status"]');
  frag.querySelector('.sheet-search').appendChild(search);

  const render = () => {
    const q = input.value.trim().toLowerCase();
    // Navne der begynder med søgeordet først: "løg" → Løg før Forårsløg
    const found = allProducts
      .filter(p => p.name.toLowerCase().includes(q))
      .sort((a, b) => q ? b.name.toLowerCase().startsWith(q) - a.name.toLowerCase().startsWith(q) : 0);
    list.hidden = !found.length;
    status.textContent = !found.length ? 'Ingen produkter matcher.'
      : found.length > MAX ? `Viser ${MAX} af ${found.length}. Søg for at finde flere.` : '';
    list.replaceChildren(...found.slice(0, MAX).map(p => {
      const li = el(`
        <li><button class="list-item" type="button">
          ${catIcon(p.shop_category, 'sm')}
          <span class="list-main">${esc(p.name)}</span>
          ${p.id === currentProductId ? `<span class="is-done">${icon('check')}<span class="sr-only">Valgt</span></span>` : ''}
        </button></li>`);
      li.firstElementChild.addEventListener('click', () => {
        closeSheet2();
        onSelect({ product_id: p.id, name: p.name, shop_category: p.shop_category, unit: p.default_unit });
      });
      return li;
    }));
  };
  render();
  input.addEventListener('input', render);

  frag.querySelector('.btn').addEventListener('click', () => {
    const form = productForm({ name: input.value.trim() }, 'Opret og vælg');
    form.onSubmit(async data => {
      const { id } = await api.create(data);
      closeSheet2();
      onSelect({ product_id: id, name: data.name, shop_category: data.shop_category, unit: data.default_unit });
      toast(`${data.name} oprettet`);
    });
    closeSheet2();
    openSheet2('Nyt produkt', form.el);
  });

  openSheet2('Vælg produkt', frag, null, { tall: true });
}
