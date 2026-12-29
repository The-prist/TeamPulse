// Disposable synthetic accounts only. Persist counts and scenario labels, never payloads or IDs.
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { apiBase, fixture, round } from './flow-fixture.mjs'

const { make, admin, out, tag } = await fixture('library-tag-api', { withBrowser:false })
const owner = await make(1)
const leader = await make(2)
const { api } = owner
const space = 'library/p' + owner.userId
const alias = '碧空归档'
const quote = '账户口令遗忘后可通过邮箱重新设置。'
const body = '主题：青岚项目\n' + quote
const evidence = { round, checks:[] }
const search = q => api(space + '/search?q=' + encodeURIComponent(q))
const ids = rows => rows.map(row => row.id).sort()
const change = (id, revision, tagVersion, ...tags) => ({ id, revision, tagVersion, tags })
const update = (changes, status = 200) => api(space + '/tags', { changes }, 'PUT', status)
const local = { revision:1, useModel:false }
const insights = id => space + '/' + id + '/insights'
async function upload(name, fields = [], content = body, destination = space, account = owner) {
  const form = new FormData()
  form.append('file', new Blob([content]), name)
  for (const [key, value] of fields) form.append(key, value)
  const response = await fetch(apiBase + '/' + destination + '/upload', {
    method:'POST', redirect:'error', signal:AbortSignal.timeout(30000), body:form,
    headers:{ Authorization:'Bearer ' + account.session.token }
  })
  assert.equal(response.status, 200)
  const result = await response.json()
  assert.equal(result.code, 0)
  return result.data
}
async function verifyFile(expected) {
  const file = (await api(space)).find(f => f.id === expected.id)
  assert.ok(file)
  for (const [key, value] of Object.entries(expected)) assert.deepEqual(file[key], value, key)
}
async function compareRetrieval(pair, tagged) {
  const exact = await search('#' + alias)
  const lexical = await search('口令遗忘')
  const semantic = await api(space + '/semantic', { ids:pair, q:'如何找回登录密码' })
  assert.deepEqual(exact, tagged ? [{ id:pair[0], locator:'标签', excerpt:'#' + alias }] : [])
  assert.deepEqual(await search(alias), exact)
  for (const rows of [lexical, semantic]) {
    assert.deepEqual(ids(rows), [...pair].sort())
    assert.ok(rows.every(r => r.excerpt === quote && r.locator === '第2行'))
  }
  return { exact:exact.length, lexical:lexical.length, semantic:semantic.length }
}

