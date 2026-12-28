const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { startApp } = require('./helpers');
const { today, addDays } = require('../server/dates');

let app, n = 0;
before(async () => { app = await startApp(); });
after(() => app.stop());

const day = i => addDays(today(), i);
beforeEach(async () => {
  for (const m of (await app.api('GET', '/mealplan')).body) await app.api('DELETE', `/mealplan/${m.id}`);
  await app.api('DELETE', '/shoppinglist');
});

const product = async name => (await app.api('POST', '/products', { name: `${name} ${++n}` })).body.id;
const ings = list => list.map(([product_id, amount]) => ({ product_id, amount, unit: 'g' }));
const recipe = async (name, list) =>
  (await app.api('POST', '/recipes', { name, servings: 4, ingredients: ings(list) })).body.id;
const edit = (id, name, list) => app.api('PUT', `/recipes/${id}`, { name, servings: 4, ingredients: ings(list) });
const plan = (i, recipe_id, servings = 4) =>
  app.api('POST', '/mealplan', { date: day(i), meal_type: 'dinner', recipe_id, servings });
const unplan = i => app.api('DELETE', `/mealplan/slot/${day(i)}/dinner`);
const rows = async () => (await app.api('GET', '/shoppinglist')).body;
const list = async () => (await rows()).map(r => `${r.amount}${r.checked ? ' købt' : ''}`).sort();
const tick = async () => {
  for (const r of await rows()) await app.api('PUT', `/shoppinglist/items/${r.id}`, { checked: true });
};

test('samme vare i to retter lægges sammen og trækkes fra igen — også med Æ, Ø og Å', async () => {
  for (const name of ['Æg', 'Øl', 'Ål', 'Mel']) {
    const p = await product(name);
    const r = await recipe('Ret', [[p, 3]]);
    await plan(1, r); await plan(2, r);
    assert.deepEqual(await list(), ['6'], name);
    await unplan(1);
    assert.deepEqual(await list(), ['3'], name);
    await unplan(2);
    assert.deepEqual(await list(), [], name);
  }
});

test('nyt behov gemmer sig ikke i en købt vare', async () => {
  const p = await product('Mel');
  await plan(1, await recipe('A', [[p, 2]]));
  await tick();
  await plan(2, await recipe('B', [[p, 5]]));
  assert.deepEqual(await list(), ['2 købt', '5']);
});

test('ryddede varer kommer ikke igen, når en opskrift redigeres eller slettes', async () => {
  const p = await product('Mel'), q = await product('Sukker');
  const a = await recipe('A', [[p, 2]]), b = await recipe('B', [[q, 1]]);
  await plan(1, a); await plan(2, b);
  await app.api('DELETE', '/shoppinglist');
  await edit(a, 'A2', [[p, 2]]);
  assert.deepEqual(await list(), []);
  await app.api('DELETE', `/recipes/${b}`);
  assert.deepEqual(await list(), []);
});

test('redigeret opskrift ændrer kun det, der er ændret', async () => {
  const p = await product('Mel'), q = await product('Sukker'), s = await product('Salt');
  const a = await recipe('A', [[p, 2], [q, 1]]);
  await plan(1, a);
  await edit(a, 'A2', [[p, 3], [s, 7]]);
  assert.deepEqual(await list(), ['3', '7']);
  assert.equal(JSON.parse((await rows())[0].sources)[0].recipe_name, 'A2');
});

test('at fjerne en ryddet ret rører ikke andre retters behov', async () => {
  const p = await product('Mel');
  await plan(1, await recipe('A', [[p, 2]]));
  await app.api('DELETE', '/shoppinglist');
  await plan(2, await recipe('B', [[p, 5]]));
  await unplan(1);
  assert.deepEqual(await list(), ['5']);
});

test('flere portioner efter køb giver kun det manglende', async () => {
  const p = await product('Mel');
  const a = await recipe('A', [[p, 4]]);
  await plan(1, a, 4); await tick();
  await plan(1, a, 5); await plan(1, a, 6);
  assert.deepEqual(await list(), ['2', '4 købt']);
  await plan(1, a, 4);
  assert.deepEqual(await list(), ['4 købt']);
});

test('skift af ret bruger det, der allerede er købt', async () => {
  const p = await product('Mel'), q = await product('Sukker');
  await plan(1, await recipe('A', [[p, 2], [q, 9]])); await tick();
  await plan(1, await recipe('B', [[p, 5]]));
  assert.deepEqual(await list(), ['2 købt', '3']);
});

test('flytning ændrer ikke mængder, og retten kan fjernes bagefter', async () => {
  const p = await product('Mel');
  await plan(1, await recipe('A', [[p, 2]])); await plan(2, await recipe('B', [[p, 5]]));
  await app.api('POST', '/mealplan/move',
    { from_date: day(1), from_meal_type: 'dinner', to_date: day(2), to_meal_type: 'dinner' });
  assert.deepEqual(await list(), ['7']);
  await unplan(2);
  assert.deepEqual(await list(), ['5']);
});

test('ingredienser uden mængde, og mængde der fjernes fra opskriften', async () => {
  const p = await product('Salt');
  const a = await recipe('A', [[p, null]]);
  await plan(1, a);
  assert.deepEqual(await list(), ['null']);
  await edit(a, 'A', [[p, 5]]);
  assert.deepEqual(await list(), ['5']);
  await edit(a, 'A', [[p, null]]);
  assert.deepEqual(await list(), ['null']);
  await unplan(1);
  assert.deepEqual(await list(), []);
});

test('samme ingrediens to gange i én opskrift', async () => {
  const p = await product('Olie');
  await plan(1, await recipe('A', [[p, 1], [p, 1]]));
  assert.deepEqual(await list(), ['2']);
  await unplan(1);
  assert.deepEqual(await list(), []);
});

test('omdøbt produkt følger med på listen og kan fjernes', async () => {
  const p = await product('Mel');
  await plan(1, await recipe('A', [[p, 2]]));
  await app.api('PUT', `/products/${p}`, { name: `Hvedemel ${n}`, shop_category: 'Kolonial' });
  assert.equal((await rows())[0].name, `Hvedemel ${n}`);
  await unplan(1);
  assert.deepEqual(await list(), []);
});

test('måltider før i dag lægger ikke varer på listen; i dag gør', async () => {
  const a = await recipe('A', [[await product('Mel'), 2]]);
  await plan(-1, a);
  assert.deepEqual(await list(), []);
  await plan(0, a);
  assert.deepEqual(await list(), ['2']);
});

test('manuel genberegning bevarer det købte', async () => {
  const p = await product('Mel');
  await plan(1, await recipe('A', [[p, 2]])); await tick();
  await plan(2, await recipe('B', [[p, 5]]));
  await app.api('POST', '/shoppinglist/recalculate', {});
  assert.deepEqual(await list(), ['2 købt', '5']);
});

test('søgning og dubletter er ligeglade med store bogstaver', async () => {
  const id = await product('Æble');
  const found = (await app.api('GET', `/products?search=${encodeURIComponent('æble')}`)).body;
  assert.ok(found.some(p => p.id === id));
  assert.equal((await app.api('POST', '/products', { name: `æBLE ${n}` })).status, 409);
});
