import { auditJs } from './text-contrast.mjs'
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fixture, origin, dims, round } from './flow-fixture.mjs'

// Seven detail pages, both themes and a real reply form with a retained conversation.
const {adminLogin,admin:api,browser,newPage,out,tag} = await fixture('detail-experience')
const cleanup=[],comments=[],results=[]
try{
 const {teamId}=await api('team',{teamName:'验收组'+tag})
 cleanup.unshift('team/'+teamId)
 const {scheduleId}=await api('schedule',{title:'整理验收说明',content:'整理意见后提交评审。',startTime:'2027-04-01T09:30:00',endTime:'2027-04-01T11:00:00',teamId,priority:'high'})
 cleanup.unshift('schedule/'+scheduleId)
 const {worklogId}=await api('worklog',{title:'资料核对',content:'已完成初步整理。',logDate:'2027-04-01',relatedTeamId:teamId,relatedScheduleId:scheduleId})
 cleanup.unshift('worklog/'+worklogId)
 const {kanbanId}=await api('kanban',{teamId,kanbanName:'验收进度'})
 cleanup.unshift('kanban/'+kanbanId)
 const {columns}=await api('kanban/'+kanbanId+'/detail')
 await api('kanban/'+kanbanId+'/items',{scheduleId,columnId:columns[1].columnId})
 for(const [type,id] of [['worklog',worklogId],['schedule',scheduleId]]){
  const rel={relatedType:type,relatedId:id}
  const path='comment/tree?relatedType='+type+'&relatedId='+id
  await api('comment',{...rel,content:'请核对附件目录'})
  const parent=(await api(path))[0]
  comments.unshift('comment/'+parent.commentId)
  await api('comment',{...rel,content:'收到，已确认。',replyTo:parent.commentId})
  comments.unshift('comment/'+(await api(path))[0].children[0].commentId)
 }
 const paths=[['/u/teams/',teamId],['/kanban/',kanbanId],['/u/kanban/',kanbanId],['/schedule/',scheduleId],['/u/schedules/',scheduleId],['/worklogs/',worklogId],['/u/worklogs/',worklogId]]
 const errors=[]
 for (const theme of ['dark','light']){
  const page=await newPage(adminLogin,theme)
  page.on('pageerror',()=>errors.push('script'))
  page.on('response',r=>{if(r.url().includes('/api/')&&r.status()>=400)errors.push(r.status())})
  for(const [name,id] of paths){
   await page.goto(origin+name+id,{waitUntil:'networkidle'})
   assert.equal(new URL(page.url()).pathname,name+id)
   if(name.includes('schedule')||name.includes('worklog')){
    await page.getByText('收到，已确认。',{exact:true}).waitFor({timeout:6000})
   }
   assert.equal(await page.evaluate(()=>document.documentElement.classList.contains('dark')),theme==='dark')
   const normal=await page.evaluate(auditJs)
   const quality=await page.evaluate(()=>{
     const els=[...document.querySelectorAll('main button,main a,main textarea,main input')].filter(el=>el.clientWidth&&el.clientHeight&&!el.disabled)
     const noName=els.filter(e=>!(e.innerText.trim()||e.title||e.placeholder||e.getAttribute('aria-label')||e.getAttribute('aria-labelledby')||e.labels?.length||e.closest('label')||e.closest('.el-form-item')?.querySelector('.el-form-item__label'))).map(e=>e.tagName+'.'+e.className.split(' ').slice(0,2).join('.'))
     const overflow=[...document.querySelectorAll('body,main,.content-container,.el-card,.el-card__body,.el-card__header,.comment-header,.reply-header,.el-form,.el-pagination')].filter(e=>!e.closest('.el-table')&&e.clientWidth&&e.scrollWidth>e.clientWidth+3).map(e=>[e.classList[0]||e.tagName,e.scrollWidth-e.clientWidth])
     return {elements:els.length,noName,overflow}
   })
   const result={name:name+':id',theme,dims,...normal,...quality}
   if(name==='/kanban/'||name==='/u/kanban/'||name==='/schedule/'||normal.items.length||result.overflow.length)await page.screenshot({path:join(out,theme+name.replaceAll('/','-')+'page.png')})
   if(await page.locator('.comment-card').count()){
    const btn=page.locator('.comment-actions').getByRole('button',{name:'回复'}).first()
    await btn.click({timeout:4000})
    await page.locator('.reply-form textarea').fill('保留的草稿')
    const form=await page.evaluate(auditJs)
    result.formIssues=form.items.filter(x=>!normal.items.some(y=>y.sel===x.sel&&y.parent===x.parent&&y.ratio===x.ratio))
    await page.locator('.reply-form').getByRole('button',{name:'取消'}).click()
   }
   results.push(result)
   console.log(theme,name,normal.items.length,result.formIssues?.length||0,result.noName.length,result.overflow.length)
  }
  await page.close()
 }
 assert.equal(errors.length,0)
}finally{
 await browser.close()
 for(const p of [...comments,...cleanup])await api(p,null,'DELETE')
 writeFileSync(join(out,'depth.json'),JSON.stringify(results,null,2))
}
assert.equal(results.length,14)
assert(results.every(x=>x.measured&&x.items.length===0&&!(x.formIssues?.length)&&!x.overflow.length&&!x.noName.length))
