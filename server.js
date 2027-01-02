// Giliuko meniu: landing page, Stripe Checkout (one-time), PDF delivery by personal link + email,
// and the buyer's account (made at purchase) with the quiz and the chat with Giliukas (lib/app.js).
import { createServer } from 'node:http'
import { readFile, stat, writeFile, rename, mkdir } from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { join, extname, normalize } from 'node:path'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { createCheckout, getCheckout, sendReceipt, verifyWebhook, stripeReady } from './lib/stripe.js'
import { createStore } from './lib/store.js'
import { sendLink, sendLogin, sendReset, mailReady } from './lib/mail.js'
import { createAccounts } from './lib/accounts.js'
import { sessionSecret } from './lib/auth.js'
import { createApp } from './lib/app.js'
import { chatReady, MODEL } from './lib/claude.js'

const ROOT = new URL('.', import.meta.url).pathname
const PUBLIC = join(ROOT, 'public')
const env = process.env
const PORT = Number(env.PORT || 3000)
const DATA_DIR = env.DATA_DIR || join(ROOT, 'data')
const BASE_URL = (env.BASE_URL || `http://localhost:${PORT}`).replace(/\/$/, '')
const PRICE_CENTS = Number(env.PRICE_CENTS || 499)
// The PDF is not in the (public) repo: it's uploaded once on /admin and kept on the persistent volume.
const PRODUCT = { key: 'giliuko-meniu-lt', name: 'Giliuko meniu, receptų knygelė (PDF)', file: join(DATA_DIR, 'products', 'giliuko-meniu-lt.pdf'), download: 'Giliuko-meniu.pdf' }
const productInfo = () => stat(PRODUCT.file).catch(() => null)
const MAX_DOWNLOADS = Number(env.MAX_DOWNLOADS || 30)
const MAX_DEVICES = Number(env.MAX_DEVICES || 3) // a personal link works in this many browsers; a forwarded link stops there
const store = createStore(DATA_DIR)
const accounts = createAccounts(DATA_DIR)
const LOGIN_URL = `${BASE_URL}/prisijungti`
// the recipe text Giliukas reads: paid content, uploaded on /admin like the PDF
const BOOK_TEXT = join(DATA_DIR, 'products', 'receptai.txt')
const CHAT_DAILY = Number(env.CHAT_DAILY_LIMIT || 30), CHAT_MONTHLY = Number(env.CHAT_MONTHLY_LIMIT || 300)

const priceText = (PRICE_CENTS / 100).toFixed(2).replace('.', ',') + ' €'
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const SECURITY = { 'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin', 'x-frame-options': 'DENY', 'permissions-policy': 'camera=(), microphone=(), geolocation=()' }
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json' }

