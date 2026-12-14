// Reguli de business exacte: stocuri, rezervări, necesar, termene, etape, sarcini, alerte.
// AI-ul NU calculează aceste valori – doar le citește.
import { all, get, run, tx, today, addDays, diffDays, STAGES, ROLES, setting, setSetting } from './db.js';

export class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const fail = (msg, status = 400) => { throw new HttpError(status, msg); };

// ---------- audit & notificări ----------
export function audit(userId, entity, entityId, action, details = '') {
  run('INSERT INTO audit(user_id,entity,entity_id,action,details) VALUES(?,?,?,?,?)', userId ?? null, entity, entityId ?? null, action,
    typeof details === 'string' ? details : JSON.stringify(details));
}
export function notify({ userIds = [], roles = [], text, link = '', taskId = null }) {
  const ids = new Set(userIds.filter(Boolean));
  for (const r of roles) for (const u of all('SELECT id FROM users WHERE role=? AND active=1', r)) ids.add(u.id);
  for (const id of ids) run('INSERT INTO notifications(user_id,text,link,task_id) VALUES(?,?,?,?)', id, text, link, taskId);
}

// ---------- sarcini ----------
export function createTask({ title, details = '', orderId = null, role = null, assigneeId = null, due = null, priority = 'normală', source = 'auto', key = null, createdBy = null }) {
  if (key) {
    const ex = get('SELECT id, status FROM tasks WHERE key=?', key);
    if (ex) return ex.id;
  }
  const r = run(`INSERT INTO tasks(title,details,order_id,role,assignee_id,due,priority,source,key,created_by) VALUES(?,?,?,?,?,?,?,?,?,?)`,
    title, details, orderId, role, assigneeId, due, priority, source, key, createdBy);
  const id = Number(r.lastInsertRowid);
  audit(createdBy, 'task', id, 'creată', title);
  notify({ userIds: [assigneeId], roles: assigneeId ? [] : [role].filter(Boolean), text: `📌 Sarcină nouă: ${title}${due ? ` · până la ${fmtD(due)}` : ''}${details ? `\n${details}` : ''}`, link: `#/sarcini/${id}`, taskId: id });
  return id;
}
export function completeTask(id, userId, note = '') {
  const t = get('SELECT * FROM tasks WHERE id=?', id) || fail('Sarcina nu există', 404);
  if (t.status === 'executată') return t;
  run(`UPDATE tasks SET status='executată', done_at=datetime('now'), done_by=? WHERE id=?`, userId, id);
  if (note) run('INSERT INTO task_comments(task_id,user_id,text) VALUES(?,?,?)', id, userId, note);
  audit(userId, 'task', id, 'executată', note || t.title);
  return get('SELECT * FROM tasks WHERE id=?', id);
}
const closeTaskByKey = (key, userId) => { const t = get(`SELECT id FROM tasks WHERE key=? AND status!='executată'`, key); if (t) completeTask(t.id, userId); };
export const fmtD = d => d ? d.split('-').reverse().join('.') : '';

// ---------- produse & materiale ----------
export function productUnitCost(pid) {
  const p = get('SELECT * FROM products WHERE id=?', pid);
  let c = 0;
  for (const b of all('SELECT b.*, m.unit_cost FROM bom b JOIN materials m ON m.id=b.material_id WHERE product_id=?', pid)) {
    const mult = b.per === 'bottle' ? 1 : b.per === 'box' ? 1 / p.bottles_per_box : 1 / (p.bottles_per_box * p.boxes_per_pallet);
    c += b.qty * mult * (1 + b.waste_pct / 100) * b.unit_cost;
  }
  return c + 0.35; // + cost manoperă/energie per sticlă (configurabil ulterior)
}
export function packaging(p, qty) {
  const boxes = Math.ceil(qty / p.bottles_per_box);
  return { boxes, pallets: Math.ceil(boxes / p.boxes_per_pallet) };
}
export function requirements(items) {
  const need = new Map();
  for (const it of items) {
    const p = get('SELECT * FROM products WHERE id=?', it.product_id);
    const { boxes, pallets } = packaging(p, it.qty);
    for (const b of all('SELECT * FROM bom WHERE product_id=?', it.product_id)) {
      const base = b.per === 'bottle' ? it.qty : b.per === 'box' ? boxes : pallets;
      need.set(b.material_id, (need.get(b.material_id) || 0) + Math.ceil(base * b.qty * (1 + b.waste_pct / 100)));
    }
  }
  return need;
}
export function materialStock(mid) {
  const m = get('SELECT * FROM materials WHERE id=?', mid);
  const reserved = get('SELECT COALESCE(SUM(qty),0) s FROM reservations WHERE material_id=?', mid).s;
  const transit = get(`SELECT COALESCE(SUM(qty),0) s FROM purchases WHERE material_id=? AND status IN ('comandat','în transport')`, mid).s;
  const planned = get(`SELECT COALESCE(SUM(qty),0) s FROM purchases WHERE material_id=? AND status='planificat'`, mid).s;
  return { ...m, reserved, transit, planned, available: m.qty_physical - m.qty_blocked - reserved };
}
export function checkOrder(oid) {
  const items = all('SELECT * FROM order_items WHERE order_id=?', oid);
  const rows = [];
  for (const [mid, need] of requirements(items)) {
    const s = materialStock(mid);
    const resThis = get('SELECT COALESCE(SUM(qty),0) s FROM reservations WHERE order_id=? AND material_id=?', oid, mid).s;
    const incoming = get(`SELECT COALESCE(SUM(qty),0) s FROM purchases WHERE order_id=? AND material_id=? AND status!='recepționat'`, oid, mid).s;
    const shortage = Math.max(0, need - resThis - Math.max(0, s.available));
    rows.push({ material_id: mid, code: s.code, name: s.name, unit: s.unit, physical: s.qty_physical, blocked: s.qty_blocked,
      reserved_other: s.reserved - resThis, reserved_this: resThis, available: s.available, need, shortage, incoming, uncovered: Math.max(0, shortage - incoming) });
  }
  return rows;
}
export function quickCheck(items) {
  const rows = [];
  for (const [mid, need] of requirements(items)) {
    const s = materialStock(mid);
    rows.push({ material_id: mid, name: s.name, unit: s.unit, available: s.available, transit: s.transit, need, shortage: Math.max(0, need - Math.max(0, s.available)) });
  }
  return rows;
}

