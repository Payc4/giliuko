// Shared by the login, account, quiz and chat pages.
window.GM = (() => {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
  async function api(path, body) {
    let res
    try { res = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) } catch { throw new Error('Nėra ryšio. Patikrinkite internetą ir pabandykite dar kartą.') }
    const out = await res.json().catch(() => ({}))
    if (out.login) { location.href = '/prisijungti?toliau=' + location.pathname.slice(1); return new Promise(() => {}) }
    if (!res.ok) throw Object.assign(new Error(out.error || 'Nepavyko. Pabandykite dar kartą.'), out)
    return out
  }
  // small, safe Markdown: everything is escaped first; links only to the web or a phone number
  const inline = s => esc(s)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
    .replace(/\[([^\]]+)\]\((tel:\+?\d+)\)/g, '<a href="$2">$1</a>')
  function md(src) {
    const lines = String(src).replace(/\r/g, '').split('\n'), out = [], item = /^\s*([-*•]|\d+[.)])\s+/, row = /^\s*\|.*\|\s*$/
    let i = 0
    while (i < lines.length) {
      const line = lines[i]
      if (!line.trim() || /^\s*([-*_])\1{2,}\s*$/.test(line)) { i++; continue }
      if (row.test(line) && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1] || '')) {
        const cells = l => l.trim().replace(/^\||\|$/g, '').split('|').map(c => inline(c.trim())), head = cells(line), rows = []
        i += 2; while (i < lines.length && row.test(lines[i])) rows.push(cells(lines[i++]))
        out.push(`<div class="tbl"><table><tr>${head.map(c => `<th>${c}</th>`).join('')}</tr>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</table></div>`); continue
      }
      const h = /^#{1,6}\s+(.*)/.exec(line)
      if (h) { out.push(`<h4>${inline(h[1])}</h4>`); i++; continue }
      if (item.test(line)) {
        const start = /^\s*(\d+)/.exec(line)?.[1], items = []
        while (i < lines.length && item.test(lines[i])) items.push(lines[i++].replace(item, ''))
        out.push(`<${start ? `ol start="${start}"` : 'ul'}>${items.map(x => `<li>${inline(x)}</li>`).join('')}</${start ? 'ol' : 'ul'}>`); continue
      }
      const para = [lines[i++]]
      while (i < lines.length && lines[i].trim() && !item.test(lines[i]) && !/^#{1,6}\s/.test(lines[i]) && !row.test(lines[i])) para.push(lines[i++])
      out.push(`<p>${para.map(inline).join('<br>')}</p>`)
    }
    return out.join('')
  }
  // a form that shows its own error and can't be sent twice
  function form(el, run) {
    el?.addEventListener('submit', async e => {
      e.preventDefault()
      const msg = el.querySelector('.msg'), b = el.querySelector('[type=submit]'); msg.className = 'msg'; msg.textContent = ''; b.disabled = true
      try { const ok = await run(el); if (ok) { msg.className = 'msg ok'; msg.textContent = ok } } catch (err) { msg.textContent = err.message } finally { b.disabled = false }
    })
  }
  // advice from the quiz answers; each opens the chat with its question ready
  const tips = (c, chat) => c.tips.map(t => `<li><h3>${esc(t.title)}</h3><p>${esc(t.text)}</p>${chat ? `<a href="/pokalbis?vaikas=${c.id}&amp;k=${encodeURIComponent(t.ask)}">${esc(t.ask)}</a>` : ''}</li>`).join('')
  // A visitor's finished quiz, kept in this browser. If they agreed to save it, any page of their account moves it in.
  const KEY = 'gm-quiz'
  const draft = {
    load() { try { const d = JSON.parse(localStorage.getItem(KEY)); return d && Date.now() - d.saved < 30 * 864e5 ? d : null } catch { return null } },
    save(d) { try { localStorage.setItem(KEY, JSON.stringify({ ...d, saved: Date.now() })) } catch {} },
    clear() { try { localStorage.removeItem(KEY) } catch {} },
  }
  /** Returns the new child, or null (nothing waiting, no consent, or not logged in: then the answers stay for later). */
  async function adopt() {
    const d = draft.load(); if (!d?.done || !d.agreed) return null
    try {
      const res = await fetch('/api/vaikas', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ answers: d.answers, consent: true, key: d.key }) })
      if (!res.ok) return null
      const { child } = await res.json(); draft.clear(); return child
    } catch { return null }
  }
  // opened from the home screen icon: no browser buttons around the page
  const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches
  return { standalone, esc, api, md, form, tips, draft, adopt, $: s => document.querySelector(s) }
})()
