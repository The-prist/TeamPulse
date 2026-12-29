import assert from 'node:assert/strict'

// The browser and API must share the same local installation, including when
// a test is pointed at a disposable copy of the demo database.
export const origin = process.env.TP_TEST_UI || 'http://127.0.0.1:18993'
const url = new URL(origin)
assert(url.protocol === 'http:' && url.hostname === '127.0.0.1' && url.origin === origin,
  'TP_TEST_UI must be a loopback origin without a path')
export const apiBase = origin + '/api/v1'

export function verificationDatabase() {
  const name = process.env.TEST_DB_NAME || (!process.env.TP_TEST_UI && 'tp_verify')
  assert(name && /^tp_(?:verify|qa[a-z0-9_]+)$/.test(name),
    'Select the matching isolated TEST_DB_NAME (tp_verify or tp_qa...)')
  assert(process.env.TEST_DB_PASS, 'TEST_DB_PASS is required')
  return name
}
