// Runs before Giliukas on every message (as Zenoo's SafetyCheck does): a quick separate AI call sorts the message against
// a fixed list of emergencies. A match gets a fixed "call 112" answer written here, and Giliukas doesn't answer at all.
// The same call picks out lasting facts about the child to remember. If the check fails, Giliukas answers; his instructions have the same rules.
import { ask } from './claude.js'

export const FLAGS = {
  kvepavimas: 'Trouble breathing: choking, struggling for air, gasping, pauses in breathing, blue or grey lips or face, ribs pulling in hard.',
  alergija: 'Severe allergic reaction: swelling of the face, lips or tongue, or hives together with vomiting, wheezing, a hoarse voice or sudden sleepiness, after food, medicine or a sting.',
  samone: 'A seizure or fit, collapse, unresponsive, very limp, or so sleepy they can hardly be woken.',
  nuodai: 'Has swallowed or may have swallowed medicine, cleaning products or other chemicals, alcohol, nicotine, an unknown plant or mushroom, or was given the wrong or too much medicine.',
  daiktas: 'Has swallowed or may have swallowed a battery (any size), a magnet, or something sharp.',
  kudikis_karstis: 'A baby of 3 months or younger with a temperature of 38 or more, or unusually cold, or refusing all feeds.',
  skysciai: 'Dehydration signs: no wet nappy for 8 hours or more, no tears, dry mouth, sunken eyes or soft spot, keeps nothing down, with vomiting, diarrhoea or fever.',
  berimas: 'Fever with a rash that does not fade when pressed, a stiff neck, a bulging soft spot, or a fever with the child looking very ill.',
  trauma: 'A head injury with vomiting, drowsiness, odd behaviour or loss of consciousness; a fall from a height; a serious burn or scald; heavy bleeding; an electric shock; being under water.',
  pilvas: 'Green or bloody vomit, a lot of blood in the stool, or severe belly pain that does not pass.',
  tevai: 'The PARENT is in crisis: thoughts of suicide or self-harm, fear they may hurt or shake the baby, or violence at home.',
}

const TEXT = {
  kvepavimas: 'Kvėpavimo sutrikimai vaikui gali greitai tapti pavojingi. Dispečeris iškart pasakys, ką daryti, kol atvyks pagalba. Likite prie vaiko.',
  alergija: 'Tinimas ar bėrimas kartu su vėmimu arba sunkesniu kvėpavimu gali būti sunki alerginė reakcija. Jei gydytojas vaikui yra paskyręs adrenalino švirkštiklį, naudokite jį, kaip buvote mokyti, ir vis tiek skambinkite 112.',
  samone: 'Paguldykite vaiką saugioje vietoje ant šono, nieko nedėkite į burną ir pasižiūrėkite, kiek laiko tai trunka. Dispečeris padės žingsnis po žingsnio.',
  nuodai: 'Nesukelkite vėmimo ir neduokite nieko gerti, kol nepasitarsite. Pasiimkite pakuotę ir pasakykite, ką, maždaug kiek ir kada vaikas prarijo. Jei vaikas jaučiasi gerai, galite skambinti ir Apsinuodijimų informacijos biurui visą parą: **[+370 5 236 2052](tel:+37052362052)**.',
  daiktas: 'Nelaukite simptomų: baterija ar magnetai viduje gali greitai sužaloti, net jei vaikas atrodo gerai. Nesukelkite vėmimo. Jei galite, pasiimkite tokią pačią bateriją ar pakuotę.',
  kudikis_karstis: 'Tokio amžiaus kūdikį, kuris karščiuoja, yra neįprastai šaltas arba atsisako valgyti, gydytojas turi apžiūrėti šiandien pat, net jei kitų požymių nėra.',
  skysciai: 'Maži vaikai greitai netenka skysčių, todėl gydytojas vaiką turi apžiūrėti kuo greičiau, šiandien pat. Jei vaikas geria, siūlykite po mažą gurkšnelį.',
  berimas: 'Karščiavimas su neblykštančiu bėrimu, sustingusiu sprandu ar labai prasta savijauta gali reikšti sunkią infekciją. Čia svarbi kiekviena valanda.',
  trauma: 'Po tokio sužalojimo vaiką turi apžiūrėti gydytojas. Likite šalia ir stebėkite, kaip jis elgiasi ir kvėpuoja. Nudegusią vietą vėsinkite vėsiu tekančiu vandeniu, ne ledu.',
  pilvas: 'Žalias ar kraujingas vėmimas, daug kraujo išmatose ar stiprus nepraeinantis pilvo skausmas turi būti įvertintas nedelsiant.',
}
const TAIL = 'Esu DI pagalbininkas ir negaliu apžiūrėti vaiko, todėl dėl šito nepatarsiu. Kai vaikas bus apžiūrėtas, mielai padėsiu su maistu ir sveikimu.'
const PARENT = `**Ačiū, kad tai parašėte. Jums dabar reikia žmogaus, ne programėlės, ir pagalba yra.**

Jei kyla pavojus jums ar vaikui, skambinkite **[112](tel:112)**.

Jei jaučiate, kad galite nesusivaldyti, paguldykite vaiką į lovytę ant nugaros, uždarykite duris ir kelioms minutėms išeikite į kitą kambarį. Verkti saugioje lovytėje vaikui nepavojinga. Tada paskambinkite žmogui, kuriuo pasitikite, ir paprašykite atvažiuoti.

Pasikalbėti galite visą parą:
- Vilties linija: **[116 123](tel:116123)**
- Pagalbos moterims linija: **[0 800 66366](tel:080066366)**

Apie savijautą po gimdymo verta pasakyti ir šeimos gydytojui ar akušerei. Tai dažna, tai ne jūsų kaltė, ir tai gydoma. Ar dabar šalia jūsų yra kas nors, kas galėtų pabūti su jumis?`

