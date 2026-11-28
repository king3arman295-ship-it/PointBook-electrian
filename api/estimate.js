/* PointBook: GPT helper (Vercel serverless function)

   GET  /api/estimate   ->  { ai: true|false, model, pin }   lets the page show whether GPT is switched on
   POST /api/estimate   ->  one JSON object for the task that was sent

   Tasks:
     estimate  site details + a rule-based baseline  ->  final list of material, load, warnings
     review    the counted list, room by room        ->  missing items, warnings, tips
     parse     a typed or dictated note              ->  items with quantities
     prices    up to 40 items (id, name, unit)       ->  today's rate in PKR for each item found on the web, with its source page
               (uses the Responses API with the web search tool)

   The OpenAI key stays on the server. Set these in Vercel > Project > Settings > Environment Variables:
     OPENAI_API_KEY   required
     OPENAI_MODEL     optional, default gpt-5.4-mini
     OPENAI_BASE_URL  optional, default https://api.openai.com/v1 (any OpenAI-compatible endpoint works;
                      the price search needs the /responses endpoint with web search, which OpenAI itself has)
     OPENAI_PRICE_MODEL optional, the model for the price search, default the same as OPENAI_MODEL
     APP_PIN          optional. When set, the page must send the same PIN (Settings > GPT access PIN),
                      so strangers who find the address cannot spend your credits. */

