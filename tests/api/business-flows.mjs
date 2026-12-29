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
  return async (path,body,method=body===undefined?'GET':'POST',expected=200,expectedCode)=>{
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
    else if (expectedCode!=null) assert.equal(data.code,expectedCode,operation)
    else assert.notEqual(data.code,0,operation)
    return data.data
  }
}
const guest=client()
const login=(username,password)=>guest('auth/login',{username,password})
const vars={employee:'EMP',leader:'LEAD',hr:'HR',auditor:'AUDIT',manager:'MANAGER',sysadmin:'ADMIN'}
const people={}, sessions={}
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
  sessions[role]=me
}
const {sysadmin:admin,hr,auditor:audit}=people
assert.ok(await admin('dashboard/admin'))
assert.ok(await admin('dashboard/trend'))
const departments=await admin('department/options')
assert.ok(departments.length>=2)
assert.equal((await admin('role/options')).length,6)
step('六角色登录、会话、部门与角色选项、个人和公司概览')

const create=async (index)=>{
  const username=tag+index
  const password='QA!9'+randomUUID()
  const employeeNo=username.toUpperCase()
  const {userId}=await admin('user',{username,employeeNo,password,email:username+'@example.invalid',nickname:'验收成员'+index})
  assert.ok(Number.isSafeInteger(userId))
  await admin('user/'+userId,{departmentId:sessions.manager.departmentId,nickname:'验收同事'+index},'PUT')
  const profile=await admin('user/'+userId)
  assert.equal(profile.employeeNo,employeeNo)
  assert.ok(profile.departmentId && profile.departmentId===sessions.manager.departmentId)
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
const remindTime='2027-03-30T18:30:00'
await me(schedule,{remindTime},'PUT')
await me(schedule,{location:'会议室 B'},'PUT')
assert.equal((await me(schedule)).remindTime.slice(0,16),remindTime.slice(0,16))
await me(schedule,{clearRemindTime:true,remindTime},'PUT',400)
await me(schedule,{clearRemindTime:true},'PUT')
assert.equal((await me(schedule)).remindTime??null,null)
const range='schedule?keyword='+tag+'&from=2027-04-01&to=2027-04-01'
assert.equal((await me(range)).total,0)
assert.equal((await me(range+'&overlap=true')).records[0].scheduleId,scheduleId)
for (const status of ['doing','canceled','todo']){
  await me(schedule+'/status',{status})
  assert.equal((await me(schedule)).status,status)
}
assert.equal((await me('schedule/summary?teamId='+teamId)).todo,1)
step('跨月日程、保留与清除提醒、列表和日历的日期范围、状态与汇总')

const logDate='2026-12-15'
const {worklogId}=await me('worklog',{title:tag+'记录',content:'会议内容',logDate,relatedTeamId:teamId,relatedScheduleId:scheduleId})
const log='worklog/'+worklogId
await me(log,{title:tag+'改名'},'PUT')
const updated=await me(log)
assert.equal(updated.relatedScheduleId,scheduleId)
assert.equal(updated.relatedTeamId,teamId)
assert.equal((await peer(log)).content,'会议内容')
await me(log,{clearRelatedSchedule:true,clearRelatedTeam:true},'PUT')
const unlinked=await me(log)
await peer(log,undefined,'GET',404)
await peer('comment/tree?relatedType=worklog&relatedId='+worklogId,undefined,'GET',404)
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
const extra=await me(a.path+'/columns',{columnName:'验收完成'})
assert.ok((await a.detail()).columns.some(c=>c.columnId===extra.columnId))
const {itemId}=await me(a.path+'/items',{scheduleId,columnId:extra.columnId})
assert.equal((await a.detail()).cards[0].columnId,extra.columnId)
assert.equal((await me(schedule)).status,'done')
await me(a.path+'/items',{scheduleId},'POST',409)
await me(b.path+'/items',{scheduleId,columnId:b.columns[1].columnId})
assert.equal((await me(schedule)).status,'doing')
assert.equal((await a.detail()).cards[0].columnId,a.columns[1].columnId)
const item='kanban/items/'+itemId
await me(item+'/assign?assigneeId='+two.userId,undefined,'PUT')
assert.equal((await a.detail()).cards[0].assigneeId,two.userId)
await me(item+'/assign',undefined,'PUT')
assert.equal((await a.detail()).cards[0].assigneeId??null,null)
await me(item+'/move',{columnId:extra.columnId,sortOrder:1},'PUT')
assert.equal((await a.detail()).cards[0].columnId,extra.columnId)
assert.equal((await me(schedule)).status,'done')
assert.equal((await b.detail()).cards[0].columnId,b.columns[2].columnId)
await me(schedule+'/status',{status:'todo'})
for(const x of [a,b]){
  const card=(await x.detail()).cards[0]
  assert.equal(card.columnId,x.columns[0].columnId)
  assert.equal(card.scheduleTitle,tag+'季度复盘')
}
await me('kanban/columns/'+extra.columnId,undefined,'DELETE')
assert.equal((await a.detail()).columns.length,3)
step('跨看板任务、同状态自定义列保留、删除列、重复加卡拦截、分配与取消、状态双向同步')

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
assert.equal(thread.canDelete,true)
assert.equal(thread.children[0].canDelete,false)
assert.equal(thread.children[0].content,'已查阅')
const reply='comment/'+thread.children[0].commentId
await peer(reply,{content:tag+'回复已更新'},'PUT')
assert.equal((await admin('comment/admin/page'+query+'&keyword='+encodeURIComponent(tag+'回复已更新'))).records[0].content,tag+'回复已更新')
await peer(reply,undefined,'DELETE')
await admin('comment/'+parent.commentId,undefined,'DELETE')
assert.equal((await me('comment'+query)).total,0)
const remoteDepartment=departments.find(d=>d.departmentId!==sessions.manager.departmentId)
assert.ok(remoteDepartment?.departmentId)
await admin('user/'+two.userId,{departmentId:remoteDepartment.departmentId},'PUT')
await me('comment',{...related,content:tag+'范围内评论'})
const localNote=(await me('comment'+query)).records[0]
const authors='user/options?authorsOnly=true'
const managerAuthors=await people.manager(authors)
assert.ok(managerAuthors.some(u=>u.userId===one.userId))
assert.ok(!managerAuthors.some(u=>u.userId===two.userId))
assert.deepEqual((await me(authors)).map(u=>u.userId),[userId])
assert.ok((await admin(authors)).some(u=>u.userId===two.userId))
await peer('comment',{...related,content:tag+'异部门回复',replyTo:localNote.commentId})
const localThread=(await people.manager('comment/tree'+query))[0]
const externalReply=localThread.children[0]
assert.equal(localThread.canDelete,true)
assert.equal(externalReply.canDelete,false)
assert.equal(externalReply.replyTo,localNote.commentId)
await people.manager('comment/'+externalReply.commentId,undefined,'DELETE',403)
await people.manager('comment/'+localNote.commentId,undefined,'DELETE')
const [promoted]=await peer('comment/tree'+query)
assert.equal(promoted.commentId,externalReply.commentId)
assert.equal(promoted.replyTo??null,null)
assert.equal(promoted.canDelete,true)
await me('comment',{relatedType:'worklog',relatedId:worklogId,content:'不能跨对象回复',replyTo:promoted.commentId},'POST',400)
await me('comment',{...related,content:'继续讨论',replyTo:promoted.commentId})
const continued=await people.manager('comment/tree'+query)
assert.equal(continued.length,1)
assert.equal(continued[0].canDelete,false)
assert.equal(continued[0].children.length,1)
const followUp=continued[0].children[0]
assert.equal(followUp.replyTo,promoted.commentId)
assert.equal(followUp.content,'继续讨论')
assert.equal(followUp.canDelete,true)
await people.manager('comment/'+followUp.commentId,undefined,'DELETE')
await peer('comment/'+externalReply.commentId,undefined,'DELETE')
assert.equal((await me('comment'+query)).total,0)
await admin('user/'+two.userId,{departmentId:sessions.manager.departmentId},'PUT')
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
const recent=await me('attendance/recent')
assert.ok(recent.some(r=>r.id===ack.recordId) && recent.every(r=>r.userId===userId))
const rule=await hr('attendance/rule')
const settings=['workStart','workEnd','workDays','lateGraceMinutes','earlyGraceMinutes']
const current=Object.fromEntries(settings.map(k=>[k,rule[k]]))
const saved=await hr('attendance/rule',current,'PUT')
for(const key of settings)assert.equal(saved[key],current[key])
step('手工补卡、申请、同意和驳回、明细回写、个人记录、统计、规则原值保存')

const older=past(4), otherDay='?from='+older+'&to='+older
const first=await hr('attendance/manual',{employeeNo,punchTime:older+' 08:12:00',punchType:'CHECK_IN',remark:'换号前签到'})
assert.ok(first.id)
const beforeChange=await me('makeup',{punchTime:older+' 18:22:00',punchType:'CHECK_OUT',reason:'换号前申请'})
const reassigned='user/'+two.userId
const newNumber=employeeNo+'A'
await admin('user/'+userId,{employeeNo:newNumber},'PUT')
await admin(reassigned,{employeeNo},'PUT')
// 旧工号流水与换号后的手工、审批、设备打卡仍属于同一人，不能被当成第二次打卡。
const sameTime={punchTime:older+' 08:12:00',punchType:'CHECK_OUT'}
const duplicate=await me('makeup',{...sameTime,reason:'核对换号前的同秒记录'})
const duplicateReview='makeup/'+duplicate.requestId+'/review'
const newNonce=randomUUID()
await Promise.all([
  hr('attendance/manual',{...sameTime,employeeNo:newNumber,remark:'重复补卡'},'POST',409,61003),
  hr(duplicateReview,{approved:true,remark:'重复审批补卡'},'POST',409,61003),
  guest('iot/v1/punch',{...punch,employeeNo:newNumber,nonce:newNonce,messageId:randomUUID(),
    sign:sign(deviceSn,newNumber,stamp,newNonce)},'POST',409,61003)
])
const unchanged=(await me('makeup/mine')).records.find(r=>r.requestId===duplicate.requestId)
assert.equal(unchanged.status,'pending')
assert.equal(unchanged.recordId??null,null)
await hr(duplicateReview,{approved:false,remark:'该时刻已打卡'})
for(const [day,id] of [[otherDay,first.id],['?from='+local(clock)+'&to='+local(clock),ack.recordId]]){
  const detail=await hr('attendance/employee/'+userId+day)
  assert.deepEqual(detail.records.map(r=>r.id),[id])
  assert.ok(detail.days[0].firstCheckIn)
  assert.equal(detail.days[0].lastCheckOut??null,null)
  assert.equal(detail.days[0].workMinutes,0)
}
const reviewPath='makeup/'+beforeChange.requestId+'/review'
await hr(reviewPath,{approved:true,remark:'核对申请人'},'POST',409)
assert.equal((await me('makeup/mine')).records.find(r=>r.requestId===beforeChange.requestId).status,'pending')
assert.equal((await hr('attendance/employee/'+two.userId+otherDay)).records.length,0)
await hr(reviewPath,{approved:false,remark:'工号已变更，请重新申请'})
await hr('attendance/manual',{employeeNo,punchTime:older+' 10:15:00',punchType:'CHECK_IN',remark:'工号新持有人'})
await hr('attendance/manual',{employeeNo:newNumber,punchTime:older+' 18:24:00',punchType:'CHECK_OUT',remark:'换号后签退'})
const former=(await me('attendance/my'+otherDay))[0], currentOwner=(await peer('attendance/my'+otherDay))[0]
assert.ok(former.firstCheckIn.includes('08:12') && former.lastCheckOut.includes('18:24'))
assert.ok(currentOwner.firstCheckIn.includes('10:15') && !currentOwner.lastCheckOut)
await admin(reassigned,{employeeNo:two.employeeNo},'PUT')
await admin('user/'+userId,{employeeNo},'PUT')
step('换号后手工、审批和设备同秒判重，旧申请保留待审，拒绝错配并按账号汇总')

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
  ['attendance.rule.update',saved.id],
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
step('按对象核对十一类成功审计及失败记录、追踪编号、设备密钥排除')

await admin(devicePath,undefined,'DELETE')
assert.equal((await admin('devices?keyword='+deviceSn)).total,0)
assert.equal((await peer(a.path+'/detail')).cards[0].itemId,itemId)
const history=await peer('worklog',{title:tag+'历史',content:'活动总结',logDate,relatedTeamId:teamId,relatedScheduleId:scheduleId})
const historyPath='worklog/'+history.worklogId
assert.equal((await peer(schedule)).canChangeStatus,true)
assert.equal((await peer(schedule)).canEdit,false)
const privateTask=await me('schedule',{title:tag+'看板任务',startTime,endTime})
const privatePath='schedule/'+privateTask.scheduleId
await me(a.path+'/items',{scheduleId:privateTask.scheduleId})
assert.equal((await peer(privatePath)).title,tag+'看板任务')
assert.equal((await peer(privatePath)).canChangeStatus,true)
await peer(privatePath+'/status',{status:'doing'})
assert.equal((await me(privatePath)).status,'doing')
await me(member,undefined,'DELETE')
for(const path of [team,team+'/members',schedule,privatePath,'comment/tree'+query]){
  await peer(path,undefined,'GET',404)
}
await peer(schedule+'/status',{status:'done'},'POST',404)
await peer('comment',{...related,content:'已失效'},'POST',404)
await peer(historyPath,{content:'更新个人日志',relatedTeamId:teamId,relatedScheduleId:scheduleId},'PUT')
const editedHistory=await peer(historyPath)
assert.equal(editedHistory.content,'更新个人日志')
assert.equal(editedHistory.relatedTeamId,teamId)
assert.equal(editedHistory.relatedScheduleId,scheduleId)
assert.equal(editedHistory.teamName??null,null)
assert.equal(editedHistory.scheduleTitle??null,null)
await peer(historyPath,{clearRelatedSchedule:true,clearRelatedTeam:true},'PUT')
assert.equal((await peer(historyPath)).relatedTeamId??null,null)
await peer(historyPath,undefined,'DELETE')
await me(privatePath,undefined,'DELETE')
step('个人与共享详情、看板协作、退出后旧链接失效、历史日志保留和解除关联')
assert.equal((await peer('kanban/my')).filter(k=>k.teamId===teamId).length,0)
await peer(a.path+'/detail',undefined,'GET',404)
await peer(item+'/assign?assigneeId='+two.userId,undefined,'PUT',404)
assert.equal((await a.detail()).cards[0].assigneeId??null,null)
step('团队成员离开后已打开的看板与操作同步失效，创建人仍可回读')
for (const path of [a.path,b.path,log,schedule])await me(path,undefined,'DELETE')
assert.equal((await me(team+'/members')).length,1)
await me(team,undefined,'DELETE')
assert.ok(!(await me('team/my')).some(t=>t.teamId===teamId))
const beforeRemoval=await hr('attendance/overview?date='+workDate)
for (const id of [two.userId,one.userId])await admin('user/'+id,undefined,'DELETE')
assert.equal((await admin('user/list?keyword='+tag)).total,0)
const archived=await hr('attendance/employee/'+userId+dated)
assert.equal(archived.archived,true)
assert.equal(archived.userName,'已删除员工')
assert.equal(archived.employeeNo,employeeNo)
assert.equal(archived.records.length,2)
const overview=await hr('attendance/overview?date='+workDate)
assert.equal(overview.checkedIn,beforeRemoval.checkedIn-1)
assert.equal(overview.totalEmployees,beforeRemoval.totalEmployees-2)
assert.ok(overview.checkedIn<=overview.totalEmployees)
step('删除本轮设备、看板、日志、日程、团队关系与临时账号并回查')

assert.ok((await guest('public/regions')).length)
assert.ok(await guest('public/sky-context'))
assert.ok((await guest('public/login-guard')).captchaThreshold>0)
assert.ok((await guest('public/captcha')).token)
await guest('public/captcha/verify',{},'POST',400)
assert.ok((await guest('public/login-guard/attempt',{username:''})).captchaThreshold>0)
step('行政区、天气上下文、登录提示、验证码签发与空表单校验')
