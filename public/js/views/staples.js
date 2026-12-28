import { staples as api } from '../api.js';
import {
  el, esc, icon, categorySections, amountText, openSheet, closeSheet, toast, setTopActions, fab,
  loadingHtml, emptyHtml, errorHtml, withBusy,
} from '../ui.js';
import { productFields } from '../productFields.js';

let items = [];
let editMode = false;

export async function renderStaples(container) {
  editMode = false;
  container.innerHTML = loadingHtml('Henter basisvarer…');
  updateTopActions(container);

  try {
    items = await api.list();
  } catch (e) {
    container.innerHTML = errorHtml(e.message);
    return;
  }
  renderList(container);
}

function updateTopActions(container) {
  setTopActions([{
    icon: 'pencil', label: 'Rediger basisvarer', pressed: editMode,
    onClick: () => {
      editMode = !editMode;
      updateTopActions(container);
      document.querySelector('#top-actions button').focus();
      renderList(container);
    },
  }]);
}

function renderList(container) {
  const add = fab('Ny basisvare', () => openAddSheet(container));
  if (items.length === 0) {
    container.innerHTML = emptyHtml('basket', 'Ingen basisvarer endnu',
      'Saml de varer, I køber igen og igen. Så kan de lægges på indkøbslisten med ét tryk.');
    container.appendChild(add);
    return;
  }
  container.replaceChildren(
    el(`<p class="hint" style="margin-bottom:16px">${editMode
      ? 'Fjern de varer, I ikke længere bruger.'
      : 'Tryk på en vare for at lægge den på indkøbslisten.'}</p>`),
    categorySections(items, item => buildRow(item, container)),
    add,
  );
}

function buildRow(item, container) {
  const amount = amountText(item);
  const main = `<span class="list-main">${esc(item.name)}${amount ? `<span class="list-sub">${esc(amount)}</span>` : ''}</span>`;

  if (editMode) {
    const li = el(`
      <li><div class="list-item">${main}
        <button class="icon-btn list-item--danger" type="button" aria-label="Slet ${esc(item.name)}">${icon('trash')}</button>
      </div></li>`);
    li.querySelector('button').addEventListener('click', async () => {
      try { await api.delete(item.id); } catch (e) { toast('Fejl: ' + e.message); return; }
      items = items.filter(i => i.id !== item.id);
      renderList(container);
    });
    return li;
  }

  const li = el(`<li><button class="list-item" type="button">${main}<span class="is-done">${icon('plus')}</span></button></li>`);
  const btn  = li.firstElementChild;
  const mark = li.querySelector('.is-done');
  btn.addEventListener('click', async () => {
    btn.disabled = true; // undgå dobbelttryk → samme vare to gange
    try {
      await api.addToList([item.id]);
      toast(`${item.name} er på indkøbslisten`);
      mark.innerHTML = icon('check');
      setTimeout(() => { mark.innerHTML = icon('plus'); }, 2000);
    } catch (e) {
      toast('Fejl: ' + e.message);
    }
    btn.disabled = false;
  });
  return li;
}

function openAddSheet(container) {
  const fields = productFields();
  const save = el('<button class="btn btn-primary btn-full" type="button">Gem basisvare</button>');
  const frag = el('<div></div>');
  frag.append(fields.el, save);
  openSheet('Ny basisvare', frag);

  save.addEventListener('click', () => {
    const data = fields.read();
    if (!data) return;
    withBusy(save, 'Gemmer…', async () => {
      try {
        await api.add(data);
        items = await api.list();
        closeSheet();
        renderList(container);
        toast(`${data.name} tilføjet`);
      } catch (e) { toast('Fejl: ' + e.message); }
    });
  });
}
