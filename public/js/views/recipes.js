import { recipes as api, ai } from '../api.js';
import {
  el, esc, safeUrl, icon, catIcon, recipeImage, openSheet, closeSheet, confirmDelete, toast, setTopActions,
  loadingHtml, emptyHtml, errorHtml, searchField, withBusy, fieldError,
} from '../ui.js';
import { openProductPicker } from './catalog.js';
import { UNITS, RECIPE_CATEGORIES, unitOptions } from '../constants.js';
import { renderRecipeText } from '../recipeFormat.js';

let currentSearch = '';
let currentCategory = '';

/**
 * Læser en billedfil og skalerer den ned client-side (canvas → JPEG),
 * så upload og AI-analyse ikke sender kæmpe filer.
 * Returnerer { base64, media_type }.
 */
async function fileToResizedImage(file, maxDim = 1400, quality = 0.82) {
  const dataUrl = await new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload  = () => resolve(r.result);
    r.onerror = () => reject(new Error('Kunne ikke læse filen'));
    r.readAsDataURL(file);
  });

  const img = await new Promise((resolve, reject) => {
    const i = new Image();
    i.onload  = () => resolve(i);
    i.onerror = () => reject(new Error('Ugyldig billedfil'));
    i.src = dataUrl;
  });

  const scale  = Math.min(1, maxDim / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width  = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);

  const jpeg = canvas.toDataURL('image/jpeg', quality);
  return { base64: jpeg.split(',')[1], media_type: 'image/jpeg' };
}

