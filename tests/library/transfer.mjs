// Independent synthetic prompts, never used to tune thresholds. Retrieval only, no chat calls.
import {apiBase} from '../ui/local-target.mjs'
import {randomUUID} from 'node:crypto'
import {readFileSync,writeFileSync,existsSync} from 'node:fs'
import assert from 'node:assert/strict'
const out=process.argv[2]
assert(out&&!existsSync(out))
const {documents,questions}=JSON.parse(readFileSync(new URL('./transfer.json',import.meta.url)))
const rounds=[]
for(let round=1;round<=3;round++){
 const username='transfer'+randomUUID().slice(0,8),password='Run!'+randomUUID()
 let token
 async function post(path,data){
  const form=data instanceof FormData
  const r=await fetch(apiBase+'/'+path,{method:'POST',redirect:'error',signal:AbortSignal.timeout(60000),
    headers:{...(form?{}:{'Content-Type':'application/json'}),...(token?{Authorization:'Bearer '+token}:{})},
    body:form?data:JSON.stringify(data)})
  assert.equal(r.status,200,path)
  const result=await r.json()
  assert.equal(result.code,0)
  return result.data
 }
 await post('auth/register',{username,password,email:username+'@example.invalid'})
 const login=await post('auth/login',{username,password})
 token=login.token
 const base='library/p'+login.userId
 const ids=[]
 for(const [i,text] of documents.entries()){
  const form=new FormData()
  form.append('file',new Blob([text]),'材料'+(i+1)+'.txt')
  ids.push(await post(base+'/upload',form))
 }
 const pairs=[]
 for(const [query,facts] of questions){
  for(const [id,term] of facts)assert(documents[id-1].includes(term))
  const entry={query,facts}
  for(const graph of (round+pairs.length)%2?[false,true]:[true,false]){
   const r=await post(base+'/generate',{mode:'ask',query,ids,hybrid:true,graph,useModel:false})
   assert.equal(r.retrieval,'关键词与语义联合检索')
   const sources=r.sources.map(s=>{
    const i=ids.indexOf(s.id)
    assert(i>=0&&s.body===documents[i])
    return i+1
   })
   const top=[...new Set(sources)].slice(0,3)
   const matched=top.filter(i=>facts.some(([id])=>id===i)).length
   entry[graph?'on':'off']={top,recall:facts.length?matched/facts.length:null,
     precision:facts.length?matched/Math.max(1,top.length):null,noSource:!sources.length}
  }
  pairs.push(entry)
 }
 const scores={}
 for(const mode of ['off','on']){
  const pos=pairs.filter(p=>p.facts.length)
  const mean=k=>pos.reduce((s,p)=>s+p[mode][k],0)/pos.length
  scores[mode]={recall3:mean('recall'),precisionReturned:mean('precision'),
    emptyNegatives:pairs.filter(p=>!p.facts.length&&p[mode].noSource).length}
 }
 console.log('Measured retrieval',round,JSON.stringify(scores))
 rounds.push({round,scores,pairs})
}
writeFileSync(out,JSON.stringify(rounds,null,2),{flag:'wx'})
