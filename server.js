'use strict';
/** Zero-dependency Node server (local + Render). Vercel uses api/*.js instead. */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chat, webhook, health } = require('./src/handlers');

const PORT = process.env.PORT || 3000;
const indexHtml = () => fs.readFileSync(path.join(__dirname, 'public', 'index.html'), 'utf8');

function send(res, status, body, type = 'application/json') {
  res.writeHead(status, { 'Content-Type': type });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
}
function readBody(req) {
  return new Promise(resolve => { let d = ''; req.on('data', c => (d += c)); req.on('end', () => resolve(d)); });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
      // Inject the public texting number at serve time (env, never hardcoded).
      const html = indexHtml().replaceAll('{{TEXT_NUMBER}}', process.env.PUBLIC_TEXT_NUMBER || 'coming soon — try the simulator below');
      return send(res, 200, html, 'text/html; charset=utf-8');
    }
    if (req.method === 'GET' && url.pathname === '/health') { const r = health(); return send(res, r.status, r.json); }
    if (req.method === 'POST' && url.pathname === '/api/chat') {
      const r = await chat(JSON.parse((await readBody(req)) || '{}'));
      return send(res, r.status, r.json);
    }
    if (req.method === 'POST' && url.pathname === '/api/webhook') {
      const raw = await readBody(req); // raw bytes: signature is over the exact body
      const r = await webhook(raw, req.headers);
      return send(res, r.status, r.json);
    }
    return send(res, 404, { error: 'not found' });
  } catch (e) {
    console.error(e);
    return send(res, 500, { error: 'internal error' });
  }
});

if (require.main === module) server.listen(PORT, () => console.log(`One Text Away on http://localhost:${PORT}`));
module.exports = server;
