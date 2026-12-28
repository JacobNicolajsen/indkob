import { mealplan, recipes as recipesApi, notes as notesApi, ics as icsApi, ai } from '../api.js';
import {
  el, esc, icon, recipeImage, openSheet, closeSheet, toast, setTopActions, printHtml,
  loadingHtml, emptyHtml, errorHtml, searchField, stepperHtml, wireStepper, withBusy, fieldError,
} from '../ui.js';
import { mealplanPdf } from '../pdf.js';

const MEAL_LABEL = { breakfast: 'Morgenmad', lunch: 'Frokost', dinner: 'Aftensmad' };
const EXTRA_MEALS = ['breakfast', 'lunch'];

// Uge starter søndag (JS getDay() = 0)
const DAY_NAMES = ['Søndag', 'Mandag', 'Tirsdag', 'Onsdag', 'Torsdag', 'Fredag', 'Lørdag'];

// Brug altid lokal tid — toISOString() giver UTC og forskydes en dag i CEST
function localDateStr(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseDate(ds) { return new Date(ds + 'T00:00:00'); }

/** De 7 datoer (søndag–lørdag) i ugen med det givne offset */
function weekDates(offset = 0) {
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - d.getDay() + offset * 7 + i);
    return localDateStr(d);
  });
}

function formatDate(ds) {
  return parseDate(ds).toLocaleDateString('da-DK', { day: 'numeric', month: 'short' });
}

function dayLabel(ds) {
  const d = parseDate(ds);
  return `${DAY_NAMES[d.getDay()]} ${d.toLocaleDateString('da-DK', { day: 'numeric', month: 'numeric' })}`;
}

function getWeekNumber(d) {
  const date = new Date(d);
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() + 3 - ((date.getDay() + 6) % 7));
  const week1 = new Date(date.getFullYear(), 0, 4);
  return 1 + Math.round(((date.getTime() - week1.getTime()) / 86400000 - 3 + ((week1.getDay() + 6) % 7)) / 7);
}

let weekOffset = 0;

// Dage der har morgenmad/frokost udvidet (persisteres i sessionStorage)
const STORAGE_KEY = 'expanded_days';
function getExpanded() {
  try { return new Set(JSON.parse(sessionStorage.getItem(STORAGE_KEY) || '[]')); }
  catch { return new Set(); }
}
function saveExpanded(set) {
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify([...set]));
}

let renderSeq = 0; // kun den nyeste visning må tegne — svar kan komme i forkert rækkefølge

