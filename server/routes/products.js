const express = require('express');
const router  = express.Router();
const db      = require('../db');
const { fold, findProduct } = require('../text');
const { tx } = require('../shoppingHelper');

// GET /api/products?search=
router.get('/', (req, res) => {
  const { search } = req.query;
  const q = fold(search);
  res.json(db.prepare('SELECT * FROM products ORDER BY shop_category, name COLLATE NOCASE').all()
    .filter(p => !q || fold(p.name).includes(q)));
});

// GET /api/products/:id
router.get('/:id', (req, res) => {
  const product = db.prepare('SELECT * FROM products WHERE id = ?').get(req.params.id);
  if (!product) return res.status(404).json({ error: 'Produkt ikke fundet' });
  res.json(product);
});

// POST /api/products
router.post('/', (req, res) => {
  const { name, default_unit = 'stk', shop_category = 'Andet' } = req.body;
  if (!name?.trim()) return res.status(400).json({ error: 'Navn er påkrævet' });
  if (findProduct(db, name)) return res.status(409).json({ error: `"${name}" findes allerede i kataloget` });

  try {
    const info = db.prepare(
      'INSERT INTO products (name, default_unit, shop_category) VALUES (?, ?, ?)'
    ).run(name.trim(), default_unit, shop_category);
    res.status(201).json({ id: info.lastInsertRowid });
  } catch {
    res.status(409).json({ error: `"${name}" findes allerede i kataloget` });
  }
});

// PUT /api/products/:id
router.put('/:id', (req, res) => {
  const { name, default_unit, shop_category } = req.body;
  const existing = db.prepare('SELECT id, name FROM products WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Produkt ikke fundet' });
  if (!name?.trim()) return res.status(400).json({ error: 'Navn er påkrævet' });
  if (fold(name) !== fold(existing.name) && findProduct(db, name)) {
    return res.status(409).json({ error: `"${name}" findes allerede i kataloget` });
  }

  try {
    tx(db, () => {
      db.prepare(
        'UPDATE products SET name=?, default_unit=?, shop_category=? WHERE id=?'
      ).run(name.trim(), default_unit || 'stk', shop_category || 'Andet', req.params.id);
      // Varen skal hedde og ligge det samme på indkøbslisten
      db.prepare(
        "UPDATE shopping_list SET name=?, shop_category=? WHERE product_id=? AND source='recipe'"
      ).run(name.trim(), shop_category || 'Andet', req.params.id);
    });
    res.json({ ok: true });
  } catch {
    res.status(409).json({ error: `"${name}" findes allerede i kataloget` });
  }
});

// DELETE /api/products/:id
router.delete('/:id', (req, res) => {
  const used = db.prepare(
    'SELECT COUNT(*) as n FROM recipe_ingredients WHERE product_id = ?'
  ).get(req.params.id);

  if (used.n > 0) {
    return res.status(409).json({
      error: `Produktet bruges i ${used.n} opskrift${used.n === 1 ? '' : 'er'} og kan ikke slettes`
    });
  }

  db.prepare('DELETE FROM products WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

module.exports = router;