// ---------- planificare & termene ----------
function materialEta(m, shortage, designOk, purchases) {
  if (shortage <= 0) return { date: today(), why: 'în stoc' };
  let best = null;
  for (const p of purchases) if (p.material_id === m.id && p.status !== 'recepționat') {
    const d = p.eta || addDays(today(), (m.design_confirm && !designOk ? 2 : 0) + m.lead_days + m.transport_days);
    if (!best || d > best) best = d;
  }
  if (best) return { date: best, why: 'achiziție în curs' };
  const days = (m.design_confirm && !designOk ? 2 : 0) + m.lead_days + m.transport_days + (m.prepay ? 1 : 0);
  return { date: addDays(today(), days), why: `${m.design_confirm && !designOk ? 'design 2z + ' : ''}fabricare ${m.lead_days}z + transport ${m.transport_days}z${m.prepay ? ' + preplată 1z' : ''}` };
}
export function findLineSlot(lineIds, from, days, excludeOrder = null) {
  let best = null;
  for (const lid of lineIds) {
    const line = get('SELECT * FROM lines WHERE id=? AND active=1', lid); if (!line) continue;
    const bk = all('SELECT * FROM line_bookings WHERE line_id=? AND (order_id IS NULL OR order_id!=?) AND end_date>=? ORDER BY start_date', lid, excludeOrder ?? -1, from);
    let start = from;
    for (const b of bk) {
      const end = addDays(start, days - 1);
      if (end < b.start_date) break;
      if (b.end_date >= start) start = addDays(b.end_date, 1);
    }
    if (!best || start < best.start) best = { line_id: lid, line: line.name, start, end: addDays(start, days - 1), capacity: line.capacity_per_day };
  }
  return best;
}
export function plan({ items, designOk = false, orderId = null, deadline = null }) {
  const rows = orderId ? checkOrder(orderId) : quickCheck(items);
  const purchases = orderId ? all('SELECT * FROM purchases WHERE order_id=?', orderId) : [];
  const mats = [];
  let matReady = today();
  for (const r of rows) {
    const m = get('SELECT * FROM materials WHERE id=?', r.material_id);
    const e = materialEta(m, r.shortage, designOk, purchases);
    mats.push({ name: m.name, shortage: r.shortage, eta: e.date, why: e.why });
    if (e.date > matReady) matReady = e.date;
  }
  const total = items.reduce((a, i) => a + i.qty, 0);
  const p = get('SELECT * FROM products WHERE id=?', items[0].product_id);
  const lineIds = (p.lines || '').split(',').map(Number).filter(Boolean);
  const cap = Math.min(...lineIds.map(l => get('SELECT capacity_per_day c FROM lines WHERE id=?', l)?.c || 2000));
  const prodDays = Math.max(1, Math.ceil(total / cap));
  const slot = findLineSlot(lineIds, addDays(matReady, 1), prodDays, orderId) || { line: '—', start: addDays(matReady, 1), end: addDays(matReady, prodDays) };
  const labDay = addDays(slot.end, 1);
  const ready = labDay;
  return { materials: mats, materials_ready: matReady, line: slot, prod_days: prodDays, lab_day: labDay, ready,
    days_total: diffDays(ready, today()), deadline, delay: deadline ? Math.max(0, diffDays(ready, deadline)) : 0, slack: deadline ? diffDays(deadline, ready) : null };
}
export function replan(oid) {
  const o = get('SELECT * FROM orders WHERE id=?', oid);
  const cur = currentStage(oid);
  if (!cur || cur.idx > 8 || o.cancelled) return null;
  const items = all('SELECT product_id, qty FROM order_items WHERE order_id=?', oid);
  if (!items.length) return null;
  const pl = plan({ items, designOk: !!o.design_confirmed, orderId: oid, deadline: o.deadline });
  run('UPDATE orders SET planned_ready=? WHERE id=?', pl.ready, oid);
  return pl;
}
export function bookLine(oid, userId) {
  const pl = replan(oid); if (!pl || !pl.line.line_id) return null;
  run('DELETE FROM line_bookings WHERE order_id=?', oid);
  const o = get('SELECT number FROM orders WHERE id=?', oid);
  run('INSERT INTO line_bookings(line_id,order_id,start_date,end_date,note) VALUES(?,?,?,?,?)', pl.line.line_id, oid, pl.line.start, pl.line.end, o.number);
  audit(userId, 'order', oid, 'linie rezervată', `${pl.line.line} ${pl.line.start} → ${pl.line.end}`);
  return pl;
}

