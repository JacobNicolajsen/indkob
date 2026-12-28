import { shoppinglist as api } from './api.js';

// Indkøbslisten skal virke i butikken uden net: seneste liste gemmes på
// telefonen, og afkrydsninger lægges i kø og sendes, når der er forbindelse.

const SNAPSHOT = 'shoppinglist_snapshot';
const PENDING  = 'shoppinglist_pending';

function read(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}
function write(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* fuldt lager: kør videre uden kopi */ }
}

/** Seneste kendte liste: { items, categoryOrder, savedAt } eller null */
export const loadSnapshot = () => read(SNAPSHOT, null);
export const saveSnapshot = (items, categoryOrder) =>
  write(SNAPSHOT, { items, categoryOrder, savedAt: Date.now() });

/** Lægger afkrydsninger, der endnu ikke er sendt, oven på en liste */
export function applyPending(items) {
  const pending = read(PENDING, {});
  return items.map(i => (i.id in pending ? { ...i, checked: pending[i.id] } : i));
}

export function queueCheck(id, checked) {
  write(PENDING, { ...read(PENDING, {}), [id]: checked });
}

let running = null;

/**
 * Sender køen, én ad gangen, så det sidste tryk altid vinder.
 * Resolver til { offline, failed: [id] } — failed er varer serveren afviste.
 */
export function flushChecks() {
  running ||= run().finally(() => { running = null; });
  return running;
}

async function run() {
  const failed = [];
  for (;;) {
    const [id, checked] = Object.entries(read(PENDING, {}))[0] || [];
    if (id === undefined) return { offline: false, failed };
    try {
      await api.toggleCheck(id, checked);
    } catch (e) {
      if (e.offline) return { offline: true, failed };
      failed.push(Number(id));
    }
    const pending = read(PENDING, {});
    // Er varen trykket på igen imens, sendes det nye valg i næste runde
    if (pending[id] === checked || failed.includes(Number(id))) delete pending[id];
    write(PENDING, pending);
  }
}
