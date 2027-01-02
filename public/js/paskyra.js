// Account page: children and their answers, what Giliukas remembers, the book, password, data.
(async () => {
  const { $, api, esc, form } = GM, root = $('#acc')
  await GM.adopt()
  const me = await api('/api/as')
  const OLD = 45 * 864e5 // small children change fast: after about six weeks we suggest a quick update
  const kid = c => `<section class="panel kid" id="${c.id}">
    <div class="kid__top"><div><h2>${esc(c.name)}</h2><p>${esc(c.age)}</p></div>${me.chat ? `<a class="btn" href="/pokalbis?vaikas=${c.id}">Kalbėtis su Giliuku</a>` : ''}<a class="btn btn--line" href="/veiklos?vaikas=${c.id}">Ką veikti kartu</a></div>
    ${Date.now() - Date.parse(c.updated) > OLD ? `<div class="notice" style="margin:18px 0 0"><p>Nuo paskutinio atnaujinimo praėjo daugiau nei mėnuo. Ar kas nors pasikeitė?</p><a class="btn btn--sm btn--line" href="/klausimynas?vaikas=${c.id}&amp;k=pienas,maistas,miegas,naktis,judejimas,kalba,tikslas">Atnaujinti (7 klausimai)</a></div>` : ''}
    ${c.tips.length ? `<details open><summary>Patarimai pagal atsakymus</summary><ul class="tips" style="margin:10px 0 4px">${GM.tips(c, me.chat)}</ul></details>` : ''}
    <details><summary>Klausimyno atsakymai</summary><dl class="answers">${c.summary.map(s => `<div><dt>${esc(s.short)}</dt><dd>${esc(s.text) || '<span class="small">neatsakyta</span>'}</dd><a href="/klausimynas?vaikas=${c.id}&amp;k=${s.id}" aria-label="Keisti: ${esc(s.short)}">Keisti</a></div>`).join('')}</dl></details>
    ${c.facts.length ? `<details><summary>Ką Giliukas įsiminė iš pokalbių (${c.facts.length})</summary><ul class="facts">${c.facts.map((f, i) => `<li><span>${esc(f.text)}</span><button class="link" type="button" data-fact="${i}" data-id="${c.id}">Pamiršti</button></li>`).join('')}</ul></details>` : ''}
    <details><summary>Ištrinti šį profilį</summary><p class="small">Bus ištrinti atsakymai, pokalbis ir viskas, ką Giliukas įsiminė. Atkurti nepavyks.</p><button class="btn btn--sm btn--danger" type="button" data-del="${c.id}">Ištrinti profilį</button></details>
  </section>`

  root.innerHTML = `<h1>${me.name ? 'Sveiki, ' + esc(me.name.split(' ')[0]) : 'Mano paskyra'}</h1>
    ${me.generated ? '<div class="notice"><p>Dabar naudojate mūsų atsiųstą slaptažodį. Susikurkite savo, kurį lengviau prisiminsite.</p><a class="btn btn--sm btn--line" href="#slaptazodis">Keisti slaptažodį</a></div>' : ''}
    ${me.children.length ? me.children.map(kid).join('') + (me.children.length < me.maxChildren ? '<p style="margin-top:16px"><a class="btn btn--line btn--sm" href="/klausimynas">Pridėti kitą vaiką</a></p>' : '')
      : `<section class="panel rowline"><div><h3>Papasakokite apie savo vaiką</h3><p>20 trumpų klausimų, apie 3 minutes. ${me.chat ? 'Tada Giliukas galės patarti būtent jums.' : 'Gausite pirmuosius patarimus pagal amžių.'}</p></div><a class="btn" href="/klausimynas">Pradėti klausimyną</a></section>`}
    <h2>Jūsų knygelė</h2>
    <section class="panel rowline"><img class="acc__cover" src="/img/cover.webp" alt="" width="900" height="1274"><div><h3>Giliuko meniu (PDF)</h3><p>24 receptai visai šeimai</p></div><a class="btn btn--line" href="/paskyra/pdf">Atsisiųsti</a></section>
    ${GM.standalone ? '' : '<section class="panel rowline"><img class="acc__icon" src="/img/icon-180.png" alt="" width="180" height="180"><div><h3>Giliukas telefono ekrane</h3><p>Įsidėkite ženkliuką, ir Giliukas atsidarys vienu paspaudimu, kaip programėlė.</p></div><a class="btn btn--line" href="/telefone">Kaip tai padaryti</a></section>'}
    <h2>Nustatymai</h2>
    <section class="panel" id="slaptazodis"><h3>Slaptažodis</h3><p class="small">Prisijungimo el. paštas: <b>${esc(me.email)}</b></p>
      <form id="pw" novalidate><input type="email" autocomplete="username" value="${esc(me.email)}" hidden>
        ${me.generated ? '' : '<label class="field">Dabartinis slaptažodis<input type="password" name="current" autocomplete="current-password"></label>'}
        <label class="field">Naujas slaptažodis<input type="password" name="password" autocomplete="new-password"><span class="small">Bent 8 simboliai. Kituose įrenginiuose reikės prisijungti iš naujo.</span></label>
        <p class="msg" role="alert"></p><button class="btn btn--sm" type="submit">Pakeisti slaptažodį</button></form></section>
    <section class="panel"><h3>Jūsų duomenys</h3><p class="small">Viską, ką saugome jūsų paskyroje, galite atsisiųsti arba ištrinti.</p>
      <p><a href="/paskyra/duomenys">Atsisiųsti mano duomenis</a></p>
      <details><summary>Ištrinti paskyrą</summary><form id="bye" novalidate><p class="small">Bus ištrinta paskyra, visi vaikų profiliai ir pokalbiai. Atkurti nepavyks. Knygelės atsisiuntimo nuoroda el. laiške veiks toliau.</p>
        ${me.generated ? '' : '<label class="field">Slaptažodis<input type="password" name="password" autocomplete="current-password"></label>'}
        <label class="check"><input type="checkbox" name="sure"> Taip, ištrinkite mano paskyrą</label><p class="msg" role="alert"></p><button class="btn btn--sm btn--danger" type="submit">Ištrinti paskyrą</button></form></details></section>
    <p style="margin-top:26px"><button class="btn btn--line btn--sm" type="button" id="out">Atsijungti</button></p>`
  if (location.hash.length > 1) document.getElementById(location.hash.slice(1))?.scrollIntoView()

  // From the home screen icon a PDF would open with no way back, so it goes to the phone's share sheet (save, print, send).
  // Sharing needs a fresh tap, and the file takes a moment: the first tap fetches it, the second opens the sheet.
  const pdf = $('a[href="/paskyra/pdf"]')
  if (GM.standalone && navigator.canShare) {
    let file = null
    pdf.addEventListener('click', async e => {
      e.preventDefault()
      if (file) { navigator.share({ files: [file] }).catch(() => {}); return }
      if (pdf.dataset.busy) return
      pdf.dataset.busy = 1; pdf.textContent = 'Ruošiama…'
      try {
        const res = await fetch('/paskyra/pdf'); if (!res.ok) throw 0
        const f = new File([await res.blob()], 'Giliuko-meniu.pdf', { type: 'application/pdf' })
        if (!navigator.canShare({ files: [f] })) throw 0
        file = f; pdf.textContent = 'Išsaugoti PDF'
      } catch { pdf.textContent = 'Nepavyko, bandykite dar kartą' }
      delete pdf.dataset.busy
    })
  }

  form($('#pw'), async f => {
    await api('/api/paskyra/slaptazodis', { current: f.current?.value, password: f.password.value })
    if (me.generated) { setTimeout(() => location.reload(), 1200) } else f.reset()
    return 'Slaptažodis pakeistas.'
  })
  form($('#bye'), async f => {
    if (!f.sure.checked) throw new Error('Pažymėkite, kad tikrai norite ištrinti paskyrą.')
    await api('/api/paskyra/istrinti', { password: f.password?.value }); location.href = '/'
  })
  $('#out').onclick = async () => { await api('/api/atsijungti', {}); location.href = '/' }
  root.addEventListener('click', async e => {
    const b = e.target.closest('[data-fact],[data-del]'); if (!b) return
    if (b.dataset.del) {
      if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Tikrai ištrinti? Paspauskite dar kartą'; return }
      b.disabled = true; await api('/api/vaikas/istrinti', { id: b.dataset.del }); location.reload(); return
    }
    const f = me.children.find(c => c.id === b.dataset.id).facts[b.dataset.fact]
    b.disabled = true; await api('/api/vaikas/faktas', { id: b.dataset.id, at: f.at, text: f.text }); b.closest('li').remove()
  })
})().catch(e => { document.querySelector('#acc').innerHTML = `<p class="msg">${GM.esc(e.message)}</p>` })
