// Functional acceptance against a local, disposable QA installation. No hardware required.
import assert from 'node:assert/strict'
import {randomUUID,createHmac} from 'node:crypto'
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {apiBase,origin,verificationDatabase} from '../ui/local-target.mjs'
import {roles,verifySession} from '../ui/role-contract.mjs'

assert(process.env.TP_TEST_UI && /^tp_qa[a-z0-9_]+$/.test(verificationDatabase()))
const tag='qae'+randomUUID().slice(0,8)
const report=[]
let calls=0
function step(label){
  report.push({label,calls})
  if(process.env.TP_EVIDENCE) writeFileSync(join(process.env.TP_EVIDENCE,'business.json'),JSON.stringify(report,null,2))
  console.log('PASS',label,'('+calls+')')
}

function client(token){
  return async (path,body,method=body===undefined?'GET':'POST',expected=200)=>{
    const url=path.startsWith('iot/') ? origin+'/'+path : apiBase+'/'+path
    const response=await fetch(url,{
      method,redirect:'error',signal:AbortSignal.timeout(40000),
      headers:{'Content-Type':'application/json',Origin:origin,...(token?{Authorization:'Bearer '+token}:{})},
      body:body===undefined?undefined:JSON.stringify(body)
    })
    calls++
    const data=await response.json()
    const operation=method+' '+path.split('?')[0]
    assert.equal(response.status,expected,operation+' HTTP '+response.status+' code '+data.code)
    if (expected===200) assert.equal(data.code,0,operation)
    else assert.notEqual(data.code,0,operation)
    return data.data
  }
}
const guest=client()
const login=(username,password)=>guest('auth/login',{username,password})
const vars={employee:'EMP',leader:'LEAD',hr:'HR',auditor:'AUDIT',manager:'MANAGER',sysadmin:'ADMIN'}
const people={}
for (const role of roles){
  const prefix=vars[role]
  const user=process.env[prefix+'_USER'],pass=process.env[prefix+'_PASS']
  assert(user&&pass,'Missing '+prefix+' account')
  const session=await login(user,pass)
  verifySession(role,session)
  const api=client(session.token)
  const me=await api('auth/me')
  verifySession(role,me)
  assert.equal(me.userId,session.userId)
  assert.equal(me.employeeNo,session.employeeNo)
  await api('dashboard/me')
  people[role]=api
}
const {sysadmin:admin,hr,auditor:audit}=people
assert.ok(await admin('dashboard/admin'))
assert.ok(await admin('dashboard/trend'))
assert.ok((await admin('department/options')).length)
assert.equal((await admin('role/options')).length,6)
step('六角色登录、会话、部门与角色选项、个人和公司概览')

const create=async (index)=>{
  const username=tag+index
  const password='QA!9'+randomUUID()
  const employeeNo=username.toUpperCase()
  const {userId}=await admin('user',{username,employeeNo,password,email:username+'@example.invalid',nickname:'验收成员'+index})
  assert.ok(Number.isSafeInteger(userId))
  await admin('user/'+userId,{departmentId:2,nickname:'验收同事'+index},'PUT')
  const profile=await admin('user/'+userId)
  assert.equal(profile.employeeNo,employeeNo)
  assert.equal(profile.departmentId,2)
  return {username,password,employeeNo,userId}
}
const one=await create(1),two=await create(2)
const {userId,employeeNo}=one
assert.equal((await admin('user/list?keyword='+tag)).total,2)
assert.ok((await admin('user/options')).some(x=>x.userId===userId))
const initial=client((await login(one.username,one.password)).token)
await initial('user/self',{nickname:'验收负责人'},'PUT')
assert.equal((await initial('user/self')).nickname,'验收负责人')
const next='QA!2'+randomUUID()
await initial('user/self/password',{oldPassword:one.password,newPassword:next},'PUT')
assert.equal((await login(one.username,next)).userId,userId)
const reset='QA!3'+randomUUID()
await admin('user/'+userId+'/password',{newPassword:reset},'PUT')
const me=client((await login(one.username,reset)).token)
const peer=client((await login(two.username,two.password)).token)
step('用户增查改、个人资料、主动改密、管理员重置和重新登录')

