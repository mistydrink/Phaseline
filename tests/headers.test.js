import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { signIn, legal, failure } from '../api/_pages.js'
import shell from '../api/_shell.js'

const config = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'))
const global = config.headers.find(rule => rule.source === '/(.*)')
const header = name => global?.headers.find(h => h.key.toLowerCase() === name.toLowerCase())?.value
const directives = Object.fromEntries((header('content-security-policy') || '').split(';').map(part => part.trim().split(/\s+/)).map(([name, ...values]) => [name, values]))
const inline = async response => [...(await response.text()).matchAll(/<script>([\s\S]*?)<\/script>/g)].map(([, body]) => body)
const hash = body => `'sha256-${createHash('sha256').update(body).digest('base64')}'`

test('every inline script served by the pages has its hash in script-src', async () => {
  const scripts = []
  for (const response of [signIn(), legal('terms'), legal('privacy'), failure(400), failure(403), failure(503)]) scripts.push(...await inline(response))
  assert.ok(scripts.length >= 2)
  for (const body of scripts) assert.ok(directives['script-src'].includes(hash(body)), 'missing ' + hash(body))
})

test('script-src allows no inline or eval escape hatches', () => {
  const script = directives['script-src']
  assert.equal(script[0], "'self'")
  for (const bad of ["'unsafe-inline'", "'unsafe-eval'", "'strict-dynamic'", 'data:', 'blob:', '*', 'https:']) assert.ok(!script.includes(bad), bad)
  for (const value of script.slice(1)) assert.match(value, /^'sha256-[A-Za-z0-9+/]{43}='$/)
})

test('the app shell has no inline scripts', () => {
  assert.equal([...shell.matchAll(/<script(?![^>]*\bsrc=)[^>]*>/g)].length, 0)
  assert.doesNotMatch(shell, /\son[a-z]+=/i)
})

test('the CSP locks framing, base, objects and form targets and the other headers are set', () => {
  assert.deepEqual(directives['default-src'], ["'self'"])
  assert.deepEqual(directives['frame-ancestors'], ["'none'"])
  assert.deepEqual(directives['base-uri'], ["'none'"])
  assert.deepEqual(directives['object-src'], ["'none'"])
  assert.deepEqual(directives['form-action'], ["'self'", 'https://discord.com'])
  assert.deepEqual(directives['font-src'], ['https://fonts.gstatic.com'])
  assert.ok(directives['style-src'].includes('https://fonts.googleapis.com'))
  assert.ok(directives['img-src'].includes('https://cdn.discordapp.com'))
  assert.ok(directives['img-src'].includes('https://*.public.blob.vercel-storage.com'))
  assert.ok(directives['connect-src'].includes("'self'"))
  assert.equal(header('x-content-type-options'), 'nosniff')
  assert.equal(header('referrer-policy'), 'strict-origin-when-cross-origin')
  assert.equal(header('permissions-policy'), 'camera=(), microphone=(), geolocation=()')
})

test('the global rule comes first so path-specific rules can still add to it', () => {
  assert.equal(config.headers[0], global)
  assert.ok(config.headers.some(rule => rule.source === '/assets/(.*)'))
})