export async function renderMealplan(container) {
  if (!container.isConnected) return; // siden er forladt imens
  const seq = ++renderSeq;
  const week = weekDates(weekOffset);
  setTopActions([
    { icon: 'printer', label: 'Print madplan', onClick: () => openMealplanPrintSheet(week[0], week[6]) },
  ]);

  // Ved genindlæsning bliver den gamle uge stående, til den nye er klar (ingen blink/hop)
  if (!container.childElementCount) container.innerHTML = loadingHtml('Henter madplan…', 7);

  let entries;
  try {
    entries = await mealplan.list(week[0], week[6]);
  } catch (e) {
    if (seq !== renderSeq) return;
    container.innerHTML = errorHtml(e.message);
    return;
  }

  if (seq !== renderSeq) return;

  const lookup = {};
  for (const e of entries) lookup[`${e.date}|${e.meal_type}`] = e;

  const ctx = { week, lookup, expanded: getExpanded(), refresh: () => renderMealplan(container), container };
  const today = localDateStr(new Date());

  // ---- Uge-navigation ----
  const nav = el(`
    <div class="week-nav">
      <button class="icon-btn" type="button" data-key="prev" aria-label="Forrige uge">${icon('left')}</button>
      <div class="week-label" aria-live="polite">
        <h2>Uge ${getWeekNumber(parseDate(week[1]))}</h2>
        <p>${formatDate(week[0])} – ${formatDate(week[6])}</p>
      </div>
      ${weekOffset !== 0 ? '<button class="btn btn-secondary week-today" type="button" data-key="today">I dag</button>' : ''}
      <button class="icon-btn" type="button" data-key="next" aria-label="Næste uge">${icon('right')}</button>
    </div>`);
  const go = offset => { weekOffset = offset; ctx.refresh(); };
  nav.querySelector('[data-key="prev"]').addEventListener('click', () => go(weekOffset - 1));
  nav.querySelector('[data-key="next"]').addEventListener('click', () => go(weekOffset + 1));
  nav.querySelector('[data-key="today"]')?.addEventListener('click', () => go(0));

  const content = [nav];

  // ---- Forslag til de kommende dage uden aftensmad ----
  const emptyDates = week.filter(ds => ds >= today && !lookup[`${ds}|dinner`]);
  if (emptyDates.length) {
    const suggest = el(`
      <button class="btn btn-secondary week-suggest" type="button" data-key="suggest">
        ${icon('sparkles')}Foreslå aftensmad til ${emptyDates.length} ${emptyDates.length === 1 ? 'dag' : 'dage'}
      </button>`);
    suggest.addEventListener('click', () => openSuggestSheet(emptyDates, ctx));
    content.push(suggest);
  }

  const days = el('<div class="days"></div>');
  days.append(...week.map(ds => buildDay(ds, ds === today, ctx)));
  content.push(days);

  // Bevar tastaturfokus hen over genindlæsningen
  const focusKey = container.contains(document.activeElement) ? document.activeElement.dataset.key : null;
  container.replaceChildren(...content);
  if (focusKey) container.querySelector(`[data-key="${focusKey}"]`)?.focus({ preventScroll: true });
  days.querySelectorAll('.day-note').forEach(autoResize);
}

function autoResize(textarea) {
  textarea.style.height = 'auto';
  textarea.style.height = textarea.scrollHeight + 'px';
}

function buildDay(ds, isToday, ctx) {
  const d = parseDate(ds);
  const name = DAY_NAMES[d.getDay()];
  const hasExtra = EXTRA_MEALS.some(m => ctx.lookup[`${ds}|${m}`]);
  let open = hasExtra || ctx.expanded.has(ds);

  const day = el(`
    <section class="day${isToday ? ' day--today' : ''}" aria-label="${esc(dayLabel(ds))}${isToday ? ', i dag' : ''}">
      <div class="day-date" aria-hidden="true">
        <span class="day-weekday">${name.slice(0, 3)}</span>
        <span class="day-num">${d.getDate()}</span>
        ${isToday ? '<span class="day-tag">I dag</span>' : ''}
      </div>
      <div>
        <div class="day-events"></div>
        <div id="extra-${ds}" ${open ? '' : 'hidden'}></div>
        <div class="day-foot">
          <textarea class="day-note" rows="1" placeholder="Note til dagen" aria-label="Note til ${name.toLowerCase()}"></textarea>
          <button class="icon-btn day-extra-btn" type="button" aria-expanded="${open}" aria-controls="extra-${ds}"
            aria-label="Morgenmad og frokost, ${name.toLowerCase()}" title="Morgenmad og frokost">${icon('coffee')}</button>
        </div>
      </div>
    </section>`);

  const extra = day.querySelector(`#extra-${ds}`);
  extra.append(...EXTRA_MEALS.map(m => buildMeal(ds, m, ctx)));
  extra.after(buildMeal(ds, 'dinner', ctx));

  day.querySelector('.day-extra-btn').addEventListener('click', e => {
    open = !open;
    extra.hidden = !open;
    e.currentTarget.setAttribute('aria-expanded', open);
    if (open) ctx.expanded.add(ds); else ctx.expanded.delete(ds);
    saveExpanded(ctx.expanded);
  });

  // Note og kalender hentes uden at blokere visningen
  const note = day.querySelector('.day-note');
  let timer, touched = false;
  notesApi.get(ds).then(r => {
    if (touched) return;
    note.value = r.note || '';
    autoResize(note);
  }).catch(() => {});

  icsApi.events(ds).then(r => {
    day.querySelector('.day-events').innerHTML = (r.events || []).map(e =>
      `<span class="day-event">${esc(e.time ? e.time + ' ' : '')}${esc(e.summary)}</span>`).join('');
  }).catch(() => {});

  // Auto-gem: kort efter sidste tastetryk, og straks når feltet forlades
  const save = () => {
    clearTimeout(timer);
    notesApi.save(ds, note.value).catch(() => toast('Noten kunne ikke gemmes'));
  };
  note.addEventListener('input', () => {
    touched = true;
    autoResize(note);
    clearTimeout(timer);
    timer = setTimeout(save, 800);
  });
  note.addEventListener('change', save);

  return day;
}