// ---------- comenzi ----------
export const currentStage = oid => get('SELECT * FROM order_stages WHERE order_id=? AND done=0 ORDER BY idx LIMIT 1', oid);
export function orderValue(oid) { return get('SELECT COALESCE(SUM(qty*price),0) v FROM order_items WHERE order_id=?', oid).v; }
export function orderCost(oid) { return all('SELECT * FROM order_items WHERE order_id=?', oid).reduce((a, i) => a + i.qty * productUnitCost(i.product_id), 0); }
export function orderStatus(o) {
  if (o.cancelled) return { label: 'Anulată', tone: 'muted', progress: 0 };
  const done = get('SELECT COUNT(*) c FROM order_stages WHERE order_id=? AND done=1', o.id).c;
  const cur = currentStage(o.id);
  const progress = Math.round(done / STAGES.length * 100);
  if (!cur) return { label: 'Livrată', tone: 'ok', progress: 100 };
  const risk = o.planned_ready && o.deadline && o.planned_ready > o.deadline;
  let label, tone = risk ? 'bad' : 'wine';
  if (cur.idx <= 2) label = 'Confirmare condiții';
  else if (cur.idx === 3) label = 'Așteaptă avans';
  else if (cur.idx <= 6) {
    const short = cur.idx >= 4 && checkOrder(o.id).some(r => r.shortage > 0);
    label = short ? 'Așteaptă materiale' : cur.idx === 5 ? 'Confirmare design' : 'Pregătire producere'; if (short) tone = 'warn';
  } else if (cur.idx <= 8) label = 'În producere';
  else if (cur.idx === 9) label = 'Control laborator';
  else if (cur.idx === 10) label = 'Recepție depozit';
  else { label = 'Gata de încărcare'; tone = 'ok'; }
  if (risk) tone = 'bad';
  return { label, tone, progress, stage: cur.idx, risk: !!risk };
}
export function nextOrderNumber(date) {
  const y = date.slice(0, 4);
  const last = get(`SELECT number FROM orders WHERE number LIKE ? ORDER BY number DESC LIMIT 1`, `EV-${y}-%`);
  const n = last ? parseInt(last.number.split('-')[2]) + 1 : 1;
  return `EV-${y}-${String(n).padStart(3, '0')}`;
}
export function createOrder(d, user) {
  if (!d.client_id) fail('Alege clientul');
  const items = (d.items || []).filter(i => i.product_id && i.qty > 0);
  if (!items.length) fail('Adaugă cel puțin un produs');
  return tx(() => {
    const od = d.order_date || today();
    const number = nextOrderNumber(od);
    const cl = get('SELECT * FROM clients WHERE id=?', d.client_id);
    const r = run(`INSERT INTO orders(number,client_id,manager_id,order_date,deadline,incoterms,payment_terms,advance_pct,notes) VALUES(?,?,?,?,?,?,?,?,?)`,
      number, d.client_id, d.manager_id || (user.role === 'vanzari' ? user.id : cl.manager_id), od, d.deadline || addDays(od, 30),
      d.incoterms || cl.incoterms || 'EXW Cojușna', d.payment_terms || cl.payment_terms || '30% / 70%', d.advance_pct ?? 30, d.notes || '');
    const oid = Number(r.lastInsertRowid);
    for (const i of items) {
      const p = get('SELECT price FROM products WHERE id=?', i.product_id);
      run('INSERT INTO order_items(order_id,product_id,qty,price) VALUES(?,?,?,?)', oid, i.product_id, Math.round(i.qty), i.price || p.price);
    }
    STAGES.forEach((s, i) => run('INSERT INTO order_stages(order_id,idx,name,role) VALUES(?,?,?,?)', oid, i + 1, s[0], s[1]));
    run(`UPDATE order_stages SET done=1, done_by=?, done_at=datetime('now') WHERE order_id=? AND idx=1`, user.id, oid);
    const val = orderValue(oid), adv = (d.advance_pct ?? 30) / 100;
    if (adv > 0) run(`INSERT INTO payments(order_id,direction,kind,amount,due_date) VALUES(?,?,?,?,?)`, oid, 'in', 'avans', +(val * adv).toFixed(2), addDays(od, 5));
    run(`INSERT INTO payments(order_id,direction,kind,amount,due_date) VALUES(?,?,?,?,?)`, oid, 'in', 'sold', +(val * (1 - adv)).toFixed(2), addDays(d.deadline || addDays(od, 30), 30));
    audit(user.id, 'order', oid, 'creată', `${number} · €${val.toFixed(0)}`);
    onStageActivated(oid, user.id);
    replan(oid);
    return oid;
  });
}
function onStageActivated(oid, userId) {
  const cur = currentStage(oid); if (!cur) return;
  const o = get('SELECT o.*, c.name client FROM orders o JOIN clients c ON c.id=o.client_id WHERE o.id=?', oid);
  const due = cur.idx === 11 ? o.deadline : addDays(today(), cur.idx === 6 ? 3 : 1);
  createTask({ title: `${cur.name} — ${o.number}`, details: `${o.client} · deadline ${fmtD(o.deadline)}`, orderId: oid, role: cur.role,
    assigneeId: cur.role === 'vanzari' ? o.manager_id : null, due, priority: o.planned_ready > o.deadline ? 'înaltă' : 'normală', key: `stage:${oid}:${cur.idx}`, createdBy: userId });
}

