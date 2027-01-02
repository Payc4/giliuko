// The 20-question quiz about the child, used by the page and the server. The server checks answers against it,
// and describe() turns the answers into the profile Giliukas sees in every chat.
import { stageOf } from './ages.js'
const o = (v, label, hint) => ({ v, label, ...(hint ? { hint } : {}) })
export const QUESTIONS = [
  { id: 'vardas', part: 'Pažintis', title: 'Kuo vardu jūsų vaikas?', help: 'Užtenka vardo arba mažybinio vardo. Pavardės nereikia.', type: 'text', max: 30, required: true, short: 'Vardas' },
  { id: 'gimimas', part: 'Pažintis', title: 'Kada gimė vaikas?', help: 'Pagal amžių parinksime tinkamus patarimus. Dienos nereikia, užtenka mėnesio.', type: 'month', required: true, short: 'Gimimo mėnuo' },
  { id: 'laikas', part: 'Pažintis', title: 'Ar vaikas gimė laiku?', type: 'one', short: 'Gimė', options: [o('laiku', 'Taip, laiku'), o('anksciau', 'Anksčiau laiko', 'iki 37 nėštumo savaitės')] },
  { id: 'pienas', part: 'Maistas', title: 'Kokį pieną vaikas geria dabar?', help: 'Pažymėkite viską, kas tinka.', type: 'many', none: 'negeria', short: 'Pienas', options: [o('mamos', 'Mamos pieną'), o('misinuka', 'Pieno mišinį'), o('gyvulini', 'Karvės ar kitą gyvulinį pieną'), o('augalini', 'Augalinį gėrimą'), o('negeria', 'Pieno negeria')] },
  { id: 'maistas', min: 4, part: 'Maistas', title: 'Kaip sekasi su kietu maistu?', type: 'one', short: 'Kietas maistas', options: [o('nepradejom', 'Dar nepradėjome'), o('ragauja', 'Tik pradedame ragauti'), o('tyres', 'Valgo tyreles ar trintą maistą'), o('gabaliukai', 'Valgo minkštus gabaliukus'), o('seima', 'Valgo tą patį, ką ir šeima')] },
  { id: 'apetitas', part: 'Maistas', title: 'Kaip vaikas valgo?', type: 'one', short: 'Apetitas', options: [o('noriai', 'Noriai ir įvairiai'), o('kaip_kada', 'Kaip kada, priklauso nuo dienos'), o('isrankus', 'Išrankiai, tik kelis mėgstamus produktus'), o('mazai', 'Labai mažai, mums dėl to neramu'), o('dar', 'Dar per anksti pasakyti')] },
  { id: 'produktai', min: 5, part: 'Maistas', title: 'Ką vaikas valgo bent kartą per savaitę?', help: 'Pažymėkite viską, kas tinka.', type: 'many', none: 'nieko', short: 'Valgo kas savaitę', options: [o('darzoves', 'Daržoves'), o('vaisius', 'Vaisius ir uogas'), o('mesa', 'Mėsą'), o('zuvi', 'Žuvį'), o('kiausinius', 'Kiaušinius'), o('ankstinius', 'Lęšius, pupeles, žirnius'), o('kruopas', 'Kruopas, duoną, makaronus'), o('pieno', 'Jogurtą, varškę, sūrį'), o('riesutus', 'Riešutų sviestą ar maltus riešutus'), o('nieko', 'Kol kas nieko iš šių')] },
  { id: 'alergijos', part: 'Sveikata', title: 'Ar vaikas turi maisto alergijų arba ko nors netoleruoja?', help: 'Giliukas šių produktų nesiūlys. Jei sąraše nėra, įrašykite žemiau.', type: 'many', none: 'nera', other: 'Kita alergija ar netoleravimas', short: 'Alergijos', options: [o('nera', 'Nežinome nė vienos'), o('pienas', 'Karvės pienas'), o('kiausiniai', 'Kiaušiniai'), o('riesutai', 'Žemės ar kiti riešutai'), o('kvieciai', 'Kviečiai ar glitimas'), o('zuvis', 'Žuvis ar jūros gėrybės'), o('soja', 'Soja'), o('sezamas', 'Sezamas')] },
  { id: 'bukles', part: 'Sveikata', title: 'Ar yra sveikatos ypatumų, apie kuriuos verta žinoti?', help: 'Pažymėkite tai, ką sakė gydytojas arba ką pastebite patys.', type: 'many', none: 'ne', other: 'Kas dar?', short: 'Sveikata', options: [o('ne', 'Ne, viskas gerai'), o('egzema', 'Egzema ar labai sausa oda'), o('svokstimas', 'Astma ar dažnas švokštimas'), o('refliuksas', 'Refliuksas ar dažnas atpylimas'), o('gelezis', 'Mažakraujystė ar geležies trūkumas'), o('letine', 'Kita ilgai gydoma liga')] },
  { id: 'vaistai', part: 'Sveikata', title: 'Ką vaikas vartoja reguliariai?', help: 'Pažymėkite viską, kas tinka.', type: 'many', none: 'nieko', other: 'Vaistų ar papildų pavadinimai', short: 'Vartoja', options: [o('nieko', 'Nieko'), o('vitd', 'Vitaminą D'), o('gelezis', 'Geležį'), o('papildai', 'Kitus vitaminus ar papildus'), o('vaistai', 'Gydytojo paskirtus vaistus')] },
  { id: 'miegas', part: 'Miegas', title: 'Kiek vaikas miega per parą?', help: 'Kartu su pogulio miegu.', type: 'one', short: 'Miegas per parą', options: [o('iki10', 'Mažiau nei 10 valandų'), o('10_12', 'Nuo 10 iki 12 valandų'), o('12_14', 'Nuo 12 iki 14 valandų'), o('virs14', 'Daugiau nei 14 valandų'), o('nezinau', 'Nežinau tiksliai')] },
  { id: 'naktis', part: 'Miegas', title: 'Kaip paprastai praeina naktis?', type: 'one', short: 'Naktys', options: [o('miega', 'Miega visą naktį'), o('1_2', 'Prabunda vieną ar du kartus'), o('daznai', 'Prabunda dažnai'), o('uzmigti', 'Sunkiausia užmigdyti'), o('kinta', 'Kiekviena naktis kitokia')] },
  { id: 'pilvukas', part: 'Savijauta', title: 'Kaip sekasi su pilvuku ir tuštinimusi?', type: 'one', short: 'Pilvukas', options: [o('gerai', 'Viskas įprasta'), o('kieta', 'Dažnai kieta, vaikas stanginasi'), o('skysta', 'Dažnai skysta'), o('dujos', 'Dažnai pučia pilvuką'), o('kinta', 'Keičiasi nuo maisto')] },
  { id: 'judejimas', part: 'Raida', title: 'Ką vaikas jau moka?', help: 'Pažymėkite viską, ką jau matėte.', type: 'many', none: 'nieko', short: 'Judėjimas', options: [o('galva', 'Tvirtai laiko galvą'), o('vartosi', 'Vartosi'), o('sedi', 'Sėdi be pagalbos'), o('ropoja', 'Ropoja'), o('laikydamasis', 'Eina laikydamasis'), o('vaiksto', 'Vaikšto pats'), o('begioja', 'Bėgioja ir laipioja'), o('nieko', 'Kol kas nieko iš šių')] },
  { id: 'kalba', part: 'Raida', title: 'Kaip vaikas bendrauja?', help: 'Pažymėkite viską, kas tinka.', type: 'many', none: 'nieko', short: 'Kalba', options: [o('guguoja', 'Guguoja ir čiauška'), o('vardas', 'Atsisuka išgirdęs savo vardą'), o('rodo', 'Rodo pirštu, moja'), o('zodziai', 'Sako pirmuosius žodžius'), o('du_zodziai', 'Jungia du žodžius'), o('sakiniai', 'Kalba sakiniais'), o('nieko', 'Kol kas nieko iš šių')] },
  { id: 'laukas', part: 'Diena', title: 'Kiek laiko per dieną vaikas aktyviai juda ar žaidžia?', help: 'Kūdikiams tinka ir laikas ant pilvuko.', type: 'one', short: 'Judrus laikas', options: [o('iki30', 'Iki 30 minučių'), o('iki1', 'Nuo 30 minučių iki valandos'), o('iki3', 'Nuo 1 iki 3 valandų'), o('virs3', 'Daugiau nei 3 valandas')] },
  { id: 'ekranai', part: 'Diena', title: 'Kiek laiko per dieną vaikas žiūri į ekraną?', help: 'Telefonas, planšetė ar televizorius. Mes nevertiname, tik norime suprasti.', type: 'one', short: 'Ekranai', options: [o('visai', 'Visai nežiūri'), o('iki30', 'Iki 30 minučių'), o('iki1', 'Nuo 30 minučių iki valandos'), o('virs1', 'Daugiau nei valandą')] },
  { id: 'dantukai', min: 4, part: 'Diena', title: 'Kaip prižiūrite dantukus?', type: 'one', short: 'Dantukai', options: [o('nera', 'Dantukų dar nėra'), o('du', 'Valome du kartus per dieną'), o('viena', 'Valome kartą per dieną'), o('sunku', 'Bandome, bet vaikas priešinasi'), o('nevalom', 'Dar nevalome')] },
  { id: 'gydytojas', part: 'Sveikata', title: 'Kaip sekasi su profilaktiniais patikrinimais ir skiepais?', type: 'one', short: 'Patikros ir skiepai', options: [o('pagal_plana', 'Viskas pagal planą'), o('veluojam', 'Šiek tiek vėluojame'), o('klausimai', 'Turime klausimų'), o('nesakysiu', 'Nenoriu atsakyti')] },
  { id: 'tikslas', part: 'Jums', title: 'Kas jums dabar rūpi labiausiai?', help: 'Pasirinkite iki trijų. Nuo to Giliukas ir pradės.', type: 'many', limit: 3, other: 'Ar yra dar kas nors, ką Giliukas turėtų žinoti?', short: 'Jums rūpi', options: [o('primaitinimas', 'Primaitinimas'), o('isrankumas', 'Išrankumas maistui'), o('receptai', 'Greiti ir maistingi receptai'), o('miegas', 'Miegas'), o('pilvukas', 'Pilvukas ir virškinimas'), o('ligos', 'Peršalimai ir atsparumas'), o('raida', 'Raida'), o('emocijos', 'Emocijos ir pykčio priepuoliai'), o('tevai', 'Mano pačios ar paties savijauta')] },
]
export const TOTAL = QUESTIONS.length
const byId = Object.fromEntries(QUESTIONS.map(q => [q.id, q]))
const clean = (s, max) => String(s ?? '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)

const MAX_AGE_YEARS = 7
export function ageMonths(gimimas, now = new Date()) {
  const [y, m] = String(gimimas || '').split('-').map(Number)
  return y ? (now.getFullYear() - y) * 12 + now.getMonth() + 1 - m : null
}
const plural = (n, one, few, many) => (n % 100 >= 11 && n % 100 <= 19) || n % 10 === 0 ? many : n % 10 === 1 ? one : few
export function ageText(gimimas, now) {
  const m = ageMonths(gimimas, now)
  if (m == null) return ''
  if (m < 1) return 'naujagimis'
  const y = Math.floor(m / 12), r = m % 12, mm = `${r} ${plural(r, 'mėnuo', 'mėnesiai', 'mėnesių')}`
  return y < 1 ? mm : `${y} ${plural(y, 'metai', 'metai', 'metų')}${r ? ` ir ${mm}` : ''}`
}

/** Keeps only known answers. Returns { answers } or { error, id }. `partial`: only the given questions are checked. */
export function checkAnswers(input, { partial = false } = {}) {
  const answers = {}
  if (!input || typeof input !== 'object') input = {}
  for (const q of QUESTIONS) {
    const raw = input[q.id]
    if (raw === undefined && partial) continue
    if (q.type === 'text') { const v = clean(raw, q.max); if (v) answers[q.id] = v }
    else if (q.type === 'month') {
      const v = String(raw || ''), m = /^20\d\d-(0[1-9]|1[0-2])$/.test(v) ? ageMonths(v) : null
      if (m != null && m >= 0 && m <= MAX_AGE_YEARS * 12) answers[q.id] = v
      else if (v) return { id: q.id, error: m != null && m > 0 ? `Giliukas skirtas vaikams iki ${MAX_AGE_YEARS} metų.` : 'Patikrinkite gimimo mėnesį.' }
    } else if (q.type === 'one') { if (q.options.some(x => x.v === raw)) answers[q.id] = raw }
    else {
      const pick = Array.isArray(raw?.v) ? q.options.map(x => x.v).filter(v => raw.v.includes(v)) : []
      const other = q.other ? clean(raw?.other, 200) : ''
      // "nothing" and real answers can't both be true: the real ones win
      const v = (q.none && (pick.length > 1 || other) ? pick.filter(x => x !== q.none) : pick).slice(0, q.limit || 99)
      if (v.length || other) answers[q.id] = { v, ...(other ? { other } : {}) }
    }
    if (q.required && !answers[q.id]) return { id: q.id, error: q.type === 'text' ? 'Įrašykite vardą.' : 'Pasirinkite metus ir mėnesį.' }
  }
  return { answers }
}

/** One answer in words, for the account page and the chat. */
export function answerText(id, a) {
  const q = byId[id]
  if (a == null || !q) return ''
  if (q.type === 'month') return `${a} (${ageText(a)})`
  if (q.type === 'text') return a
  if (q.type === 'one') return q.options.find(x => x.v === a)?.label || ''
  return [...a.v.map(v => q.options.find(x => x.v === v)?.label), a.other].filter(Boolean).join(', ')
}
/** Some questions make no sense for a tiny baby (what do they eat in a week, how do you brush teeth): `min` is the age in months. */
export const applies = (q, answers) => !q.min || ageMonths(answers.gimimas) == null || ageMonths(answers.gimimas) >= q.min
/** Four questions to start the chat with: what fits the age, and what the answers point to. */
export function starters(answers) {
  const m = ageMonths(answers.gimimas), age = stageOf(m).asks, own = tips(answers).map(t => t.ask)
  return [...new Set(m < 7 ? [...age.slice(0, 3), ...own, ...age] : [...own.slice(0, 2), ...age])].slice(0, 4)
}
export const summary = answers => QUESTIONS.filter(q => applies(q, answers) || answers[q.id] != null).map(q => ({ id: q.id, short: q.short, text: answerText(q.id, answers[q.id]) }))

/** The profile as Giliukas reads it. */
export const describe = child => QUESTIONS.filter(q => child.answers[q.id] != null).map(q => `- ${q.title} ${answerText(q.id, child.answers[q.id])}`).join('\n')

// First things worth knowing, straight from the answers. General public guidance (WHO sleep/activity and complementary
// feeding guidelines, CDC milestones); fixed texts, not written by the AI. Each opens the chat with a ready question.
/** visitor: no account yet, so nothing has been remembered for them. */
export function tips(answers, visitor = false) {
  const m = ageMonths(answers.gimimas), a = answers, has = (id, v) => a[id]?.v?.includes(v), out = []
  const add = (title, text, ask) => out.push({ title, text, ask })
  if (a.alergijos && (a.alergijos.v.some(v => v !== 'nera') || a.alergijos.other)) add(visitor ? 'Alergijos virtuvėje' : 'Alergijos įsimintos', visitor ? `Pažymėjote: ${answerText('alergijos', { v: a.alergijos.v.filter(v => v !== 'nera'), other: a.alergijos.other }).toLowerCase()}. Šių produktų gali būti ir ten, kur nesitikite, tad visada perskaitykite sudėtį etiketėje.` : `Giliukas nesiūlys receptų su šiais produktais: ${answerText('alergijos', { v: a.alergijos.v.filter(v => v !== 'nera'), other: a.alergijos.other }).toLowerCase()}. Vis tiek visada patikrinkite etiketę.`, m < 7 ? 'Kaip ruoštis pirmiesiems kąsniams, jei yra alergija?' : 'Kuriuos knygelės receptus galime gaminti su mūsų alergijomis?')
  // children born early reach these steps later, so they get no such hint
  if (a.laikas !== 'anksciau' && ((m > 18 && a.judejimas && !has('judejimas', 'vaiksto') && !has('judejimas', 'begioja')) || (m > 24 && a.kalba && !has('kalba', 'du_zodziai') && !has('kalba', 'sakiniai'))))
    add('Verta paminėti gydytojui', 'Vaikai vystosi skirtingu tempu. Kitą kartą lankydamiesi pas šeimos gydytoją papasakokite, ką vaikas jau moka ir ko dar ne, kad nieko nepraleistumėte.', 'Kokiais žaidimais skatinti raidą šiame amžiuje?')
  // only the month is known, so "4" may still be a three-month-old
  if (m <= 4 && a.maistas && a.maistas !== 'nepradejom') add('Kietas maistas', 'Kietas maistas pradedamas ne anksčiau kaip 4 mėnesių, dažniausiai tarp 4 ir 6 mėnesių. Jei pradėjote anksčiau, aptarkite tai su šeimos gydytoju.', 'Kaip suprasti, kad kūdikis pasiruošęs kietam maistui?')
  else if (m >= 4 && m < 7 && a.maistas === 'nepradejom') add('Artėja pirmieji kąsniai', 'Kietas maistas dažniausiai pradedamas tarp 4 ir 6 mėnesių, kai kūdikis tvirtai laiko galvą, sėdi prilaikomas ir domisi maistu. Pradėkite nuo produktų, turinčių geležies.', 'Nuo ko pradėti primaitinimą?')
  else if (m >= 8 && a.maistas === 'nepradejom') add('Kietas maistas', 'Šiame amžiuje vien pieno paprastai nebeužtenka. Pasitarkite su šeimos gydytoju, kaip pradėti.', 'Kaip pradėti primaitinimą, jei vėluojame?')
  if (m < 4) {
    add('Budrumo laikas trumpas', 'Pirmą mėnesį kūdikis paprastai budi nuo 30 minučių iki valandos, vėliau nuo 1 iki 2 valandų. Pamatę žiovulį ar nusuktą žvilgsnį, ruoškitės miegui.', 'Ką veikti, kol kūdikis budi?')
    if (!a.maistas || a.maistas === 'nepradejom') add('Kol kas užtenka pieno', 'Tokiam mažam kūdikiui reikia tik mamos pieno arba mišinio. Vandens, arbatos ar košelių dar nereikia, o medus netinka iki 1 metų.', 'Kaip suprasti, kad kūdikis pavalgė?')
  }
  if (m >= 6 && m <= 12) add('Iki pirmojo gimtadienio be medaus', 'Medus kūdikiams iki 1 metų netinka net kepiniuose, nes gali sukelti kūdikių botulizmą. Druskos ir cukraus taip pat geriau nedėti.', 'Kuo pagardinti maistą kūdikiui be druskos ir cukraus?')
  if (m >= 7 && a.produktai && !has('produktai', 'mesa') && !has('produktai', 'ankstinius')) add('Geležis lėkštėje', 'Mėsa, lęšiai ir pupelės yra geri geležies šaltiniai, o jos mažyliams dažnai pritrūksta.', 'Kaip į meniu įtraukti daugiau geležies?')
  const enough = m < 4 ? ['virs14'] : m < 12 ? ['12_14', 'virs14'] : m < 36 ? ['10_12', '12_14', 'virs14'] : ['10_12', '12_14']
  if (m < 60 && a.miegas && a.miegas !== 'nezinau' && !enough.includes(a.miegas)) add('Miego kiekis', `Šio amžiaus vaikams paprastai rekomenduojama ${m < 4 ? 'nuo 14 iki 17' : m < 12 ? 'nuo 12 iki 16' : m < 36 ? 'nuo 11 iki 14' : 'nuo 10 iki 13'} valandų miego per parą. Vaikai skiriasi, tad svarbiausia, kaip vaikas jaučiasi dieną.`, 'Kaip padėti vaikui daugiau ir ramiau miegoti?')
  else if (m < 4 && ['daznai', 'uzmigti'].includes(a.naktis)) add('Naktys su mažyliu', 'Tokio amžiaus kūdikiai naktį prabunda valgyti, tai įprasta. Naktį palikite prieblandą ir kalbėkite tyliai, o dieną būkite šviesoje.', 'Kaip lengviau išbūti naktis su mažu kūdikiu?')
  else if (['daznai', 'uzmigti'].includes(a.naktis)) add('Ramesnės naktys', 'Vienodas vakaro ritualas ir panašus guldymo laikas daugeliui vaikų padeda nurimti.', 'Padėkite sudaryti ramų vakaro ritualą.')
  if (a.apetitas === 'mazai' && m < 6) add('Neramu dėl valgymo', 'Jei kūdikis atsisako valgyti, yra vangus arba sauskelnės ilgai sausos, gydytojui skambinkite tą pačią dieną. Jei tiesiog abejojate, ar pieno užtenka, pasitarkite su šeimos gydytoju ar akušere.', 'Kaip suprasti, ar kūdikiui užtenka pieno?')
  else if (a.apetitas === 'mazai') add('Neramu dėl valgymo', 'Jei vaikas nustojo augti, krenta jo svoris arba jis atsisako gerti, kreipkitės į šeimos gydytoją. Kitais atvejais padeda ramybė prie stalo ir maži pasirinkimai.', 'Vaikas valgo labai mažai. Ką galime daryti?')
  else if (m >= 9 && a.apetitas === 'isrankus') add('Išrankus valgytojas', 'Naują produktą vaikui gali tekti pasiūlyti 10 ar daugiau kartų. Mažas kąsnelis šalia mėgstamo maisto tinka labiau nei spaudimas.', 'Kaip be spaudimo pasiūlyti naujų produktų?')
  if (a.pilvukas === 'kieta' && m < 7) add('Kietas tuštinimasis', 'Tokiam mažam kūdikiui vandens, sulčių ar vaistų be gydytojo patarimo geriau neduoti. Paskambinkite šeimos gydytojui.', 'Apie ką paklausti gydytojo, jei kūdikio tuštinimasis kietas?')
  else if (a.pilvukas === 'kieta') add('Kietas tuštinimasis', 'Dažnai padeda vanduo, skaidulos ir judėjimas. Jei vaikui skauda, matote kraujo ar tai tęsiasi, kreipkitės į gydytoją.', 'Koks maistas padeda, kai tuštinimasis kietas?')
  if (m < 24 && ['iki30', 'iki1', 'virs1'].includes(a.ekranai)) add('Ekranai iki 2 metų', 'Pasaulio sveikatos organizacija vaikams iki 2 metų ekranų nerekomenduoja. Maži žingsniai irgi tinka.', m < 7 ? 'Kuo užimti kūdikį be ekrano?' : 'Kuo užimti vaiką be ekrano, kol gaminu?')
  else if (a.ekranai === 'virs1') add('Ekranų laikas', 'Vaikams nuo 2 iki 4 metų siūloma ne daugiau kaip valanda per dieną, o dar geriau mažiau.', 'Kaip be ašarų sutrumpinti ekranų laiką?')
  if (m >= 4 && ['nevalom', 'sunku', 'viena'].includes(a.dantukai)) add('Dantukai nuo pirmojo', 'Dantukus verta valyti du kartus per dieną nuo pat pirmojo. Iki 3 metų pastos su fluoru pakanka ryžio grūdelio dydžio.', 'Kaip išvalyti dantukus, kai vaikas priešinasi?')
  return out.slice(0, 4)
}
