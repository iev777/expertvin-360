// Baza de date EXPERTVIN 360 – SQLite (node:sqlite), schema + date inițiale demonstrative
import { DatabaseSync } from 'node:sqlite';
import { scryptSync, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const DATA_DIR = process.env.EV_DATA_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(path.join(DATA_DIR, 'uploads'), { recursive: true });
export const DB_PATH = path.join(DATA_DIR, 'expertvin.db');

const fresh = !fs.existsSync(DB_PATH);
export const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;');

export const all = (sql, ...p) => db.prepare(sql).all(...p);
export const get = (sql, ...p) => db.prepare(sql).get(...p);
export const run = (sql, ...p) => db.prepare(sql).run(...p);
export function tx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; }
  catch (e) { db.exec('ROLLBACK'); throw e; }
}

export function hashPass(p) {
  const salt = randomBytes(16).toString('hex');
  return salt + ':' + scryptSync(p, salt, 32).toString('hex');
}
export function checkPass(p, h) {
  if (!h) return false;
  const [salt, hash] = h.split(':');
  return scryptSync(p, salt, 32).toString('hex') === hash;
}

export const ROLES = {
  director: 'Director', vanzari: 'Manager vânzări', logistica: 'Logistică', tehnolog: 'Tehnolog',
  laborator: 'Laborator', depozit: 'Depozit', contabilitate: 'Contabilitate', producere: 'Producere',
};

export const STAGES = [
  ['Comandă înregistrată', 'vanzari'],
  ['Condiții comerciale confirmate', 'director'],
  ['Avans recepționat', 'contabilitate'],
  ['Verificarea materialelor', 'depozit'],
  ['Confirmarea designului', 'vanzari'],
  ['Achiziția materialelor', 'logistica'],
  ['Verificarea vinului și cupajului', 'laborator'],
  ['Îmbuteliere și ambalare', 'producere'],
  ['Control final și eliberarea lotului', 'laborator'],
  ['Recepția produsului finit', 'depozit'],
  ['Documente și încărcare', 'logistica'],
];