export function reserveAndPlan(oid, user) {
  const o = get('SELECT * FROM orders WHERE id=?', oid);
  const created = [];
  for (const r of checkOrder(oid)) {
    const free = Math.max(0, r.available);
    const add = Math.min(free, r.need - r.reserved_this);
    if (add > 0) run(`INSERT INTO reservations(order_id,material_id,qty) VALUES(?,?,?) ON CONFLICT(order_id,material_id) DO UPDATE SET qty=qty+excluded.qty`, oid, r.material_id, add);
  }
  for (const r of checkOrder(oid)) {
    if (r.uncovered <= 0) continue;
    const m = get('SELECT * FROM materials WHERE id=?', r.material_id);
    const qty = Math.max(r.uncovered, m.moq || 0);
    const p = run(`INSERT INTO purchases(material_id,supplier_id,order_id,qty,unit_cost,status) VALUES(?,?,?,?,?,'planificat')`, m.id, m.supplier_id, oid, qty, m.unit_cost);
    const pid = Number(p.lastInsertRowid);
    const latest = addDays(o.deadline, -4);
    createTask({ title: `Comandă ${qty.toLocaleString('ro-RO')} ${m.unit} ${m.name}`, details: `${o.number} · lipsă ${r.uncovered.toLocaleString('ro-RO')} · recepție maxim ${fmtD(latest)}${m.design_confirm ? ' · necesită design confirmat' : ''}${m.prepay ? ' · necesită preplată' : ''}`,
      orderId: oid, role: 'logistica', due: addDays(today(), 1), priority: 'înaltă', key: `purchase:${pid}`, createdBy: user.id });
    if (m.prepay) {
      run(`INSERT INTO payments(order_id,purchase_id,direction,kind,amount,due_date) VALUES(?,?,?,?,?,?)`, oid, pid, 'out', 'preplată furnizor', +(qty * m.unit_cost * 0.5).toFixed(2), addDays(today(), 2));
      createTask({ title: `Aprobă preplata pentru ${m.name}`, details: `${o.number} · €${(qty * m.unit_cost * 0.5).toFixed(2)} (50%)`, orderId: oid, role: 'director', due: addDays(today(), 1), key: `prepay:${pid}`, createdBy: user.id });
    }
    created.push({ material: m.name, qty });
  }
  audit(user.id, 'order', oid, 'materiale verificate', created.length ? `achiziții: ${created.map(c => c.qty + ' ' + c.material).join(', ')}` : 'stoc suficient, rezervat');
  return created;
}

