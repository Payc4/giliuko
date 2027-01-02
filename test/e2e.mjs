// End-to-end test with a fake Stripe API and a fake mail server: buy -> pay -> thank-you page -> download -> email,
// webhook (good + forged signature), no double purchases, resend link, download limit, admin, phone layout.
// Run: npm test   (needs Playwright installed globally)
import { spawn } from 'node:child_process'
import { createServer as tcp } from 'node:net'
import { createServer as http } from 'node:http'
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHmac, randomBytes } from 'node:crypto'
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
// the book is not in the repo: point PDF_FILE at a copy (default: book/out)
const PDF_FILE = process.env.PDF_FILE || new URL('../book/out/giliuko-meniu-lt.pdf', import.meta.url).pathname
const { chromium } = createRequire(import.meta.url)('playwright')

// ── fake SMTP: keeps every message
const mails = []
const smtp = tcp(sock => {
  let data = false, buf = '', cur = ''
  sock.write('220 test ESMTP\r\n')
  sock.on('data', chunk => {
    buf += chunk.toString('utf8'); let i
    while ((i = buf.indexOf('\r\n')) !== -1) {
      const line = buf.slice(0, i); buf = buf.slice(i + 2)
      if (data) { if (line === '.') { data = false; mails.push(cur); cur = ''; sock.write('250 OK\r\n') } else cur += line + '\n'; continue }
      const cmd = line.slice(0, 4).toUpperCase()
      if (cmd === 'EHLO' || cmd === 'HELO') sock.write('250-test\r\n250 8BITMIME\r\n')
      else if (cmd === 'DATA') { data = true; sock.write('354 go\r\n') }
      else if (cmd === 'QUIT') { sock.write('221 bye\r\n'); sock.end() }
      else sock.write('250 OK\r\n')
    }
  })
})
await new Promise(r => smtp.listen(0, '127.0.0.1', r))

// ── fake Stripe: Checkout Sessions + a "pay" page that marks the session paid and redirects to success_url
const sessions = new Map(), stripeCalls = [], receipts = []
const FAKE_PORT = 4893, FAKE = `http://127.0.0.1:${FAKE_PORT}`
const fake = http(async (req, res) => {
  const url = new URL(req.url, FAKE); let raw = ''; for await (const c of req) raw += c
  const send = (s, o) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)) }
  if (url.pathname.startsWith('/v1/') && req.headers.authorization !== 'Bearer sk_test_fake') return send(401, { error: { message: 'bad key' } })
  if (req.method === 'POST' && url.pathname === '/v1/checkout/sessions') {
    const f = Object.fromEntries(new URLSearchParams(raw)); stripeCalls.push(f)
    const id = 'cs_test_' + randomBytes(12).toString('hex')
    const s = { id, object: 'checkout.session', url: `${FAKE}/pay/${id}`, status: 'open', payment_status: 'unpaid', amount_total: Number(f['line_items[0][price_data][unit_amount]']), currency: 'eur',
      metadata: { product: f['metadata[product]'], consent: f['metadata[consent]'], token: f['metadata[token]'] }, success_url: f.success_url, customer_details: null, payment_intent: 'pi_test_' + randomBytes(6).toString('hex') }
    sessions.set(id, s); return send(200, s)
  }
  const g = /^\/v1\/checkout\/sessions\/(.+)$/.exec(url.pathname)
  if (req.method === 'GET' && g) { const s = sessions.get(g[1]); return s ? send(200, s) : send(404, { error: { message: 'No such checkout.session' } }) }
  const pi = /^\/v1\/payment_intents\/(pi_[A-Za-z0-9_]+)$/.exec(url.pathname)
  if (req.method === 'POST' && pi) { receipts.push({ pi: pi[1], ...Object.fromEntries(new URLSearchParams(raw)) }); return send(200, { id: pi[1] }) }
  const pay = /^\/pay\/(.+)$/.exec(url.pathname)
  if (pay) {
    const s = sessions.get(pay[1]); Object.assign(s, { status: 'complete', payment_status: 'paid', customer_details: { email: 'Ruta@Example.com', name: 'Rūta Bulienė' } })
    res.writeHead(303, { location: s.success_url.replace('{CHECKOUT_SESSION_ID}', s.id) }); return res.end()
  }
  send(404, {})
})
await new Promise(r => fake.listen(FAKE_PORT, '127.0.0.1', r))

// ── fake Claude: the safety check, the answer check, and a streamed answer that shows what it was told
const aiCalls = []; let aiDown = false
const ai = http(async (req, res) => {
  let raw = ''; for await (const c of req) raw += c
  const b = JSON.parse(raw), last = b.messages.at(-1).content; aiCalls.push(b)
  const send = (s, o) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)) }
  if (req.headers['x-api-key'] !== 'sk-ant-fake') return send(401, { error: { message: 'bad key' } })
  if (aiDown) return send(529, { error: { message: 'overloaded' } })
  const tool = b.tools?.[0].name
  if (tool === 'triage') {
    const sos = /prarijo bateriją/.test(last.split('Message: ').at(-1))
    return send(200, { content: [{ type: 'tool_use', id: 't', name: tool, input: { situation: sos ? 'happening_now' : 'none', red_flag: sos ? 'daiktas' : 'none', facts: /žuvies/.test(last.split('Message: ').at(-1)) ? [{ kind: 'alergija', text: 'Alergija žuviai' }] : [] } }] })
  }
  if (tool === 'review') return send(200, { content: [{ type: 'tool_use', id: 'r', name: tool, input: /medaus/.test(last) ? { ok: false, corrected: 'Tiks košė su trintu bananu, **be medaus**.' } : { ok: true } }] })
  res.writeHead(200, { 'content-type': 'text/event-stream' })
  const ev = o => res.write(`event: ${o.type}\ndata: ${JSON.stringify(o)}\n\n`)
  for (const t of /saldžiai/.test(last) ? ['Įdėkite šaukštelį ', 'medaus.'] : ['Siūlau **Giliuko', ' lietinius** – jie greiti.\n\n- pirma\n- antra <img src=x onerror=alert(1)>']) { ev({ type: 'content_block_delta', delta: { type: 'text_delta', text: t } }); await new Promise(r => setTimeout(r, 40)) }
  ev({ type: 'message_delta', delta: { stop_reason: 'end_turn' } }); res.end()
})
await new Promise(r => ai.listen(0, '127.0.0.1', r))

