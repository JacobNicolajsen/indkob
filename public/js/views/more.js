import { navigate } from '../app.js';
import { el, esc, icon, toast, withBusy } from '../ui.js';
import { settings as settingsApi, ics as icsApi } from '../api.js';

export async function renderMore(container) {
  let icsUrl = '';
  try { icsUrl = (await settingsApi.getAll()).ics_url || ''; } catch { /* feltet vises tomt */ }

  container.replaceChildren(el(`
    <div>
      <h2 class="section-title">Data</h2>
      <div class="list">
        <button class="list-item" type="button" id="go-catalog">
          ${icon('other')}
          <span class="list-main">Varekatalog<span class="list-sub">Administrer produkter og enheder</span></span>
          ${icon('right')}
        </button>
      </div>

      <h2 class="section-title">Kalender i madplanen</h2>
      <div class="panel">
        <div class="form-group">
          <label class="form-label" for="ics-url">ICS-link</label>
          <input class="form-input" id="ics-url" type="url" inputmode="url" autocomplete="off"
            placeholder="https://…/kalender.ics" value="${esc(icsUrl)}" aria-describedby="ics-help">
          <p class="rx-help" id="ics-help">Et delt link fra fx iOS Kalender. Aftaler vises under hver dag.</p>
        </div>
        <button class="btn btn-primary btn-full" type="button" id="btn-ics-save">Gem link</button>
      </div>

      <h2 class="section-title">Om appen</h2>
      <ul class="list">
        <li class="list-item">${icon('cart')}<span class="list-main">Indkøbsassistent<span class="list-sub">Version 2.0.0</span></span></li>
        <li class="list-item">${icon('phone')}<span class="list-main">Installer på iPhone<span class="list-sub">Safari, Del, Føj til hjemmeskærm</span></span></li>
      </ul>
    </div>`));

  container.querySelector('#go-catalog').addEventListener('click', () => navigate('catalog'));

  const save = container.querySelector('#btn-ics-save');
  save.addEventListener('click', () => withBusy(save, 'Gemmer…', async () => {
    try {
      await settingsApi.set('ics_url', container.querySelector('#ics-url').value.trim());
      await icsApi.refresh();
      toast('Kalenderlinket er gemt');
    } catch (e) { toast('Fejl: ' + e.message); }
  }));
}
