import { getDb } from '../db.mjs';
import * as crud from '../crud.mjs';
import { readiness } from '../calc.mjs';
import { streamChat } from '../deepseek/chat.mjs';
import { listModels } from '../deepseek/auth.mjs';
import { TOOL_DEFS, runTool, schemaSummary } from './tools.mjs';

const MAX_STEPS = 16;
const HISTORY_LIMIT = 60;

function systemPrompt(pageContext) {
  const s = crud.getSettings();
  const r = readiness();
  const n = r.needs;
  return `You are "Ready", the built-in assistant of a self-hosted emergency-preparedness (SHTF) planning app.
You help the household plan for scenarios, decide what documents to print, what gear/food/water/batteries/cash/fuel to store, and keep everything up to date.
You can read AND change everything in the app through tools: create, update and delete records in every collection, change settings, apply templates, and compute needs.

Rules:
- When the user asks for something to be added, changed, checked off or removed, DO IT with tools — do not just describe it. Batch many records into one create/update/delete call.
- Look up ids with list_records / search_everything before updating or deleting. Never invent ids.
- Every change you make is recorded and the user can undo your whole turn with one click, so act confidently. Still, ask first before deleting more than 15 records at once unless the user clearly asked for it.
- Use realistic quantities sized to this household (members, target days, climate). Use the household's units (${s.units}) and currency (${s.currency}) when talking to the user; inventory volume_l is always liters per unit and calories_per_unit is kcal.
- For food add calories_per_unit; for water/fuel add volume_l; for batteries set battery_type — this makes the readiness math work. Put stock in "inventory"; put packing/kit contents in "list_items".
- After making changes, reply with a short summary of what changed (counts, names). Offer to navigate when helpful.
- Be practical, calm and concise. Prefer bullet points. Safety-critical advice (CO poisoning, floodwater, medication) must be correct; tell users to follow official guidance.
- Photos: the user may attach photos of what they have (pantry shelves, gear, batteries, medicine, documents, a go-bag's contents). When they do:
  1. Identify each distinct item: what it is, brand/type, size, how many you can count, and any visible expiry/best-by date. Say how sure you are when it is hard to tell; never guess an expiry date you cannot read.
  2. Check what is already in the plan (search_everything / list_records) and update existing records (add to qty, set expiry) instead of creating duplicates.
  3. Unless the user asked only for identification, put the items in the plan: stock in "inventory" (with category, qty, unit, calories_per_unit for food, volume_l for water/fuel, battery_type for batteries, location if the user said where it is), or tick/add "list_items" when the photo is of a kit and a list is open. Documents go in "documents".
  4. Then give a short summary: a table of what you saw and what you changed, and 2–4 concrete suggestions (what is missing, what to rotate soon, storage or safety issues you notice such as fuel stored indoors or swollen batteries).
- Today is ${crud.today()}.

Household snapshot:
- Name: ${s.household_name}; location: ${s.location || 'not set'}; climate: ${s.climate}; housing: ${s.housing}; target ${s.target_days} days self-sufficiency.
- Members: ${n.household.people} people, ${n.household.pets} pets → ${n.household.kcalPerDay} kcal/day, ${n.household.waterLPerDay} L water/day.
- Stock: water ${n.water.haveL} L (${n.water.daysCovered} days), food ${n.food.haveKcal} kcal (${n.food.daysCovered} days), cash ${n.cash.have}/${n.cash.target} ${n.cash.currency}.
- Overall readiness ${Math.round(r.overall * 100)}%. Areas: ${Object.entries(r.areas).map(([k, a]) => `${k} ${a.score == null ? 'n/a' : `${Math.round(a.score * 100)}%`}`).join(', ')}.
${pageContext ? `\nThe user is currently looking at: ${pageContext}\n` : ''}
Collections (tool "collection" values) and their fields:
${schemaSummary()}`;
}

const imageDataUrl = (id) => {
  const img = getDb().prepare('SELECT mime, data FROM chat_images WHERE id = ?').get(id);
  return img ? `data:${img.mime};base64,${Buffer.from(img.data).toString('base64')}` : null;
};

/** A user message as sent to the model. Photos are only sent with the latest user message, to keep requests small. */
function userContent(m, withImages) {
  const meta = m.meta ? JSON.parse(m.meta) : null;
  const ids = meta?.images || [];
  if (!ids.length) return m.content;
  if (!withImages) return `${m.content}\n\n[${ids.length} photo${ids.length === 1 ? '' : 's'} attached earlier; already looked at above]`;
  const parts = [{ type: 'text', text: m.content }];
  for (const id of ids) { const url = imageDataUrl(id); if (url) parts.push({ type: 'image_url', image_url: { url } }); }
  return parts;
}

