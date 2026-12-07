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

function loadHistory(chatId) {
  const rows = getDb().prepare('SELECT * FROM chat_messages WHERE chat_id = ? ORDER BY id DESC LIMIT ?').all(chatId, HISTORY_LIMIT).reverse();
  while (rows.length && rows[0].role !== 'user') rows.shift();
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
    return { role: 'user', content: m.content };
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
export async function runTurn({ chatId, text, pageContext, emit, signal }) {
  const settings = crud.getSettings();
  const models = await listModels();
  const model = settings.ai_model && models.includes(settings.ai_model) ? settings.ai_model : settings.ai_model || models[0];
  const batch = crud.newBatch();
  const ctx = { source: 'ai', batch };

  const chat = getDb().prepare('SELECT * FROM chats WHERE id = ?').get(chatId);
  if (!chat.title) getDb().prepare('UPDATE chats SET title = ? WHERE id = ?').run(text.slice(0, 60), chatId);
  save(chatId, { role: 'user', content: text, meta: pageContext ? { page: pageContext } : null });

  let changes = 0;
  let usage = { prompt_tokens: 0, completion_tokens: 0, prompt_cache_hit_tokens: 0 };
  emit('start', { model, batch });

  for (let step = 0; step < MAX_STEPS; step++) {
    const messages = [{ role: 'system', content: systemPrompt(pageContext) }, ...loadHistory(chatId)];
    let final;
    for await (const ev of streamChat({ model, messages, tools: TOOL_DEFS, thinking: settings.ai_thinking ? true : undefined, signal })) {
      if (ev.type === 'text') emit('text', { delta: ev.delta });
      else if (ev.type === 'reasoning') emit('reasoning', { delta: ev.delta });
      else if (ev.type === 'final') final = ev;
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
