// Delt konstanter — bruges i både katalog, opskrifter og indkøbsliste

export const UNITS = [
  { value: 'stk',     label: 'stk.' },
  { value: 'g',       label: 'gram' },
  { value: 'kg',      label: 'kg' },
  { value: 'ml',      label: 'ml' },
  { value: 'dl',      label: 'dl' },
  { value: 'L',       label: 'liter' },
  { value: 'tsk',     label: 'teskefuld' },
  { value: 'spsk',    label: 'spiseskefuld' },
  { value: 'fed',     label: 'fed' },
  { value: 'bundt',   label: 'bundt' },
  { value: 'dåse',    label: 'dåse' },
  { value: 'pose',    label: 'pose' },
  { value: 'pakke',   label: 'pakke' },
  { value: 'portion', label: 'portion' },
  { value: 'knsp',    label: 'knivspids' },
  { value: 'sk',      label: 'skive' },
];

export const SHOP_CATEGORIES = [
  'Frugt & Grønt',
  'Kød & Fisk',
  'Mejeri & Æg',
  'Brød & Bageri',
  'Kolonial',
  'Frost',
  'Drikkevarer',
  'Husholdning',
  'Andet',
];

// Nøgle til ikon (icons.js) og farve (.cat-* i app.css) pr. kategori
export const CAT_KEYS = {
  'Frugt & Grønt': 'produce',
  'Kød & Fisk':    'meat',
  'Mejeri & Æg':   'dairy',
  'Brød & Bageri': 'bakery',
  'Kolonial':      'pantry',
  'Frost':         'frozen',
  'Drikkevarer':   'drinks',
  'Husholdning':   'household',
  'Andet':         'other',
};

// Emoji bruges kun i den delte tekstliste (Beskeder o.l.) — aldrig i selve appen
export const CAT_EMOJI = {
  'Frugt & Grønt': '🥕',
  'Kød & Fisk':    '🥩',
  'Mejeri & Æg':   '🥛',
  'Brød & Bageri': '🍞',
  'Kolonial':      '🥫',
  'Frost':         '❄️',
  'Drikkevarer':   '🍺',
  'Husholdning':   '🧴',
  'Andet':         '📦',
};

export const RECIPE_CATEGORIES = [
  'Kød', 'Fjerkræ', 'Fisk', 'Vegetar', 'Pasta',
  'Suppe', 'Salat', 'Tilbehør', 'Dessert', 'Morgenmad', 'Andet',
];

const escAttr = v => String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** Bygger en <select>-options-streng for UNITS */
export function unitOptions(selected = 'stk') {
  // Kataloget har også enheder uden for listen (fx "bakke") — bevar dem i stedet for at skifte til stk.
  const units = UNITS.some(u => u.value === selected)
    ? UNITS : [{ value: selected, label: selected }, ...UNITS];
  return units.map(u =>
    `<option value="${escAttr(u.value)}" ${u.value === selected ? 'selected' : ''}>${escAttr(u.label)}</option>`
  ).join('');
}

/** Bygger en <select>-options-streng for SHOP_CATEGORIES */
export function catOptions(selected = 'Andet') {
  return SHOP_CATEGORIES.map(c =>
    `<option value="${escAttr(c)}" ${c === selected ? 'selected' : ''}>${escAttr(c)}</option>`
  ).join('');
}