// ── page templates: {{PRICE}} etc. filled from settings; own file links get ?v=<content hash> so redeploys never mix old and new files
const vars = {
  PRICE: priceText, BASE_URL, CHAT_DAILY: String(CHAT_DAILY), CHAT_MONTHLY: String(CHAT_MONTHLY),
  CONTACT_EMAIL: esc(env.CONTACT_EMAIL || ''),
  // optional: only shown if CONTACT_EMAIL is set
  HELP: env.CONTACT_EMAIL ? `Jei kilo problemų, parašykite mums ir padėsime: <a href="mailto:${esc(env.CONTACT_EMAIL)}">${esc(env.CONTACT_EMAIL)}</a>` : '',
  FOOT_CONTACT: env.CONTACT_EMAIL ? `<a href="mailto:${esc(env.CONTACT_EMAIL)}">${esc(env.CONTACT_EMAIL)}</a> · ` : '',
  CONTACT_LINK: env.CONTACT_EMAIL ? ` el. paštu <a href="mailto:${esc(env.CONTACT_EMAIL)}">${esc(env.CONTACT_EMAIL)}</a>` : '',
}
const cache = new Map()
async function template(name) {
  if (cache.has(name)) return cache.get(name)
  let html = await readFile(join(PUBLIC, name), 'utf8')
  // the chat is only mentioned on the shop pages when it works
  html = html.replace(/<!--CHAT-->([\s\S]*?)<!--\/CHAT-->/g, chatReady() ? '$1' : '')
  html = html.replace(/<!--NOCHAT-->([\s\S]*?)<!--\/NOCHAT-->/g, chatReady() ? '' : '$1')
  html = html.replace(/\{\{(\w+)\}\}/g, (m, k) => vars[k] ?? m)
  const refs = [...new Set([...html.matchAll(/(?:src|href)="(\/(?:css|js|img)\/[^"?#]+)"/g)].map(m => m[1]))]
  for (const r of refs) {
    try { const h = createHash('sha1').update(await readFile(join(PUBLIC, r))).digest('hex').slice(0, 10); html = html.replaceAll(`"${r}"`, `"${r}?v=${h}"`) } catch {}
  }
  cache.set(name, html)
  return html
}
// a visitor closing the tab mid-download is normal; anything else is logged, never fatal
const stream = (file, res) => pipeline(createReadStream(file), res).catch(e => { if (e.code !== 'ERR_STREAM_PREMATURE_CLOSE') console.error('stream failed:', e.message) })
const later = promise => { promise.catch(e => console.error('save failed:', e.message)) }
const sendHtml = (res, html, status = 200, extra = {}) => { html = html.replaceAll('{{YEAR}}', String(new Date().getFullYear())); res.writeHead(status, { 'content-type': TYPES['.html'], 'cache-control': 'no-cache', ...SECURITY, ...extra }); res.end(html) }
// the buyer's link, remembered in this browser so a later visit offers the download again
const ownedCookie = token => ({ 'set-cookie': `gm_dl=${token}; Path=/; Max-Age=31536000; SameSite=Lax; HttpOnly${BASE_URL.startsWith('https:') ? '; Secure' : ''}` })
const deviceId = req => (/(?:^|;\s*)gm_dev=([A-Za-z0-9_-]{16,64})/.exec(req.headers.cookie || '') || [])[1]
const deviceCookie = id => `gm_dev=${id}; Path=/; Max-Age=31536000; SameSite=Lax; HttpOnly${BASE_URL.startsWith('https:') ? '; Secure' : ''}`
const cookieToken = req => (/(?:^|;\s*)gm_dl=([A-Za-z0-9_-]{20,64})/.exec(req.headers.cookie || '') || [])[1]
const ownedBanner = token => `<div class="owned" id="owned" role="dialog" aria-labelledby="ownedTitle">
  <button class="owned__x" type="button" aria-label="Uždaryti">×</button>
  <img class="owned__art" src="/img/acornHero.webp" alt="" width="420" height="455">
  <div class="owned__txt"><p class="owned__t" id="ownedTitle">Sveiki sugrįžę!</p><p class="owned__p">Jūsų „Giliuko meniu“ PDF laukia jūsų.</p></div>
  <a class="btn" href="/parsisiusti/${esc(token)}">Atsisiųsti PDF</a></div>`
const json = (res, status, obj, extra = {}) => { res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...SECURITY, ...extra }); res.end(JSON.stringify(obj)) }

async function body(req, max = 64 * 1024) {
  const chunks = []; let size = 0
  for await (const c of req) { size += c.length; if (size > max) throw Object.assign(new Error('too large'), { code: 413 }); chunks.push(c) }
  return Buffer.concat(chunks).toString('utf8')
}
async function jsonBody(req) {
  const text = await body(req)
  try { const o = JSON.parse(text || '{}'); return o && typeof o === 'object' ? o : {} } catch { return {} }
}
// behind Coolify's proxy the real visitor address is the last X-Forwarded-For entry (earlier ones can be faked)
const clientIp = req => (req.headers['x-forwarded-for']?.split(',').at(-1) || req.socket.remoteAddress || '').trim()
const buckets = new Map()
function limited(key, max, windowMs) {
  const now = Date.now(), list = (buckets.get(key) || []).filter(t => now - t < windowMs)
  list.push(now); buckets.set(key, list)
  if (buckets.size > 10000) for (const [k, v] of buckets) if (!v.some(t => now - t < 3600e3)) buckets.delete(k)
  return list.length > max
}
const linkFor = p => `${BASE_URL}/parsisiusti/${p.token}`

// in the background, so a slow mail server never keeps the buyer waiting; tries again after 1 and 10 minutes
// (a new account's password is only kept in memory until the email is out; after that only its hash exists)
async function emailLink(p, account, waits = [60e3, 600e3]) {
  const status = await sendLink(p.email, [linkFor(p)], account)
  await store.update(p, { email_status: status })
  if (status === 'failed' && waits.length) setTimeout(() => later(emailLink(p, account, waits.slice(1))), waits[0]).unref()
}

// ── the first purchase makes an account with a random password, emailed together with the PDF
const opening = new Map()
async function openAccount(p) {
  let account
  try {
    const a = await accounts.ensure(p.email, p.name)
    account = { url: LOGIN_URL, ...(a.created ? { password: a.password } : {}) }
    await store.update(p, { account: a.user.id, account_new: a.created })
  } catch (e) { console.error('account failed:', e.message) } // the book is still delivered; "Pamiršau slaptažodį" makes the account later
  later(emailLink(p, account))
}

// ── a paid Checkout Session becomes a purchase (once), and the link is emailed (once)
async function fulfill(session) {
  const paid = session.payment_status === 'paid' || session.payment_status === 'no_payment_required'
  if (!paid || session.metadata?.product !== PRODUCT.key) return null
  const email = (session.customer_details?.email || session.customer_email || '').toLowerCase()
  const preset = /^[A-Za-z0-9_-]{20,64}$/.test(session.metadata?.token || '') ? session.metadata.token : undefined
  const { purchase, created } = await store.addOnce(session.id, {
    ...(preset ? { token: preset } : {}), product: PRODUCT.key, email, name: session.customer_details?.name || '',
    amount: session.amount_total ?? null, currency: session.currency || 'eur', consent: session.metadata?.consent || '',
  })
  if (created && email) opening.set(purchase.session, openAccount(purchase).finally(() => setTimeout(() => opening.delete(purchase.session), 60e3).unref()))
  await opening.get(purchase.session) // the thank-you page may arrive while the webhook is still making the account
  // Stripe's own receipt carries the download link (payment description), so buyers get it even without SMTP
  const pi = typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id
  if (created && email && pi && env.STRIPE_RECEIPTS !== 'false')
    later(sendReceipt(pi, email).then(() => 'sent', e => 'failed: ' + e.message).then(s => store.update(purchase, { receipt_status: s })))
  return purchase
}

const thanks = async (state, p) => (await template('aciu.html'))
  .replace('<!--STATE-->', state === 'paid'
    ? `<p class="lead">Mokėjimas gautas, ačiū!</p><a class="btn btn--big" href="/parsisiusti/${esc(p.token)}">Atsisiųsti PDF</a>
       <p class="small">${p.email && mailReady && p.email_status !== 'failed' ? `Nuorodą taip pat siunčiame el. paštu <b>${esc(p.email)}</b>. ` : ''}Nuoroda asmeninė. Išsaugokite ją, kad galėtumėte atsisiųsti dar kartą.</p>
       ${p.account ? `<div class="next"${mailReady ? ' data-mail' : ''}${chatReady() ? ' data-chat' : ''}><h2>${p.account_new ? 'Jūsų paskyra jau paruošta' : 'Knyga pridėta prie jūsų paskyros'}</h2>
         <p>${p.account_new ? `Papasakokite apie savo vaiką${chatReady() ? ', ir Giliukas, mūsų DI pagalbininkas, patars pagal jo amžių ir poreikius' : ' ir gaukite pirmuosius patarimus pagal jo amžių'}. Užtruksite apie 3 minutes.${mailReady ? ' Slaptažodį atsiuntėme el. paštu.' : ''}` : 'Prisijunkite su savo įprastu slaptažodžiu.'}</p>
         <a class="btn btn--line" href="${p.account_new ? '/klausimynas' : '/paskyra'}">${p.account_new ? 'Pradėti klausimyną' : 'Atidaryti paskyrą'}</a></div>` : ''}`
    : state === 'pending'
      ? `<p class="lead">Laukiame mokėjimo patvirtinimo.</p><p class="small">Kai tik banko mokėjimas bus patvirtintas, atsisiuntimo nuorodą atsiųsime el. paštu. Šį puslapį galite atnaujinti po kelių minučių.</p>`
      : `<p class="lead">Šio užsakymo neradome.</p><p class="small">Jei sumokėjote, nuorodą rasite el. laiške. Jo neradote? <a href="/#nuoroda">Atsiųskite nuorodą dar kartą</a>.</p>`)

async function sendStatic(req, res, path, versioned) {
  let name; try { name = decodeURIComponent(path) } catch { name = '/404' }
  const file = normalize(join(PUBLIC, name.replaceAll('\0', '')))
  if (!file.startsWith(PUBLIC + '/')) { res.writeHead(403); return res.end() }
  let info
  try { info = await stat(file) } catch { info = null }
  if (!info?.isFile() || extname(file) === '.html') return sendHtml(res, (await template('404.html')), 404)
  res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'content-length': info.size, 'cache-control': versioned ? 'public, max-age=31536000, immutable' : 'public, max-age=3600', ...SECURITY })
  if (req.method === 'HEAD') return res.end()
  await stream(file, res)
}

