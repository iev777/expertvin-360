// Botul Telegram EXPERTVIN: notificări cu butoane, confirmarea sarcinilor, comenzi rapide, raport zilnic.
// Funcționează după ce directorul introduce tokenul botului (de la @BotFather) în Setări.
import { all, get, run, setting, setSetting, today, ROLES } from './db.js';
import * as L from './logic.js';
import { askAI } from './ai.js';

let token = '', offset = 0, running = false, lastError = '', generation = 0;
const awaitingProblem = new Map(); // chat_id -> task_id

export const telegramStatus = () => ({ running, lastError, bot: setting('tg_bot_username'), linked: get('SELECT COUNT(*) c FROM users WHERE telegram_chat_id IS NOT NULL').c });

async function tg(method, payload) {
  const r = await fetch(`https://api.telegram.org/bot${token}/${method}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  const j = await r.json();
  if (!j.ok) throw new Error(j.description || 'Eroare Telegram');
  return j.result;
}
const send = (chat_id, text, buttons) => tg('sendMessage', { chat_id, text: text.slice(0, 4000), reply_markup: buttons ? { inline_keyboard: buttons } : undefined });

export function restartTelegram() {
  generation++; running = false; token = setting('tg_token'); lastError = '';
  if (!token) return;
  const g = generation;
  tg('getMe', {}).then(me => { setSetting('tg_bot_username', me.username); running = true; poll(g); })
    .catch(e => { lastError = e.message; });
}

async function poll(g) {
  while (g === generation) {
    try {
      const ups = await tg('getUpdates', { offset, timeout: 25, allowed_updates: ['message', 'callback_query'] });
      for (const u of ups) { offset = u.update_id + 1; await handle(u).catch(e => console.error('[tg]', e.message)); }
      lastError = '';
    } catch (e) { lastError = e.message; await new Promise(r => setTimeout(r, 5000)); }
  }
}

const userByChat = id => get('SELECT * FROM users WHERE telegram_chat_id=? AND active=1', String(id));

async function handle(u) {
  if (u.callback_query) {
    const cq = u.callback_query, user = userByChat(cq.message.chat.id);
    await tg('answerCallbackQuery', { callback_query_id: cq.id }).catch(() => {});
    if (!user) return;
    const [action, id] = cq.data.split(':');
    const t = get('SELECT * FROM tasks WHERE id=?', id);
    if (!t) return;
    if (action === 'done') {
      const m = (t.key || '').match(/^stage:(\d+):(\d+)$/);
      let extra = '';
      if (m) {
        // sarcina e o etapă de comandă: se confirmă etapa, cu aceleași reguli ca în platformă
        try { const r = L.completeStage(Number(m[1]), Number(m[2]), user, { note: 'Confirmat din Telegram' }); extra = r.next ? `\nUrmează: ${r.next.name} (${ROLES[r.next.role]}).` : '\nComanda este finalizată.'; }
        catch (e) { return send(cq.message.chat.id, `⚠️ Etapa nu poate fi confirmată: ${e.message}`); }
      } else L.completeTask(t.id, user.id, 'Confirmat din Telegram');
      await tg('editMessageReplyMarkup', { chat_id: cq.message.chat.id, message_id: cq.message.message_id, reply_markup: { inline_keyboard: [] } }).catch(() => {});
      await send(cq.message.chat.id, `✅ „${t.title}” marcată ca executată.${extra}`);
    } else if (action === 'prob') {
      awaitingProblem.set(String(cq.message.chat.id), t.id);
      await send(cq.message.chat.id, `Descrie problema pentru „${t.title}”. Mesajul tău va fi salvat la sarcină și transmis conducerii.`);
    }
    return;
  }
  const msg = u.message; if (!msg?.text) return;
  const chat = String(msg.chat.id), text = msg.text.trim();
  if (text.startsWith('/start')) {
    const code = text.split(/\s+/)[1]?.toUpperCase();
    const usr = code && get('SELECT * FROM users WHERE link_code=?', code);
    if (!usr) return send(chat, 'Bun venit la EXPERTVIN 360! Pentru conectare trimite: /start COD (codul îl găsești în platformă, la „Profilul meu”).');
    run('UPDATE users SET telegram_chat_id=? WHERE id=?', chat, usr.id);
    L.audit(usr.id, 'user', usr.id, 'Telegram conectat');
    return send(chat, `✅ Salut, ${usr.name}! Contul tău (${ROLES[usr.role]}) este conectat.\nComenzi: /sarcini, /raport, /comanda EV-…, /stoc denumire. Poți scrie și întrebări libere.`);
  }
  const user = userByChat(chat);
  if (!user) return send(chat, 'Contul nu este conectat. Trimite /start COD (din platformă, „Profilul meu”).');
  if (awaitingProblem.has(chat)) {
    const tid = awaitingProblem.get(chat); awaitingProblem.delete(chat);
    const t = get('SELECT * FROM tasks WHERE id=?', tid);
    run('INSERT INTO task_comments(task_id,user_id,text) VALUES(?,?,?)', tid, user.id, '⚠️ ' + text);
    L.audit(user.id, 'task', tid, 'problemă raportată', text);
    L.notify({ roles: ['director'], userIds: [t.created_by], text: `⚠️ ${user.name} raportează o problemă la „${t.title}”: ${text}`, link: `#/sarcini/${tid}` });
    return send(chat, 'Am înregistrat problema și am informat conducerea.');
  }
  if (text === '/sarcini' || text === '/raport') {
    const r = L.dailyReport(user);
    if (!r.tasks.length) return send(chat, '🎉 Nu ai sarcini deschise pentru azi.');
    await send(chat, `📋 ${text === '/raport' ? 'Raport' : 'Sarcini'} ${L.fmtD(r.date)} · ${r.tasks.length} deschise`);
    for (const t of r.tasks.slice(0, 15)) await send(chat, `${t.priority === 'înaltă' ? '🔴' : '▫️'} ${t.title}${t.due ? `\nTermen: ${L.fmtD(t.due)}` : ''}${t.details ? `\n${t.details}` : ''}`, taskButtons(t.id));
    return;
  }
  if (text.startsWith('/comanda')) {
    const num = text.split(/\s+/)[1] || '';
    const o = get('SELECT o.*, c.name client FROM orders o JOIN clients c ON c.id=o.client_id WHERE number LIKE ?', `%${num}%`);
    if (!o) return send(chat, 'Comanda nu a fost găsită.');
    const st = L.orderStatus(o), cur = L.currentStage(o.id);
    return send(chat, `${o.number} · ${o.client}\nStatut: ${st.label} (${st.progress}%)\nDeadline: ${L.fmtD(o.deadline)} · Estimat gata: ${L.fmtD(o.planned_ready) || '—'}\nEtapa curentă: ${cur ? cur.name + ' (' + ROLES[cur.role] + ')' : '—'}`);
  }
  if (text.startsWith('/stoc')) {
    const q = text.slice(5).trim();
    const ms = all('SELECT id FROM materials WHERE name LIKE ? OR code LIKE ?', `%${q}%`, `%${q}%`).slice(0, 10).map(m => L.materialStock(m.id));
    const ps = all(`SELECT p.name, SUM(pl.qty) q, GROUP_CONCAT(pl.location) locs FROM pallets pl JOIN products p ON p.id=pl.product_id WHERE pl.status='în stoc' AND p.name LIKE ? GROUP BY p.id`, `%${q}%`);
    const lines = [...ms.map(m => `• ${m.name}: disponibil ${m.available} ${m.unit} (fizic ${m.qty_physical}, rezervat ${m.reserved}, în transport ${m.transit})`),
      ...ps.map(p => `• ${p.name}: ${p.q} sticle — ${p.locs}`)];
    return send(chat, lines.length ? lines.join('\n') : 'Nimic găsit.');
  }
  try { const r = await askAI(text, user, []); return send(chat, r.answer); }
  catch (e) { return send(chat, `Comenzi disponibile: /sarcini, /raport, /comanda EV-…, /stoc denumire.\n(${e.message})`); }
}
const taskButtons = id => [[{ text: '✅ Executat', callback_data: `done:${id}` }, { text: '⚠️ Există o problemă', callback_data: `prob:${id}` }]];

