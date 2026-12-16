// Local stand-in for DeepSeek's platform + API, for development and tests only.
// Implements the same endpoints the app uses (PKCE sign-in, profile, balance, models, streaming chat with tool calls).
// Run:  node scripts/mock-deepseek.mjs   then start the app with
//   DEEPSEEK_PLATFORM_ORIGIN=http://127.0.0.1:9911 DEEPSEEK_API_ORIGIN=http://127.0.0.1:9911 DEEPSEEK_ALLOW_LOOPBACK_HTTP=1 npm start
import { createServer } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';

const PORT = Number(process.env.MOCK_PORT || 9911);
const ORIGIN = `http://127.0.0.1:${PORT}`;
const attempts = new Map();
const codes = new Map();
const tokens = new Set(['mock-api-key']);
const ok = (biz_data) => ({ code: 0, msg: '', data: { biz_code: 0, biz_msg: '', biz_data } });
const user = { id: 'u_mock', email: 'pr***@example.com', id_profile: { name: 'Mock Prepper', picture: null } };

function body(req) {
  return new Promise((r) => { let s = ''; req.on('data', (c) => (s += c)); req.on('end', () => { try { r(JSON.parse(s || '{}')); } catch { r({}); } }); });
}
function json(res, status, obj) { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); }
function authed(req) {
  const t = req.headers['x-dsh-auth-token'] || (req.headers.authorization || '').replace(/^Bearer /, '');
  return tokens.has(t);
}

const textOf = (c) => (Array.isArray(c) ? c.filter((p) => p.type === 'text').map((p) => p.text).join('\n') : c || '');
const hasImage = (c) => Array.isArray(c) && c.some((p) => p.type === 'image_url' && /^data:image\/|^https:/.test(p.image_url?.url || ''));

// Models listed at /models; MOCK_MODELS=a,b,c overrides them to try model discovery.
const MODELS = (process.env.MOCK_MODELS || 'deepseek-v4-flash,deepseek-v4-pro').split(',').map((m) => m.trim()).filter(Boolean);