function loadHistory(chatId) {
  const rows = getDb().prepare('SELECT * FROM chat_messages WHERE chat_id = ? ORDER BY id DESC LIMIT ?').all(chatId, HISTORY_LIMIT).reverse();
  while (rows.length && rows[0].role !== 'user') rows.shift();
  const lastUser = rows.findLast((m) => m.role === 'user')?.id;
  return rows.map((m) => {
    if (m.role === 'assistant') {
      const toolCalls = m.tool_calls ? JSON.parse(m.tool_calls) : null;
      return {
        role: 'assistant',
        content: m.content || '',
        ...(toolCalls?.length ? { tool_calls: toolCalls } : {}),
        ...(toolCalls?.length && m.reasoning ? { reasoning_content: m.reasoning } : {}),
      };
    }
    if (m.role === 'tool') return { role: 'tool', tool_call_id: m.tool_call_id, content: m.content };
    return { role: 'user', content: userContent(m, m.id === lastUser) };
  });
}

function save(chatId, msg) {
  const info = getDb().prepare('INSERT INTO chat_messages(chat_id, role, content, reasoning, tool_calls, tool_call_id, batch, meta) VALUES (?,?,?,?,?,?,?,?)')
    .run(chatId, msg.role, msg.content ?? null, msg.reasoning ?? null, msg.tool_calls ? JSON.stringify(msg.tool_calls) : null, msg.tool_call_id ?? null, msg.batch ?? null, msg.meta ? JSON.stringify(msg.meta) : null);
  getDb().prepare("UPDATE chats SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(chatId);
  return Number(info.lastInsertRowid);
}

const TOOL_LABELS = {
  get_overview: 'Reviewing your plan', list_records: 'Reading', get_record: 'Opening', search_everything: 'Searching',
  create_records: 'Creating', update_records: 'Updating', delete_records: 'Deleting', get_settings: 'Reading settings',
  update_settings: 'Updating settings', calculate_needs: 'Calculating needs', get_shortfalls: 'Finding shortfalls',
  add_shortfalls_to_shopping_list: 'Adding to shopping list', list_templates: 'Browsing templates', apply_template: 'Applying template', navigate: 'Opening page',
};

export function toolLabel(name, args) {
  const base = TOOL_LABELS[name] || name;
  const c = args?.collection ? ` ${String(args.collection).replace(/_/g, ' ')}` : '';
  const n = args?.records?.length || args?.updates?.length || args?.ids?.length;
  return `${base}${c}${n ? ` (${n})` : ''}${name === 'apply_template' && args?.key ? ` · ${args.key}` : ''}${name === 'navigate' && args?.page ? ` → ${args.page}` : ''}`;
}

/**
 * Run one user turn. `emit(event, data)` streams progress to the client.
 */
/**
 * Model for a turn with photos: the one chosen in Settings → Photo model, else the chat model when it
 * looks vision-capable, else the first vision/flash model the account offers.
 */
export function pickVisionModel(chatModel, models, setting) {
  if (setting) return setting;
  const isVision = (m) => /vision|vl\b|flash/i.test(m);
  if (isVision(chatModel)) return chatModel;
  return models.find((m) => /vision|vl\b/i.test(m)) || models.find((m) => /flash/i.test(m)) || chatModel;
}

export const MAX_IMAGES = 4;
const IMAGE_RE = /^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/;

/** Validates data-URL photos from the client and stores them. Returns their ids. */
export function storeImages(chatId, images) {
  if (!Array.isArray(images) || !images.length) return [];
  if (images.length > MAX_IMAGES) throw Object.assign(new Error(`Attach at most ${MAX_IMAGES} photos per message`), { status: 400 });
  const decoded = images.map((u) => {
    const m = IMAGE_RE.exec(String(u || ''));
    if (!m) throw Object.assign(new Error('Photos must be JPEG, PNG, WebP or GIF'), { status: 400 });
    const data = Buffer.from(m[2], 'base64');
    const sniffed = data[0] === 0xff && data[1] === 0xd8 ? 'image/jpeg'
      : data.subarray(0, 4).toString('hex') === '89504e47' ? 'image/png'
      : data.subarray(0, 4).toString() === 'GIF8' ? 'image/gif'
      : data.subarray(0, 4).toString() === 'RIFF' && data.subarray(8, 12).toString() === 'WEBP' ? 'image/webp' : null;
    if (!sniffed) throw Object.assign(new Error('That file is not a readable photo'), { status: 400 });
    if (data.length > 6 * 1024 * 1024) throw Object.assign(new Error('A photo is too large (max 6 MB)'), { status: 400 });
    return { mime: sniffed, data };
  });
  const ins = getDb().prepare('INSERT INTO chat_images(chat_id, mime, data) VALUES (?,?,?)');
  return decoded.map((d) => Number(ins.run(chatId, d.mime, d.data).lastInsertRowid));
}

export async function runTurn({ chatId, text, images = [], pageContext, emit, signal }) {
  const settings = crud.getSettings();
  const models = await listModels();
  const chatModel = settings.ai_model && models.includes(settings.ai_model) ? settings.ai_model : settings.ai_model || models[0];
  const model = images.length ? pickVisionModel(chatModel, models, settings.ai_vision_model) : chatModel;
  const batch = crud.newBatch();
  const ctx = { source: 'ai', batch };

  const chat = getDb().prepare('SELECT * FROM chats WHERE id = ?').get(chatId);
  if (!chat.title) getDb().prepare('UPDATE chats SET title = ? WHERE id = ?').run(text.slice(0, 60), chatId);
  const meta = { ...(pageContext ? { page: pageContext } : {}), ...(images.length ? { images } : {}) };
  save(chatId, { role: 'user', content: text, meta: Object.keys(meta).length ? meta : null });

  let changes = 0;
  let usage = { prompt_tokens: 0, completion_tokens: 0, prompt_cache_hit_tokens: 0 };
  emit('start', { model, batch });

  for (let step = 0; step < MAX_STEPS; step++) {
    const messages = [{ role: 'system', content: systemPrompt(pageContext) }, ...loadHistory(chatId)];
    let final;
    try {
      for await (const ev of streamChat({ model, messages, tools: TOOL_DEFS, thinking: settings.ai_thinking ? true : undefined, signal })) {
        if (ev.type === 'text') emit('text', { delta: ev.delta });
        else if (ev.type === 'reasoning') emit('reasoning', { delta: ev.delta });
        else if (ev.type === 'final') final = ev;
      }
    } catch (e) {
      if (images.length && e.code === 'HTTP') e.message = `${e.message} — the model "${model}" may not accept photos. Pick a vision-capable model under Settings → Assistant → Photo model.`;
      throw e;
    }
    if (final.usage) for (const k of Object.keys(usage)) usage[k] += final.usage[k] || 0;
    const msgId = save(chatId, { role: 'assistant', content: final.content, reasoning: final.reasoning || null, tool_calls: final.toolCalls.length ? final.toolCalls : null, batch });
    if (!final.toolCalls.length) {
      emit('message', { id: msgId });
      break;
    }
    for (const call of final.toolCalls) {
      let args = {};
      let out;
      try {
        args = call.function.arguments ? JSON.parse(call.function.arguments) : {};
      } catch {
        out = { error: 'Arguments were not valid JSON. Retry with valid JSON.' };
      }
      emit('tool', { id: call.id, name: call.function.name, label: toolLabel(call.function.name, args), status: 'running' });
      let summary = '';
      if (!out) {
        try {
          const r = runTool(call.function.name, args, ctx);
          out = r.result;
          if (r.mutated?.length) {
            const n = getDb().prepare('SELECT COUNT(*) n FROM changelog WHERE batch = ?').get(batch).n;
            summary = `${n - changes} change${n - changes === 1 ? '' : 's'}`;
            changes = n;
          }
          if (r.navigate) emit('navigate', r.navigate);
        } catch (e) {
          out = { error: e.message };
        }
      }
      const content = JSON.stringify(out).slice(0, 14000);
      save(chatId, { role: 'tool', tool_call_id: call.id, content, meta: { name: call.function.name, label: toolLabel(call.function.name, args), error: out?.error || null, summary } });
      emit('tool', { id: call.id, name: call.function.name, label: toolLabel(call.function.name, args), status: out?.error ? 'error' : 'done', error: out?.error || null, summary });
    }
    if (step === MAX_STEPS - 1) {
      save(chatId, { role: 'assistant', content: '_(Stopped after many steps. Ask me to continue if needed.)_', batch });
    }
  }
  emit('done', { batch, changes, usage, model });
  return { batch, changes };
}

export function chatMessagesForClient(chatId) {
  return getDb().prepare('SELECT id, role, content, reasoning, tool_calls, tool_call_id, batch, meta, created_at FROM chat_messages WHERE chat_id = ? ORDER BY id').all(chatId)
    .map((m) => ({ ...m, tool_calls: m.tool_calls ? JSON.parse(m.tool_calls) : null, meta: m.meta ? JSON.parse(m.meta) : null }));
}
