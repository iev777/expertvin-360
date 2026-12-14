// Rutele API EXPERTVIN 360
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { db, all, get, run, tx, today, addDays, ROLES, STAGES, DATA_DIR, setting, setSetting, hashPass, checkPass } from './db.js';
import * as L from './logic.js';
import { askAI } from './ai.js';
import { telegramStatus, restartTelegram } from './telegram.js';

const { HttpError } = L;
const fail = (m, s = 400) => { throw new HttpError(s, m); };
const sessions = new Map();
const routes = [];
const r = (method, pattern, roles, fn) => {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ method, re, keys, roles, fn });
};
const need = (user, roles) => { if (roles && roles !== '*' && user.role !== 'director' && !roles.includes(user.role)) fail('Nu ai drepturi pentru această acțiune', 403); };

export function sessionUser(req) {
  const sid = (req.headers.cookie || '').match(/sid=([a-f0-9]+)/)?.[1];
  const uid = sid && sessions.get(sid);
  return uid ? get('SELECT id,name,username,role,telegram_chat_id,link_code FROM users WHERE id=? AND active=1', uid) : null;
}

export async function handleApi(req, res, url) {
  const send = (code, obj, headers = {}) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', ...headers }); res.end(JSON.stringify(obj)); };
  try {
    let body = {};
    if (req.method !== 'GET') {
      const chunks = []; let size = 0;
      for await (const c of req) { size += c.length; if (size > 25e6) fail('Fișier prea mare (max 25 MB)', 413); chunks.push(c); }
      const raw = Buffer.concat(chunks).toString(); if (raw) body = JSON.parse(raw);
    }
    const p = url.pathname.replace(/^\/api/, '');
    if (p === '/login' && req.method === 'POST') {
      const u = get('SELECT * FROM users WHERE username=? AND active=1', String(body.username || '').toLowerCase().trim());
      if (!u || !checkPass(String(body.password || ''), u.pass_hash)) fail('Utilizator sau parolă incorecte', 401);
      const sid = randomBytes(24).toString('hex'); sessions.set(sid, u.id);
      L.audit(u.id, 'user', u.id, 'autentificare');
      return send(200, { ok: true }, { 'Set-Cookie': `sid=${sid}; HttpOnly; Path=/; SameSite=Lax; Max-Age=2592000` });
    }
    const user = sessionUser(req);
    if (!user) fail('Neautentificat', 401);
    for (const rt of routes) {
      if (rt.method !== req.method) continue;
      const m = p.match(rt.re); if (!m) continue;
      need(user, rt.roles);
      const params = Object.fromEntries(rt.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
      const out = await rt.fn({ user, body, params, q: Object.fromEntries(url.searchParams), req, res });
      if (out === undefined) return; // răspuns trimis direct
      return send(200, out);
    }
    fail('Rută inexistentă', 404);
  } catch (e) {
    if (!(e instanceof HttpError)) console.error(e);
    send(e.status || 500, { error: e.status ? e.message : 'Eroare internă: ' + e.message });
  }
}

const W = { // cine poate modifica
  orders: ['vanzari'], clients: ['vanzari'], products: ['tehnolog'], materials: ['tehnolog', 'logistica'], stockAdjust: ['depozit'],
  purchases: ['logistica'], receive: ['depozit', 'logistica'], lab: ['laborator'], payments: ['contabilitate'], pallets: ['depozit'],
  lines: ['tehnolog', 'producere'], samples: ['vanzari'],
};

// ---------- sesiune & meta ----------
r('POST', '/logout', '*', ({ req, res }) => { const sid = (req.headers.cookie || '').match(/sid=([a-f0-9]+)/)?.[1]; sessions.delete(sid); res.writeHead(200, { 'Set-Cookie': 'sid=; Path=/; Max-Age=0', 'Content-Type': 'application/json' }); res.end('{}'); });
r('GET', '/me', '*', ({ user }) => ({ ...user, role_name: ROLES[user.role], unread: get('SELECT COUNT(*) c FROM notifications WHERE user_id=? AND read=0', user.id).c, bot: setting('tg_bot_username') }));
r('POST', '/me/password', '*', ({ user, body }) => {
  const u = get('SELECT pass_hash FROM users WHERE id=?', user.id);
  if (!checkPass(body.old || '', u.pass_hash)) fail('Parola actuală este greșită');
  if (String(body.new || '').length < 8) fail('Parola nouă trebuie să aibă minim 8 caractere');
  run('UPDATE users SET pass_hash=? WHERE id=?', hashPass(body.new), user.id); return { ok: true };
});
r('GET', '/meta', '*', () => ({
  roles: ROLES, stages: STAGES, users: all('SELECT id,name,role FROM users WHERE active=1 ORDER BY name'),
  clients: all('SELECT id,name,flag,country FROM clients ORDER BY name'), products: all('SELECT id,name,code,price,bottles_per_box,boxes_per_pallet FROM products WHERE active=1 ORDER BY name'),
  suppliers: all('SELECT id,name FROM suppliers ORDER BY name'), lines: all('SELECT * FROM lines ORDER BY id'), today: today(),
}));
r('GET', '/dashboard', '*', ({ user }) => L.dashboard(user));
r('GET', '/search', '*', ({ q }) => {
  const s = `%${q.q || ''}%`;
  return {
    orders: all('SELECT o.id, o.number, c.name client FROM orders o JOIN clients c ON c.id=o.client_id WHERE o.number LIKE ? OR c.name LIKE ? ORDER BY o.id DESC LIMIT 8', s, s),
    clients: all('SELECT id,name,country FROM clients WHERE name LIKE ? LIMIT 5', s),
    products: all('SELECT id,name,code FROM products WHERE name LIKE ? OR code LIKE ? OR ean LIKE ? LIMIT 5', s, s, s),
    pallets: all('SELECT pl.id, pl.code, pl.location, p.name FROM pallets pl JOIN products p ON p.id=pl.product_id WHERE pl.code LIKE ? OR pl.location LIKE ? LIMIT 5', s, s),
  };
});

// ---------- comenzi ----------
r('GET', '/orders', '*', ({ user, q }) => {
  const rows = all(`SELECT o.*, c.name client, c.flag, c.country, u.name manager FROM orders o JOIN clients c ON c.id=o.client_id LEFT JOIN users u ON u.id=o.manager_id ORDER BY o.id DESC`)
    .filter(o => user.role !== 'vanzari' || o.manager_id === user.id || q.toate);
  return rows.map(o => ({ ...o, value: L.orderValue(o.id), status: L.orderStatus(o) })).filter(o => q.f === 'toate' || (q.f === 'livrate' ? o.status.label === 'Livrată' : o.status.label !== 'Livrată' && !o.cancelled));
});
r('POST', '/orders', W.orders, ({ user, body }) => ({ id: L.createOrder(body, user) }));
r('GET', '/orders/:id', '*', ({ params }) => {
  const o = get(`SELECT o.*, c.name client, c.flag, c.country, u.name manager FROM orders o JOIN clients c ON c.id=o.client_id LEFT JOIN users u ON u.id=o.manager_id WHERE o.id=?`, params.id) || fail('Comanda nu există', 404);
  const items = all('SELECT i.*, p.name, p.code, p.bottles_per_box, p.boxes_per_pallet FROM order_items i JOIN products p ON p.id=i.product_id WHERE order_id=?', o.id)
    .map(i => ({ ...i, ...L.packaging(i, i.qty), unit_cost: L.productUnitCost(i.product_id) }));
  const cur = L.currentStage(o.id);
  return {
    ...o, items, value: L.orderValue(o.id), cost: L.orderCost(o.id), status: L.orderStatus(o),
    stages: all('SELECT s.*, u.name done_by_name FROM order_stages s LEFT JOIN users u ON u.id=s.done_by WHERE order_id=? ORDER BY idx', o.id),
    check: cur && cur.idx <= 8 ? L.checkOrder(o.id) : [], plan: cur && cur.idx <= 8 && items.length ? L.plan({ items, designOk: !!o.design_confirmed, orderId: o.id, deadline: o.deadline }) : null,
    purchases: all('SELECT pu.*, m.name material, m.unit FROM purchases pu JOIN materials m ON m.id=pu.material_id WHERE order_id=?', o.id),
    payments: all('SELECT * FROM payments WHERE order_id=? ORDER BY due_date', o.id),
    documents: all('SELECT d.*, u.name uploader FROM documents d LEFT JOIN users u ON u.id=d.uploaded_by WHERE order_id=? ORDER BY id DESC', o.id),
    tasks: all('SELECT t.*, u.name assignee FROM tasks t LEFT JOIN users u ON u.id=t.assignee_id WHERE order_id=? ORDER BY t.id DESC', o.id),
    pallets: all('SELECT pl.*, p.name product FROM pallets pl JOIN products p ON p.id=pl.product_id WHERE order_id=?', o.id),
    booking: get('SELECT b.*, l.name line FROM line_bookings b JOIN lines l ON l.id=b.line_id WHERE order_id=?', o.id),
    history: all(`SELECT a.*, u.name user FROM audit a LEFT JOIN users u ON u.id=a.user_id WHERE entity='order' AND entity_id=? ORDER BY a.id DESC`, o.id),
  };
});
r('PUT', '/orders/:id', W.orders, ({ user, params, body }) => {
  const o = get('SELECT * FROM orders WHERE id=?', params.id) || fail('Comanda nu există', 404);
  if (user.role === 'vanzari' && o.manager_id !== user.id) fail('Poți modifica doar comenzile tale', 403);
  tx(() => {
    for (const k of ['deadline', 'notes', 'incoterms', 'payment_terms', 'manager_id']) if (body[k] !== undefined) run(`UPDATE orders SET ${k}=? WHERE id=?`, body[k], o.id);
    if (body.cancel) {
      run('UPDATE orders SET cancelled=1 WHERE id=?', o.id);
      run('DELETE FROM reservations WHERE order_id=?', o.id); run('DELETE FROM line_bookings WHERE order_id=?', o.id);
      run(`UPDATE purchases SET status='anulat' WHERE order_id=? AND status='planificat'`, o.id);
      run(`UPDATE tasks SET status='anulată' WHERE order_id=? AND status!='executată'`, o.id);
    }
    if (body.items) {
      const cur = L.currentStage(o.id);
      if (cur && cur.idx > 8) fail('Cantitățile nu mai pot fi modificate după îmbuteliere');
      run('DELETE FROM order_items WHERE order_id=?', o.id);
      for (const i of body.items.filter(i => i.product_id && i.qty > 0)) run('INSERT INTO order_items(order_id,product_id,qty,price) VALUES(?,?,?,?)', o.id, i.product_id, Math.round(i.qty), i.price || get('SELECT price FROM products WHERE id=?', i.product_id).price);
      run('DELETE FROM reservations WHERE order_id=?', o.id);
      run(`UPDATE purchases SET status='anulat' WHERE order_id=? AND status='planificat'`, o.id);
      run(`UPDATE tasks SET status='anulată' WHERE order_id=? AND key LIKE 'purchase:%' AND status!='executată'`, o.id);
      if (cur && cur.idx > 4) L.reserveAndPlan(o.id, user);
      const val = L.orderValue(o.id), adv = o.advance_pct / 100;
      run(`UPDATE payments SET amount=? WHERE order_id=? AND kind='avans' AND status!='achitat'`, +(val * adv).toFixed(2), o.id);
      const paidAdv = get(`SELECT COALESCE(SUM(amount),0) s FROM payments WHERE order_id=? AND kind='avans' AND status='achitat'`, o.id).s;
      run(`UPDATE payments SET amount=? WHERE order_id=? AND kind='sold' AND status!='achitat'`, +(val - (paidAdv || val * adv)).toFixed(2), o.id);
    }
    L.audit(user.id, 'order', o.id, body.cancel ? 'anulată' : 'modificată', JSON.stringify(body).slice(0, 300));
    L.replan(o.id);
  });
  return { ok: true };
});
r('POST', '/orders/:id/stages/:idx/complete', '*', ({ user, params, body }) => L.completeStage(Number(params.id), Number(params.idx), user, body));
r('POST', '/orders/:id/documents', '*', ({ user, params, body }) => {
  if (!body.data || !body.filename) fail('Lipsește fișierul');
  const stored = randomBytes(8).toString('hex') + path.extname(body.filename).slice(0, 10);
  fs.writeFileSync(path.join(DATA_DIR, 'uploads', stored), Buffer.from(body.data, 'base64'));
  const d = run('INSERT INTO documents(order_id,type,filename,stored,uploaded_by) VALUES(?,?,?,?,?)', params.id, body.type || 'Altele', body.filename, stored, user.id);
  L.audit(user.id, 'order', Number(params.id), 'document încărcat', `${body.type}: ${body.filename}`);
  return { id: Number(d.lastInsertRowid) };
});
r('GET', '/documents/:id', '*', ({ params, res }) => {
  const d = get('SELECT * FROM documents WHERE id=?', params.id) || fail('Documentul nu există', 404);
  res.writeHead(200, { 'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(d.filename)}`, 'Content-Type': mime(d.filename) });
  fs.createReadStream(path.join(DATA_DIR, 'uploads', d.stored)).pipe(res);
});
const mime = f => ({ '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' }[path.extname(f).toLowerCase()] || 'application/octet-stream');
r('POST', '/quote', '*', ({ body }) => {
  const items = (body.items || []).filter(i => i.product_id && i.qty > 0); if (!items.length) fail('Alege produsul și cantitatea');
  const pl = L.plan({ items: items.map(i => ({ product_id: Number(i.product_id), qty: Number(i.qty) })), designOk: !!body.design_ok, deadline: body.deadline || null });
  const cost = items.reduce((a, i) => a + i.qty * L.productUnitCost(i.product_id), 0);
  return { ...pl, check: L.quickCheck(items), cost, packaging: items.map(i => L.packaging(get('SELECT * FROM products WHERE id=?', i.product_id), i.qty)) };
});

// ---------- clienți, furnizori, mostre ----------
r('GET', '/clients', '*', () => all(`SELECT c.*, u.name manager, (SELECT COUNT(*) FROM orders o WHERE o.client_id=c.id) orders,
  (SELECT COALESCE(SUM(i.qty*i.price),0) FROM order_items i JOIN orders o ON o.id=i.order_id WHERE o.client_id=c.id AND o.cancelled=0) revenue,
  (SELECT COALESCE(SUM(p.amount),0) FROM payments p JOIN orders o ON o.id=p.order_id WHERE o.client_id=c.id AND p.status!='achitat' AND p.direction='in') debt
  FROM clients c LEFT JOIN users u ON u.id=c.manager_id ORDER BY revenue DESC`));
r('GET', '/clients/:id', '*', ({ params }) => {
  const c = get('SELECT * FROM clients WHERE id=?', params.id) || fail('Clientul nu există', 404);
  const a = L.analytics(24).byClient.find(x => x.key === c.name);
  return { ...c, stats: a, orders: all('SELECT o.* FROM orders o WHERE client_id=? ORDER BY id DESC', c.id).map(o => ({ ...o, value: L.orderValue(o.id), status: L.orderStatus(o) })),
    payments: all('SELECT p.*, o.number FROM payments p JOIN orders o ON o.id=p.order_id WHERE o.client_id=? AND p.status!=? ORDER BY due_date', c.id, 'achitat'),
    samples: all('SELECT s.*, p.name product FROM samples s LEFT JOIN products p ON p.id=s.product_id WHERE client_id=?', c.id) };
});
const upsert = (table, fields, roles) => {
  r('POST', `/${table}`, roles, ({ user, body }) => { const f = fields.filter(k => body[k] !== undefined); const x = run(`INSERT INTO ${table}(${f.join(',')}) VALUES(${f.map(() => '?').join(',')})`, ...f.map(k => body[k])); L.audit(user.id, table, Number(x.lastInsertRowid), 'creat', body.name || body.code || ''); return { id: Number(x.lastInsertRowid) }; });
  r('PUT', `/${table}/:id`, roles, ({ user, body, params }) => { const f = fields.filter(k => body[k] !== undefined); if (f.length) run(`UPDATE ${table} SET ${f.map(k => k + '=?').join(',')} WHERE id=?`, ...f.map(k => body[k]), params.id); L.audit(user.id, table, Number(params.id), 'modificat', JSON.stringify(body).slice(0, 300)); return { ok: true }; });
};
upsert('clients', ['name', 'country', 'flag', 'contact', 'email', 'phone', 'payment_terms', 'incoterms', 'manager_id', 'notes'], W.clients);
upsert('suppliers', ['name', 'country', 'contact', 'phone', 'email', 'notes'], ['logistica']);
upsert('samples', ['client_id', 'prospect', 'product_id', 'qty', 'sent_date', 'status', 'notes'], W.samples);
r('GET', '/suppliers', '*', () => all('SELECT * FROM suppliers ORDER BY name').map(s => {
  const pu = all(`SELECT * FROM purchases WHERE supplier_id=? AND status='recepționat' AND eta IS NOT NULL`, s.id);
  const late = pu.filter(p => p.received_at > p.eta);
  return { ...s, purchases: get('SELECT COUNT(*) c FROM purchases WHERE supplier_id=?', s.id).c, received: pu.length, late: late.length,
    avg_delay: late.length ? late.reduce((a, p) => a + Math.max(0, (new Date(p.received_at) - new Date(p.eta)) / 864e5), 0) / late.length : 0,
    materials: all('SELECT name FROM materials WHERE supplier_id=?', s.id).map(m => m.name) };
}));
r('GET', '/samples', '*', () => all('SELECT s.*, p.name product, c.name client FROM samples s LEFT JOIN products p ON p.id=s.product_id LEFT JOIN clients c ON c.id=s.client_id ORDER BY sent_date DESC'));

// ---------- produse & BOM ----------
r('GET', '/products', '*', () => all('SELECT * FROM products ORDER BY name').map(p => ({ ...p, unit_cost: L.productUnitCost(p.id),
  stock: get(`SELECT COALESCE(SUM(qty),0) s FROM pallets WHERE product_id=? AND status='în stoc'`, p.id).s })));
r('GET', '/products/:id', '*', ({ params }) => {
  const p = get('SELECT * FROM products WHERE id=?', params.id) || fail('Produsul nu există', 404);
  const uc = L.productUnitCost(p.id);
  return { ...p, unit_cost: uc, min_price: uc / (1 - 0.15), margin_pct: p.price ? (p.price - uc) / p.price * 100 : 0,
    bom: all('SELECT b.*, m.name, m.code, m.unit, m.unit_cost FROM bom b JOIN materials m ON m.id=b.material_id WHERE product_id=?', p.id),
    pallets: all(`SELECT * FROM pallets WHERE product_id=? AND status='în stoc'`, p.id) };
});
upsert('products', ['code', 'ean', 'name', 'volume', 'style', 'category', 'bottles_per_box', 'boxes_per_pallet', 'price', 'specs', 'lines', 'active'], W.products);
r('POST', '/products/:id/bom', W.products, ({ user, params, body }) => { run('INSERT INTO bom(product_id,material_id,qty,per,waste_pct) VALUES(?,?,?,?,?)', params.id, body.material_id, body.qty, body.per || 'bottle', body.waste_pct || 0); L.audit(user.id, 'products', Number(params.id), 'rețetă modificată'); return { ok: true }; });
r('DELETE', '/bom/:id', W.products, ({ user, params }) => { run('DELETE FROM bom WHERE id=?', params.id); L.audit(user.id, 'bom', Number(params.id), 'șters'); return { ok: true }; });

// ---------- materiale, achiziții ----------
r('GET', '/materials', '*', () => all('SELECT m.id, s.name supplier FROM materials m LEFT JOIN suppliers s ON s.id=m.supplier_id ORDER BY m.category, m.name').map(m => ({ ...L.materialStock(m.id), supplier: m.supplier })));
upsert('materials', ['code', 'name', 'unit', 'category', 'supplier_id', 'lead_days', 'transport_days', 'moq', 'prepay', 'design_confirm', 'unit_cost', 'safety_stock'], W.materials);
r('POST', '/materials/:id/adjust', W.stockAdjust, ({ user, params, body }) => {
  const m = get('SELECT * FROM materials WHERE id=?', params.id); const q = Number(body.qty);
  if (!(q >= 0)) fail('Cantitate invalidă');
  run('UPDATE materials SET qty_physical=? WHERE id=?', q, m.id);
  L.audit(user.id, 'material', m.id, 'inventariere', `${m.qty_physical} → ${q} ${m.unit}${body.reason ? ' · ' + body.reason : ''}`);
  return { ok: true };
});
r('POST', '/materials/:id/release', W.lab, ({ user, params, body }) => { L.releaseBlocked(Number(params.id), body.qty ? Number(body.qty) : undefined, user); return { ok: true }; });
r('POST', '/materials/:id/block', W.lab, ({ user, params, body }) => {
  const m = L.materialStock(Number(params.id)); const q = Math.min(Number(body.qty) || 0, m.qty_physical - m.qty_blocked);
  run('UPDATE materials SET qty_blocked=qty_blocked+? WHERE id=?', q, m.id); L.audit(user.id, 'material', m.id, 'blocat de laborator', `${q} ${m.unit} · ${body.reason || ''}`); return { ok: true };
});
r('GET', '/purchases', '*', ({ q }) => all(`SELECT pu.*, m.name material, m.unit, s.name supplier, o.number FROM purchases pu JOIN materials m ON m.id=pu.material_id
  LEFT JOIN suppliers s ON s.id=pu.supplier_id LEFT JOIN orders o ON o.id=pu.order_id ${q.f === 'toate' ? '' : "WHERE pu.status NOT IN ('recepționat','anulat')"} ORDER BY pu.id DESC`));
r('POST', '/purchases', W.purchases, ({ user, body }) => {
  const m = get('SELECT * FROM materials WHERE id=?', body.material_id) || fail('Alege materialul');
  const x = run(`INSERT INTO purchases(material_id,supplier_id,qty,unit_cost,status,eta) VALUES(?,?,?,?,'planificat',?)`, m.id, body.supplier_id || m.supplier_id, Number(body.qty), m.unit_cost, body.eta || null);
  L.audit(user.id, 'purchase', Number(x.lastInsertRowid), 'creată', `${body.qty} ${m.name}`); return { id: Number(x.lastInsertRowid) };
});
r('PUT', '/purchases/:id', [...W.purchases, ...W.receive], ({ user, params, body }) => {
  if (body.status === 'recepționat') need(user, W.receive); else need(user, W.purchases);
  return L.updatePurchase(Number(params.id), body, user);
});
r('GET', '/forecast', '*', ({ q }) => {
  // prognoza achizițiilor: consum mediu lunar din ultimele 6 luni × orizont + comenzi active neacoperite
  const months = Number(q.months || 3);
  const hist = all(`SELECT i.product_id, i.qty FROM order_items i JOIN orders o ON o.id=i.order_id WHERE o.cancelled=0 AND o.order_date>=?`, addDays(today(), -183));
  const need = L.requirements(hist.map(h => ({ product_id: h.product_id, qty: h.qty })));
  return all('SELECT id FROM materials').map(m => {
    const s = L.materialStock(m.id); const monthly = (need.get(m.id) || 0) / 6; const req = Math.ceil(monthly * months);
    const toBuy = Math.max(0, req + s.safety_stock - (s.available + s.transit));
    return { id: m.id, name: s.name, unit: s.unit, monthly: Math.round(monthly), required: req, available: s.available, transit: s.transit, safety: s.safety_stock, to_buy: toBuy, value: toBuy * s.unit_cost, lead: s.lead_days + s.transport_days };
  }).sort((a, b) => b.value - a.value);
});

// ---------- producere ----------
r('GET', '/lines', '*', ({ q }) => {
  const from = q.from || addDays(today(), -3), to = addDays(from, Number(q.days || 35));
  return { from, to, lines: all('SELECT * FROM lines ORDER BY id'), bookings: all(`SELECT b.*, o.number, c.name client FROM line_bookings b LEFT JOIN orders o ON o.id=b.order_id LEFT JOIN clients c ON c.id=o.client_id WHERE end_date>=? AND start_date<=?`, from, to) };
});
r('POST', '/lines/bookings', W.lines, ({ user, body }) => {
  if (!body.line_id || !body.start_date || !body.end_date) fail('Completează linia și perioada');
  const clash = get('SELECT 1 x FROM line_bookings WHERE line_id=? AND NOT (end_date<? OR start_date>?)', body.line_id, body.start_date, body.end_date);
  if (clash) fail('Linia este ocupată în această perioadă');
  run('INSERT INTO line_bookings(line_id,order_id,start_date,end_date,note) VALUES(?,?,?,?,?)', body.line_id, body.order_id || null, body.start_date, body.end_date, body.note || 'Mentenanță');
  L.audit(user.id, 'line', Number(body.line_id), 'rezervare', `${body.start_date} → ${body.end_date} ${body.note || ''}`); return { ok: true };
});
r('DELETE', '/lines/bookings/:id', W.lines, ({ user, params }) => { run('DELETE FROM line_bookings WHERE id=?', params.id); L.audit(user.id, 'line', null, 'rezervare ștearsă', params.id); return { ok: true }; });
r('PUT', '/lines/:id', W.lines, ({ params, body }) => { run('UPDATE lines SET capacity_per_day=COALESCE(?,capacity_per_day), active=COALESCE(?,active), name=COALESCE(?,name) WHERE id=?', body.capacity_per_day ?? null, body.active ?? null, body.name ?? null, params.id); return { ok: true }; });

// ---------- sarcini ----------
r('GET', '/tasks', '*', ({ user, q }) => {
  const f = q.f || 'mele'; const T = today();
  let where = `t.status NOT IN ('executată','anulată')`, args = [];
  if (f === 'mele') { where += ' AND (t.assignee_id=? OR (t.assignee_id IS NULL AND t.role=?))'; args.push(user.id, user.role); }
  if (f === 'restante') { where += ' AND t.due<?'; args.push(T); }
  if (f === 'executate') { where = `t.status='executată'`; }
  if (q.role) { where += ' AND t.role=?'; args.push(q.role); }
  return all(`SELECT t.*, u.name assignee, o.number FROM tasks t LEFT JOIN users u ON u.id=t.assignee_id LEFT JOIN orders o ON o.id=t.order_id WHERE ${where} ORDER BY ${f === 'executate' ? 't.done_at DESC LIMIT 100' : "t.due IS NULL, t.due, CASE t.priority WHEN 'înaltă' THEN 0 ELSE 1 END"}`, ...args);
});
r('GET', '/tasks/:id', '*', ({ params }) => {
  const t = get('SELECT t.*, u.name assignee, d.name done_by_name, o.number FROM tasks t LEFT JOIN users u ON u.id=t.assignee_id LEFT JOIN users d ON d.id=t.done_by LEFT JOIN orders o ON o.id=t.order_id WHERE t.id=?', params.id) || fail('Sarcina nu există', 404);
  return { ...t, comments: all('SELECT c.*, u.name FROM task_comments c LEFT JOIN users u ON u.id=c.user_id WHERE task_id=? ORDER BY c.id', t.id),
    history: all(`SELECT a.*, u.name user FROM audit a LEFT JOIN users u ON u.id=a.user_id WHERE entity='task' AND entity_id=? ORDER BY a.id`, t.id) };
});
r('POST', '/tasks', '*', ({ user, body }) => { if (!body.title) fail('Titlul este obligatoriu'); return { id: L.createTask({ ...body, assigneeId: body.assignee_id || null, orderId: body.order_id || null, source: 'manual', createdBy: user.id }) }; });
r('POST', '/tasks/:id/complete', '*', ({ user, params, body }) => L.completeTask(Number(params.id), user.id, body.note));
r('POST', '/tasks/:id/comment', '*', ({ user, params, body }) => {
  const t = get('SELECT * FROM tasks WHERE id=?', params.id);
  run('INSERT INTO task_comments(task_id,user_id,text) VALUES(?,?,?)', params.id, user.id, body.text);
  L.audit(user.id, 'task', t.id, 'comentariu', body.text);
  if (body.problem) L.notify({ roles: ['director'], userIds: [t.created_by], text: `⚠️ Problemă la „${t.title}” (${user.name}): ${body.text}`, link: `#/sarcini/${t.id}` });
  return { ok: true };
});
r('PUT', '/tasks/:id', '*', ({ user, params, body }) => {
  for (const k of ['assignee_id', 'due', 'priority', 'role', 'title', 'details']) if (body[k] !== undefined) run(`UPDATE tasks SET ${k}=? WHERE id=?`, body[k] || null, params.id);
  L.audit(user.id, 'task', Number(params.id), 'modificată', JSON.stringify(body));
  if (body.assignee_id) L.notify({ userIds: [Number(body.assignee_id)], text: `📌 Ți-a fost atribuită o sarcină: ${get('SELECT title FROM tasks WHERE id=?', params.id).title}`, link: `#/sarcini/${params.id}`, taskId: Number(params.id) });
  return { ok: true };
});
r('GET', '/report/daily', '*', ({ user, q }) => L.dailyReport(q.user ? get('SELECT * FROM users WHERE id=?', q.user) : user));

// ---------- depozit ----------
r('GET', '/warehouse', '*', () => ({
  locations: all('SELECT * FROM locations ORDER BY hall,row,col'),
  pallets: all(`SELECT pl.*, p.name product, c.name client FROM pallets pl JOIN products p ON p.id=pl.product_id LEFT JOIN clients c ON c.id=pl.client_id WHERE pl.status='în stoc'`),
}));
r('GET', '/pallets/:code', '*', ({ params }) => {
  const p = get(`SELECT pl.*, p.name product, p.ean, c.name client, o.number FROM pallets pl JOIN products p ON p.id=pl.product_id LEFT JOIN clients c ON c.id=pl.client_id LEFT JOIN orders o ON o.id=pl.order_id WHERE pl.code=? OR pl.id=?`, params.code, params.code) || fail('Paletul nu există', 404);
  return { ...p, history: all(`SELECT a.*, u.name user FROM audit a LEFT JOIN users u ON u.id=a.user_id WHERE entity='pallet' AND details LIKE ? ORDER BY a.id`, `%${p.code}%`) };
});
r('POST', '/pallets', W.pallets, ({ user, body }) => {
  if (!body.product_id || !body.qty) fail('Completează produsul și cantitatea');
  if (body.location && get(`SELECT 1 x FROM pallets WHERE location=? AND status='în stoc'`, body.location)) fail('Poziția este ocupată');
  const code = L.nextPalletCode();
  run(`INSERT INTO pallets(code,product_id,qty,lot,prod_date,client_id,dest_country,ship_date,location) VALUES(?,?,?,?,?,?,?,?,?)`, code, body.product_id, body.qty, body.lot || '', body.prod_date || today(), body.client_id || null, body.dest_country || '', body.ship_date || null, body.location || null);
  L.audit(user.id, 'pallet', null, 'recepționat', `${code} → ${body.location || '—'}`); return { code };
});
r('POST', '/pallets/:code/move', W.pallets, ({ user, params, body }) => {
  const p = get('SELECT * FROM pallets WHERE code=?', params.code) || fail('Paletul nu există', 404);
  if (!get('SELECT 1 x FROM locations WHERE code=?', body.to)) fail('Poziția nu există');
  if (get(`SELECT 1 x FROM pallets WHERE location=? AND status='în stoc'`, body.to)) fail('Poziția destinație este ocupată');
  run('UPDATE pallets SET location=? WHERE id=?', body.to, p.id);
  L.audit(user.id, 'pallet', p.id, 'transfer', `${p.code}: ${p.location || '—'} → ${body.to}`); return { ok: true };
});
r('POST', '/pallets/:code/ship', W.pallets, ({ user, params }) => {
  const p = get('SELECT * FROM pallets WHERE code=?', params.code) || fail('Paletul nu există', 404);
  run(`UPDATE pallets SET status='expediat', location=NULL WHERE id=?`, p.id); L.audit(user.id, 'pallet', p.id, 'expediat', `${p.code} din ${p.location}`); return { ok: true };
});

// ---------- plăți ----------
r('GET', '/payments', '*', ({ q }) => all(`SELECT p.*, o.number, c.name client, m.name material FROM payments p LEFT JOIN orders o ON o.id=p.order_id LEFT JOIN clients c ON c.id=o.client_id
  LEFT JOIN purchases pu ON pu.id=p.purchase_id LEFT JOIN materials m ON m.id=pu.material_id ${q.f === 'toate' ? '' : "WHERE p.status!='achitat'"} ORDER BY p.due_date LIMIT 500`));
r('POST', '/payments/:id/pay', W.payments, ({ user, params, body }) => {
  const p = get('SELECT * FROM payments WHERE id=?', params.id) || fail('Plata nu există', 404);
  run(`UPDATE payments SET status='achitat', paid_date=? WHERE id=?`, body.date || today(), p.id);
  L.audit(user.id, 'payment', p.id, 'achitat', `${p.kind} €${p.amount}`);
  if (p.purchase_id) { const t = get(`SELECT id FROM tasks WHERE key=? AND status!='executată'`, `prepay:${p.purchase_id}`); if (t) L.completeTask(t.id, user.id, 'Preplată efectuată');
    L.notify({ roles: ['logistica'], text: `💳 Preplata pentru achiziția #${p.purchase_id} a fost efectuată. Poți transmite comanda furnizorului.`, link: '#/achizitii' }); }
  return { ok: true };
});
r('GET', '/cashflow', '*', () => {
  const T = today(); const weeks = [];
  for (let w = 0; w < 12; w++) {
    const a = addDays(T, w * 7), b = addDays(a, 6);
    const inn = get(`SELECT COALESCE(SUM(amount),0) s FROM payments WHERE direction='in' AND status!='achitat' AND due_date BETWEEN ? AND ?`, w ? a : '0000', b).s;
    const out = get(`SELECT COALESCE(SUM(amount),0) s FROM payments WHERE direction='out' AND status!='achitat' AND due_date BETWEEN ? AND ?`, w ? a : '0000', b).s
      + get(`SELECT COALESCE(SUM(qty*unit_cost),0) s FROM purchases WHERE status IN ('comandat','în transport') AND COALESCE(eta,?) BETWEEN ? AND ?`, T, w ? a : '0000', b).s;
    weeks.push({ from: a, in: inn, out, net: inn - out });
  }
  return weeks;
});

// ---------- statistici, notificări, audit ----------
r('GET', '/analytics', '*', ({ q }) => L.analytics(Number(q.months || 12)));
r('GET', '/notifications', '*', ({ user }) => all('SELECT * FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT 50', user.id));
r('POST', '/notifications/read', '*', ({ user }) => { run('UPDATE notifications SET read=1 WHERE user_id=?', user.id); return { ok: true }; });
r('GET', '/audit', ['director'], ({ q }) => all(`SELECT a.*, u.name user FROM audit a LEFT JOIN users u ON u.id=a.user_id ${q.entity ? 'WHERE a.entity=?' : ''} ORDER BY a.id DESC LIMIT 300`, ...(q.entity ? [q.entity] : [])));

// ---------- AI ----------
r('POST', '/ai/ask', '*', async ({ user, body }) => {
  if (!body.question) fail('Scrie o întrebare');
  const out = await askAI(body.question, user, body.history || []);
  L.audit(user.id, 'ai', null, 'întrebare', body.question.slice(0, 300));
  return out;
});

// ---------- setări & utilizatori ----------
r('GET', '/settings', ['director'], () => ({
  tg_token_set: !!setting('tg_token'), tg_bot_username: setting('tg_bot_username'), telegram: telegramStatus(),
  ai_key_set: !!(setting('anthropic_api_key') || process.env.ANTHROPIC_API_KEY), ai_model: setting('ai_model', 'claude-fable-5-2'),
  daily_report_time: setting('daily_report_time', '07:45'),
  users: all('SELECT id,name,username,role,active,telegram_chat_id IS NOT NULL AS tg, link_code FROM users ORDER BY role,name'),
}));
r('PUT', '/settings', ['director'], ({ user, body }) => {
  if (body.tg_token !== undefined) { setSetting('tg_token', body.tg_token.trim()); restartTelegram(); }
  if (body.anthropic_api_key !== undefined) setSetting('anthropic_api_key', body.anthropic_api_key.trim());
  if (body.ai_model) setSetting('ai_model', body.ai_model);
  if (body.daily_report_time) setSetting('daily_report_time', body.daily_report_time);
  L.audit(user.id, 'settings', null, 'modificate', Object.keys(body).join(', '));
  return { ok: true };
});
r('POST', '/users', ['director'], ({ user, body }) => {
  if (!body.username || !body.password || String(body.password).length < 8) fail('Utilizator și parolă (min. 8 caractere) obligatorii');
  const x = run('INSERT INTO users(name,username,role,pass_hash,link_code) VALUES(?,?,?,?,?)', body.name, body.username.toLowerCase(), body.role, hashPass(body.password), randomBytes(3).toString('hex').toUpperCase());
  L.audit(user.id, 'user', Number(x.lastInsertRowid), 'creat', body.username); return { ok: true };
});
r('PUT', '/users/:id', ['director'], ({ user, params, body }) => {
  for (const k of ['name', 'role', 'active']) if (body[k] !== undefined) run(`UPDATE users SET ${k}=? WHERE id=?`, body[k], params.id);
  if (body.password) { if (body.password.length < 8) fail('Parola: minim 8 caractere'); run('UPDATE users SET pass_hash=? WHERE id=?', hashPass(body.password), params.id); }
  L.audit(user.id, 'user', Number(params.id), 'modificat', Object.keys(body).filter(k => k !== 'password').join(', ')); return { ok: true };
});