function adminAllowed(req) {
  if (!env.ADMIN_PASSWORD) return false
  const m = /^Basic (.+)$/.exec(req.headers.authorization || '')
  if (!m) return false
  const pass = Buffer.from(m[1], 'base64').toString().split(':').slice(1).join(':')
  const a = createHash('sha256').update(pass).digest(), b = createHash('sha256').update(env.ADMIN_PASSWORD).digest()
  return timingSafeEqual(a, b)
}

const app = createApp({
  accounts, secret: sessionSecret(DATA_DIR), secure: BASE_URL.startsWith('https:'), dailyLimit: CHAT_DAILY, monthlyLimit: CHAT_MONTHLY, bookFile: BOOK_TEXT,
  hasBought: async email => (await store.byEmail(email)).length > 0,
  sendReset: (email, code) => sendReset(email, `${BASE_URL}/slaptazodis?kodas=${code}`),
  // the logged-in owner's download: not tied to a number of browsers
  sendPdf: async res => {
    const info = await productInfo()
    if (!info) return sendHtml(res, await template('404.html'), 404)
    res.writeHead(200, { 'content-type': 'application/pdf', 'content-length': info.size, 'content-disposition': `attachment; filename="${PRODUCT.download}"`, 'cache-control': 'private, no-store', ...SECURITY })
    await stream(PRODUCT.file, res)
  },
  helpers: { json, jsonBody, sendHtml, template, clientIp, limited, later },
})