function buildMeal(ds, meal, ctx) {
  const entry = ctx.lookup[`${ds}|${meal}`];
  const label = MEAL_LABEL[meal];
  const btn = el(entry ? `
    <button class="meal" type="button">
      ${recipeImage(entry.image)}
      <span class="meal-text">
        <span class="meal-type">${label}</span>
        <span class="meal-name">${esc(entry.recipe_name)}</span>
      </span>
      <span class="meal-servings">${icon('users', 'sm')}${esc(entry.servings)}<span class="sr-only"> personer</span></span>
    </button>` : `
    <button class="meal meal--empty" type="button">
      <span class="meal-add">${icon('plus')}</span>
      <span class="meal-text"><span class="meal-name">Vælg ${label.toLowerCase()}</span></span>
    </button>`);
  btn.dataset.date = ds;
  btn.dataset.meal = meal;
  btn.dataset.key  = `${ds}-${meal}`;

  if (entry) enableSlotDrag(btn, entry, ctx.container);
  btn.addEventListener('click', () => {
    if (btn.dataset.dragged) { delete btn.dataset.dragged; return; }
    openMealSheet(ds, meal, entry, ctx);
  });
  return btn;
}

// ── Måltid: den valgte ret (portioner, flyt, fjern) + vælg ret ────
async function openMealSheet(ds, meal, entry, ctx) {
  const [allRecipes, stats] = await Promise.all([
    recipesApi.list().catch(e => { toast(e.message); return null; }),
    recipesApi.stats().catch(() => []),
  ]);
  if (!allRecipes) return;

  const frag = el('<div></div>');
  const now  = el('<div></div>'); // den valgte ret; skjules mens der søges
  frag.appendChild(now);
  if (entry) now.appendChild(currentMeal(ds, meal, entry, ctx));

  if (allRecipes.length === 0) {
    frag.insertAdjacentHTML('beforeend', emptyHtml('book', 'Ingen opskrifter endnu', 'Gå til Opskrifter og tilføj din første.'));
    openSheet(`${MEAL_LABEL[meal]}, ${dayLabel(ds).toLowerCase()}`, frag);
    return;
  }

  const choose = async r => {
    try {
      await mealplan.set(ds, meal, r.id, r.servings);
    } catch (e) { toast('Kunne ikke gemme: ' + e.message); return; }
    closeSheet();
    ctx.refresh();
  };

  if (entry) now.insertAdjacentHTML('beforeend', '<h3>Skift til en anden ret</h3>');

  const searchWrap = el('<div class="sheet-search"></div>');
  const search = searchField('picker-search', 'Søg opskrift');
  searchWrap.appendChild(search);
  frag.appendChild(searchWrap);

  // Mest brugte retter som hurtigvalg
  const byId = Object.fromEntries(allRecipes.map(r => [r.id, r]));
  const top = stats.filter(s => byId[s.recipe_id]).sort((a, b) => b.times - a.times).slice(0, 5);
  const chips = el('<div class="chips chips--wrap" role="group" aria-label="Mest brugte retter"></div>');
  chips.append(...top.map(s => {
    const r = byId[s.recipe_id];
    const chip = el(`<button class="chip" type="button" title="Brugt ${s.times} gange">${recipeImage(r.image)}${esc(r.name)}</button>`);
    chip.addEventListener('click', () => choose(r));
    return chip;
  }));
  if (top.length) frag.appendChild(chips);

  const list = el('<ul class="list"></ul>');
  const none = el('<p class="hint" hidden>Ingen opskrifter matcher søgningen.</p>');
  frag.append(list, none);

  const renderList = (filter = '') => {
    const q = filter.trim().toLowerCase();
    const found = allRecipes.filter(r => r.name.toLowerCase().includes(q));
    now.hidden = chips.hidden = !!q; // resultaterne skal stå over tastaturet
    list.hidden  = !found.length;
    none.hidden  = !!found.length;
    list.replaceChildren(...found.map(r => {
      const li = el(`
        <li><button class="list-item" type="button">
          ${recipeImage(r.image)}
          <span class="list-main">${esc(r.name)}
            <span class="list-sub">${esc([r.category, `${r.servings} pers.`].filter(Boolean).join(' · '))}</span>
          </span>
          ${r.id === entry?.recipe_id ? `<span class="is-done">${icon('check')}<span class="sr-only">Valgt</span></span>` : ''}
        </button></li>`);
      li.firstElementChild.addEventListener('click', () => choose(r));
      return li;
    }));
  };
  renderList();
  const input = search.querySelector('input');
  input.addEventListener('input', () => renderList(input.value));
  input.addEventListener('focus', () => searchWrap.scrollIntoView({ block: 'start' }));

  openSheet(`${MEAL_LABEL[meal]}, ${dayLabel(ds).toLowerCase()}`, frag, null, { tall: true });
}

