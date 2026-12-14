// EXPERTVIN 360 – interfața web
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const eur = n => '€' + Math.round(n || 0).toLocaleString('ro-RO');
const eur2 = n => '€' + Number(n || 0).toLocaleString('ro-RO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num = n => Number(n || 0).toLocaleString('ro-RO', { maximumFractionDigits: 2 });
const fd = d => d ? String(d).slice(0, 10).split('-').reverse().join('.') : '—';
const fdt = d => d ? fd(d) + ' ' + String(d).slice(11, 16) : '—';
const dd = (a, b) => Math.round((new Date(a) - new Date(b)) / 864e5);
const addD = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const tag = s => `<span class="tag ${s.tone}">${esc(s.label)}</span>`;
const pbar = p => `<div class="bar"><i style="width:${p}%"></i></div>`;
let ME, META;

async function api(path, method = 'GET', body) {
  const r = await fetch('/api' + path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && path !== '/login') { showLogin(); throw new Error('Neautentificat'); }
  if (!r.ok) throw new Error(j.error || 'Eroare');
  return j;
}
function toast(msg, err) { const t = $('#toast'); t.textContent = msg; t.className = 'toast hidden'; void t.offsetWidth; t.className = 'toast' + (err ? ' err' : ''); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add('hidden'), err ? 6000 : 3500); }
async function act(fn, okMsg) { try { const r = await fn(); if (okMsg) toast(okMsg); return r; } catch (e) { toast(e.message, true); throw e; } }
const can = (...roles) => ME.role === 'director' || roles.includes(ME.role);

// ---------- modal & formulare ----------
function modal(html) { $('#modalBox').innerHTML = html; $('#modal').classList.remove('hidden'); }
function closeModal() { $('#modal').classList.add('hidden'); }
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal') closeModal(); });
function field(f) {
  const v = f.value ?? '';
  if (f.type === 'select') return `<label class="${f.full ? 'full' : ''}">${esc(f.label)}<select name="${f.name}">${f.options.map(o => `<option value="${esc(o[0])}" ${String(o[0]) === String(v) ? 'selected' : ''}>${esc(o[1])}</option>`).join('')}</select></label>`;
  if (f.type === 'textarea') return `<label class="full">${esc(f.label)}<textarea name="${f.name}">${esc(v)}</textarea></label>`;
  if (f.type === 'checkbox') return `<label class="chk ${f.full ? 'full' : ''}"><input type="checkbox" name="${f.name}" ${v ? 'checked' : ''}> ${esc(f.label)}</label>`;
  return `<label class="${f.full ? 'full' : ''}">${esc(f.label)}<input name="${f.name}" type="${f.type || 'text'}" value="${esc(v)}" ${f.step ? `step="${f.step}"` : ''} ${f.required ? 'required' : ''}></label>`;
}
function formModal({ title, fields, submit, submitLabel = 'Salvează', intro = '' }) {
  modal(`<h2>${esc(title)}</h2>${intro}<form id="mf" class="form">${fields.map(field).join('')}</form>
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Renunță</button><button class="btn primary" id="mfok">${esc(submitLabel)}</button></div>`);
  $('#mfok').onclick = async () => {
    const fd = new FormData($('#mf')), v = {};
    for (const f of fields) v[f.name] = f.type === 'checkbox' ? fd.get(f.name) === 'on' : f.type === 'number' ? (fd.get(f.name) === '' ? null : Number(fd.get(f.name))) : fd.get(f.name);
    $('#mfok').disabled = true;
    try { await submit(v); closeModal(); render(); } catch (e) { toast(e.message, true); $('#mfok').disabled = false; }
  };
}
const opts = (arr, k = 'id', l = 'name', empty) => [...(empty ? [['', empty]] : []), ...arr.map(x => [x[k], typeof l === 'function' ? l(x) : x[l]])];
const roleOpts = () => Object.entries(META.roles);

// ---------- navigare ----------
const NAV = [
  ['', 'Operațional'], ['dashboard', 'Dashboard'], ['comenzi', 'Comenzi'], ['calculator', 'Calculator termen'], ['sarcini', 'Sarcini'], ['raport', 'Raport zilnic'],
  ['', 'Resurse'], ['produse', 'Produse'], ['materiale', 'Materiale & stoc'], ['achizitii', 'Achiziții'], ['furnizori', 'Furnizori'], ['producere', 'Producere'], ['depozit', 'Depozit'],
  ['', 'Comercial'], ['clienti', 'Clienți'], ['mostre', 'Mostre'], ['plati', 'Plăți & cash flow'], ['statistici', 'Statistici'],
  ['', 'Inteligență'], ['asistent', 'Asistent AI'], ['jurnal', 'Jurnal', 'director'], ['setari', 'Setări', 'director'],
];
function navHtml(cur) {
  return NAV.filter(n => !n[2] || n[2] === ME.role).map(([k, l]) => k ? `<a href="#/${k}" class="${cur === k ? 'on' : ''}"><i class=i-${k}></i><span>${l}</span></a>` : `<div class="sec">${l}</div>`).join('');
}
const pages = {};
function parseHash() { const [p, qs] = (location.hash.slice(2) || 'dashboard').split('?'); const parts = p.split('/'); return { page: parts[0] || 'dashboard', id: parts[1], q: Object.fromEntries(new URLSearchParams(qs || '')) }; }
async function render() {
  if (!ME) return; // încă neautentificat
  const h = parseHash();
  $('#nav').innerHTML = navHtml(h.page);
  document.querySelectorAll('#tabbar a[data-p]').forEach(a => a.classList.toggle('on', a.dataset.p === h.page));
  $('.side').classList.remove('open'); document.querySelector('.scrim')?.classList.remove('on');
  const fn = pages[h.page] || pages.dashboard;
  const samePage = render.last === h.page + '/' + (h.id || ''); render.last = h.page + '/' + (h.id || '');
  if (!samePage) $('#view').innerHTML = '<div class="grid g4">' + '<div class="loading"></div>'.repeat(4) + '</div><div class="loading mt" style="height:300px"></div>';
  try { $('#view').innerHTML = await fn(h); if (!samePage) window.scrollTo(0, 0); afterRender.splice(0).forEach(f => f()); animateView(!samePage); }
  catch (e) { $('#view').innerHTML = `<div class="alert bad">${esc(e.message)}</div>`; }
  refreshMe();
}
const afterRender = [];
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
// animații: intrare eșalonată, numere care cresc, rânduri care alunecă
function animateView(full) {
  const v = $('#view');
  // pe telefon: orice tabel se derulează orizontal în propriul container
  v.querySelectorAll('table').forEach(t => {
    const head = t.rows[0]; if (!head || !head.querySelector('th')) return;
    const labels = [...head.cells].map(c => c.textContent.trim());
    head.classList.add('thead'); t.classList.add('stack');
    [...t.rows].slice(1).forEach(r => [...r.cells].forEach((c, i) => c.dataset.l = c.colSpan > 1 ? '' : (labels[i] || '')));
  });
  v.querySelectorAll('table').forEach(t => { if (!t.parentElement.classList.contains('tbl')) { const w = document.createElement('div'); w.className = 'tbl'; t.before(w); w.appendChild(t); } });
  if (full) { v.classList.remove('enter'); void v.offsetWidth; v.classList.add('enter'); }
  v.querySelectorAll('.card,.kpi,.phase').forEach((el, i) => { el.classList.add('anim'); el.style.setProperty('--i', Math.min(i, 14)); });
  v.querySelectorAll('table').forEach(t => [...t.querySelectorAll('tr')].slice(1, 40).forEach((tr, i) => { tr.classList.add('anim'); tr.style.setProperty('--i', i); }));
  v.querySelectorAll('.steps li').forEach((li, i) => li.style.setProperty('--i', i));
  if (!reduced) v.querySelectorAll('.kpi .v').forEach(countUp);
}
function countUp(el) {
  const txt = el.textContent.trim(), m = txt.match(/^([^\d-]*)(-?[\d.]+(?:,\d+)?)(.*)$/);
  if (!m) return;
  const target = parseFloat(m[2].replace(/\./g, '').replace(',', '.')); if (!isFinite(target) || target === 0) return;
  const dec = (m[2].split(',')[1] || '').length, t0 = performance.now(), dur = 900;
  const step = now => { const p = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - p, 4);
    el.textContent = m[1] + (target * e).toLocaleString('ro-RO', { minimumFractionDigits: dec, maximumFractionDigits: dec }) + m[3];
    if (p < 1) requestAnimationFrame(step); else el.textContent = txt; };
  requestAnimationFrame(step);
}
// reflexia „liquid glass” urmărește cursorul
document.addEventListener('pointermove', e => {
  const el = e.target.closest?.('.card,.kpi,.btn.primary'); if (!el) return;
  const r = el.getBoundingClientRect();
  el.style.setProperty('--mx', (e.clientX - r.left) + 'px'); el.style.setProperty('--my', (e.clientY - r.top) + 'px');
}, { passive: true });
// efect ripple la apăsarea butoanelor
document.addEventListener('pointerdown', e => {
  const b = e.target.closest?.('.btn'); if (!b || reduced) return;
  const r = b.getBoundingClientRect(), d = Math.max(r.width, r.height), s = document.createElement('span');
  s.className = 'ripple'; s.style.cssText = `width:${d}px;height:${d}px;left:${e.clientX - r.left - d / 2}px;top:${e.clientY - r.top - d / 2}px`;
  b.appendChild(s); setTimeout(() => s.remove(), 650);
});
window.addEventListener('hashchange', render);
const scrim = document.createElement('div'); scrim.className = 'scrim'; document.body.appendChild(scrim);
const setMenu = open => { $('.side').classList.toggle('open', open); scrim.classList.toggle('on', open); };
$('#menuBtn').onclick = () => setMenu(!$('.side').classList.contains('open'));
$('#tabMenu').onclick = () => setMenu(true);
scrim.onclick = () => setMenu(false);
$('#nav').addEventListener('click', e => { if (e.target.closest('a')) setMenu(false); });

// ---------- autentificare ----------
function showLogin() { $('#app').classList.add('hidden'); $('#login').classList.remove('hidden'); }
$('#loginForm').onsubmit = async e => {
  e.preventDefault(); const f = new FormData(e.target);
  try { await api('/login', 'POST', { username: f.get('username'), password: f.get('password') }); start(); }
  catch (err) { $('#loginErr').textContent = err.message; }
};
async function refreshMe() {
  ME = await api('/me');
  $('#meBox').innerHTML = `<b>${esc(ME.name)}</b><small>${esc(ME.role_name)}</small>`;
  $('#unread').textContent = ME.unread; $('#unread').classList.toggle('hidden', !ME.unread);
}
async function start() {
  try { await refreshMe(); } catch { return showLogin(); }
  META = await api('/meta');
  $('#login').classList.add('hidden'); $('#app').classList.remove('hidden');
  render();
  setInterval(refreshMe, 30000);
}
$('#bell').onclick = async () => {
  const n = $('#notif');
  if (!n.classList.contains('hidden')) return n.classList.add('hidden');
  const list = await api('/notifications');
  const kind = t => /^📌/.test(t) ? 'sarcini' : /^➡/.test(t) ? 'comenzi' : /^⏰/.test(t) ? 'clock' : /^(🚨|⚠)/.test(t) ? 'alert' : /^💳/.test(t) ? 'plati' : 'bell';
  const clean = t => t.replace(/^[\u2190-\u2BFF\u{1F000}-\u{1FAFF}\uFE0F\s]+/u, '');
  n.innerHTML = list.length ? '<div class="nhead">Notificări</div>' + list.map(x => `<div class="nrow ${x.read ? '' : 'unread'} k-${kind(x.text)}"><i class=i-${kind(x.text)}></i><span>${x.link ? `<a href="${esc(x.link)}">${esc(clean(x.text))}</a>` : esc(clean(x.text))}<br><span class="small muted">${fdt(x.at)}</span></span></div>`).join('') : '<div class="muted" style="padding:16px">Nicio notificare</div>';
  n.classList.remove('hidden'); await api('/notifications/read', 'POST'); refreshMe();
};
document.addEventListener('click', e => { if (!e.target.closest('#notif,#bell')) $('#notif').classList.add('hidden'); if (!e.target.closest('#gres,#gsearch')) $('#gres').classList.add('hidden'); });
$('#gsearch').oninput = async e => {
  const q = e.target.value.trim(); const g = $('#gres');
  if (q.length < 2) return g.classList.add('hidden');
  const r = await api('/search?q=' + encodeURIComponent(q));
  const sec = (t, a) => a.length ? `<div class="small muted" style="padding:4px 8px">${t}</div>${a.join('')}` : '';
  g.innerHTML = sec('Comenzi', r.orders.map(o => `<a href="#/comenzi/${o.id}">${esc(o.number)} · ${esc(o.client)}</a>`)) + sec('Clienți', r.clients.map(c => `<a href="#/clienti/${c.id}">${esc(c.name)} · ${esc(c.country)}</a>`))
    + sec('Produse', r.products.map(p => `<a href="#/produse/${p.id}">${esc(p.name)} · ${esc(p.code)}</a>`)) + sec('Paleți', r.pallets.map(p => `<a href="#/depozit?q=${encodeURIComponent(p.code)}">${esc(p.code)} · ${esc(p.name)} · ${esc(p.location || '—')}</a>`)) || '<div class="muted" style="padding:8px">Nimic găsit</div>';
  g.classList.remove('hidden');
};
window.closeModal = closeModal;