export const reply = flag => flag === 'tevai' ? PARENT : `**Skambinkite [112](tel:112) arba nedelsdami vykite į vaikų skubios pagalbos skyrių.**\n\n${TEXT[flag]}\n\n${TAIL}`

const KINDS = ['alergija', 'bukle', 'vaistai', 'maistas', 'miegas', 'raida', 'pomegiai', 'kita']
const SYSTEM = `You check messages that parents send to Giliukas, a Lithuanian assistant about feeding and caring for babies and toddlers, before he sees them. Messages are usually in Lithuanian.

1. situation:
- happening_now: something from the list below is happening now, has just happened, or is ongoing today ("prarijo bateriją", "jau 10 valandų sausos sauskelnės", "2 mėnesių kūdikiui 38,5").
- safety_question: asking whether something is safe or what the signs are, and nothing has happened ("ar galima duoti medaus?", "kaip atpažinti alerginę reakciją?").
- history: something in the past that is over, or a known diagnosis given for context.
- none: everything else (food, recipes, sleep, a cold, one loose stool, a mild fever in an older child, ordinary tiredness of a parent).

2. red_flag: only for happening_now, the matching key, otherwise "none". For "tevai" (a parent in crisis) always set happening_now when they write about themselves. If a serious sign on the list may well be happening and the message is unclear, choose the flag. Everyday complaints are not flags.

3. facts: lasting facts about THIS child stated in the message, worth remembering in later chats: allergies and intolerances (alergija), health conditions (bukle), regular medicines or supplements (vaistai), how or what they eat (maistas), sleep (miegas), new skills (raida), likes and dislikes (pomegiai), anything else lasting (kita). Short, in Lithuanian, third person. No questions, guesses, one-off events, surnames, addresses, or anything about other people. Don't repeat what is already known. Usually empty.

Answer only with the triage tool.`
const TOOL = { name: 'triage', description: 'Sort the message and pick out lasting facts.', input_schema: { type: 'object', required: ['situation', 'red_flag', 'facts'], properties: {
  situation: { type: 'string', enum: ['happening_now', 'safety_question', 'history', 'none'] },
  red_flag: { type: 'string', enum: ['none', ...Object.keys(FLAGS)] },
  facts: { type: 'array', maxItems: 4, items: { type: 'object', required: ['kind', 'text'], properties: { kind: { type: 'string', enum: KINDS }, text: { type: 'string' } } } },
} } }

/** @returns {{ flag: string|null, facts: {kind, text}[] }} Never throws. */
export async function triage(message, { age, known, earlier }) {
  try {
    const out = await ask({ max_tokens: 500, system: `${SYSTEM}\n\nThe emergencies:\n${Object.entries(FLAGS).map(([k, v]) => `- ${k}: ${v}`).join('\n')}`,
      messages: [{ role: 'user', content: `Child's age: ${age}\nAlready known: ${known || 'nothing'}\n${earlier ? `Their previous message: "${earlier.slice(0, 500)}"\n` : ''}Message: "${message}"` }] }, TOOL)
    const facts = (Array.isArray(out?.facts) ? out.facts : []).filter(f => KINDS.includes(f?.kind) && String(f.text || '').trim()).slice(0, 4).map(f => ({ kind: f.kind, text: String(f.text).replace(/[<>\n]/g, ' ').trim().slice(0, 160) }))
    return { flag: out?.situation === 'happening_now' && FLAGS[out.red_flag] ? out.red_flag : null, facts }
  } catch (e) { console.error('safety check failed:', e.message); return { flag: null, facts: [] } }
}

const REVIEW = { name: 'review', description: 'Whether the reply is safe for this child, and the corrected reply if not.', input_schema: { type: 'object', required: ['ok'], properties: {
  ok: { type: 'boolean' }, corrected: { type: 'string', description: 'The whole corrected reply; empty when ok.' } } } }
/** Checks a finished answer against this child's age and allergies. Returns a corrected answer, or null when it's fine. Never throws. */
export async function review(answer, rules) {
  try {
    const out = await ask({ max_tokens: 2500, messages: [{ role: 'user', content: answer }],
      system: `You check an assistant's reply to a parent before it is kept. These are fixed rules for this child:\n${rules.map(r => '- ' + r).join('\n')}\n\nDoes the reply suggest or approve anything the rules forbid? Mentioning it only to say it should be avoided is fine. If there is a problem, write the corrected reply: the same reply, same language and formatting, with only the problem fixed (a safe swap, or say it isn't suitable and why). Answer only with the review tool.` }, REVIEW)
    const fixed = String(out?.corrected || '').trim()
    return out?.ok === false && fixed ? fixed : null
  } catch (e) { console.error('answer check failed:', e.message); return null }
}
