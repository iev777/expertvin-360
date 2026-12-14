// Asistentul EXPERTVIN AI – răspunde în limbaj natural pe baza datelor reale.
// Citește baza printr-o conexiune DOAR-CITIRE; calculele de termen folosesc regulile exacte din logic.js.
import { DatabaseSync } from 'node:sqlite';
import { DB_PATH, setting, get, today, ROLES } from './db.js';
import * as L from './logic.js';

let Anthropic = null;
async function client() {
  if (!Anthropic) {
    try { Anthropic = (await import('@anthropic-ai/sdk')).default; }
    catch { throw new L.HttpError(503, 'Asistentul AI nu este instalat. Rulează „npm install” în folderul aplicației.'); }
  }
  const key = setting('anthropic_api_key') || process.env.ANTHROPIC_API_KEY;
  try { return key ? new Anthropic({ apiKey: key }) : new Anthropic(); }
  catch { throw new L.HttpError(503, 'Asistentul AI nu este configurat: adaugă cheia API Anthropic în Setări.'); }
}

const ro = new DatabaseSync(DB_PATH, { readOnly: true });
const SCHEMA = ro.prepare(`SELECT sql FROM sqlite_master WHERE type='table' AND name NOT IN ('settings','users','notifications')`).all().map(r => r.sql).join(';\n');

const tools = [
  {
    name: 'run_sql', description: 'Rulează o interogare SQLite DOAR de citire (SELECT/WITH) pe baza de date EXPERTVIN și întoarce maxim 200 de rânduri ca JSON.',
    input_schema: { type: 'object', properties: { query: { type: 'string', description: 'O singură interogare SELECT' } }, required: ['query'], additionalProperties: false }, strict: true,
  },
  {
    name: 'delivery_estimate', description: 'Calculează cu regulile exacte ale sistemului (stocuri, rezervări, termene furnizori, calendarul liniilor) când ar putea fi gata o comandă nouă.',
    input_schema: { type: 'object', properties: { product: { type: 'string', description: 'Numele sau codul produsului' }, qty: { type: 'integer', description: 'Număr de sticle' } }, required: ['product', 'qty'], additionalProperties: false }, strict: true,
  },
  {
    name: 'material_status', description: 'Stocul exact al tuturor materialelor: fizic, rezervat, blocat de laborator, disponibil, în transport.',
    input_schema: { type: 'object', properties: {}, additionalProperties: false }, strict: true,
  },
];

function runTool(name, input) {
  if (name === 'run_sql') {
    const q = String(input.query || '').trim().replace(/;+\s*$/, '');
    if (!/^(select|with)\b/i.test(q) || q.includes(';')) return { error: 'Doar o singură interogare SELECT este permisă.' };
    const rows = ro.prepare(q).all();
    return { rows: rows.slice(0, 200), total: rows.length };
  }
  if (name === 'delivery_estimate') {
    const p = get('SELECT * FROM products WHERE name LIKE ? OR code LIKE ? LIMIT 1', `%${input.product}%`, `%${input.product}%`);
    if (!p) return { error: 'Produsul nu a fost găsit' };
    const pl = L.plan({ items: [{ product_id: p.id, qty: Number(input.qty) }] });
    return { product: p.name, qty: input.qty, ...pl, packaging: L.packaging(p, Number(input.qty)), unit_cost: L.productUnitCost(p.id) };
  }
  if (name === 'material_status') return ro.prepare('SELECT id FROM materials').all().map(m => L.materialStock(m.id));
  return { error: 'Unealtă necunoscută' };
}

function aiError(e) {
  if (e instanceof Anthropic.AuthenticationError || /authentication|api.?key/i.test(e.message))
    return new L.HttpError(503, 'Asistentul AI nu este configurat sau cheia API nu este validă. Directorul o poate adăuga în Setări → Asistent AI.');
  if (e instanceof Anthropic.RateLimitError) return new L.HttpError(429, 'Prea multe întrebări într-un timp scurt. Încearcă din nou peste un minut.');
  if (e instanceof Anthropic.APIConnectionError) return new L.HttpError(503, 'Nu există conexiune cu serviciul AI. Verifică internetul serverului.');
  if (e instanceof Anthropic.APIError) return new L.HttpError(502, 'Serviciul AI a răspuns cu o eroare: ' + e.message);
  return e;
}

export async function askAI(question, user, history = []) {
  const c = await client();
  const system = `Ești EXPERTVIN AI, asistentul intern al companiei vinicole Expertvin (Moldova). Data de azi: ${today()}.
Utilizatorul: ${user.name}, rol ${ROLES[user.role]}. Răspunde în limba în care ți se scrie (română, rusă sau engleză), concis, cu cifre exacte.
Reguli: răspunde DOAR pe baza datelor obținute prin unelte; nu inventa cifre. Pentru termene de livrare folosește delivery_estimate.
Nu modifici date – doar analizezi. Dacă o informație lipsește din sistem, spune clar asta.
Valorile sunt în EUR. Marja = (preț − cost)/preț; costul unitar al produsului = suma materialelor din rețetă (bom × materials.unit_cost) + 0,35 EUR manoperă.
Schema bazei de date:\n${SCHEMA}`;
  const messages = [...history.slice(-6).map(h => ({ role: h.role, content: String(h.content) })), { role: 'user', content: question }];
  const used = [];
  for (let i = 0; i < 10; i++) {
    let resp;
    try { resp = await c.beta.messages.create({
      model: setting('ai_model', 'claude-opus-5-5'), max_tokens: 16000, system, tools, messages,
      thinking: { type: 'adaptive' }, output_config: { effort: 'medium' },
      betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
    }); } catch (e) { throw aiError(e); }
    if (resp.stop_reason === 'refusal') return { answer: 'Nu pot răspunde la această întrebare.', tools: used };
    messages.push({ role: 'assistant', content: resp.content });
    if (resp.stop_reason !== 'tool_use') {
      return { answer: resp.content.filter(b => b.type === 'text').map(b => b.text).join('\n').trim() || '(fără răspuns)', tools: used };
    }
    const results = [];
    for (const b of resp.content.filter(b => b.type === 'tool_use')) {
      let out, isErr = false;
      try { out = runTool(b.name, b.input); } catch (e) { out = { error: e.message }; isErr = true; }
      used.push({ name: b.name, input: b.input });
      results.push({ type: 'tool_result', tool_use_id: b.id, content: JSON.stringify(out).slice(0, 60000), is_error: isErr || !!out?.error });
    }
    messages.push({ role: 'user', content: results });
  }
  return { answer: 'Analiza a necesitat prea mulți pași. Reformulează întrebarea mai concret.', tools: used };
}