// ================= PAGINI =================
pages.dashboard = async () => {
  const d = await api('/dashboard'), k = d.kpi;
  const tasks = await api('/tasks?f=mele');
  return `<div class="head"><div class="grow"><h1>Bună, ${esc(ME.name)}!</h1><div class="muted">Situația companiei la ${fd(META.today)} · ${esc(ME.role_name)}</div></div>
    ${can('vanzari') ? '<a class="btn primary" href="#/comenzi/nou">+ Comandă nouă</a>' : ''}</div>
  <div class="grid g4">
    <a class="kpi" href="#/comenzi"><div class="l">Comenzi active</div><div class="v">${k.active}</div></a>
    <a class="kpi" href="#/comenzi"><div class="l">Valoarea comenzilor</div><div class="v">${eur(k.value)}</div></a>
    <a class="kpi" href="#/producere"><div class="l">În producere</div><div class="v">${k.production}</div></a>
    <a class="kpi ok" href="#/comenzi"><div class="l">Gata de încărcare</div><div class="v">${k.ready}</div></a>
    <a class="kpi warn" href="#/achizitii"><div class="l">Materiale lipsă</div><div class="v">${k.missing}</div></a>
    <a class="kpi bad" href="#/comenzi"><div class="l">Comenzi în risc</div><div class="v">${k.risk}</div></a>
    <a class="kpi" href="#/plati"><div class="l">Plăți în așteptare</div><div class="v">${eur(k.pending)}</div></a>
    <a class="kpi" href="#/sarcini"><div class="l">Sarcini astăzi</div><div class="v">${k.tasks}</div></a>
  </div>
  <div class="grid g2 mt">
    <div class="card"><h2>Comenzi active</h2><div class="tbl"><table><tr><th>Comanda</th><th>Client</th><th>Produse</th><th>Deadline</th><th>Statut</th></tr>
      ${d.orders.map(o => `<tr class="click" onclick="location.hash='#/comenzi/${o.id}'"><td><b>${esc(o.number)}</b></td><td>${o.flag} ${esc(o.client)}</td><td class="small">${o.products.map(p => esc(p.name) + ' × ' + num(p.qty)).join('<br>')}</td>
      <td>${fd(o.deadline)}${o.planned_ready ? `<br><span class="small ${o.status.risk ? 'tag bad' : 'muted'}">est. ${fd(o.planned_ready)}</span>` : ''}</td><td>${tag(o.status)}${pbar(o.status.progress)}</td></tr>`).join('') || '<tr><td colspan=5 class="muted">Nicio comandă activă</td></tr>'}</table></div></div>
    <div>
      <div class="card"><h2><i class=i-asistent></i> Atenționări</h2>${d.alerts.map(a => `<a class="alert ${a.level}" href="${a.link}">${esc(a.text)}</a>`).join('') || '<div class="alert ok">Totul este în regulă.</div>'}</div>
      <div class="card mt"><h2>Sarcinile mele</h2>${taskList(tasks.slice(0, 8))}<a href="#/sarcini" class="small">Toate sarcinile →</a></div>
    </div>
  </div>`;
};
function taskList(ts) {
  return ts.length ? `<table>${ts.map(t => `<tr><td><a href="#/sarcini/${t.id}">${esc(t.title)}</a>${t.priority === 'înaltă' ? ' <span class="tag bad">prioritar</span>' : ''}<br><span class="small muted">${esc(t.details || '')}</span></td>
    <td class="small ${t.due && t.due < META.today ? 'tag bad' : ''}" style="white-space:nowrap">${fd(t.due)}</td><td><button class="btn sm ok" onclick="doneTask(${t.id}, ${JSON.stringify(t.key || '').replace(/"/g, '&quot;')})">✓</button></td></tr>`).join('')}</table>` : '<div class="muted">Nicio sarcină deschisă </div>';
}
window.doneTask = async (id, key) => {
  const m = (key || '').match(/^stage:(\d+):(\d+)$/);
  if (m) { await act(() => api(`/orders/${m[1]}/stages/${m[2]}/complete`, 'POST', {}), 'Etapa a fost confirmată'); }
  else await act(() => api(`/tasks/${id}/complete`, 'POST', {}), 'Sarcină executată');
  render();
};