// trimite notificările noi celor care au Telegram conectat + raportul zilnic
export async function flushTelegram() {
  if (!running) return;
  const pend = all(`SELECT n.*, u.telegram_chat_id chat FROM notifications n JOIN users u ON u.id=n.user_id WHERE n.tg_sent=0 AND u.telegram_chat_id IS NOT NULL ORDER BY n.id LIMIT 30`);
  for (const n of pend) {
    run('UPDATE notifications SET tg_sent=1 WHERE id=?', n.id);
    const t = n.task_id && get(`SELECT status FROM tasks WHERE id=?`, n.task_id);
    await send(n.chat, n.text, t && t.status !== 'executată' ? taskButtons(n.task_id) : undefined).catch(e => { lastError = e.message; });
  }
  run(`UPDATE notifications SET tg_sent=1 WHERE tg_sent=0 AND user_id IN (SELECT id FROM users WHERE telegram_chat_id IS NULL)`);
  const at = setting('daily_report_time', '07:45'), now = new Date(), hm = now.toTimeString().slice(0, 5);
  if (hm >= at && setting('daily_sent') !== today()) {
    setSetting('daily_sent', today());
    for (const u of all('SELECT * FROM users WHERE telegram_chat_id IS NOT NULL AND active=1')) {
      const r = L.dailyReport(u);
      const body = r.tasks.slice(0, 12).map(t => `${t.priority === 'înaltă' ? '🔴' : '▫️'} ${t.title}${t.due ? ' · ' + L.fmtD(t.due) : ''}`).join('\n');
      const al = r.alerts.filter(a => a.level === 'bad').slice(0, 5).map(a => '⚠️ ' + a.text).join('\n');
      await send(u.telegram_chat_id, `☀️ EXPERTVIN – DAILY REPORT · ${L.fmtD(r.date)}\n${u.name}, ${ROLES[u.role]}\n\nSarcini (${r.tasks.length}):\n${body || '—'}${al ? `\n\nNecesită atenție:\n${al}` : ''}\n\n/sarcini – pentru butoane de confirmare`).catch(() => {});
    }
  }
}
