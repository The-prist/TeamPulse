// Independent synthetic cases. Check isolation, versioning, evidence and actual
// model availability. Classification scores are measurements, not assertions.
import {readFileSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
import {apiBase} from '../ui/local-target.mjs'

const labels=JSON.parse(readFileSync(new URL('./category-check.json',import.meta.url),'utf8'))
let token
async function post(path, payload) {
  const form=payload instanceof FormData
  const res=await fetch(apiBase+'/'+path,{
    method:'POST',body:form?payload:JSON.stringify(payload),signal:AbortSignal.timeout(90000),
    headers:{...(token?{Authorization:'Bearer '+token}:{}),...(form?{}:{'Content-Type':'application/json'})}
  })
  const reply=await res.json()
  if(res.status===400&&reply.message?.includes('未给出有效类别'))return null
  assert.equal(res.status,200)
  assert.equal(reply.code,0)
  return reply.data
}
const username='cateval'+randomUUID().slice(0,8),password='Run!'+randomUUID()
await post('auth/register',{username,password,email:username+'@example.invalid'})
const session=await post('auth/login',{username,password})
token=session.token
const key='library/p'+session.userId
const rows=[]
let id
for(const [label,texts] of Object.entries(labels))for(const text of texts){
  const file=new FormData()
  file.append('file',new Blob([text]),'资料.txt')
  const current=await post(key+'/upload'+(id?'?replace='+id:''),file)
  if(id)assert.equal(current,id)
  id=current
  const [part]=await post(key+'/passages',[id])
  assert.equal(part.body,text)
  assert.equal(part.revision,rows.length+1)
  const answer=await post(key+'/generate',{ids:[id],mode:'classify',useModel:true})
  if(answer){
    assert.match(answer.engine,/qwen/i)
    assert.deepEqual(answer.sources,[part])
    assert(Object.hasOwn(labels,answer.text))
  }
  assert(Object.hasOwn(labels,part.category))
  rows.push({expected:label,rule:part.category,predicted:answer?.text??'未给出有效类别'})
}
assert.equal(rows.length,32)
const matched=rows.filter(r=>r.expected===r.predicted).length
const ruleMatched=rows.filter(r=>r.expected===r.rule).length
const assistedMatched=rows.filter(r=>r.expected===(r.rule==='其他资料'&&Object.hasOwn(labels,r.predicted)?r.predicted:r.rule)).length
if(process.env.TP_EVIDENCE)writeFileSync(join(process.env.TP_EVIDENCE,'category-check.json'),
  JSON.stringify({matched,ruleMatched,assistedMatched,n:rows.length,rows},null,2))
console.log('PASS',rows.length,'revisions with original passages,',matched,'synthetic label matches')
console.log('Default category hits',ruleMatched,'simulated fallback hits',assistedMatched)
