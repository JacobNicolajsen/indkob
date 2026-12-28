import { products as productsApi } from './api.js';
import { SHOP_CATEGORIES, catOptions } from './constants.js';
import { el, esc, catIcon, fieldError } from './ui.js';

/**
 * Felter til en vare (navn med forslag fra kataloget, mængde, enhed, kategori).
 * Bruges af både indkøbsliste og basisvarer.
 * read() returnerer varen — eller null, hvis navnet mangler (fejlen vises ved feltet).
 */
export function productFields() {
  const root = el(`
    <div>
      <div class="form-group">
        <label class="form-label" for="pf-name">Varenavn</label>
        <input class="form-input" id="pf-name" placeholder="fx Mælk" autocomplete="off" required>
        <ul class="suggestions" aria-label="Forslag fra kataloget"></ul>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label" for="pf-amount">Mængde</label>
          <input class="form-input" id="pf-amount" type="number" inputmode="decimal" step="any" min="0" placeholder="2">
        </div>
        <div class="form-group">
          <label class="form-label" for="pf-unit">Enhed</label>
          <input class="form-input" id="pf-unit" placeholder="stk, L, kg" autocomplete="off">
        </div>
      </div>
      <div class="form-group">
        <label class="form-label" for="pf-cat">Kategori</label>
        <select class="form-select" id="pf-cat">${catOptions(SHOP_CATEGORIES[0])}</select>
      </div>
    </div>`);

  const name   = root.querySelector('#pf-name');
  const amount = root.querySelector('#pf-amount');
  const unit   = root.querySelector('#pf-unit');
  const cat    = root.querySelector('#pf-cat');
  const sugg   = root.querySelector('.suggestions');

  let timer;
  name.addEventListener('input', () => {
    clearTimeout(timer);
    const q = name.value.trim();
    if (!q) { sugg.replaceChildren(); return; }

    timer = setTimeout(async () => {
      let matches = [];
      try { matches = await productsApi.list({ search: q }); } catch { return; }
      if (name.value.trim() !== q) return; // der er skrevet videre imens
      sugg.replaceChildren(...matches.slice(0, 6).map(m => {
        const li = el(`
          <li><button class="list-item" type="button">
            ${catIcon(m.shop_category, 'sm')}
            <span class="list-main">${esc(m.name)}</span>
            <span class="list-meta">${esc(m.default_unit)}</span>
          </button></li>`);
        li.firstElementChild.addEventListener('click', () => {
          name.value = m.name;
          unit.value = m.default_unit;
          if (SHOP_CATEGORIES.includes(m.shop_category)) cat.value = m.shop_category;
          sugg.replaceChildren();
          amount.focus();
        });
        return li;
      }));
    }, 250);
  });

  return {
    el: root,
    read() {
      clearTimeout(timer);
      if (!name.value.trim()) { fieldError(name, 'Skriv et varenavn'); return null; }
      return {
        name:          name.value.trim(),
        amount:        parseFloat(amount.value) || null,
        unit:          unit.value.trim(),
        shop_category: cat.value,
      };
    },
  };
}