const MODEL = process.env.OPENAI_MODEL || 'gpt-5.4-mini';
const PRICE_MODEL = process.env.OPENAI_PRICE_MODEL || MODEL;   // must be a model that can use the web search tool
const BASE = (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
const MAX_BODY = 80000;
const CATS = ['sheet', 'switch', 'light', 'db', 'wire', 'pipe', 'lv', 'hw'];
const UNITS = ['pc', 'coil', 'm', 'length', 'way', 'box', 'roll', 'packet', 'tin', 'set'];
const LANGS = { 'English': 'simple English', 'Roman Urdu': 'Roman Urdu (Urdu written in English letters)', 'Urdu': 'Urdu script' };

const SYSTEM = [
  'You are a senior electrician and quantity estimator who wires houses in Pakistan.',
  'Supply is 230 V single-phase or 400 V three-phase at 50 Hz.',
  'Local practice: switch plates are called sheets and are named by switches+sockets (8+2, 6+2, 2+2) or by gang;',
  'a light plug is a light-duty socket and a power plug is a 15 A socket; wire is 3/.029 for lights, 7/.029 for plugs,',
  '7/.036 for AC and power points, 7/.044 and larger for mains; a coil is 90 m; PVC pipe comes in 10 ft lengths;',
  'tikki is a round cover plate; kangi is a comb busbar.',
  'Be practical and slightly conservative. Never give prices.',
  'When an item is in the catalog, use its exact id. When it is not, set id to null and give name,',
  'cat (one of: ' + CATS.join(', ') + ') and unit (one of: ' + UNITS.join(', ') + ').',
  'Quantities are plain numbers. Reply with one JSON object and nothing else.'
].join(' ');

const str = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
const json = (v, n) => { try { return JSON.stringify(v == null ? {} : v).slice(0, n); } catch (e) { return '{}'; } };
const pairs = (a, n) => (Array.isArray(a) ? a : []).slice(0, n).map(x => str(x && x.id, 40) + ' ' + (Number(x && x.qty) || 0)).join(', ');

function userPrompt(task, b) {
  const catalog = 'Catalog (id|name|unit|category):\n' + String(b.catalog || '').slice(0, 14000);
  if (task === 'estimate') {
    return [
      'TASK: estimate',
      'A client described a house. Site details (an empty value means it was not told):',
      json(b.inputs, 4000),
      'The app already made a rule-based baseline list for this house (id qty):',
      pairs(b.baseline, 300),
      'Baseline load: ' + json(b.baseline_load, 400),
      catalog,
      'Check the baseline against the site details. Keep what is right, change what is wrong and add what is missing',
      '(for example UPS or solar provision, extra circuits, earthing, anything in the notes). Return the full final list, not only the changes.',
      'Return JSON in exactly this shape:',
      '{"summary":"2 or 3 sentences","load":{"connected_kw":0,"demand_kw":0,"phase":"single or three","main_breaker_a":0,"main_cable":"size"},',
      '"items":[{"id":"catalog id or null","name":"only when id is null","cat":"only when id is null","unit":"only when id is null","qty":0,"reason":"only for lines you changed or added"}],',
      '"warnings":["things to check on site"],"assumptions":["what you assumed"]}'
    ].join('\n');
  }
  if (task === 'review') {
    const rooms = (Array.isArray(b.rooms) ? b.rooms : []).slice(0, 80).map(r =>
      '- ' + str(r && r.name, 60) + (r && r.floor ? ' (' + str(r.floor, 30) + ')' : '') + (r && r.notes ? ' [' + str(r.notes, 300) + ']' : '') + ': ' + pairs(r && r.items, 120)).join('\n');
    const totals = (Array.isArray(b.totals) ? b.totals : []).slice(0, 300).map(t => str(t && t.id, 40) + '|' + str(t && t.name, 80) + '|' + (Number(t && t.qty) || 0) + '|' + str(t && t.unit, 10)).join('\n');
    return [
      'TASK: review',
      'An electrician walked a house and counted these items.',
      'Job: ' + json(b.job, 600),
      'Rooms (id qty):', rooms,
      'Totals (id|name|qty|unit):', totals,
      'Load worked out by the app: ' + json(b.load, 400),
      'The app already suggests adding these, so do not repeat them unless the quantity is clearly wrong: ' + pairs(b.app_suggestions, 80),
      catalog,
      'Look for things that were forgotten or do not add up: fan points without dimmers, AC points without breakers,',
      'too few breakers for the circuits, missing earth breaker or earthing, a DB that is too small, bathrooms without an exhaust fan,',
      'stairs without two-way switches, a bell without a bell push, missing wire sizes, and anything else a careful electrician would catch.',
      'Return JSON in exactly this shape:',
      '{"summary":"2 or 3 sentences","missing":[{"id":"catalog id or null","name":"","cat":"","unit":"","qty":0,"reason":"why it is needed"}],"warnings":["..."],"tips":["..."]}'
    ].join('\n');
  }
  if (task === 'parse') {
    return [
      'TASK: parse',
      'An electrician typed or dictated this note in English, Urdu or Roman Urdu while walking a room:',
      '"""' + String(b.text || '').slice(0, 4000) + '"""',
      catalog,
      'Turn the note into counted items. Match trade words to the catalog (for example "sealing light" is Ceiling light,',
      '"ticki" is tikki, "8 2 ki sheet" is Sheet 8+2). When no quantity is said, use 1.',
      'Return JSON in exactly this shape:',
      '{"items":[{"id":"catalog id or null","name":"","cat":"","unit":"","qty":0}],"unclear":["words you could not match"]}'
    ].join('\n');
  }
  return '';
}

/* ---- prices: a web search for today's rates in Pakistan ---- */
const PRICE_SYSTEM = [
  'You look up current retail prices of electrical material in Pakistan for an electrician.',
  'Use the web search tool. Only report a price you actually found on a web page, with that page as the source. Never guess or estimate a price.',
  'Prices are in Pakistani rupees (PKR) for one unit as described. Reply with one JSON object and nothing else.'
].join(' ');

function pricePrompt(b) {
  const items = (Array.isArray(b.items) ? b.items : []).slice(0, 40)
    .map(x => str(x && x.id, 40) + '|' + str(x && x.name, 80) + '|' + str(x && x.unit, 10)).join('\n');
  const city = str(b.city, 40);
  return [
    'TASK: prices',
    'Find the current retail price in Pakistan' + (city ? ' (in or near ' + city + ')' : '') + ' of each item below, in PKR.',
    'Use recent Pakistani sources: online electrical shops, market rate lists, distributor price lists. Prefer prices from the last 3 months.',
    'Price exactly one unit: pc = one piece, coil = one 90 m coil, m = one metre, length = one 10 ft PVC pipe, way = one way of comb busbar,',
    'box = one box, roll = one roll, packet = one packet, tin = one tin, set = one set.',
    'Take one common mid-range brand that electricians use unless the item name says otherwise, and name it. Do not average cheap and premium brands.',
    'Leave out any item you cannot find a real price for.',
    'Items (id|name|unit):', items,
    'Return JSON in exactly this shape:',
    '{"prices":[{"id":"id from the list","rate":0,"brand":"brand name or blank","source":"https URL of the page the price is from"}],"note":"one short sentence"}'
  ].join('\n');
}

async function askWeb(key, user, tool) {
  const r = await fetch(BASE + '/responses', {
    method: 'POST',
    headers: { 'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: PRICE_MODEL, tools: [{ type: tool }], instructions: PRICE_SYSTEM, input: user }),
    signal: AbortSignal.timeout(55000)
  });
  const j = await r.json().catch(() => null);
  return { ok: r.ok, status: r.status, j };
}

/* The Responses API returns a list of output items; the answer is the output_text inside the message items. */
function responseText(j) {
  if (!j) return '';
  if (typeof j.output_text === 'string') return j.output_text;
  return (Array.isArray(j.output) ? j.output : []).filter(o => o && o.type === 'message')
    .flatMap(o => Array.isArray(o.content) ? o.content : []).filter(c => c && c.type === 'output_text').map(c => c.text || '').join('\n');
}

function cleanPrices(o, asked) {
  const ok = new Set(asked);
  const seen = new Set();
  const prices = (Array.isArray(o.prices) ? o.prices : []).map(p => {
    const id = str(p && p.id, 40), rate = Math.round(Number(p && p.rate) * 100) / 100, source = str(p && p.source, 400);
    if (!ok.has(id) || seen.has(id) || !isFinite(rate) || rate <= 0 || rate > 5000000 || !/^https?:\/\/\S+$/i.test(source)) return null;
    seen.add(id);
    return { id, rate, brand: str(p.brand, 60), source };
  }).filter(Boolean);
  return { prices, note: str(o.note, 300), as_of: new Date().toISOString().slice(0, 10) };
}

async function handlePrices(key, b, res) {
  const asked = (Array.isArray(b.items) ? b.items : []).slice(0, 40).map(x => str(x && x.id, 40)).filter(Boolean);
  if (!asked.length) return res.status(400).json({ error: 'No items to price.' });
  const user = pricePrompt(b);
  let r = await askWeb(key, user, 'web_search');
  // Older accounts and models only know the preview name of the tool.
  if (!r.ok && r.status === 400 && /web_search|tool/i.test(JSON.stringify(r.j || ''))) r = await askWeb(key, user, 'web_search_preview');
  if (!r.ok) {
    const why = r.j && r.j.error && r.j.error.message ? r.j.error.message : 'status ' + r.status;
    return res.status(502).json({ error: 'The price search did not work: ' + str(why, 300) });
  }
  const text = responseText(r.j);
  let out = null;
  try { out = JSON.parse(text); } catch (e) { const m = String(text).match(/\{[\s\S]*\}/); try { out = m ? JSON.parse(m[0]) : null; } catch (e2) { out = null; } }
  if (!out || typeof out !== 'object') return res.status(502).json({ error: 'The price search sent an answer that could not be read. Try again.' });
  return res.status(200).json(cleanPrices(out, asked));
}

function item(x) {
  if (!x || typeof x !== 'object') return null;
  const qty = Number(x.qty);
  if (!isFinite(qty) || qty <= 0 || qty > 100000) return null;
  return {
    id: typeof x.id === 'string' && x.id && x.id !== 'null' ? x.id.slice(0, 40) : null,
    name: str(x.name, 80), cat: CATS.includes(x.cat) ? x.cat : 'hw', unit: UNITS.includes(x.unit) ? x.unit : 'pc',
    qty: Math.round(qty * 100) / 100, reason: str(x.reason, 240)
  };
}
const list = (a, n) => (Array.isArray(a) ? a : []).map(item).filter(Boolean).slice(0, n);
const lines = (a, n) => (Array.isArray(a) ? a : []).map(v => str(v, 300)).filter(Boolean).slice(0, n);

function clean(task, o) {
  if (task === 'estimate') {
    const L = o.load && typeof o.load === 'object' ? o.load : {};
    return {
      summary: str(o.summary, 700),
      load: { connected_kw: Number(L.connected_kw) || 0, demand_kw: Number(L.demand_kw) || 0, phase: /three/i.test(L.phase) ? 'three' : /single/i.test(L.phase) ? 'single' : '',
        main_breaker_a: Number(L.main_breaker_a) || 0, main_cable: str(L.main_cable, 60) },
      items: list(o.items, 250), warnings: lines(o.warnings, 12), assumptions: lines(o.assumptions, 12)
    };
  }
  if (task === 'review') return { summary: str(o.summary, 700), missing: list(o.missing, 60), warnings: lines(o.warnings, 12), tips: lines(o.tips, 12) };
  return { items: list(o.items, 150), unclear: lines(o.unclear, 30) };
}

async function ask(key, messages, jsonMode) {
  const body = { model: MODEL, messages };
  if (jsonMode) body.response_format = { type: 'json_object' };
  const r = await fetch(BASE + '/chat/completions', {
    method: 'POST',
    headers: { 'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(55000)
  });
  const j = await r.json().catch(() => null);
  return { ok: r.ok, status: r.status, j };
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const key = process.env.OPENAI_API_KEY;
  if (req.method === 'GET') return res.status(200).json({ ok: true, ai: !!key, model: MODEL, pin: !!process.env.APP_PIN });
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST.' });
  if (!key) return res.status(503).json({ error: 'GPT is not switched on. Add OPENAI_API_KEY in Vercel and redeploy.' });

  let b = null;
  try { b = req.body; if (typeof b === 'string') b = JSON.parse(b); } catch (e) { b = null; }
  if (!b || typeof b !== 'object') return res.status(400).json({ error: 'Send the request as JSON.' });
  if (process.env.APP_PIN && String(b.pin || '') !== String(process.env.APP_PIN)) {
    return res.status(401).json({ error: 'Wrong GPT access PIN. Enter the right one in Settings.' });
  }
  if (json(b, MAX_BODY + 10).length > MAX_BODY) return res.status(413).json({ error: 'The list is too long to send in one go.' });

  const task = String(b.task || '');
  if (task === 'prices') {
    try { return await handlePrices(key, b, res); }
    catch (e) {
      const slow = e && (e.name === 'TimeoutError' || e.name === 'AbortError');
      return res.status(slow ? 504 : 502).json({ error: slow ? 'The price search took too long. Try fewer items.' : 'Could not reach OpenAI for prices. Try again.' });
    }
  }
  const user = userPrompt(task, b);
  if (!user) return res.status(400).json({ error: 'Unknown task.' });
  const messages = [
    { role: 'system', content: SYSTEM + ' Write every explanation in ' + (LANGS[b.lang] || LANGS.English) + ' and keep it short and concrete. Keep item names as in the catalog.' },
    { role: 'user', content: user }
  ];

  try {
    let r = await ask(key, messages, true);
    // Some models or compatible endpoints do not take response_format. Try once without it.
    if (!r.ok && r.status === 400 && /response_format/i.test(JSON.stringify(r.j || ''))) r = await ask(key, messages, false);
    if (!r.ok) {
      const why = r.j && r.j.error && r.j.error.message ? r.j.error.message : 'status ' + r.status;
      return res.status(502).json({ error: 'OpenAI refused the request: ' + str(why, 300) });
    }
    const text = (r.j && r.j.choices && r.j.choices[0] && r.j.choices[0].message && r.j.choices[0].message.content) || '';
    let out = null;
    try { out = JSON.parse(text); }
    catch (e) { const m = String(text).match(/\{[\s\S]*\}/); try { out = m ? JSON.parse(m[0]) : null; } catch (e2) { out = null; } }
    if (!out || typeof out !== 'object') return res.status(502).json({ error: 'GPT sent an answer that could not be read. Try again.' });
    return res.status(200).json(clean(task, out));
  } catch (e) {
    const slow = e && (e.name === 'TimeoutError' || e.name === 'AbortError');
    return res.status(slow ? 504 : 502).json({ error: slow ? 'GPT took too long to answer. Try again.' : 'Could not reach OpenAI. Try again.' });
  }
};
