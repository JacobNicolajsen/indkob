import { mealplan, recipes as recipesApi, notes as notesApi, ics as icsApi, ai } from '../api.js';
import { openSheet, closeSheet, toast, setTopActions, printHtml, esc, recipeIcon } from '../app.js';

function autoResizeTextarea(el) {
  el.style.height = 'auto';
  el.style.height = el.scrollHeight + 'px';
}

// Brug altid lokal tid — toISOString() giver UTC og forskydes en dag i CEST
function localDateStr(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

const EXTRA_MEAL_TYPES = [
  { key: 'breakfast', label: 'Morgenmad' },
  { key: 'lunch',     label: 'Frokost' },
];
const DINNER = { key: 'dinner', label: 'Aftensmad' };

// Uge starter søndag (JS getDay() = 0)
const DAY_NAMES = ['Søndag', 'Mandag', 'Tirsdag', 'Onsdag', 'Torsdag', 'Fredag', 'Lørdag'];

function getSunday(offset = 0) {
  const d = new Date();
  d.setDate(d.getDate() - d.getDay() + offset * 7); // gå tilbage til søndag
  d.setHours(0, 0, 0, 0);
  return d;
}

function dateStr(d) { return localDateStr(d); }

function formatDate(d) {
  return d.toLocaleDateString('da-DK', { day: 'numeric', month: 'short' });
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

export async function renderMealplan(container) {
  container.innerHTML = '<div style="padding:32px;text-align:center;color:var(--ink-muted);font-family:var(--serif);font-style:italic;font-size:1.1rem">Henter madplan…</div>';

  setTopActions(`
    <button class="top-action" id="btn-mp-suggest" title="Foreslå aftensmad">✨</button>
    <button class="top-action" id="btn-mp-print" title="Print madplan">🖨️</button>
  `);

  const sunday   = getSunday(weekOffset);
  const saturday = new Date(sunday);
  saturday.setDate(sunday.getDate() + 6);

  let entries = [];
  try {
    entries = await mealplan.list(dateStr(sunday), dateStr(saturday));
  } catch (e) {
    container.innerHTML = `<div class="card" style="color:#9B2E1A">${esc(e.message)}</div>`;
    return;
  }

  const lookup = {};
  for (const e of entries) lookup[`${e.date}|${e.meal_type}`] = e;

  const expandedDays = getExpanded();

  // Auto-udvidelse: hvis en dag allerede har morgenmad/frokost, vis dem
  for (let i = 0; i < 7; i++) {
    const d = new Date(sunday);
    d.setDate(sunday.getDate() + i);
    const ds = dateStr(d);
    if (lookup[`${ds}|breakfast`] || lookup[`${ds}|lunch`]) {
      expandedDays.add(ds);
    }
  }

  container.innerHTML = '';

  // ---- Uge-navigation ----
  const mondayOfWeek = new Date(sunday); mondayOfWeek.setDate(sunday.getDate() + 1);
  const weekNo = getWeekNumber(mondayOfWeek);
  const nav = document.createElement('div');
  nav.className = 'week-nav';
  nav.innerHTML = `
    <button class="week-nav-btn" id="btn-prev">‹</button>
    <div class="week-label">
      ${formatDate(sunday)} – ${formatDate(saturday)}
      <span class="week-num">Uge ${weekNo}</span>
    </div>
    <button class="week-nav-btn" id="btn-next">›</button>
  `;
  container.appendChild(nav);

  const today = dateStr(new Date());

  // ---- Render dag-kort ----
  for (let i = 0; i < 7; i++) {
    const d = new Date(sunday);
    d.setDate(sunday.getDate() + i);
    const ds = dateStr(d);
    const isToday = ds === today;
    const isExpanded = expandedDays.has(ds);

    const card = buildDayCard(ds, i, d, isToday, isExpanded, lookup, expandedDays, container);
    card.style.animationDelay = `${i * 40}ms`;
    container.appendChild(card);
  }

  const spacer = document.createElement('div');
  spacer.style.height = '28px';
  container.appendChild(spacer);

  nav.querySelector('#btn-prev').addEventListener('click', () => { weekOffset--; renderMealplan(container); });
  nav.querySelector('#btn-next').addEventListener('click', () => { weekOffset++; renderMealplan(container); });

  document.getElementById('btn-mp-print')?.addEventListener('click', () => {
    openMealplanPrintSheet(sunday, saturday);
  });

  document.getElementById('btn-mp-suggest')?.addEventListener('click', () => {
    openSuggestSheet(sunday, lookup, container);
  });
}

// ── AI-forslag til aftensmad for ugens tomme slots ────────────────
async function openSuggestSheet(sunday, lookup, container) {
  // Find dage i ugen uden aftensmad
  const emptyDates = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(sunday);
    d.setDate(sunday.getDate() + i);
    const ds = dateStr(d);
    if (!lookup[`${ds}|dinner`]) emptyDates.push(ds);
  }

  if (emptyDates.length === 0) {
    toast('Alle aftensmad-slots i ugen er allerede udfyldt');
    return;
  }

  const frag = document.createElement('div');
  frag.innerHTML = `
    <p style="font-size:0.88rem;color:var(--ink-muted);margin-bottom:14px;line-height:1.5">
      Claude foreslår aftensmad til ugens ${emptyDates.length} tomme dag${emptyDates.length === 1 ? '' : 'e'}
      ud fra jeres opskrifter og hvad I har fået for nylig.
    </p>
    <div id="sug-body">
      <div class="ai-loading" style="padding:12px 0">
        <span class="ai-spinner"></span>
        <span>Claude tænker over ugen…</span>
      </div>
    </div>`;

  openSheet('✨ Forslag til aftensmad', frag);

  let suggestions, recipeById;
  try {
    const [result, allRecipes] = await Promise.all([ai.suggestWeek(emptyDates), recipesApi.list()]);
    recipeById  = Object.fromEntries(allRecipes.map(r => [r.id, r]));
    // Kun forslag vi kan slå op — og giv hvert forslag sit eget portionsantal
    suggestions = (result.suggestions || [])
      .filter(s => recipeById[s.recipe_id])
      .map(s => ({ ...s, servings: recipeById[s.recipe_id].servings || 4 }));
  } catch (e) {
    frag.querySelector('#sug-body').innerHTML =
      `<div class="ai-error" style="padding:8px 0">⚠️ ${esc(e.message)}</div>`;
    return;
  }

  const body = frag.querySelector('#sug-body');
  const DAY  = ['Søndag','Mandag','Tirsdag','Onsdag','Torsdag','Fredag','Lørdag'];

  const dayLabel = (ds) => {
    const d = new Date(ds + 'T00:00:00');
    return `${DAY[d.getDay()]} ${d.toLocaleDateString('da-DK', { day:'numeric', month:'numeric' })}`;
  };

  // Flyt et forslag til en ny dag — bytter plads hvis dagen er optaget
  const moveTo = (s, newDate) => {
    const occupant = suggestions.find(x => x !== s && x.date === newDate);
    if (occupant) occupant.date = s.date;
    s.date = newDate;
    suggestions.sort((a, b) => a.date.localeCompare(b.date));
  };

  const renderSuggestions = () => {
    body.innerHTML = '';

    if (suggestions.length === 0) {
      body.innerHTML = `
        <p style="text-align:center;color:var(--ink-muted);font-style:italic;padding:18px 0 14px">
          Ingen forslag tilbage — ugen forbliver tom.
        </p>`;
      const closeBtn = document.createElement('button');
      closeBtn.className = 'btn btn-full';
      closeBtn.textContent = 'Luk';
      closeBtn.addEventListener('click', () => closeSheet());
      body.appendChild(closeBtn);
      const sp = document.createElement('div');
      sp.style.height = '12px';
      body.appendChild(sp);
      return;
    }

    const wrap = document.createElement('div');
    wrap.style.cssText = 'background:var(--bg);border-radius:12px;overflow:hidden;margin-bottom:14px';

    for (const s of suggestions) {
      const r   = recipeById[s.recipe_id];
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;align-items:center;gap:10px;padding:10px 12px;border-bottom:1px solid var(--border)';
      row.innerHTML = `
        <span style="font-size:1.4rem;width:30px;display:inline-flex;justify-content:center;align-items:center">${recipeIcon(r.image, 30)}</span>
        <div style="flex:1;min-width:0">
          <select class="sug-day" title="Flyt til anden dag"
                  style="font-size:0.72rem;font-weight:700;color:var(--ink-muted);text-transform:uppercase;letter-spacing:.04em;background:none;border:none;padding:0;margin:0 0 1px -2px;cursor:pointer;font-family:inherit;max-width:100%">
            ${emptyDates.map(ds =>
              `<option value="${ds}"${ds === s.date ? ' selected' : ''}>${esc(dayLabel(ds))}</option>`
            ).join('')}
          </select>
          <div style="font-family:var(--serif);font-weight:600;font-size:0.97rem">${esc(r.name)}</div>
          ${s.reason ? `<div style="font-size:0.78rem;color:var(--ink-muted);font-style:italic">${esc(s.reason)}</div>` : ''}
        </div>
        <div class="servings-stepper" title="Antal portioner">
          <button class="step-btn sug-minus" aria-label="Færre portioner">−</button>
          <span class="step-count">${s.servings}</span>
          <button class="step-btn sug-plus" aria-label="Flere portioner">+</button>
        </div>
        <button class="sug-remove" style="background:none;border:none;color:var(--ink-muted);font-size:1.05rem;cursor:pointer;padding:4px" title="Lad dagen stå tom">✕</button>`;

      row.querySelector('.sug-day').addEventListener('change', (e) => {
        moveTo(s, e.target.value);
        renderSuggestions();
      });

      const countEl = row.querySelector('.step-count');
      row.querySelector('.sug-minus').addEventListener('click', () => {
        if (s.servings > 1) { s.servings--; countEl.textContent = s.servings; }
      });
      row.querySelector('.sug-plus').addEventListener('click', () => {
        s.servings++; countEl.textContent = s.servings;
      });

      row.querySelector('.sug-remove').addEventListener('click', () => {
        suggestions = suggestions.filter(x => x !== s);
        renderSuggestions();
      });
      wrap.appendChild(row);
    }
    if (wrap.lastChild) wrap.lastChild.style.borderBottom = 'none';
    body.appendChild(wrap);

    const applyBtn = document.createElement('button');
    applyBtn.className = 'btn btn-primary btn-full';
    applyBtn.textContent = `Sæt ${suggestions.length} ret${suggestions.length === 1 ? '' : 'ter'} på madplanen`;
    applyBtn.addEventListener('click', async () => {
      applyBtn.disabled = true;
      applyBtn.textContent = 'Gemmer…';
      try {
        for (const s of suggestions) {
          await mealplan.set(s.date, 'dinner', s.recipe_id, s.servings);
        }
        closeSheet();
        toast('Madplanen er opdateret — indkøbslisten følger med');
        renderMealplan(container);
      } catch (e) {
        toast('Fejl: ' + e.message);
        applyBtn.disabled = false;
      }
    });
    body.appendChild(applyBtn);

    const spacer = document.createElement('div');
    spacer.style.height = '12px';
    body.appendChild(spacer);
  };

  suggestions.sort((a, b) => a.date.localeCompare(b.date));
  renderSuggestions();
}

function buildDayCard(ds, dayIndex, dateObj, isToday, isExpanded, lookup, expandedDays, container) {
  const card = document.createElement('div');
  card.className = 'day-card';

  // ---- Dag-header med + knap ----
  const header = document.createElement('div');
  header.className = `day-header${isToday ? ' is-today' : ''}`;
  header.innerHTML = `
    <span class="day-name">${DAY_NAMES[dayIndex]}</span>
    <span class="date-chip">${isToday ? 'I dag · ' : ''}${formatDate(dateObj)}</span>
    <button class="day-expand-btn${isExpanded ? ' open' : ''}" title="Morgenmad & frokost">+</button>
  `;
  card.appendChild(header);

  // ---- Morgenmad + frokost (kollapsible) ----
  const extraWrap = document.createElement('div');
  extraWrap.className = `extra-meals-wrap${isExpanded ? ' open' : ''}`;

  for (const mt of EXTRA_MEAL_TYPES) {
    extraWrap.appendChild(buildMealSlot(ds, mt, lookup[`${ds}|${mt.key}`], expandedDays, container));
  }
  card.appendChild(extraWrap);

  // ---- Aftensmad (altid synlig) ----
  card.appendChild(buildMealSlot(ds, DINNER, lookup[`${ds}|${DINNER.key}`], expandedDays, container));

  // ---- Notelinje + ICS events ----
  const noteWrap = document.createElement('div');
  noteWrap.className = 'day-note-wrap';
  noteWrap.innerHTML = `
    <div class="day-note-row">
      <div class="day-cal-events" id="cal-${ds}"></div>
      <textarea class="day-note-input" id="note-${ds}" placeholder="Note til dagen…" rows="1"></textarea>
    </div>`;
  card.appendChild(noteWrap);

  // Hent note og kalender-events asynkront (ikke-blokerende)
  const noteEl = noteWrap.querySelector(`#note-${ds}`);
  const calEl  = noteWrap.querySelector(`#cal-${ds}`);

  notesApi.get(ds).then(r => {
    noteEl.value = r.note || '';
    autoResizeTextarea(noteEl);
  }).catch(() => {});

  icsApi.events(ds).then(r => {
    if (r.events?.length) {
      calEl.innerHTML = r.events.map(e =>
        `<span class="day-cal-event">${esc(e.time ? e.time + ' ' : '')}${esc(e.summary)}</span>`
      ).join('');
    }
  }).catch(() => {});

  // Auto-gem note ved ændring (debounced)
  let noteTimeout;
  noteEl.addEventListener('input', () => {
    autoResizeTextarea(noteEl);
    clearTimeout(noteTimeout);
    noteTimeout = setTimeout(() => {
      notesApi.save(ds, noteEl.value).catch(() => {});
    }, 800);
  });

  // ---- Toggle via + knap i headeren ----
  header.querySelector('.day-expand-btn').addEventListener('click', (e) => {
    e.stopPropagation();
    const opening = !extraWrap.classList.contains('open');
    extraWrap.classList.toggle('open', opening);
    e.currentTarget.classList.toggle('open', opening);
    if (opening) expandedDays.add(ds);
    else         expandedDays.delete(ds);
    saveExpanded(expandedDays);
  });
  return card;
}

function buildMealSlot(ds, mt, entry, expandedDays, container) {
  const slot = document.createElement('div');
  slot.className = 'meal-slot';
  slot.dataset.date = ds;
  slot.dataset.meal = mt.key;
  slot.innerHTML = `
    <span class="meal-type-label">${mt.label}</span>
    <span class="meal-recipe ${entry ? '' : 'empty'}">${entry ? esc(entry.recipe_name) : 'Tilføj ret…'}</span>
    ${entry ? `
      <div class="servings-stepper" title="Antal portioner">
        <button class="step-btn step-minus" aria-label="Færre portioner">−</button>
        <span class="step-count">${entry.servings}</span>
        <button class="step-btn step-plus" aria-label="Flere portioner">+</button>
      </div>
      <button class="meal-remove" data-id="${entry.id}" title="Fjern ret">✕</button>
    ` : ''}
  `;

  if (entry) {
    const stepper  = slot.querySelector('.servings-stepper');
    const countEl  = stepper.querySelector('.step-count');
    let servings   = entry.servings || 4;

    // Stop propagation så klik på stepper ikke åbner opskriftsvælger
    stepper.addEventListener('click', e => e.stopPropagation());

    const applyServings = async (newVal) => {
      countEl.textContent = `${newVal} pers.`;
      try {
        await mealplan.set(ds, mt.key, entry.recipe_id, newVal);
      } catch {
        toast('Kunne ikke opdatere portioner');
        countEl.textContent = `${servings} pers.`;
        return;
      }
      servings = newVal;
    };

    stepper.querySelector('.step-minus').addEventListener('click', () => {
      if (servings > 1) applyServings(servings - 1);
    });
    stepper.querySelector('.step-plus').addEventListener('click', () => {
      applyServings(servings + 1);
    });

    enableSlotDrag(slot, entry, container);
  }

  slot.addEventListener('click', async (e) => {
    if (slot.dataset.dragged) { delete slot.dataset.dragged; return; }
    if (e.target.classList.contains('meal-remove')) {
      await mealplan.remove(e.target.dataset.id);
      renderMealplan(container);
      return;
    }
    openRecipePicker(ds, mt.key, entry?.id, () => renderMealplan(container));
  });

  return slot;
}

// ── Drag & drop af retter mellem dage/måltider ───────────────────
// Touch: hold fingeren ~0,35 s på retten, træk. Mus: træk direkte.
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
    slot.classList.add('meal-slot--dragging');
    ghost = document.createElement('div');
    ghost.className = 'meal-drag-ghost';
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
    const el = document.elementFromPoint(x, y)?.closest('.meal-slot[data-date]');
    ghost.style.visibility = '';
    const next = el && el !== slot ? el : null;
    if (next !== target) {
      target?.classList.remove('meal-slot--drop');
      target = next;
      target?.classList.add('meal-slot--drop');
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
    slot.classList.remove('meal-slot--dragging');
    target?.classList.remove('meal-slot--drop');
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
    const scrollPos = scroller.scrollTop;
    await renderMealplan(container);
    scroller.scrollTop = scrollPos;
  };

  const onCancel = (e) => {
    if (e.pointerId !== pointerId) return;
    dragging = false;
    cleanup();
  };

  slot.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || pointerId !== null) return;
    if (e.target.closest('.servings-stepper, .meal-remove')) return;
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

