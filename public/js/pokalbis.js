// The chat with Giliukas: one conversation per child, answers arrive word by word.
(async () => {
  const { $, api, esc, md } = GM, log = $('#log'), input = $('#text'), send = $('#send'), params = new URLSearchParams(location.search)
  const moved = await GM.adopt(), me = await api('/api/as')
  let child = me.children.find(c => c.id === (params.get('vaikas') || moved?.id)) || me.children[0], working = false
  if (!child) { location.replace('/klausimynas'); return }
  const showLeft = n => { $('#left').textContent = n <= 10 ? ` Šiandien liko žinučių: ${n}.` : '' }

  const atEnd = () => log.scrollHeight - log.scrollTop - log.clientHeight < 90, toEnd = () => { log.scrollTop = log.scrollHeight }
  function say(who, text, flag) {
    const d = document.createElement('div'); d.className = `say say--${who}${flag ? ' say--sos' : ''}`
    if (who === 'me') d.textContent = text; else d.innerHTML = md(text)
    log.append(d); return d
  }
  const note = (cls, text) => { const p = document.createElement('p'); p.className = cls; p.textContent = text; log.append(p); return p }
  function starters() {
    const asks = [...new Set([...child.tips.map(t => t.ask), 'Ką šiandien pagaminti vakarienei?', 'Koks dienos meniu tiktų šiam amžiui?'])].slice(0, 4)
    const d = document.createElement('div'); d.className = 'asks'
    d.innerHTML = asks.map(a => `<button type="button">${esc(a)}</button>`).join('')
    d.onclick = e => { if (e.target.tagName === 'BUTTON') ask(e.target.textContent) }
    log.append(d)
  }
  async function open() {
    $('#about').textContent = `${child.name}, ${child.age}`
    log.innerHTML = ''
    const { turns } = await api('/api/pokalbis?vaikas=' + child.id)
    say('gil', `Labas! Aš Giliukas, „Giliuko meniu“ DI pagalbininkas. Perskaičiau, ką papasakojote klausimyne: **${child.name}, ${child.age}**. Klauskite apie maistą, miegą, savijautą ar kasdienybę su vaiku.`)
    for (const t of turns) say(t.role === 'user' ? 'me' : 'gil', t.text, t.flag)
    if (!turns.length) starters()
    $('#clear').hidden = !turns.length
    toEnd()
  }

  async function ask(text) {
    text = text.trim(); if (!text || working) return
    working = true; send.disabled = true; log.querySelector('.asks')?.remove(); log.querySelectorAll('.fail').forEach(x => x.remove())
    const mine = say('me', text), box = say('gil', ''); box.innerHTML = '<span class="dots" role="img" aria-label="Giliukas rašo"><b></b><b></b><b></b></span>'
    input.value = ''; size(); toEnd()
    let got = '', failed = ''
    try {
      const res = await fetch('/api/pokalbis', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: child.id, text }) })
      if (res.status === 401) { location.href = '/prisijungti?toliau=pokalbis'; return }
      if (!res.ok || !/event-stream/.test(res.headers.get('content-type'))) throw new Error((await res.json().catch(() => ({}))).error || '')
      const reader = res.body.getReader(), dec = new TextDecoder(); let buf = '', finished = false
      for (;;) {
        const { done, value } = await reader.read(); if (done) break
        buf += dec.decode(value, { stream: true }); let i
        while ((i = buf.indexOf('\n\n')) !== -1) {
          const block = buf.slice(0, i); buf = buf.slice(i + 2)
          const ev = /^event: (\w+)/m.exec(block)?.[1], data = JSON.parse(/^data: (.*)$/m.exec(block)?.[1] || '{}'), stick = atEnd()
          if (ev === 'delta' || ev === 'replace') { got = ev === 'delta' ? got + data.text : data.text; box.innerHTML = md(got) }
          else if (ev === 'done') { finished = true; showLeft(data.left); if (data.remembered?.length) note('saved', 'Giliukas įsiminė: ' + data.remembered.join('; ')); $('#clear').hidden = false }
          else if (ev === 'error') failed = data.message
          if (stick) toEnd()
        }
      }
      if (/^\*\*Skambinkite \[112\]/.test(got)) box.classList.add('say--sos')
      if (!finished && !failed) failed = 'Ryšys nutrūko. Atnaujinkite puslapį, atsakymas gali būti jau išsaugotas.'
    } catch (e) { failed = e.message && !/fetch|network|load failed/i.test(e.message) ? e.message : 'Nėra ryšio. Patikrinkite internetą ir pabandykite dar kartą.' }
    if (failed) { box.remove(); mine.remove(); note('fail', failed); if (!input.value) { input.value = text; size() } toEnd() }
    working = false; send.disabled = false
    if (matchMedia('(pointer: fine)').matches) input.focus()
  }

  const size = () => { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight + 3, 160) + 'px' }
  input.addEventListener('input', size)
  input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(pointer: fine)').matches) { e.preventDefault(); ask(input.value) } })
  $('#form').addEventListener('submit', e => { e.preventDefault(); ask(input.value) })
  // one chat per child; a new child starts with the quiz, so Giliukas knows who he is talking about
  const kids = $('#kids')
  const tabs = () => { kids.innerHTML = me.children.map(c => `<button type="button" data-id="${c.id}"${c === child ? ' aria-current="true"' : ''}>${esc(c.name)}</button>`).join('') + (me.children.length < me.maxChildren ? '<a href="/klausimynas">+ Naujas vaikas</a>' : '') }
  kids.onclick = e => {
    const c = me.children.find(c => c.id === e.target.dataset.id)
    if (!c || c === child || working) return
    child = c; history.replaceState(null, '', '/pokalbis?vaikas=' + c.id); tabs(); open()
  }
  tabs(); kids.querySelector('[aria-current]').scrollIntoView({ block: 'nearest', inline: 'center' })
  const clear = $('#clear')
  clear.onclick = async () => {
    if (working) return
    if (!clear.dataset.sure) { clear.dataset.sure = 1; clear.textContent = 'Tikrai išvalyti?'; setTimeout(() => { delete clear.dataset.sure; clear.textContent = 'Išvalyti' }, 4000); return }
    await api('/api/pokalbis/isvalyti', { id: child.id }); open()
  }
  showLeft(me.left)
  await open()
  if (!me.chat) { note('fail', 'Giliukas dar ruošiasi ir netrukus atsakys. Užsukite vėliau.'); send.disabled = true }
  // arriving from a tip: its question is ready in the box, the parent sends it
  const q = params.get('k'); if (q) { input.value = q.slice(0, 300); size(); input.focus(); history.replaceState(null, '', '/pokalbis?vaikas=' + child.id) }
})().catch(e => { document.querySelector('#log').innerHTML = `<p class="fail">${GM.esc(e.message)}</p>` })
