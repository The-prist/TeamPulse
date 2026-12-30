// Run on a disposable local QA installation. Each round creates a fresh user.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {readFileSync, writeFileSync, existsSync} from 'node:fs'
import {join} from 'node:path'
import {apiBase,origin} from '../ui/local-target.mjs'

const [files,output]=process.argv.slice(2)
assert(files&&output&&!existsSync(output),'Specify fixture folder and a new results file')
assert(!['18086','19393','19391'].includes(new URL(origin).port),'Do not run against the demo')
const cases=[
  ['sample.docx','TIDE4203','表格'],
  ['sample.docx','终验签章','段落'],
  ['sample.pdf','联调负责人','第7页'],
  ['sample.md','离线配额','第152行']
]
const fixtures=new Map(cases.map(([name])=>[name,readFileSync(join(files,name))]))
const results=[]
for(let round=1;round<=3;round++){
  const username='mixed'+randomUUID().slice(0,8),password='Verify!'+randomUUID()
  let token
  async function call(path,body,raw=false) {
    const form=body instanceof FormData
    const res=await fetch(apiBase+'/'+path,{redirect:'error',signal:AbortSignal.timeout(30000),
      method:body?'POST':'GET',headers:{...(form?{}:{'Content-Type':'application/json'}),
        ...(token?{Authorization:'Bearer '+token}:{})},body:form?body:JSON.stringify(body)})
    assert.equal(res.status,200,path)
    if(raw)return Buffer.from(await res.arrayBuffer())
    const json=await res.json()
    assert.equal(json.code,0,path)
    return json.data
  }
  await call('auth/register',{username,password,email:username+'@example.invalid'})
  const login=await call('auth/login',{username,password})
  token=login.token
  const base='library/p'+login.userId
  const ids=new Map()
  for(const [name,data] of fixtures){
    const form=new FormData()
    form.append('file',new Blob([data]),name)
    const id=await call(base+'/upload',form)
    ids.set(name,id)
    assert.deepEqual(await call(base+'/'+id+'/download',undefined,true),data)
  }
  const passages=await call(base+'/passages',[...ids.values()])
  const samples=cases.map(([name,q,location])=>{
    const p=passages.find(p=>p.id===ids.get(name)&&p.body.includes(q))
    assert(p&&p.locator.startsWith(location),name+' / '+q)
    return {name,q,locator:p.locator}
  })
  const levels=[]
  for(const clients of [1,4,8]){
    const times=[]
    const start=performance.now()
    await Promise.all(Array.from({length:clients},async (_,i)=>{
      for(let j=0;j<12;j++){
        const [name,q]=cases[(i+j)%cases.length]
        const then=performance.now()
        const hits=await call(base+'/search?q='+encodeURIComponent(q))
        assert.equal(hits.length,1,q)
        assert.equal(hits[0].id,ids.get(name))
        assert(hits[0].excerpt.includes(q),q)
        times.push(Math.round((performance.now()-then)*10)/10)
      }
    }))
    const elapsed=performance.now()-start
    times.sort((a,b)=>a-b)
    assert.equal(times.length,clients*12)
    levels.push({clients,requests:times.length,seconds:+(elapsed/1000).toFixed(3),
      p50ms:times[Math.ceil(times.length*.5)-1],p95ms:times[Math.ceil(times.length*.95)-1],maxMs:times.at(-1),times})
  }
  assert.deepEqual(await call(base+'/passages',[...ids.values()]),passages)
  results.push({round,samples,levels,downloads:ids.size,passages:passages.length})
  console.log('PASS mixed files and search',round,levels.map(l=>l.p95ms))
}
writeFileSync(output,JSON.stringify(results,null,2),{flag:'wx'})
