// Small Claude Messages API client (no SDK). ANTHROPIC_API_KEY switches the chat on;
// CLAUDE_MODEL (default claude-haiku-5-5) answers, CLAUDE_FAST_MODEL does the safety checks.
const API = (process.env.ANTHROPIC_API_BASE || 'https://api.anthropic.com').replace(/\/$/, '') + '/v1/messages'
export const MODEL = process.env.CLAUDE_MODEL || 'claude-haiku-5-5'
export const FAST_MODEL = process.env.CLAUDE_FAST_MODEL || 'claude-haiku-5-5'
export const chatReady = () => Boolean(process.env.ANTHROPIC_API_KEY)

export class ClaudeError extends Error { constructor(message, status) { super(message); this.status = status } }

// Haiku 5.5 answers faster without thinking first. Bigger models always think: that counts as output,
// so they get more room, and they can't be forced to call a tool.
const canSkipThinking = m => /^claude-haiku-5/.test(m) || /^claude-(haiku|sonnet|opus)-4/.test(m)
function prepare(body, model) {
  const b = { ...body, model }
  if (canSkipThinking(model)) b.thinking = { type: 'disabled' }
  else { b.max_tokens += 8000; if (b.tool_choice) b.tool_choice = { type: 'auto' }; if (process.env.CLAUDE_EFFORT) b.output_config = { effort: process.env.CLAUDE_EFFORT } }
  return b
}
async function call(body, signal) {
  const res = await fetch(API, { method: 'POST', signal, body: JSON.stringify(body),
    headers: { 'x-api-key': process.env.ANTHROPIC_API_KEY || '', 'anthropic-version': '2023-06-01', 'content-type': 'application/json' } })
  if (res.ok) return res
  const text = await res.text().catch(() => ''); let msg = ''
  try { msg = JSON.parse(text).error?.message } catch {}
  throw new ClaudeError(msg || `HTTP ${res.status}`, res.status)
}

/** Streams an answer; onText gets each piece. */
export async function stream(body, onText) {
  const res = await call({ ...prepare(body, MODEL), stream: true }, AbortSignal.timeout(120e3))
  const dec = new TextDecoder(); let buf = '', text = '', stop = null
  for await (const chunk of res.body) {
    buf += dec.decode(chunk, { stream: true }); let i
    while ((i = buf.indexOf('\n\n')) !== -1) {
      const line = buf.slice(0, i).split('\n').find(l => l.startsWith('data: ')); buf = buf.slice(i + 2)
      if (!line) continue
      let ev; try { ev = JSON.parse(line.slice(6)) } catch { continue }
      if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta') { text += ev.delta.text; onText(ev.delta.text) }
      else if (ev.type === 'message_delta') stop = ev.delta?.stop_reason ?? stop
      else if (ev.type === 'error') throw new ClaudeError(ev.error?.message || 'stream error', 500)
    }
  }
  return { text: text.trim(), stop }
}

/** One quick call that answers by filling in a tool. Returns its input, or null. */
export async function ask(body, tool, ms = 20e3) {
  const res = await call(prepare({ ...body, tools: [tool], tool_choice: { type: 'tool', name: tool.name } }, FAST_MODEL), AbortSignal.timeout(ms))
  return ((await res.json()).content || []).find(c => c.type === 'tool_use')?.input || null
}

export function friendly(e) {
  if (e.status === 429 || e.status === 529) return 'Giliukas dabar labai užsiėmęs. Pabandykite po minutės.'
  return 'Giliukui nepavyko atsakyti. Pabandykite dar kartą po kelių minučių.'
}