let teamId
try {
  const first = await upload('甲.txt')
  const other = await upload('乙.txt', [['tag','＃Ｂeta'], ['tag','beta'], ['tag','保留'], ['category','自定类'], ['expectedPath','[]']])
  await verifyFile(change(first,1,0))
  await verifyFile({ ...change(other,1,0,'Beta','保留'), category:'自定类' })
  const pair = [first,other]
  evidence.before = await compareRetrieval(pair,false)
  await update([change(first,1,0,alias)])
  evidence.after = await compareRetrieval(pair,true)
  const ask = (query,hybrid) => api(space + '/generate', { ids:[first], mode:'ask', query, hybrid, graph:true, useModel:false })
  assert.deepEqual((await ask(alias,false)).sources, [])
  const answer = await ask('如何找回登录密码',true)
  assert.equal(answer.text, quote + ' [1]')
  assert.match(answer.reasons[0], /语义相似度/)
  assert.equal(answer.sources.length, 1)
  const source = answer.sources[0]
  assert.deepEqual([source.id,source.revision,source.seq,source.body], [first,1,2,quote])
  evidence.checks.push('legacy-upload','multipart','retrieval','original-quote')

  // The second item is stale. The first must retain even its original tag version.
  await update([change(other,1,0,'不可保存'),change(first,1,0,'已过期')],409)
  await verifyFile(change(other,1,0,'Beta','保留'))
  await verifyFile(change(first,1,1,alias))
  await update([change(first,1,1)])
  await verifyFile(change(first,1,2))
  assert.deepEqual(await search('#' + alias), [])
  evidence.checks.push('atomic-409','clear')

  assert.equal((await api(insights(other))).generated, false)
  const suggestion = await api(insights(other),local)
  assert.ok(suggestion.generated && !suggestion.modelUsed && suggestion.engine === 'local')
  assert.ok(suggestion.tags.length && suggestion.tags.every(t => body.includes(t)))
  assert.deepEqual(await api(insights(other)), suggestion)
  assert.equal(suggestion.revision, 1)
  assert.ok(suggestion.summary.some(x => x.seq === 2 && x.locator === '第2行' && x.text === quote))
  await verifyFile(change(other,1,0,'Beta','保留'))
  await leader.api(insights(other),null,'GET',403)
  await leader.api(space + '/tags',{ changes:[change(other,1,0)] },'PUT',403)
  const team = await leader.api('team',{ teamName:'标签复核' + tag })
  teamId = team.teamId
  await leader.api('team/' + teamId + '/members',{ teamId, userId:owner.userId, teamRole:'member' })
  const shared = 'library/t' + teamId
  const copy = await api(space + '/' + other + '/share?target=t' + teamId,null,'POST')
  const copyInsights = shared + '/' + copy + '/insights'
  const [file] = await leader.api(shared)
  assert.equal(file.id, copy)
  assert.equal(file.category, '自定类')
  assert.deepEqual(file.tags, [])
  assert.equal((await leader.api(copyInsights)).generated, false)
  await leader.api(shared + '/tags',{ changes:[change(copy,1,0,'团队')] },'PUT')
  await leader.api(copyInsights,local)
  assert.equal((await api(copyInsights)).generated, true)
  const readOnly = await upload('丙.txt',[],body,shared,leader)
  const readOnlyInsights = shared + '/' + readOnly + '/insights'
  assert.equal((await api(readOnlyInsights)).generated,false)
  await api(readOnlyInsights,local,'POST',403)
  await api(shared + '/tags',{ changes:[change(copy,1,1),change(readOnly,1,0,'越权')] },'PUT',403)
  assert.deepEqual((await leader.api(shared)).find(f => f.id === readOnly).tags, [])
  await leader.api('team/' + teamId + '/members/' + owner.userId,null,'DELETE')
  await api(copyInsights,null,'GET',403)
  await api(shared + '/tags',{ changes:[change(copy,1,1)] },'PUT',403)
  assert.deepEqual((await leader.api(shared)).find(f => f.id === copy).tags, ['团队'])
  await verifyFile(change(other,1,0,'Beta','保留'))
  evidence.checks.push('insights','private-space-403','independent-team-copy','read-only-403','removed-member-403')

  const item = space + '/' + other
  const trash = space + '/trash/' + other
  const revised = '修订说明已入库。'
  assert.equal(await upload('乙.txt',[['replace',other]],revised), other)
  await verifyFile({ ...change(other,2,0,'Beta','保留'), category:'自定类' })
  assert.equal((await api(insights(other))).generated, false)
  await api(insights(other),local,'POST',409)
  await update([change(other,1,0)],409)
  assert.equal((await api(space + '/passages',[other]))[0].body, revised)
  await update([change(other,2,0,'临时')])
  await api(item + '/versions/1/restore',null,'POST')
  await verifyFile({ ...change(other,3,2,'Beta','保留'), category:'自定类' })
  assert.equal((await api(insights(other))).generated, false)
  const restored = await api(insights(other),{ ...local, revision:3 })
  assert.equal(restored.revision, 3)
  assert.deepEqual(restored.summary, suggestion.summary)
  await api(item,null,'DELETE')
  await api(insights(other),null,'GET',404)
  assert.deepEqual(await search('#Beta'), [])
  await api(space + '/semantic',{ ids:[other], q:'如何找回登录密码' },'POST',404)
  await api(trash + '/restore',null,'POST')
  assert.deepEqual(await api(insights(other)), restored)
  assert.deepEqual(ids(await search('#Beta')), [other])
  await api(item,null,'DELETE')
  await api(trash,null,'DELETE')
  await api(trash + '/restore',null,'POST',404)
  assert.deepEqual(await api(space + '/trash'), [])
  evidence.checks.push('replace','revert','trash','restore','purge')
  for (const id of [copy,readOnly]) {
    await leader.api(shared + '/' + id,null,'DELETE')
    await leader.api(shared + '/trash/' + id,null,'DELETE')
  }
  await api(space + '/' + first,null,'DELETE')
  await api(space + '/trash/' + first,null,'DELETE')
} finally {
  if (teamId) await leader.api('team/' + teamId,null,'DELETE')
  for (const user of [owner,leader]) await admin('user/' + user.userId,null,'DELETE')
}
writeFileSync(join(out,'checks.json'), JSON.stringify(evidence,null,2))
console.log('PASS library-tag-api', evidence.checks.length, 'scenarios')