export function completeStage(oid, idx, user, { note = '' } = {}) {
  const o = get('SELECT * FROM orders WHERE id=?', oid) || fail('Comanda nu există', 404);
  if (o.cancelled) fail('Comanda este anulată');
  const cur = currentStage(oid) || fail('Toate etapele sunt finalizate');
  if (cur.idx !== Number(idx)) fail(`Etapa curentă este „${cur.name}”`);
  if (user.role !== 'director' && user.role !== cur.role) fail(`Această etapă se confirmă de: ${ROLES[cur.role]}`, 403);
  const result = {};
  tx(() => {
    switch (cur.idx) {
      case 3: run(`UPDATE payments SET status='achitat', paid_date=? WHERE order_id=? AND kind='avans' AND status!='achitat'`, today(), oid); break;
      case 4: result.purchases = reserveAndPlan(oid, user); break;
      case 5: run('UPDATE orders SET design_confirmed=1 WHERE id=?', oid); break;
      case 6: {
        const missing = checkOrder(oid).filter(r => r.shortage > 0);
        if (missing.length) fail('Materiale încă lipsă: ' + missing.map(m => `${m.name} (${m.shortage.toLocaleString('ro-RO')})`).join(', '));
        bookLine(oid, user.id); break;
      }
      case 8: {
        for (const r of all('SELECT * FROM reservations WHERE order_id=?', oid)) run('UPDATE materials SET qty_physical=qty_physical-? WHERE id=?', r.qty, r.material_id);
        run('DELETE FROM reservations WHERE order_id=?', oid);
        run('UPDATE orders SET lot=? WHERE id=?', `L${today().replace(/-/g, '')}-${o.number.slice(-3)}`, oid);
        break;
      }
      case 10: result.pallets = createPalletsForOrder(oid, user.id); break;
      case 11: {
        run(`UPDATE pallets SET status='expediat', location=NULL WHERE order_id=?`, oid);
        run('UPDATE order_items SET shipped=qty WHERE order_id=?', oid);
        run('DELETE FROM line_bookings WHERE order_id=? AND end_date<?', oid, today());
        break;
      }
    }
    run(`UPDATE order_stages SET done=1, done_by=?, done_at=datetime('now'), note=? WHERE id=?`, user.id, note, cur.id);
    closeTaskByKey(`stage:${oid}:${cur.idx}`, user.id);
    audit(user.id, 'order', oid, `etapa ${cur.idx} confirmată`, cur.name + (note ? ` · ${note}` : ''));
    onStageActivated(oid, user.id);
    replan(oid);
  });
  const next = currentStage(oid);
  if (next) notify({ roles: [next.role], text: `➡️ ${o.number}: urmează „${next.name}”.`, link: `#/comenzi/${oid}` });
  return { ...result, next };
}

export function createPalletsForOrder(oid, userId) {
  const o = get('SELECT o.*, c.country FROM orders o JOIN clients c ON c.id=o.client_id WHERE o.id=?', oid);
  const codes = [];
  for (const it of all('SELECT * FROM order_items WHERE order_id=?', oid)) {
    const p = get('SELECT * FROM products WHERE id=?', it.product_id);
    const per = p.bottles_per_box * p.boxes_per_pallet;
    let left = it.qty;
    while (left > 0) {
      const q = Math.min(per, left); left -= q;
      const loc = get(`SELECT code FROM locations WHERE code NOT IN (SELECT location FROM pallets WHERE location IS NOT NULL) ORDER BY hall,row,col LIMIT 1`);
      const code = nextPalletCode();
      run(`INSERT INTO pallets(code,product_id,qty,lot,prod_date,client_id,order_id,dest_country,ship_date,location) VALUES(?,?,?,?,?,?,?,?,?,?)`,
        code, p.id, q, o.lot, today(), o.client_id, oid, o.country, o.deadline, loc?.code || null);
      codes.push({ code, location: loc?.code });
      audit(userId, 'pallet', null, 'recepționat', `${code} → ${loc?.code || 'fără poziție'}`);
    }
  }
  return codes;
}
export function nextPalletCode() {
  const n = Number(setting('pallet_seq', '0')) + 1; setSetting('pallet_seq', n);
  return `PAL-${String(n).padStart(6, '0')}`;
}

