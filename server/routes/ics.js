const express = require('express');
const router  = express.Router();
const db      = require('../db');
const { safeFetch }     = require('../urlGuard');
const { parseCalendar } = require('../calendar');
const { asyncRoute }    = require('../asyncRoute');

const CACHE_TTL   = 30 * 60 * 1000; // 30 minutter
const FAILURE_TTL = 60 * 1000;      // prøv igen efter et minut, hvis feedet fejler

// Ugen spørger om 7 dage på én gang — de deler samme hentning.
// Nøglet på URL, så cachen ryddes når ics_url ændres.
let cache = null; // { url, expires, promise }

async function load(url) {
  const r = await safeFetch(url, {
    headers: { 'User-Agent': 'IndkobsAssistent/1.0' },
    signal:  AbortSignal.timeout(10000),
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return parseCalendar(await r.text());
}

function getCalendar(url) {
  if (cache?.url === url && Date.now() < cache.expires) return cache.promise;
  const entry = { url, expires: Date.now() + CACHE_TTL, promise: load(url) };
  entry.promise.catch(e => {
    console.warn('ICS fetch fejl:', e.message);
    entry.expires = Date.now() + FAILURE_TTL;
  });
  cache = entry;
  return entry.promise;
}

// GET /api/ics?date=YYYY-MM-DD
router.get('/', asyncRoute(async (req, res) => {
  const { date } = req.query;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return res.status(400).json({ error: 'date skal være YYYY-MM-DD' });

  const row = db.prepare("SELECT value FROM settings WHERE key = 'ics_url'").get();
  const rawUrl = row?.value?.trim();
  if (!rawUrl) return res.json({ events: [] });

  // webcal:// er identisk med https:// — Node's fetch kender ikke skemaet
  const url = rawUrl.replace(/^webcal:\/\//i, 'https://');

  try {
    res.json({ events: (await getCalendar(url)).eventsOn(date) });
  } catch (e) {
    res.json({ events: [], warning: e.message });
  }
}));

// POST /api/ics/refresh — tving cache-refresh
router.post('/refresh', (req, res) => {
  cache = null;
  res.json({ ok: true });
});

module.exports = router;
