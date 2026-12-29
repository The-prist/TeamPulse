// Exercise each role against the same kinds of management actions. Every
// mutable record belongs to a temporary user in this isolated QA instance.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {apiBase,verificationDatabase} from '../ui/local-target.mjs'
import {roles,verifySession} from '../ui/role-contract.mjs'

verificationDatabase()
const tag='ra'+randomUUID().slice(0,8)
const checks=[],created=[]
function client(token) {
  return async (path,body,method=body===undefined?'GET':'POST',expected=200) => {
    const response=await fetch(apiBase+'/'+path,{
      method,redirect:'error',signal:AbortSignal.timeout(25000),
      headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},
      body:body===undefined?undefined:JSON.stringify(body)
    })
    const data=await response.json()
    assert.equal(response.status,expected,method+' '+path.split('?')[0]+' '+response.status+' '+data.code)
    if(expected===200)assert.equal(data.code,0)
    else assert.notEqual(data.code,0)
    return data.data
  }
}
const login=(username,password)=>client()('auth/login',{username,password})
const root=await login(process.env.ADMIN_USER,process.env.ADMIN_PASS)
verifySession('sysadmin',root)
const admin=client(root.token)
const departmentId=(await admin('department/options'))[0].departmentId
const create=async role=>{
  const username=tag+created.length,employeeNo=username.toUpperCase(),password='Test#'+randomUUID()
  const {userId}=await admin('user',{username,password,role,employeeNo,email:username+'@example.invalid'})
  assert.ok(Number.isSafeInteger(userId))
  created.push({userId,username})
  await admin('user/'+userId,{departmentId,nickname:'矩阵样本'},'PUT')
  const session=await login(username,password)
  assert.equal(session.userId,userId)
  verifySession(role,session)
  return {userId,employeeNo,session,api:client(session.token)}
}
const date=new Date()
date.setDate(date.getDate()-2)
const day=[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-')
const activeRule=await admin('attendance/rule')
const fields=['workStart','workEnd','workDays','lateGraceMinutes','earlyGraceMinutes']
const unchanged=Object.fromEntries(fields.map(key=>[key,activeRule[key]]))
const cleanup=[]
try {
  const {userId,employeeNo,api:owner}=await create('employee')
  const {teamId}=await owner('team',{teamName:tag,description:'测试团队'})
  const team='team/'+teamId
  cleanup.push(team)
  const {scheduleId}=await owner('schedule',{teamId,title:tag,startTime:'2027-01-22T08:00:00',endTime:'2027-01-22T10:00:00'})
  const schedule='schedule/'+scheduleId
  cleanup.push(schedule)
  const {worklogId}=await owner('worklog',{title:tag,content:'协作记录',logDate:day,relatedTeamId:teamId})
  const log='worklog/'+worklogId
  cleanup.push(log)
  const {kanbanId}=await owner('kanban',{teamId,kanbanName:tag})
  const board='kanban/'+kanbanId
  cleanup.push(board)
  const deviceSn='QA-'+tag
  const device=await admin('devices',{deviceSn,location:'原位置',deviceName:tag})
  const devicePath='devices/'+device.device.id
  cleanup.push(devicePath)
  const word='验收词'+tag
  const {wordId}=await admin('sensitive-word',{word,replacement:'待审'})
  const wordPath='sensitive-word/'+wordId
  cleanup.push(wordPath)
  for (const [i,role] of roles.entries()) {
    const actor=role==='sysadmin'?{userId:root.userId,api:admin,session:root}:await create(role)
    const {api,session}=actor,has=verifySession(role,session)
    if(role!=='sysadmin')await owner(team+'/members',{teamId,userId:actor.userId,teamRole:'member'})
    const changed=tag+'r'+i
    console.log('Checking same-team writes for',role)
    async function attempt(permission,path,body,method='POST'){
      const status=has(permission)?200:403
      const data=await api(path,body,method,status)
      checks.push({role,permission,method,status})
      return data
    }
    async function update(permission,path,body,read) {
      const before=await read()
      assert.notEqual(before,changed)
      await attempt(permission,path,body,'PUT')
      assert.equal(await read(),has(permission)?changed:before,role+' '+permission+' persisted value')
    }
    await update('user:manage','user/'+userId,{nickname:changed},async()=>(await admin('user/'+userId)).nickname)
    await update('team:manage',team,{description:changed},async()=>(await owner(team)).description)
    await update('schedule:manage',schedule,{title:changed},async()=>(await owner(schedule)).title)
    await update('worklog:manage',log,{title:changed},async()=>(await owner(log)).title)
    await update('kanban:manage',board,{kanbanName:changed,teamId},async()=>(await owner(board+'/detail')).kanban.kanbanName)
    await update('device:manage',devicePath,{location:changed,deviceName:tag,status:'OFFLINE'},async()=>(await admin('devices?keyword='+deviceSn)).records[0].location)
    await update('sensitive:manage',wordPath,{word,replacement:changed,status:'active'},async()=>(await admin('sensitive-word?keyword='+tag)).records[0].replacement)
    const comments=async()=>(await owner('comment?relatedType=schedule&relatedId='+scheduleId)).records
    await owner('comment',{relatedType:'schedule',relatedId:scheduleId,content:changed})
    const note='comment/'+(await comments())[0].commentId
    await attempt('comment:manage',note,undefined,'DELETE')
    assert.equal((await comments()).length,has('comment:manage')?0:1)
    if(!has('comment:manage'))await owner(note,undefined,'DELETE')
    await attempt('attendance:rule','attendance/rule',unchanged,'PUT')
    const rule=await admin('attendance/rule')
    for(const field of fields)assert.equal(rule[field],unchanged[field])
    const records=async()=>(await admin('attendance/records?userId='+userId)).total
    const before=await records()
    await attempt('attendance:manage','attendance/manual',{employeeNo,punchTime:day+' 08:0'+i+':00',punchType:'CHECK_IN',remark:changed})
    assert.equal(await records(),before+Number(has('attendance:manage')))
    const proposal=await attempt('makeup:submit','makeup',{punchTime:day+' 17:2'+i+':00',punchType:'CHECK_OUT',reason:changed})
    if(has('makeup:submit')){
      assert((await api('makeup/mine')).records.some(r=>r.requestId===proposal.requestId))
      await admin('makeup/'+proposal.requestId+'/review',{approved:false,remark:'验收结束'})
    }
    const {requestId}=await owner('makeup',{punchTime:day+' 16:1'+i+':00',punchType:'CHECK_OUT',reason:changed})
    const review='makeup/'+requestId+'/review',decision={approved:false,remark:'演示结束'}
    await attempt('attendance:approve',review,decision)
    assert.equal((await owner('makeup/mine')).records.find(r=>r.requestId===requestId).status,
      has('attendance:approve')?'rejected':'pending')
    if(!has('attendance:approve'))await admin(review,decision)
  }
  assert.equal(new Set(checks.map(r=>r.role+' '+r.permission)).size,6*12)
} finally {
  for(const path of cleanup.reverse())await admin(path,undefined,'DELETE')
  for(const {userId,username} of created.reverse()){
    assert.equal((await admin('user/'+userId)).username,username)
    await admin('user/'+userId,undefined,'DELETE')
  }
}
assert.equal((await admin('user/list?keyword='+tag)).total,0)
if(process.env.TP_EVIDENCE)writeFileSync(join(process.env.TP_EVIDENCE,'role-actions.json'),JSON.stringify(checks,null,2))
console.log('PASS',checks.length,'role writes with readback and temporary record cleanup',checks.filter(r=>r.status===200).length,'granted')