// ---------- comenzi ----------
pages.comenzi = async ({ id, q }) => {
  if (id === 'nou') return orderForm();
  if (id) return orderDetail(id, q);
  const f = q.f || 'active';
  const list = await api('/orders?f=' + f);
  return `<div class="head"><div class="grow"><h1>Comenzi</h1></div>${can('vanzari') ? '<a class="btn primary" href="#/comenzi/nou">+ Comandă nouă</a>' : ''}</div>
  <div class="tabs">${[['active', 'Active'], ['livrate', 'Livrate'], ['toate', 'Toate']].map(([k, l]) => `<a href="#/comenzi?f=${k}" class="${f === k ? 'on' : ''}">${l}</a>`).join('')}</div>
  <div class="card tbl"><table><tr><th>Număr</th><th>Client</th><th>Manager</th><th>Data</th><th>Deadline</th><th>Estimat gata</th><th class="num">Valoare</th><th>Statut</th></tr>
  ${list.map(o => `<tr class="click" onclick="location.hash='#/comenzi/${o.id}'"><td><b>${esc(o.number)}</b></td><td>${o.flag} ${esc(o.client)}</td><td>${esc(o.manager || '')}</td><td>${fd(o.order_date)}</td><td>${fd(o.deadline)}</td>
    <td>${o.status.label === 'Livrată' ? '—' : fd(o.planned_ready)}</td><td class="num">${eur(o.value)}</td><td>${tag(o.status)}${pbar(o.status.progress)}</td></tr>`).join('') || '<tr><td colspan=8 class="muted">Nicio comandă</td></tr>'}</table></div>`;
};
function itemRow(i = {}) {
  return `<div class="form item" style="grid-template-columns:2fr 1fr 1fr auto;align-items:end;margin-bottom:6px">
    <label>Produs<select name="product_id">${opts(META.products, 'id', p => `${p.name} (${p.code})`, '— alege —').map(o => `<option value="${o[0]}" ${String(o[0]) === String(i.product_id) ? 'selected' : ''}>${esc(o[1])}</option>`).join('')}</select></label>
    <label>Sticle<input name="qty" type="number" min="0" step="1" value="${i.qty || ''}"></label>
    <label>Preț €/sticlă<input name="price" type="number" step="0.01" value="${i.price || ''}" placeholder="din catalog"></label>
    <button class="btn sm" type="button" onclick="this.parentElement.remove()"><i class=i-x></i></button></div>`;
}
const readItems = root => [...root.querySelectorAll('.item')].map(r => ({ product_id: Number(r.querySelector('[name=product_id]').value), qty: Number(r.querySelector('[name=qty]').value), price: Number(r.querySelector('[name=price]').value) || undefined })).filter(i => i.product_id && i.qty > 0);
function orderForm() {
  afterRender.push(() => {
    $('#addItem').onclick = () => $('#items').insertAdjacentHTML('beforeend', itemRow());
    $('#chk').onclick = async () => {
      const items = readItems($('#items')); const deadline = $('#of [name=deadline]').value;
      const r = await act(() => api('/quote', 'POST', { items, deadline }));
      $('#preview').innerHTML = planView(r, deadline) + checkTable(r.check);
    };
    $('#of').onsubmit = async e => {
      e.preventDefault(); const f = new FormData(e.target);
      const body = Object.fromEntries(f); body.advance_pct = Number(body.advance_pct); body.items = readItems($('#items'));
      const r = await act(() => api('/orders', 'POST', body), 'Comanda a fost înregistrată');
      location.hash = '#/comenzi/' + r.id;
    };
    $('#of [name=client_id]').onchange = e => { const c = META.clients.find(c => c.id == e.target.value); };
  });
  return `<div class="head"><div class="grow"><h1>Comandă nouă</h1><div class="muted">Sistemul rezervă materialele, calculează necesarul și termenul automat.</div></div></div>
  <form id="of" class="card">
    <div class="form">
      <label>Client<select name="client_id" required>${opts(META.clients, 'id', c => `${c.flag} ${c.name}`, '— alege —').map(o => `<option value="${o[0]}">${esc(o[1])}</option>`).join('')}</select></label>
      <label>Data comenzii<input type="date" name="order_date" value="${META.today}"></label>
      <label>Deadline încărcare<input type="date" name="deadline" value="${addD(META.today, 30)}" required></label>
      <label>Condiții de livrare<input name="incoterms" value="EXW Cojușna"></label>
      <label>Condiții de plată<input name="payment_terms" value="30% / 70%"></label>
      <label>Avans %<input type="number" name="advance_pct" value="30"></label>
      <label class="full">Note<textarea name="notes"></textarea></label>
    </div>
    <h3 class="mt">Produse</h3><div id="items">${itemRow()}</div>
    <div style="display:flex;gap:8px;margin-top:8px"><button class="btn" type="button" id="addItem">+ Produs</button><button class="btn" type="button" id="chk">Verifică materiale și termen</button><div class="spacer"></div><button class="btn primary">Înregistrează comanda</button></div>
  </form><div id="preview" class="mt"></div>`;
}
function checkTable(rows) {
  if (!rows?.length) return '';
  const short = rows.filter(r => r.shortage > 0);
  return `<div class="card mt"><h2>Verificarea materialelor</h2><div class="tbl"><table><tr><th>Material</th><th class="num">Fizic</th><th class="num">Rezervat altor comenzi</th><th class="num">Blocat lab.</th><th class="num">Disponibil</th><th class="num">Necesar</th><th class="num">Rezervat comenzii</th><th class="num">În achiziție</th><th class="num">Lipsă</th></tr>
  ${rows.map(r => `<tr><td>${esc(r.name)}</td><td class="num">${num(r.physical ?? '')}</td><td class="num">${num(r.reserved_other ?? 0)}</td><td class="num">${num(r.blocked ?? 0)}</td><td class="num">${num(r.available)}</td><td class="num">${num(r.need)}</td><td class="num">${num(r.reserved_this ?? 0)}</td><td class="num">${num(r.incoming ?? r.transit ?? 0)}</td>
  <td class="num" style="${r.shortage ? 'color:var(--bad);font-weight:700' : 'color:var(--muted)'}">${r.shortage ? num(r.shortage) + ' ' + esc(r.unit) : '—'}</td></tr>`).join('')}</table></div>
  ${short.length ? `<div class="alert bad"><i class=i-ban></i> Comanda nu poate intra în producere. De achiziționat: <b>${short.map(r => num(r.shortage) + ' ' + esc(r.unit) + ' ' + esc(r.name)).join(', ')}</b>.</div>` : '<div class="alert ok"><i class=i-ok></i> Toate materialele sunt disponibile.</div>'}</div>`;
}
function planView(p, deadline) {
  if (!p) return '';
  const T = META.today, end = [p.ready, deadline || p.ready].sort().pop();
  const span = Math.max(dd(end, T) + 2, 5), x = d => Math.max(0, dd(d, T)) / span * 100;
  const bar = (label, a, b, cls = '') => `<div class="grow"><span>${esc(label)}</span><div class="gtrack"><div class="gbar ${cls}" style="left:${x(a)}%;width:${Math.max((dd(b, a) + 1) / span * 100, 1)}%">${fd(a)}${a !== b ? ' → ' + fd(b) : ''}</div>${deadline ? `<div class="gdl" style="left:${x(deadline)}%" title="Deadline"></div>` : ''}</div></div>`;
  const delay = deadline ? dd(p.ready, deadline) : null;
  return `<div class="card"><h2>Planificare și termen</h2><div class="kv">
    <div><span>Materiale gata</span><b>${fd(p.materials_ready)}</b></div><div><span>Linie</span><b>${esc(p.line.line)}</b></div>
    <div><span>Producere</span><b>${p.prod_days} zile</b></div><div><span>Gata (după laborator)</span><b>${fd(p.ready)}</b></div>
    <div><span>Total</span><b>${p.days_total} zile</b></div>${deadline ? `<div><span>Deadline</span><b>${fd(deadline)}</b></div>` : ''}</div>
    <div class="gantt mt">${p.materials.filter(m => m.shortage > 0).map(m => bar(m.name, T, m.eta, 'mnt')).join('')}
    ${bar('Producere · ' + p.line.line, p.line.start, p.line.end)}${bar('Laborator', p.lab_day, p.lab_day, 'mine')}</div>
    ${p.materials.filter(m => m.shortage > 0).map(m => `<div class="small muted">• ${esc(m.name)}: ${esc(m.why)} → ${fd(m.eta)}</div>`).join('')}
    ${delay === null ? '' : delay > 0 ? `<div class="alert bad"><i class=i-alert></i> Întârziere estimată: <b>${delay} zile</b> față de deadline.</div>` : `<div class="alert ok"><i class=i-ok></i> Se încadrează în termen, rezervă ${-delay} zile.</div>`}
    <div class="small muted">Calcul: materialul care ajunge cel mai târziu → primul interval liber pe o linie compatibilă → 1 zi control laborator.</div></div>`;
}
async function orderDetail(id, q) {
  const o = await api('/orders/' + id), tab = q.t || 'etape';
  const cur = o.stages.find(s => !s.done);
  const canStage = cur && !o.cancelled && (ME.role === 'director' || ME.role === cur.role);
  afterRender.push(() => {
    const stageModal = () => formModal({ title: `Confirmă: ${cur.name}`, fields: [{ name: 'note', label: 'Comentariu (opțional)', type: 'textarea' }], submitLabel: 'Confirmă etapa',
      intro: cur.idx === 4 ? '<div class="alert info">Sistemul va rezerva materialele disponibile și va crea automat achizițiile și sarcinile pentru materialele lipsă.</div>' : cur.idx === 10 ? '<div class="alert info">Se vor crea paleții cu coduri unice și se vor amplasa automat în depozit.</div>' : cur.idx === 8 ? '<div class="alert info">Materialele rezervate vor fi consumate din stoc și se va genera numărul de lot.</div>' : '',
      submit: async v => { const r = await api(`/orders/${id}/stages/${cur.idx}/complete`, 'POST', v); toast(r.purchases?.length ? `Achiziții create: ${r.purchases.map(p => num(p.qty) + ' ' + p.material).join(', ')}` : r.pallets ? `${r.pallets.length} paleți creați` : 'Etapa confirmată'); } });
    $('#stageBtn')?.addEventListener('click', stageModal); $('#stageBtn2')?.addEventListener('click', stageModal);
    $('#editBtn')?.addEventListener('click', () => formModal({ title: 'Modifică comanda', fields: [
      { name: 'deadline', label: 'Deadline', type: 'date', value: o.deadline }, { name: 'incoterms', label: 'Livrare', value: o.incoterms }, { name: 'payment_terms', label: 'Plată', value: o.payment_terms },
      { name: 'manager_id', label: 'Manager', type: 'select', options: opts(META.users.filter(u => u.role === 'vanzari')), value: o.manager_id }, { name: 'notes', label: 'Note', type: 'textarea', value: o.notes }],
      submit: v => api('/orders/' + id, 'PUT', v) }));
    $('#qtyBtn')?.addEventListener('click', () => {
      modal(`<h2>Modifică produse și cantități</h2><div class="alert info">Rezervările și achizițiile planificate se recalculează automat.</div><div id="mitems">${o.items.map(i => itemRow(i)).join('')}</div>
        <button class="btn" onclick="document.getElementById('mitems').insertAdjacentHTML('beforeend', itemRow())">+ Produs</button>
        <div class="modal-actions"><button class="btn" onclick="closeModal()">Renunță</button><button class="btn primary" id="qok">Salvează</button></div>`);
      $('#qok').onclick = async () => { await act(() => api('/orders/' + id, 'PUT', { items: readItems($('#mitems')) }), 'Comanda a fost recalculată'); closeModal(); render(); };
    });
    $('#cancelBtn')?.addEventListener('click', async () => { if (confirm(`Anulezi comanda ${o.number}? Rezervările și achizițiile planificate vor fi eliberate.`)) { await act(() => api('/orders/' + id, 'PUT', { cancel: true }), 'Comanda a fost anulată'); render(); } });
    $('#docBtn')?.addEventListener('click', () => {
      modal(`<h2>Încarcă document</h2><div class="form"><label>Tip<select id="dtype">${['Contract', 'Anexă', 'Proforma', 'Invoice', 'Packing list', 'CMR', 'VI-1', 'Certificat de calitate', 'Design confirmat', 'Confirmare plată', 'Altele'].map(t => `<option>${t}</option>`).join('')}</select></label>
        <label>Fișier<input type="file" id="dfile"></label></div><div class="modal-actions"><button class="btn" onclick="closeModal()">Renunță</button><button class="btn primary" id="dok">Încarcă</button></div>`);
      $('#dok').onclick = async () => {
        const f = $('#dfile').files[0]; if (!f) return toast('Alege un fișier', true);
        const data = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result.split(',')[1]); fr.readAsDataURL(f); });
        await act(() => api(`/orders/${id}/documents`, 'POST', { type: $('#dtype').value, filename: f.name, data }), 'Document încărcat'); closeModal(); render();
      };
    });
  });
  const T = (k, l) => `<a href="#/comenzi/${id}?t=${k}" class="${tab === k ? 'on' : ''}">${l}</a>`;
  let body = '';
  if (tab === 'etape') body = `<ol class="steps">${o.stages.map(s => `<li class="${s.done ? 'done' : cur && s.idx === cur.idx ? 'now' : ''}"><span class="c">${s.done ? '✓' : s.idx}</span>
    <div class="t">${esc(s.name)}<small>${esc(META.roles[s.role])}${s.done ? ` · ${esc(s.done_by_name || 'sistem')} · ${fdt(s.done_at)}` : ''}${s.note ? ` · „${esc(s.note)}”` : ''}</small></div>
    ${cur && s.idx === cur.idx && canStage ? '<button class="btn primary sm" id="stageBtn">Confirmă</button>' : ''}</li>`).join('')}</ol>`;
  if (tab === 'materiale') body = (o.check.length ? checkTable(o.check) : '<div class="muted">Materialele au fost consumate în producere.</div>') +
    (o.purchases.length ? `<div class="card mt"><h2>Achiziții pentru comandă</h2><table><tr><th>Material</th><th class="num">Cantitate</th><th>Statut</th><th>ETA</th></tr>${o.purchases.map(p => `<tr><td>${esc(p.material)}</td><td class="num">${num(p.qty)} ${esc(p.unit)}</td><td><span class="tag ${p.status === 'recepționat' ? 'ok' : p.status === 'anulat' ? 'muted' : 'warn'}">${esc(p.status)}</span></td><td>${fd(p.eta)}</td></tr>`).join('')}</table><a href="#/achizitii">Gestionează achizițiile →</a></div>` : '');
  if (tab === 'plan') body = o.plan ? planView(o.plan, o.deadline) + (o.booking ? `<div class="card mt">Rezervare: <b>${esc(o.booking.line)}</b> ${fd(o.booking.start_date)} → ${fd(o.booking.end_date)}</div>` : '<div class="alert info mt">Linia se rezervă automat la finalizarea achizițiilor (etapa 6).</div>') : '<div class="muted">Producerea este finalizată.</div>';
  if (tab === 'plati') body = `<table><tr><th>Tip</th><th class="num">Sumă</th><th>Scadență</th><th>Statut</th><th>Achitat</th></tr>${o.payments.map(p => `<tr><td>${esc(p.kind)} ${p.direction === 'out' ? '(plată)' : '(încasare)'}</td><td class="num">${eur2(p.amount)}</td><td>${fd(p.due_date)}</td><td><span class="tag ${p.status === 'achitat' ? 'ok' : p.due_date < META.today ? 'bad' : 'warn'}">${esc(p.status)}</span></td><td>${fd(p.paid_date)}</td></tr>`).join('')}</table>`;
  if (tab === 'docs') body = `${['Contract', 'Proforma', 'Invoice', 'Packing list', 'CMR', 'VI-1', 'Certificat de calitate', 'Design confirmat'].map(t => `<span class="tag ${o.documents.some(d => d.type === t) ? 'ok' : 'muted'}" style="margin:2px">${o.documents.some(d => d.type === t) ? '✓' : '○'} ${t}</span>`).join('')}
    <table class="mt"><tr><th>Tip</th><th>Fișier</th><th>Încărcat de</th><th>Data</th></tr>${o.documents.map(d => `<tr><td>${esc(d.type)}</td><td><a href="/api/documents/${d.id}" target="_blank">${esc(d.filename)}</a></td><td>${esc(d.uploader)}</td><td>${fdt(d.uploaded_at)}</td></tr>`).join('') || '<tr><td colspan=4 class="muted">Niciun document</td></tr>'}</table>`;
  if (tab === 'sarcini') body = `<table><tr><th>Sarcină</th><th>Responsabil</th><th>Termen</th><th>Statut</th></tr>${o.tasks.map(t => `<tr class="click" onclick="location.hash='#/sarcini/${t.id}'"><td>${esc(t.title)}</td><td>${esc(t.assignee || META.roles[t.role] || '')}</td><td>${fd(t.due)}</td><td><span class="tag ${t.status === 'executată' ? 'ok' : t.status === 'anulată' ? 'muted' : t.due < META.today ? 'bad' : 'warn'}">${esc(t.status)}</span></td></tr>`).join('')}</table>`;
  if (tab === 'paleti') body = o.pallets.length ? `<table><tr><th>Cod</th><th>Produs</th><th class="num">Sticle</th><th>Lot</th><th>Poziție</th><th>Statut</th></tr>${o.pallets.map(p => `<tr><td><a href="#/depozit?q=${p.code}">${esc(p.code)}</a></td><td>${esc(p.product)}</td><td class="num">${num(p.qty)}</td><td>${esc(p.lot)}</td><td>${esc(p.location || '—')}</td><td>${esc(p.status)}</td></tr>`).join('')}</table>` : '<div class="muted">Paleții se creează la recepția produsului finit.</div>';
  if (tab === 'istoric') body = `<table>${o.history.map(h => `<tr><td class="small muted" style="white-space:nowrap">${fdt(h.at)}</td><td>${esc(h.user || 'sistem')}</td><td><b>${esc(h.action)}</b> ${esc(h.details)}</td></tr>`).join('')}</table>`;
  const margin = o.value - o.cost;
  return `<div class="head"><div class="grow"><a href="#/comenzi" class="small">← Comenzi</a><h1>COMANDA ${esc(o.number)} ${tag(o.status)}</h1><div class="muted">${o.flag} ${esc(o.client)} · ${esc(o.country)} · manager ${esc(o.manager || '—')}</div></div>
    <div style="display:flex;gap:6px;flex-wrap:wrap" class="noprint">${canStage ? `<button class="btn primary" id="stageBtn2">Confirmă: ${esc(cur.name)}</button>` : ''}
    ${can('vanzari') && !o.cancelled ? '<button class="btn" id="editBtn">Modifică</button><button class="btn" id="qtyBtn">Cantități</button>' : ''}<button class="btn" id="docBtn">+ Document</button>
    ${can('vanzari') && !o.cancelled && o.status.label !== 'Livrată' ? '<button class="btn" id="cancelBtn">Anulează</button>' : ''}<button class="btn" onclick="print()"><i class=i-print></i></button></div></div>
  <div class="grid g2"><div class="card"><div class="kv">
    <div><span>Data comenzii</span><b>${fd(o.order_date)}</b></div><div><span>Deadline încărcare</span><b>${fd(o.deadline)}</b></div>
    <div><span>Estimat gata</span><b style="color:${o.status.risk ? 'var(--bad)' : 'inherit'}">${fd(o.planned_ready)}</b></div><div><span>Lot</span><b>${esc(o.lot || '—')}</b></div>
    <div><span>Valoarea comenzii</span><b>${eur(o.value)}</b></div><div><span>Cost estimat producere</span><b>${eur(o.cost)}</b></div>
    <div><span>Marjă</span><b>${eur(margin)} (${o.value ? (margin / o.value * 100).toFixed(1) : 0}%)</b></div><div><span>Condiții de plată</span><b>${esc(o.payment_terms)}</b></div>
    <div><span>Livrare</span><b>${esc(o.incoterms)}</b></div>
    <div><span>Achitat</span><b style="color:var(--ok)">${eur(o.payments.filter(p => p.direction === 'in' && p.status === 'achitat').reduce((a, p) => a + p.amount, 0))}</b></div>
    <div><span>Sold de achitat</span><b>${eur(o.payments.filter(p => p.direction === 'in' && p.status !== 'achitat').reduce((a, p) => a + p.amount, 0))}</b></div>
    <div><span>Design</span><b>${o.design_confirmed ? '<i class=i-ok></i> confirmat' : '<i class=i-clock></i> neconfirmat'}</b></div></div>${o.notes ? `<p class="small">${esc(o.notes)}</p>` : ''}</div>
    <div class="card"><h2>Produse</h2><table><tr><th>Produs</th><th class="num">Sticle</th><th class="num">Cutii</th><th class="num">Paleți</th><th class="num">Preț</th><th class="num">Cost/sticlă</th><th class="num">Total</th></tr>
    ${o.items.map(i => `<tr><td>${esc(i.name)}</td><td class="num">${num(i.qty)}</td><td class="num">${num(i.boxes)}</td><td class="num">${i.pallets}</td><td class="num">${eur2(i.price)}</td><td class="num">${eur2(i.unit_cost)}</td><td class="num">${eur(i.qty * i.price)}</td></tr>`).join('')}</table></div></div>
  <div class="card mt"><div class="tabs">${T('etape', 'Etape')}${T('materiale', 'Materiale')}${T('plan', 'Planificare')}${T('plati', 'Plăți')}${T('docs', 'Documente (' + o.documents.length + ')')}${T('sarcini', 'Sarcini')}${T('paleti', 'Paleți')}${T('istoric', 'Istoric')}</div>${body}</div>`;
}
window.itemRow = itemRow;

