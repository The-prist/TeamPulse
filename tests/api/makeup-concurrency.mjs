// Two open views of a single account can submit the same attendance request
// before either receives a response. Verify both HTTP status and saved rows.
import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {fixture, origin, apiBase, round} from '../ui/flow-fixture.mjs'

const {admin, make, out} = await fixture('makeup-concurrency', {withBrowser:false})
const actors = []
const evidence = {round, collisions:[], checks:[], clean:false}
const form = second => ({
  punchTime:'2025-08-08 08:21:0'+second, punchType:'CHECK_IN', reason:'多窗口申请'
})
async function submit(actor, body) {
  const res = await fetch(apiBase+'/makeup', {
    method:'POST', redirect:'error', signal:AbortSignal.timeout(15000),
    headers:{'Content-Type':'application/json', Origin:origin, Authorization:'Bearer '+actor.session.token},
    body:JSON.stringify(body)
  })
  const {code, data, message} = await res.json()
  if (res.status === 200) {
    assert.equal(code,0)
    assert.ok(Number.isSafeInteger(data.requestId))
    return {status:res.status,id:data.requestId}
  }
  assert.equal(res.status,409)
  assert.equal(code,40900)
  assert.match(message,/已有待审批的补卡申请/)
  return {status:res.status}
}
async function pending(actor) {
  const {records,total} = await actor.api('makeup/mine?size=50')
  assert.equal(total,records.length)
  assert.ok(records.every(row=>row.userId===actor.userId))
  return records.filter(row=>row.status==='pending')
}
async function rejectPending(actor) {
  for (const row of await pending(actor)) {
    await admin('makeup/'+row.requestId+'/review',{approved:false,remark:'测试审批收尾'})
  }
  assert.equal((await pending(actor)).length,0)
}

try {
  actors.push(await make(1))
  actors.push(await make(2))
  const [a,b] = actors
  for (let i=0;i<3;i++) {
    const first = form(i)
    const second = i===2 ? {...first,reason:'另一窗口修改过原因',punchType:'AUTO'} : first
    const pair = await Promise.all([submit(a,first),submit(a,second)])
    const rows = await pending(a)
    const statuses = pair.map(x=>x.status).sort()
    evidence.collisions.push({statuses,pending:rows.length,edited:i===2})
    assert.deepEqual(statuses,[200,409])
    assert.equal(rows.length,1)
    const winner = pair.findIndex(x=>x.status===200)
    const original = [first,second][winner]
    assert.equal(rows[0].requestId,pair[winner].id)
    assert.equal(rows[0].punchTime.replace('T',' '),original.punchTime)
    assert.equal(rows[0].punchType,original.punchType)
    assert.equal(rows[0].reason,original.reason)
    await rejectPending(a)
  }

  const retry = await submit(a,{...form(0),reason:'已按驳回备注核对'})
  assert.equal(retry.status,200)
  const history = (await a.api('makeup/mine')).records
  assert.equal(history.filter(r=>r.status==='rejected').length,3)
  assert.ok(history.some(r=>r.requestId===retry.id&&r.status==='pending'&&r.reason==='已按驳回备注核对'))
  evidence.checks.push('resubmit after rejection')
  await rejectPending(a)

  const independent = await Promise.all([submit(a,form(4)),submit(a,form(5)),submit(b,form(4))])
  assert.deepEqual(independent.map(x=>x.status),[200,200,200])
  assert.equal(new Set(independent.map(x=>x.id)).size,3)
  const mine = await pending(a)
  assert.deepEqual(mine.map(x=>x.requestId).sort(),independent.slice(0,2).map(x=>x.id).sort())
  evidence.checks.push('different times for one employee')
  const other = await pending(b)
  assert.deepEqual(other.map(x=>x.requestId),[independent[2].id])
  evidence.checks.push('same time for different employees')
} finally {
  try {
    await Promise.all(actors.map(async actor=>{
      try { await rejectPending(actor) }
      finally { await admin('user/'+actor.userId,undefined,'DELETE') }
    }))
    evidence.clean = true
  } finally {
    writeFileSync(join(out,'requests.json'),JSON.stringify(evidence,null,2))
  }
}
console.log('PASS 3 concurrent request pairs, resubmission after rejection, separate times and separate employees')
