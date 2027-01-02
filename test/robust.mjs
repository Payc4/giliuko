// The shop must survive odd requests, a slow or broken mail server, disk trouble and restarts.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { createServer } from 'node:http'
import { connect, createServer as tcp } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createStore } from '../lib/store.js'
const ok = t => console.log('✓', t), wait = ms => new Promise(r => setTimeout(r, ms)), dir = () => mkdtempSync(join(tmpdir(), 'gm-'))

// store
let d = dir(), s = createStore(d)
const r = await Promise.all([s.addOnce('cs_1', {}), s.addOnce('cs_1', {}), s.addOnce('cs_2', {})])
const saved = () => JSON.parse(readFileSync(join(d, 'purchases.json'))).purchases.map(p => p.session)
assert.deepEqual(saved(), ['cs_1', 'cs_2']); assert.deepEqual(r.map(x => x.created), [true, false, true])
ok('buyers arriving together right after a restart are all saved, once')
mkdirSync(join(d, 'purchases.json.tmp')); await assert.rejects(s.addOnce('cs_3', {})); rmdirSync(join(d, 'purchases.json.tmp'))
await s.addOnce('cs_4', {}); assert.ok(saved().includes('cs_4')); ok('saving works again after a disk problem')
await createStore(d).all(); assert.ok(existsSync(join(d, 'purchases.json.bak')))
writeFileSync(join(d, 'purchases.json'), '{"purchases":[{"ses'); s = createStore(d)
await assert.rejects(s.addOnce('cs_5', {})); assert.match(readFileSync(join(d, 'purchases.json'), 'utf8'), /^\{"purchases":\[\{"ses$/)
ok('a damaged purchase list is never overwritten; a backup is kept')

const src = ['public/index.html', 'public/aciu.html', 'public/devices.html', 'public/limit.html', 'public/taisykles.html', 'public/404.html', 'public/js/site.js', 'lib/mail.js', 'server.js', 'public/prisijungti.html', 'public/slaptazodis.html', 'public/paskyra.html', 'public/klausimynas.html', 'public/pokalbis.html', 'public/js/app.js', 'public/js/prisijungti.js', 'public/js/paskyra.js', 'public/js/klausimynas.js', 'public/js/pokalbis.js', 'public/js/quiz.js', 'public/js/ages.js', 'public/js/veiklos.js', 'public/veiklos.html', 'public/telefone.html', 'public/app.webmanifest', 'public/js/aciu.js', 'lib/app.js', 'lib/quiz.js', 'lib/safety.js', 'lib/auth.js']
for (const f of src) assert.doesNotMatch(readFileSync(new URL('../' + f, import.meta.url), 'utf8'), /[–—]/, f + ' has a dash')
ok('no dashes in any text buyers see')

// server, with a mail server that accepts the connection and then says nothing
const mute = tcp(() => {}).listen(0), id = 'cs_test_robust1'
const stripe = createServer((q, a) => a.end(JSON.stringify(q.url.includes(id) ? { id, status: 'complete', payment_status: 'paid', amount_total: 499, currency: 'eur', customer_details: { email: 'ruta@example.com' }, metadata: { product: 'giliuko-meniu-lt' } } : {}))).listen(0)
await wait(50)
const PORT = 3072, BASE = `http://127.0.0.1:${PORT}`
const srv = spawn(process.execPath, ['server.js'], { stdio: 'ignore', env: { ...process.env, PORT, BASE_URL: BASE, DATA_DIR: dir(), STRIPE_SECRET_KEY: 'sk_test_fake', STRIPE_API: `http://127.0.0.1:${stripe.address().port}`, SMTP_HOST: '127.0.0.1', SMTP_PORT: String(mute.address().port), ADMIN_PASSWORD: 'x' } })
let died = false; srv.on('exit', () => { died = true })
for (let i = 0; i < 50; i++) { try { if ((await fetch(BASE + '/health')).ok) break } catch { await wait(100) } }
const raw = line => new Promise(res => { let t = ''; const c = connect(PORT, '127.0.0.1', () => c.write(`${line} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`)); c.on('data', x => { t += x }); c.on('close', () => res(Number(t.split(' ')[1]))) })
for (const p of ['//', '/%E0%A4%A', '/%', '//:80', 'http://[', '/%00', '/..%2fserver.js', '/img/..%2f..%2fserver.js', '*']) { const c = await raw('GET ' + p); assert.ok([200, 400, 403, 404].includes(c), `${p} -> ${c}`) }
assert.equal(died, false); ok('malformed addresses get an error page and never stop the shop')
assert.equal((await fetch(BASE + '/', { method: 'HEAD' })).status, 200); assert.equal((await fetch(BASE + '/robots.txt')).status, 200)
for (const b of ['{bad', 'null', '5']) assert.equal((await fetch(BASE + '/api/checkout', { method: 'POST', body: b })).status, 400)
assert.ok((await (await fetch(BASE + '/')).text()).includes('© ' + new Date().getFullYear())); ok('HEAD requests, robots.txt, bad JSON, current year')
const t0 = Date.now(), html = await (await fetch(`${BASE}/aciu?session_id=${id}`)).text()
assert.match(html, /\/parsisiusti\//); assert.ok(Date.now() - t0 < 2000, 'waited for the mail server'); ok('a silent mail server does not delay the download button')
assert.equal(died, false); srv.kill(); stripe.close(); mute.close(); console.log('ROBUSTNESS PASSED'); process.exit(0)
