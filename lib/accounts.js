// Buyer accounts: one JSON file per person in DATA_DIR/users (login, children's quiz answers, chats).
// Writes are atomic and one at a time per person; a damaged file is never overwritten.
import { mkdir, readFile, writeFile, rename, rm, readdir } from 'node:fs/promises'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { join } from 'node:path'
import { hashPassword, newPassword, normalizeEmail } from './auth.js'

const newId = () => randomBytes(12).toString('base64url')
const sha = s => createHash('sha256').update(s).digest('hex')
const validId = id => typeof id === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(id)
const RESET_MS = 2 * 3600e3

export function createAccounts(dataDir) {
  const dir = join(dataDir, 'users'), file = id => join(dir, id + '.json')
  let emails = null // Promise<Map(email -> id)>
  const read = async id => {
    try { return JSON.parse(await readFile(file(id), 'utf8')) } catch (e) { if (e.code === 'ENOENT') return null; throw e }
  }
  const index = () => (emails ||= (async () => {
    await mkdir(dir, { recursive: true })
    const map = new Map()
    for (const n of (await readdir(dir)).filter(n => n.endsWith('.json'))) {
      try { const u = await read(n.slice(0, -5)); if (u?.email) map.set(u.email, u.id) } catch (e) { console.error('account unreadable:', n, e.message) }
    }
    return map
  })().catch(e => { emails = null; throw e }))
  const save = async u => { const tmp = `${file(u.id)}.tmp`; await writeFile(tmp, JSON.stringify(u), { mode: 0o600 }); await rename(tmp, file(u.id)); return u }

  const chains = new Map()
  const lock = (key, fn) => {
    const run = (chains.get(key) || Promise.resolve()).then(fn), tail = run.catch(() => {})
    chains.set(key, tail); tail.then(() => { if (chains.get(key) === tail) chains.delete(key) })
    return run
  }
  /** Loads the person, lets fn change them, saves. fn's result is returned. Returning false skips the save. */
  const change = (id, fn) => lock(id, async () => {
    const u = validId(id) ? await read(id) : null
    if (!u) return null
    const out = await fn(u)
    if (out !== false) await save(u)
    return out
  })

  return {
    change,
    async get(id) { return validId(id) ? read(id) : null },
    async byEmail(email) { const id = (await index()).get(normalizeEmail(email)); return id ? read(id) : null },
    async count() { return (await index()).size },
    /** The account for this email; made with a random password when there is none (password is returned only then). */
    ensure(email, name = '') {
      email = normalizeEmail(email)
      return lock('email:' + email, async () => {
        const map = await index(), id = map.get(email)
        if (id) return { user: await read(id), created: false }
        const password = newPassword()
        const user = await save({ id: newId(), email, name: String(name).slice(0, 80), password_hash: await hashPassword(password), generated: true, sv: 0, created: new Date().toISOString(), children: [], chats: {}, usage: {} })
        map.set(email, user.id)
        return { user, password, created: true }
      })
    },
    /** A new random password (admin button): logs out every device. */
    async freshPassword(id) {
      const password = newPassword(), hash = await hashPassword(password)
      return change(id, u => { Object.assign(u, { password_hash: hash, generated: true, sv: u.sv + 1 }); delete u.reset; return password })
    },
    async setPassword(id, password) {
      const hash = await hashPassword(password)
      return change(id, u => { Object.assign(u, { password_hash: hash, generated: false, sv: u.sv + 1 }); delete u.reset; return u })
    },
    /** "Forgot my password": a code that works once, for two hours. Only its hash is stored. */
    async resetCode(id) {
      const secret = randomBytes(24).toString('base64url')
      await change(id, u => { u.reset = { hash: sha(secret), until: Date.now() + RESET_MS } })
      return `${id}.${secret}`
    },
    async byResetCode(code) {
      const [id, secret] = String(code || '').split('.')
      const u = validId(id) && secret ? await read(id) : null
      if (!u?.reset || u.reset.until < Date.now()) return null
      const a = Buffer.from(sha(secret)), b = Buffer.from(u.reset.hash)
      return timingSafeEqual(a, b) ? u : null
    },
    remove(id) {
      return lock(id, async () => { const u = await read(id); if (!u) return; await rm(file(id), { force: true }); (await index()).delete(u.email) })
    },
  }
}