function currentMeal(ds, meal, entry, ctx) {
  const options = ['dinner', 'lunch', 'breakfast'].map(m => `
    <optgroup label="${MEAL_LABEL[m]}">${ctx.week
      .filter(d => d !== ds || m !== meal)
      .map(d => {
        const other = ctx.lookup[`${d}|${m}`];
        return `<option value="${d}|${m}">${esc(dayLabel(d))}${other ? esc(` (byt med ${other.recipe_name})`) : ''}</option>`;
      }).join('')}
    </optgroup>`).join('');

  const box = el(`
    <div class="current-meal">
      <div class="current-meal-head">${recipeImage(entry.image)}<span>${esc(entry.recipe_name)}</span></div>
      <div class="control-row"><span>Portioner</span>${stepperHtml(entry.servings)}</div>
      <div class="control-row">
        <label for="move-to">Flyt til</label>
        <select class="form-select" id="move-to"><option value="">Vælg dag</option>${options}</select>
      </div>
      <button class="btn btn-danger" type="button">${icon('trash')}Fjern fra madplanen</button>
    </div>`);

  // Gem ét kald ad gangen; hurtige tryk samles, så det sidste tal altid vinder
  let wanted = entry.servings, saved = entry.servings, saving = false;
  const saveServings = async () => {
    if (saving) return;
    saving = true;
    try {
      while (saved !== wanted) {
        const n = wanted;
        await mealplan.set(ds, meal, entry.recipe_id, n);
        saved = n;
      }
      ctx.refresh();
    } catch {
      wanted = saved;
      box.querySelector('output').textContent = saved;
      toast('Kunne ikke opdatere portioner');
    }
    saving = false;
  };
  wireStepper(box, entry.servings, n => { wanted = n; saveServings(); });

  box.querySelector('select').addEventListener('change', async e => {
    if (!e.target.value) return;
    const [toDate, toMeal] = e.target.value.split('|');
    try {
      const res = await mealplan.move(ds, meal, toDate, toMeal);
      closeSheet();
      toast(res.swapped ? 'Retterne har byttet plads' : 'Retten er flyttet');
      ctx.refresh();
    } catch (err) { toast('Kunne ikke flytte: ' + err.message); }
  });

  box.querySelector('.btn-danger').addEventListener('click', async () => {
    try {
      await mealplan.remove(entry.id);
      closeSheet();
      toast('Retten er fjernet');
      ctx.refresh();
    } catch (err) { toast('Kunne ikke fjerne: ' + err.message); }
  });
  return box;
}