// ---------- calculator termen ----------
pages.calculator = async () => {
  afterRender.push(() => {
    $('#qAdd').onclick = () => $('#qitems').insertAdjacentHTML('beforeend', itemRow());
    $('#qgo').onclick = async () => {
      const items = readItems($('#qitems')), deadline = $('#qdl').value;
      const r = await act(() => api('/quote', 'POST', { items, deadline, design_ok: $('#qdes').checked }));
      const val = items.reduce((a, i) => a + i.qty * (i.price || META.products.find(p => p.id === i.product_id).price), 0);
      $('#qres').innerHTML = planView(r, deadline) + `<div class="card mt"><div class="kv"><div><span>Valoare estimată</span><b>${eur(val)}</b></div><div><span>Cost producere</span><b>${eur(r.cost)}</b></div><div><span>Marjă</span><b>${val ? ((val - r.cost) / val * 100).toFixed(1) : 0}%</b></div>
        <div><span>Cutii / paleți</span><b>${r.packaging.map(p => p.boxes + ' / ' + p.pallets).join(', ')}</b></div></div></div>` + checkTable(r.check);
    };
  });
  return `<div class="head"><div class="grow"><h1>Calculator termen de livrare</h1><div class="muted">Răspunde clientului fără să consulți cinci persoane: stocuri reale, rezervări, termenele furnizorilor și calendarul celor 8 linii.</div></div></div>
  <div class="card"><div id="qitems">${itemRow()}</div><div class="form" style="grid-template-columns:auto 1fr auto auto;align-items:end;margin-top:8px">
  <button class="btn" id="qAdd">+ Produs</button><label>Termen solicitat de client<input type="date" id="qdl" value="${addD(META.today, 21)}"></label><label class="chk"><input type="checkbox" id="qdes"> Design deja confirmat</label><button class="btn primary" id="qgo">Calculează</button></div></div>
  <div id="qres" class="mt"></div>`;
};

// ---------- sarcini & raport ----------
pages.sarcini = async ({ id, q }) => {
  if (id) return taskDetail(id);
  const f = q.f || 'mele';
  const list = await api('/tasks?f=' + f);
  afterRender.push(() => $('#newTask').onclick = () => formModal({ title: 'Sarcină nouă', fields: [
    { name: 'title', label: 'Titlu', full: true, required: true }, { name: 'details', label: 'Detalii', type: 'textarea' },
    { name: 'role', label: 'Departament', type: 'select', options: roleOpts(), value: ME.role }, { name: 'assignee_id', label: 'Responsabil', type: 'select', options: opts(META.users, 'id', u => `${u.name} (${META.roles[u.role]})`, '— tot departamentul —') },
    { name: 'due', label: 'Termen', type: 'date', value: addD(META.today, 1) }, { name: 'priority', label: 'Prioritate', type: 'select', options: [['normală', 'Normală'], ['înaltă', 'Înaltă']] }],
    submit: v => api('/tasks', 'POST', v) }));
  return `<div class="head"><div class="grow"><h1>Sarcini</h1><div class="muted">Fiecare sarcină are responsabil, termen, statut și istoric. Sarcinile nerezolvate primesc reminder; cele critice ajung la director.</div></div><button class="btn primary" id="newTask">+ Sarcină</button></div>
  <div class="tabs">${[['mele', 'Ale mele'], ['toate', 'Toate deschise'], ['restante', 'Restante'], ['executate', 'Executate']].map(([k, l]) => `<a href="#/sarcini?f=${k}" class="${f === k ? 'on' : ''}">${l}</a>`).join('')}</div>
  <div class="card tbl"><table><tr><th>Sarcină</th><th>Comandă</th><th>Departament / responsabil</th><th>Termen</th><th>Statut</th><th></th></tr>
  ${list.map(t => `<tr><td><a href="#/sarcini/${t.id}">${esc(t.title)}</a>${t.priority === 'înaltă' ? ' <span class="tag bad">prioritar</span>' : ''}<br><span class="small muted">${esc(t.details || '')}</span></td>
    <td>${t.order_id ? `<a href="#/comenzi/${t.order_id}">${esc(t.number)}</a>` : ''}</td><td>${esc(META.roles[t.role] || '')}${t.assignee ? ' · ' + esc(t.assignee) : ''}</td>
    <td><span class="${t.status !== 'executată' && t.due && t.due < META.today ? 'tag bad' : ''}">${fd(t.due)}</span></td><td><span class="tag ${t.status === 'executată' ? 'ok' : 'warn'}">${esc(t.status)}</span></td>
    <td>${t.status !== 'executată' ? `<button class="btn sm ok" onclick="doneTask(${t.id}, '${esc(t.key || '')}')">✓ Executat</button>` : ''}</td></tr>`).join('') || '<tr><td colspan=6 class="muted">Nicio sarcină</td></tr>'}</table></div>`;
};
async function taskDetail(id) {
  const t = await api('/tasks/' + id);
  afterRender.push(() => {
    $('#tcBtn').onclick = async () => { const text = $('#tc').value.trim(); if (!text) return; await act(() => api(`/tasks/${id}/comment`, 'POST', { text, problem: $('#tprob').checked }), 'Salvat'); render(); };
    $('#tAssign')?.addEventListener('click', () => formModal({ title: 'Reatribuie', fields: [{ name: 'assignee_id', label: 'Responsabil', type: 'select', options: opts(META.users, 'id', u => `${u.name} (${META.roles[u.role]})`, '— departament —'), value: t.assignee_id }, { name: 'due', label: 'Termen', type: 'date', value: t.due }], submit: v => api('/tasks/' + id, 'PUT', v) }));
  });
  return `<div class="head"><div class="grow"><a href="#/sarcini" class="small">← Sarcini</a><h1>${esc(t.title)}</h1><div class="muted">${esc(META.roles[t.role] || '')}${t.assignee ? ' · ' + esc(t.assignee) : ''} · termen ${fd(t.due)} · <span class="tag ${t.status === 'executată' ? 'ok' : 'warn'}">${esc(t.status)}</span></div></div>
    ${t.status !== 'executată' ? `<button class="btn" id="tAssign">Reatribuie</button><button class="btn ok" onclick="doneTask(${t.id}, '${esc(t.key || '')}')">✓ Executat</button>` : ''}</div>
  <div class="grid g2"><div class="card"><h2>Detalii</h2><p>${esc(t.details || '—')}</p>${t.order_id ? `<p>Comanda: <a href="#/comenzi/${t.order_id}">${esc(t.number)}</a></p>` : ''}<p class="small muted">Creată ${fdt(t.created_at)} · sursă: ${esc(t.source)}${t.done_at ? ` · executată ${fdt(t.done_at)} de ${esc(t.done_by_name)}` : ''}</p>
    <h3>Comentarii</h3>${t.comments.map(c => `<div class="alert info"><b>${esc(c.name)}</b> · <span class="small">${fdt(c.at)}</span><br>${esc(c.text)}</div>`).join('') || '<div class="muted small">—</div>'}
    <textarea id="tc" placeholder="Comentariu…"></textarea><div style="display:flex;gap:8px;margin-top:6px;align-items:center"><label class="chk"><input type="checkbox" id="tprob"> <i class=i-alert></i> Există o problemă (informează conducerea)</label><div class="spacer"></div><button class="btn" id="tcBtn">Adaugă</button></div></div>
    <div class="card"><h2>Istoric</h2><table>${t.history.map(h => `<tr><td class="small muted">${fdt(h.at)}</td><td>${esc(h.user || 'sistem')}</td><td>${esc(h.action)} ${esc(h.details)}</td></tr>`).join('')}</table></div></div>`;
}
pages.raport = async ({ q }) => {
  const r = await api('/report/daily' + (q.user ? '?user=' + q.user : ''));
  afterRender.push(() => { $('#ruser')?.addEventListener('change', e => location.hash = '#/raport?user=' + e.target.value); document.querySelectorAll('.rchk').forEach(c => c.onchange = () => { const n = document.querySelectorAll('.rchk:checked').length; $('#rprog').textContent = `${n} / ${r.tasks.length} executate`; }); });
  return `<div class="head noprint"><div class="grow"><h1>Raport zilnic</h1><div class="muted">Generat automat în fiecare dimineață (${esc('07:45')}) și trimis pe Telegram. Se poate imprima.</div></div>
    ${ME.role === 'director' ? `<select id="ruser" style="width:auto">${META.users.map(u => `<option value="${u.id}" ${String(u.id) === String(q.user || ME.id) ? 'selected' : ''}>${esc(u.name)} · ${esc(META.roles[u.role])}</option>`).join('')}</select>` : ''}<button class="btn primary" onclick="print()"><i class=i-print></i> Imprimă</button></div>
  <div class="card"><h1>EXPERTVIN – DAILY REPORT</h1><div class="muted">${fd(r.date)} · ${esc(r.user)} · ${esc(r.role)}</div><div id="rprog" class="small muted mt">0 / ${r.tasks.length} executate</div>
  <table class="mt">${r.tasks.map(t => `<tr><td style="width:30px"><input type="checkbox" class="rchk" style="width:18px;height:18px"></td><td><b>${esc(t.title)}</b>${t.priority === 'înaltă' ? ' <i class="i-dot dotbad"></i>' : ''}<br><span class="small muted">${t.number ? esc(t.number) + ' · ' : ''}${esc(t.details || '')}</span></td><td style="white-space:nowrap">${t.due ? 'până la ' + fd(t.due) : ''}</td></tr>`).join('') || '<tr><td>Nicio sarcină </td></tr>'}</table>
  ${r.alerts.length ? `<h2 class="mt">Necesită atenție prioritară</h2>${r.alerts.map(a => `<div class="alert ${a.level}">${esc(a.text)}</div>`).join('')}` : ''}</div>`;
};

// ---------- produse ----------
pages.produse = async ({ id }) => {
  if (id) return productDetail(id);
  const list = await api('/products');
  afterRender.push(() => $('#np')?.addEventListener('click', () => formModal({ title: 'Produs nou', fields: productFields({}), submit: v => api('/products', 'POST', v) })));
  return `<div class="head"><div class="grow"><h1>Produse – pașapoarte digitale</h1></div>${can('tehnolog') ? '<button class="btn primary" id="np">+ Produs</button>' : ''}</div>
  <div class="card tbl"><table><tr><th>Cod</th><th>Produs</th><th>EAN</th><th>Categorie</th><th>Linii</th><th class="num">Preț</th><th class="num">Cost</th><th class="num">Marjă</th><th class="num">Stoc (sticle)</th></tr>
  ${list.map(p => `<tr class="click" onclick="location.hash='#/produse/${p.id}'"><td>${esc(p.code)}</td><td><b>${esc(p.name)}</b> <span class="small muted">${esc(p.style || '')} ${p.volume} L</span></td><td class="small">${esc(p.ean)}</td><td>${esc(p.category)}</td><td>${esc(p.lines)}</td>
    <td class="num">${eur2(p.price)}</td><td class="num">${eur2(p.unit_cost)}</td><td class="num">${((p.price - p.unit_cost) / p.price * 100).toFixed(1)}%</td><td class="num">${num(p.stock)}</td></tr>`).join('')}</table></div>`;
};
const productFields = p => [{ name: 'code', label: 'Cod', value: p.code }, { name: 'ean', label: 'EAN', value: p.ean }, { name: 'name', label: 'Denumire', value: p.name },
  { name: 'volume', label: 'Volum (L)', type: 'number', step: '0.01', value: p.volume ?? 0.75 }, { name: 'style', label: 'Tip / stil', value: p.style }, { name: 'category', label: 'Categorie', type: 'select', options: ['Vinuri spumante', 'Vinuri liniștite', 'Cocktailuri', 'Băuturi spirtoase', 'Fără alcool'].map(c => [c, c]), value: p.category },
  { name: 'price', label: 'Preț listă €/sticlă', type: 'number', step: '0.01', value: p.price }, { name: 'bottles_per_box', label: 'Sticle / cutie', type: 'number', value: p.bottles_per_box ?? 6 },
  { name: 'boxes_per_pallet', label: 'Cutii / palet', type: 'number', value: p.boxes_per_pallet ?? 80 }, { name: 'lines', label: 'Linii compatibile (ex: 1,2)', value: p.lines }, { name: 'specs', label: 'Specificații tehnice', type: 'textarea', value: p.specs }];