export async function renderRecipes(container) {
  const search  = searchField('recipe-search', 'Søg i opskrifter', currentSearch);
  const input   = search.querySelector('input');
  const filters = el('<div class="chips chips--scroll" role="group" aria-label="Kategori"></div>');
  const results = el('<div></div>');
  let list = [];

  const render = () => {
    const cats = [...new Set(list.map(r => r.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'da'));
    if (!cats.includes(currentCategory)) currentCategory = '';
    filters.hidden = cats.length < 2;
    filters.replaceChildren(...['', ...cats].map(cat => {
      const chip = el(`<button class="chip" type="button" aria-pressed="${cat === currentCategory}">${esc(cat || 'Alle')}</button>`);
      chip.addEventListener('click', () => {
        currentCategory = cat;
        filters.querySelectorAll('.chip').forEach(c => c.setAttribute('aria-pressed', c === chip));
        renderGrid();
      });
      return chip;
    }));
    renderGrid();
  };

  const renderGrid = () => {
    const shown = list.filter(r => !currentCategory || r.category === currentCategory);
    if (!shown.length) {
      results.innerHTML = currentSearch
        ? emptyHtml('search', 'Ingen opskrifter fundet', 'Prøv et andet ord eller en ingrediens.')
        : emptyHtml('book', 'Ingen opskrifter endnu', 'Tilføj din første, eller importer en fra et link eller foto.');
      return;
    }
    const grid = el('<ul class="recipe-grid"></ul>');
    grid.append(...shown.map(r => {
      const li = el(`
        <li><button class="recipe-card" type="button">
          ${recipeImage(r.image, 'recipe-card-img')}
          <span class="recipe-card-body">
            <span class="recipe-card-name">${esc(r.name)}</span>
            <span class="recipe-card-meta">${esc([r.category, `${r.servings} pers.`].filter(Boolean).join(' · '))}</span>
          </span>
        </button></li>`);
      li.firstElementChild.addEventListener('click', () => openRecipeDetail(r.id, load));
      return li;
    }));
    results.replaceChildren(grid);
  };

  const load = async () => {
    const q = currentSearch.trim();
    if (!results.childElementCount) results.innerHTML = loadingHtml('Henter opskrifter…');
    try {
      const found = await api.list(q ? { search: q } : {});
      if (currentSearch.trim() !== q) return; // et nyere søgeord er på vej
      list = found;
      render();
    } catch (e) {
      results.innerHTML = errorHtml(e.message);
    }
  };

  let timer;
  input.addEventListener('input', () => {
    currentSearch = input.value;
    clearTimeout(timer);
    timer = setTimeout(load, 300);
  });

  setTopActions([
    { icon: 'plus', label: 'Ny opskrift', onClick: () => openRecipeForm(null, load) },
    { icon: 'link', label: 'Importer fra link eller foto', onClick: () => openAiImport(load) },
  ]);
  container.replaceChildren(search, filters, results);
  await load();
}

async function openRecipeDetail(id, onChange) {
  let recipe, stats;
  try {
    [recipe, stats] = await Promise.all([api.get(id), api.stats().catch(() => [])]);
  } catch (e) { toast(e.message); return; }

  // Hvor ofte har retten været på madplanen?
  const times  = stats.find(s => s.recipe_id === recipe.id)?.times || 0;
  const source = safeUrl(recipe.source_url);

  const ingredients = (recipe.ingredients || []).map(ing => {
    const unit = UNITS.find(u => u.value === ing.unit)?.label || ing.unit;
    return `
      <li class="list-item">
        ${catIcon(ing.shop_category, 'sm')}
        <span class="list-main">${esc(ing.name)}</span>
        <span class="list-meta">${esc(ing.amount != null ? `${ing.amount} ${unit}` : unit)}</span>
      </li>`;
  }).join('');

  const frag = el(`
    <div>
      ${recipeImage(recipe.image, 'recipe-hero')}
      <div class="tags">
        ${recipe.category ? `<span class="tag">${esc(recipe.category)}</span>` : ''}
        <span class="tag">${icon('users', 'sm')}${esc(recipe.servings)} personer</span>
        ${times ? `<span class="tag">${icon('utensils', 'sm')}Lavet ${times} ${times === 1 ? 'gang' : 'gange'}</span>` : ''}
      </div>
      ${source && recipe.source_url ? `<a class="source-link" href="${source}" target="_blank" rel="noopener">${icon('link', 'sm')}Originalopskrift</a>` : ''}
      <h3>Ingredienser</h3>
      ${ingredients ? `<ul class="list">${ingredients}</ul>` : '<p class="hint">Ingen ingredienser registreret.</p>'}
      ${recipe.description?.trim() ? `<h3>Fremgangsmåde</h3><div class="rx-body">${renderRecipeText(recipe.description)}</div>` : ''}
      <div class="btn-row recipe-actions">
        <button class="btn btn-secondary" type="button" id="btn-edit-recipe">${icon('pencil')}Rediger</button>
        <button class="btn btn-danger" type="button" id="btn-delete-recipe">${icon('trash')}Slet</button>
      </div>
    </div>`);

  openSheet(recipe.name, frag);

  frag.querySelector('#btn-edit-recipe').addEventListener('click', () => {
    closeSheet();
    openRecipeForm(recipe, onChange);
  });
  frag.querySelector('#btn-delete-recipe').addEventListener('click', async () => {
    if (!await confirmDelete('Slet opskrift?', `"${recipe.name}" slettes og fjernes også fra madplanen.`)) return;
    try {
      await api.delete(id);
      closeSheet();
      toast('Opskrift slettet');
      onChange();
    } catch (e) { toast('Fejl: ' + e.message); }
  });
}

function openAiImport(onDone) {
  const frag = el(`
    <div>
      <p class="hint" style="margin-bottom:16px">Claude læser opskriften og opretter den med ingredienser og fremgangsmåde.
        Varer, der mangler i kataloget, oprettes automatisk.</p>
      <div class="form-group">
        <label class="form-label" for="ai-url">Link til opskrift</label>
        <input class="form-input" id="ai-url" type="url" inputmode="url" placeholder="https://…" autocomplete="off" autocorrect="off">
      </div>
      <button class="btn btn-primary btn-full" type="button" id="btn-ai-go">Importer fra link</button>
      <div class="or">eller</div>
      <button class="btn btn-secondary btn-full" type="button" id="btn-ai-photo">${icon('camera')}Importer fra foto</button>
      <input type="file" id="ai-photo-file" accept="image/*" hidden>
      <div class="import-status" role="status"></div>
    </div>`);

  openSheet('Importer opskrift', frag);

  const urlInput  = frag.querySelector('#ai-url');
  const goBtn     = frag.querySelector('#btn-ai-go');
  const photoBtn  = frag.querySelector('#btn-ai-photo');
  const photoFile = frag.querySelector('#ai-photo-file');
  const status    = frag.querySelector('.import-status');

  // Indsæt URL fra clipboard kun når brugeren fokuserer feltet
  urlInput.addEventListener('focus', () => {
    if (urlInput.value) return;
    navigator.clipboard?.readText?.().then(text => {
      if (text?.startsWith('http') && !urlInput.value) urlInput.value = text;
    }).catch(() => {});
  }, { once: true });

  const run = (btn, busyLabel, importFn) => withBusy(btn, busyLabel, async () => {
    goBtn.disabled = photoBtn.disabled = true;
    status.innerHTML = '<div class="notice">Det tager typisk 10–20 sekunder.</div>';
    try {
      const result = await importFn();
      const created = result.new_products || [];
      status.innerHTML = `
        <div class="notice notice--success">${icon('check')}<div>
          <strong>${esc(result.name)}</strong> er oprettet med ${esc(result.ingredients_count)} ingredienser.
          ${created.length ? `<br>Nye varer i kataloget: ${esc(created.join(', '))}` : ''}
        </div></div>`;
      urlInput.value = '';
      onDone();
    } catch (e) {
      status.innerHTML = errorHtml(e.message);
    }
    goBtn.disabled = photoBtn.disabled = false;
  });

  goBtn.addEventListener('click', () => {
    const url = urlInput.value.trim();
    if (!/^https?:/i.test(url)) return fieldError(urlInput, 'Indsæt et link, der starter med http');
    run(goBtn, 'Claude læser siden…', () => ai.importRecipe(url));
  });

  // ── Foto-import: kogebogsside eller håndskrevet opskrift ────────
  photoBtn.addEventListener('click', () => photoFile.click());
  photoFile.addEventListener('change', () => {
    const file = photoFile.files?.[0];
    if (!file) return;
    photoFile.value = '';
    run(photoBtn, 'Claude læser billedet…', async () => {
      const { base64, media_type } = await fileToResizedImage(file, 1600);
      return ai.importRecipePhoto(base64, media_type);
    });
  });
}

function openRecipeForm(recipe, onSave) {
  const isEdit = !!recipe;

  // Lokal kopi af ingredienser: { product_id, name, shop_category, amount, unit }
  const ingredients = (recipe?.ingredients || []).map(i => ({
    product_id:    i.product_id,
    name:          i.name,
    shop_category: i.shop_category,
    amount:        i.amount,
    unit:          i.unit || i.default_unit || 'stk',
  }));

  // En kategori uden for listen (fx fra import) skal ikke gå tabt ved redigering
  const cats = recipe?.category && !RECIPE_CATEGORIES.includes(recipe.category)
    ? [recipe.category, ...RECIPE_CATEGORIES] : RECIPE_CATEGORIES;
  const catOpts = cats.map(c =>
    `<option value="${esc(c)}" ${recipe?.category === c ? 'selected' : ''}>${esc(c)}</option>`).join('');

  const frag = el(`
    <div>
      <div class="form-group">
        <label class="form-label" for="f-name">Navn</label>
        <input class="form-input" id="f-name" value="${esc(recipe?.name || '')}" placeholder="fx Spaghetti bolognese" autocomplete="off" required>
      </div>
      <div class="form-group">
        <label class="form-label" for="f-image">Billede</label>
        <div class="image-row">
          <input class="form-input" id="f-image" value="${esc(recipe?.image || '')}" placeholder="Emoji eller link" autocomplete="off">
          <button class="btn btn-secondary" type="button" id="btn-upload-img">${icon('camera')}Upload</button>
          <input type="file" id="f-image-file" accept="image/*" hidden>
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label" for="f-category">Kategori</label>
          <select class="form-select" id="f-category"><option value="">Ingen</option>${catOpts}</select>
        </div>
        <div class="form-group">
          <label class="form-label" for="f-servings">Portioner</label>
          <input class="form-input" id="f-servings" type="number" inputmode="numeric" min="1" max="20" value="${esc(recipe?.servings || 4)}">
        </div>
      </div>
      <h3>Ingredienser</h3>
      <div id="ing-rows"></div>
      <button class="btn btn-secondary btn-full" type="button" id="btn-add-ing" style="margin:12px 0 20px">${icon('plus')}Tilføj ingrediens</button>
      <div class="form-group">
        <label class="form-label" for="f-desc">Fremgangsmåde</label>
        <textarea class="form-textarea rx-textarea" id="f-desc" rows="10" aria-describedby="f-desc-help"
          placeholder="1. Første trin…&#10;2. Næste trin…">${esc(recipe?.description || '')}</textarea>
        <p class="rx-help" id="f-desc-help">
          Ét trin pr. linje: <code>1.</code> <code>2.</code> Andre linjer: <code>## Overskrift</code>
          <code>- punkt</code> <code>Tip: …</code> Fremhæv med <code>**ingrediens**</code>.
          Tider, temperaturer og mængder fremhæves automatisk.
        </p>
      </div>
      <button class="btn btn-primary btn-full" type="button" id="btn-save">${isEdit ? 'Gem ændringer' : 'Opret opskrift'}</button>
    </div>`);

  openSheet(isEdit ? 'Rediger opskrift' : 'Ny opskrift', frag);

  // ── Upload foto til opskriften ──────────────────────────────────
  const imgFile   = frag.querySelector('#f-image-file');
  const uploadBtn = frag.querySelector('#btn-upload-img');
  uploadBtn.addEventListener('click', () => imgFile.click());
  imgFile.addEventListener('change', () => {
    const file = imgFile.files?.[0];
    if (!file) return;
    imgFile.value = '';
    withBusy(uploadBtn, 'Uploader…', async () => {
      try {
        const { base64, media_type } = await fileToResizedImage(file, 1200);
        const { url } = await api.uploadImage(base64, media_type);
        frag.querySelector('#f-image').value = url;
        toast('Billede uploadet');
      } catch (e) { toast('Fejl: ' + e.message); }
    });
  });

  // ── Ingredienser ────────────────────────────────────────────────
  const rowsEl = frag.querySelector('#ing-rows');

  const renderIngRows = () => {
    if (!ingredients.length) {
      rowsEl.innerHTML = '<p class="hint">Ingen ingredienser endnu.</p>';
      return;
    }
    const list = el('<ul class="list"></ul>');
    list.append(...ingredients.map((ing, idx) => {
      const li = el(`
        <li class="ing-edit">
          <button class="ing-edit-name" type="button" title="Skift vare">${catIcon(ing.shop_category, 'sm')}<span>${esc(ing.name)}</span></button>
          <button class="icon-btn" type="button" data-remove aria-label="Fjern ${esc(ing.name)}">${icon('x')}</button>
          <input class="form-input" type="number" inputmode="decimal" step="any" min="0" value="${esc(ing.amount ?? '')}"
            placeholder="Mængde" aria-label="Mængde ${esc(ing.name)}">
          <select class="form-select" aria-label="Enhed ${esc(ing.name)}">${unitOptions(ing.unit)}</select>
        </li>`);
      li.querySelector('.ing-edit-name').addEventListener('click', () => {
        openProductPicker(selected => {
          ingredients[idx] = { ...ingredients[idx], ...selected };
          renderIngRows();
        }, ing.product_id);
      });
      li.querySelector('input').addEventListener('input', e => { ing.amount = parseFloat(e.target.value) || null; });
      li.querySelector('select').addEventListener('change', e => { ing.unit = e.target.value; });
      li.querySelector('[data-remove]').addEventListener('click', () => {
        ingredients.splice(idx, 1);
        renderIngRows();
      });
      return li;
    }));
    rowsEl.replaceChildren(list);
  };
  renderIngRows();

  frag.querySelector('#btn-add-ing').addEventListener('click', () => {
    openProductPicker(selected => {
      ingredients.push({ ...selected, amount: null });
      renderIngRows();
      rowsEl.querySelector('li:last-child input').focus();
    });
  });

  const saveBtn = frag.querySelector('#btn-save');
  saveBtn.addEventListener('click', () => {
    const name = frag.querySelector('#f-name');
    if (!name.value.trim()) return fieldError(name, 'Giv opskriften et navn');

    const data = {
      name:        name.value.trim(),
      image:       frag.querySelector('#f-image').value.trim(),
      category:    frag.querySelector('#f-category').value,
      servings:    parseInt(frag.querySelector('#f-servings').value) || 4,
      description: frag.querySelector('#f-desc').value.trim(),
      ingredients: ingredients.filter(i => i.product_id).map(i => ({
        product_id: i.product_id,
        amount:     i.amount ?? null,
        unit:       i.unit || 'stk',
      })),
    };

    withBusy(saveBtn, 'Gemmer…', async () => {
      try {
        if (isEdit) await api.update(recipe.id, data);
        else        await api.create(data);
        closeSheet();
        toast(isEdit ? 'Opskrift gemt' : 'Opskrift oprettet');
        onSave();
      } catch (e) { toast('Fejl: ' + e.message); }
    });
  });
}
