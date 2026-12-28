import { renderMealplan }     from './views/mealplan.js';
import { renderRecipes }      from './views/recipes.js';
import { renderShoppinglist } from './views/shoppinglist.js';
import { renderCatalog }      from './views/catalog.js';
import { renderMore }         from './views/more.js';
import { renderStaples }      from './views/staples.js';
import { icon, setTopActions, sheetHandlesBack } from './ui.js';

// slug = adressen efter # (så tilbage-knap, genindlæsning og bogmærker virker)
// Katalog er sub-side under "Mere" — ingen egen nav-knap
const views = {
  mealplan:     { slug: 'madplan',     title: 'Madplan',     render: renderMealplan,     navKey: 'mealplan' },
  recipes:      { slug: 'opskrifter',  title: 'Opskrifter',  render: renderRecipes,      navKey: 'recipes' },
  staples:      { slug: 'basisvarer',  title: 'Basisvarer',  render: renderStaples,      navKey: 'staples' },
  shoppinglist: { slug: 'indkob',      title: 'Indkøb',      render: renderShoppinglist, navKey: 'shoppinglist' },
  catalog:      { slug: 'varekatalog', title: 'Varekatalog', render: renderCatalog,      navKey: 'more', parent: 'more' },
  more:         { slug: 'mere',        title: 'Mere',        render: renderMore,         navKey: 'more' },
};

let current = null;

function viewFromHash() {
  const slug = location.hash.replace(/^#\/?/, '');
  return Object.keys(views).find(k => views[k].slug === slug) || 'mealplan';
}

export function navigate(viewKey) {
  if (!views[viewKey]) return;
  if (viewKey !== current) history.pushState({}, '', `#/${views[viewKey].slug}`);
  show(viewKey);
}

function show(viewKey) {
  const def = views[viewKey];
  current = viewKey;

  document.querySelectorAll('.nav-btn').forEach(btn => {
    if (btn.dataset.view === def.navKey) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  });

  document.getElementById('page-title').textContent = def.title;
  document.title = `${def.title} · Indkøbsassistent`;
  setTopActions();

  // Back-knap til sub-sider
  const topLeft = document.getElementById('top-left');
  topLeft.innerHTML = '';
  if (def.parent) {
    topLeft.innerHTML = `<button class="top-action" type="button" aria-label="Tilbage til ${views[def.parent].title}">${icon('left')}</button>`;
    topLeft.firstElementChild.addEventListener('click', () => navigate(def.parent));
  }

  // Ny container pr. visning: et langsomt svar fra en forladt side kan ikke overskrive den nye
  const container = document.createElement('div');
  container.className = `view view-${viewKey}`;
  const scroller = document.getElementById('view-container');
  scroller.replaceChildren(container);
  scroller.scrollTop = 0;
  def.render(container);
}

document.querySelectorAll('.nav-btn').forEach(btn => {
  btn.insertAdjacentHTML('afterbegin', icon(btn.dataset.icon));
  btn.addEventListener('click', () => navigate(btn.dataset.view));
});

addEventListener('popstate', () => {
  if (sheetHandlesBack()) return;
  const key = viewFromHash();
  if (key !== current) show(key);
});

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register(new URL('../sw.js', import.meta.url)).catch(console.warn);
}

const first = viewFromHash();
history.replaceState({}, '', `#/${views[first].slug}`);
show(first);
