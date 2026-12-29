import { origin } from './local-target.mjs'
import {chromium} from 'playwright'
import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
import {join} from 'node:path'
const base=origin+'/api/v1/'
const browser=await chromium.launch({channel:'msedge',headless:true})
const post=async (path,body,token)=>{
 const r=await fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)})
 const j=await r.json()
 assert.equal(j.code,0,j.message)
 return j.data
}
const errors=[]
async function setup(user,path,width=1440){
 const login=await post('auth/login',user)
 const page=await browser.newPage({viewport:{width,height:880}})
 page.setDefaultTimeout(9000)
 page.on('pageerror',e=>errors.push(e.message))
 page.on('response',r=>{if(r.status()>=400&&r.url().includes('/api/'))errors.push(new URL(r.url()).pathname+' '+r.status())})
 await page.addInitScript(u=>{
  localStorage.setItem('tp_token',u.token)
  localStorage.setItem('tp_user',JSON.stringify(u))
  localStorage.setItem('preferredPanel','admin')
 },login)
 await page.goto(origin+path,{waitUntil:'networkidle'})
 const open=()=>page.getByRole('button',{name:'打开 AI 助手'}).click()
 await open()
 const panel=page.getByRole('dialog',{name:'TeamPulse 智能助手'})
 const click=name=>panel.getByRole('button',{name,exact:true}).last().click()
 const idle=async()=>{
  await panel.locator('[role=status]').waitFor({state:'hidden',timeout:90000})
  assert.deepEqual(await panel.locator('article.error').allTextContents(),[])
 }
 const ask=async text=>{
  await panel.getByRole('textbox').fill(text)
  await click('发送消息')
  await idle()
 }
 await idle()
 return {page,panel,click,ask,idle,open,login}
}
async function read(){
 const {page,panel,click,ask,idle,open,login}=await setup({username:process.env.DEMO_USER,password:process.env.DEMO_PASS},'/u/library')
 await page.screenshot({path:join(process.env.TP_EVIDENCE||'..','ai-start.png')})
 await panel.getByLabel('选择资料').selectOption({label:'目录 · 青岚 · 文档归档'})
 await ask('青岚项目的归档标准是什么？')
 assert.ok(await panel.locator('details').count())
 await page.screenshot({path:join(process.env.TP_EVIDENCE||'..','ai-answer.png')})
 await panel.getByRole('checkbox').uncheck()
 await ask('生成青岚阶段报告')
 await click('存到文件空间')
 await click('取消')
 await click('对话')
 await ask('今天的日程')
 await ask('我的考勤')
 await ask('待审批补卡')
 assert.match(await panel.innerText(),/没有补卡审批权限/)
 await ask('写一句项目会议开场白')
 assert.ok(await panel.locator('article .tools small').last().innerText())
 await click('收起助手')
 await open()
 assert.match(await panel.innerText(),/项目会议/)
 await click('清空对话')
 assert.equal(await panel.locator('article').count(),0)
 await page.setViewportSize({width:375,height:667})
 const box=await panel.boundingBox()
 assert.ok(box.x>=0&&box.x+box.width<=375&&box.y>=0&&box.y+box.height<=667)
 await page.close()
 console.log('PASS model chat, scoped evidence, report, permission, mobile')
}
async function writes(){
 const id=randomUUID().slice(0,8)
 const username='ai'+id,password='Session#'+randomUUID()
 await post('auth/register',{username,password,email:username+'@example.invalid'})
 const {page,panel,click,ask,login,idle}=await setup({username,password},'/u/library')
 const get=async path=>(await (await fetch(base+path,{headers:{Authorization:'Bearer '+login.token}})).json()).data
 const lib='library/p'+login.userId
 await ask('新建文件夹 验收资料')
 await click('取消')
 assert.equal((await get(lib)).length,0)
 await ask('创建文件夹 验收资料')
 await click('确认创建文件夹')
 await idle()
 await page.locator('button.file').filter({hasText:'验收资料'}).waitFor()
 await ask('帮我明天下午三点半安排一个需求评审')
 assert.match(await panel.locator('.confirm').innerText(),/15:30\s*–\s*16:30\s+需求评审/)
 await click('取消')
 await ask('新建日程 明天 14:00 项目复盘')
 await click('确认创建日程')
 await idle()
 await ask('记录日志 今天完成了文件归档')
 await click('确认保存日志')
 await idle()
 assert.equal((await get('schedule?creatorId='+login.userId)).total,1)
 assert.equal((await get('worklog?creatorId='+login.userId)).total,1)
 await ask('删除全部文件')
 assert.equal((await get(lib)).length,1)
 const form=new FormData()
 form.append('file',new Blob(['青岚项目验收标准。项目负责人核对归档清单，随后按项目编号确认合同版本。']),'验收要点.txt')
 const uploaded=await fetch(base+lib+'/upload',{method:'POST',headers:{Authorization:'Bearer '+login.token},body:form})
 assert.equal(uploaded.status,200)
 const fileId=(await uploaded.json()).data
 const schedule=(await get('schedule?creatorId='+login.userId)).records[0]
 assert.equal(schedule.title,'项目复盘')
 assert.match(schedule.startTime,/T14:00/)
 const worklog=(await get('worklog?creatorId='+login.userId)).records[0]
 for(const [kind,target] of [['schedule',schedule.scheduleId],['worklog',worklog.worklogId]]){
  await post(lib+'/'+fileId+'/link?kind='+kind+'&target='+target,{},login.token)
 }
 await page.reload({waitUntil:'networkidle'})
 const row=page.locator('.el-table__row').filter({hasText:'验收要点.txt'})
 await row.locator('.el-checkbox').click()
 await page.getByRole('button',{name:'打开 AI 助手'}).click()
 await idle()
 assert.equal(await panel.getByLabel('选择资料').inputValue(),'selection')
 const linked=await post(lib+'/activity',[fileId],login.token)
 assert.equal(linked.length,2)
 assert.ok(linked.some(s=>s.includes('项目复盘')) && linked.some(s=>s.includes('今天完成了文件归档')))
 assert.equal(await panel.getByRole('checkbox',{name:'使用模型',exact:true}).isChecked(),true)
 await panel.getByRole('textbox').fill('请就「青岚」生成项目报告，附上关联日程和日志')
 await click('规划多步任务')
 await idle()
 const preview=panel.locator('.steps')
 assert.equal(await preview.locator('select').inputValue(),'report')
 assert.equal(await preview.getByPlaceholder('留空使用全部所选资料').inputValue(),'青岚')
 assert.equal(await preview.getByLabel('附上本人关联日程与日志').isChecked(),true)
 await click('预览命中')
 await idle()
 assert.match(await preview.locator('.paths').innerText(),/命中 1 份文件[\s\S]*验收要点/)
 await click('执行计划')
 await idle()
 const answer=await panel.locator('article').last().innerText()
 for(const text of ['本人关联的日程与日志','项目复盘','今天完成了文件归档'])assert.ok(answer.includes(text),text)
 assert.equal((await get(lib)).filter(f=>f.kind==='md').length,0,'report must wait for save confirmation')
 await page.screenshot({path:join(process.env.TP_EVIDENCE||'..','assistant-activity.png')})
 await panel.getByRole('checkbox').uncheck()
 await ask('总结这些文件')
 await click('存到文件空间')
 await click('确认保存到文件空间')
 await idle()
 assert.equal((await get(lib)).filter(f=>f.kind==='md').length,1)
 await page.close()
 console.log('PASS cancel, create folder, schedule, log and reject deletion',login.userId)
}
try{
 const guest=await browser.newPage()
 await guest.goto(origin+'/login',{waitUntil:'networkidle'})
 assert.equal(await guest.locator('.launch').count(),0)
 await guest.close()
 await read()
 await writes()
 assert.deepEqual(errors,[])
}finally{await browser.close()}