const PORT = 4894, BASE = `http://127.0.0.1:${PORT}`, WHSEC = 'whsec_test_' + randomBytes(8).toString('hex')
const dataDir = await mkdtemp(join(tmpdir(), 'gm-'))
const server = spawn(process.execPath, ['server.js'], {
  cwd: new URL('..', import.meta.url).pathname,
  env: { ...process.env, PORT: String(PORT), BASE_URL: BASE, DATA_DIR: dataDir, STRIPE_API: FAKE, STRIPE_SECRET_KEY: 'sk_test_fake', STRIPE_WEBHOOK_SECRET: WHSEC,
    SMTP_HOST: '127.0.0.1', SMTP_PORT: String(smtp.address().port), SMTP_SECURE: 'false', SMTP_USER: '', MAIL_FROM: 'shop@example.com', CONTACT_EMAIL: 'labas@example.com',
    ANTHROPIC_API_BASE: `http://127.0.0.1:${ai.address().port}`, ANTHROPIC_API_KEY: 'sk-ant-fake', CHAT_DAILY_LIMIT: '6',
    ADMIN_PASSWORD: 'test-pass', MAX_DOWNLOADS: '3', MAX_DEVICES: '2' },
  stdio: ['ignore', 'pipe', 'pipe'],
})
let log = ''; server.stdout.on('data', d => log += d); server.stderr.on('data', d => log += d)
for (let i = 0; i < 50; i++) { try { if ((await fetch(BASE + '/health')).ok) break } catch {} await new Promise(r => setTimeout(r, 100)) }