const server = createServer(async (req, res) => {
  let url
  try { url = new URL('http://x' + (req.url.startsWith('/') ? req.url : '/')) } catch { res.writeHead(400); return res.end() }
  const path = url.pathname, page = req.method === 'GET' || req.method === 'HEAD'
  try {
    if (path === '/health') return json(res, 200, { ok: true })
    if (page && (path === '/' || path === '/index.html')) {
      const t = cookieToken(req), mine = t && await store.byToken(t)
      return sendHtml(res, (await template('index.html')).replace('<!--OWNED-->', mine ? ownedBanner(mine.token) : '').replaceAll('<!--LOGIN-->', await app.current(req) ? 'Mano paskyra' : 'Prisijungti'))
    }
    if (await app.handle(req, res, path, url)) return
    if (page && path === '/telefone') return sendHtml(res, await template('telefone.html')) // home screen guide
    if (page && path === '/taisykles') return sendHtml(res, await template('taisykles.html'))

    // start a purchase
    if (path === '/api/checkout' && req.method === 'POST') {
      if (limited('co:' + clientIp(req), 10, 600e3)) return json(res, 429, { error: 'Per daug bandymų. Pabandykite po kelių minučių.' })
      const b = await jsonBody(req)
      if (b.consent !== true) return json(res, 400, { error: 'Pažymėkite sutikimą, kad PDF būtų pateiktas iš karto.' })
      if (!stripeReady() || !(await productInfo())) return json(res, 503, { error: 'Pirkimas laikinai neveikia. Pabandykite vėliau.' })
      const consentAt = new Date().toISOString()
      const token = randomBytes(24).toString('base64url') // becomes the buyer's link once paid; unpaid it opens nothing
      const session = await createCheckout({
        mode: 'payment',
        line_items: { 0: env.STRIPE_PRICE_ID ? { price: env.STRIPE_PRICE_ID, quantity: 1 } : { quantity: 1, price_data: { currency: 'eur', unit_amount: PRICE_CENTS, product_data: { name: PRODUCT.name } } } },
        success_url: `${BASE_URL}/aciu?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${BASE_URL}/#pirkti`,
        locale: 'lt',
        allow_promotion_codes: 'true',
        metadata: { product: PRODUCT.key, consent: `digital-content-immediate ${consentAt}`, token },
        payment_intent_data: { description: `${PRODUCT.name}. Atsisiųskite čia: ${BASE_URL}/parsisiusti/${token}` },
        ...(env.STRIPE_INVOICES === 'true' ? { invoice_creation: { enabled: 'true' } } : {}),
        custom_text: { submit: { message: 'Apmokėjus PDF bus pateiktas iš karto. Sutikote, kad dėl to prarandate teisę atsisakyti sutarties per 14 dienų.' } },
      })
      return json(res, 200, { url: session.url })
    }

    // Stripe tells us about payments (also covers buyers who close the tab before the thank-you page)
    if (path === '/api/stripe/webhook' && req.method === 'POST') {
      const raw = await body(req, 512 * 1024)
      if (!verifyWebhook(raw, req.headers['stripe-signature'], env.STRIPE_WEBHOOK_SECRET)) return json(res, 400, { error: 'bad signature' })
      const event = JSON.parse(raw)
      if (['checkout.session.completed', 'checkout.session.async_payment_succeeded'].includes(event.type)) await fulfill(event.data.object)
      return json(res, 200, { received: true })
    }

    // thank-you page: asks Stripe directly whether the session is paid
    if (path === '/aciu' && req.method === 'GET') {
      const id = url.searchParams.get('session_id') || ''
      if (!/^cs_[A-Za-z0-9_]{6,200}$/.test(id)) return sendHtml(res, await thanks('unknown'))
      let p = await store.bySession(id)
      if (!p) {
        const session = await getCheckout(id).catch(() => null)
        if (!session) return sendHtml(res, await thanks('unknown'))
        p = await fulfill(session)
        if (!p) return sendHtml(res, await thanks(session.status === 'complete' ? 'pending' : 'unknown'))
      }
      // the buyer is logged in straight away, but only into the account this very purchase made, and only for an hour
      const fresh = p.account_new && Date.now() - Date.parse(p.created) < 3600e3 ? await accounts.get(p.account) : null
      return sendHtml(res, await thanks('paid', p), 200, { 'set-cookie': [ownedCookie(p.token)['set-cookie'], ...(fresh?.generated ? [app.sessionCookie(fresh)] : [])] })
    }

    // the PDF itself, only with a buyer's personal link
    const dl = /^\/parsisiusti\/([A-Za-z0-9_-]{20,64})$/.exec(path)
    if (dl && (req.method === 'GET' || req.method === 'HEAD')) {
      const p = await store.byToken(dl[1])
      if (!p) return sendHtml(res, (await template('404.html')), 404)
      if (p.downloads >= MAX_DOWNLOADS) return sendHtml(res, (await template('limit.html')), 429)
      // the link belongs to the buyer: it works in up to MAX_DEVICES browsers (cookie), not in everyone's a forwarded link reaches
      const dev = deviceId(req) || randomBytes(18).toString('base64url'), devices = p.devices || []
      if (!devices.includes(dev)) {
        if (devices.length >= MAX_DEVICES) return sendHtml(res, (await template('devices.html')), 403)
        if (req.method === 'GET') await store.update(p, { devices: [...devices, dev] })
      }
      const info = await stat(PRODUCT.file)
      res.writeHead(200, { 'content-type': 'application/pdf', 'content-length': info.size, 'content-disposition': `attachment; filename="${PRODUCT.download}"`, 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex', ...SECURITY, 'set-cookie': [ownedCookie(p.token)['set-cookie'], deviceCookie(dev)] })
      if (req.method === 'HEAD') return res.end()
      later(store.update(p, { downloads: p.downloads + 1, last_download: new Date().toISOString() }))
      return await stream(PRODUCT.file, res)
    }

    // "I lost my link": always the same answer, so nobody can test which emails bought
    if (path === '/api/resend' && req.method === 'POST') {
      const b = await jsonBody(req)
      const email = String(b.email || '').trim().toLowerCase()
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return json(res, 400, { error: 'Įrašykite teisingą el. pašto adresą.' })
      if (limited('rs:' + clientIp(req), 5, 600e3) || limited('rse:' + email, 3, 3600e3)) return json(res, 429, { error: 'Per daug bandymų. Pabandykite vėliau.' })
      const mine = await store.byEmail(email)
      if (mine.length) later(sendLink(email, mine.map(linkFor), { url: LOGIN_URL }))
      return json(res, 200, { ok: true })
    }

    // upload / replace the PDF (admin only): raw PDF body
    if (path === '/admin/pdf' && req.method === 'PUT') {
      if (!adminAllowed(req)) { res.writeHead(401, { 'www-authenticate': 'Basic realm="Giliuko meniu"' }); return res.end() }
      const chunks = []; let size = 0
      for await (const c of req) { size += c.length; if (size > 60 * 1024 * 1024) return json(res, 413, { error: 'Failas per didelis (daugiausia 60 MB).' }); chunks.push(c) }
      const buf = Buffer.concat(chunks)
      if (buf.subarray(0, 5).toString() !== '%PDF-') return json(res, 400, { error: 'Tai ne PDF failas.' })
      await mkdir(join(DATA_DIR, 'products'), { recursive: true })
      await writeFile(PRODUCT.file + '.tmp', buf); await rename(PRODUCT.file + '.tmp', PRODUCT.file)
      return json(res, 200, { ok: true, size: buf.length })
    }

    // the recipe text for Giliukas (admin only): plain text
    if (path === '/admin/receptai' && req.method === 'PUT') {
      if (!adminAllowed(req)) { res.writeHead(401, { 'www-authenticate': 'Basic realm="Giliuko meniu"' }); return res.end() }
      const text = await body(req, 300 * 1024)
      if (text.trim().length < 200 || text.includes('\u0000') || text.startsWith('%PDF')) return json(res, 400, { error: 'Reikia teksto failo (.txt) su receptais.' })
      await mkdir(join(DATA_DIR, 'products'), { recursive: true })
      await writeFile(BOOK_TEXT + '.tmp', text); await rename(BOOK_TEXT + '.tmp', BOOK_TEXT)
      return json(res, 200, { ok: true, size: text.length })
    }

    // admin: email a buyer a new password (also makes the account for people who bought before accounts existed)
    if (path === '/admin/prisijungimas' && req.method === 'POST') {
      if (!adminAllowed(req)) { res.writeHead(401, { 'www-authenticate': 'Basic realm="Giliuko meniu"' }); return res.end() }
      const p = await store.byToken(new URLSearchParams(await body(req)).get('token') || '')
      let status = 'nerasta'
      if (p?.email) {
        const a = await accounts.ensure(p.email, p.name)
        status = await sendLogin(p.email, { url: LOGIN_URL, password: a.password || await accounts.freshPassword(a.user.id) })
        await store.update(p, { account: a.user.id })
      }
      res.writeHead(303, { location: '/admin?laiskas=' + status }); return res.end()
    }

    // admin: let a buyer's link work on new devices again (e.g. new phone)
    if (path === '/admin/reset' && req.method === 'POST') {
      if (!adminAllowed(req)) { res.writeHead(401, { 'www-authenticate': 'Basic realm="Giliuko meniu"' }); return res.end() }
      const token = new URLSearchParams(await body(req)).get('token') || '', p = await store.byToken(token)
      if (p) await store.update(p, { devices: [], downloads: 0 })
      res.writeHead(303, { location: '/admin' }); return res.end()
    }

    if (path === '/admin') {
      if (!env.ADMIN_PASSWORD) return sendHtml(res, await template('404.html'), 404)
      if (!adminAllowed(req)) { res.writeHead(401, { 'www-authenticate': 'Basic realm="Giliuko meniu"', ...SECURITY }); return res.end('Password required') }
      const list = (await store.all()).slice().reverse()
      const total = list.reduce((s, p) => s + (p.amount || 0), 0)
      const people = new Map()
      for (const e of new Set(list.map(p => p.email))) people.set(e, e ? await accounts.byEmail(e).catch(() => null) : null)
      const accountCell = p => { const u = people.get(p.email); return `${u ? `yra<br><small>vaikų: ${u.children.length}, žinučių: ${u.usage?.total || 0}</small>` : 'nėra'} <form method="post" action="/admin/prisijungimas"><input type="hidden" name="token" value="${esc(p.token)}"><button title="Išsiųsti naują slaptažodį pirkėjui. Senasis nustos veikti.">siųsti naują slaptažodį</button></form>` }
      const recipes = await stat(BOOK_TEXT).catch(() => null), sent = url.searchParams.get('laiskas')
      const rows = list.map(p => `<tr><td>${esc(p.created.slice(0, 16).replace('T', ' '))}</td><td>${esc(p.email)}<br><small>${esc(p.name)}</small></td><td>${p.amount != null ? (p.amount / 100).toFixed(2) + ' €' : ''}</td><td>${p.downloads}</td><td>${(p.devices || []).length}/${MAX_DEVICES}${(p.devices || []).length ? ` <form method="post" action="/admin/reset" style="display:inline"><input type="hidden" name="token" value="${esc(p.token)}"><button title="Leisti atsisiųsti iš naujų įrenginių">atstatyti</button></form>` : ''}</td><td>${esc(p.email_status)}${p.receipt_status ? `<br><small>Stripe kvitas: ${esc(p.receipt_status)}</small>` : ''}</td><td>${accountCell(p)}</td></tr>`).join('')
      const pdf = await productInfo()
      return sendHtml(res, `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Pirkimai</title>
        <style>body{font:15px/1.5 system-ui,sans-serif;margin:24px;color:#4a3b2f;background:#f7f1e3}table{border-collapse:collapse;width:100%;background:#fffdf7}td,th{padding:8px 10px;border-bottom:1px solid #e3d8bf;text-align:left;vertical-align:top}small{color:#8a7a68}</style>
        <h1>Pirkimai: ${list.length} · ${(total / 100).toFixed(2)} €</h1><p>Stripe ${stripeReady() ? 'prijungtas' : '<b>neprijungtas</b>'} · el. paštas ${mailReady ? 'veikia' : '<b>išjungtas</b>'}</p>
        ${sent ? `<p><b>${sent === 'sent' ? 'Naujas slaptažodis išsiųstas ✓' : 'Laiško išsiųsti nepavyko (' + esc(sent) + ')'}</b></p>` : ''}
        <p>Giliukas (DI pokalbis): ${chatReady() ? `<b>įjungtas</b> (${esc(MODEL)}, iki ${CHAT_DAILY} žinučių per dieną ir ${CHAT_MONTHLY} per mėnesį žmogui)` : '<b style="color:#a2463d">išjungtas. Coolify įrašykite ANTHROPIC_API_KEY</b>'}
        <br>Receptų tekstas Giliukui: ${recipes ? `<b>įkeltas</b> (${Math.round(recipes.size / 1024)} KB)` : '<b style="color:#a2463d">neįkeltas. Kol jo nėra, Giliukas nežino knygelės receptų</b>'}
        <label>${recipes ? 'Pakeisti' : 'Įkelti'} .txt: <input type="file" id="txt" accept=".txt,text/plain"></label> <span id="upt"></span></p>
        <p class="pdf">Parduodamas PDF: ${pdf ? `<b>įkeltas</b> (${(pdf.size / 1048576).toFixed(1)} MB, ${esc(pdf.mtime.toISOString().slice(0, 16).replace('T', ' '))} UTC)` : '<b style="color:#a2463d">neįkeltas. Kol jo nėra, pirkti negalima</b>'}
        <br><label>${pdf ? 'Pakeisti' : 'Įkelti'} PDF: <input type="file" id="pdf" accept="application/pdf"></label> <span id="up"></span></p>
        <script>document.getElementById('pdf').onchange = async e => { const f = e.target.files[0], up = document.getElementById('up'); if (!f) return; up.textContent = 'Įkeliama…'
          const r = await fetch('/admin/pdf', { method: 'PUT', headers: { 'content-type': 'application/pdf' }, body: f }); const o = await r.json().catch(() => ({}))
          up.textContent = r.ok ? 'Įkelta ✓' : (o.error || 'Nepavyko'); if (r.ok) setTimeout(() => location.reload(), 600) }
          document.getElementById('txt').onchange = async e => { const f = e.target.files[0], up = document.getElementById('upt'); if (!f) return; up.textContent = 'Įkeliama…'
          const r = await fetch('/admin/receptai', { method: 'PUT', headers: { 'content-type': 'text/plain' }, body: await f.text() }); const o = await r.json().catch(() => ({}))
          up.textContent = r.ok ? 'Įkelta ✓' : (o.error || 'Nepavyko'); if (r.ok) setTimeout(() => location.reload(), 600) }</script>
        <table><tr><th>Data (UTC)</th><th>Pirkėjas</th><th>Suma</th><th>Atsisiuntimai</th><th>Įrenginiai</th><th>Laiškas</th><th>Paskyra</th></tr>${rows || '<tr><td colspan="7">Kol kas pirkimų nėra.</td></tr>'}</table>`)
    }

    if (req.method === 'GET' || req.method === 'HEAD') return await sendStatic(req, res, path, url.searchParams.has('v'))
    res.writeHead(405); res.end()
  } catch (e) {
    if (e.code === 413) return json(res, 413, { error: 'Per didelė užklausa.' })
    console.error(e)
    if (res.headersSent) return res.destroy()
    if (path.startsWith('/api/')) return json(res, 502, { error: 'Nepavyko susisiekti su mokėjimų sistema. Pabandykite dar kartą.' })
    sendHtml(res, '<!doctype html><meta charset="utf-8"><p>Įvyko klaida. Pabandykite dar kartą.</p>', 500)
  }
})
server.listen(PORT, () => console.log(`Giliuko meniu on :${PORT} (${BASE_URL}) · Stripe ${stripeReady() ? 'ON' : 'OFF'} · email ${mailReady ? 'ON' : 'OFF'} · chat ${chatReady() ? 'ON (' + MODEL + ')' : 'OFF (ANTHROPIC_API_KEY)'}`))