db.exec(`
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, name TEXT, username TEXT UNIQUE, role TEXT, pass_hash TEXT,
  telegram_chat_id TEXT, link_code TEXT, active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS clients(id INTEGER PRIMARY KEY, name TEXT, country TEXT, flag TEXT, contact TEXT, email TEXT, phone TEXT,
  payment_terms TEXT, incoterms TEXT, manager_id INTEGER, notes TEXT, created_at TEXT DEFAULT (date('now')));
CREATE TABLE IF NOT EXISTS suppliers(id INTEGER PRIMARY KEY, name TEXT, country TEXT, contact TEXT, phone TEXT, email TEXT, notes TEXT);
CREATE TABLE IF NOT EXISTS materials(id INTEGER PRIMARY KEY, code TEXT UNIQUE, name TEXT, unit TEXT, category TEXT, supplier_id INTEGER,
  lead_days INTEGER DEFAULT 7, transport_days INTEGER DEFAULT 2, moq REAL DEFAULT 0, prepay INTEGER DEFAULT 0, design_confirm INTEGER DEFAULT 0,
  unit_cost REAL DEFAULT 0, safety_stock REAL DEFAULT 0, qty_physical REAL DEFAULT 0, qty_blocked REAL DEFAULT 0);
CREATE TABLE IF NOT EXISTS products(id INTEGER PRIMARY KEY, code TEXT UNIQUE, ean TEXT, name TEXT, volume REAL, style TEXT, category TEXT,
  bottles_per_box INTEGER DEFAULT 6, boxes_per_pallet INTEGER DEFAULT 80, price REAL, specs TEXT, lines TEXT, active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS bom(id INTEGER PRIMARY KEY, product_id INTEGER, material_id INTEGER, qty REAL, per TEXT DEFAULT 'bottle', waste_pct REAL DEFAULT 0);
CREATE TABLE IF NOT EXISTS lines(id INTEGER PRIMARY KEY, name TEXT, capacity_per_day INTEGER, active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS line_bookings(id INTEGER PRIMARY KEY, line_id INTEGER, order_id INTEGER, start_date TEXT, end_date TEXT, note TEXT);
CREATE TABLE IF NOT EXISTS orders(id INTEGER PRIMARY KEY, number TEXT UNIQUE, client_id INTEGER, manager_id INTEGER, order_date TEXT, deadline TEXT,
  incoterms TEXT, payment_terms TEXT, advance_pct REAL DEFAULT 30, currency TEXT DEFAULT 'EUR', notes TEXT, design_confirmed INTEGER DEFAULT 0,
  lot TEXT, planned_ready TEXT, cancelled INTEGER DEFAULT 0, created_at TEXT DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS order_items(id INTEGER PRIMARY KEY, order_id INTEGER, product_id INTEGER, qty INTEGER, price REAL, shipped INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS order_stages(id INTEGER PRIMARY KEY, order_id INTEGER, idx INTEGER, name TEXT, role TEXT, done INTEGER DEFAULT 0,
  done_by INTEGER, done_at TEXT, note TEXT);
CREATE TABLE IF NOT EXISTS reservations(id INTEGER PRIMARY KEY, order_id INTEGER, material_id INTEGER, qty REAL, UNIQUE(order_id, material_id));
CREATE TABLE IF NOT EXISTS purchases(id INTEGER PRIMARY KEY, material_id INTEGER, supplier_id INTEGER, order_id INTEGER, qty REAL, unit_cost REAL,
  status TEXT DEFAULT 'planificat', eta TEXT, created_at TEXT DEFAULT (date('now')), received_at TEXT, received_blocked INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS payments(id INTEGER PRIMARY KEY, order_id INTEGER, purchase_id INTEGER, direction TEXT, kind TEXT, amount REAL,
  due_date TEXT, paid_date TEXT, status TEXT DEFAULT 'în așteptare', note TEXT);
CREATE TABLE IF NOT EXISTS documents(id INTEGER PRIMARY KEY, order_id INTEGER, type TEXT, filename TEXT, stored TEXT, uploaded_by INTEGER,
  uploaded_at TEXT DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS tasks(id INTEGER PRIMARY KEY, title TEXT, details TEXT, order_id INTEGER, role TEXT, assignee_id INTEGER, due TEXT,
  status TEXT DEFAULT 'deschisă', priority TEXT DEFAULT 'normală', source TEXT DEFAULT 'manual', key TEXT UNIQUE, created_by INTEGER,
  created_at TEXT DEFAULT (datetime('now')), done_at TEXT, done_by INTEGER, last_reminder TEXT, escalated INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS task_comments(id INTEGER PRIMARY KEY, task_id INTEGER, user_id INTEGER, text TEXT, at TEXT DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS locations(code TEXT PRIMARY KEY, hall TEXT, row TEXT, col INTEGER);
CREATE TABLE IF NOT EXISTS pallets(id INTEGER PRIMARY KEY, code TEXT UNIQUE, product_id INTEGER, qty INTEGER, lot TEXT, prod_date TEXT,
  client_id INTEGER, order_id INTEGER, dest_country TEXT, ship_date TEXT, location TEXT, status TEXT DEFAULT 'în stoc');
CREATE TABLE IF NOT EXISTS samples(id INTEGER PRIMARY KEY, client_id INTEGER, prospect TEXT, product_id INTEGER, qty INTEGER, sent_date TEXT,
  status TEXT DEFAULT 'expediată', notes TEXT);
CREATE TABLE IF NOT EXISTS notifications(id INTEGER PRIMARY KEY, user_id INTEGER, text TEXT, link TEXT, task_id INTEGER, at TEXT DEFAULT (datetime('now')),
  read INTEGER DEFAULT 0, tg_sent INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY, user_id INTEGER, entity TEXT, entity_id INTEGER, action TEXT, details TEXT,
  at TEXT DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT);
`);

