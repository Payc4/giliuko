// Giliukas: builds what the AI gets (fixed instructions + the book, then this child's profile) and runs one turn:
// safety check -> answer (streamed) -> check against age and allergies.
import { readFile, stat } from 'node:fs/promises'
import { stream } from './claude.js'
import { triage, review, reply as emergency } from './safety.js'
import { describe, ageText, ageMonths, answerText } from './quiz.js'
import { stageOf } from '../public/js/ages.js'

const PROMPT = await readFile(new URL('../prompts/giliukas.md', import.meta.url), 'utf8')
const HISTORY = 24 // messages sent along with a new one; lasting facts are kept separately
const NO_BOOK = 'The text of the recipes is not available to you right now. You can suggest simple ideas of your own, but never claim that something is in the book, and never describe a book recipe.'

// the recipe text is paid content: uploaded on /admin, kept on the volume, never in the repo
let book = { at: -1, text: '' }
async function bookText(file) {
  const info = await stat(file).catch(() => null)
  if (!info) return ''
  if (info.mtimeMs !== book.at) book = { at: info.mtimeMs, text: await readFile(file, 'utf8') }
  return book.text
}
async function instructions(bookFile) {
  const text = await bookText(bookFile)
  return PROMPT.replace('{{BOOK}}', () => text ? `Below is the full text of the book. When a recipe fits, name it by its exact title and number, adapt it to the child (age, allergies, texture), and keep the amounts as written. Say plainly when you change something or when an idea is your own and not from the book. The parent owns the book, so you can walk them through a recipe, but don't copy out the whole book.\n\n<knygele>\n${text}\n</knygele>` : NO_BOOK)
}

// the same age guide the parent sees on the "Veiklos" page, so Giliukas and the page agree
function ageGuide(m) {
  const s = stageOf(m)
  return `## What fits this age (${s.title})
- Sleep in 24 hours: ${s.sleep}. Awake between sleeps: ${s.awake}. Naps: ${s.naps}. These are averages: the child's own tired signs matter more than the clock.
- An example day: ${s.day.map(d => d.join(' ')).join('; ')}.
- Things to do together: ${s.play.map(p => `${p.title} (${p.how})`).join(' ')}
- Talking with the child: ${s.talk.join(' ')}
The parent can see all of this under "Veiklos" in the menu.${m < 4 ? '\n- FOOD: this baby only needs breast milk or formula. Don\'t bring up recipes, menus or solid food unless the parent asks, and then say when it starts. Recipes from the book are only for the parents and older children now. Talk about sleep, awake time, feeding with milk, closeness, play and how the parent is doing.' : m < 7 ? '\n- FOOD: solids start somewhere between 4 and 6 months. Talk about readiness and first tastes if the parent asks. Don\'t suggest family recipes for the baby unless the profile says they already eat solids.' : ''}`
}

const facts = child => (child.facts || []).map(f => `- ${f.text} (${f.at.slice(0, 10)})`).join('\n')
export function profile(child, now = new Date()) {
  return `## This conversation
Today is ${now.toISOString().slice(0, 10)}. The child is ${ageText(child.answers.gimimas, now)} old${child.answers.laikas === 'anksciau' ? ' (born early: for development use the corrected age)' : ''}.

Quiz answers (updated ${child.updated.slice(0, 10)}):
${describe(child)}
${child.facts?.length ? `\nLearned in earlier chats:\n${facts(child)}\n` : ''}
${ageGuide(ageMonths(child.answers.gimimas, now))}`
}

/** Hard rules every answer is checked against. Only the birth month is known, so the age is rounded to the careful side. */
export function rules(child) {
  const m = ageMonths(child.answers.gimimas), out = [], al = child.answers.alergijos
  const named = al ? answerText('alergijos', { v: al.v.filter(v => v !== 'nera'), other: al.other }) : ''
  if (named) out.push(`Allergic or intolerant to: ${named}. Nothing containing these.`)
  for (const f of child.facts || []) if (['alergija', 'bukle', 'vaistai'].includes(f.kind)) out.push(f.text)
  if (m <= 4) out.push('4 months or younger: only breast milk or formula. No solid food, recipes, water, tea or juice for the baby, unless a doctor advised it.')
  else if (m <= 6) out.push('4 to 6 months: milk is still the main food; first soft tastes only when the baby shows readiness. No juice.')
  if (m <= 12) out.push('Sleep: on the back, on a firm flat mattress, no pillows, loose blankets or soft toys in the cot.')
  if (m <= 12) out.push('Under 12 months: no honey (not even baked), no added salt or sugar, no cow\'s milk as a main drink.')
  if (m <= 60) out.push('Under 5 years: no whole nuts, popcorn, hard sweets, whole grapes or whole cherry tomatoes.')
  out.push('No medicine doses or supplement amounts.')
  return out
}

/**
 * One turn. emit(event, data): 'delta' {text}, 'replace' {text}.
 * @returns {{ text, flag, facts }}
 */
export async function answer({ child, turns, text, bookFile, emit }) {
  const earlier = turns.filter(t => t.role === 'user').at(-1)?.text
  const check = await triage(text, { age: ageText(child.answers.gimimas), known: [answerText('alergijos', child.answers.alergijos), answerText('bukles', child.answers.bukles), ...(child.facts || []).map(f => f.text)].filter(Boolean).join('; '), earlier })
  if (check.flag) { const out = emergency(check.flag); emit('delta', { text: out }); return { text: out, flag: check.flag, facts: check.facts } }

  // a fact just mentioned ("turi alergiją žuviai") already counts for this answer
  const now = { ...child, facts: [...(child.facts || []), ...check.facts.map(f => ({ ...f, at: new Date().toISOString() }))] }
  const past = turns.slice(-HISTORY); while (past[0]?.role === 'assistant') past.shift()
  const result = await stream({
    max_tokens: 1500,
    system: [{ type: 'text', text: await instructions(bookFile), cache_control: { type: 'ephemeral' } }, { type: 'text', text: profile(now) }],
    messages: [...past.map(t => ({ role: t.role, content: t.text })), { role: 'user', content: text }],
  }, piece => emit('delta', { text: noDashes(piece) }))
  let out = noDashes(result.text)
  if (!out) throw new Error('empty answer, stop=' + result.stop)
  if (result.stop === 'max_tokens') out = lastSentence(out)
  const fixed = await review(out, rules(now))
  if (fixed) out = noDashes(fixed)
  if (fixed || out !== noDashes(result.text)) emit('replace', { text: out })
  return { text: out, flag: null, facts: check.facts }
}
// the owner wants no dashes in texts people see
const noDashes = s => s.replace(/(\d)\s?[–—]\s?(\d)/g, '$1-$2').replace(/ [–—] /g, ', ').replace(/[–—]/g, '-')
const lastSentence = s => { const m = /^[\s\S]*[.!?…](?=\s|$)/.exec(s); return m && m[0].length > s.length / 3 ? m[0] : s }
