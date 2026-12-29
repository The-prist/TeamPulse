import assert from 'node:assert/strict'

// Run against an isolated rank.mjs instance. This script uses synthetic text only.
const rawPort=process.env.TP_SEMANTIC_PORT??'18994'
const port=Number(rawPort)
assert(/^\d{1,5}$/.test(rawPort)&&port>0&&port<=65535,'Invalid TP_SEMANTIC_PORT')
async function post(path,body){
  const response=await fetch(`http://127.0.0.1:${port}/${path}`,{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),
    redirect:'error',signal:AbortSignal.timeout(55000)
  })
  assert.equal(response.status,200)
  return response.json()
}

const q='怎么重设密码'
const sentence='账户口令遗忘后可通过邮箱重新设置。'
const passages=['产品迭代进度将在周五公布。'+sentence,sentence,'周末图书馆闭馆时间调整。',q,'测'.repeat(450)]
const probe=await post('embed',{texts:[]})
assert.match(probe.model,/^[a-f0-9]{64}$/)
assert.deepEqual(probe.vectors,[])
const query=await post('embed',{texts:[q]})
const documents=await post('embed',{texts:passages})
const legacy=await post('rank',{q,passages})
assert.equal(query.model,probe.model)
assert.equal(documents.model,probe.model)
assert.equal(query.vectors.length,1)
assert.equal(legacy.length,passages.length)
assert.equal(documents.vectors.length,passages.length)
const [v]=query.vectors
assert(v.length>0&&v.length<=4096&&v.every(Number.isFinite))
let maxError=0
for(const [i,w] of documents.vectors.entries()){
  assert(w.length===v.length&&w.every(Number.isFinite))
  let dot=0,a=0,b=0
  for(let j=0;j<w.length;j++){
    dot+=v[j]*w[j]
    a+=v[j]*v[j]
    b+=w[j]*w[j]
  }
  const cosine=a===0||b===0?Number(a===b):dot/(Math.sqrt(a)*Math.sqrt(b))
  assert(Number.isFinite(legacy[i]))
  maxError=Math.max(maxError,Math.abs(legacy[i]-cosine))
}
assert(maxError<=1e-12)
console.log(JSON.stringify({model:probe.model,dimensions:v.length,count:legacy.length,maxError}))
