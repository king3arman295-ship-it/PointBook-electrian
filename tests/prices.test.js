// Checks the web price search in api/estimate.js against fake replies from each AI service:  node tests/prices.test.js
// No key and no network: fetch is replaced. Each case loads the function fresh, because it reads the env when loaded.
const path = require('path');
let fail = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fail++; };

function load(baseUrl, replies) {
  process.env.OPENAI_API_KEY = 'test-key';
  process.env.OPENAI_BASE_URL = baseUrl;
  process.env.OPENAI_MODEL = 'openai/gpt-oss-120b';
  const file = path.join(__dirname, '..', 'api', 'estimate.js');
  delete require.cache[require.resolve(file)];
  const calls = [];
  global.fetch = async (url, opt) => {
    const body = JSON.parse(opt.body); const path = url.replace(baseUrl.replace(/\/+$/, ''), '');
    calls.push({ path, body });
    const r = replies(path, body);
    return { ok: r.status === 200, status: r.status, json: async () => r.j };
  };
  const handler = require(file);
  const run = body => new Promise(done => {
    const res = { code: 0, setHeader() {}, status(c) { this.code = c; return this; }, json(o) { done({ code: this.code, o }); } };
    handler({ method: 'POST', body }, res);
  });
  return { run, calls };
}
const ITEMS = [{ id: 'clight', name: 'Ceiling light', unit: 'pc' }, { id: 'w329', name: 'Wire 3/.029', unit: 'coil' }, { id: 'pipe34', name: 'PVC pipe 3/4 inch', unit: 'length' }];
const ANSWER = JSON.stringify({ prices: [
  { id: 'clight', rate: 450, brand: 'Philips', source: 'https://www.shopelectric.pk/led-ceiling-light' },
  { id: 'w329', rate: 5200, brand: 'Pakistan Cables', source: 'https://madeup-site.pk/wire' },
  { id: 'pipe34', rate: 380, brand: 'Popular', source: 'https://pipes.pk/pvc' }], note: 'ok' });
const chat = (msg) => ({ status: 200, j: { choices: [{ message: Object.assign({ role: 'assistant', content: ANSWER }, msg) }] } });
const notFound = { status: 404, j: { error: { message: 'Unknown request URL' } } };

