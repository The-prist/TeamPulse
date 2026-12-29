import { createHmac, randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fixture, origin, apiBase, round } from './flow-fixture.mjs'

// Replacing an employee number must not produce a second check-out for the same second.
const {adminLogin,admin,make,tag,out} = await fixture('punch-identity',{withBrowser:false})
const actor=await make(1)
const {api,userId,employeeNo}=actor
const user='user/'+userId
const result={round,checks:[],clean:false}
const facts=(key,ok,observed)=>{console.log(ok?'PASS':'FAIL',key,JSON.stringify(observed));result.checks.push({key,ok,observed})}
const deviceSn='TEMP-'+tag
let devicePath
const post=async (path,body)=>{
 const iot=path.startsWith('iot/')
 const res=await fetch((iot?origin:apiBase)+'/'+path,{method:'POST',redirect:'error',signal:AbortSignal.timeout(30000),headers:{Origin:origin,'Content-Type':'application/json',...(!iot?{Authorization:'Bearer '+adminLogin.token}:{})},body:JSON.stringify(body)})
 const answer=await res.json()
 return {status:res.status,code:answer.code}
}
const duplicate=z=>z.status===409&&z.code===61003
const date=s=>[s.getFullYear(),String(s.getMonth()+1).padStart(2,'0'),String(s.getDate()).padStart(2,'0')].join('-')
const stamp=new Date(Date.now()-12000)
const prior=i=>date(new Date(stamp.getTime()-i*86400000))
const manual=(employeeNo,punchTime)=>({employeeNo,punchTime,remark:'核对换号',punchType:'CHECK_IN'})
const primary=prior(1)+' 08:10:00',apply=prior(2)+' 08:20:00',fromDevice=date(stamp)+' '+stamp.toTimeString().slice(0,8)
const observe=async day=>{
 const filter='?from='+day+'&to='+day
 const [daily]=(await api('attendance/my'+filter))
 const items=(await admin('attendance/employee/'+userId+filter)).records
 return {rows:items.length,in:!!daily?.firstCheckIn,out:!!daily?.lastCheckOut}
}
const checkDay=async (day,label)=>{const state=await observe(day);facts(label,state.rows===1&&state.in&&!state.out,state)}
try{
 const created=await admin('devices',{deviceSn,deviceName:'换号专项模拟',location:'QA'})
 devicePath='devices/'+created.device.id
 const deviceMsg=no=>{
  const nonce=randomUUID()
  return {deviceSn,nonce,employeeNo:no,punchTime:fromDevice,punchType:'CHECK_IN',messageId:randomUUID(),sign:createHmac('sha256',created.secret).update([deviceSn,no,fromDevice,nonce].join('|')).digest('hex')}
 }
 const original=deviceMsg(employeeNo)
 const init=await post('iot/v1/punch',original)
 assert.equal(init.status,200)
 assert.equal(init.code,0)
 for(const t of [primary,apply])assert.ok((await admin('attendance/manual',manual(employeeNo,t))).id)
 const replacement=employeeNo+'A'
 await admin(user,{employeeNo:replacement},'PUT')
 const same=await post('attendance/manual',manual(replacement,primary))
 facts('manual',duplicate(same),same)
 await checkDay(prior(1),'manual-daily')
 const proposal=await api('makeup',{punchType:'CHECK_IN',punchTime:apply,reason:'临时账号换号复核'})
 const path='makeup/'+proposal.requestId+'/review'
 const accepted=await post(path,{approved:true,remark:'重复提交复核'})
 facts('review',duplicate(accepted),accepted)
 const {status}=(await api('makeup/mine')).records.find(x=>x.requestId===proposal.requestId)
 facts('pending',status==='pending',status)
 if(status==='pending')await admin(path,{approved:false,remark:'已存在同秒打卡'})
 await checkDay(prior(2),'review-daily')
 const device=await post('iot/v1/punch',deviceMsg(replacement))
 facts('device',duplicate(device),device)
 await checkDay(date(stamp),'device-daily')
 const replay=await post('iot/v1/punch',original)
 facts('repeated-device',replay.code===0&&replay.status===200,replay)
 const together=await Promise.all(Array.from({length:3},()=>post('attendance/manual',manual(replacement,prior(3)+' 08:01:00'))))
 facts('concurrent',together.filter(x=>x.status===200).length===1&&together.filter(duplicate).length===2,together)
 await checkDay(prior(3),'concurrent-daily')
 const final=await post('attendance/manual',{...manual(replacement,prior(1)+' 17:45:00'),punchType:'CHECK_OUT'})
 const complete=await observe(prior(1))
 facts('later-valid',final.code===0&&complete.out&&complete.in&&complete.rows===2,complete)
}finally{
 if(devicePath)await admin(devicePath,null,'DELETE')
 await admin(user,null,'DELETE')
 result.clean=(await admin('user/list?keyword='+actor.username)).total===0&&(await admin('devices?keyword='+deviceSn)).total===0
 writeFileSync(join(out,'punch.json'),JSON.stringify(result,null,2))
}
assert.equal(result.checks.length,11)
assert(result.clean&&result.checks.every(x=>x.ok))