async function openRecipePicker(date, mealType, currentId, onDone) {
  let allRecipes = [];
  try { allRecipes = await recipesApi.list(); } catch { allRecipes = []; }

  const frag = document.createElement('div');

  if (allRecipes.length === 0) {
    frag.innerHTML = `
      <div style="text-align:center;padding:28px 20px;color:var(--ink-muted)">
        <div style="font-size:2.5rem;margin-bottom:12px">📖</div>
        <div style="font-family:var(--serif);font-size:1.05rem;font-weight:600;margin-bottom:6px">Ingen opskrifter endnu</div>
        <div style="font-size:0.85rem">Gå til Opskrifter og tilføj din første</div>
      </div>`;
  } else {
    const searchWrap = document.createElement('div');
    searchWrap.className = 'sheet-search';
    searchWrap.innerHTML = `
      <div class="search-bar" style="margin:0 0 10px">
        <span class="search-icon">🔍</span>
        <input type="text" placeholder="Søg opskrift…" id="picker-search">
      </div>`;
    frag.appendChild(searchWrap);

    // Mest brugte retter som hurtigvalg-chips
    let stats = [];
    try { stats = await recipesApi.stats(); } catch { /* chips udelades */ }
    const byId = Object.fromEntries(allRecipes.map(r => [r.id, r]));
    const top  = stats
      .filter(s => byId[s.recipe_id])
      .sort((a, b) => b.times - a.times)
      .slice(0, 5);

    if (top.length > 0) {
      const chips = document.createElement('div');
      chips.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px';
      for (const s of top) {
        const r = byId[s.recipe_id];
        const chip = document.createElement('button');
        chip.style.cssText = 'display:inline-flex;align-items:center;gap:5px;background:var(--bg);border:1px solid var(--border);border-radius:16px;padding:5px 11px;font-size:0.82rem;cursor:pointer;color:var(--ink)';
        chip.innerHTML = `${recipeIcon(r.image, 20)} <span style="max-width:130px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(r.name)}</span>`;
        chip.title = `Brugt ${s.times} gange`;
        chip.addEventListener('click', async () => {
          await mealplan.set(date, mealType, r.id, r.servings);
          closeSheet();
          onDone();
        });
        chips.appendChild(chip);
      }
      frag.appendChild(chips);
    }

    const list = document.createElement('div');
    list.style.paddingBottom = '8px';
    const chipsEl = top.length > 0 ? frag.lastElementChild : null;

    const renderList = (filter = '') => {
      list.innerHTML = '';
      if (chipsEl) chipsEl.style.display = filter ? 'none' : 'flex';
      const filtered = allRecipes.filter(r =>
        r.name.toLowerCase().includes(filter.toLowerCase())
      );
      for (const r of filtered) {
        const row = document.createElement('div');
        row.className = 'list-item';
        row.innerHTML = `
          <span style="font-size:1.5rem;width:32px;display:inline-flex;justify-content:center;align-items:center">${recipeIcon(r.image, 32)}</span>
          <div style="flex:1">
            <div style="font-family:var(--serif);font-size:1rem;font-weight:600">${esc(r.name)}</div>
            <div style="font-size:0.75rem;color:var(--ink-muted)">${esc(r.category || '')}${r.category ? ' · ' : ''}${esc(r.servings)} pers.</div>
          </div>
          ${r.id == currentId ? '<span style="color:var(--sage);font-size:1.1rem">✓</span>' : ''}
        `;
        row.addEventListener('click', async () => {
          await mealplan.set(date, mealType, r.id, r.servings);
          closeSheet();
          onDone();
        });
        list.appendChild(row);
      }
      if (filtered.length === 0) {
        list.innerHTML = '<p style="text-align:center;color:var(--ink-muted);padding:16px;font-style:italic">Ingen resultater</p>';
      }
    };

    renderList();
    frag.appendChild(list);
    searchWrap.querySelector('#picker-search').addEventListener('input', e => renderList(e.target.value));
  }

  const labels = { breakfast: 'Morgenmad', lunch: 'Frokost', dinner: 'Aftensmad' };
  openSheet(`Vælg ${labels[mealType]}`, frag);
  if (allRecipes.length > 0) {
    document.querySelector('#modal-root .overlay').classList.add('overlay--top');
    document.querySelector('#modal-root .sheet').classList.add('sheet--top');
  }
}

