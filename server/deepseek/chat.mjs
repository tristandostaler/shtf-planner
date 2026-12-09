// Streaming OpenAI-compatible chat completions against DeepSeek, same wire format as
// DeepSeek Harness's llm-deepseek adapter (POST {baseURL}/chat/completions, SSE).
import { inferenceAuth, rejectAccountToken, DeepSeekError, status as authStatus } from './auth.mjs';

const UA = 'ReadyPlanner/1.0 (+self-hosted)';
/** DeepSeek's thinking effort levels (chat completions `reasoning_effort`); only sent with thinking on. */
export const REASONING_EFFORTS = ['low', 'high', 'max'];

/**
 * Stream one completion. Yields { type: 'text' | 'reasoning', delta } and finally
 * { type: 'final', content, reasoning, toolCalls, usage, finishReason }.
 */
export async function* streamChat({ model, messages, tools, thinking, effort, signal }) {
  const auth = inferenceAuth();
  if (!auth) throw new DeepSeekError('Sign in with DeepSeek (or add an API key) in Settings to use the assistant.', 'SIGN_IN_REQUIRED', 401);
  const body = {
    model,
    messages,
    stream: true,
    stream_options: { include_usage: true },
    ...(thinking === true ? { thinking: { type: 'enabled' } } : thinking === false ? { thinking: { type: 'disabled' } } : {}),
    ...(thinking === true && REASONING_EFFORTS.includes(effort) ? { reasoning_effort: effort } : {}),
    ...(tools?.length ? { tools } : {}),
    max_tokens: 8192,
  };
  let res;
  try {
    res = await fetch(`${auth.baseURL}/chat/completions`, {
      method: 'POST',
      headers: { ...auth.headers, 'content-type': 'application/json', accept: 'text/event-stream', 'user-agent': UA },
      body: JSON.stringify(body),
      signal,
    });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new DeepSeekError(`Could not reach DeepSeek: ${e.cause?.code || e.message}`, 'NETWORK', 502);
  }
  if (!res.ok) {
    let msg = `DeepSeek API error (HTTP ${res.status})`;
    try { const j = await res.json(); if (j?.error?.message) msg = j.error.message; } catch {}
    if (res.status === 401) {
      if (auth.kind === 'account') rejectAccountToken(auth.headers['x-dsh-auth-token']);
      throw new DeepSeekError(auth.kind === 'account' ? 'Your DeepSeek sign-in expired. Please sign in again in Settings.' : 'DeepSeek rejected the API key.', 'AUTH', 401);
    }
    if (res.status === 402) throw new DeepSeekError(`Insufficient DeepSeek balance. Top up at ${authStatus().topUpUrl}`, 'QUOTA', 402);
    if (res.status === 429) throw new DeepSeekError('DeepSeek is rate-limiting requests. Wait a moment and try again.', 'RATE_LIMIT', 429);
    throw new DeepSeekError(msg, 'HTTP', 502);
  }

  let content = '', reasoning = '', usage = null, finishReason = null;
  const calls = [];
  const decoder = new TextDecoder();
  let buf = '';
  let sawDone = false;
  for await (const chunk of res.body) {
    buf += decoder.decode(chunk, { stream: true });
    let idx;
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx).replace(/\r$/, '');
      buf = buf.slice(idx + 1);
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (data === '[DONE]') { sawDone = true; continue; }
      let j;
      try { j = JSON.parse(data); } catch { continue; }
      if (j.error) throw new DeepSeekError(j.error.message || 'DeepSeek stream error', 'STREAM', 502);
      if (j.usage) usage = j.usage;
      const ch = j.choices?.[0];
      if (!ch) continue;
      if (ch.finish_reason) finishReason = ch.finish_reason;
      const d = ch.delta || {};
      if (d.reasoning_content) { reasoning += d.reasoning_content; yield { type: 'reasoning', delta: d.reasoning_content }; }
      if (d.content) { content += d.content; yield { type: 'text', delta: d.content }; }
      for (const tc of d.tool_calls || []) {
        const i = tc.index ?? 0;
        calls[i] ||= { id: '', type: 'function', function: { name: '', arguments: '' } };
        if (tc.id) calls[i].id = tc.id;
        if (tc.function?.name) calls[i].function.name += tc.function.name;
        if (tc.function?.arguments) calls[i].function.arguments += tc.function.arguments;
      }
    }
  }
  if (!sawDone && !finishReason) throw new DeepSeekError('DeepSeek response was cut off. Please try again.', 'STREAM_CLOSED', 502);
  yield { type: 'final', content, reasoning, toolCalls: calls.filter(Boolean).map((c, i) => ({ ...c, id: c.id || `call_${i}` })), usage, finishReason };
}