function plan(messages, model) {
  const last = messages[messages.length - 1];
  const lastUserMsg = [...messages].reverse().find((m) => m.role === 'user');
  const firstUser = textOf(lastUserMsg?.content).toLowerCase();
  if (hasImage(lastUserMsg?.content)) {
    if (!/flash|vision/.test(model)) return { error: `Model ${model} does not support image input (mock)` };
    if (last.role === 'tool') return { text: '### From your photo\n| Item | Qty |\n|---|---|\n| Canned beans (mock) | 6 |\n\nAdded to Supplies. Suggestion: add a manual can opener.' };
    return { tool: { name: 'create_records', arguments: { collection: 'inventory', records: [{ name: 'Canned beans (mock)', category: 'Food', qty: 6, unit: 'can', calories_per_unit: 400, location: 'Pantry' }] } } };
  }
  // Form "Suggest" button (suggestFields): answer with a JSON object for the requested fields.
  if (/You fill in forms/.test(textOf(messages[0]?.content))) return { text: '```json\n{"unit": "cans", "calories_per_unit": 420, "target_qty": 12, "priority": "high", "expiry_date": "2030-01-01"}\n```' };
  const docMatch = /<attached_document id="(\d+)" name="([^"]*)"/.exec(textOf(lastUserMsg?.content));
  if (docMatch && last.role === 'user') return { text: `I read **${docMatch[2]}** (document ${docMatch[1]}).` };
  if (last.role === 'tool' && /untrusted_web_content|Blocked:/.test(last.content)) return { text: `Web result: ${last.content.slice(0, 200)}` };
  if (firstUser.includes('web fetch local')) return { tool: { name: 'web_fetch', arguments: { url: 'http://192.168.1.1/admin' } } };
  if (firstUser.includes('web fetch')) return { tool: { name: 'web_fetch', arguments: { url: 'https://example.com' } } };
  if (last.role === 'tool') {
    const toolMsgs = [];
    for (let i = messages.length - 1; i >= 0 && messages[i].role === 'tool'; i--) toolMsgs.unshift(messages[i]);
    // Multi-step: after reading lists, check the first list's items
    const prevCall = messages[messages.length - 1 - toolMsgs.length]?.tool_calls?.[0]?.function?.name;
    if (firstUser.includes('pack') && prevCall === 'list_records') {
      const r = JSON.parse(toolMsgs[0].content);
      const ids = (r.records || []).slice(0, 3).map((x) => x.id);
      return { tool: { name: 'update_records', arguments: { collection: 'list_items', updates: ids.map((id) => ({ id, changes: { checked: true } })) } } };
    }
    // "manual oil": search the manuals, then answer with a link to the best page.
    if (firstUser.includes('manual oil') && prevCall === 'search_manuals') {
      const hit = JSON.parse(toolMsgs[0].content).results?.[0];
      return { text: hit ? `The oil is covered on [page ${hit.page}](manuals/${hit.manual_id}?page=${hit.page}) of ${hit.manual}: ${hit.snippet}` : 'No manual mentions oil.' };
    }
    if (firstUser.includes('delete rice') && prevCall === 'search_everything') {
      const r = JSON.parse(toolMsgs[0].content);
      return { tool: { name: 'delete_records', arguments: { collection: 'inventory', ids: (r.inventory || []).map((x) => x.id) } } };
    }
    const summary = toolMsgs.map((m) => m.content.slice(0, 160)).join('\n');
    return { text: `Done. Here is what happened:\n\n- ${toolMsgs.length} tool call(s) completed\n\n\`\`\`\n${summary}\n\`\`\`` };
  }
  if (firstUser.includes('rice')) {
    if (firstUser.includes('delete rice')) return { tool: { name: 'search_everything', arguments: { query: 'Rice (mock)' } } };
    return { tool: { name: 'create_records', arguments: { collection: 'inventory', records: [{ name: 'Rice (mock)', category: 'Food', qty: 10, unit: 'kg', calories_per_unit: 3600, location: 'Pantry' }] } } };
  }
  if (firstUser.includes('pack')) return { tool: { name: 'list_records', arguments: { collection: 'list_items', filter: { list_id: 1 }, limit: 5 } } };
  if (firstUser.includes('manual oil')) return { tool: { name: 'search_manuals', arguments: { query: 'oil change' } } };
  if (firstUser.includes('documents')) return { tool: { name: 'navigate', arguments: { page: 'documents' } } };
  if (firstUser.includes('overview')) return { tool: { name: 'get_overview', arguments: {} } };
  if (firstUser.includes('fail')) return { tool: { name: 'create_records', arguments: { collection: 'inventory', records: [{ category: 'Food' }] } } };
  return { text: '### Hello from the mock\nI am a **local mock** of DeepSeek. Try: "add rice", "pack my bag", "show documents", "overview", "delete rice".' };
}