// ── AI-forslag til aftensmad for ugens tomme dage ─────────────────
async function openSuggestSheet(emptyDates, ctx) {
  const frag = el(`
    <div>
      <p class="hint">Claude foreslår retter ud fra jeres opskrifter og hvad I har fået for nylig.</p>
      <div id="sug-body" style="margin-top:16px">
        <div class="notice" role="status"><span class="spinner"></span><span>Claude tænker over ugen…</span></div>
      </div>
    </div>`);
  openSheet('Forslag til aftensmad', frag);
  const body = frag.querySelector('#sug-body');

  let suggestions, recipeById;
  try {
    const [result, allRecipes] = await Promise.all([ai.suggestWeek(emptyDates), recipesApi.list()]);
    recipeById  = Object.fromEntries(allRecipes.map(r => [r.id, r]));
    // Kun forslag vi kan slå op — og giv hvert forslag sit eget portionsantal
    suggestions = (result.suggestions || [])
      .filter(s => recipeById[s.recipe_id])
      .map(s => ({ ...s, servings: recipeById[s.recipe_id].servings || 4 }));
  } catch (e) {
    body.innerHTML = errorHtml(e.message);
    return;
  }

  // Flyt et forslag til en ny dag — bytter plads hvis dagen er optaget
  const moveTo = (s, newDate) => {
    const occupant = suggestions.find(x => x !== s && x.date === newDate);
    if (occupant) occupant.date = s.date;
    s.date = newDate;
  };

  const render = () => {
    suggestions.sort((a, b) => a.date.localeCompare(b.date));

    if (suggestions.length === 0) {
      body.innerHTML = `<div class="stack"><p>Ingen forslag tilbage. Ugen forbliver, som den er.</p>
        <button class="btn btn-secondary btn-full" type="button">Luk</button></div>`;
      body.querySelector('button').addEventListener('click', () => closeSheet());
      return;
    }

    const rows = suggestions.map(s => {
      const r = recipeById[s.recipe_id];
      const row = el(`
        <div class="suggestion">
          <div class="suggestion-head">
            ${recipeImage(r.image)}
            <div class="list-main">${esc(r.name)}${s.reason ? `<span class="list-sub">${esc(s.reason)}</span>` : ''}</div>
          </div>
          <div class="suggestion-controls">
            <select class="form-select" aria-label="Dag for ${esc(r.name)}">
              ${emptyDates.map(ds => `<option value="${ds}"${ds === s.date ? ' selected' : ''}>${esc(dayLabel(ds))}</option>`).join('')}
            </select>
            ${stepperHtml(s.servings)}
            <button class="icon-btn" type="button" data-remove aria-label="Fravælg ${esc(r.name)}">${icon('x')}</button>
          </div>
        </div>`);
      row.querySelector('select').addEventListener('change', e => { moveTo(s, e.target.value); render(); });
      wireStepper(row, s.servings, n => { s.servings = n; });
      row.querySelector('[data-remove]').addEventListener('click', () => {
        suggestions = suggestions.filter(x => x !== s);
        render();
      });
      return row;
    });

    const apply = el(`<button class="btn btn-primary btn-full" type="button">
      Sæt ${suggestions.length} ${suggestions.length === 1 ? 'ret' : 'retter'} på madplanen</button>`);
    apply.addEventListener('click', () => withBusy(apply, 'Gemmer…', async () => {
      try {
        for (const s of suggestions) await mealplan.set(s.date, 'dinner', s.recipe_id, s.servings);
        closeSheet();
        toast('Madplan og indkøbsliste er opdateret');
      } catch (e) { toast('Fejl: ' + e.message); }
      ctx.refresh();
    }));
    body.replaceChildren(...rows, apply);
  };
  render();
}

