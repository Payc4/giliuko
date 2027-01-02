// The quiz: one question per screen. A visitor's answers stay on this device (30 days); they see their tips and the
// offer to buy. After buying or logging in, the same answers are moved into the account with one tap.
// ?vaikas=<id> changes an existing child's answers, &k=<question id,...> only those questions.
(async () => {
  const { $, api, esc } = GM, stage = $('#stage'), params = new URLSearchParams(location.search)
  const guest = document.body.hasAttribute('data-guest')
  const quiz = await import($('link[rel=modulepreload]').href), all = quiz.QUESTIONS
  const moved = guest ? null : await GM.adopt() // bought after doing the quiz: the answers are saved by now
  const me = guest ? { children: [], consent: true, chat: Boolean($('#asks')) } : await api('/api/as')
  const child = me.children.find(c => c.id === params.get('vaikas')), only = child && params.get('k')?.split(',')
  const qs = only ? all.filter(q => only.includes(q.id)) : all
  let answers = child ? structuredClone(child.answers) : {}, at = -1, consent = false
  // a new quiz survives a reload, and the trip to the payment page and back
  const kept = child ? null : GM.draft.load()
  let key = kept?.key || Date.now().toString(36) + Math.random().toString(36).slice(2), agreed = Boolean(kept?.agreed)
  const draft = {
    load: GM.draft.load, clear() { GM.draft.clear(); agreed = false; key = Date.now().toString(36) + Math.random().toString(36).slice(2) },
    save(done = false) { if (!child) GM.draft.save({ answers, at, done, key, agreed }) },
  }

  const NOTE = 'Tai bendri patarimai pagal viešas Pasaulio sveikatos organizacijos ir kitas vaikų sveikatos rekomendacijas. Jie nepakeičia gydytojo.'

  // ── the twig
  const N = qs.length, W = Math.max(300, $('#twig').clientWidth || 680), step = W / (N + 1)
  const y = x => 30 + Math.sin(x / W * Math.PI * 2.2) * 5
  $('#twig').setAttribute('aria-valuemax', N)
  $('#twig').innerHTML = `<svg viewBox="0 0 ${W} 60" aria-hidden="true"><path class="stem" d="M4 ${y(0)} ${Array.from({ length: 35 }, (_, i) => `L${(i + 1) * W / 36} ${y((i + 1) * W / 36).toFixed(1)}`).join(' ')}"/>${qs.map((_, i) => {
    const x = step * (i + 1), up = i % 2 === 0
    return `<g transform="translate(${x.toFixed(1)} ${y(x).toFixed(1)}) rotate(${up ? 24 : 156})"><path class="leaf" d="M0 0C-3 -3 -7 -5 -6 -9C-9 -11 -8 -15 -5 -16C-6 -20 -3 -23 0 -25C3 -23 6 -20 5 -16C8 -15 9 -11 6 -9C7 -5 3 -3 0 0Z"/></g>` }).join('')}</svg>`
  const leaves = [...document.querySelectorAll('.leaf')]
  const grow = () => { leaves.forEach((l, i) => { l.classList.toggle('on', answers[qs[i].id] != null || (i < at && !quiz.applies(qs[i], answers))); l.classList.toggle('now', i === at) }); $('#twig').setAttribute('aria-valuenow', qs.filter(q => answers[q.id] != null).length) }

  const option = (q, x) => { const a = answers[q.id], on = q.type === 'one' ? a === x.v : a?.v?.includes(x.v)
    return `<label class="opt"><input type="${q.type === 'one' ? 'radio' : 'checkbox'}" name="o" value="${x.v}"${on ? ' checked' : ''}><i></i><span>${esc(x.label)}${x.hint ? `<small>${esc(x.hint)}</small>` : ''}</span></label>` }
  const MONTHS = ['sausis', 'vasaris', 'kovas', 'balandis', 'gegužė', 'birželis', 'liepa', 'rugpjūtis', 'rugsėjis', 'spalis', 'lapkritis', 'gruodis']
  function field(q) {
    const a = answers[q.id]
    if (q.type === 'text') return `<label class="field">${esc(q.short)}<input name="t" maxlength="${q.max}" value="${esc(a || '')}" autocomplete="off"></label>`
    if (q.type === 'month') {
      const [yy, mm] = (a || '').split('-'), now = new Date().getFullYear()
      return `<div class="two"><label class="field">Metai<select name="y"><option value="">Pasirinkite</option>${Array.from({ length: 8 }, (_, i) => now - i).map(v => `<option${String(v) === yy ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
        <label class="field">Mėnuo<select name="m"><option value="">Pasirinkite</option>${MONTHS.map((t, i) => { const v = String(i + 1).padStart(2, '0'); return `<option value="${v}"${v === mm ? ' selected' : ''}>${t}</option>` }).join('')}</select></label></div>`
    }
    return `<fieldset class="opts${q.options.length > 6 ? ' opts--two' : ''}" aria-label="${esc(q.title)}">${q.options.map(x => option(q, x)).join('')}</fieldset>${q.other ? `<label class="field">${esc(q.other)}<input name="other" maxlength="200" value="${esc(a?.other || '')}" autocomplete="off"></label>` : ''}`
  }
  function read(q, f) {
    if (q.type === 'text') return f.t.value.trim() || null
    if (q.type === 'month') return f.y.value && f.m.value ? `${f.y.value}-${f.m.value}` : null
    const v = [...f.querySelectorAll('[name=o]:checked')].map(x => x.value)
    if (q.type === 'one') return v[0] || null
    const other = f.other?.value.trim() || ''
    return v.length || other ? { v, ...(other ? { other } : {}) } : null
  }
  // questions that don't fit the age are passed over
  const ok = q => only || quiz.applies(q, answers), step1 = (i, by) => { do i += by; while (qs[i] && !ok(qs[i])); return i }
  const keep = (q, v) => { if (v == null) delete answers[q.id]; else answers[q.id] = v }

  function intro() {
    const saved = draft.load(), fresh = () => { draft.clear(); answers = {}; at = -1; intro() }
    if (saved?.answers && Object.keys(saved.answers).length) answers = saved.answers
    if (saved?.done && guest) return result(fresh)
    grow()
    const ready = saved?.done, who = ready && `${esc(answers.vardas)}, ${esc(quiz.ageText(answers.gimimas))}`
    stage.innerHTML = `<form class="intro"><img src="/img/acornHero.webp" alt="" width="420" height="455"><h1>${ready ? 'Jūsų atsakymai jau čia' : me.children.length ? 'Papasakokite apie dar vieną vaiką' : 'Papasakokite apie savo vaiką'}</h1>
      <p class="help">${ready ? `${who}. Išsaugokite atsakymus savo paskyroje${me.chat ? ', ir Giliukas galės patarti būtent jūsų vaikui' : ''}.` : `${N} trumpų klausimų apie valgymą, miegą, sveikatą ir raidą, apie 3 minutes. ${guest ? 'Pabaigoje gausite patarimų pagal vaiko amžių ir įpročius.' : me.chat ? 'Giliukas prisimins atsakymus ir patars būtent jūsų vaikui.' : 'Gausite pirmuosius patarimus pagal vaiko amžių.'}`}</p>
      ${guest ? '<p class="small">Nemokamai ir be registracijos. Atsakymai lieka tik šiame įrenginyje, kol neturite paskyros.</p>' : ''}
      ${me.consent ? '' : `<div class="consentbox"><label class="check"><input type="checkbox" name="c"> <span>Esu vaiko mama, tėtis ar globėjas ir sutinku, kad mano atsakymai apie vaiką, įskaitant sveikatos duomenis, būtų saugomi mano paskyroje ir naudojami patarimams. Juos apdoroja ir DI paslaugos teikėja „Anthropic“. Sutikimą galiu atšaukti bet kada, ištrindama ar ištrindamas duomenis. <a href="/taisykles#duomenys" target="_blank">Plačiau</a></span></label></div>`}
      <p class="msg" role="alert"></p><button class="btn btn--big" type="submit">${ready ? 'Išsaugoti ir tęsti' : saved?.at > 0 ? 'Tęsti' : 'Pradėti'}</button>${ready ? '<p><button class="link" type="button" data-fresh>Pildyti iš naujo</button></p>' : ''}</form>`
    stage.querySelector('[data-fresh]')?.addEventListener('click', fresh)
    stage.querySelector('form').onsubmit = e => {
      e.preventDefault(); consent = me.consent || e.target.c.checked
      if (!consent) { e.target.querySelector('.msg').textContent = 'Pažymėkite sutikimą, kad galėtume tęsti.'; return }
      if (ready) return finish(e.target)
      show(Math.min(Math.max(saved?.at || 0, 0), N - 1))
    }
  }

  function show(i) {
    at = i; draft.save(); grow()
    const q = qs[i], last = step1(i, 1) >= N, asked = qs.filter(ok)
    stage.innerHTML = `<form novalidate><p class="part">${esc(q.part)}${N > 1 ? `, ${asked.indexOf(q) + 1} iš ${asked.length}` : ''}</p><h1 tabindex="-1">${esc(q.title)}</h1>${q.help ? `<p class="help">${esc(q.help)}</p>` : ''}${field(q)}
      <p class="msg" role="alert"></p><div class="stage__nav">${i || !child ? '<button class="link" type="button" data-back>Atgal</button>' : '<a class="link" href="/paskyra">Atšaukti</a>'}${q.required ? '' : '<button class="link" type="button" data-skip>Praleisti</button>'}<button class="btn" type="submit">${last ? 'Išsaugoti' : 'Toliau'}</button></div></form>`
    const f = stage.querySelector('form'), msg = f.querySelector('.msg'); scrollTo(0, 0)
    if (q.type === 'text') f.t.focus(); else f.querySelector('h1').focus({ preventScroll: true })
    f.addEventListener('change', e => {
      if (e.target.name !== 'o') return
      const boxes = [...f.querySelectorAll('[name=o]')]
      if (q.type === 'many') {
        if (e.target.checked && q.none) for (const b of boxes) if ((e.target.value === q.none) !== (b.value === q.none)) b.checked = false
        if (q.limit && boxes.filter(b => b.checked).length > q.limit) { e.target.checked = false; msg.textContent = `Pasirinkite iki ${q.limit}.` } else msg.textContent = ''
      }
    })
    f.addEventListener('submit', async e => {
      e.preventDefault(); keep(q, read(q, f))
      if (q.required && answers[q.id] == null) { msg.textContent = q.type === 'text' ? 'Įrašykite vardą.' : 'Pasirinkite metus ir mėnesį.'; return }
      if (!last) return show(step1(i, 1))
      finish(f)
    })
    f.querySelector('[data-back]')?.addEventListener('click', () => { keep(q, read(q, f)); i ? show(step1(i, -1)) : intro() })
    f.querySelector('[data-skip]')?.addEventListener('click', () => { keep(q, null); last ? finish(f) : show(step1(i, 1)) })
  }

  // a visitor's result is worked out right here in the browser
  function result(fresh) {
    at = -1; draft.save(true); grow(); scrollTo(0, 0)
    const list = quiz.tips(answers, true)
    stage.innerHTML = `<h1 tabindex="-1">Ačiū! Štai nuo ko verta pradėti</h1><p class="help">${esc(answers.vardas)}, ${esc(quiz.ageText(answers.gimimas))}.</p>
      ${list.length ? `<ul class="tips">${GM.tips({ tips: list }, false)}</ul>` : '<p>Iš atsakymų matome, kad einate gera kryptimi.</p>'}
      <p class="small">${NOTE}</p>
      <div class="stage__nav"><button class="link" type="button" data-fresh>Pildyti iš naujo</button><a class="btn" href="#offer">Atrakinti knygelę</a></div>`
    stage.querySelector('[data-fresh]').onclick = () => { $('#offer').hidden = true; fresh() }
    const asks = quiz.starters(answers).slice(0, 3)
    if ($('#asks')) $('#asks').innerHTML = asks.map(a => `<li>${esc(a)}</li>`).join('')
    $('#offer').hidden = false
    // the text by the button says so: buying from here also saves the answers in the new account
    $('#buyBtn').addEventListener('click', () => { if ($('#consent').checked) { agreed = true; draft.save(true) } })
    stage.querySelector('h1').focus({ preventScroll: true })
  }

  async function finish(f) {
    if (guest) {
      const r = quiz.checkAnswers(answers)
      if (r.error) { show(qs.findIndex(q => q.id === r.id)); stage.querySelector('.msg').textContent = r.error; return }
      answers = r.answers; return result(() => { draft.clear(); answers = {}; at = -1; intro() })
    }
    const b = f.querySelector('[type=submit]'), msg = f.querySelector('.msg'); b.disabled = true; grow()
    try {
      // every asked question is sent, so a skipped one clears its old answer
      const { child: c } = await api('/api/vaikas', { id: child?.id, key: child ? undefined : key, consent, answers: Object.fromEntries(qs.map(q => [q.id, answers[q.id] ?? null])) })
      draft.clear()
      if (only) { location.href = '/paskyra#' + c.id; return }
      done(c)
    } catch (e) {
      const i = qs.findIndex(q => q.id === e.id)
      if (i >= 0 && i !== at) { show(i); stage.querySelector('.msg').textContent = e.message } else { msg.textContent = e.message; b.disabled = false }
    }
  }

  function done(c) {
    at = -1; grow(); scrollTo(0, 0)
    stage.innerHTML = `<h1 tabindex="-1">Ačiū! Štai nuo ko verta pradėti</h1><p class="help">${esc(c.name)}, ${esc(c.age)}.${me.chat ? ' Giliukas jau viską perskaitė.' : ''}</p>
      ${c.tips.length ? `<ul class="tips">${GM.tips(c, me.chat)}</ul>` : '<p>Iš atsakymų matome, kad einate gera kryptimi.</p>'}
      <p class="small">${NOTE}</p>
      <div class="stage__nav"><a class="link" href="/paskyra">Į paskyrą</a>${me.chat ? `<a class="btn" href="/pokalbis?vaikas=${c.id}">Kalbėtis su Giliuku</a>` : ''}</div>`
    stage.querySelector('h1').focus({ preventScroll: true })
  }

  if (params.has('vaikas') && !child) { location.replace('/paskyra'); return }
  if (moved && !child) { answers = moved.answers; return done(moved) }
  // arriving from the landing page with the first answer already tapped
  const first = params.get('t'), goal = all.find(q => q.id === 'tikslas')
  if (!child && goal.options.some(x => x.v === first) && !draft.load()) { answers.tikslas = { v: [first] }; history.replaceState(null, '', '/klausimynas'); if (guest) return show(0) }
  child ? show(0) : intro()
})().catch(e => { document.querySelector('#stage').innerHTML = `<p class="msg">${GM.esc(e.message)}</p>` })
