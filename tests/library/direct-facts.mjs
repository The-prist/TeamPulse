// Synthetic regression set for the first-party file assistant. Only run on a disposable local QA stack.
import {apiBase} from '../ui/local-target.mjs'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'

const materials = [
  '临海方案的复核编号为 LH-031。联调交接单号是 LH-031-B。\n测试说明存放在西楼 205 室。',
  '临湖方案的复核编号为 LH-109。临湖方案的负责人是杨和。',
  '临海方案的复核编号为 LH-029，已作废。',
  '北港例会地点为二楼 A206。北港例会的负责人是尚未确定。',
  '北港例会共有 28 人参加。',
  '南港例会的参会人数为 45 人。南港例会的地点为三楼 B308。',
  '归档资料\n雪竹已完成数据迁移。\n测试关联编号为「林间」。',
  '落樱交付的负责人是许宁，资料编号为 LY-619。',
  '本次收录 62 篇调研记录，抽查 7 篇。另有资料 2 份。',
  '核对记录。临海方案的复核编号为 LH-078。',
  '机器人Ｂ的序列号：ＢＣ－４２。负责人另行指定。',
  '报名表中的编号需由经办人填写。活动已经结束。',
  '立冬讲堂的场地费用为 900 元。',
  '立冬讲堂的设备费用为 400 元。',
  '雪竹二期已完成数据迁移。\n测试关联编号为「飞鱼」。',
  '闽江研讨会的地点为未央大厦。闽江研讨会实际参会人数为 27 人。',
  '闽江研讨会的地点为东楼 302 室（已取消）。闽江研讨会预计参会人数为 58 人。',
  '临海方案的复核编号为 LH-025，但已废止。临海方案的负责人是另行通知。',
  '临海方案的复核编号为 LH-026。\n本编号已撤销。',
  '云帆计划的现场培训地点为海棠厅，入口在南侧。',
  '云舟计划的现场培训地点为紫藤厅，入口在北侧。',
  '云帆计划的答疑地点为碧波楼一层。',
  '清溪下周将举办成果展示。\n会场位于学院报告厅，时间待定。',
  '清溪二期安排成果展示。\n会场位于图书馆。',
  '和风明天将举办设计讲座。\n地址为东馆四楼。',
]
const cases=[
  ['临海方案的复核编号是什么？',[1,2,3],[[1,'LH-031']]],
  ['临海方案的复核编号是什么？',[2,3,12],[]],
  ['临海方案的复核编号是什么？',[1,2,3,10],[[1,'LH-031'],[10,'LH-078']]],
  ['北港例会的地点在哪里？',[4,5,6],[[4,'二楼 A206']]],
  ['北港例会的参会人数是多少？',[4,6],[]],
  ['北港例会参会人数是多少？',[4,5,6],[[5,'28 人']]],
  ['请问，北港例会有多少人参加？',[4,5,6],[[5,'28 人']]],
  ['北港例会的负责人是谁？',[2,4,6],[]],
  ['雪竹的测试关联编号是什么？',[7,8,12],[[7,'林间']]],
  ['落樱交付的负责人是谁？',[2,7,8],[[8,'许宁']]],
  ['落樱交付的资料编号是什么？',[7,8,12],[[8,'LY-619']]],
  ['本次收录了多少篇调研记录？',[9,12],[[9,'62 篇']]],
  ['机器人B的序列号是多少？',[2,11],[[11,'ＢＣ－４２']]],
  ['立冬讲堂的场地费用是多少？',[13,14],[[13,'900 元']]],
  ['立冬讲堂的停车费用是多少？',[13,14],[]],
  ['雪竹的测试关联编号是什么？',[7,15],[[7,'林间']]],
  ['雪竹的测试关联编号是什么？',[15],[]],
  ['闽江研讨会的地点在哪里？',[16,17],[[16,'未央大厦']]],
  ['闽江研讨会的参会人数是多少？',[16,17],[[16,'27 人']]],
  ['临海方案的复核编号是什么？',[3,18,19],[]],
  ['临海方案的负责人是？',[2,18],[]],
  ['云帆计划的现场培训地点在哪里？',[20,21,22],[[20,'海棠厅']]],
  ['云帆计划的现场培训地点在哪里？',[21,22],[]],
  ['云帆计划的答疑地点是哪里？',[20,21,22],[[22,'碧波楼']]],
  ['清溪的成果展示会场在哪儿？',[23,24],[[23,'学院报告厅']]],
  ['清溪的成果展示会场在哪儿？',[24],[]],
  ['和风的设计讲座地点在哪里？',[22,23,25],[[25,'东馆四楼']]],
]
const api=async (path,body)=>{
  const form=body instanceof FormData
  const response=await fetch(apiBase+'/'+path,{method:'POST',redirect:'error',signal:AbortSignal.timeout(95000),
    headers:{...(!form?{'Content-Type':'application/json'}:{}),...(token?{Authorization:'Bearer '+token}:{})},
    body:form?body:JSON.stringify(body)})
  assert.equal(response.status,200,path)
  const result=await response.json()
  assert.equal(result.code,0,path)
  return result.data
}
let token
const user={username:'fact'+randomUUID().slice(0,8),password:'Qa!'+randomUUID()}
await api('auth/register',{...user,email:user.username+'@example.invalid'})
const login=await api('auth/login',user)
token=login.token
const home='library/p'+login.userId, ids=[]
for (const [n,body] of materials.entries()){
  const form=new FormData()
  form.append('file',new Blob([body]),'核对资料'+(n+1)+'.txt')
  ids.push(await api(home+'/upload',form))
}
const original=await api(home+'/passages',ids)
const records=[]
const modes=[[false,false,false],[true,false,false],[true,true,false],[true,true,true]]
for (const [query,scope,expected] of cases)for (const [hybrid,graph,useModel] of modes) {
  const answer=await api(home+'/generate',{mode:'ask',ids:scope.map(i=>ids[i-1]),query,hybrid,graph,useModel})
  const r={query,scope,hybrid,graph,useModel,answer:answer.text,engine:answer.engine,sources:answer.sources.map(s=>ids.indexOf(s.id)+1)}
  if(!expected.length) {
    assert.equal(r.engine,'无匹配',JSON.stringify(r))
    assert.match(r.answer,/未找到相关原文/)
    assert.deepEqual(r.sources,[])
  } else {
    assert.equal(answer.retrieval,hybrid?'关键词与语义联合检索':'关键词检索')
    if(useModel)assert.match(r.engine,/qwen/i,JSON.stringify(r))
    else assert.equal(r.engine,'原文摘录',JSON.stringify(r))
    assert.deepEqual([...r.sources].sort((a,b)=>a-b),expected.map(x=>x[0]).sort((a,b)=>a-b),JSON.stringify(r))
    assert.equal(r.answer.split('\n').length,expected.length)
    const quotes=r.answer.split('\n').map(line=>{
      const m=line.match(/^(.+) \[(\d+)\]$/)
      assert(m,JSON.stringify(r))
      const source=answer.sources[Number(m[2])-1]
      assert(source?.body.includes(m[1])&&source.locator)
      assert(original.some(o=>o.id===source.id&&o.revision===source.revision&&o.seq===source.seq&&o.body===source.body))
      return [ids.indexOf(source.id)+1,m[1]]
    })
    for (const [n,value] of expected)assert(quotes.some(([doc,text])=>n===doc&&text.includes(value)),JSON.stringify(r))
    assert.doesNotMatch(r.answer,/LH-031-B|交接单号|LH-029|LH-025|LH-026|飞鱼|已取消|预计|抽查|待定|尚未确定|测试说明/)
  }
  records.push(r)
}
assert.equal(records.length,cases.length*modes.length)
if(process.env.TP_EVIDENCE)writeFileSync(join(process.env.TP_EVIDENCE,'direct-facts.json'),JSON.stringify({materials,cases,records},null,2),{flag:'wx'})
console.log('PASS',cases.length,'direct questions and',records.length,'mode checks with exact source verification')