async function productDetail(id) {
  const [p, mats] = await Promise.all([api('/products/' + id), api('/materials')]);
  afterRender.push(() => {
    $('#ep')?.addEventListener('click', () => formModal({ title: 'Editează produsul', fields: productFields(p), submit: v => api('/products/' + id, 'PUT', v) }));
    $('#ab')?.addEventListener('click', () => formModal({ title: 'Adaugă material în rețetă', fields: [{ name: 'material_id', label: 'Material', type: 'select', options: opts(mats, 'id', m => `${m.name} (${m.unit})`) },
      { name: 'qty', label: 'Cantitate', type: 'number', step: '0.001', value: 1 }, { name: 'per', label: 'Per', type: 'select', options: [['bottle', 'sticlă'], ['box', 'cutie'], ['pallet', 'palet']] }, { name: 'waste_pct', label: 'Rezervă tehnologică %', type: 'number', value: 0 }],
      submit: v => api(`/products/${id}/bom`, 'POST', v) }));
  });
  const per = { bottle: 'sticlă', box: 'cutie', pallet: 'palet' };
  return `<div class="head"><div class="grow"><a href="#/produse" class="small">← Produse</a><h1>${esc(p.name)}</h1><div class="muted">${esc(p.code)} · EAN ${esc(p.ean)} · ${esc(p.style)} · ${p.volume} L</div></div>${can('tehnolog') ? '<button class="btn" id="ep">Editează</button>' : ''}</div>
  <div class="grid g2"><div class="card"><h2>Pașaport</h2><div class="kv"><div><span>Categorie</span><b>${esc(p.category)}</b></div><div><span>Linii compatibile</span><b>${esc(p.lines)}</b></div>
    <div><span>Ambalare</span><b>${p.bottles_per_box} sticle/cutie · ${p.boxes_per_pallet} cutii/palet</b></div><div><span>Sticle / palet</span><b>${num(p.bottles_per_box * p.boxes_per_pallet)}</b></div></div><p>${esc(p.specs || '')}</p></div>
    <div class="card"><h2>Calcul preț</h2><div class="kv"><div><span>Cost real / sticlă</span><b>${eur2(p.unit_cost)}</b></div><div><span>Preț listă</span><b>${eur2(p.price)}</b></div>
    <div><span>Marjă</span><b>${p.margin_pct.toFixed(1)}%</b></div><div><span>Preț minim (marjă 15%)</span><b>${eur2(p.min_price)}</b></div></div><p class="small muted">Cost = materiale din rețetă × prețul de achiziție + 0,35 € manoperă/energie.</p></div></div>
  <div class="card mt"><div class="head"><h2 class="grow">Rețetă și ambalaj (BOM)</h2>${can('tehnolog') ? '<button class="btn sm" id="ab">+ Material</button>' : ''}</div>
  <table><tr><th>Material</th><th class="num">Cantitate</th><th>Per</th><th class="num">Rezervă %</th><th class="num">Cost unitar</th><th></th></tr>${p.bom.map(b => `<tr><td>${esc(b.name)} <span class="small muted">${esc(b.code)}</span></td><td class="num">${num(b.qty)} ${esc(b.unit)}</td><td>${per[b.per]}</td><td class="num">${b.waste_pct}</td><td class="num">${eur2(b.unit_cost)}</td>
  <td>${can('tehnolog') ? `<button class="btn sm" onclick="if(confirm('Elimini din rețetă?')) act(()=>api('/bom/${b.id}','DELETE')).then(render)"><i class=i-x></i></button>` : ''}</td></tr>`).join('')}</table></div>
  <div class="card mt"><h2>Stoc produs finit</h2>${p.pallets.length ? `<table><tr><th>Palet</th><th class="num">Sticle</th><th>Lot</th><th>Poziție</th></tr>${p.pallets.map(x => `<tr><td><a href="#/depozit?q=${x.code}">${esc(x.code)}</a></td><td class="num">${num(x.qty)}</td><td>${esc(x.lot)}</td><td>${esc(x.location || '—')}</td></tr>`).join('')}</table>` : '<div class="muted">Fără stoc</div>'}</div>`;
}

// ---------- materiale ----------
pages.materiale = async ({ q }) => {
  const tab = q.t || 'stoc';
  if (tab === 'prognoza') {
    const m = q.m || 3, f = await api('/forecast?months=' + m);
    return matTabs(tab) + `<div class="card"><div class="head"><div class="grow"><h2>Prognoza achizițiilor</h2><div class="small muted">Consum mediu lunar din ultimele 6 luni × orizont + stoc de siguranță − (disponibil + în transport)</div></div>
      ${[3, 6].map(x => `<a class="btn ${String(m) === String(x) ? 'primary' : ''}" href="#/materiale?t=prognoza&m=${x}">${x} luni</a>`).join(' ')}</div>
      <table><tr><th>Material</th><th class="num">Consum lunar</th><th class="num">Necesar ${m} luni</th><th class="num">Disponibil</th><th class="num">În transport</th><th class="num">De comandat</th><th class="num">Valoare</th><th class="num">Termen livrare</th></tr>
      ${f.map(x => `<tr><td>${esc(x.name)}</td><td class="num">${num(x.monthly)}</td><td class="num">${num(x.required)}</td><td class="num">${num(x.available)}</td><td class="num">${num(x.transit)}</td><td class="num" style="${x.to_buy ? 'font-weight:700;color:var(--wine)' : ''}">${x.to_buy ? num(x.to_buy) + ' ' + esc(x.unit) : '—'}</td><td class="num">${x.value ? eur(x.value) : ''}</td><td class="num">${x.lead} z</td></tr>`).join('')}</table>
      <div class="kv mt"><div><span>Total de achiziționat</span><b>${eur(f.reduce((a, x) => a + x.value, 0))}</b></div></div></div>`;
  }
  const list = await api('/materials');
  window._mats = list;
  afterRender.push(() => $('#nm')?.addEventListener('click', () => formModal({ title: 'Material nou', fields: matFields({}), submit: v => api('/materials', 'POST', v) })));
  return matTabs(tab) + `<div class="card tbl"><div class="head"><div class="grow small muted">Stocul fizic, rezervat, blocat de laborator, disponibil și în transport — separat, ca doi manageri să nu promită aceleași materiale.</div>${can('tehnolog', 'logistica') ? '<button class="btn primary" id="nm">+ Material</button>' : ''}</div>
  <table><tr><th>Material</th><th>Furnizor</th><th class="num">Fizic</th><th class="num">Rezervat</th><th class="num">Blocat lab.</th><th class="num">Disponibil</th><th class="num">În transport</th><th class="num">Stoc sigur.</th><th class="num">Termen</th><th></th></tr>
  ${list.map(m => `<tr><td><b>${esc(m.name)}</b><br><span class="small muted">${esc(m.code)} · ${esc(m.category)}${m.design_confirm ? ' · design' : ''}${m.prepay ? ' · preplată' : ''}</span></td><td class="small">${esc(m.supplier || '')}</td>
    <td class="num">${num(m.qty_physical)}</td><td class="num">${num(m.reserved)}</td><td class="num" style="${m.qty_blocked ? 'color:var(--warn)' : ''}">${num(m.qty_blocked)}</td>
    <td class="num" style="font-weight:700;${m.available < m.safety_stock ? 'color:var(--bad)' : ''}">${num(m.available)} ${esc(m.unit)}</td><td class="num">${num(m.transit)}</td><td class="num">${num(m.safety_stock)}</td><td class="num">${m.lead_days}+${m.transport_days} z</td>
    <td style="white-space:nowrap">${can('tehnolog', 'logistica') ? `<button class="btn sm" onclick="editMat(${m.id})"><i class=i-edit></i></button>` : ''}${can('depozit') ? ` <button class="btn sm" onclick="adjMat(${m.id})">Inventar</button>` : ''}${can('laborator') ? (m.qty_blocked ? ` <button class="btn sm" onclick="relMat(${m.id})">Deblochează</button>` : ` <button class="btn sm" onclick="blkMat(${m.id})">Blochează</button>`) : ''}${can('logistica') ? ` <button class="btn sm" onclick="buyMat(${m.id})">Comandă</button>` : ''}</td></tr>`).join('')}</table></div>`;
};
const matTabs = t => `<div class="head"><div class="grow"><h1>Materiale & stoc</h1></div></div><div class="tabs"><a href="#/materiale" class="${t === 'stoc' ? 'on' : ''}">Stoc</a><a href="#/materiale?t=prognoza" class="${t === 'prognoza' ? 'on' : ''}">Prognoza achizițiilor</a></div>`;
const matFields = m => [{ name: 'code', label: 'Cod', value: m.code }, { name: 'name', label: 'Denumire', value: m.name }, { name: 'unit', label: 'Unitate', value: m.unit || 'buc' },
  { name: 'category', label: 'Categorie', value: m.category }, { name: 'supplier_id', label: 'Furnizor', type: 'select', options: opts(META.suppliers), value: m.supplier_id },
  { name: 'lead_days', label: 'Termen fabricare (zile)', type: 'number', value: m.lead_days ?? 7 }, { name: 'transport_days', label: 'Transport (zile)', type: 'number', value: m.transport_days ?? 2 },
  { name: 'moq', label: 'Cantitate minimă comandă', type: 'number', value: m.moq ?? 0 }, { name: 'unit_cost', label: 'Preț unitar €', type: 'number', step: '0.0001', value: m.unit_cost ?? 0 },
  { name: 'safety_stock', label: 'Stoc de siguranță', type: 'number', value: m.safety_stock ?? 0 }, { name: 'prepay', label: 'Necesită preplată', type: 'checkbox', value: m.prepay }, { name: 'design_confirm', label: 'Necesită confirmarea designului', type: 'checkbox', value: m.design_confirm }];
const mat = id => window._mats.find(m => m.id === id);
window.editMat = id => formModal({ title: 'Editează material', fields: matFields(mat(id)), submit: v => api('/materials/' + id, 'PUT', { ...v, prepay: v.prepay ? 1 : 0, design_confirm: v.design_confirm ? 1 : 0 }) });
window.adjMat = id => formModal({ title: `Inventariere: ${mat(id).name}`, fields: [{ name: 'qty', label: `Cantitate fizică numărată (${mat(id).unit})`, type: 'number', value: mat(id).qty_physical }, { name: 'reason', label: 'Motiv / comentariu' }], submit: v => api(`/materials/${id}/adjust`, 'POST', v) });
window.blkMat = id => formModal({ title: `Blochează (laborator): ${mat(id).name}`, fields: [{ name: 'qty', label: 'Cantitate', type: 'number' }, { name: 'reason', label: 'Motiv' }], submit: v => api(`/materials/${id}/block`, 'POST', v) });
window.relMat = id => formModal({ title: `Deblochează: ${mat(id).name}`, fields: [{ name: 'qty', label: `Cantitate (max ${mat(id).qty_blocked})`, type: 'number', value: mat(id).qty_blocked }], submit: v => api(`/materials/${id}/release`, 'POST', v) });
window.buyMat = id => formModal({ title: `Achiziție: ${mat(id).name}`, fields: [{ name: 'qty', label: 'Cantitate', type: 'number', value: Math.max(mat(id).moq, mat(id).safety_stock) }, { name: 'supplier_id', label: 'Furnizor', type: 'select', options: opts(META.suppliers), value: mat(id).supplier_id }], submit: v => api('/purchases', 'POST', { ...v, material_id: id }) });

