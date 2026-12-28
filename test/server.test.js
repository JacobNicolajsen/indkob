const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs   = require('node:fs');
const os   = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');
const { startApp, root } = require('./helpers');
const { isPrivateIp, assertPublicHttpUrl, safeFetch } = require('../server/urlGuard');
const { parseCalendar } = require('../server/calendar');

let app;
before(async () => { app = await startApp(); });
after(() => app.stop());

test('mærkelige AI-svar giver en fejlbesked, ikke et nedbrud', async () => {
  const photo = { image_base64: 'aa', media_type: 'image/png' };
  for (const reply of ['null', '5', '[null]', '{"name":7}', 'ikke json', '{"name":"X","ingredients":[null,{"name":3}],"image":4}']) {
    app.ai.reply = reply;
    for (const [url, body] of [['/ai/parse-items', { text: 'x' }], ['/ai/import-recipe-photo', photo]]) {
      assert.ok((await app.api('POST', url, body)).status, reply);
    }
  }
  assert.equal(app.child.exitCode, null);
});

test('gode varer beholdes, når AI-svaret også har skrald', async () => {
  app.ai.reply = '```json\n[{"name":"mælk","amount":1,"unit":"L"},null]\n```';
  const { body } = await app.api('POST', '/ai/parse-items', { text: 'mælk' });
  assert.deepEqual(body.items.map(i => i.name), ['mælk']);
  const sent = app.ai.requests.at(-1);
  assert.equal(sent.model, 'claude-haiku-5-5');
  assert.equal(sent.output_config.effort, 'low');
});

test('afvisning fra Claude vises som fejl', async () => {
  app.ai.stopReason = 'refusal';
  const { status, body } = await app.api('POST', '/ai/parse-items', { text: 'x' });
  app.ai.stopReason = 'end_turn';
  assert.equal(status, 500);
  assert.match(body.error, /afviste/);
});

test('import genbruger produkter uanset store bogstaver', async () => {
  await app.api('POST', '/products', { name: 'Æg' });
  app.ai.reply = '{"name":"Omelet","ingredients":[{"name":"æg","amount":3,"unit":"stk"}]}';
  const { body } = await app.api('POST', '/ai/import-recipe-photo', { image_base64: 'aa', media_type: 'image/png' });
  assert.deepEqual(body.new_products, []);
  assert.equal(body.ingredients_count, 1);
});

test('ikoner findes, og manglende filer giver 404', async () => {
  const manifest = await (await app.raw('GET', '/manifest.json')).json();
  for (const { src } of manifest.icons) {
    const res = await app.raw('GET', '/' + src);
    assert.equal(res.status, 200, src);
    assert.match(res.headers.get('content-type'), /^image\//, src);
  }
  assert.equal((await app.raw('GET', '/icons/mangler.png')).status, 404);
  assert.equal((await app.raw('GET', '/api/mangler')).status, 404);
  assert.equal((await app.raw('GET', '/')).status, 200);
});

test('alle filer i service workerens liste findes', () => {
  const sw = fs.readFileSync(path.join(root, 'public/sw.js'), 'utf8');
  for (const [, file] of sw.matchAll(/'\/indkob\/([^']+)'/g)) {
    assert.ok(fs.existsSync(path.join(root, 'public', file)), file);
  }
});

test('adgangskoden beskytter API\'et', async () => {
  const locked = await startApp({ APP_PASSWORD: 'test-kode' });
  try {
    assert.equal((await locked.raw('GET', '/api/recipes')).status, 401);
    assert.equal((await locked.raw('GET', '/api/recipes', undefined, { 'X-App-Key': 'test-kode' })).status, 200);
  } finally { await locked.stop(); }
});

test('interne adresser afvises', async () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '::1', '::ffff:7f00:1', 'fd00::1', 'fe80::1']) {
    assert.ok(isPrivateIp(ip), ip);
  }
  for (const ip of ['8.8.8.8', '172.32.0.1', '2606:4700::1111']) assert.ok(!isPrivateIp(ip), ip);
  for (const url of ['http://localhost/', 'http://[::ffff:127.0.0.1]/', 'http://2130706433/', 'file:///etc/passwd']) {
    await assert.rejects(assertPublicHttpUrl(url), url);
  }
});

test('viderestilling til en intern adresse følges ikke', async t => {
  let hits = 0;
  const server = http.createServer((q, r) => { hits++; r.end(); });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const target = `http://127.0.0.1:${server.address().port}/`;
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 302, headers: { location: target } }));
  await assert.rejects(safeFetch('http://8.8.8.8/'), /internt/);
  assert.equal(hits, 0);
  server.close();
});