(async () => {
  // Groq: browser_search on chat completions; executed_tools lists the pages read
  let t = load('https://api.groq.com/openai/v1', p => p === '/chat/completions'
    ? chat({ executed_tools: [{ type: 'browser_search', search_results: { results: [{ url: 'https://shopelectric.pk/led-ceiling-light' }, { url: 'https://pipes.pk/pvc' }] } }] }) : notFound);
  let r = await t.run({ task: 'prices', city: 'Lahore', items: ITEMS });
  ok(t.calls[0].path === '/chat/completions' && t.calls[0].body.tools[0].type === 'browser_search', 'Groq: uses browser_search on chat completions');
  ok(r.code === 200 && r.o.via === 'groq', 'Groq: price search answers');
  ok(JSON.stringify(r.o.prices.map(p => p.id)) === '["clight","pipe34"]', 'Groq: keeps prices from pages it read, drops a source it never opened');

  // Groq, but the model did not search: no prices may be made up
  t = load('https://api.groq.com/openai/v1', p => p === '/chat/completions' ? chat({}) : notFound);
  r = await t.run({ task: 'prices', items: ITEMS });
  ok(r.code === 502 && /without searching/.test(r.o.error) && /api\.groq\.com/.test(r.o.error), 'Groq: an answer without a search is refused, with a clear error');

  // OpenRouter: web plugin, url_citation annotations
  t = load('https://openrouter.ai/api/v1', p => p === '/chat/completions'
    ? chat({ annotations: [{ type: 'url_citation', url_citation: { url: 'https://shopelectric.pk/x' } }, { type: 'url_citation', url_citation: { url: 'https://madeup-site.pk/wire' } }] }) : notFound);
  r = await t.run({ task: 'prices', items: ITEMS });
  ok(t.calls[0].body.plugins && t.calls[0].body.plugins[0].id === 'web', 'OpenRouter: uses the web plugin');
  ok(r.code === 200 && JSON.stringify(r.o.prices.map(p => p.id)) === '["clight","w329"]', 'OpenRouter: keeps only cited sources');

  // OpenAI: Responses API with web_search
  t = load('https://api.openai.com/v1', p => p === '/responses' ? { status: 200, j: { output: [
    { type: 'web_search_call', action: { query: 'ceiling light price pakistan' } },
    { type: 'message', content: [{ type: 'output_text', text: ANSWER, annotations: [{ type: 'url_citation', url: 'https://shopelectric.pk/a' }, { type: 'url_citation', url: 'https://pipes.pk/b' }, { type: 'url_citation', url: 'https://madeup-site.pk/c' }] }] }] } } : notFound);
  r = await t.run({ task: 'prices', items: ITEMS });
  ok(t.calls[0].path === '/responses' && t.calls[0].body.tools[0].type === 'web_search', 'OpenAI: uses the web_search tool');
  ok(r.code === 200 && r.o.prices.length === 3 && r.o.via === 'responses', 'OpenAI: all three cited prices kept');

  // Unknown service: tries each kind of search in turn
  t = load('https://llm.example.com/v1', p => p === '/chat/completions' && !('plugins' in (t.calls[t.calls.length - 1].body))
    ? chat({ executed_tools: [{ search_results: { results: [{ url: 'https://pipes.pk/pvc' }] } }] }) : notFound);
  r = await t.run({ task: 'prices', items: ITEMS });
  ok(r.code === 200 && r.o.via === 'groq' && t.calls.length >= 2, 'other service: falls back from one kind of search to the next');

  // Groq prices run on gpt-oss-20b by default, so they do not use up the estimate model's daily allowance
  t = load('https://api.groq.com/openai/v1', () => chat({ executed_tools: [{ search_results: { results: [{ url: 'https://pipes.pk/pvc' }] } }] }));
  await t.run({ task: 'prices', items: ITEMS });
  ok(t.calls[0].body.model === 'openai/gpt-oss-20b', 'Groq: prices use openai/gpt-oss-20b by default');

  // Daily limit reached: stop at once with a plain message, no retries on other kinds of search
  t = load('https://api.groq.com/openai/v1', () => ({ status: 429, j: { error: { message: 'Rate limit reached for model `openai/gpt-oss-20b` in organization `org_x` service tier `on_demand` on tokens per day (TPD): Limit 200000, Used 199500, Requested 3000. Please try again in 18m51.84s.' } } }));
  r = await t.run({ task: 'prices', items: ITEMS });
  ok(r.code === 429 && r.o.limit === true && t.calls.length === 1, 'limit reached: stops after one request');
  ok(/daily limit/.test(r.o.error) && /18m51s/.test(r.o.error) && !/org_x/.test(r.o.error), 'limit reached: plain message with the wait time, no account id');

  // The same for estimates
  t = load('https://api.groq.com/openai/v1', () => ({ status: 429, j: { error: { message: 'Rate limit reached ... tokens per minute (TPM). Please try again in 7.5s.' } } }));
  r = await t.run({ task: 'parse', text: 'ceiling light 4', catalog: 'clight|Ceiling light|pc|light' });
  ok(r.code === 429 && /per-minute limit/.test(r.o.error), 'estimates: a rate limit gets the same plain message');

  // Prices that are not usable are dropped
  t = load('https://api.groq.com/openai/v1', () => ({ status: 200, j: { choices: [{ message: { content: JSON.stringify({ prices: [
    { id: 'clight', rate: -5, source: 'https://pipes.pk/a' }, { id: 'hacked', rate: 10, source: 'https://pipes.pk/a' }, { id: 'pipe34', rate: 380, source: 'not a link' }] }),
    executed_tools: [{ search_results: { results: [{ url: 'https://pipes.pk/a' }] } }] } }] } }));
  r = await t.run({ task: 'prices', items: ITEMS });
  ok(r.code === 200 && r.o.prices.length === 0, 'negative rates, unknown items and missing links are dropped');

  console.log(fail ? fail + ' FAILED' : 'ALL PASSED'); process.exit(fail ? 1 : 0);
})();
