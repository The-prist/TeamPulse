import {readFileSync,writeFileSync,existsSync,renameSync} from 'node:fs'
import {randomBytes} from 'node:crypto'
import assert from 'node:assert/strict'
import {verifySession} from '../../tests/ui/role-contract.mjs'

// Called only on initial creation of the isolated showcase. Keep generated values outside the package.
export async function seed(dir,url,adminPassword) {
  assert(url==='http://127.0.0.1:18186')
  const base=url+'/api/v1/'
  const test=new URL('../../tests/library/',import.meta.url)
  const {documents}=JSON.parse(readFileSync(new URL('acceptance.json',test),'utf8'))
  const local=dir+'/roles.json'
  const roles={employee:'普通员工',leader:'团队负责人',manager:'部门经理',hr:'人事专员',auditor:'审计员',sysadmin:'系统管理员'}
  const people=existsSync(local)?JSON.parse(readFileSync(local,'utf8')):
    Object.fromEntries(Object.keys(roles).map(k=>[k,{username:'show_'+k,password:'Tp!3'+randomBytes(12).toString('hex')}]))
  if(!existsSync(local))writeFileSync(local,JSON.stringify(people),{flag:'wx',mode:0o600})
  const stepfile=dir+'/prepared.json'
  const steps=existsSync(stepfile)?JSON.parse(readFileSync(stepfile)):{}
  let step='init',endpoint=''
  async function once(key,task){
   step=key
   if(!Object.hasOwn(steps,key)){
     steps[key]=(await task())??true
     writeFileSync(stepfile+'.partial',JSON.stringify(steps),{mode:0o600})
     renameSync(stepfile+'.partial',stepfile)
   }
   return steps[key]
  }
  const api=token=>async(path,body,method=body?'POST':'GET')=>{
   endpoint=path.split('?')[0].replace(/[0-9a-f-]{15,}/g,'*')
   const form=body instanceof FormData
   const res=await fetch(base+path,{method,redirect:'error',headers:{...(token?{Authorization:'Bearer '+token}:{}),...(form?{}:{'Content-Type':'application/json'})},body:form?body:JSON.stringify(body),signal:AbortSignal.timeout(90000)})
   const payload=await res.json()
   if(res.status!==200||payload.code!==0)throw Error('response '+res.status+' code '+payload.code)
   return payload.data
  }
  try{
   const login=async k=>{const u=await api()('auth/login',people[k]);verifySession(k,u);return {api:api(u.token),id:u.userId}}
   const accounts={}
   const bootstrap=await api()('auth/login',{username:'stageadmin',password:adminPassword})
   verifySession('sysadmin',bootstrap)
   const admin=api(bootstrap.token),departments=await admin('department/options')
   const dept=departments.find(d=>d.departmentId)?.departmentId
   assert(dept)
   let no=0
   for(const [role,nickname] of Object.entries(roles)){
     const data=people[role],employeeNo='TPD0'+(++no)
     const id=await once('account-'+role,async()=> (await admin('user',{...data,employeeNo,role,nickname:nickname+'演示',email:data.username+'@example.invalid'})).userId)
     await once('dept-'+role,async()=>{await admin('user/'+id,{departmentId:dept},'PUT')})
     accounts[role]=await login(role)
   }
   writeFileSync(dir+'/本机演示账号.txt','\uFEFF仅限本机独立演示库。请勿转发或提交此文件。\r\n入口 http://127.0.0.1:18186/u/library\r\n推荐先用普通员工体验，系统管理员可切换后台。\r\n\r\n'+Object.entries(roles).map(([k,n])=>[n,people[k].username,people[k].password].join('    ')).join('\r\n')+'\r\n',{mode:0o600})
   console.log('OK six roles match permission contracts')
   const titles=['项目需求','交付清单','测试结果','演示安排','备忘资料','其他活动','事务基础','隔离级别','并发实验','用户故事','架构方案','检索接口','交付记录','测试报告','评审纪要','并发提交']
   const sections=['星桥项目','数据库课程','海棠档案','苍梧交付']
   const folder=async(fn,root,name,parent='')=>await fn(root+'/folder?name='+encodeURIComponent(name)+'&parent='+parent,{},'POST')
   const localDate=new Date(Date.now()+8*3600000).toISOString().slice(0,10)
   const upload=async(fn,root,i,parent='')=>{
     const [filename,,text]=documents[i]
     const ext=filename.split('.').pop(),form=new FormData()
     form.append('file',new Blob([text??readFileSync(new URL('docs/'+filename,test))]),titles[i]+'.'+ext)
     form.append('tag',sections[i<6?0:i<9?1:i<12||i===14?2:3])
     return await fn(root+'/upload?parent='+parent,form)
   }
   for(const [k,{api:fn,id}] of Object.entries(accounts)){
     const root='library/p'+id
     const top=await once(k+'/资料',()=>folder(fn,root,'演示资料'))
     const sub=[]
     for(const name of sections)sub.push(await once(k+'/'+name,()=>folder(fn,root,name,top)))
     const ids=[]
     for(let i=0;i<16;i++)ids.push(await once(k+'/doc'+i,()=>upload(fn,root,i,sub[i<6?0:i<9?1:i<12||i===14?2:3])))
     const match=await fn(root+'/search?q='+encodeURIComponent('流萤'))
     assert(match.some(r=>r.id===ids[1])&&match.some(r=>r.id===ids[2]))
     const result=await fn(root+'/generate',{ids:ids.slice(0,3),mode:'ask',query:'青岚的测试关联编号及遗留问题',graph:true,hybrid:true,useModel:false})
     assert(result.text.includes('长文件名')&&result.text.includes('流萤'))
     console.log('OK',k,'16 docs, nested search and cited answer')
   }
   const owner=accounts.leader.api
   const spaces=['星桥协作组','海棠档案组','课程研讨组']
   const actions=['核对资料清单','整理评审纪要','复核报告出处']
   for(let i=0;i<3;i++){
     const teamId=await once('space'+i,async()=> (await owner('team',{teamName:spaces[i],description:'合成示例 · 文件归档、协作与验收'})).teamId)
     for(const [k,member] of Object.entries(accounts))if(k!=='leader')
       await once('join'+i+k,async()=>{await owner('team/'+teamId+'/members',{teamId,userId:member.id,teamRole:'member'})})
     const root='library/t'+teamId
     for(let j=0;j<3;j++)await once('shared'+i+j,()=>upload(owner,root,[0,9,6][i]+j))
     const b=await once('board'+i,async()=> (await owner('kanban',{teamId,kanbanName:spaces[i]+'进度'})).kanbanId)
     const {columns}=await owner('kanban/'+b+'/detail')
     for(const [k,{api:fn}] of Object.entries(accounts)){
       const startTime=localDate+'T'+[10,14,16][i]+':00:00',endTime=localDate+'T'+[11,15,17][i]+':00:00'
       const scheduleId=await once('sched'+i+k,async()=>(await fn('schedule',{teamId,title:actions[i]+' · '+roles[k],content:spaces[i]+'资料已就绪，请核对来源。',startTime,endTime,priority:'medium'})).scheduleId)
       await once('log'+i+k,async()=>{await fn('worklog',{title:spaces[i]+' · '+actions[i],content:'已比对资料目录与文档版本，下一步逐项核对原文引用。',logDate:localDate,relatedScheduleId:scheduleId,relatedTeamId:teamId})})
       if(['employee','leader','manager'].includes(k))await once('item'+i+k,async()=>{await owner('kanban/'+b+'/items',{scheduleId,columnId:columns[['employee','leader','manager'].indexOf(k)].columnId})})
     }
   }
   console.log('OK 3 teams, 9 team docs, 18 schedules, 18 logs, 3 boards, 9 items')
   const hr=accounts.hr.api
   let counts=[0,0,0]
   const dates=[]
   for(let x=1;dates.length<6;x++){
     const d=new Date(Date.now()+8*3600000-x*86400000)
     if(d.getUTCDay()!==0&&d.getUTCDay()!==6)dates.push(d.toISOString().slice(0,10))
   }
   for(const [role,{api:fn,id}] of Object.entries(accounts)){
    const profile=await fn('user/self')
    const no=profile.employeeNo
    assert(no&&profile.username===people[role].username)
    for(const [i,date] of dates.entries()){
     const punch=async(time,type)=>{await once('manual'+role+i+type,async()=>{await hr('attendance/manual',{employeeNo:no,punchTime:date+' '+time,punchType:type,remark:'仅供本机演示的合成记录'})})}
     await punch(['08:35:00','08:41:00','08:56:00'][i%3],'CHECK_IN')
     if(i<3||role==='auditor'){
       await punch(['18:06:00','18:13:00','18:25:00'][i%3],'CHECK_OUT')
       counts[0]++
     }else{
       const req=await once('makeup'+role+i,async()=>(await fn('makeup',{punchTime:date+' 18:08:00',punchType:'CHECK_OUT',reason:['演示 · 外出整理资料','演示 · 核对考勤时间','演示 · 设备维护期间漏记'][i-3]})).requestId)
       if(i!==5)await once('review'+role+i,async()=>{await (role==='hr'?admin:hr)('makeup/'+req+'/review',{approved:i===3,remark:i===3?'演示 · 出勤情况已核对':'演示 · 请补充准确时间'})})
       counts[1]++
     }
    }
    for(let i=0;i<3;i++){
     const relatedId=steps['sched'+i+role]
     assert(relatedId)
     await once('comment'+role+i,async()=>{await fn('comment',{relatedType:'schedule',relatedId,content:['资料清单已核对，交付批次见原件。','会议结论已经整理，待各方确认。','报告导出时请一并保留引用附录。'][i]})})
     counts[2]++
    }
    console.log('OK',role,'attendance and comments')
   }
   console.log('OK full days, makeup submissions, comments',counts)
   }catch(err){
     const detail=/^response \d+ code \d+$/.test(err.message)?err.message:'检查未通过'
     throw Error('初始化阶段 '+step+' '+endpoint+' '+detail)
   }
}