// ---------- achiziții ----------
export function updatePurchase(id, d, user) {
  const p = get('SELECT * FROM purchases WHERE id=?', id) || fail('Achiziția nu există', 404);
  const m = get('SELECT * FROM materials WHERE id=?', p.material_id);
  return tx(() => {
    if (d.status === 'comandat' || d.status === 'în transport') {
      if (p.order_id && m.design_confirm && !get('SELECT design_confirmed d FROM orders WHERE id=?', p.order_id).d && p.status === 'planificat')
        fail('Designul nu este confirmat de client – achiziția este blocată (etapa „Confirmarea designului”).');
      const prepay = get(`SELECT * FROM payments WHERE purchase_id=? AND direction='out' AND status!='achitat'`, id);
      if (prepay && p.status === 'planificat') fail('Preplata către furnizor nu este efectuată (Contabilitate).');
      const eta = d.eta || p.eta || addDays(today(), m.lead_days + m.transport_days);
      run('UPDATE purchases SET status=?, eta=?, qty=COALESCE(?,qty) WHERE id=?', d.status, eta, d.qty ?? null, id);
      closeTaskByKey(`purchase:${id}`, user.id);
      createTask({ title: `Recepție ${p.qty.toLocaleString('ro-RO')} ${m.unit} ${m.name}`, details: `ETA ${fmtD(eta)}`, orderId: p.order_id, role: 'depozit', due: eta, key: `recv:${id}`, createdBy: user.id });
    } else if (d.status === 'recepționat') {
      if (p.status === 'recepționat') fail('Deja recepționat');
      const blocked = d.blocked ? 1 : 0;
      run(`UPDATE materials SET qty_physical=qty_physical+?, qty_blocked=qty_blocked+? WHERE id=?`, p.qty, blocked ? p.qty : 0, m.id);
      run(`UPDATE purchases SET status='recepționat', received_at=?, received_blocked=? WHERE id=?`, today(), blocked, id);
      closeTaskByKey(`purchase:${id}`, user.id); closeTaskByKey(`recv:${id}`, user.id);
      if (blocked) createTask({ title: `Verifică lotul recepționat: ${m.name}`, details: `${p.qty} ${m.unit} blocate până la aprobare`, role: 'laborator', due: addDays(today(), 1), key: `labmat:${id}`, createdBy: user.id });
      else if (p.order_id) reserveFor(p.order_id, m.id);
    } else if (d.eta) {
      run('UPDATE purchases SET eta=? WHERE id=?', d.eta, id);
    }
    audit(user.id, 'purchase', id, d.status || 'actualizat', `${m.name} ${p.qty}${d.eta ? ' ETA ' + d.eta : ''}`);
    if (p.order_id) replan(p.order_id);
    return get('SELECT * FROM purchases WHERE id=?', id);
  });
}
export function reserveFor(oid, mid) {
  const r = checkOrder(oid).find(x => x.material_id === mid); if (!r) return;
  const add = Math.min(Math.max(0, r.available), r.need - r.reserved_this);
  if (add > 0) run(`INSERT INTO reservations(order_id,material_id,qty) VALUES(?,?,?) ON CONFLICT(order_id,material_id) DO UPDATE SET qty=qty+excluded.qty`, oid, mid, add);
}
export function releaseBlocked(mid, qty, user) {
  const m = get('SELECT * FROM materials WHERE id=?', mid);
  const q = Math.min(qty ?? m.qty_blocked, m.qty_blocked);
  run('UPDATE materials SET qty_blocked=qty_blocked-? WHERE id=?', q, mid);
  for (const p of all(`SELECT * FROM purchases WHERE material_id=? AND received_blocked=1`, mid)) {
    closeTaskByKey(`labmat:${p.id}`, user.id);
    if (p.order_id) { reserveFor(p.order_id, mid); replan(p.order_id); }
  }
  audit(user.id, 'material', mid, 'deblocat de laborator', `${q} ${m.unit}`);
}

