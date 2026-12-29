import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fixture, origin, btn, round, dims, login, client } from './flow-fixture.mjs'

// Use three independent sessions to compare shared-board actions and author filters.
const {admin,managerLogin,managerDepartment,departments,tag,browser,newPage,make,out} = await fixture('scope-controls')
const env=process.env
const lead=await login(env.LEAD_USER,env.LEAD_PASS)
const audit=await login(env.AUDIT_USER,env.AUDIT_PASS)
assert(lead.role==='leader'&&audit.role==='auditor')
const leadDepartment=(await client(lead.token)('auth/me')).departmentId
const remoteDep=departments.find(x=>![leadDepartment,managerDepartment].includes(x.departmentId))?.departmentId
assert(leadDepartment&&managerDepartment&&remoteDep,'Use a separate department for the external author')
const owner=await make(1,remoteDep)
const same=await make(2,managerDepartment)
const history=await make(3,managerDepartment)
const liaison=await make(4,leadDepartment)
const labels=['跨区','同区','历史','组员'].map(x=>x+tag.slice(3,7))
const actors=[owner,same,history,liaison]
const result={round,dims,checks:[],errors:[],clean:false}
const check=(caseName,ok,observed={})=>{console.log(ok?'PASS':'FAIL',caseName,JSON.stringify(observed));result.checks.push({caseName,ok:!!ok,observed})}
const resources=[],comments=[]
try{
 for(let i=0;i<actors.length;i++)await admin('user/'+actors[i].userId,{nickname:labels[i]},'PUT')
 const {api}=owner
 const {teamId}=await api('team',{teamName:'日程协作'+tag})
 resources.unshift('team/'+teamId)
 for(const userId of [same.userId,history.userId,liaison.userId,managerLogin.userId,lead.userId])await api('team/'+teamId+'/members',{teamId,userId,teamRole:'member'})
 const {scheduleId}=await api('schedule',{title:'跨部门协作',content:'已核对工作内容。',teamId,startTime:'2027-03-23T09:00:00',endTime:'2027-03-23T10:00:00'})
 const day='schedule/'+scheduleId
 resources.unshift(day)
 const {kanbanId}=await api('kanban',{kanbanName:'工作对接',teamId})
 const board='kanban/'+kanbanId
 resources.unshift(board)
 const snap=()=>api(board+'/detail')
 const {columns}=await snap()
 await api(board+'/items',{scheduleId,columnId:columns[0].columnId})
 const actorsToTry=[[managerLogin,'manager'],[lead,'leader'],[audit,'auditor']]
 for(const [actor,role] of actorsToTry){
  const page=await newPage(actor)
  page.on('pageerror',()=>result.errors.push('schedule-error'))
  page.on('response',r=>{if(r.url().includes('/api/')&&r.status()>=400)result.errors.push(r.status())})
  const source=client(actor.token)
  const d=await source(day)
  const granted=role!=='auditor'
  check(role+'-server',!d.canEdit&&d.canChangeStatus===granted,{status:d.canChangeStatus,edit:d.canEdit})
  await page.goto(origin+'/'+board,{waitUntil:'networkidle'})
  const item=page.locator('.kanban-item').filter({hasText:'跨部门协作'}).first()
  await item.waitFor()
  const keyboard=await item.evaluate(el=>el.tabIndex>=0)
  check(role+'-focus',keyboard)
  if(keyboard){
   await item.focus()
   await page.keyboard.press(role==='leader'?'Space':'Enter')
  }else await item.click()
  await page.waitForURL(origin+'/'+day)
  await page.waitForLoadState('networkidle')
  await page.getByText('跨部门协作',{exact:true}).first().waitFor()
  const change=btn(page,'已完成')
  const visible=await change.isVisible()
  const del=await btn(page,'删除').isVisible()
  check(role+'-controls',visible===granted&&!del,{visible,del})
  await page.screenshot({path:join(out,role+'-status.png')})
  if(granted){
   let synced=false
   if(visible){
    const status=page.waitForResponse(r=>r.url().includes('/'+day+'/status')&&r.request().method()==='POST')
    await change.click()
    assert.equal((await status).status(),200)
    const state=(await api(day)).status
    synced=state==='done'&&(await snap()).cards[0].columnId===columns[2].columnId
    await api(day+'/status',{status:'todo'})
   }
   check(role+'-column',synced)
  }
  await page.close()
 }
 for(let i=0;i<actors.length;i++){
  const actor=actors[i]
  await actor.api('comment',{relatedType:'schedule',relatedId:scheduleId,content:labels[i]+'反馈内容'})
 }
 const allNotes=await api('comment/tree?relatedType=schedule&relatedId='+scheduleId)
 assert.equal(allNotes.length,4)
 for(const r of allNotes)comments.push('comment/'+r.commentId)
 await admin('user/'+history.userId,{status:'inactive'},'PUT')
 for(const [actor,role] of actorsToTry.slice(0,2)){
  const page=await newPage(actor)
  page.on('pageerror',()=>result.errors.push('comment-error'))
  const requests=[]
  page.on('request',req=>{if(req.url().includes('/user/options'))requests.push(new URL(req.url()).searchParams.get('authorsOnly')==='true')})
  page.on('response',r=>{if(r.url().includes('/api/')&&r.status()>=400)result.errors.push(r.status())})
  await page.goto(origin+'/comments',{waitUntil:'networkidle'})
  const scope=page.locator('.filter-form .el-form-item').filter({has:page.locator('label').filter({hasText:'评论人'})}).first()
  const target=scope.locator('input').first()
  const expected=role==='manager'?[false,true,true,leadDepartment===managerDepartment]:[false,leadDepartment===managerDepartment,leadDepartment===managerDepartment,true]
  await scope.locator('.el-select__wrapper').click()
  const visible=[]
  for(let j=0;j<4;j++){
   await target.fill(labels[j])
   await page.waitForTimeout(420)
   visible.push(await page.locator('.el-select-dropdown__item:visible').filter({hasText:labels[j]}).first().isVisible())
  }
  check(role+'-authors',visible.every((v,i)=>v===expected[i])&&requests.includes(true),{visible,expected,requests})
  const idx=role==='manager'?2:3
  let found=false
  if(visible[idx]){
   await target.fill(labels[idx])
   await page.locator('.el-select-dropdown__item:visible').filter({hasText:labels[idx]}).first().click()
   const querying=page.waitForResponse(r=>r.url().includes('/comment/admin/page')&&new URL(r.url()).searchParams.get('creatorId')===String(actors[idx].userId))
   await btn(page,'查询').click()
   const data=(await (await querying).json()).data
   found=data.total===1&&data.records.length===1&&data.records[0].creatorId===actors[idx].userId
   await page.getByText(labels[idx]+'反馈内容',{exact:true}).first().waitFor()
  }
  check(role+'-author-search',found)
  await page.close()
 }
}finally{
 await browser.close()
 for(const path of comments)await admin(path,null,'DELETE')
 for(const path of resources)await owner.api(path,null,'DELETE')
 for(const actor of actors)await admin('user/'+actor.userId,null,'DELETE')
 result.clean=(await admin('user/list?keyword='+tag)).total===0
 writeFileSync(join(out,'scopes.json'),JSON.stringify(result,null,2))
}
assert(result.clean&&!result.errors.length&&result.checks.length===15&&result.checks.every(r=>r.ok))