// ---------- achiziții & furnizori ----------
pages.achizitii = async ({ q }) => {
  const f = q.f || 'deschise', list = await api('/purchases?f=' + f);
  window._pur = list;
  const st = { planificat: 'warn', comandat: 'info', 'în transport': 'info', recepționat: 'ok', anulat: 'muted' };
  return `<div class="head"><div class="grow"><h1>Achiziții</h1><div class="muted">Create automat din lipsurile comenzilor sau manual. Recepția crește stocul și rezervă automat pentru comanda asociată.</div></div></div>
  <div class="tabs"><a href="#/achizitii" class="${f === 'deschise' ? 'on' : ''}">În curs</a><a href="#/achizitii?f=toate" class="${f === 'toate' ? 'on' : ''}">Toate</a></div>
  <div class="card tbl"><table><tr><th>#</th><th>Material</th><th class="num">Cantitate</th><th>Furnizor</th><th>Comandă</th><th>Statut</th><th>ETA</th><th class="num">Valoare</th><th></th></tr>
  ${list.map(p => `<tr><td>${p.id}</td><td>${esc(p.material)}</td><td class="num">${num(p.qty)} ${esc(p.unit)}</td><td>${esc(p.supplier || '')}</td><td>${p.order_id ? `<a href="#/comenzi/${p.order_id}">${esc(p.number)}</a>` : 'stoc'}</td>
    <td><span class="tag ${st[p.status]}">${esc(p.status)}</span>${p.received_blocked ? ' <span class="tag warn">blocat lab.</span>' : ''}</td><td>${fd(p.eta)}</td><td class="num">${eur(p.qty * p.unit_cost)}</td>
    <td style="white-space:nowrap">${p.status === 'planificat' && can('logistica') ? `<button class="btn sm primary" onclick="purOrder(${p.id})">Comandat</button>` : ''}
    ${['comandat', 'în transport'].includes(p.status) && can('logistica') ? `<button class="btn sm" onclick="purEta(${p.id})">ETA</button>` : ''}
    ${['comandat', 'în transport'].includes(p.status) && can('depozit', 'logistica') ? `<button class="btn sm ok" onclick="purRecv(${p.id})">Recepționat</button>` : ''}</td></tr>`).join('') || '<tr><td colspan=9 class="muted">Nicio achiziție în curs</td></tr>'}</table></div>`;
};
window.purOrder = id => formModal({ title: 'Comandă transmisă furnizorului', fields: [{ name: 'eta', label: 'Data estimată de recepție', type: 'date' }, { name: 'qty', label: 'Cantitate comandată', type: 'number', value: window._pur.find(p => p.id === id).qty }], submit: v => api('/purchases/' + id, 'PUT', { ...v, status: 'comandat' }) });
window.purEta = id => formModal({ title: 'Actualizează ETA', fields: [{ name: 'eta', label: 'Data estimată de recepție', type: 'date', value: window._pur.find(p => p.id === id).eta }, { name: 'status', label: 'Statut', type: 'select', options: [['comandat', 'comandat'], ['în transport', 'în transport']] }], submit: v => api('/purchases/' + id, 'PUT', v) });
window.purRecv = id => formModal({ title: 'Recepție materiale', fields: [{ name: 'blocked', label: 'Blochează până la verificarea laboratorului', type: 'checkbox' }], submitLabel: 'Confirmă recepția', submit: v => api('/purchases/' + id, 'PUT', { status: 'recepționat', blocked: v.blocked }) });
pages.furnizori = async () => {
  const list = await api('/suppliers');
  afterRender.push(() => $('#ns')?.addEventListener('click', () => formModal({ title: 'Furnizor nou', fields: supFields({}), submit: v => api('/suppliers', 'POST', v) })));
  window._sup = list;
  return `<div class="head"><div class="grow"><h1>Furnizori</h1><div class="muted">Evidența întârzierilor și a materialelor livrate.</div></div>${can('logistica') ? '<button class="btn primary" id="ns">+ Furnizor</button>' : ''}</div>
  <div class="card tbl"><table><tr><th>Furnizor</th><th>Țară</th><th>Contact</th><th>Materiale</th><th class="num">Achiziții</th><th class="num">Livrări cu întârziere</th><th class="num">Întârziere medie</th><th></th></tr>
  ${list.map(s => `<tr><td><b>${esc(s.name)}</b></td><td>${esc(s.country)}</td><td class="small">${esc(s.contact || '')} ${esc(s.phone || '')} ${esc(s.email || '')}</td><td class="small">${s.materials.map(esc).join(', ')}</td><td class="num">${s.purchases}</td>
  <td class="num">${s.received ? `${s.late} / ${s.received}` : '—'}</td><td class="num">${s.avg_delay ? s.avg_delay.toFixed(1) + ' z' : '—'}</td><td>${can('logistica') ? `<button class="btn sm" onclick="editSup(${s.id})"><i class=i-edit></i></button>` : ''}</td></tr>`).join('')}</table></div>`;
};
const supFields = s => [{ name: 'name', label: 'Denumire', value: s.name }, { name: 'country', label: 'Țară', value: s.country }, { name: 'contact', label: 'Persoană de contact', value: s.contact }, { name: 'phone', label: 'Telefon', value: s.phone }, { name: 'email', label: 'Email', value: s.email }, { name: 'notes', label: 'Note', type: 'textarea', value: s.notes }];
window.editSup = id => formModal({ title: 'Editează furnizor', fields: supFields(window._sup.find(s => s.id === id)), submit: v => api('/suppliers/' + id, 'PUT', v) });

// ---------- producere ----------
pages.producere = async ({ q }) => {
  const d = await api('/lines' + (q.from ? '?from=' + q.from : '')), span = dd(d.to, d.from) + 1;
  const x = dt => dd(dt, d.from) / span * 100;
  afterRender.push(() => $('#nb')?.addEventListener('click', () => formModal({ title: 'Rezervare linie (mentenanță / producție)', fields: [{ name: 'line_id', label: 'Linia', type: 'select', options: opts(d.lines) },
    { name: 'start_date', label: 'De la', type: 'date', value: META.today }, { name: 'end_date', label: 'Până la', type: 'date', value: META.today }, { name: 'note', label: 'Motiv', value: 'Mentenanță' }], submit: v => api('/lines/bookings', 'POST', v) })));
  window._lines = d.lines;
  return `<div class="head"><div class="grow"><h1>Calendarul liniilor de producere</h1><div class="muted">${fd(d.from)} → ${fd(d.to)} · rezervările se fac automat când comanda are toate materialele.</div></div>
    <a class="btn" href="#/producere?from=${addD(d.from, -14)}">←</a><a class="btn" href="#/producere">Azi</a><a class="btn" href="#/producere?from=${addD(d.from, 14)}">→</a>${can('tehnolog', 'producere') ? '<button class="btn primary" id="nb">+ Rezervare</button>' : ''}</div>
  <div class="card"><div class="gantt">${d.lines.map(l => `<div class="grow"><span><b>${esc(l.name)}</b><br><span class="small muted">${num(l.capacity_per_day)} sticle/zi ${can('tehnolog') ? `<a href="javascript:capLine(${l.id})"><i class=i-edit></i></a>` : ''}</span></span><div class="gtrack" style="height:34px">
    <div class="gtoday" style="left:${x(META.today)}%"></div>
    ${d.bookings.filter(b => b.line_id === l.id).map(b => `<div class="gbar ${b.order_id ? '' : 'mnt'}" title="${esc(b.number || b.note)} ${fd(b.start_date)}–${fd(b.end_date)}" style="left:${Math.max(0, x(b.start_date))}%;width:${Math.max(1.5, (dd(b.end_date, b.start_date) + 1) / span * 100)}%;cursor:pointer" onclick="${b.order_id ? `location.hash='#/comenzi/${b.order_id}'` : can('tehnolog', 'producere') ? `if(confirm('Ștergi rezervarea?')) act(()=>api('/lines/bookings/${b.id}','DELETE')).then(render)` : ''}">${esc(b.number ? b.number + ' · ' + (b.client || '') : b.note)}</div>`).join('')}</div></div>`).join('')}</div>
  <div class="small muted mt">Linia verticală închisă = azi · gri = mentenanță · vișiniu = comenzi.</div></div>`;
};
window.capLine = id => { const l = window._lines.find(l => l.id === id); formModal({ title: l.name, fields: [{ name: 'capacity_per_day', label: 'Capacitate sticle/zi', type: 'number', value: l.capacity_per_day }, { name: 'active', label: 'Activă', type: 'checkbox', value: l.active }], submit: v => api('/lines/' + id, 'PUT', { ...v, active: v.active ? 1 : 0 }) }); };

// ---------- depozit ----------
pages.depozit = async ({ q }) => {
  const w = await api('/warehouse'), hall = q.h || 'H1', term = (q.q || '').toLowerCase();
  const byLoc = Object.fromEntries(w.pallets.filter(p => p.location).map(p => [p.location, p]));
  const match = p => term && (p.code.toLowerCase().includes(term) || p.product.toLowerCase().includes(term) || (p.location || '').toLowerCase().includes(term) || (p.lot || '').toLowerCase().includes(term) || (p.client || '').toLowerCase().includes(term));
  const hits = w.pallets.filter(match);
  const h = hits.find(p => p.location) ? hits.find(p => p.location).location.slice(0, 2) : hall;
  const locs = w.locations.filter(l => l.hall === h);
  window._pal = w.pallets;
  afterRender.push(() => {
    $('#wq').onkeydown = e => { if (e.key === 'Enter') location.hash = `#/depozit?q=${encodeURIComponent(e.target.value)}`; };
    $('#rp')?.addEventListener('click', () => receivePallet());
  });
  let grid = '<div></div>' + [...Array(8)].map((_, i) => `<div class="lbl">${String(i + 1).padStart(2, '0')}</div>`).join('');
  for (const r of 'ABCD') {
    grid += `<div class="lbl">${r}</div>`;
    for (let c = 1; c <= 8; c++) {
      const code = `${h}-${r}${String(c).padStart(2, '0')}`, p = byLoc[code];
      grid += `<div class="cell ${p ? 'occ' : 'free'} ${term ? (p && match(p) ? 'hit' : 'dim') : ''}" onclick="${p ? `palletModal('${p.code}')` : can('depozit') ? `receivePallet('${code}')` : ''}" title="${code}">${r}${String(c).padStart(2, '0')}${p ? `<span>${esc(p.product.split(' ').slice(0, 2).join(' '))}</span><span>${num(p.qty)}</span>` : ''}</div>`;
    }
  }
  return `<div class="head"><div class="grow"><h1>Depozit digital</h1><div class="muted">Fiecare poziție are un cod unic, fiecare palet un pașaport. Click pe o poziție pentru detalii, transfer sau etichetă.</div></div>${can('depozit') ? '<button class="btn primary" id="rp">+ Recepție palet</button>' : ''}</div>
  <div class="card"><div class="head"><input id="wq" placeholder="Caută produs, cod palet, lot, client sau poziție (ex: H1-B03) și apasă Enter" value="${esc(q.q || '')}" style="flex:1">
    ${['H1', 'H2'].map(x => `<a class="btn ${h === x ? 'primary' : ''}" href="#/depozit?h=${x}">Hala ${x.slice(1)}</a>`).join('')}</div>
  <div class="grid" style="grid-template-columns:2fr 1fr"><div><div class="wh">${grid}<div></div><div style="grid-column:2/-1" class="alert warn small"><i class=i-truck></i> Zonă de încărcare · Rampa 1–2</div></div>
    <div class="small muted">Ocupate: ${locs.filter(l => byLoc[l.code]).length} / ${locs.length} poziții</div></div>
    <div>${term ? `<h3>Rezultat: ${hits.length} paleți · ${num(hits.reduce((a, p) => a + p.qty, 0))} sticle</h3>${hits.map(p => `<div class="alert info" style="cursor:pointer" onclick="palletModal('${p.code}')"><b>${esc(p.product)}</b> · ${num(p.qty)} buc.<br><span class="small">${esc(p.code)} · ${esc(p.location || 'fără poziție')} · lot ${esc(p.lot)}</span></div>`).join('')}` : `<h3>Stoc pe produse</h3>${Object.entries(w.pallets.reduce((a, p) => { a[p.product] = (a[p.product] || 0) + p.qty; return a; }, {})).map(([k, v]) => `<div class="hbar" style="grid-template-columns:1fr 90px"><a href="#/depozit?q=${encodeURIComponent(k)}">${esc(k)}</a><span class="num">${num(v)}</span></div>`).join('')}`}</div></div></div>`;
};
window.palletModal = async code => {
  const p = await api('/pallets/' + code);
  modal(`<h2>Pașaport palet ${esc(p.code)}</h2><div class="kv"><div><span>Produs</span><b>${esc(p.product)}</b></div><div><span>Cantitate</span><b>${num(p.qty)} sticle</b></div><div><span>Lot</span><b>${esc(p.lot || '—')}</b></div>
    <div><span>Data fabricării</span><b>${fd(p.prod_date)}</b></div><div><span>Client</span><b>${esc(p.client || '—')}</b></div><div><span>Comanda</span><b>${p.order_id ? `<a href="#/comenzi/${p.order_id}" onclick="closeModal()">${esc(p.number)}</a>` : '—'}</b></div>
    <div><span>Țara de destinație</span><b>${esc(p.dest_country || '—')}</b></div><div><span>Încărcare planificată</span><b>${fd(p.ship_date)}</b></div><div><span>Locația curentă</span><b>${esc(p.location || '—')}</b></div><div><span>Statut</span><b>${esc(p.status)}</b></div></div>
    <h3 class="mt">Istoric</h3>${p.history.map(h => `<div class="small">${fdt(h.at)} · ${esc(h.user || 'sistem')} · ${esc(h.action)} ${esc(h.details)}</div>`).join('') || '<div class="small muted">—</div>'}
    <div class="modal-actions"><button class="btn" onclick="printLabel('${p.code}')"><i class=i-tag></i> Etichetă</button>${can('depozit') && p.status === 'în stoc' ? `<button class="btn" onclick="movePallet('${p.code}')">Transfer</button><button class="btn" onclick="shipPallet('${p.code}')">Expediază</button>` : ''}<button class="btn primary" onclick="closeModal()">Închide</button></div>`);
};
window.movePallet = code => { const free = []; formModal({ title: `Transfer ${code}`, fields: [{ name: 'to', label: 'Poziția nouă (ex: H1-C07)', required: true }], intro: '<div class="alert info">Transferul se confirmă de depozitar și se înregistrează în istoricul paletului.</div>', submitLabel: 'Confirmă transferul', submit: v => api(`/pallets/${code}/move`, 'POST', { to: v.to.toUpperCase().trim() }) }); };
window.shipPallet = async code => { if (confirm(`Expediezi paletul ${code}?`)) { await act(() => api(`/pallets/${code}/ship`, 'POST', {}), 'Palet expediat'); closeModal(); render(); } };
window.receivePallet = (loc = '') => formModal({ title: 'Recepție palet', fields: [{ name: 'product_id', label: 'Produs', type: 'select', options: opts(META.products) }, { name: 'qty', label: 'Sticle', type: 'number', value: 480 },
  { name: 'lot', label: 'Lot' }, { name: 'prod_date', label: 'Data fabricării', type: 'date', value: META.today }, { name: 'client_id', label: 'Client (opțional)', type: 'select', options: opts(META.clients, 'id', 'name', '—') },
  { name: 'ship_date', label: 'Încărcare planificată', type: 'date' }, { name: 'location', label: 'Poziție (ex: H1-A05)', value: loc }],
  submit: async v => { const r = await api('/pallets', 'POST', { ...v, location: v.location ? v.location.toUpperCase().trim() : null }); toast('Palet creat: ' + r.code); } });
