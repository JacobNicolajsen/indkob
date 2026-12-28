const BASE = `${new URL('.', document.baseURI).pathname}api`;

// Delt adgangskode (hvis serveren har APP_PASSWORD sat) — gemmes lokalt efter første login
let appKey = localStorage.getItem('app_key') || '';
let keyPrompt = null;

function askForKey() {
  if (!keyPrompt) {
    keyPrompt = Promise.resolve().then(() => {
      const pw = window.prompt('Adgangskode til Indkøbsassistenten:');
      keyPrompt = null;
      if (!pw) return false;
      appKey = pw;
      localStorage.setItem('app_key', pw);
      return true;
    });
  }
  return keyPrompt;
}

async function req(method, path, body, { timeout, retried = false } = {}) {
  const opts = { method, headers: { 'Content-Type': 'application/json' } };
  if (timeout) opts.signal = AbortSignal.timeout(timeout);
  if (appKey) opts.headers['X-App-Key'] = appKey;
  if (body !== undefined) opts.body = JSON.stringify(body);
  let res;
  try {
    res = await fetch(BASE + path, opts);
  } catch {
    throw Object.assign(new Error('Ingen forbindelse til serveren'), { offline: true });
  }
  if (res.status === 401 && !retried && await askForKey()) {
    return req(method, path, body, { timeout, retried: true });
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error || 'Serverfejl');
  }
  return res.json();
}

// ── Varekatalog ──────────────────────────────────────────────────
export const products = {
  list:   (params = {}) => req('GET', '/products?' + new URLSearchParams(params)),
  get:    (id)          => req('GET', `/products/${id}`),
  create: (data)        => req('POST', '/products', data),
  update: (id, data)    => req('PUT', `/products/${id}`, data),
  delete: (id)          => req('DELETE', `/products/${id}`),
};

// ── Opskrifter ───────────────────────────────────────────────────
export const recipes = {
  list:       (params = {}) => req('GET', '/recipes?' + new URLSearchParams(params)),
  get:        (id)          => req('GET', `/recipes/${id}`),
  create:     (data)        => req('POST', '/recipes', data),
  update:     (id, data)    => req('PUT', `/recipes/${id}`, data),
  delete:     (id)          => req('DELETE', `/recipes/${id}`),
  categories: ()            => req('GET', '/recipes/categories/list'),
  stats:      ()            => req('GET', '/recipes/stats/usage'),
  uploadImage: (image_base64, media_type) =>
                req('POST', '/recipes/upload-image', { image_base64, media_type }),
};

// ── Madplan ──────────────────────────────────────────────────────
export const mealplan = {
  list:       (from, to)                       => req('GET', `/mealplan?from=${from}&to=${to}`),
  set:        (date, meal_type, recipe_id, servings) =>
                req('POST', '/mealplan', { date, meal_type, recipe_id, servings }),
  move:       (from_date, from_meal_type, to_date, to_meal_type) =>
                req('POST', '/mealplan/move', { from_date, from_meal_type, to_date, to_meal_type }),
  remove:     (id)                             => req('DELETE', `/mealplan/${id}`),
  removeSlot: (date, meal_type)                => req('DELETE', `/mealplan/slot/${date}/${meal_type}`),
};

// ── Indkøbsliste ─────────────────────────────────────────────────
export const shoppinglist = {
  list:         (opts)        => req('GET', '/shoppinglist', undefined, opts),
  recalculate:  ()            => req('POST', '/shoppinglist/recalculate', {}),
  addItem:      (data)        => req('POST', '/shoppinglist/items', data),
  toggleCheck:  (id, checked) => req('PUT', `/shoppinglist/items/${id}`, { checked }, { timeout: 8000 }),
  deleteItem:   (id)          => req('DELETE', `/shoppinglist/items/${id}`),
  clear:        (onlyChecked) =>
                  req('DELETE', '/shoppinglist' + (onlyChecked ? '?only_checked=true' : '')),
  library: {
    list:   ()     => req('GET', '/shoppinglist/library'),
    add:    (data) => req('POST', '/shoppinglist/library', data),
    delete: (id)   => req('DELETE', `/shoppinglist/library/${id}`),
  },
};

// ── Claude AI ────────────────────────────────────────────────────
export const ai = {
  importRecipe: (url) => req('POST', '/ai/import-recipe', { url }),
  importRecipePhoto: (image_base64, media_type) =>
                  req('POST', '/ai/import-recipe-photo', { image_base64, media_type }),
  suggestWeek:  (dates) => req('POST', '/ai/suggest-week', { dates }),
  parseItems:   (text)  => req('POST', '/ai/parse-items', { text }),
};

// ── Dagnoter ─────────────────────────────────────────────────────
export const notes = {
  get:  (date)        => req('GET',  `/notes/${date}`),
  save: (date, note)  => req('PUT',  `/notes/${date}`, { note }),
};

// ── Indstillinger ─────────────────────────────────────────────────
export const settings = {
  getAll: (opts)       => req('GET', '/settings', undefined, opts),
  set:    (key, value) => req('PUT', `/settings/${key}`, { value }),
};

// ── ICS kalender ──────────────────────────────────────────────────
export const ics = {
  events:  (date) => req('GET', `/ics?date=${date}`),
  refresh: ()     => req('POST', '/ics/refresh', {}),
};

// ── Basisvarer ────────────────────────────────────────────────────
export const staples = {
  list:      ()        => req('GET',    '/staples'),
  add:       (data)    => req('POST',   '/staples', data),
  delete:    (id)      => req('DELETE', `/staples/${id}`),
  addToList: (ids)     => req('POST',   '/staples/add-to-list', { ids }),
};
