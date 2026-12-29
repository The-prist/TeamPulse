import assert from 'node:assert/strict'

// The browser and API must share the same local installation, including when
// a test is pointed at a disposable copy of the demo database.
export const origin = process.env.TP_TEST_UI
assert(origin,'Set TP_TEST_UI for an isolated local test instance')
const url = new URL(origin)
assert(url.protocol === 'http:' && url.hostname === '127.0.0.1' && url.origin === origin && url.port &&
  !['18991','18992','18993','18994'].includes(url.port), 'Use a dedicated loopback test port')
assert(/^tp_qa[a-z0-9_]+$/.test(process.env.TEST_DB_NAME), 'Use a disposable tp_qa... database')
export const apiBase = origin + '/api/v1'

export function verificationDatabase() {
  assert(process.env.TEST_DB_PASS, 'TEST_DB_PASS is required')
  return process.env.TEST_DB_NAME
}
