// Uses loopback only and a controlled responder. No downloaded model or user data.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { readFileSync } from 'node:fs'
import { createModelServer, categories } from '../../tools/local-model/server.mjs'

// Check the shared Java vocabulary as well as the binding used to build model prompts.
const library=new URL('../../backend/src/main/java/com/teampulse/module/library/',import.meta.url)
const synthesis=readFileSync(new URL('Synthesis.java',library),'utf8')
assert.match(synthesis,/\bLABELS\s*=\s*PurposeProfiles\.LABELS\s*;/)
const profiles=readFileSync(new URL('PurposeProfiles.java',library),'utf8')
const labels=profiles.match(/\bLABELS\s*=\s*List\.of\(([^)]+)\)/)
const other=profiles.match(/\bString\s+OTHER\s*=\s*("[^"]+")\s*;/)
assert(labels && other,'Expected the shared document categories and fallback label')
const javaCategories=JSON.parse('['+labels[1].replace(/\bOTHER\b/g,()=>other[1])+']')
assert.deepEqual(categories,javaCategories)

async function verify(server, run) {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const url = 'http://127.0.0.1:' + server.address().port + '/v1/chat/completions'
  const send = (i, signal) => fetch(url, {
    method:'POST', signal:signal || AbortSignal.timeout(5000),
    headers:i===3?{'X-TeamPulse-Task':'classify'}:{},
    body: JSON.stringify({messages:[{content:'资料 '+i}, {content:'问题 '+i}]})
  })
  try { await run(send, url) }
  finally { server.closeAllConnections(); server.close() }
}

let running=0, peak=0
await verify(createModelServer(async (s,p,classify) => {
  peak=Math.max(peak, ++running)
  try {
    await delay(20)
    if (p === '问题 2') throw Error('Fixture failure')
    assert.equal(classify,p==='问题 3')
    return s+' '+p
  } finally { running-- }
}), async (send,url) => {
  const responses=await Promise.all([1,2,3,4].map(i=>send(i)))
  assert.deepEqual(responses.map(r=>r.status), [200,500,200,200])
  for(const i of [1,3,4]) assert.equal((await responses[i-1].json()).choices[0].message.content, '资料 '+i+' 问题 '+i)
  assert.equal(peak, 1)
  assert.equal((await fetch(url,{method:'POST',body:'{}'})).status,400)
  assert.equal((await fetch(url)).status,404)
  assert.equal((await send(5)).status,200)
})

const start=Promise.withResolvers(), finish=Promise.withResolvers()
await verify(createModelServer(async () => {
  start.resolve()
  await finish.promise
  return '完成'
},1), async send => {
  const first=send(1)
  await start.promise
  try {
    const full=await send(2)
    assert.equal(full.status,503)
    assert.equal(full.headers.get('retry-after'),'3')
  } finally { finish.resolve() }
  assert.equal((await first).status,200)
  assert.equal((await send(3)).status,200)
})
console.log('PASS local sequence isolation, bounded queue, invalid input, overflow and recovery')
