// EXPERTVIN 360 – server
import { fileURLToPath } from 'node:url';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import './lib/db.js';
import { seedActiveOrders, tick } from './lib/logic.js';
import { handleApi } from './lib/api.js';
import { restartTelegram, flushTelegram } from './lib/telegram.js';

const PORT = Number(process.env.PORT || 8360);
const HOST = process.env.HOST || '127.0.0.1';
const PUB = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };

seedActiveOrders();
tick();

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname.startsWith('/api/')) return handleApi(req, res, url);
  let f = path.join(PUB, path.normalize(url.pathname).replace(/^(\.\.[/\\])+/, ''));
  if (!f.startsWith(PUB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(PUB, 'index.html');
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-cache', 'X-Robots-Tag': 'noindex, nofollow' });
  fs.createReadStream(f).pipe(res);
}).listen(PORT, HOST, () => console.log(`EXPERTVIN 360 rulează pe http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`));

restartTelegram();
setInterval(() => { try { tick(); } catch (e) { console.error('[tick]', e); } }, 5 * 60 * 1000);
setInterval(() => flushTelegram().catch(e => console.error('[tg]', e.message)), 5000);