// ---------- alerte & dashboard ----------
export function activeOrders(user) {
  const rows = all(`SELECT o.*, c.name client, c.country, c.flag, u.name manager FROM orders o JOIN clients c ON c.id=o.client_id LEFT JOIN users u ON u.id=o.manager_id
    WHERE o.cancelled=0 AND EXISTS(SELECT 1 FROM order_stages s WHERE s.order_id=o.id AND s.done=0) ORDER BY o.deadline`);
  return rows.filter(o => !user || user.role !== 'vanzari' || o.manager_id === user.id)
    .map(o => ({ ...o, value: orderValue(o.id), status: orderStatus(o), products: all('SELECT p.name, i.qty FROM order_items i JOIN products p ON p.id=i.product_id WHERE order_id=?', o.id) }));
}
export function alerts(user) {
  const A = [];
  const T = today();
  for (const o of activeOrders(user)) {
    if (o.status.risk) A.push({ level: 'bad', text: `${o.number} (${o.client}): pregătire estimată ${fmtD(o.planned_ready)}, după deadline ${fmtD(o.deadline)} — întârziere ${diffDays(o.planned_ready, o.deadline)} zile.`, link: `#/comenzi/${o.id}` });
    if (o.status.stage >= 4 && o.status.stage <= 6 && !o.design_confirmed && checkOrder(o.id).some(r => r.shortage > 0 && get('SELECT design_confirm d FROM materials WHERE id=?', r.material_id).d))
      A.push({ level: 'warn', text: `${o.number}: etichetele necesită confirmarea designului de către client — achiziția este blocată.`, link: `#/comenzi/${o.id}` });
  }
  const pays = all(`SELECT p.*, o.number, c.name client FROM payments p LEFT JOIN orders o ON o.id=p.order_id LEFT JOIN clients c ON c.id=o.client_id
    WHERE p.status!='achitat' AND p.direction='in' AND p.due_date<=?`, addDays(T, 7));
  const overdue = pays.filter(p => p.due_date < T), soon = pays.filter(p => p.due_date >= T);
  if (overdue.length) A.push({ level: 'bad', text: `${overdue.length} încasări restante: ${overdue.map(p => `${p.client} €${Math.round(p.amount).toLocaleString('ro-RO')}`).join(', ')}.`, link: '#/plati' });
  if (soon.length) A.push({ level: 'warn', text: `${soon.length} încasări scadente în următoarele 7 zile.`, link: '#/plati' });
  const low = all('SELECT id FROM materials').map(m => materialStock(m.id)).filter(m => m.safety_stock > 0 && m.available + m.transit < m.safety_stock);
  if (low.length) A.push({ level: 'warn', text: `Sub stocul de siguranță: ${low.map(m => m.name).join(', ')}.`, link: '#/materiale' });
  const blocked = all('SELECT name, qty_blocked, unit FROM materials WHERE qty_blocked>0');
  if (blocked.length) A.push({ level: 'info', text: `Blocat de laborator: ${blocked.map(b => `${b.qty_blocked} ${b.unit} ${b.name}`).join(', ')}.`, link: '#/materiale' });
  const od = get(`SELECT COUNT(*) c FROM tasks WHERE status NOT IN ('executată','anulată') AND due<?`, T).c;
  if (od) A.push({ level: 'bad', text: `${od} sarcini cu termen depășit.`, link: '#/sarcini?f=restante' });
  const smp = all(`SELECT * FROM samples WHERE status='expediată' AND sent_date<?`, addDays(T, -14));
  if (smp.length) A.push({ level: 'info', text: `${smp.length} mostre expediate fără feedback de peste 14 zile.`, link: '#/mostre' });
  return A;
}
export function dashboard(user) {
  const orders = activeOrders(user);
  const T = today();
  const missing = orders.filter(o => o.status.stage >= 4 && o.status.stage <= 6).reduce((a, o) => a + checkOrder(o.id).filter(r => r.shortage > 0).length, 0);
  const T1 = addDays(T, 1);
  const myTasks = user.role === 'director' ? get(`SELECT COUNT(*) c FROM tasks WHERE status NOT IN ('executată','anulată') AND (due<=? OR due IS NULL)`, T1).c
    : get(`SELECT COUNT(*) c FROM tasks WHERE status NOT IN ('executată','anulată') AND (due<=? OR due IS NULL) AND (assignee_id=? OR (assignee_id IS NULL AND role=?))`, T1, user.id, user.role).c;
  return {
    kpi: {
      active: orders.length, value: orders.reduce((a, o) => a + o.value, 0),
      production: orders.filter(o => [7, 8, 9].includes(o.status.stage)).length,
      ready: orders.filter(o => o.status.stage >= 10).length,
      missing, risk: orders.filter(o => o.status.risk).length,
      pending: get(`SELECT COALESCE(SUM(amount),0) s FROM payments WHERE direction='in' AND status!='achitat'`).s,
      tasks: myTasks,
    },
    orders, alerts: alerts(user),
  };
}

// ---------- raport zilnic ----------
export function dailyReport(user) {
  const T = today();
  const tasks = all(`SELECT t.*, o.number FROM tasks t LEFT JOIN orders o ON o.id=t.order_id WHERE t.status NOT IN ('executată','anulată') AND (t.due<=? OR t.due IS NULL)
    AND (t.assignee_id=? OR (t.assignee_id IS NULL AND t.role=?) OR ?='director') ORDER BY t.due IS NULL, t.due, t.priority`, addDays(T, 1), user.id, user.role, user.role);
  return { date: T, user: user.name, role: ROLES[user.role], tasks, alerts: alerts(user) };
}

