require('dotenv').config();
const express = require('express');
const path    = require('path');
const crypto  = require('crypto');
const app     = express();

app.use(express.json({ limit: '8mb' })); // fotos til AI-import og opskriftsbilleder sendes som base64

// Strip mount prefix — LiteSpeed sends full path including /indkob to Node
app.use((req, res, next) => {
  const mount = '/indkob';
  if (req.url.startsWith(mount + '/') || req.url === mount) {
    req.url = req.url.slice(mount.length) || '/';
  }
  next();
});

app.use(express.static(path.join(__dirname, 'public')));

// Adgangskode på API'et — aktiveres ved at sætte APP_PASSWORD i .env
const APP_PASSWORD = process.env.APP_PASSWORD || '';
if (!APP_PASSWORD) console.warn('ADVARSEL: APP_PASSWORD er ikke sat — alle kan bruge API\'et og dit AI-forbrug');
app.use('/api', (req, res, next) => {
  if (!APP_PASSWORD) return next();
  const given = Buffer.from(String(req.get('X-App-Key') || ''));
  const want  = Buffer.from(APP_PASSWORD);
  if (given.length === want.length && crypto.timingSafeEqual(given, want)) return next();
  res.status(401).json({ error: 'Adgangskode påkrævet' });
});

app.use('/api/products',     require('./server/routes/products'));
app.use('/api/recipes',      require('./server/routes/recipes'));
app.use('/api/mealplan',     require('./server/routes/mealplan'));
app.use('/api/shoppinglist', require('./server/routes/shoppinglist'));
app.use('/api/ai',           require('./server/routes/ai'));
app.use('/api/notes',        require('./server/routes/notes'));
app.use('/api/settings',     require('./server/routes/settings'));
app.use('/api/ics',          require('./server/routes/ics'));
app.use('/api/staples',      require('./server/routes/staples'));

// Ukendte API-kald og manglende filer skal give 404 — ikke forsiden forklædt som fx et ikon
app.use('/api', (req, res) => res.status(404).json({ error: 'Findes ikke' }));
app.get('*', (req, res) => {
  if (path.extname(req.path)) return res.status(404).type('text').send('Filen findes ikke');
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Uventede fejl: log dem og svar pænt, så appen kan vise en besked
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const status = err.status >= 400 && err.status < 500 ? err.status : 500;
  if (status === 500) console.error(`${req.method} ${req.path}:`, err);
  res.status(status).json({ error: status === 500 ? 'Der opstod en fejl på serveren' : err.message });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Indkøbsassistent kører på port ${PORT}`));