const teamName=tag+'验收组'
const {teamId}=await me('team',{teamName,description:'验收资料'})
const team='team/'+teamId
await me(team,{teamName,description:'迁移'+tag},'PUT')
assert.equal((await me(team)).description,'迁移'+tag)
assert.ok((await me('team/list?keyword='+encodeURIComponent('迁移'+tag))).records.some(t=>t.teamId===teamId))
await me(team+'/members/'+userId+'/role',{teamRole:'member'},'PUT',400)
await me(team+'/members',{teamId,userId:two.userId,teamRole:'member'})
assert.equal((await me(team+'/members')).length,2)
assert.ok((await peer('team/my')).some(t=>t.teamId===teamId))
const member=team+'/members/'+two.userId
await me(member+'/role',{teamRole:'leader'},'PUT')
assert.equal((await me(member+'/role')).teamRole,'leader')
await me(member+'/role',{teamRole:'member'},'PUT')
assert.equal((await me(member+'/role')).teamRole,'member')
step('团队建档、描述检索、加入、角色调整和唯一负责人保护')

const startTime='2027-03-30T20:00:00',endTime='2027-04-02T08:00:00'
const {scheduleId}=await me('schedule',{title:tag,content:'跨月日程',startTime,endTime,teamId,priority:'high'})
const schedule='schedule/'+scheduleId
await me(schedule,{title:tag+'季度复盘',location:'会议室 A',startTime,endTime},'PUT')
assert.equal((await me(schedule)).title,tag+'季度复盘')
const range='schedule?keyword='+tag+'&from=2027-04-01&to=2027-04-01'
assert.equal((await me(range)).total,0)
assert.equal((await me(range+'&overlap=true')).records[0].scheduleId,scheduleId)
for (const status of ['doing','canceled','todo']){
  await me(schedule+'/status',{status})
  assert.equal((await me(schedule)).status,status)
}
assert.equal((await me('schedule/summary?teamId='+teamId)).todo,1)
step('跨月日程、编辑、列表与日历的日期语义、状态和汇总')

const logDate='2026-12-15'
const {worklogId}=await me('worklog',{title:tag+'记录',content:'会议内容',logDate,relatedTeamId:teamId,relatedScheduleId:scheduleId})
const log='worklog/'+worklogId
await me(log,{title:tag+'改名'},'PUT')
const updated=await me(log)
assert.equal(updated.relatedScheduleId,scheduleId)
assert.equal(updated.relatedTeamId,teamId)
await me(log,{clearRelatedSchedule:true,clearRelatedTeam:true},'PUT')
const unlinked=await me(log)
assert.equal(unlinked.relatedScheduleId??null,null)
assert.equal(unlinked.relatedTeamId??null,null)
assert.equal(unlinked.content,'会议内容')
assert.equal((await me('worklog?keyword='+tag)).records[0].worklogId,worklogId)
assert.equal((await me('worklog/statistics?from='+logDate+'&to='+logDate)).logCount,1)
step('工作日志关联、改名保留数据、显式清空关联、搜索与统计')

const board=async suffix=>{
  const {kanbanId}=await me('kanban',{teamId,kanbanName:tag+suffix})
  const path='kanban/'+kanbanId
  const detail=()=>me(path+'/detail')
  const {columns}=await detail()
  assert.equal(columns.length,3)
  await me(path,{kanbanName:tag+suffix+'复盘',teamId,description:'团队资料整理'},'PUT')
  assert.equal((await detail()).kanban.kanbanName,tag+suffix+'复盘')
  return {kanbanId,path,detail,columns}
}
const a=await board('A'),b=await board('B')
assert.equal((await me('kanban?teamId='+teamId)).total,2)
assert.equal((await peer('kanban/my')).filter(k=>k.teamId===teamId).length,2)
const extra=await me(a.path+'/columns',{columnName:'等待验收'})
assert.ok((await a.detail()).columns.some(c=>c.columnId===extra.columnId))
await me('kanban/columns/'+extra.columnId,undefined,'DELETE')
assert.equal((await a.detail()).columns.length,3)
const {itemId}=await me(a.path+'/items',{scheduleId,columnId:a.columns[1].columnId})
assert.equal((await me(schedule)).status,'doing')
await me(a.path+'/items',{scheduleId},'POST',409)
await me(b.path+'/items',{scheduleId,columnId:b.columns[1].columnId})
const item='kanban/items/'+itemId
await me(item+'/assign?assigneeId='+two.userId,undefined,'PUT')
assert.equal((await a.detail()).cards[0].assigneeId,two.userId)
await me(item+'/assign',undefined,'PUT')
assert.equal((await a.detail()).cards[0].assigneeId??null,null)
await me(item+'/move',{columnId:a.columns[2].columnId,sortOrder:1},'PUT')
assert.equal((await me(schedule)).status,'done')
assert.equal((await b.detail()).cards[0].columnId,b.columns[2].columnId)
await me(schedule+'/status',{status:'todo'})
for(const x of [a,b]){
  const card=(await x.detail()).cards[0]
  assert.equal(card.columnId,x.columns[0].columnId)
  assert.equal(card.scheduleTitle,tag+'季度复盘')
}
step('跨看板任务、新增与删除列、重复加卡拦截、分配与取消、状态双向同步')