window.printLabel = async code => {
  const p = await api('/pallets/' + code), w = window.open('', '_blank', 'width=480,height=600');
  w.document.write(`<html><head><title>${p.code}</title><style>body{font-family:monospace;padding:20px}.l{border:3px solid #000;padding:18px;width:380px}.c{font-size:30px;font-weight:800;letter-spacing:2px}td{padding:3px 8px 3px 0}</style></head><body><div class="l">
    <div>EXPERTVIN</div><div class="c">${esc(p.code)}</div><svg id="bc"></svg><table><tr><td>Produs</td><td><b>${esc(p.product)}</b></td></tr><tr><td>EAN</td><td>${esc(p.ean)}</td></tr><tr><td>Cantitate</td><td><b>${p.qty} sticle</b></td></tr>
    <tr><td>Lot</td><td>${esc(p.lot || '')}</td></tr><tr><td>Fabricat</td><td>${fd(p.prod_date)}</td></tr><tr><td>Client</td><td>${esc(p.client || '')}</td></tr><tr><td>Destinație</td><td>${esc(p.dest_country || '')}</td></tr><tr><td>Încărcare</td><td>${fd(p.ship_date)}</td></tr></table></div>
    <script>${code39.toString()};document.getElementById('bc').outerHTML=code39(${JSON.stringify(p.code)});print()<\/script></body></html>`);
  w.document.close();
};
function code39(text) { // cod de bare Code 39 – citibil de orice scaner
  const C = { '0': 'nnnwwnwnn', '1': 'wnnwnnnnw', '2': 'nnwwnnnnw', '3': 'wnwwnnnnn', '4': 'nnnwwnnnw', '5': 'wnnwwnnnn', '6': 'nnwwwnnnn', '7': 'nnnwnnwnw', '8': 'wnnwnnwnn', '9': 'nnwwnnwnn', 'A': 'wnnnnwnnw', 'B': 'nnwnnwnnw', 'C': 'wnwnnwnnn', 'D': 'nnnnwwnnw', 'E': 'wnnnwwnnn', 'F': 'nnwnwwnnn', 'G': 'nnnnnwwnw', 'H': 'wnnnnwwnn', 'I': 'nnwnnwwnn', 'J': 'nnnnwwwnn', 'K': 'wnnnnnnww', 'L': 'nnwnnnnww', 'M': 'wnwnnnnwn', 'N': 'nnnnwnnww', 'O': 'wnnnwnnwn', 'P': 'nnwnwnnwn', 'Q': 'nnnnnnwww', 'R': 'wnnnnnwwn', 'S': 'nnwnnnwwn', 'T': 'nnnnwnwwn', 'U': 'wwnnnnnnw', 'V': 'nwwnnnnnw', 'W': 'wwwnnnnnn', 'X': 'nwnnwnnnw', 'Y': 'wwnnwnnnn', 'Z': 'nwwnwnnnn', '-': 'nwnnnnwnw', '.': 'wwnnnnwnn', ' ': 'nwwnnnwnn', '*': 'nwnnwnwnn' };
  let x = 0, bars = '';
  for (const ch of ('*' + text.toUpperCase() + '*')) { const p = C[ch] || C['-']; for (let i = 0; i < 9; i++) { const w = p[i] === 'w' ? 6 : 2; if (i % 2 === 0) bars += `<rect x="${x}" y="0" width="${w}" height="60"/>`; x += w; } x += 2; }
  return `<svg width="${x}" height="60" viewBox="0 0 ${x} 60" style="margin:8px 0;max-width:100%">${bars}</svg>`;
}

// ---------- clienți & mostre ----------
pages.clienti = async ({ id }) => {
  if (id) return clientDetail(id);
  const list = await api('/clients');
  afterRender.push(() => $('#nc')?.addEventListener('click', () => formModal({ title: 'Client nou', fields: clientFields({}), submit: v => api('/clients', 'POST', v).then(() => api('/meta').then(m => META = m)) })));
  return `<div class="head"><div class="grow"><h1>Clienți</h1></div>${can('vanzari') ? '<button class="btn primary" id="nc">+ Client</button>' : ''}</div>
  <div class="card tbl"><table><tr><th>Client</th><th>Țară</th><th>Manager</th><th class="num">Comenzi</th><th class="num">Vânzări</th><th class="num">De încasat</th></tr>
  ${list.map(c => `<tr class="click" onclick="location.hash='#/clienti/${c.id}'"><td><b>${esc(c.name)}</b></td><td>${c.flag || ''} ${esc(c.country)}</td><td>${esc(c.manager || '')}</td><td class="num">${c.orders}</td><td class="num">${eur(c.revenue)}</td><td class="num" style="${c.debt ? 'color:var(--warn)' : ''}">${eur(c.debt)}</td></tr>`).join('')}</table></div>`;
};
const clientFields = c => [{ name: 'name', label: 'Denumire', value: c.name }, { name: 'country', label: 'Țară', value: c.country }, { name: 'flag', label: 'Steag (emoji)', value: c.flag }, { name: 'contact', label: 'Persoană de contact', value: c.contact },
  { name: 'email', label: 'Email', value: c.email }, { name: 'phone', label: 'Telefon', value: c.phone }, { name: 'payment_terms', label: 'Condiții de plată', value: c.payment_terms || '30% / 70%' }, { name: 'incoterms', label: 'Livrare', value: c.incoterms || 'EXW Cojușna' },
  { name: 'manager_id', label: 'Manager', type: 'select', options: opts(META.users.filter(u => u.role === 'vanzari')), value: c.manager_id }, { name: 'notes', label: 'Note', type: 'textarea', value: c.notes }];
async function clientDetail(id) {
  const c = await api('/clients/' + id);
  afterRender.push(() => $('#ec')?.addEventListener('click', () => formModal({ title: 'Editează client', fields: clientFields(c), submit: v => api('/clients/' + id, 'PUT', v) })));
  return `<div class="head"><div class="grow"><a href="#/clienti" class="small">← Clienți</a><h1>${c.flag || ''} ${esc(c.name)}</h1><div class="muted">${esc(c.country)} · ${esc(c.contact || '')} ${esc(c.email || '')} ${esc(c.phone || '')}</div></div>${can('vanzari') ? '<button class="btn" id="ec">Editează</button>' : ''}</div>
  <div class="grid g4"><div class="kpi"><div class="l">Vânzări (24 luni)</div><div class="v">${eur(c.stats?.revenue)}</div></div><div class="kpi"><div class="l">Marjă</div><div class="v">${eur(c.stats?.margin)}</div></div>
  <div class="kpi"><div class="l">Marjă %</div><div class="v">${(c.stats?.margin_pct || 0).toFixed(1)}%</div></div><div class="kpi warn"><div class="l">De încasat</div><div class="v">${eur(c.payments.reduce((a, p) => a + p.amount, 0))}</div></div></div>
  <div class="grid g2 mt"><div class="card"><h2>Comenzi</h2><table>${c.orders.map(o => `<tr class="click" onclick="location.hash='#/comenzi/${o.id}'"><td>${esc(o.number)}</td><td>${fd(o.order_date)}</td><td class="num">${eur(o.value)}</td><td>${tag(o.status)}</td></tr>`).join('')}</table></div>
  <div class="card"><h2>Plăți neîncasate</h2><table>${c.payments.map(p => `<tr><td>${esc(p.number)} · ${esc(p.kind)}</td><td class="num">${eur2(p.amount)}</td><td><span class="tag ${p.due_date < META.today ? 'bad' : 'warn'}">${fd(p.due_date)}</span></td></tr>`).join('') || '<tr><td class="muted">—</td></tr>'}</table>
  <p class="small">Condiții: ${esc(c.payment_terms)} · ${esc(c.incoterms)}</p>${c.notes ? `<p>${esc(c.notes)}</p>` : ''}</div></div>`;
}
pages.mostre = async () => {
  const list = await api('/samples');
  window._smp = list;
  const f = s => [{ name: 'client_id', label: 'Client existent', type: 'select', options: opts(META.clients, 'id', 'name', '— prospect nou —'), value: s.client_id }, { name: 'prospect', label: 'Sau potențial client', value: s.prospect },
    { name: 'product_id', label: 'Produs', type: 'select', options: opts(META.products), value: s.product_id }, { name: 'qty', label: 'Sticle', type: 'number', value: s.qty ?? 6 }, { name: 'sent_date', label: 'Data expedierii', type: 'date', value: s.sent_date || META.today },
    { name: 'status', label: 'Statut', type: 'select', options: ['expediată', 'feedback pozitiv', 'feedback negativ', 'comandă primită'].map(x => [x, x]), value: s.status }, { name: 'notes', label: 'Note', type: 'textarea', value: s.notes }];
  window.editSmp = id => formModal({ title: 'Mostră', fields: f(window._smp.find(s => s.id === id)), submit: v => api('/samples/' + id, 'PUT', { ...v, client_id: v.client_id || null }) });
  afterRender.push(() => $('#nsm')?.addEventListener('click', () => formModal({ title: 'Mostră nouă', fields: f({}), submit: v => api('/samples', 'POST', { ...v, client_id: v.client_id || null }) })));
  return `<div class="head"><div class="grow"><h1>Gestionarea mostrelor</h1></div>${can('vanzari') ? '<button class="btn primary" id="nsm">+ Mostră</button>' : ''}</div>
  <div class="card tbl"><table><tr><th>Destinatar</th><th>Produs</th><th class="num">Sticle</th><th>Expediată</th><th>Statut</th><th>Note</th><th></th></tr>${list.map(s => `<tr><td>${esc(s.client || s.prospect)}</td><td>${esc(s.product)}</td><td class="num">${s.qty}</td><td>${fd(s.sent_date)}</td><td><span class="tag ${s.status.includes('pozitiv') || s.status.includes('comandă') ? 'ok' : s.status.includes('negativ') ? 'bad' : 'warn'}">${esc(s.status)}</span></td><td class="small">${esc(s.notes || '')}</td><td>${can('vanzari') ? `<button class="btn sm" onclick="editSmp(${s.id})"><i class=i-edit></i></button>` : ''}</td></tr>`).join('')}</table></div>`;
};

// ---------- plăți ----------
pages.plati = async ({ q }) => {
  const f = q.f || 'deschise', [list, cf] = await Promise.all([api('/payments?f=' + f), api('/cashflow')]);
  const max = Math.max(1, ...cf.map(w => Math.max(w.in, w.out)));
  return `<div class="head"><div class="grow"><h1>Plăți & cash flow</h1></div></div>
  <div class="card"><h2>Prognoza cash flow – 12 săptămâni</h2><div class="small muted">Încasări scadente de la clienți vs. plăți către furnizori (preplăți și achiziții comandate). Prima săptămână include restanțele.</div>
  <table class="mt"><tr><th>Săptămâna</th><th>Încasări</th><th>Plăți</th><th class="num">Net</th></tr>${cf.map(w => `<tr><td>${fd(w.from)}</td><td><div class="hbar" style="grid-template-columns:1fr 90px;margin:0"><div class="tr"><i style="width:${w.in / max * 100}%;background:var(--ok)"></i></div><span class="num">${eur(w.in)}</span></div></td>
    <td><div class="hbar" style="grid-template-columns:1fr 90px;margin:0"><div class="tr"><i style="width:${w.out / max * 100}%;background:var(--bad)"></i></div><span class="num">${eur(w.out)}</span></div></td><td class="num" style="color:${w.net < 0 ? 'var(--bad)' : 'var(--ok)'}">${eur(w.net)}</td></tr>`).join('')}</table></div>
  <div class="tabs mt"><a href="#/plati" class="${f === 'deschise' ? 'on' : ''}">De achitat / încasat</a><a href="#/plati?f=toate" class="${f === 'toate' ? 'on' : ''}">Toate</a></div>
  <div class="card tbl"><table><tr><th>Comanda / achiziție</th><th>Client / material</th><th>Tip</th><th class="num">Sumă</th><th>Scadență</th><th>Statut</th><th></th></tr>
  ${list.map(p => `<tr><td>${p.order_id ? `<a href="#/comenzi/${p.order_id}">${esc(p.number)}</a>` : ''}</td><td>${esc(p.direction === 'out' ? p.material : p.client)}</td><td>${p.direction === 'in' ? '⬇️' : '⬆️'} ${esc(p.kind)}</td><td class="num">${eur2(p.amount)}</td>
    <td><span class="${p.status !== 'achitat' && p.due_date < META.today ? 'tag bad' : ''}">${fd(p.due_date)}</span></td><td><span class="tag ${p.status === 'achitat' ? 'ok' : 'warn'}">${esc(p.status)}</span>${p.paid_date ? ' <span class="small muted">' + fd(p.paid_date) + '</span>' : ''}</td>
    <td>${p.status !== 'achitat' && can('contabilitate') ? `<button class="btn sm ok" onclick="payIt(${p.id})">${p.direction === 'in' ? 'Încasat' : 'Achitat'}</button>` : ''}</td></tr>`).join('')}</table></div>`;
};
window.payIt = id => formModal({ title: 'Confirmă plata', fields: [{ name: 'date', label: 'Data', type: 'date', value: META.today }], submit: v => api(`/payments/${id}/pay`, 'POST', v) });