const step = s => console.log('✓', s)
const purchases = async () => JSON.parse(await readFile(join(dataDir, 'purchases.json'), 'utf8').catch(() => '{"purchases":[]}')).purchases
const errors = []
const browser = await chromium.launch()
try {
  // ── landing on a phone
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, acceptDownloads: true })
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error' && !/status of (400|403|429|503)/.test(m.text())) errors.push(m.text()) })
  await page.goto(BASE + '/')
  assert.match(await page.textContent('h1'), /Giliuko meniu/)
  assert.match(await page.textContent('#pirkti'), /4,99 €/)
  assert.equal((await page.$$('.recipes li')).length, 8, 'only a taste of the recipes')
  assert.match(await page.textContent('.recipes__more'), /dar 16 receptų/)
  assert.equal((await fetch(BASE + '/img/page-contents.webp')).status, 404, 'the full recipe list is not public')
  assert.match(await page.textContent('.foot'), /labas@example\.com · Pirkimo taisyklės/)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, 'no sideways scroll on a phone')
  step('landing: title, price, 8 of 24 recipes, contact, phone layout')

  // ── no selling before the PDF is uploaded; then upload it on /admin
  const coBefore = await fetch(BASE + '/api/checkout', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ consent: true }) })
  assert.equal(coBefore.status, 503)
  const auth = { authorization: 'Basic ' + Buffer.from('x:test-pass').toString('base64') }
  assert.equal((await fetch(BASE + '/admin/pdf', { method: 'PUT', body: 'not a pdf', headers: { ...auth } })).status, 400)
  assert.equal((await fetch(BASE + '/admin/pdf', { method: 'PUT', body: await readFile(PDF_FILE) })).status, 401)
  const up = await fetch(BASE + '/admin/pdf', { method: 'PUT', body: await readFile(PDF_FILE), headers: { ...auth, 'content-type': 'application/pdf' } })
  assert.equal(up.status, 200)
  assert.match(await (await fetch(BASE + '/admin', { headers: auth })).text(), /Parduodamas PDF: <b>įkeltas/)
  step('selling stays off until the PDF is uploaded on /admin (password, PDF check)')

  // ── buy: consent required, then Stripe, then thank-you page
  await page.click('#buyBtn')
  assert.match(await page.textContent('#buyStatus'), /sutikim/)
  assert.equal(stripeCalls.length, 0, 'no checkout without consent')
  await page.check('#consent')
  await Promise.all([page.waitForURL(/\/aciu\?session_id=cs_test_/), page.click('#buyBtn')])
  const call = stripeCalls[0]
  assert.deepEqual([call.mode, call['line_items[0][price_data][currency]'], call['line_items[0][price_data][unit_amount]'], call.locale, call['metadata[product]'], call.allow_promotion_codes],
    ['payment', 'eur', '499', 'lt', 'giliuko-meniu-lt', 'true'])
  assert.match(call['metadata[consent]'], /^digital-content-immediate /)
  assert.equal(call.success_url, `${BASE}/aciu?session_id={CHECKOUT_SESSION_ID}`)
  assert.match(await page.textContent('main'), /Mokėjimas gautas/)
  assert.match(await page.textContent('main'), /ruta@example\.com/)
  assert.match(call['payment_intent_data[description]'], new RegExp(`Atsisiųskite čia: ${BASE}/parsisiusti/${call['metadata[token]']}$`))
  step('buy: consent required; Stripe Checkout (payment, 4.99 EUR, LT, promo codes) -> thank-you page')

  // ── download
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('a.btn--big')])
  assert.equal(dl.suggestedFilename(), 'Giliuko-meniu.pdf')
  const pdf = await readFile(await dl.path())
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-')
  assert.ok(pdf.length > 500000)
  step('download: the real PDF, as Giliuko-meniu.pdf')

  // ── email
  for (let i = 0; i < 30 && !mails.length; i++) await new Promise(r => setTimeout(r, 100))
  assert.equal(mails.length, 1)
  let all = await purchases()
  assert.equal(all.length, 1)
  const token = all[0].token
  assert.equal(token, stripeCalls[0]['metadata[token]'], 'the link in the Stripe receipt is the buyer link')
  for (let i = 0; i < 30 && !receipts.length; i++) await new Promise(r => setTimeout(r, 100))
  assert.equal(receipts.length, 1); assert.equal(receipts[0].receipt_email, 'ruta@example.com'); assert.equal(receipts[0].pi, sessions.get(stripeCalls[0] && [...sessions.keys()][0]).payment_intent)
  assert.ok(mails[0].includes(`/parsisiusti/${token}`) || mails[0].replace(/=\r?\n/g, '').includes(`/parsisiusti/${token}`))
  assert.match(mails[0], /To: ruta@example\.com/i)
  assert.match(mails[0], /Reply-To: labas@example\.com/)
  step('email: download link sent to the buyer, replies go to the shop; Stripe receipt asked for, with the same link')

  // ── coming back later: the site offers the download again (cookie set on the thank-you page)
  await page.goto(BASE + '/')
  assert.ok(await page.isVisible('#owned'))
  assert.equal(await page.getAttribute('#owned a.btn', 'href'), `/parsisiusti/${token}`)
  await page.click('.owned__x'); assert.equal(await page.isVisible('#owned'), false)
  assert.equal((await (await fetch(BASE + '/')).text()).includes('id="owned"'), false, 'no banner for other visitors')
  assert.equal((await (await fetch(BASE + '/', { headers: { cookie: 'gm_dl=' + 'x'.repeat(32) } })).text()).includes('id="owned"'), false, 'no banner for an unknown link')
  await page.goBack()
  step('returning buyer: banner with their download link; nobody else sees it')

  // ── same payment reported again (reload + webhook) -> still one purchase, one email
  await page.reload()
  const sid = new URL(page.url()).searchParams.get('session_id')
  const signed = (payload, secret = WHSEC) => { const t = Math.floor(Date.now() / 1000); return `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${payload}`).digest('hex')}` }
  const hook = (obj, secret) => { const payload = JSON.stringify(obj); return fetch(BASE + '/api/stripe/webhook', { method: 'POST', headers: { 'content-type': 'application/json', 'stripe-signature': signed(payload, secret) }, body: payload }) }
  assert.equal((await hook({ type: 'checkout.session.completed', data: { object: sessions.get(sid) } })).status, 200)
  await new Promise(r => setTimeout(r, 300))
  assert.equal((await purchases()).length, 1); assert.equal(mails.length, 1)
  step('no double purchase or email when the page is reloaded and the webhook also arrives')

  // ── buyer who closes the tab: only the webhook arrives
  const lone = { id: 'cs_test_lone' + randomBytes(6).toString('hex'), payment_status: 'paid', status: 'complete', amount_total: 499, currency: 'eur', metadata: { product: 'giliuko-meniu-lt' }, customer_details: { email: 'jonas@example.com', name: 'Jonas' } }
  assert.equal((await hook({ type: 'checkout.session.completed', data: { object: lone } }, 'whsec_wrong')).status, 400)
  assert.equal((await purchases()).length, 1, 'forged webhook ignored')
  assert.equal((await hook({ type: 'checkout.session.completed', data: { object: lone } })).status, 200)
  for (let i = 0; i < 30 && mails.length < 2; i++) await new Promise(r => setTimeout(r, 100))
  all = await purchases(); assert.equal(all.length, 2); assert.equal(all[1].email, 'jonas@example.com'); assert.equal(mails.length, 2)
  const unpaid = { ...lone, id: 'cs_test_unpaid1', payment_status: 'unpaid' }
  await hook({ type: 'checkout.session.completed', data: { object: unpaid } })
  assert.equal((await purchases()).length, 2, 'unpaid session not fulfilled')
  step('webhook: signed payment fulfilled + emailed; forged signature and unpaid sessions ignored')

  // ── resend link: same answer for everyone, email only to buyers
  const resend = email => fetch(BASE + '/api/resend', { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.0.0.' + Math.floor(Math.random() * 200) }, body: JSON.stringify({ email }) })
  const r1 = await resend('RUTA@example.com'), r2 = await resend('nobody@example.com')
  assert.equal(r1.status, 200); assert.equal(r2.status, 200)
  assert.deepEqual(await r1.json(), await r2.json())
  for (let i = 0; i < 30 && mails.length < 3; i++) await new Promise(r => setTimeout(r, 100))
  await new Promise(r => setTimeout(r, 300))
  assert.equal(mails.length, 3); assert.match(mails[2], /To: ruta@example\.com/i)
  step('resend link: emailed to buyers only, identical answer for unknown emails')

  // ── download limit + bad links + no direct access to the PDF
  const ruta = { headers: { cookie: 'gm_dev=deviceRUTAAAAAAAAAAA' } }
  for (let i = 0; i < 2; i++) assert.equal((await fetch(`${BASE}/parsisiusti/${token}`, ruta)).status, 200)
  assert.equal((await fetch(`${BASE}/parsisiusti/${token}`, ruta)).status, 429, 'limit (3 in this test)')
  assert.equal((await fetch(`${BASE}/parsisiusti/${'x'.repeat(32)}`)).status, 404)
  for (const p of ['/products/giliuko-meniu-lt.pdf', '/../data/products/giliuko-meniu-lt.pdf', '/%2e%2e/products/giliuko-meniu-lt.pdf', '/giliuko-meniu-lt.pdf']) {
    const r = await fetch(BASE + p); assert.notEqual(r.headers.get('content-type'), 'application/pdf', p)
  }
  assert.equal((await fetch(BASE + '/aciu?session_id=cs_test_doesnotexist')).status, 200)
  assert.match(await (await fetch(BASE + '/aciu?session_id=cs_test_doesnotexist')).text(), /Šio užsakymo neradome/)
  step('PDF only through a personal link; download limit; unknown links and orders handled')

  // ── a forwarded link stops working on other devices (2 in this test); admin can reset
  const jonas = (await purchases()).find(p => p.email === 'jonas@example.com').token
  const getAs = (dev, method = 'GET') => fetch(`${BASE}/parsisiusti/${jonas}`, { method, headers: { cookie: `gm_dev=${dev}` } })
  assert.equal((await getAs('deviceAAAAAAAAAAAAAA')).status, 200)
  assert.equal((await getAs('deviceBBBBBBBBBBBBBB')).status, 200)
  const third = await getAs('deviceCCCCCCCCCCCCCC'); assert.equal(third.status, 403); assert.match(await third.text(), /kituose įrenginiuose/)
  assert.equal((await getAs('deviceAAAAAAAAAAAAAA', 'HEAD')).status, 200, 'the buyer\'s own device still works')
  await fetch(BASE + '/admin/reset', { method: 'POST', redirect: 'manual', headers: { ...auth, 'content-type': 'application/x-www-form-urlencoded' }, body: 'token=' + jonas })
  assert.equal((await getAs('deviceCCCCCCCCCCCCCC')).status, 200, 'after admin reset')
  step('a forwarded link only works on the buyer\'s first devices; /admin can reset it')

  // ── admin
  assert.equal((await fetch(BASE + '/admin')).status, 401)
  const adm = await fetch(BASE + '/admin', { headers: { authorization: 'Basic ' + Buffer.from('x:test-pass').toString('base64') } })
  const html = await adm.text()
  assert.equal(adm.status, 200); assert.match(html, /Pirkimai: 2 · 9\.98 €/); assert.match(html, /Įrenginiai/); assert.ok(html.includes('ruta@example.com') && html.includes('jonas@example.com'))
  step('/admin: password, purchases and total')

  // ── the account made by the purchase
  const readable = m => m.replace(/=\n/g, '').replace(/(?:=[0-9A-F]{2})+/g, h => Buffer.from(h.replace(/=/g, ''), 'hex').toString('utf8'))
  const password = m => /Slaptažodis: ([a-z0-9]{10})\n/.exec(readable(m))?.[1]
  const users = async () => Promise.all((await readdir(join(dataDir, 'users'))).filter(f => f.endsWith('.json')).map(async f => JSON.parse(await readFile(join(dataDir, 'users', f), 'utf8'))))
  const pwRuta = password(mails[0]), pwJonas = password(mails[1])
  assert.ok(pwRuta && pwJonas && pwRuta !== pwJonas); assert.equal(password(mails[2]), undefined, 'a resent link never carries a password')
  assert.equal((await users()).length, 2)
  for (const f of await readdir(join(dataDir, 'users'))) assert.ok(!(await readFile(join(dataDir, 'users', f), 'utf8')).includes(pwRuta), 'only a hash is stored')
  assert.ok(!log.includes(pwRuta) && !log.includes(pwJonas), 'passwords never reach the log')
  const post = (path, body, cookie = '', extra = {}) => fetch(BASE + path, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/json', cookie, ...extra }, body: JSON.stringify(body) })
  const session = r => /gm_s=[^;]+/.exec(r.headers.get('set-cookie') || '')?.[0]
  const login = (email, pw) => post('/api/prisijungti', { email, password: pw })
  const wrong = await login('jonas@example.com', 'neteisingas'), unknown = await login('niekas@example.com', 'neteisingas')
  assert.equal(wrong.status, 401); assert.deepEqual(await wrong.json(), await unknown.json())
  const inJonas = session(await login(' Jonas@Example.com ', pwJonas + ' ')); assert.ok(inJonas)
  assert.equal((await fetch(BASE + '/api/as', { headers: { cookie: inJonas.slice(0, -2) + 'xx' } })).status, 401, 'a changed cookie is refused')
  assert.equal((await fetch(BASE + '/api/as')).status, 401)
  assert.equal((await fetch(BASE + '/api/atsijungti', { method: 'POST', body: '{}', headers: { 'content-type': 'text/plain', cookie: inJonas } })).status, 415, 'forms on other sites cannot post here')
  for (const p of ['/paskyra', '/pokalbis', '/paskyra/pdf', '/paskyra/duomenys']) { const r = await fetch(BASE + p, { redirect: 'manual' }); assert.equal(r.status, 303, p); assert.match(r.headers.get('location'), /^\/prisijungti/) }
  step('buying makes an account; its random password is emailed once, stored only as a hash, and logs in')

  // the thank-you page logs the buyer in, but only into an account this purchase made
  const again = 'cs_test_again1'; sessions.set(again, { id: again, payment_status: 'paid', status: 'complete', amount_total: 499, currency: 'eur', metadata: { product: 'giliuko-meniu-lt' }, customer_details: { email: 'jonas@example.com' } })
  const ty = await fetch(`${BASE}/aciu?session_id=${again}`); assert.equal(session(ty), undefined, 'paying with someone else\'s email does not open their account'); assert.match(await ty.text(), /prie jūsų paskyros/)
  await new Promise(r => setTimeout(r, 300)); assert.equal(password(mails.at(-1)), undefined); assert.match(readable(mails.at(-1)), /įprastu slaptažodžiu/); assert.equal((await users()).length, 2)
  step('a second purchase keeps the same account and password, and never logs a stranger in')

  // ── a visitor without an account: the quiz stays in the browser, then the offer, then the answers move into the account
  {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 780 } }), v = await ctx.newPage(), sent = []
    v.on('pageerror', e => errors.push('visitor: ' + e.message)); v.on('request', r => { if (r.method() === 'POST') sent.push(r.url() + (r.postData() || '')) })
    await v.goto(BASE + '/'); assert.equal(await v.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false)
    assert.ok(await v.isVisible('.top__quiz')); await v.click('.start__opts a[href$="miegas"]'); await v.waitForSelector('[name=t]')
    const go = () => v.click('button[type=submit]')
    await v.fill('[name=t]', 'Liepa'); await go(); await v.selectOption('[name=y]', String(new Date().getFullYear() - 1)); await v.selectOption('[name=m]', '01'); await go()
    for (let i = 2; i < 19; i++) { const h = await v.textContent('#stage h1'); await v.click('[data-skip]'); await v.waitForFunction(h => document.querySelector('#stage h1').textContent !== h, h) }
    assert.ok(await v.isChecked('[value=miegas]'), 'the answer tapped on the home page is kept'); await go()
    await v.waitForSelector('#offer:not([hidden])'); assert.ok(await v.locator('#asks li').count() > 0); assert.match(await v.textContent('#offer'), /4,99/)
    assert.deepEqual(sent, [], 'nothing about the child leaves the browser')
    assert.equal(await v.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false)
    await v.click('#buyBtn'); assert.match(await v.textContent('#buyStatus'), /sutikimą/); await v.check('#consent')
    const [co] = await Promise.all([v.waitForRequest(r => r.url().endsWith('/api/checkout')), v.click('#buyBtn')]); assert.ok(!co.postData().includes('Liepa'))
    await v.waitForTimeout(500)
    const id = 'cs_test_visitor1'; sessions.set(id, { id, payment_status: 'paid', status: 'complete', amount_total: 499, currency: 'eur', metadata: { product: 'giliuko-meniu-lt' }, customer_details: { email: 'liepa@example.com' } })
    await v.goto(`${BASE}/aciu?session_id=${id}`); await v.waitForFunction(() => /atsakymai išsaugoti/.test(document.querySelector('.next').textContent))
    const liepa = async () => (await users()).find(u => u.email === 'liepa@example.com')
    let u = await liepa(); assert.equal(u.children.length, 1); assert.equal(u.children[0].answers.vardas, 'Liepa'); assert.deepEqual(u.children[0].answers.tikslas.v, ['miegas']); assert.ok(u.consent.at)
    assert.equal(await v.evaluate(() => localStorage.getItem('gm-quiz')), null)
    await v.click('.next a'); await v.waitForSelector('.asks button')
    // the same answers saved twice at once still make one child
    const twice = await v.evaluate(() => Promise.all([1, 2].map(() => fetch('/api/vaikas', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: 'abc', consent: true, answers: { vardas: 'Jonukas', gimimas: '2025-03' } }) }).then(r => r.json()).then(o => o.child.id))))
    assert.equal(twice[0], twice[1]); assert.equal((await liepa()).children.length, 2)
    // without agreeing before buying, nothing is saved until they do it themselves
    await v.evaluate(() => localStorage.setItem('gm-quiz', JSON.stringify({ done: true, at: 0, key: 'k3', saved: Date.now(), answers: { vardas: 'Ugnė', gimimas: '2024-05' } })))
    await v.goto(BASE + '/paskyra'); await v.waitForSelector('.kid'); assert.equal((await liepa()).children.length, 2)
    // a new chat for another child, from the chat page
    await v.goto(BASE + '/pokalbis'); await v.waitForSelector('.kids [aria-current]'); await v.click('.kids a'); await v.waitForSelector('[data-fresh]'); assert.match(await v.textContent('#stage'), /Ugnė/); await go()
    await v.click('.stage__nav a[href^="/pokalbis"]'); await v.waitForSelector('.asks button'); assert.equal(await v.textContent('.kids [aria-current]'), 'Ugnė')
    await v.fill('#text', 'Sveiki'); await v.click('#send'); await v.waitForFunction(() => document.querySelectorAll('.say').length === 3 && !document.querySelector('#send').disabled)
    await v.click('.kids button:has-text("Liepa")'); await v.waitForFunction(() => /Liepa/.test(document.querySelector('#about').textContent) && document.querySelectorAll('.say').length === 1)
    assert.equal(await v.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false)
    // a tiny baby: no food questions in the quiz or the chat, and Giliukas is told so
    const nb = new Date(); nb.setMonth(nb.getMonth() - 1)
    await v.goto(BASE + '/klausimynas'); await v.waitForSelector('form.intro'); await go(); await v.fill('[name=t]', 'Tauras'); await go()
    await v.selectOption('[name=y]', String(nb.getFullYear())); await v.selectOption('[name=m]', String(nb.getMonth() + 1).padStart(2, '0')); await go()
    const seen = []; for (;;) { const h = await v.textContent('#stage h1'); if (/Ačiū/.test(h)) break; seen.push(h); if (await v.locator('[data-skip]').count()) await v.click('[data-skip]'); await v.waitForFunction(h => document.querySelector('#stage h1').textContent !== h, h) }
    assert.ok(seen.length > 10 && !seen.some(h => /kietu maistu|kartą per savaitę|dantukus/.test(h)), 'questions that make no sense for a newborn are passed over')
    assert.ok(!/druskos|išrankus/i.test(await v.textContent('.tips')))
    await v.click('.stage__nav a[href^="/pokalbis"]'); await v.waitForSelector('.asks button')
    const first = await v.locator('.asks button').allTextContents(); assert.equal(first.length, 4); assert.match(first.join(' '), /miego ritmas/); assert.match(first.join(' '), /kalbėtis su tokiu mažu/); assert.ok(!/vakarien|meniu|pagardinti|recept/i.test(first.join(' ')), first.join(' | '))
    await v.click('.asks button'); await v.waitForFunction(() => document.querySelectorAll('.say').length === 3 && !document.querySelector('#send').disabled)
    const told = aiCalls.filter(c => c.stream).at(-1).system[1].text; assert.match(told, /only needs breast milk or formula/); assert.match(told, /Juodai baltos kortelės/); assert.match(aiCalls.at(-1).system, /No solid food, recipes/)
    // what to do together: opens at the child's age
    await v.click('.bar nav a[href="/veiklos"]'); await v.waitForSelector('.plays li'); await v.goto(`${BASE}/veiklos?vaikas=${(await liepa()).children.at(-1).id}`); await v.waitForSelector('.plays li')
    assert.match(await v.textContent('#ages [aria-current]'), /Iki 3 mėn.*Tauras/); assert.match(await v.textContent('.plays'), /Juodai baltos/)
    for (const id of ['4', '7', '12', '24', '36']) { await v.click(`#ages [data-id="${id}"]`); assert.ok(await v.locator('.plays li svg').count() >= 12, id); assert.equal(await v.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false) }
    // home screen app
    const man = await (await fetch(BASE + '/app.webmanifest')).json(); assert.equal(man.display, 'standalone'); for (const i of man.icons) assert.equal((await fetch(BASE + i.src)).status, 200)
    assert.match(await (await fetch(BASE + '/telefone')).text(), /Add to Home Screen/)
    u = await liepa(); assert.deepEqual(Object.keys(u.chats), [u.children[2].id, u.children[3].id], 'each child has a separate chat')
    await ctx.close()
    for (let i = 0; i < 30 && !mails.some(m => m.includes('liepa@example.com')); i++) await new Promise(r => setTimeout(r, 100))
    await rm(join(dataDir, 'users', u.id + '.json'))
  }
  step('a visitor takes the quiz without an account, buys, and the answers are saved in the new account by themselves; separate chats per child')

  // ── the quiz, on a phone, as the buyer who just paid (already logged in from the thank-you page)
  await page.goto(BASE + '/klausimynas')
  await page.click('button[type=submit]'); assert.match(await page.textContent('.msg'), /sutikimą/)
  await page.check('[name=c]'); await page.click('button[type=submit]')
  await page.fill('[name=t]', 'Ąžuolas'); await page.click('button[type=submit]')
  const born = new Date(); born.setMonth(born.getMonth() - 9)
  await page.click('button[type=submit]'); assert.match(await page.textContent('.msg'), /metus ir mėnesį/)
  await page.selectOption('[name=y]', String(born.getFullYear())); await page.selectOption('[name=m]', String(born.getMonth() + 1).padStart(2, '0')); await page.click('button[type=submit]')
  const pick = async (...v) => { for (const x of v) await page.click(`.opt:has([value="${x}"])`) }, nextQ = () => page.click('button[type=submit]'), at = t => page.waitForFunction(t => document.querySelector('#stage h1')?.textContent.includes(t), t)
  await at('laiku'); await pick('laiku'); await new Promise(r => setTimeout(r, 600)); await at('laiku'); await nextQ(); await at('pieną') // a tap only selects; Toliau moves on
  await pick('negeria', 'mamos'); assert.equal(await page.isChecked('[value=negeria]'), false, '"none" and an answer exclude each other'); await nextQ()
  await at('kietu'); await page.reload(); await page.check('[name=c]'); assert.match(await page.textContent('button[type=submit]'), /Tęsti/); await nextQ(); await at('kietu') // a reload loses nothing
  await pick('tyres'); await nextQ(); await at('valgo?'); await pick('isrankus'); await nextQ(); await at('bent kartą'); await pick('darzoves', 'kruopas'); await nextQ()
  await at('alergijų'); await pick('kiausiniai'); await page.fill('[name=other]', 'braškės'); await nextQ()
  await at('ypatumų'); assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false)
  for (let i = 8; i < 20; i++) { const h = await page.textContent('#stage h1'); await page.click('[data-skip]'); if (i < 19) await page.waitForFunction(h => document.querySelector('#stage h1').textContent !== h, h) }
  await at('Ačiū!'); const tipsText = await page.textContent('.tips')
  assert.match(tipsText, /kiaušiniai, braškės/); assert.match(tipsText, /medaus/)
  const rutaU = (await users()).find(u => u.email === 'ruta@example.com'), kidId = rutaU.children[0].id
  assert.equal(rutaU.children[0].answers.vardas, 'Ąžuolas'); assert.ok(rutaU.consent.at); assert.equal(rutaU.children[0].answers.miegas, undefined)
  step('quiz: consent first, 20 questions, skipping, reload, advice from the answers')

  // ── the chat sees the answers
  await page.click('.stage__nav a.btn'); await page.waitForSelector('.asks button')
  await page.click('.bar nav a[href="/"]'); await page.waitForURL(BASE + '/'); assert.match(await page.textContent('.top__login'), /Mano paskyra/); await page.goBack(); await page.waitForSelector('.asks button') // the home page is one tap away
  const ask = async t => { const n = await page.locator('.say').count(); await page.fill('#text', t); await page.click('#send'); await page.waitForFunction(n => document.querySelectorAll('.say').length === n + 2 && !document.querySelector('#send').disabled, n); return page.locator('.say').last() }
  let a1 = await ask('Ką gaminti? Jis negali žuvies')
  assert.match(await a1.innerHTML(), /<strong>Giliuko lietinius<\/strong>, jie greiti/); assert.equal(await a1.locator('img').count(), 0, 'no HTML from the AI'); assert.equal(await a1.locator('li').count(), 2)
  assert.match(await page.textContent('.saved'), /Alergija žuviai/)
  const main = aiCalls.filter(c => c.stream).at(-1), sys = main.system[1].text
  assert.match(sys, /Ąžuolas/); assert.match(sys, /9 mėnesiai/); assert.match(sys, /Kiaušiniai, braškės/); assert.match(sys, /Alergija žuviai/); assert.match(main.system[0].text, /recipes is not available/); assert.ok(main.system[0].cache_control)
  assert.ok(!JSON.stringify(aiCalls).includes('ruta@example.com'), 'the email never goes to the AI')
  step('chat: streams an answer built on the quiz answers, remembers a new allergy, shows no raw HTML')
  a1 = await ask('Kaip padaryti saldžiai?'); assert.equal((await a1.textContent()).trim(), 'Tiks košė su trintu bananu, be medaus.'); assert.match(aiCalls.at(-1).system, /no honey/)
  step('chat: an answer that breaks a rule (honey before 12 months) is corrected')
  const streams = aiCalls.filter(c => c.stream).length
  a1 = await ask('Jis prarijo bateriją!'); assert.match(await a1.textContent(), /^Skambinkite 112/); assert.match(await a1.getAttribute('class'), /sos/); assert.equal(aiCalls.filter(c => c.stream).length, streams, 'the AI does not answer emergencies')
  assert.equal((await users()).find(u => u.email === 'ruta@example.com').usage.today, 2, 'an emergency does not use up a message')
  step('chat: an emergency gets the fixed "call 112" answer')
  await page.reload(); await page.waitForSelector('.say--sos'); assert.equal(await page.locator('.say').count(), 7)
  aiDown = true; await page.fill('#text', 'Labas'); await page.click('#send'); await page.waitForSelector('.fail'); assert.match(await page.textContent('.fail'), /užsiėmęs/); assert.equal(await page.inputValue('#text'), 'Labas', 'the message is not lost'); aiDown = false
  await new Promise(r => setTimeout(r, 100)); assert.equal((await users()).find(u => u.email === 'ruta@example.com').usage.today, 2, 'a failed answer is not counted')
  step('chat: history is kept; when the AI is down the message stays and is not counted')

  // limits, and nobody reaches someone else's child
  assert.equal((await post('/api/pokalbis', { id: kidId, text: 'Labas' }, inJonas)).status, 404)
  assert.equal((await fetch(`${BASE}/api/pokalbis?vaikas=${kidId}`, { headers: { cookie: inJonas } })).status, 404)
  assert.equal((await post('/api/vaikas', { id: kidId, answers: { vardas: 'X' } }, inJonas)).status, 404)
  assert.equal((await post('/api/vaikas', { answers: { vardas: 'Ona', gimimas: '2025-01' } }, inJonas)).status, 400, 'no consent, nothing saved')
  const ona = (await (await post('/api/vaikas', { consent: true, answers: { vardas: 'Ona', gimimas: '2025-01', miegas: 'nesąmonė' } }, inJonas)).json()).child; assert.equal(ona.answers.miegas, undefined)
  for (let i = 0; i < 6; i++) assert.match(await (await post('/api/pokalbis', { id: ona.id, text: 'Labas' }, inJonas)).text(), /event: done/)
  const over = await post('/api/pokalbis', { id: ona.id, text: 'Labas' }, inJonas); assert.equal(over.status, 429); assert.match((await over.json()).error, /112/)
  step('daily limit; other people\'s children stay private')

  // ── the recipe text, uploaded by the owner
  assert.equal((await fetch(BASE + '/admin/receptai', { method: 'PUT', body: 'x'.repeat(500) })).status, 401)
  assert.equal((await fetch(BASE + '/admin/receptai', { method: 'PUT', headers: auth, body: 'per trumpas' })).status, 400)
  assert.equal((await fetch(BASE + '/admin/receptai', { method: 'PUT', headers: auth, body: 'RECEPTAS 1 Slaptas bandomasis receptas. '.repeat(10) })).status, 200)
  await page.reload(); await page.waitForSelector('.say--sos'); await ask('Koks receptas?'); assert.match(aiCalls.filter(c => c.stream).at(-1).system[0].text, /Slaptas bandomasis/)
  step('Giliukas reads the recipes the owner uploads')

  // ── account page: change one answer, forget a fact, change the password
  await page.goto(BASE + '/paskyra'); await page.waitForSelector('.kid'); assert.match(await page.textContent('.notice'), /atsiųstą slaptažodį/)
  await page.click('summary:has-text("Klausimyno atsakymai")'); await page.click('[aria-label="Keisti: Miegas per parą"]'); await at('per parą'); await pick('12_14'); await nextQ(); await page.waitForSelector('.kid')
  const k2 = (await users()).find(u => u.email === 'ruta@example.com').children[0]; assert.equal(k2.answers.miegas, '12_14'); assert.equal(k2.answers.vardas, 'Ąžuolas', 'the other answers stay')
  await page.click('summary:has-text("įsiminė")'); await page.click('[data-fact]'); await page.waitForFunction(() => !document.querySelector('.facts li')); assert.equal((await users()).find(u => u.email === 'ruta@example.com').children[0].facts.length, 0)
  const other = session(await login('ruta@example.com', pwRuta))
  await page.fill('#pw [name=password]', 'trumpas'); await page.click('#pw button'); await page.waitForFunction(() => /bent 8/.test(document.querySelector('#pw .msg').textContent))
  await page.fill('#pw [name=password]', 'mano slaptas žodis 1'); await Promise.all([page.waitForNavigation(), page.click('#pw button')]); await page.waitForSelector('#pw [name=current]')
  assert.equal((await fetch(BASE + '/api/as', { headers: { cookie: other } })).status, 401, 'other devices are logged out')
  assert.equal((await login('ruta@example.com', pwRuta)).status, 401); assert.equal((await login('ruta@example.com', 'mano slaptas žodis 1')).status, 200)
  await page.fill('#pw [name=current]', 'blogas'); await page.fill('#pw [name=password]', 'dar kitas slaptas'); await page.click('#pw button'); await page.waitForFunction(() => /neteisingas/.test(document.querySelector('#pw .msg').textContent))
  const [bookDl] = await Promise.all([page.waitForEvent('download'), page.click('a[href="/paskyra/pdf"]')]); assert.equal(bookDl.suggestedFilename(), 'Giliuko-meniu.pdf')
  const mine = await (await page.request.get(BASE + '/paskyra/duomenys')).text(); assert.ok(mine.includes('Ąžuolas') && !mine.includes('scrypt'))
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false)
  step('account: edit an answer, forget a fact, change the password, download the book and the data')

  // ── forgotten password, also for someone who bought before accounts existed
  const n0 = mails.length; await rm(join(dataDir, 'users', (await users()).find(u => u.email === 'jonas@example.com').id + '.json'))
  const f1 = await post('/api/pamirsau', { email: 'ruta@example.com' }), f2 = await post('/api/pamirsau', { email: 'nera@example.com' }); assert.deepEqual(await f1.json(), await f2.json())
  for (let i = 0; i < 30 && mails.length < n0 + 1; i++) await new Promise(r => setTimeout(r, 100))
  await new Promise(r => setTimeout(r, 200)); assert.equal(mails.length, n0 + 1)
  const link = /http\S+slaptazodis\?kodas=\S+/.exec(readable(mails.at(-1)))[0]
  await page.click('#out'); await page.waitForURL(BASE + '/'); assert.match(await page.textContent('.top__login'), /Prisijungti/)
  await page.goto(link); assert.ok(!page.url().includes('kodas')); await page.fill('[name=password]', 'visai naujas 22'); await page.click('button[type=submit]'); await page.waitForURL(/paskyra/)
  assert.equal((await post('/api/slaptazodis', { code: link.split('kodas=')[1], password: 'dar kartą tas pats' })).status, 400, 'the link works once')
  step('forgotten password: emailed link, works once, same answer for unknown emails')

  // ── admin sends a new login; account deletion
  const before = mails.length, rt = (await purchases()).find(p => p.email === 'ruta@example.com').token
  const al = await fetch(BASE + '/admin/prisijungimas', { method: 'POST', redirect: 'manual', headers: { ...auth, 'content-type': 'application/x-www-form-urlencoded' }, body: 'token=' + rt }); assert.match(al.headers.get('location'), /sent/)
  assert.equal(mails.length, before + 1); const pw3 = password(mails.at(-1)); assert.equal((await login('ruta@example.com', pw3)).status, 200)
  const admin2 = await (await fetch(BASE + '/admin', { headers: auth })).text(); assert.match(admin2, /įjungtas/); assert.match(admin2, /vaikų: 1/); assert.ok(!admin2.includes('Ąžuolas'), 'the owner does not see children\'s data')
  const c3 = session(await login('ruta@example.com', pw3)); assert.equal((await post('/api/paskyra/istrinti', {}, c3)).status, 200)
  assert.equal((await users()).some(u => u.email === 'ruta@example.com'), false); assert.equal((await fetch(BASE + '/api/as', { headers: { cookie: c3 } })).status, 401)
  step('admin can email a new login; deleting the account removes the child\'s answers and chats')
  for (let i = 0; i < 9; i++) await login('kazkas@example.com', 'spelioju' + i)
  assert.equal((await login('kazkas@example.com', 'x')).status, 429); step('password guessing is stopped')

  // ── other pages
  for (const p of ['/taisykles']) assert.equal((await fetch(BASE + p)).status, 200)
  const home = await (await fetch(BASE + '/')).text()
  assert.match(home, /\/css\/site\.css\?v=[a-f0-9]{10}/, 'own files fingerprinted')
  step('terms page; fingerprinted CSS/JS')

  assert.deepEqual(errors, []); step('no JavaScript errors')
  console.log('\nALL PASSED')
} catch (e) {
  console.error('\nFAILED:', e); console.error(log.slice(-2500)); process.exitCode = 1
} finally {
  await browser.close(); server.kill(); smtp.close(); fake.close(); ai.close(); await rm(dataDir, { recursive: true, force: true })
}