async function chat(req, res) {
  if (!authed(req)) return json(res, 401, { error: { message: 'Authentication Fails (mock)' } });
  const b = await body(req);
  const p = plan(b.messages, b.model || '');
  // A user message containing "slow" makes the reply take ~4 s, to try queued messages and parallel chats.
  if (/\bslow\b/i.test(textOf([...b.messages].reverse().find((m) => m.role === 'user')?.content))) await new Promise((r) => setTimeout(r, 4000));
  if (p.error) return json(res, 400, { error: { message: p.error } });
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  const send = (delta, finish = null) => res.write(`data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', model: b.model, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`);
  if (b.thinking?.type === 'enabled') for (const w of `Let me think (${b.reasoning_effort || 'default'} effort) about the household plan…`.split(' ')) send({ reasoning_content: `${w} ` });
  if (p.text) {
    for (const piece of p.text.match(/.{1,12}/gs)) { send({ content: piece }); await new Promise((r) => setTimeout(r, 8)); }
    send({}, 'stop');
  } else {
    const args = JSON.stringify(p.tool.arguments);
    send({ tool_calls: [{ index: 0, id: `call_${randomBytes(4).toString('hex')}`, type: 'function', function: { name: p.tool.name, arguments: '' } }] });
    for (const piece of args.match(/.{1,20}/gs)) send({ tool_calls: [{ index: 0, function: { arguments: piece } }] });
    send({}, 'tool_calls');
  }
  res.write(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 1200, completion_tokens: 80, prompt_cache_hit_tokens: 1000 } })}\n\n`);
  res.end('data: [DONE]\n\n');
}

createServer(async (req, res) => {
  const url = new URL(req.url, ORIGIN);
  const p = url.pathname;
  if (p === '/auth-api/v0/dsh/auth_init' && req.method === 'POST') {
    const b = await body(req);
    if (b.code_challenge_method !== 'S256' || !b.redirect_uri?.endsWith('/oauth/callback')) return json(res, 200, { code: 0, data: { biz_code: 40001, biz_msg: 'bad request' } });
    const id = randomBytes(8).toString('hex');
    attempts.set(id, b);
    return json(res, 200, ok({ authorize_url: `${ORIGIN}/dsh/authorize?authorize_id=${id}`, authorize_id: id, expires_in: 600 }));
  }
  if (p === '/dsh/authorize') {
    const a = attempts.get(url.searchParams.get('authorize_id'));
    if (!a) { res.writeHead(404); return res.end('unknown attempt'); }
    if (url.searchParams.get('approve') === '1') {
      const code = randomBytes(8).toString('hex');
      codes.set(code, a);
      res.writeHead(302, { location: `${a.redirect_uri}?code=${code}&state=${encodeURIComponent(a.state)}` });
      return res.end();
    }
    res.writeHead(200, { 'content-type': 'text/html' });
    return res.end(`<!doctype html><title>Mock DeepSeek</title><body style="font-family:system-ui;padding:40px"><h1>Mock DeepSeek sign-in</h1><p>Authorize Ready to use your DeepSeek account?</p><a id="approve" href="?authorize_id=${url.searchParams.get('authorize_id')}&approve=1">Authorize</a></body>`);
  }
  if (p === '/auth-api/v0/dsh/auth_exchange' && req.method === 'POST') {
    const b = await body(req);
    const a = codes.get(b.code);
    codes.delete(b.code);
    if (!a || createHash('sha256').update(b.code_verifier).digest('base64url') !== a.code_challenge || b.redirect_uri !== a.redirect_uri || !b.device_id) {
      return json(res, 200, { code: 0, data: { biz_code: 40002, biz_msg: 'invalid code' } });
    }
    const token = `mock_${randomBytes(12).toString('hex')}`;
    tokens.add(token);
    return json(res, 200, ok({ token, authorized_url: `${ORIGIN}/dsh/authorized`, user }));
  }
  if (p === '/auth-api/v0/dsh/auth_cancel') return json(res, 200, ok({}));
  if (p === '/dsh/authorized') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<h1>Authorized (mock). You can close this tab.</h1>'); }
  if (p === '/auth-api/v0/users/current') return authed(req) ? json(res, 200, ok(user)) : json(res, 401, {});
  if (p === '/api/v0/users/get_user_summary') return authed(req) ? json(res, 200, ok({ normal_wallets: [{ currency: 'USD', balance: '12.34' }], bonus_wallets: [{ currency: 'USD', balance: '1.00' }] })) : json(res, 401, {});
  if (p === '/auth-api/v0/users/logout') { tokens.delete(req.headers['x-dsh-auth-token']); return json(res, 200, ok({})); }
  if (p === '/user/balance') return authed(req) ? json(res, 200, { is_available: true, balance_infos: [{ currency: 'USD', total_balance: '5.00', granted_balance: '0.00', topped_up_balance: '5.00' }] }) : json(res, 401, {});
  if (p === '/models') return authed(req) ? json(res, 200, { object: 'list', data: MODELS.map((id) => ({ id, object: 'model', owned_by: 'deepseek' })) }) : json(res, 401, {});
  if (p === '/chat/completions' && req.method === 'POST') return chat(req, res);
  json(res, 404, { error: 'not found' });
}).listen(PORT, '127.0.0.1', () => console.log(`Mock DeepSeek on ${ORIGIN}`));
