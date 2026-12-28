const { spawn } = require('node:child_process');
const http = require('node:http');
const net  = require('node:net');
const fs   = require('node:fs');
const os   = require('node:os');
const path = require('node:path');

const root = path.join(__dirname, '..');

const freePort = () => new Promise(resolve => {
  const s = net.createServer().listen(0, '127.0.0.1', () => {
    const { port } = s.address();
    s.close(() => resolve(port));
  });
});

/** Starter appen på en midlertidig database og en falsk AI-server */
async function startApp(env = {}) {
  const dir  = fs.mkdtempSync(path.join(os.tmpdir(), 'indkob-test-'));
  const port = await freePort();
  const ai   = { reply: '[]', stopReason: 'end_turn', requests: [] };

  const aiServer = http.createServer((req, res) => {
    let body = '';
    req.on('data', d => { body += d; });
    req.on('end', () => {
      ai.requests.push(JSON.parse(body));
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({
        id: 'x', type: 'message', role: 'assistant', stop_reason: ai.stopReason, usage: {},
        content: [{ type: 'thinking', thinking: '', signature: 'x' }, { type: 'text', text: ai.reply }],
      }));
    });
  });
  await new Promise(r => aiServer.listen(0, '127.0.0.1', r));

  const child = spawn(process.execPath, ['app.js'], {
    cwd: root,
    env: {
      ...process.env, PORT: port, DB_DIR: dir, APP_PASSWORD: '', ANTHROPIC_API_KEY: 'test',
      ANTHROPIC_BASE_URL: `http://127.0.0.1:${aiServer.address().port}`, ...env,
    },
  });
  await new Promise((resolve, reject) => {
    child.stdout.on('data', d => { if (String(d).includes('kører')) resolve(); });
    child.on('exit', code => reject(new Error(`Serveren stoppede (${code})`)));
  });

  const base = `http://127.0.0.1:${port}/indkob`;
  const raw = (method, url, body, headers = {}) => fetch(base + url, {
    method, headers: { 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const api = async (method, url, body) => {
    const res = await raw(method, '/api' + url, body);
    return { status: res.status, body: await res.json() };
  };

  return {
    ai, raw, api, child,
    async stop() {
      const done = new Promise(r => child.once('exit', r));
      child.kill();
      await done;
      aiServer.closeAllConnections();
      aiServer.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

module.exports = { startApp, root };