const word='测试'+tag
const {wordId}=await admin('sensitive-word',{word,replacement:'已处理'})
const wordPath='sensitive-word/'+wordId
const sensitive=()=>admin('sensitive-word/check?content='+encodeURIComponent('内容'+word))
assert.equal((await sensitive()).hit,true)
assert.equal((await admin('sensitive-word?keyword='+tag)).records[0].wordId,wordId)
await admin(wordPath,{word,replacement:'已过滤',status:'active'},'PUT')
const related={relatedType:'schedule',relatedId:scheduleId}
const query='?relatedType=schedule&relatedId='+scheduleId
await me('comment',{...related,content:'验收：'+word})
const parent=(await me('comment'+query)).records[0]
assert.ok(parent.content.includes('已过滤') && !parent.content.includes(word))
assert.equal((await admin('comment/admin/page'+query)).records[0].originalContent,'验收：'+word)
assert.equal((await hr('comment/admin/page'+query)).records[0].originalContent??null,null)
assert.equal((await hr('comment/admin/page'+query+'&keyword='+encodeURIComponent(word))).total,0)
await peer('comment',{...related,content:'已查阅',replyTo:parent.commentId})
const thread=(await me('comment/tree'+query))[0]
assert.equal(thread.children[0].content,'已查阅')
const reply='comment/'+thread.children[0].commentId
await peer(reply,{content:tag+'回复已更新'},'PUT')
assert.equal((await admin('comment/admin/page'+query+'&keyword='+encodeURIComponent(tag+'回复已更新'))).records[0].content,tag+'回复已更新')
await peer(reply,undefined,'DELETE')
await admin('comment/'+parent.commentId,undefined,'DELETE')
assert.equal((await me('comment'+query)).total,0)
await admin(wordPath,undefined,'DELETE')
assert.equal((await sensitive()).hit,false)
step('词库增改查删、评论过滤与回复树、本人编辑、管理检索和删除')

const deviceSn='QA-'+tag
const created=await admin('devices',{deviceSn,deviceName:'验收终端',location:'QA'})
const deviceId=created.device.id
assert.ok(deviceId && created.secret)
const devicePath='devices/'+deviceId
await admin(devicePath,{deviceName:'临时验收终端',location:'测试区',status:'OFFLINE'},'PUT')
const readDevice=async()=> (await admin('devices?keyword='+deviceSn)).records[0]
assert.equal((await readDevice()).location,'测试区')
assert.ok(!(await readDevice()).secret)
const {secret}=await admin(devicePath+'/secret',{},'PUT')
assert.ok(secret && secret!==created.secret)
const sign=(...parts)=>createHmac('sha256',secret).update(parts.join('|')).digest('hex')
const hbNonce=randomUUID()
await guest('iot/v1/heartbeat',{deviceSn,nonce:hbNonce,sign:sign(deviceSn,hbNonce),firmwareVersion:'QA1'})
assert.equal((await readDevice()).status,'ONLINE')
assert.ok(await admin('devices/statistics'))
const clock=new Date()
const local=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
const stamp=local(clock)+' '+clock.toTimeString().slice(0,8)
const nonce=randomUUID()
const punch={deviceSn,employeeNo,punchTime:stamp,punchType:'CHECK_IN',nonce,messageId:randomUUID(),
  sign:sign(deviceSn,employeeNo,stamp,nonce)}
const ack=await guest('iot/v1/punch',punch)
assert.ok(ack.recordId)
assert.equal(ack.code,0)
assert.equal((await guest('iot/v1/punch',punch)).recordId,ack.recordId)
const records=()=>hr('attendance/records?userId='+userId)
assert.equal((await records()).total,1)
step('注册与编辑模拟设备、密钥轮换、HTTP 心跳、签名打卡和重复投递去重')

