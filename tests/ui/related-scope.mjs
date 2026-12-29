import { origin } from './local-target.mjs'
// Run only against the isolated local verification database.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { chromium } from 'playwright'

const api=origin+'/api/v1/'
const tag=randomUUID().slice(0,8)
const username='relcheck'+tag
const credentials={username,password:'Session#'+randomUUID()}
let token=''
async function post(path,body){
 const form=body instanceof FormData
 const response=await fetch(api+path,{
  method:'POST',headers:{...(form?{}:{'Content-Type':'application/json'}),...(token?{Authorization:'Bearer '+token}:{})},
  body:form?body:JSON.stringify(body)
 })
 assert.equal(response.status,200,path)
 const result=await response.json()
 assert.equal(result.code,0,path)
 return result.data
}
await post('auth/register',{...credentials,email:username+'@example.invalid'})
const login=await post('auth/login',credentials)
token=login.token
const base='library/p'+login.userId
const scheduleTitle='关联日程'+tag, logTitle='关联日志'+tag
const {scheduleId}=await post('schedule',{title:scheduleTitle,startTime:'2027-02-01T08:00:00',endTime:'2027-02-01T10:00:00'})
const {worklogId}=await post('worklog',{title:logTitle,content:'仅用于关联检查',logDate:'2026-12-20'})
console.log('fixture',JSON.stringify({username,userId:login.userId,scheduleId,worklogId}))
async function upload(name,body){
 const form=new FormData()
 form.append('file',new Blob([body]),name)
 return post(base+'/upload',form)
}
const linked=await upload('linked.txt','验收结论是仅引用已关联文档。')
await upload('other.txt','不应被引用的无关内容。')
for(const [kind,id] of [['schedule',scheduleId],['worklog',worklogId]]){
 await post(base+'/'+linked+'/link?kind='+kind+'&target='+id)
}
const browser=await chromium.launch({channel:'msedge',headless:true})
try{
 const page=await browser.newPage({viewport:{width:1440,height:960}})
 page.setDefaultTimeout(13000)
 const errors=[]
 page.on('pageerror',err=>errors.push(err.message))
 await page.addInitScript(u=>{
  localStorage.setItem('tp_token',u.token)
  localStorage.setItem('tp_user',JSON.stringify(u))
  localStorage.setItem('preferredPanel','user')
 },login)
 const btn=(name,root=page)=>root.getByRole('button',{name,exact:true})
 async function expectScope(count,unavailable=false){
  await page.getByText('当前 '+count+' 份',{exact:true}).waitFor()
  assert.equal(await page.locator('.paper button.file').count(),count)
  assert.equal(await page.locator('.paper').getByText('other.txt',{exact:true}).count(),0)
  await btn('打开 AI 助手').click()
  const panel=page.locator('.assistant')
  const toggle=panel.locator('.scope-toggle:enabled')
  if(unavailable){
   await toggle.filter({hasText:'页面资料暂不可用'}).waitFor()
   await panel.getByLabel('输入消息').fill('总结这些文件')
   assert(await btn('发送消息',panel).isDisabled())
   assert(await btn('规划多步任务',panel).isDisabled())
   await panel.getByLabel('输入消息').fill('')
  }else await toggle.filter({hasText:new RegExp('^'+count+' 份文件')}).waitFor()
  assert.equal(await panel.getByLabel('选择资料').inputValue(),'selection')
  await toggle.click()
  assert.equal(await panel.locator('.paths button').count(),count)
  if(count)await panel.locator('.paths').getByText('linked.txt',{exact:true}).waitFor()
  await btn('收起助手',panel).click()
 }
 let simulateFailure=true
 await page.route('**/api/v1/'+base+'/related?*',route=>{
  if(!simulateFailure)return route.continue()
  simulateFailure=false
  return route.fulfill({status:503,json:{code:503,message:'模拟关联列表加载失败'}})
 })
 for(const [path,title] of [['schedules/'+scheduleId,scheduleTitle],['worklogs/'+worklogId,logTitle]]){
  await page.goto(origin+'/u/'+path,{waitUntil:'networkidle'})
  await btn('查看关联文件').click()
  await page.getByText('/ 已关联资料',{exact:true}).waitFor()
  if(title===scheduleTitle){
   await btn('重新加载关联资料').waitFor()
   assert(await btn('专题报告').isDisabled())
   await expectScope(0,true)
   await btn('重新加载关联资料').click()
  }
  await expectScope(1)
  await btn('专题报告').click()
  const response=page.waitForResponse(r=>r.url().endsWith('/'+base+'/generate'))
  await btn('提取原文').click()
  assert.deepEqual((await response).request().postDataJSON().ids,[linked])
  await page.locator('.report-status').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('.el-dialog:visible').waitFor({state:'hidden'})
  const row=page.locator('tr').filter({hasText:'linked.txt'})
  await row.locator('.el-checkbox').click()
  await row.getByText('更多操作').click()
  await page.getByRole('menuitem',{name:'关联日程与日志'}).click()
  const target=page.locator('.el-dialog p').filter({hasText:title})
  await btn('解除',target).click()
  await btn('关联',target).waitFor()
  await page.keyboard.press('Escape')
  await page.locator('.el-dialog:visible').waitFor({state:'hidden'})
  await expectScope(0)
  await btn('全部文件').click()
  await page.getByText('当前 2 份',{exact:true}).waitFor()
 }
 // A failed first load must preserve the requested search and never let
 // the assistant fall back to the entire root folder.
 await page.route('**/api/v1/'+base,route=>route.fulfill({
  status:503,json:{code:503,message:'模拟首次文件列表超时'}
 }),{times:1})
 const generated=[]
 page.on('request',r=>{if(r.url().endsWith('/'+base+'/generate'))generated.push(r.postDataJSON())})
 await page.goto(origin+'/u/library?q=linked.txt',{waitUntil:'networkidle'})
 await btn('重新加载文件列表').waitFor()
 await expectScope(0,true)
 await btn('重新加载文件列表').click()
 await expectScope(1)
 assert.deepEqual(generated,[])
 await btn('打开 AI 助手').click()
 await page.locator('.scope-toggle').filter({hasText:'1 份文件'}).waitFor()
 const input=page.getByLabel('输入消息',{exact:true})
 const model=page.getByRole('checkbox',{name:'使用模型',exact:true})
 if(await model.isChecked())await model.uncheck()
 await input.fill('请帮我总结这些文件')
 await btn('发送消息').click()
 await page.waitForFunction(()=>document.querySelector('.scope-toggle')?.disabled===false)
 assert.deepEqual(generated.map(r=>[r.mode,r.ids]),[['summary',[linked]]])
 // A second tab changes metadata between review and confirmation.
 const changed=await fetch(api+base+'/'+linked,{method:'PUT',body:JSON.stringify({name:'changed.txt'}),
  headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'}})
 assert.equal((await changed.json()).code,0)
 await input.fill('请帮我总结这些文件')
 await btn('发送消息').click()
 await page.getByText(/资料范围、版本或目录已变化/).first().waitFor()
 assert.equal(generated.length,1)
 await btn('收起助手').click()
 await btn('摘要').click()
 await btn('提取原文').click()
 await page.locator('.el-message--error').filter({hasText:'资料范围、版本或目录已变化'}).waitFor()
 assert.equal(generated.length,1)
 console.log('PASS initial list error, original filter retry, summary intent and stale cross-tab file blocked')
 assert.deepEqual(errors,[])
 console.log('PASS related schedule and worklog, load failure and retry, unlink, assistant scope, report IDs, explicit exit')
}finally{await browser.close()}