// ── Drag & drop af retter mellem dage/måltider ───────────────────
// Touch: hold fingeren ~0,35 s på retten, træk. Mus: træk direkte.
// Samme handling findes uden træk: tryk på retten → "Flyt til".
// Flytning ændrer ikke indkøbslistens mængder — kun hvilken dag varen står under.
function enableSlotDrag(slot, entry, container) {
  const LONG_PRESS_MS = 350;
  const MOVE_TOLERANCE = 8;

  let startX = 0, startY = 0, pressTimer = null, dragging = false, pointerId = null;
  let ghost = null, target = null, scrollRaf = null, lastY = 0;
  const scroller = document.getElementById('view-container') || document.scrollingElement;

  const blockTouchScroll = (e) => { if (dragging) e.preventDefault(); };

  const startDrag = (x, y) => {
    dragging = true;
    navigator.vibrate?.(15);
    slot.classList.add('meal--dragging');
    ghost = document.createElement('div');
    ghost.className = 'meal-ghost';
    ghost.textContent = entry.recipe_name;
    document.body.appendChild(ghost);
    moveGhost(x, y);
    document.addEventListener('touchmove', blockTouchScroll, { passive: false });
    autoScroll();
  };

  const moveGhost = (x, y) => {
    lastY = y;
    ghost.style.transform = `translate(${x}px, ${y}px) translate(-50%, -120%)`;
    ghost.style.visibility = 'hidden';
    const el = document.elementFromPoint(x, y)?.closest('.meal[data-date]');
    ghost.style.visibility = '';
    const next = el && el !== slot ? el : null;
    if (next !== target) {
      target?.classList.remove('meal--drop');
      target = next;
      target?.classList.add('meal--drop');
    }
  };

  // Rul automatisk når man trækker tæt på kanten
  const autoScroll = () => {
    if (!dragging) return;
    const rect = scroller.getBoundingClientRect?.() || { top: 0, bottom: innerHeight };
    const edge = 70;
    if (lastY < rect.top + edge)         scroller.scrollTop -= 12;
    else if (lastY > rect.bottom - edge) scroller.scrollTop += 12;
    scrollRaf = requestAnimationFrame(autoScroll);
  };

  const cleanup = () => {
    clearTimeout(pressTimer);
    pressTimer = null;
    cancelAnimationFrame(scrollRaf);
    document.removeEventListener('touchmove', blockTouchScroll);
    document.removeEventListener('pointermove', onMove);
    document.removeEventListener('pointerup', onUp);
    document.removeEventListener('pointercancel', onCancel);
    slot.classList.remove('meal--dragging');
    target?.classList.remove('meal--drop');
    ghost?.remove();
    ghost = null;
    pointerId = null;
  };

  const onMove = (e) => {
    if (e.pointerId !== pointerId) return;
    if (dragging) { moveGhost(e.clientX, e.clientY); return; }
    const moved = Math.hypot(e.clientX - startX, e.clientY - startY) > MOVE_TOLERANCE;
    if (!moved) return;
    if (e.pointerType === 'mouse') startDrag(e.clientX, e.clientY);
    else cleanup(); // fingeren flyttede sig før long-press → det er en scroll
  };

  const onUp = async (e) => {
    if (e.pointerId !== pointerId) return;
    const wasDragging = dragging;
    const drop = target;
    dragging = false;
    cleanup();
    if (!wasDragging) return;

    slot.dataset.dragged = '1'; // undertryk klikket der følger pointerup
    setTimeout(() => delete slot.dataset.dragged, 400);
    if (!drop) return;

    try {
      const res = await mealplan.move(slot.dataset.date, slot.dataset.meal, drop.dataset.date, drop.dataset.meal);
      toast(res.swapped ? 'Retterne har byttet plads' : 'Retten er flyttet');
    } catch (err) {
      toast('Kunne ikke flytte: ' + err.message);
    }
    renderMealplan(container);
  };

  const onCancel = (e) => {
    if (e.pointerId !== pointerId) return;
    dragging = false;
    cleanup();
  };

  slot.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || pointerId !== null) return;
    pointerId = e.pointerId;
    startX = e.clientX; startY = e.clientY;
    if (e.pointerType !== 'mouse') {
      pressTimer = setTimeout(() => startDrag(startX, startY), LONG_PRESS_MS);
    }
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp);
    document.addEventListener('pointercancel', onCancel);
  });

  // Undgå kontekstmenu/tekstmarkering ved long-press på mobil
  slot.addEventListener('contextmenu', (e) => { if (pressTimer || dragging) e.preventDefault(); });
}

