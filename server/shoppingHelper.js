const { today } = require('./dates');

/**
 * Holder indkøbslistens opskrift-varer (source = 'recipe') i takt med madplanen.
 *
 * Listen ændres kun med FORSKELLEN mellem før og efter en ændring, så varer
 * brugeren har fjernet eller købt aldrig dukker op igen af sig selv:
 *
 * - Hver række husker i `sources`, hvor meget hvert måltid har bidraget med
 * - Nye behov lægges aldrig oven i en afkrydset (købt) vare, men får deres egen række
 * - Måltider før i dag tilføjer ikke varer
 */

const round = n => Math.round(n * 100) / 100;

/** Kører fn i en transaktion */
function tx(db, fn) {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

/** Et måltids varer: Map med ét samlet behov pr. produkt + enhed */
function mealNeeds(db, recipe_id, servings) {
  const rows = db.prepare(`
    SELECT p.id AS product_id, p.name, p.shop_category, ri.amount, ri.unit, r.servings AS r_servings
    FROM recipe_ingredients ri
    JOIN products p ON p.id = ri.product_id
    JOIN recipes r  ON r.id = ri.recipe_id
    WHERE ri.recipe_id = ?
    ORDER BY ri.id
  `).all(recipe_id);

  const needs = new Map();
  for (const { r_servings, ...row } of rows) {
    const amount = row.amount === null ? null : round(row.amount * servings / (r_servings || 4));
    const key    = `${row.product_id}|${row.unit}`;
    const seen   = needs.get(key);
    if (!seen) needs.set(key, { ...row, amount });
    else if (amount !== null) seen.amount = round((seen.amount ?? 0) + amount);
  }
  return needs;
}

function parseSources(row) {
  try {
    const list = JSON.parse(row.sources || '[]');
    return Array.isArray(list) ? list : [];
  } catch { return []; }
}

const sameSlot = (s, slot) => s.date === slot.date && s.meal_type === slot.meal_type;

/** Lægger et behov på listen — sammen med en ikke-afkrydset række, hvis der er en */
function addNeed(db, slot, need, amount, recipeName) {
  const row = db.prepare(`
    SELECT * FROM shopping_list
    WHERE source = 'recipe' AND checked = 0 AND product_id = ? AND unit = ?
  `).get(need.product_id, need.unit);

  if (!row) {
    const source = { recipe_name: recipeName, date: slot.date, meal_type: slot.meal_type, amount };
    db.prepare(`
      INSERT INTO shopping_list (name, amount, unit, shop_category, source, checked, sources, product_id)
      VALUES (?, ?, ?, ?, 'recipe', 0, ?, ?)
    `).run(need.name, amount, need.unit, need.shop_category, JSON.stringify([source]), need.product_id);
    return;
  }

  const sources = parseSources(row);
  const mine = sources.find(s => sameSlot(s, slot));
  // Ældre rækker mangler `amount` pr. kilde — lad dem være, så fjernelse regner det ud
  if (!mine) sources.push({ recipe_name: recipeName, date: slot.date, meal_type: slot.meal_type, amount });
  else if ('amount' in mine && amount !== null) mine.amount = round((mine.amount ?? 0) + amount);

  const total = amount === null ? row.amount : round((row.amount ?? 0) + amount);
  db.prepare('UPDATE shopping_list SET amount = ?, sources = ? WHERE id = ?')
    .run(total, JSON.stringify(sources), row.id);
}

/**
 * Trækker et måltids bidrag fra listen. `reduceBy` = null fjerner det helt.
 * Kun det måltidet faktisk står for trækkes fra, aldrig andre måltiders behov.
 * Returnerer true, hvis måltidet stod på en ikke-afkrydset række.
 */
function removeNeed(db, slot, need, reduceBy) {
  const rows = db.prepare(`
    SELECT * FROM shopping_list
    WHERE source = 'recipe' AND product_id = ? AND unit = ?
    ORDER BY checked
  `).all(need.product_id, need.unit);

  let left = reduceBy ?? Infinity;
  let wasOpen = false;
  for (const row of rows) {
    if (left <= 0) break;
    const sources = parseSources(row);
    const mine = sources.find(s => sameSlot(s, slot));
    if (!mine) continue;
    if (!row.checked) wasOpen = true;

    const contributed = ('amount' in mine ? mine.amount : need.amount) ?? 0;
    const taken = Math.min(contributed, left);
    left = round(left - taken);

    const keep = reduceBy !== null && taken < contributed;
    if (keep) mine.amount = round(contributed - taken);
    const rest = keep ? sources : sources.filter(s => s !== mine);

    if (rest.length === 0) {
      db.prepare('DELETE FROM shopping_list WHERE id = ?').run(row.id);
    } else {
      const total = row.amount === null ? null : Math.max(0, round(row.amount - taken));
      db.prepare('UPDATE shopping_list SET amount = ?, sources = ? WHERE id = ?')
        .run(total || null, JSON.stringify(rest), row.id);
    }
  }
  return wasOpen;
}

/**
 * Opdaterer listen, når et måltid går fra `before` til `after` (begge fra mealNeeds;
 * brug NO_NEEDS når måltidet er nyt eller fjernes). Skal kaldes inde i en transaktion.
 */
function changeMeal(db, slot, before, after, recipeName = '') {
  const past = slot.date < today();

  for (const [key, old] of before) {
    if (!after.has(key)) removeNeed(db, slot, old, null);
  }
  for (const [key, need] of after) {
    const old  = before.get(key);
    const diff = round((need.amount ?? 0) - (old?.amount ?? 0));
    if (old && diff < 0) {
      const wasOpen = removeNeed(db, slot, old, -diff);
      // Mængden er slettet fra opskriften, men varen skal stadig købes
      if (need.amount === null && wasOpen && !past) addNeed(db, slot, need, null, recipeName);
    }
    else if (!past && (!old || diff > 0)) addNeed(db, slot, need, old ? diff : need.amount, recipeName);
  }

  // Ny ret i samme slot, eller retten er omdøbt: opdater teksten på det der blev stående
  if (!after.size) return;
  const rows = db.prepare("SELECT id, sources FROM shopping_list WHERE source = 'recipe'").all();
  for (const row of rows) {
    const sources = parseSources(row);
    const mine = sources.find(s => sameSlot(s, slot));
    if (!mine || mine.recipe_name === recipeName) continue;
    mine.recipe_name = recipeName;
    db.prepare('UPDATE shopping_list SET sources = ? WHERE id = ?').run(JSON.stringify(sources), row.id);
  }
}

const NO_NEEDS = new Map();

/**
 * Bygger opskrift-varerne helt forfra ud fra madplanen (kun ved manuel genberegning).
 * Varer et måltid allerede havde afkrydset, forbliver afkrydsede.
 */
function recalculateShoppingList(db) {
  tx(db, () => {
    const rows = db.prepare("SELECT * FROM shopping_list WHERE source = 'recipe' AND checked = 1").all();
    const bought = new Set(rows.flatMap(row =>
      parseSources(row).map(s => `${s.date}|${s.meal_type}|${row.product_id}|${row.unit}`)));

    db.prepare("DELETE FROM shopping_list WHERE source = 'recipe'").run();

    const meals = db.prepare(`
      SELECT mp.date, mp.meal_type, mp.recipe_id, mp.servings, r.name
      FROM meal_plan mp JOIN recipes r ON r.id = mp.recipe_id
      WHERE mp.date >= ? ORDER BY mp.date, mp.meal_type
    `).all(today());

    // De købte først, så de kan krydses af, før de resterende behov lægges til
    for (const wantBought of [true, false]) {
      for (const meal of meals) {
        for (const [key, need] of mealNeeds(db, meal.recipe_id, meal.servings)) {
          if (bought.has(`${meal.date}|${meal.meal_type}|${key}`) !== wantBought) continue;
          addNeed(db, meal, need, need.amount, meal.name);
        }
      }
      if (wantBought) db.prepare("UPDATE shopping_list SET checked = 1 WHERE source = 'recipe'").run();
    }
  });
}

module.exports = { tx, mealNeeds, changeMeal, recalculateShoppingList, NO_NEEDS };
