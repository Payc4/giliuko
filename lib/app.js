// The buyer's area: login, account settings, the quiz about the child, and the chat with Giliukas.
// Every POST must be JSON (a page on another site can't send that), and the session cookie is SameSite=Lax.
import { randomBytes } from 'node:crypto'
import * as auth from './auth.js'
import { QUESTIONS, checkAnswers, summary, tips, starters, ageText, ageMonths } from './quiz.js'
import { stageOf } from '../public/js/ages.js'
import { answer } from './coach.js'
import { chatReady, friendly } from './claude.js'

const SESSION_DAYS = 180, MAX_CHILDREN = 6, KEEP_TURNS = 300, MAX_TEXT = 2000
const PAGES = { '/prisijungti': 'prisijungti.html', '/slaptazodis': 'slaptazodis.html', '/paskyra': 'paskyra.html', '/klausimynas': 'klausimynas.html', '/pokalbis': 'pokalbis.html', '/veiklos': 'veiklos.html' }
const CSP = { 'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'", 'x-robots-tag': 'noindex', 'cache-control': 'private, no-store' }
const vilnius = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Vilnius' }).format(new Date())

export function createApp({ accounts, secret, secure, dailyLimit, monthlyLimit, bookFile, hasBought, sendReset, sendPdf, helpers }) {
  const { json, jsonBody, sendHtml, template, clientIp, limited, later } = helpers
  const logins = auth.limiter(8, 15), loginIps = auth.limiter(40, 15), busy = new Set()

  // ── session: who is this (or null)
  const cookie = (value, days) => `gm_s=${value}; Path=/; Max-Age=${days * 86400}; SameSite=Lax; HttpOnly${secure ? '; Secure' : ''}`
  const sessionCookie = u => cookie(auth.sign(`${u.id}:${u.sv}`, secret), SESSION_DAYS)
  const signedOut = () => cookie('', 0)
  async function current(req) {
    const raw = /(?:^|;\s*)gm_s=([^;]+)/.exec(req.headers.cookie || '')?.[1]
    const [id, sv] = (auth.unsign(raw, secret) || '').split(':')
    const u = id ? await accounts.get(id) : null
    return u && String(u.sv) === sv ? u : null
  }

  const used = u => { const d = vilnius(); return { day: u.usage?.day === d ? u.usage.today : 0, month: u.usage?.month === d.slice(0, 7) ? u.usage.thisMonth : 0 } }
  const left = u => { const n = used(u); return Math.max(0, Math.min(dailyLimit - n.day, monthlyLimit - n.month)) }
  const count = (u, by) => { const d = vilnius(), n = used(u); u.usage = { day: d, today: Math.max(0, n.day + by), month: d.slice(0, 7), thisMonth: Math.max(0, n.month + by), total: Math.max(0, (u.usage?.total || 0) + by) } }
  const limitText = u => `${used(u).day >= dailyLimit ? `Šiandien jau parašėte ${dailyLimit} žinučių, tiek galima per dieną. Rytoj tęsime.` : `Šį mėnesį jau parašėte ${monthlyLimit} žinučių, tiek galima per mėnesį. Kitą mėnesį tęsime.`} Jei vaikui skubiai reikia pagalbos, skambinkite 112.`

  const childView = c => ({ id: c.id, name: c.answers.vardas, age: ageText(c.answers.gimimas), answers: c.answers, summary: summary(c.answers), tips: tips(c.answers), starters: starters(c.answers), stage: stageOf(ageMonths(c.answers.gimimas)).id, hello: stageOf(ageMonths(c.answers.gimimas)).hello, facts: c.facts || [], updated: c.updated })
  const view = u => ({ email: u.email, name: u.name, generated: u.generated, children: u.children.map(childView), consent: Boolean(u.consent), chat: chatReady(), left: left(u), dailyLimit, maxChildren: MAX_CHILDREN })
  const childOf = (u, id) => u.children.find(c => c.id === id)
  const passwordOk = async (u, p) => u.generated || auth.verifyPassword(String(p || ''), u.password_hash)

  // ── pages
  async function page(req, res, path) {
    const u = await current(req), go = to => { res.writeHead(303, { location: to, 'cache-control': 'no-store' }); res.end() }
    if (path === '/prisijungti' && u) return go('/paskyra')
    if (['/paskyra', '/pokalbis', '/veiklos'].includes(path) && !u) return go('/prisijungti?toliau=' + path.slice(1))
    if (path === '/pokalbis' && !u.children.length) return go('/klausimynas')
    // the quiz is open to everyone: a visitor gets the buy offer at the end, an owner gets their account
    const html = (await template(PAGES[path])).replace(/<!--(USER|GUEST)-->([\s\S]*?)<!--\/\1-->/g, (m, who, x) => (who === 'USER') === Boolean(u) ? x : '')
    return sendHtml(res, html, 200, CSP)
  }

  async function api(req, res, path, url) {
    // no account needed
    if (path === '/api/prisijungti') {
      const b = await jsonBody(req), email = auth.normalizeEmail(b.email), ip = clientIp(req)
      if (logins.blocked(email) || loginIps.blocked(ip)) return json(res, 429, { error: 'Per daug bandymų. Pabandykite po 15 minučių arba pasikeiskite slaptažodį.' })
      const u = await accounts.byEmail(email)
      const pw = String(b.password || '')
      // a password copied from the email often brings a space along
      const good = u ? await auth.verifyPassword(pw, u.password_hash) || (pw !== pw.trim() && await auth.verifyPassword(pw.trim(), u.password_hash)) : (await auth.burnTime(pw), false)
      if (!good) { logins.fail(email); loginIps.fail(ip); return json(res, 401, { error: 'El. paštas arba slaptažodis neteisingas.' }) }
      logins.clear(email)
      return json(res, 200, { ok: true, children: u.children.length }, { 'set-cookie': sessionCookie(u) })
    }
    if (path === '/api/atsijungti') return json(res, 200, { ok: true }, { 'set-cookie': signedOut() })
    // always the same answer, so nobody can test which emails bought. Also how people who bought before accounts existed get one.
    if (path === '/api/pamirsau') {
      const email = auth.normalizeEmail((await jsonBody(req)).email)
      if (!auth.validEmail(email)) return json(res, 400, { error: 'Įrašykite teisingą el. pašto adresą.' })
      if (limited('fp:' + clientIp(req), 8, 600e3) || limited('fpe:' + email, 3, 3600e3)) return json(res, 429, { error: 'Per daug bandymų. Pabandykite vėliau.' })
      later((async () => {
        let u = await accounts.byEmail(email)
        if (!u && await hasBought(email)) u = (await accounts.ensure(email)).user
        if (u) await sendReset(email, await accounts.resetCode(u.id))
      })())
      return json(res, 200, { ok: true })
    }
    if (path === '/api/slaptazodis') {
      if (limited('rp:' + clientIp(req), 20, 600e3)) return json(res, 429, { error: 'Per daug bandymų. Pabandykite vėliau.' })
      const b = await jsonBody(req), u = await accounts.byResetCode(b.code)
      if (!u) return json(res, 400, { error: 'Nuoroda nebegalioja. Paprašykite naujos.', expired: true })
      const bad = auth.passwordProblem(b.password); if (bad) return json(res, 400, { error: bad })
      const now = await accounts.setPassword(u.id, b.password); logins.clear(u.email)
      return json(res, 200, { ok: true }, { 'set-cookie': sessionCookie(now) })
    }

    const u = await current(req)
    if (!u) return json(res, 401, { error: 'Prisijunkite iš naujo.', login: true })
    if (req.method === 'GET') {
      if (path === '/api/as') return json(res, 200, view(u))
      if (path === '/api/pokalbis') {
        const c = childOf(u, url.searchParams.get('vaikas')) || u.children[0]
        return c ? json(res, 200, { child: c.id, turns: (u.chats[c.id] || []).slice(-100) }) : json(res, 404, { error: 'Vaiko neradome.' })
      }
      return json(res, 404, { error: 'Neradome.' })
    }
    if (path === '/api/pokalbis') return chat(req, res, u)
    const b = await jsonBody(req)

    if (path === '/api/vaikas') {
      const old = b.id ? childOf(u, b.id) : null
      if (b.id && !old) return json(res, 404, { error: 'Vaiko neradome.' })
      // answers moved from the browser carry a key, so two pages saving them at once still make one child
      const key = typeof b.key === 'string' && b.key ? b.key.slice(0, 60) : null, had = x => !old && key && x.children.find(c => c.key === key)
      if (had(u)) return json(res, 200, { child: childView(had(u)) })
      if (!old && u.children.length >= MAX_CHILDREN) return json(res, 400, { error: `Galite pridėti iki ${MAX_CHILDREN} vaikų.` })
      if (!u.consent && b.consent !== true) return json(res, 400, { error: 'Pažymėkite sutikimą, kad galėtume išsaugoti atsakymus.' })
      const r = checkAnswers(b.answers, { partial: Boolean(old) })
      if (r.error) return json(res, 400, r)
      const out = await accounts.change(u.id, x => {
        if (had(x)) return childView(had(x))
        const now = new Date().toISOString()
        if (!x.consent) x.consent = { at: now, text: 'child-data-v1' }
        let c = old && childOf(x, old.id)
        if (!c) { c = { id: randomBytes(9).toString('base64url'), created: now, answers: {}, facts: [], ...(key ? { key } : {}) }; x.children.push(c) }
        // a question that was sent but left empty clears the old answer
        for (const q of QUESTIONS) if (b.answers && q.id in b.answers && !(q.id in r.answers)) delete c.answers[q.id]
        Object.assign(c.answers, r.answers); c.updated = now
        return childView(c)
      })
      return json(res, 200, { child: out })
    }
    if (path === '/api/vaikas/istrinti') {
      await accounts.change(u.id, x => { x.children = x.children.filter(c => c.id !== b.id); delete x.chats[b.id] })
      return json(res, 200, { ok: true })
    }
    if (path === '/api/vaikas/faktas') { // remove one thing Giliukas remembered; the text must still match
      await accounts.change(u.id, x => { const c = childOf(x, b.id); if (!c) return false; c.facts = (c.facts || []).filter(f => !(f.at === b.at && f.text === b.text)) })
      return json(res, 200, { ok: true })
    }
    if (path === '/api/pokalbis/isvalyti') {
      await accounts.change(u.id, x => { delete x.chats[b.id] })
      return json(res, 200, { ok: true })
    }
    if (path === '/api/paskyra/slaptazodis') {
      if (logins.blocked('ch:' + u.id)) return json(res, 429, { error: 'Per daug bandymų. Pabandykite po 15 minučių.' })
      if (!(await passwordOk(u, b.current))) { logins.fail('ch:' + u.id); return json(res, 403, { error: 'Dabartinis slaptažodis neteisingas.' }) }
      const bad = auth.passwordProblem(b.password); if (bad) return json(res, 400, { error: bad })
      // every other device is logged out; this one gets a new cookie
      return json(res, 200, { ok: true }, { 'set-cookie': sessionCookie(await accounts.setPassword(u.id, b.password)) })
    }
    if (path === '/api/paskyra/istrinti') {
      if (logins.blocked('ch:' + u.id)) return json(res, 429, { error: 'Per daug bandymų. Pabandykite po 15 minučių.' })
      if (!(await passwordOk(u, b.password))) { logins.fail('ch:' + u.id); return json(res, 403, { error: 'Slaptažodis neteisingas.' }) }
      await accounts.remove(u.id)
      return json(res, 200, { ok: true }, { 'set-cookie': signedOut() })
    }
    return json(res, 404, { error: 'Neradome.' })
  }

  // ── one chat message, answered as a stream of events
  async function chat(req, res, me) {
    const b = await jsonBody(req), text = String(b.text || '').trim().slice(0, MAX_TEXT), child = childOf(me, b.id)
    if (!child) return json(res, 404, { error: 'Vaiko neradome.' })
    if (!text) return json(res, 400, { error: 'Parašykite žinutę.' })
    if (!chatReady()) return json(res, 503, { error: 'Giliukas dar ruošiasi ir netrukus atsakys. Užsukite vėliau.' })
    if (busy.has(me.id)) return json(res, 409, { error: 'Palaukite, kol Giliukas baigs atsakyti.' })
    busy.add(me.id)
    try {
      // counted first, so many tabs can't slip past the limit; given back if no answer comes
      const allowed = await accounts.change(me.id, x => { if (left(x) < 1) return false; count(x, 1); return true })
      if (!allowed) return json(res, 429, { error: limitText(me), limit: true })
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache, no-transform', 'x-accel-buffering': 'no' })
      const emit = (event, data) => { if (!res.destroyed) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`) }
      const ping = setInterval(() => { if (!res.destroyed) res.write(': \n\n') }, 15e3)
      try {
        const at = new Date().toISOString()
        // closing the tab doesn't stop it: the answer is saved for next time
        const out = await answer({ child, turns: me.chats[child.id] || [], text, bookFile, emit })
        let remembered = []
        const u = await accounts.change(me.id, x => {
          const c = childOf(x, child.id)
          if (!c) return false // deleted meanwhile: nothing is kept
          x.chats[c.id] = [...(x.chats[c.id] || []), { role: 'user', text, at }, { role: 'assistant', text: out.text, at: new Date().toISOString(), ...(out.flag ? { flag: out.flag } : {}) }].slice(-KEEP_TURNS)
          c.facts ||= []
          for (const f of out.facts) if (!c.facts.some(y => y.text.toLowerCase() === f.text.toLowerCase())) { c.facts.push({ ...f, at }); remembered.push(f.text) }
          c.facts = c.facts.slice(-60)
          if (out.flag) count(x, -1) // an emergency answer never uses up a message
          return x
        })
        emit('done', { left: u ? left(u) : 0, remembered })
      } catch (e) {
        console.error('chat failed:', e.status || '', e.message)
        later(accounts.change(me.id, x => { count(x, -1) }))
        emit('error', { message: friendly(e) })
      } finally { clearInterval(ping) }
      res.end()
    } finally { busy.delete(me.id) }
  }

  return {
    current, sessionCookie,
    /** Returns true when the request was for this area. */
    async handle(req, res, path, url) {
      if ((req.method === 'GET' || req.method === 'HEAD') && PAGES[path]) { await page(req, res, path); return true }
      if (path === '/paskyra/pdf' && req.method === 'GET') {
        const u = await current(req)
        if (!u) { res.writeHead(303, { location: '/prisijungti?toliau=paskyra' }); res.end(); return true }
        if (limited('pdf:' + u.id, 15, 86400e3)) { await sendHtml(res, await template('limit.html'), 429); return true }
        await sendPdf(res); return true
      }
      if (path === '/paskyra/duomenys' && req.method === 'GET') {
        const u = await current(req)
        if (!u) { res.writeHead(303, { location: '/prisijungti?toliau=paskyra' }); res.end(); return true }
        const { password_hash, reset, sv, id, ...mine } = u
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'content-disposition': 'attachment; filename="giliuko-meniu-mano-duomenys.json"', 'cache-control': 'private, no-store' })
        res.end(JSON.stringify(mine, null, 2)); return true
      }
      const mine = /^\/api\/(prisijungti|atsijungti|pamirsau|slaptazodis|as|vaikas|pokalbis|paskyra)(\/|$)/.test(path)
      if (!mine) return false
      if (req.method === 'POST') {
        if (!/^application\/json\b/.test(req.headers['content-type'] || '')) { json(res, 415, { error: 'Netinkama užklausa.' }); return true }
      } else if (req.method !== 'GET' || /^\/api\/(prisijungti|atsijungti|pamirsau|slaptazodis|vaikas|paskyra)/.test(path)) { json(res, 405, { error: 'Netinkama užklausa.' }); return true }
      await api(req, res, path, url)
      return true
    },
  }
}