// ── Print madplan ────────────────────────────────────────────────
function openMealplanPrintSheet(monday, sunday) {
  const frag = document.createElement('div');
  frag.innerHTML = `
    <p style="font-size:0.88rem;color:var(--ink-muted);margin-bottom:18px;line-height:1.5">
      Vælg periode og tryk print. Siden åbner i et nyt vindue.
    </p>
    <div style="display:flex;gap:10px;margin-bottom:18px">
      <div class="form-group" style="flex:1">
        <label class="form-label">Fra</label>
        <input class="form-input" id="pr-from" type="date" value="${dateStr(monday)}">
      </div>
      <div class="form-group" style="flex:1">
        <label class="form-label">Til</label>
        <input class="form-input" id="pr-to" type="date" value="${dateStr(sunday)}">
      </div>
    </div>
    <button class="btn btn-primary btn-full" id="btn-do-print">🖨️ Åbn og print</button>
    <div style="height:12px"></div>
  `;

  openSheet('Print madplan', frag);

  frag.querySelector('#btn-do-print').addEventListener('click', async () => {
    const from = frag.querySelector('#pr-from').value;
    const to   = frag.querySelector('#pr-to').value;
    if (!from || !to || from > to) { toast('Vælg gyldige datoer'); return; }

    const btn = frag.querySelector('#btn-do-print');
    btn.disabled = true;
    btn.textContent = 'Henter…';

    try {
      const entries = await mealplan.list(from, to);
      await execMealplanPrint(from, to, entries);
      closeSheet();
    } catch (e) {
      toast('Fejl: ' + e.message);
      btn.disabled = false;
      btn.innerHTML = '🖨️ Åbn og print';
    }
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

  const DAY_FULL   = ['Søndag','Mandag','Tirsdag','Onsdag','Torsdag','Fredag','Lørdag'];
  const MEAL_LABEL = { breakfast:'Morgenmad', lunch:'Frokost', dinner:'Aftensmad' };
  const MEAL_ORDER = ['breakfast','lunch','dinner'];

  const daysHtml = days.map(ds => {
    const d       = new Date(ds + 'T00:00:00');
    const dayName = DAY_FULL[d.getDay()];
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
.dl{font-weight:400;color:#888;text-transform:none;letter-spacing:0;font-size:.88rem}
.meal-row{display:flex;align-items:center;padding:9px 14px;border-top:1px solid #f0f0f0;gap:12px}
.mt{font-size:.68rem;font-weight:700;color:#999;text-transform:uppercase;letter-spacing:.05em;width:80px;flex-shrink:0}
.mn{flex:1;font-size:.93rem}
.ms{font-size:.8rem;color:#999;flex-shrink:0}
.empty{padding:9px 14px;color:#bbb;font-size:.85rem;font-style:italic;border-top:1px solid #f0f0f0}
.day-extra{padding:7px 14px;border-top:1px solid #f0f0f0;background:#fafafa}
.cal-row{display:flex;flex-wrap:wrap;gap:4px;margin-bottom:4px}
.cal-chip{font-size:.74rem;background:#FDF3DC;color:#555;border-radius:4px;padding:2px 7px;font-weight:500}
.note-row{font-size:.82rem;color:#555;font-style:italic;line-height:1.4}
.foot{margin-top:20px;font-size:.72rem;color:#bbb}
</style>
<div class="pr-wrap">
<h1>📅 Madplan</h1>
<p class="sub">${fromLbl} – ${toLbl}</p>
${daysHtml}
<p class="foot">Udskrevet ${new Date().toLocaleDateString('da-DK')}</p>
</div>`;

  printHtml(html);
}

