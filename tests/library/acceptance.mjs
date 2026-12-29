// Run only on the disposable local verification installation. No credentials in output.
import {readFileSync,writeFileSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
import {apiBase} from '../ui/local-target.mjs'
const base=apiBase+'/'
const sample=JSON.parse(readFileSync(new URL('./acceptance.json',import.meta.url)))
const username='eval'+randomUUID().slice(0,8),password='Verify!'+randomUUID()
let token
async function api(path,body,method=body?'POST':'GET'){
 const form=body instanceof FormData
 const r=await fetch(base+path,{method,headers:{...(form?{}:{'Content-Type':'application/json'}),...(token?{Authorization:'Bearer '+token}:{})},body:form?body:JSON.stringify(body)})
 const data=await r.json()
 if(!r.ok||data.code!==0)throw Error(data.message||String(r.status))
 return data.data
}
await api('auth/register',{username,password,email:username+'@example.invalid'})
const login=await api('auth/login',{username,password})
token=login.token
console.log('fixture',username,login.userId)
const p='library/p'+login.userId
const ids=[],docs=[],questions=[]
const model=(await api('library')).model
assert(model)
for(const [name,expected,text] of sample.documents){
 const form=new FormData()
 form.append('file',new Blob([text??readFileSync(new URL('./docs/'+name,import.meta.url))]),name)
 ids.push(await api(p+'/upload',form))
}
const originals=await api(p+'/passages',ids)
for(const [i,id] of ids.entries()){
 const [name,expected]=sample.documents[i]
 const parts=originals.filter(s=>s.id===id)
 assert(parts.length>0)
 const rule=parts[0].category
 let suggested
 try{
  const answer=await api(p+'/generate',{ids:[id],mode:'classify',useModel:true})
  assert.equal(answer.engine,model)
  suggested=answer.text
 }catch(e){
  if(!e.message.includes('有效类别'))throw e
  suggested='未给出有效类别'
 }
 docs.push({name,expected,rule,suggested,body:parts.map(s=>s.body).join('\n')})
 console.log('classify',name,rule,suggested)
}
for(const [type,q,facts] of sample.questions){
 for(const [number,phrase] of facts)assert(docs[number-1].body.includes(phrase),phrase)
 const pair={type,q,facts}
 const sequence=(Number(process.env.ROUND||1)+questions.length)%2?[false,true]:[true,false]
 for(const graph of sequence){
  const started=performance.now()
  const r=await api(p+'/generate',{ids,mode:'ask',query:q,graph,hybrid:true,useModel:true})
  const ms=Math.round(performance.now()-started)
  assert.equal(r.retrieval,'关键词与语义联合检索')
  if(r.sources.length)assert.equal(r.engine,model)
  const sources=r.sources.map((s,j)=>{
   assert(originals.some(o=>o.id===s.id&&o.seq===s.seq&&o.revision===s.revision&&o.body===s.body))
   return {doc:ids.indexOf(s.id)+1,seq:s.seq,locator:s.locator,body:s.body,reason:r.reasons[j]}
  })
  const quotes=[]
  if(!sources.length)assert.match(r.text,/未找到相关原文/)
  else for(const line of r.text.split('\n')){
   const m=line.match(/^(.+) \[(\d+)\]$/)
   assert(m&&sources[m[2]-1]?.body.includes(m[1]),line)
   quotes.push({doc:sources[m[2]-1].doc,text:m[1]})
  }
  const top=[...new Set(sources.map(s=>s.doc))].slice(0,3)
  const hit=facts.filter(([id])=>top.includes(id)).length
  const covered=facts.filter(([id,term])=>quotes.some(c=>c.doc===id&&c.text.includes(term))).length
  pair[graph?'on':'off']={top,recall:facts.length?hit/facts.length:null,
    precision:facts.length?hit/Math.max(top.length,1):null,coverage:facts.length?covered/facts.length:null,
    citations:quotes.length,text:r.text,ms,sources}
 }
 console.log('tested',type,q,pair.off.coverage,pair.on.coverage)
 questions.push(pair)
}
assert.deepEqual(originals,await api(p+'/passages',ids))
const evaluation={model,docs,questions}
writeFileSync(process.argv[2]||'acceptance-result.json',JSON.stringify(evaluation,null,2))
console.log('PASS',docs.length,'documents',questions.length,'paired questions')