// ---------- statistici ----------
export function analytics(months = 12) {
  const from = addDays(today(), -months * 31);
  const rows = all(`SELECT i.qty, i.price, i.product_id, o.order_date, o.client_id, c.name client, c.country, c.flag, p.category, p.name product
    FROM order_items i JOIN orders o ON o.id=i.order_id JOIN clients c ON c.id=o.client_id JOIN products p ON p.id=i.product_id
    WHERE o.cancelled=0 AND o.order_date>=?`, from);
  const costCache = {};
  const uc = pid => costCache[pid] ??= productUnitCost(pid);
  const grp = (key) => { const m = {}; for (const r of rows) { const k = key(r); m[k] ??= { key: k, revenue: 0, cost: 0, qty: 0 }; m[k].revenue += r.qty * r.price; m[k].cost += r.qty * uc(r.product_id); m[k].qty += r.qty; }
    return Object.values(m).map(x => ({ ...x, margin: x.revenue - x.cost, margin_pct: x.revenue ? (x.revenue - x.cost) / x.revenue * 100 : 0 })).sort((a, b) => b.revenue - a.revenue); };
  const revenue = rows.reduce((a, r) => a + r.qty * r.price, 0), cost = rows.reduce((a, r) => a + r.qty * uc(r.product_id), 0);
  const blockedCapital = all('SELECT id FROM materials').map(m => materialStock(m.id)).reduce((a, m) => a + Math.max(0, m.qty_physical - m.reserved) * m.unit_cost, 0);
  return {
    revenue, cost, margin_pct: revenue ? (revenue - cost) / revenue * 100 : 0, blocked_capital: blockedCapital,
    byCountry: grp(r => `${r.flag} ${r.country}`), byCategory: grp(r => r.category), byClient: grp(r => r.client), byProduct: grp(r => r.product),
    byMonth: grp(r => r.order_date.slice(0, 7)).sort((a, b) => a.key.localeCompare(b.key)),
  };
}

// ---------- automatizări periodice ----------
export function tick() {
  const T = today();
  for (const t of all(`SELECT * FROM tasks WHERE status NOT IN ('executată','anulată') AND due IS NOT NULL AND due<? AND (last_reminder IS NULL OR last_reminder<?)`, T, T)) {
    notify({ userIds: [t.assignee_id], roles: t.assignee_id ? [] : [t.role], text: `⏰ Reminder: „${t.title}” avea termen ${fmtD(t.due)}.`, link: `#/sarcini/${t.id}`, taskId: t.id });
    run('UPDATE tasks SET last_reminder=? WHERE id=?', T, t.id);
    if (!t.escalated && diffDays(T, t.due) >= 2) {
      notify({ roles: ['director'], text: `🚨 Termen critic depășit (${diffDays(T, t.due)} zile): „${t.title}” — ${ROLES[t.role] || ''}.`, link: `#/sarcini/${t.id}` });
      run('UPDATE tasks SET escalated=1 WHERE id=?', t.id);
    }
  }
  for (const o of all(`SELECT id FROM orders WHERE cancelled=0`)) if (currentStage(o.id)) replan(o.id);
}

// ---------- date demonstrative pentru comenzi active ----------
export function seedActiveOrders() {
  if (get(`SELECT COUNT(*) c FROM orders o WHERE EXISTS(SELECT 1 FROM order_stages s WHERE s.order_id=o.id AND s.done=0)`).c) return;
  const u = n => get('SELECT * FROM users WHERE username=?', n);
  const cl = n => get('SELECT id FROM clients WHERE name=?', n).id;
  const pr = c => get('SELECT id FROM products WHERE code=?', c).id;
  const T = today();
  // paleți existenți în stoc
  for (const [code, loc] of [['SV-GLD-075', 'H1-A01'], ['SV-GLD-075', 'H1-A02'], ['SV-GLD-075', 'H1-B03'], ['KUP-075', 'H1-A04'], ['CRB-075', 'H1-A07'], ['DRF-075', 'H1-C07'], ['SV-SLV-075', 'H1-D04']]) {
    const p = get('SELECT * FROM products WHERE code=?', code);
    run(`INSERT INTO pallets(code,product_id,qty,lot,prod_date,location) VALUES(?,?,?,?,?,?)`, nextPalletCode(), p.id, 480, 'L' + addDays(T, -20).replace(/-/g, ''), addDays(T, -20), loc);
  }
  const adv = (oid, upto) => { for (let i = 2; i <= upto; i++) completeStage(oid, i, u('alexandru')); };
  const c = createOrder({ client_id: cl('GIV CZ'), deadline: addDays(T, 4), items: [{ product_id: pr('DKL-075'), qty: 2400 }] }, u('maria'));
  adv(c, 10);
  const b = createOrder({ client_id: cl('Select Food'), deadline: addDays(T, 9), items: [{ product_id: pr('KUP-075'), qty: 3600 }] }, u('constantin'));
  adv(b, 7);
  const a = createOrder({ client_id: cl('Lech-Pol'), deadline: addDays(T, 21), items: [{ product_id: pr('SV-GLD-075'), qty: 4800 }] }, u('constantin'));
  adv(a, 4);
  const d = createOrder({ client_id: cl('Celestial'), deadline: addDays(T, 25), items: [{ product_id: pr('DRF-075'), qty: 6000 }] }, u('maria'));
  adv(d, 4);
  createOrder({ client_id: cl('Liberty Wines US'), deadline: addDays(T, 40), items: [{ product_id: pr('CRB-075'), qty: 4800 }, { product_id: pr('SV-SLV-075'), qty: 1200 }] }, u('constantin'));

}