export const setting = (k, d = '') => get('SELECT value FROM settings WHERE key=?', k)?.value ?? d;
export const setSetting = (k, v) => run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, String(v));

export const today = () => new Date().toISOString().slice(0, 10);
export const addDays = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + Math.round(n)); return x.toISOString().slice(0, 10); };
export const diffDays = (a, b) => Math.round((new Date(a + 'T12:00:00Z') - new Date(b + 'T12:00:00Z')) / 864e5);

if (fresh || !get('SELECT 1 AS x FROM users LIMIT 1')) seed();

function seed() {
  const demo = process.env.EV_DEMO_PASSWORD || 'expertvin360';
  tx(() => {
    const T = today();
    const U = [
      ['Alexandru', 'alexandru', 'director'], ['Constantin', 'constantin', 'vanzari'], ['Maria', 'maria', 'vanzari'],
      ['Anna', 'anna', 'logistica'], ['Ecaterina', 'ecaterina', 'tehnolog'], ['Valentina', 'valentina', 'laborator'],
      ['Ion', 'ion', 'depozit'], ['Elena', 'elena', 'contabilitate'], ['Victor', 'victor', 'producere'],
    ];
    for (const u of U) run('INSERT INTO users(name,username,role,pass_hash,link_code) VALUES(?,?,?,?,?)', u[0], u[1], u[2], hashPass(demo), randomBytes(3).toString('hex').toUpperCase());

    const C = [
      ['Lech-Pol', 'Polonia', '🇵🇱', 2], ['Select Food', 'Serbia', '🇷🇸', 2], ['GIV CZ', 'Cehia', '🇨🇿', 3],
      ['Celestial', 'Canada', '🇨🇦', 3], ['Liberty Wines US', 'SUA', '🇺🇸', 2], ['K-Drinks', 'Coreea de Sud', '🇰🇷', 3], ['Baltic Trade', 'Lituania', '🇱🇹', 2],
    ];
    for (const c of C) run('INSERT INTO clients(name,country,flag,manager_id,payment_terms,incoterms) VALUES(?,?,?,?,?,?)', c[0], c[1], c[2], c[3], '30% / 70%', 'EXW Cojușna');

    const S = [['Tipografia PrintLab', 'Moldova'], ['Sticlăria Glass Co', 'Ucraina'], ['Corks Iberia', 'Portugalia'], ['Cartonaj Pack', 'Moldova'], ['Paleți Lemn SRL', 'Moldova'], ['Vinăria proprie', 'Moldova']];
    for (const s of S) run('INSERT INTO suppliers(name,country) VALUES(?,?)', s[0], s[1]);

    // code, name, unit, cat, supplier, lead, transport, moq, prepay, design, cost, safety, physical
    const M = [
      ['STC-075', 'Sticlă 0,75 L spumant', 'buc', 'Sticle', 2, 10, 4, 5000, 0, 0, 0.32, 3000, 12000],
      ['SLV-GLD', 'Sleeve Sobranie Gold', 'buc', 'Etichete', 1, 14, 3, 2000, 1, 1, 0.06, 0, 1000],
      ['SLV-SLV', 'Sleeve Sobranie Silver', 'buc', 'Etichete', 1, 14, 3, 2000, 1, 1, 0.06, 0, 6000],
      ['ETC-KUP', 'Etichetă Kupinovo', 'buc', 'Etichete', 1, 12, 2, 2000, 1, 1, 0.04, 0, 9000],
      ['ETC-DKL', 'Etichetă Daddy Kool', 'buc', 'Etichete', 1, 12, 2, 2000, 1, 1, 0.04, 0, 7000],
      ['ETC-DRF', 'Etichetă Dragon Fire', 'buc', 'Etichete', 1, 14, 3, 2000, 1, 1, 0.05, 0, 500],
      ['ETC-CRB', 'Etichetă Crazy Bee', 'buc', 'Etichete', 1, 12, 2, 2000, 1, 1, 0.04, 0, 8000],
      ['DOP-SPM', 'Dop spumant', 'buc', 'Dopuri', 3, 15, 6, 10000, 0, 0, 0.09, 3000, 8000],
      ['DOP-FIL', 'Capac filetat', 'buc', 'Dopuri', 3, 10, 6, 10000, 0, 0, 0.03, 3000, 15000],
      ['MZL-STD', 'Muzlet', 'buc', 'Dopuri', 3, 12, 6, 10000, 0, 0, 0.03, 3000, 7500],
      ['CUT-6', 'Cutie carton 6 sticle', 'buc', 'Ambalaj', 4, 5, 1, 500, 0, 0, 0.45, 300, 1600],
      ['PAL-EUR', 'Palet EUR', 'buc', 'Ambalaj', 5, 3, 1, 20, 0, 0, 9, 20, 85],
      ['VIN-SPM', 'Vin spumant de bază', 'L', 'Vin', 6, 0, 0, 0, 0, 0, 0.9, 2000, 7000],
      ['VIN-LIN', 'Vin liniștit', 'L', 'Vin', 6, 0, 0, 0, 0, 0, 0.8, 2000, 15000],
      ['SPR-BAZ', 'Bază spirtoasă', 'L', 'Vin', 6, 0, 0, 0, 0, 0, 1.6, 500, 4000],
    ];
    for (const m of M) run(`INSERT INTO materials(code,name,unit,category,supplier_id,lead_days,transport_days,moq,prepay,design_confirm,unit_cost,safety_stock,qty_physical)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`, ...m);
    const mid = code => get('SELECT id FROM materials WHERE code=?', code).id;

    // code, ean, name, vol, style, category, price, lines, specific materials
    const P = [
      ['SV-GLD-075', '4840000000011', 'Sobranie Vinodelov Gold', 0.75, 'Extra Dry', 'Vinuri spumante', 5.0, '1,2', ['SLV-GLD', 'DOP-SPM', 'MZL-STD', 'VIN-SPM']],
      ['SV-SLV-075', '4840000000028', 'Sobranie Vinodelov Silver', 0.75, 'Brut', 'Vinuri spumante', 4.8, '1,2', ['SLV-SLV', 'DOP-SPM', 'MZL-STD', 'VIN-SPM']],
      ['KUP-075', '4840000000035', 'Kupinovo', 0.75, 'Demisec', 'Vinuri liniștite', 3.6, '3,4', ['ETC-KUP', 'DOP-FIL', 'VIN-LIN']],
      ['DKL-075', '4840000000042', 'Daddy Kool', 0.75, 'Cocktail', 'Cocktailuri', 3.2, '5,6', ['ETC-DKL', 'DOP-FIL', 'VIN-LIN']],
      ['DRF-075', '4840000000059', 'Dragon Fire', 0.75, 'Spirtoasă', 'Băuturi spirtoase', 6.5, '7', ['ETC-DRF', 'DOP-FIL', 'SPR-BAZ']],
      ['CRB-075', '4840000000066', 'Crazy Bee', 0.75, 'Fără alcool', 'Fără alcool', 2.4, '5,6,8', ['ETC-CRB', 'DOP-FIL']],
    ];
    for (const p of P) {
      const r = run('INSERT INTO products(code,ean,name,volume,style,category,price,lines,specs) VALUES(?,?,?,?,?,?,?,?,?)',
        p[0], p[1], p[2], p[3], p[4], p[5], p[6], p[7], `${p[2]} ${p[4]}, ${p[3]} L`);
      const pid = r.lastInsertRowid;
      run('INSERT INTO bom(product_id,material_id,qty,per) VALUES(?,?,1,?)', pid, mid('STC-075'), 'bottle');
      for (const c of p[8]) run('INSERT INTO bom(product_id,material_id,qty,per) VALUES(?,?,?,?)', pid, mid(c), c.startsWith('VIN') || c.startsWith('SPR') ? 0.75 : 1, 'bottle');
      run('INSERT INTO bom(product_id,material_id,qty,per) VALUES(?,?,1,?)', pid, mid('CUT-6'), 'box');
      run('INSERT INTO bom(product_id,material_id,qty,per) VALUES(?,?,1,?)', pid, mid('PAL-EUR'), 'pallet');
    }

    for (let i = 1; i <= 8; i++) run('INSERT INTO lines(name,capacity_per_day) VALUES(?,?)', `Linia ${i}`, [2400, 2400, 3000, 3000, 2800, 2800, 2000, 3500][i - 1]);
    for (const h of ['H1', 'H2']) for (const r of 'ABCD') for (let c = 1; c <= 8; c++) run('INSERT INTO locations(code,hall,row,col) VALUES(?,?,?,?)', `${h}-${r}${String(c).padStart(2, '0')}`, h, r, c);

    // istoric de vânzări (comenzi livrate, ultimele 12 luni) – pentru statistici
    const prods = all('SELECT id, price FROM products');
    const clients = all('SELECT id, manager_id FROM clients');
    let n = 1;
    const year = new Date().getFullYear();
    for (let m = 11; m >= 1; m--) {
      for (let k = 0; k < 3; k++) {
        const d = new Date(); d.setMonth(d.getMonth() - m); d.setDate(3 + k * 8);
        const od = d.toISOString().slice(0, 10);
        const cl = clients[(m * 3 + k) % clients.length];
        const number = `EV-${year - 1}-${String(n++).padStart(3, '0')}`;
        const o = run(`INSERT INTO orders(number,client_id,manager_id,order_date,deadline,incoterms,payment_terms,design_confirmed,lot,planned_ready)
          VALUES(?,?,?,?,?,?,?,1,?,?)`, number, cl.id, cl.manager_id, od, addDays(od, 30), 'EXW Cojușna', '30% / 70%', 'L' + od.replace(/-/g, ''), addDays(od, 28));
        const oid = o.lastInsertRowid;
        const p = prods[(m + k) % prods.length];
        const qty = 2400 + ((m * 7 + k * 5) % 9) * 1200;
        run('INSERT INTO order_items(order_id,product_id,qty,price,shipped) VALUES(?,?,?,?,?)', oid, p.id, qty, p.price, qty);
        STAGES.forEach((s, i) => run('INSERT INTO order_stages(order_id,idx,name,role,done,done_at) VALUES(?,?,?,?,1,?)', oid, i + 1, s[0], s[1], addDays(od, i * 2)));
        const val = qty * p.price;
        run(`INSERT INTO payments(order_id,direction,kind,amount,due_date,paid_date,status) VALUES(?,?,?,?,?,?,'achitat')`, oid, 'in', 'avans', val * 0.3, addDays(od, 3), addDays(od, 3));
        const late = m === 1 && k === 2;
        run(`INSERT INTO payments(order_id,direction,kind,amount,due_date,paid_date,status) VALUES(?,?,?,?,?,?,?)`, oid, 'in', 'sold', val * 0.7, addDays(od, 45),
          late ? null : addDays(od, 44), late ? 'în așteptare' : 'achitat');
      }
    }
    setSetting('order_seq', 0);
    setSetting('daily_report_time', '07:45');
    setSetting('ai_model', 'claude-fable-5-2');
    run(`INSERT INTO samples(prospect,product_id,qty,sent_date,notes) VALUES('Nordic Spirits AB (Suedia)',5,6,?,'Mostre Dragon Fire pentru degustare')`, addDays(T, -10));
  });
  console.log(`[seed] Date inițiale create. Parola demo pentru toți utilizatorii: setată prin EV_DEMO_PASSWORD (implicit vezi README).`);
}
