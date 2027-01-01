// Purchases, kept in one JSON file on the persistent volume (DATA_DIR). Small shop scale: fine.
import { readFile, writeFile, rename, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'

export function createStore(dir) {
  const file = join(dir, 'purchases.json')
  let data = null, loading = null, queue = Promise.resolve()
  // one shared read, so two requests right after a restart can't each get their own copy
  const load = () => (loading ||= read().catch(e => { loading = null; throw e }))
  async function read() {
    await mkdir(dir, { recursive: true })
    let text
    try { text = await readFile(file, 'utf8') } catch (e) { if (e.code !== 'ENOENT') throw e; return (data = { purchases: [] }) }
    data = JSON.parse(text) // a damaged file stops here instead of being replaced by an empty list
    await writeFile(file + '.bak', text).catch(e => console.error('backup failed:', e.message))
    return data
  }
  // writes go one after another, via a temp file, so a crash never leaves half a file
  const save = () => (queue = queue.catch(() => {}).then(async () => { const tmp = file + '.tmp'; await writeFile(tmp, JSON.stringify(data, null, 1)); await rename(tmp, file) }))
  return {
    async all() { return (await load()).purchases },
    async bySession(id) { return (await load()).purchases.find(p => p.session === id) },
    async byToken(token) { return (await load()).purchases.find(p => p.token === token) },
    async byEmail(email) { return (await load()).purchases.filter(p => p.email === email.toLowerCase()) },
    // idempotent: the thank-you page and the webhook may both report the same payment
    async addOnce(session, fields) {
      const d = await load()
      const found = d.purchases.find(p => p.session === session)
      if (found) return { purchase: found, created: false }
      const purchase = { session, token: randomBytes(24).toString('base64url'), created: new Date().toISOString(), downloads: 0, email_status: 'pending', ...fields }
      d.purchases.push(purchase); await save()
      return { purchase, created: true }
    },
    async update(p, fields) { Object.assign(p, fields); await save(); return p },
  }
}