// ---------- statistici ----------
pages.statistici = async ({ q }) => {
  const m = q.m || 12, a = await api('/analytics?months=' + m);
  const bars = (rows, k = 'revenue') => { const mx = Math.max(1, ...rows.map(r => r[k])); return rows.map(r => `<div class="hbar"><span>${esc(r.key)}</span><div class="tr"><i style="width:${r[k] / mx * 100}%"></i></div><span class="num">${eur(r[k])}</span></div>`).join(''); };
  const W = 760, H = 220, mo = a.byMonth, mx = Math.max(1, ...mo.map(x => x.revenue));
  const px = i => 50 + i * (W - 70) / Math.max(1, mo.length - 1), py = v => 15 + (1 - v / mx) * (H - 45);
  const line = mo.map((x, i) => `${px(i)},${py(x.revenue)}`).join(' '), mline = mo.map((x, i) => `${px(i)},${py(x.margin)}`).join(' ');
  const tbl = rows => `<table><tr><th>Denumire</th><th class="num">Vânzări</th><th class="num">Marjă</th><th class="num">Marjă %</th></tr>${rows.map(r => `<tr><td>${esc(r.key)}</td><td class="num">${eur(r.revenue)}</td><td class="num">${eur(r.margin)}</td><td class="num">${r.margin_pct.toFixed(1)}%</td></tr>`).join('')}</table>`;
  return `<div class="head"><div class="grow"><h1>Statistica vânzărilor</h1><div class="muted">Cât vinde compania și cât câștigă efectiv din fiecare produs și client.</div></div>${[6, 12, 24].map(x => `<a class="btn ${String(m) === String(x) ? 'primary' : ''}" href="#/statistici?m=${x}">${x} luni</a>`).join('')}</div>
  <div class="grid g4"><div class="kpi"><div class="l">Cifra de afaceri</div><div class="v">${eur(a.revenue)}</div></div><div class="kpi"><div class="l">Cost producere</div><div class="v">${eur(a.cost)}</div></div>
  <div class="kpi ok"><div class="l">Marja brută</div><div class="v">${a.margin_pct.toFixed(1)}%</div></div><div class="kpi warn"><div class="l">Capital blocat în materiale nerezervate</div><div class="v">${eur(a.blocked_capital)}</div></div></div>
  <div class="card mt"><h2>Evoluția lunară</h2><svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto">${[0, .25, .5, .75, 1].map(f => `<line x1="50" x2="${W - 20}" y1="${py(mx * f)}" y2="${py(mx * f)}" stroke="#eee"/><text x="44" y="${py(mx * f) + 4}" font-size="10" text-anchor="end" fill="#888">€${Math.round(mx * f / 1000)}K</text>`).join('')}
    ${mo.map((x, i) => `<text x="${px(i)}" y="${H - 8}" font-size="10" text-anchor="middle" fill="#888">${x.key.slice(5)}/${x.key.slice(2, 4)}</text>`).join('')}
    <polyline points="${line}" fill="none" stroke="#7a1f3d" stroke-width="2.5"/><polyline points="${mline}" fill="none" stroke="#2f7d4f" stroke-width="2" stroke-dasharray="5 4"/>
    ${mo.map((x, i) => `<circle cx="${px(i)}" cy="${py(x.revenue)}" r="3.5" fill="#fff" stroke="#7a1f3d" stroke-width="2"><title>${x.key}: ${eur(x.revenue)} · marjă ${eur(x.margin)}</title></circle>`).join('')}</svg>
    <div class="small muted">— vânzări &nbsp; - - marjă brută</div></div>
  <div class="grid g2 mt"><div class="card"><h2>Vânzări pe țări</h2>${bars(a.byCountry)}</div><div class="card"><h2>Vânzări pe categorii</h2>${bars(a.byCategory)}</div></div>
  <div class="grid g2 mt"><div class="card"><h2>Clienți – profitabilitate</h2>${tbl([...a.byClient].sort((x, y) => y.margin - x.margin))}</div><div class="card"><h2>Produse – profitabilitate</h2>${tbl([...a.byProduct].sort((x, y) => y.margin - x.margin))}</div></div>`;
};

// ---------- asistent AI ----------
const chatHist = [];
pages.asistent = async () => {
  afterRender.push(() => {
    const go = async text => {
      if (!text.trim()) return;
      chatHist.push({ role: 'user', content: text }); draw(); $('#aq').value = '';
      $('#chat').insertAdjacentHTML('beforeend', '<div class="msg a" id="thinking">Analizez datele…</div>');
      try { const r = await api('/ai/ask', 'POST', { question: text, history: chatHist.slice(0, -1) }); chatHist.push({ role: 'assistant', content: r.answer, tools: r.tools }); }
      catch (e) { chatHist.push({ role: 'assistant', content: '<i class=i-alert></i> ' + e.message }); }
      draw();
    };
    const draw = () => { $('#chat').innerHTML = chatHist.map(m => `<div class="msg ${m.role === 'user' ? 'u' : 'a'}">${esc(m.content)}${m.tools?.length ? `<div class="small muted" style="margin-top:6px"><i class=i-search></i> ${m.tools.length} interogări în baza de date</div>` : ''}</div>`).join('') || '<div class="muted">Pune o întrebare în română, rusă sau engleză.</div>'; $('#chat').scrollTop = 1e9; };
    draw();
    $('#af').onsubmit = e => { e.preventDefault(); go($('#aq').value); };
    document.querySelectorAll('.chips button').forEach(b => b.onclick = () => go(b.textContent));
  });
  return `<div class="head"><div class="grow"><h1><i class=i-asistent></i> EXPERTVIN AI</h1><div class="muted">Răspunsuri generate din datele reale ale sistemului. AI-ul doar citește și analizează — nu modifică nimic.</div></div></div>
  <div class="card"><div class="chips">${['Care sunt cei mai profitabili clienți?', 'Ce produse nu s-au vândut în ultimele șase luni?', 'Câți bani avem blocați în materiale neutilizate?', 'Ce facturi trebuie încasate în următoarele 30 de zile?', 'Dacă primesc astăzi o comandă de 30.000 de sticle Dragon Fire, când putem să o livrăm?', 'Ce materiale trebuie să comandăm pentru următoarele trei luni?'].map(s => `<button>${s}</button>`).join('')}</div>
  <div class="chat mt" id="chat"></div><form id="af" style="display:flex;gap:8px;margin-top:10px"><input id="aq" placeholder="Întreabă orice despre companie…" autocomplete="off"><button class="btn primary">Trimite</button></form></div>`;
};

// ---------- jurnal, setări, profil ----------
pages.jurnal = async () => {
  const list = await api('/audit');
  return `<div class="head"><div class="grow"><h1>Jurnal de audit</h1><div class="muted">Fiecare modificare: cine, când, ce.</div></div></div><div class="card tbl"><table><tr><th>Data</th><th>Utilizator</th><th>Obiect</th><th>Acțiune</th><th>Detalii</th></tr>
  ${list.map(a => `<tr><td class="small" style="white-space:nowrap">${fdt(a.at)}</td><td>${esc(a.user || 'sistem')}</td><td>${esc(a.entity)} ${a.entity_id ?? ''}</td><td><b>${esc(a.action)}</b></td><td class="small">${esc(a.details)}</td></tr>`).join('')}</table></div>`;
};
pages.setari = async () => {
  const s = await api('/settings');
  window._users = s.users;
  afterRender.push(() => {
    $('#stg').onclick = () => formModal({ title: 'Telegram Bot', intro: '<div class="alert info">1. În Telegram, deschide @BotFather → /newbot → copiază tokenul.<br>2. Lipește-l aici. 3. Fiecare angajat trimite botului <b>/start COD</b> (codul e în „Profilul meu”).</div>', fields: [{ name: 'tg_token', label: 'Token bot', type: 'password', full: true }], submit: v => api('/settings', 'PUT', v) });
    $('#sai').onclick = () => formModal({ title: 'Asistent AI', intro: '<div class="alert info">Cheia API Anthropic se creează în console.anthropic.com. Alternativ, setează variabila de mediu ANTHROPIC_API_KEY pe server.</div>', fields: [{ name: 'anthropic_api_key', label: 'Cheie API', type: 'password', full: true }, { name: 'ai_model', label: 'Model', type: 'select', value: s.ai_model, options: [['claude-fable-5-2', 'Claude Fable 5.2 (cel mai capabil)'], ['claude-opus-5-5', 'Claude Opus 5.5 (mai ieftin)'], ['claude-sonnet-5-5', 'Claude Sonnet 5.5 (rapid)']] }], submit: v => api('/settings', 'PUT', v.anthropic_api_key ? v : { ai_model: v.ai_model }) });
    $('#srep').onclick = () => formModal({ title: 'Raport zilnic', fields: [{ name: 'daily_report_time', label: 'Ora trimiterii', type: 'time', value: s.daily_report_time }], submit: v => api('/settings', 'PUT', v) });
    $('#nu').onclick = () => formModal({ title: 'Utilizator nou', fields: [{ name: 'name', label: 'Nume' }, { name: 'username', label: 'Utilizator' }, { name: 'role', label: 'Rol', type: 'select', options: roleOpts() }, { name: 'password', label: 'Parolă inițială (min. 8)', type: 'password' }], submit: v => api('/users', 'POST', v) });
  });
  return `<div class="head"><div class="grow"><h1>Setări</h1></div></div>
  <div class="grid g3"><div class="card"><h2><i class=i-send></i> Telegram</h2><p>${s.telegram.running ? `<span class="tag ok">conectat</span> @${esc(s.tg_bot_username)}` : s.tg_token_set ? `<span class="tag bad">eroare</span> ${esc(s.telegram.lastError)}` : '<span class="tag muted">neconfigurat</span>'}</p><p class="small muted">${s.telegram.linked} angajați conectați</p><button class="btn" id="stg">Configurează</button></div>
  <div class="card"><h2><i class=i-asistent></i> Asistent AI</h2><p>${s.ai_key_set ? '<span class="tag ok">cheie setată</span>' : '<span class="tag muted">fără cheie</span>'} · ${esc(s.ai_model)}</p><button class="btn" id="sai">Configurează</button></div>
  <div class="card"><h2><i class=i-raport></i> Raport zilnic</h2><p>Trimis automat la <b>${esc(s.daily_report_time)}</b></p><button class="btn" id="srep">Modifică</button></div></div>
  <div class="card mt"><div class="head"><h2 class="grow">Utilizatori și drepturi</h2><button class="btn primary" id="nu">+ Utilizator</button></div>
  <table><tr><th>Nume</th><th>Utilizator</th><th>Rol</th><th>Telegram</th><th>Cod conectare</th><th>Activ</th><th></th></tr>${s.users.map(u => `<tr><td>${esc(u.name)}</td><td>${esc(u.username)}</td><td>${esc(META.roles[u.role])}</td><td>${u.tg ? '<i class=i-ok></i>' : '—'}</td><td><code>${esc(u.link_code)}</code></td><td>${u.active ? '<i class=i-ok></i>' : '❌'}</td>
  <td><button class="btn sm" onclick="editUser(${u.id})"><i class=i-edit></i></button></td></tr>`).join('')}</table></div>`;
};
window.editUser = id => { const u = window._users.find(u => u.id === id); formModal({ title: u.name, fields: [{ name: 'name', label: 'Nume', value: u.name }, { name: 'role', label: 'Rol', type: 'select', options: roleOpts(), value: u.role }, { name: 'active', label: 'Activ', type: 'checkbox', value: u.active }, { name: 'password', label: 'Parolă nouă (opțional)', type: 'password' }], submit: v => api('/users/' + id, 'PUT', { ...v, active: v.active ? 1 : 0, password: v.password || undefined }) }); };
pages.profil = async () => {
  afterRender.push(() => {
    $('#pw').onclick = () => formModal({ title: 'Schimbă parola', fields: [{ name: 'old', label: 'Parola actuală', type: 'password' }, { name: 'new', label: 'Parola nouă (min. 8)', type: 'password' }], submit: v => api('/me/password', 'POST', v).then(() => toast('Parola a fost schimbată')) });
    $('#lo').onclick = async () => { await api('/logout', 'POST'); location.reload(); };
  });
  return `<div class="head"><div class="grow"><h1>${esc(ME.name)}</h1><div class="muted">${esc(ME.role_name)} · ${esc(ME.username)}</div></div><button class="btn" id="pw">Schimbă parola</button><button class="btn" id="lo">Ieșire</button></div>
  <div class="card"><h2><i class=i-send></i> Conectare Telegram</h2>${ME.telegram_chat_id ? '<div class="alert ok">Contul tău este conectat la Telegram. Primești notificări, remindere și raportul zilnic.</div>' :
    `<p>Deschide ${ME.bot ? `<a href="https://t.me/${esc(ME.bot)}?start=${esc(ME.link_code)}" target="_blank">@${esc(ME.bot)}</a>` : 'botul companiei'} în Telegram și trimite:</p><p style="font-size:22px"><code>/start ${esc(ME.link_code)}</code></p>
    <p class="small muted">După conectare vei primi sarcinile cu butoane „<i class=i-ok></i> Executat” / „<i class=i-alert></i> Există o problemă”, remindere și raportul zilnic. Comenzi: /sarcini, /raport, /comanda EV-…, /stoc denumire.</p>`}</div>`;
};

start();