const past=n=>{const d=new Date(clock); d.setDate(d.getDate()-n);return local(d)}
const workDate=past(1)
const manual=await hr('attendance/manual',{employeeNo,punchTime:workDate+' 08:31:00',punchType:'CHECK_IN',remark:'QA签到'})
assert.ok(manual.id)
const proposals=[]
for (const [time,reason] of [['18:08:00','漏签退'],['17:59:00','待核对']]){
  const result=await me('makeup',{punchTime:workDate+' '+time,punchType:'CHECK_OUT',reason})
  proposals.push(result.requestId)
}
assert.equal((await me('makeup/mine')).total,2)
const pending=(await hr('makeup/pending?size=100')).records
assert.ok(proposals.every(id=>pending.some(r=>r.requestId===id)))
for (const [index,id] of proposals.entries()) {
  await hr('makeup/'+id+'/review',{approved:index===0,remark:index===0?'确认':'时间不一致'})
}
const mine=(await me('makeup/mine')).records
const reviewed=(await hr('makeup/reviewed?size=100')).records
for (const list of [mine,reviewed]){
  const accepted=list.find(r=>r.requestId===proposals[0])
  assert.equal(accepted.status,'approved')
  assert.ok(accepted.recordId)
  assert.equal(list.find(r=>r.requestId===proposals[1]).status,'rejected')
}
assert.equal((await records()).total,3)
const dated='?from='+workDate+'&to='+workDate
const daily=(await me('attendance/my'+dated))[0]
assert.ok(daily.firstCheckIn && daily.lastCheckOut)
assert.equal((await hr('attendance/employee/'+userId+dated)).records.length,2)
assert.ok((await hr('attendance/calendar'+dated)).some(r=>r.userId===userId && r.lastCheckOut))
assert.ok((await hr('attendance/trend'+dated)).length)
assert.ok((await hr('attendance/overview?date='+workDate)).checkedIn>0)
assert.ok((await me('attendance/recent')).every(r=>r.userId===userId))
const rule=await hr('attendance/rule')
const settings=['workStart','workEnd','workDays','lateGraceMinutes','earlyGraceMinutes']
const current=Object.fromEntries(settings.map(k=>[k,rule[k]]))
const saved=await hr('attendance/rule',current,'PUT')
for(const key of settings)assert.equal(saved[key],current[key])
step('手工补卡、申请、同意和驳回、明细回写、个人记录、统计、规则原值保存')

const library='library/p'+userId
const fileId=await me(library+'/folder?name='+tag,{})
await me(library+'/'+fileId,{name:tag+'资料'},'PUT')
assert.ok((await me(library)).some(f=>f.id===fileId && f.name===tag+'资料'))
await me(library+'/'+fileId,undefined,'DELETE')
await me(library+'/trash/'+fileId+'/restore',{})
assert.ok((await me(library)).some(f=>f.id===fileId))
assert.ok(await audit('audit/options'))
for(const [action,id] of [
  ['user.create',userId],['team.create',teamId],['team.member.role',teamId],
  ['device.create',deviceId],['attendance.manual',manual.id],['sensitive.create',wordId],
  ['library.folder',fileId],['library.edit',fileId],['library.delete',fileId],['library.restore',fileId]
]){
  const list=await audit('audit?action='+action+'&size=100&result=SUCCESS')
  const record=list.records.find(x=>x.resourceId===String(id) && x.action===action)
  assert.ok(record && record.traceId,'Missing resource/trace '+action)
  const detail=await audit('audit/'+record.id)
  assert.equal(detail.traceId,record.traceId)
  assert.equal(detail.resourceId,String(id))
  assert.ok(!JSON.stringify(detail).includes(secret) && !JSON.stringify(detail).includes(created.secret))
}
const failure=(await audit('audit?action=team.member.role&result=FAILURE')).records
assert.ok(failure.some(x=>x.resourceId===String(teamId)))
step('按对象核对十类成功审计及失败记录、追踪编号、设备密钥排除')

await admin(devicePath,undefined,'DELETE')
assert.equal((await admin('devices?keyword='+deviceSn)).total,0)
for (const path of [a.path,b.path,log,schedule,member])await me(path,undefined,'DELETE')
assert.equal((await me(team+'/members')).length,1)
await me(team,undefined,'DELETE')
assert.ok(!(await me('team/my')).some(t=>t.teamId===teamId))
for (const id of [two.userId,one.userId])await admin('user/'+id,undefined,'DELETE')
assert.equal((await admin('user/list?keyword='+tag)).total,0)
const archived=await hr('attendance/employee/'+userId+dated)
assert.equal(archived.archived,true)
assert.equal(archived.userName,'已删除员工')
assert.equal(archived.employeeNo,employeeNo)
assert.equal(archived.records.length,2)
const overview=await hr('attendance/overview')
assert.ok(overview.checkedIn<=overview.totalEmployees)
step('删除本轮设备、看板、日志、日程、团队关系与临时账号并回查')

assert.ok((await guest('public/regions')).length)
assert.ok(await guest('public/sky-context'))
assert.ok((await guest('public/login-guard')).captchaThreshold>0)
assert.ok((await guest('public/captcha')).token)
await guest('public/captcha/verify',{},'POST',400)
assert.ok((await guest('public/login-guard/attempt',{username:''})).captchaThreshold>0)
step('行政区、天气上下文、登录提示、验证码签发与空表单校验')
