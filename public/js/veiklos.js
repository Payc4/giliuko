// What to do together, by age: opens at the child's own age, other ages are one tap away.
(async () => {
  const { $, api, esc } = GM, params = new URLSearchParams(location.search)
  await GM.adopt()
  const me = await api('/api/as'), { STAGES } = await import($('link[rel=modulepreload]').href)
  const kid = me.children.find(c => c.id === params.get('vaikas')) || me.children[0]
  let stage = STAGES.find(s => s.id === (params.get('amzius') || kid?.stage)) || STAGES[3]
  const here = s => me.children.filter(c => c.stage === s.id)
  const link = (q, c) => me.chat && c ? `/pokalbis?vaikas=${c.id}&amp;k=${encodeURIComponent(q)}` : ''

  function draw() {
    $('#ages').innerHTML = STAGES.map(s => `<button type="button" data-id="${s.id}"${s === stage ? ' aria-current="true"' : ''}>${esc(s.tab)}${here(s).length ? `<small>${esc(here(s).map(c => c.name).join(', '))}</small>` : ''}</button>`).join('')
    const c = here(stage)[0], ask = link(`Kokių dar žaidimų pasiūlytumėte ${c ? 'mūsų vaikui' : 'šiam amžiui'}?`, c || kid), plan = link('Padėkite sudaryti dienos ritmą mūsų vaikui.', c)
    $('#age').innerHTML = `<h2>${esc(stage.title)}</h2>
      <ul class="plays">${stage.play.map((p, i) => `<li class="tint${i % 5}">${GMIcons(p.icon)}<h3>${esc(p.title)}</h3><p>${esc(p.how)}</p></li>`).join('')}</ul>
      ${ask ? `<p class="center"><a class="btn btn--line" href="${ask}">Paprašyti Giliuko daugiau idėjų</a></p>` : ''}
      <div class="split"><section class="panel"><h3>Miegas ir dienos ritmas</h3>
        <dl class="rhythm"><div><dt>Miegas per parą</dt><dd>${esc(stage.sleep)}</dd></div><div><dt>Kiek budi tarp miegų</dt><dd>${esc(stage.awake)}</dd></div><div><dt>Pogulis</dt><dd>${esc(stage.naps)}</dd></div></dl>
        <h4>Dienos pavyzdys</h4><ol class="day">${stage.day.map(([t, x]) => `<li><b>${esc(t)}</b><span>${esc(x)}</span></li>`).join('')}</ol>
        <p class="small">${esc(stage.dayNote || 'Tai tik pavyzdys. Vaiko nuovargio ženklai svarbiau už laikrodį.')}</p>
        ${stage.from < 12 ? '<p class="small"><b>Saugus miegas:</b> guldykite ant nugaros, ant tvirto ir lygaus čiužinio, be pagalvių, palaidų antklodžių ir minkštų žaislų.</p>' : ''}
        ${plan ? `<p><a href="${plan}">Sudaryti ritmą mūsų vaikui su Giliuku</a></p>` : ''}</section>
      <section class="panel"><h3>Kaip kalbėtis</h3><ul class="talks">${stage.talk.map(t => `<li>${esc(t)}</li>`).join('')}</ul></section></div>
      <p class="small">Žaiskite šalia vaiko. Prie vandens neatsitraukite nė akimirkai, o vaikams iki 3 metų neduokite smulkių daiktų, kuriuos galėtų praryti. Miego ir budrumo laikai yra vidurkiai pagal Pasaulio sveikatos organizacijos ir kitas viešas rekomendacijas. Kiekvienas vaikas auga savo tempu.</p>`
  }
  $('#ages').onclick = e => {
    const b = e.target.closest('button'); if (!b) return
    stage = STAGES.find(s => s.id === b.dataset.id); history.replaceState(null, '', '/veiklos?amzius=' + stage.id); draw(); show()
  }
  const show = () => $('#ages [aria-current]').scrollIntoView({ block: 'nearest', inline: 'center' })
  draw(); show()
})().catch(e => { document.querySelector('#age').innerHTML = `<p class="msg">${GM.esc(e.message)}</p>` })
