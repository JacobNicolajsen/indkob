// SQLites LOWER(), LIKE og NOCASE kender kun A-Z. "Æg" og "æg" ville derfor være
// to forskellige varer — sammenligninger uden hensyn til store bogstaver sker her.
const fold = s => String(s ?? '').trim().toLocaleLowerCase('da-DK');

/** Finder et produkt på navn uanset store/små bogstaver (præcist match først) */
function findProduct(db, name) {
  const exact = db.prepare('SELECT id, name FROM products WHERE name = ?').get(String(name).trim());
  if (exact) return exact;
  const key = fold(name);
  return db.prepare('SELECT id, name FROM products ORDER BY id').all().find(p => fold(p.name) === key);
}

module.exports = { fold, findProduct };
