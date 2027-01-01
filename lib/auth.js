// Passwords (scrypt, built into Node), signed session cookies and attempt limits.
import { createHmac, randomBytes, randomInt, scrypt as scryptCb, timingSafeEqual } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
const scrypt = promisify(scryptCb)

export const MIN_PASSWORD = 8
export async function hashPassword(password) {
  const salt = randomBytes(16), key = await scrypt(String(password).normalize('NFKC'), salt, 64)
  return `scrypt$${salt.toString('base64url')}$${key.toString('base64url')}`
}
export async function verifyPassword(password, stored) {
  const [kind, salt, hash] = String(stored || '').split('$')
  if (kind !== 'scrypt' || !salt || !hash) return false
  const want = Buffer.from(hash, 'base64url')
  const got = await scrypt(String(password).normalize('NFKC'), Buffer.from(salt, 'base64url'), want.length)
  return timingSafeEqual(got, want)
}
// a login for an unknown email takes as long as a real one, so nobody can test which emails bought
const DUMMY = await hashPassword(randomBytes(12).toString('hex'))
export const burnTime = password => verifyPassword(password, DUMMY)

export const normalizeEmail = e => String(e || '').trim().toLowerCase()
export const validEmail = e => e.length <= 200 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)
export function passwordProblem(p) {
  p = String(p || '')
  if (p.length < MIN_PASSWORD) return `Slaptažodį turi sudaryti bent ${MIN_PASSWORD} simboliai.`
  if (p.length > 200) return 'Slaptažodis per ilgas.'
  return null
}
// easy to read from an email and type on a phone: no 0/o, 1/l/i
const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789'
export const newPassword = (n = 10) => Array.from({ length: n }, () => LETTERS[randomInt(LETTERS.length)]).join('')

// SESSION_SECRET from the environment, or one made once and kept on the volume (so a redeploy doesn't log people out)
export function sessionSecret(dir) {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET
  const file = join(dir, 'session.key')
  try { const s = readFileSync(file, 'utf8').trim(); if (s.length >= 32) return s } catch {}
  mkdirSync(dir, { recursive: true })
  const s = randomBytes(48).toString('base64url')
  writeFileSync(file, s, { mode: 0o600 })
  return s
}
export const sign = (value, secret) => `${value}.${createHmac('sha256', secret).update(value).digest('base64url')}`
export function unsign(signed, secret) {
  const i = String(signed || '').lastIndexOf('.')
  if (i < 1) return null
  const value = signed.slice(0, i), a = Buffer.from(signed), b = Buffer.from(sign(value, secret))
  return a.length === b.length && timingSafeEqual(a, b) ? value : null
}

/** `max` failed attempts per key per `minutes`. */
export function limiter(max, minutes) {
  const hits = new Map(), live = k => { const h = hits.get(k); return h && h.until > Date.now() ? h : null }
  return {
    blocked: k => (live(k)?.count || 0) >= max,
    fail(k) { const h = live(k); if (h) h.count++; else hits.set(k, { count: 1, until: Date.now() + minutes * 60e3 }); if (hits.size > 5000) for (const [key, v] of hits) if (v.until < Date.now()) hits.delete(key) },
    clear: k => { hits.delete(k) },
  }
}