test('kalender: gentagelser, undtagelser, flere dage og tidszoner', () => {
  const event = lines => ['BEGIN:VEVENT', ...lines, 'END:VEVENT'].join('\r\n');
  const cal = parseCalendar(['BEGIN:VCALENDAR', 'VERSION:2.0',
    event(['UID:1', 'SUMMARY:Fodbold', 'DTSTART:20260105T170000', 'DTEND:20260105T180000',
      'RRULE:FREQ=WEEKLY', 'EXDATE:20260119T170000']),
    event(['UID:1', 'SUMMARY:Fodbold flyttet', 'RECURRENCE-ID:20260126T170000', 'DTSTART:20260127T190000', 'DTEND:20260127T200000']),
    event(['UID:2', 'SUMMARY:Ferie', 'DTSTART;VALUE=DATE:20260130', 'DTEND;VALUE=DATE:20260203']),
    event(['UID:3', 'SUMMARY:Sommer', 'DTSTART:20260701T220000Z', 'DTEND:20260701T230000Z']),
    event(['UID:4', 'SUMMARY:Aflyst', 'STATUS:CANCELLED', 'DTSTART:20260106T100000']),
    ['BEGIN:VTIMEZONE', 'TZID:New York', 'BEGIN:STANDARD', 'DTSTART:19701101T020000',
      'TZOFFSETFROM:-0400', 'TZOFFSETTO:-0500', 'END:STANDARD', 'END:VTIMEZONE'].join('\r\n'),
    event(['UID:5', 'SUMMARY:Opkald', 'DTSTART;TZID=New York:20260210T200000', 'DTEND;TZID=New York:20260210T210000']),
    'END:VCALENDAR'].join('\r\n'));
  const on = d => cal.eventsOn(d).map(e => `${e.summary} ${e.time}`);

  assert.deepEqual(on('2026-01-05'), ['Fodbold 17:00']);
  assert.deepEqual(on('2026-01-12'), ['Fodbold 17:00']);
  assert.deepEqual(on('2026-01-19'), []);
  assert.deepEqual(on('2026-01-26'), []);
  assert.deepEqual(on('2026-01-27'), ['Fodbold flyttet 19:00']);
  assert.deepEqual(on('2026-12-28'), ['Fodbold 17:00']);
  assert.deepEqual(['2026-01-29', '2026-01-30', '2026-01-31', '2026-02-01', '2026-02-02', '2026-02-03']
    .map(d => on(d).filter(x => x.startsWith('Ferie')).length), [0, 1, 1, 1, 1, 0]);
  assert.deepEqual(on('2026-07-02'), ['Sommer 00:00']);
  assert.deepEqual(on('2026-01-06'), []);
  assert.deepEqual(on('2026-02-11'), ['Opkald 02:00']);
});

test('en database fra før opdateringen bliver opgraderet', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'indkob-test-'));
  const env = { ...process.env, DB_DIR: dir };
  const load = () => execFileSync(process.execPath, ['-e', "require('./server/db')"], { cwd: root, env });
  try {
    load();
    let db = new DatabaseSync(path.join(dir, 'indkob.db'));
    db.exec(`
      ALTER TABLE shopping_list DROP COLUMN product_id;
      INSERT INTO products (id, name) VALUES (7, 'Æg');
      INSERT INTO shopping_list (name, amount, source) VALUES ('Æg', 3, 'recipe'), ('Æg', 1, 'custom');
      PRAGMA user_version = 5;
    `);
    db.close();
    load(); load();
    db = new DatabaseSync(path.join(dir, 'indkob.db'));
    assert.deepEqual(db.prepare('SELECT product_id FROM shopping_list ORDER BY id').all().map(r => r.product_id), [7, null]);
    db.close();
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('katalog-oprydning tager backup og bevarer bevidste gentagelser', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'indkob-test-'));
  const env = { ...process.env, DB_DIR: dir };
  try {
    execFileSync(process.execPath, ['-e', "require('./server/db')"], { cwd: root, env });
    let db = new DatabaseSync(path.join(dir, 'indkob.db'));
    db.exec(`
      INSERT INTO products (id, name) VALUES (1, 'Olie'), (2, 'Løg'), (3, 'Løg, hakket');
      INSERT INTO recipes (id, name) VALUES (1, 'Tærte');
      INSERT INTO recipe_ingredients (recipe_id, product_id, amount, unit)
        VALUES (1, 1, 1, 'spsk'), (1, 1, 1, 'spsk'), (1, 2, 1, 'stk'), (1, 3, 1, 'stk'), (1, 3, 2, 'stk');
      INSERT INTO shopping_list (name, source, product_id) VALUES ('Løg, hakket', 'recipe', 3);
    `);
    db.close();
    const run = spawnSync(process.execPath, ['server/cleanup-products.js', '--apply'], { cwd: root, env, encoding: 'utf8' });
    assert.equal(run.status, 0, run.stdout + run.stderr);
    db = new DatabaseSync(path.join(dir, 'indkob.db'));
    assert.deepEqual(db.prepare('SELECT product_id p, amount a FROM recipe_ingredients ORDER BY id').all().map(r => `${r.p}:${r.a}`),
      ['1:1', '1:1', '3:1', '3:2']);
    assert.equal(db.prepare('SELECT name FROM shopping_list').get().name, 'Løg');
    db.close();
    assert.ok(fs.readdirSync(dir).some(f => f.startsWith('indkob-backup-')));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