// ── Print madplan ────────────────────────────────────────────────
function openMealplanPrintSheet(first, last) {
  const frag = el(`
    <div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label" for="pr-from">Fra</label>
          <input class="form-input" id="pr-from" type="date" value="${first}">
        </div>
        <div class="form-group">
          <label class="form-label" for="pr-to">Til</label>
          <input class="form-input" id="pr-to" type="date" value="${last}">
        </div>
      </div>
      <button class="btn btn-primary btn-full" type="button">${icon('printer')}Åbn printvisning</button>
    </div>`);
  openSheet('Print madplan', frag);

  const btn = frag.querySelector('.btn');
  btn.addEventListener('click', () => {
    const from = frag.querySelector('#pr-from');
    const to   = frag.querySelector('#pr-to');
    if (!from.value) return fieldError(from, 'Vælg en dato');
    if (!to.value || from.value > to.value) return fieldError(to, 'Skal være efter startdatoen');

    withBusy(btn, 'Henter…', async () => {
      try {
        await execMealplanPrint(from.value, to.value, await mealplan.list(from.value, to.value));
      } catch (e) { toast('Fejl: ' + e.message); }
    });
  });
}

async function execMealplanPrint(from, to, entries) {
  const lookup = {};
  for (const e of entries) {
    if (!lookup[e.date]) lookup[e.date] = {};
    lookup[e.date][e.meal_type] = e;
  }

  const days = [];
  const cur  = new Date(from + 'T00:00:00');
  const end  = new Date(to   + 'T00:00:00');
  while (cur <= end) { days.push(localDateStr(cur)); cur.setDate(cur.getDate() + 1); }

  // Hent noter og kalenderevents for alle dage parallelt
  const [notesResults, icsResults] = await Promise.all([
    Promise.all(days.map(ds => notesApi.get(ds).catch(() => ({ note: '' })))),
    Promise.all(days.map(ds => icsApi.events(ds).catch(() => ({ events: [] })))),
  ]);

  const notesByDate = {};
  const icsByDate   = {};
  days.forEach((ds, i) => {
    notesByDate[ds] = notesResults[i]?.note || '';
    icsByDate[ds]   = icsResults[i]?.events  || [];
  });

  const MEAL_ORDER = ['breakfast','lunch','dinner'];

  const daysHtml = days.map(ds => {
    const d       = new Date(ds + 'T00:00:00');
    const dayName = DAY_NAMES[d.getDay()];
    const dateLbl = d.toLocaleDateString('da-DK', { day:'numeric', month:'long' });
    const dayData = lookup[ds] || {};

    const mealsHtml = MEAL_ORDER.map(mt => {
      const e = dayData[mt];
      if (!e) return '';
      return `<div class="meal-row">
        <span class="mt">${MEAL_LABEL[mt]}</span>
        <span class="mn">${esc(e.recipe_name)}</span>
        <span class="ms">${esc(e.servings)} pers.</span>
      </div>`;
    }).join('');

    const calEvents = icsByDate[ds];
    const calHtml = calEvents.length
      ? `<div class="cal-row">${calEvents.map(ev =>
          `<span class="cal-chip">${esc(ev.time ? ev.time + ' ' : '')}${esc(ev.summary)}</span>`
        ).join('')}</div>`
      : '';

    const note = notesByDate[ds];
    const noteHtml = note
      ? `<div class="note-row">${esc(note).replace(/\n/g, '<br>')}</div>`
      : '';

    const extra = calHtml || noteHtml
      ? `<div class="day-extra">${calHtml}${noteHtml}</div>`
      : '';

    return `<div class="day">
      <div class="dh">${dayName} <span class="dl">${dateLbl}</span></div>
      ${mealsHtml || '<div class="empty">Ingen retter</div>'}
      ${extra}
    </div>`;
  }).join('');

  const fromLbl = new Date(from+'T00:00:00').toLocaleDateString('da-DK',{day:'numeric',month:'long'});
  const toLbl   = new Date(to  +'T00:00:00').toLocaleDateString('da-DK',{day:'numeric',month:'long'});

  const html = `
<style>
*{box-sizing:border-box;margin:0;padding:0}
body,#print-overlay{font-family:-apple-system,Arial,sans-serif;color:#111}
.pr-wrap{max-width:680px;margin:0 auto;padding:28px 36px}
h1{font-size:1.5rem;font-weight:700;margin-bottom:2px}
.sub{font-size:.9rem;color:#777;margin-bottom:24px}
.day{margin-bottom:14px;border:1px solid #ddd;border-radius:8px;overflow:hidden}
.dh{background:#f4f4f4;padding:8px 14px;font-weight:700;font-size:.82rem;text-transform:uppercase;letter-spacing:.05em;display:flex;align-items:center;gap:8px}
.dl{font-weight:400;color:#666;text-transform:none;letter-spacing:0;font-size:.88rem}
.meal-row{display:flex;align-items:center;padding:9px 14px;border-top:1px solid #f0f0f0;gap:12px}
.mt{font-size:.68rem;font-weight:700;color:#666;text-transform:uppercase;letter-spacing:.05em;width:80px;flex-shrink:0}
.mn{flex:1;font-size:.93rem}
.ms{font-size:.8rem;color:#666;flex-shrink:0}
.empty{padding:9px 14px;color:#666;font-size:.85rem;font-style:italic;border-top:1px solid #f0f0f0}
.day-extra{padding:7px 14px;border-top:1px solid #f0f0f0;background:#fafafa}
.cal-row{display:flex;flex-wrap:wrap;gap:4px;margin-bottom:4px}
.cal-chip{font-size:.74rem;background:#FDEFC3;color:#7A3E06;border-radius:4px;padding:2px 7px;font-weight:500}
.note-row{font-size:.82rem;color:#555;font-style:italic;line-height:1.4}
.foot{margin-top:20px;font-size:.72rem;color:#666}
</style>
<div class="pr-wrap">
<h1>Madplan</h1>
<p class="sub">${fromLbl} – ${toLbl}</p>
${daysHtml}
<p class="foot">Udskrevet ${new Date().toLocaleDateString('da-DK')}</p>
</div>`;

  await printHtml(html, 'Madplan.pdf', () => mealplanPdf({
    title: 'Madplan',
    sub: `${fromLbl} – ${toLbl}`,
    days: days.map(ds => {
      const d = new Date(ds + 'T00:00:00');
      return {
        name: DAY_NAMES[d.getDay()],
        date: d.toLocaleDateString('da-DK', { day: 'numeric', month: 'long' }),
        meals: MEAL_ORDER.filter(mt => lookup[ds]?.[mt]).map(mt => {
          const e = lookup[ds][mt];
          return { label: MEAL_LABEL[mt], name: e.recipe_name, servings: `${e.servings} pers.` };
        }),
        events: icsByDate[ds].map(ev => `${ev.time ? ev.time + ' ' : ''}${ev.summary}`),
        note: notesByDate[ds],
      };
    }),
  }));
}

