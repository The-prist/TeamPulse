// Three isolated accounts, one local CPU model. Run only with a local QA profile.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { apiBase } from '../ui/local-target.mjs'

async function post(path, data, token) {
  const form=data instanceof FormData
  const response=await fetch(apiBase+path, {
    method:'POST', body:form?data:JSON.stringify(data),
    headers:{...(token?{Authorization:'Bearer '+token}:{}),...(form?{}:{'Content-Type':'application/json'})},
    signal:AbortSignal.timeout(95000)
  })
  assert.equal(response.status,200,path)
  const result=await response.json()
  assert.equal(result.code,0,path)
  return result.data
}

async function prepare(body) {
  const username='qc'+randomUUID().slice(0,8),password='Test!'+randomUUID()
  await post('/auth/register',{username,password,email:username+'@example.invalid'})
  const {token,userId}=await post('/auth/login',{username,password})
  const file=new FormData(), path='/library/p'+userId
  file.append('file',new Blob([body]),'材料.txt')
  const id=await post(path+'/upload',file,token)
  return async () => {
    const r=await post(path+'/generate',{mode:'classify',ids:[id],useModel:true},token)
    assert.match(r.engine,/qwen/i)
    assert.equal(r.sources.length,1)
    assert.equal(r.sources[0].id,id)
    assert.equal(r.sources[0].body,body)
    return r.text
  }
}

const accounts=await Promise.all([
  '青岚项目周会会议纪要。参会人员王欣、李明。会议议程如下。会议决定下周验收。',
  '星桥系统测试报告。测试用例执行完毕，实际结果与预期一致，用例全部通过。',
  '东湖课程实验记录。实验目的为测量位移。实验步骤包括调零、采样和记录实验数据。'
].map(prepare))
const sequential=[]
for(const classify of accounts)sequential.push(await classify())
assert(new Set(sequential).size>=2,'This fixture must exercise different classifications')
const concurrent=await Promise.all(accounts.map(classify=>classify()))
assert.deepEqual(concurrent,sequential)
if(process.env.TP_EVIDENCE)writeFileSync(join(process.env.TP_EVIDENCE,'model-isolation.json'),
  JSON.stringify({accounts:accounts.length,serial:sequential,parallel:concurrent,sourceChecks:6},null,2))
console.log('PASS isolated local classifications, sequential and simultaneous,',sequential.join(' / '))
