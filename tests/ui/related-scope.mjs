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
 const analysis=page.locator('.el-dialog .analysis-panel')
 const warning=analysis.locator('.el-alert--warning[role="alert"]')
 const extract=btn('提取原文',analysis)
 const draft=analysis.getByRole('textbox',{name:'可编辑的分析结果',exact:true})
 await btn('摘要').click()
 await extract.click()
 await warning.getByText('文件或标签已变化，请重新核对资料范围。',{exact:true}).waitFor()
 assert.match(await warning.innerText(),/关闭此窗口后，点「刷新列表」，重新选择资料再打开分析。/)
 assert(await extract.isDisabled())
 assert.equal(await page.locator('.el-message--error').count(),0)
 assert.equal(await draft.count(),0)
 assert.equal(await analysis.locator('details,textarea').count(),0)
 assert.doesNotMatch(await analysis.textContent(),/验收结论是仅引用已关联文档|不应被引用的无关内容|导出 Word|导出 Markdown/)
 assert.equal(generated.length,1)

 // Refresh must retain the old search. Neither view may expand an empty result to the root.
 await page.keyboard.press('Escape')
 await page.locator('.el-dialog:visible').waitFor({state:'hidden'})
 const refreshed=page.waitForResponse(r=>r.url()===api+base&&r.request().method()==='GET')
 await btn('刷新列表').click()
 const list=await refreshed
 assert.equal(list.status(),200)
 const files=await list.json()
 assert.equal(files.code,0)
 const current=files.data.find(f=>f.id===linked)
 assert.deepEqual([current.name,current.revision,current.tagVersion],['changed.txt',1,0])
 await page.locator('.file-list').getByText('没有匹配的资料',{exact:true}).waitFor()
 assert.equal(await page.getByLabel('搜索文件',{exact:true}).inputValue(),'linked.txt')
 await expectScope(0)
 for(const name of ['摘要','专题报告','问答','语义检索','知识图谱'])assert(await btn(name).isDisabled())
 assert.equal(generated.length,1)

 // Explicitly select just the renamed file from both documents, then check the actual evidence.
 await btn('清除筛选').click()
 await page.getByText('当前 2 份',{exact:true}).waitFor()
 await page.locator('.file-list tbody tr').filter({hasText:'changed.txt'}).locator('.el-checkbox').click()
 await page.getByText('已选 1 份',{exact:true}).waitFor()
 await btn('摘要').click()
 await analysis.getByText('1 份资料',{exact:true}).waitFor()
 assert.equal(await warning.count(),0)
 const completed=page.waitForResponse(r=>r.url()===api+base+'/generate'&&r.request().method()==='POST')
 await extract.click()
 const summary=await completed
 assert.equal(summary.status(),200)
 assert.equal(generated.length,2)
 const {ids,expected,mode,useModel}=summary.request().postDataJSON()
 assert.deepEqual(ids,[linked])
 assert.deepEqual(expected,[{id:linked,revision:current.revision,tagVersion:current.tagVersion}])
 assert.equal(mode,'summary')
 assert.equal(useModel,false)
 const {data,code}=await summary.json()
 assert.equal(code,0)
 assert.deepEqual(data.sources.map(s=>[s.id,s.revision,s.name,s.body]),
  [[linked,current.revision,'changed.txt','验收结论是仅引用已关联文档。']])
 await draft.waitFor()
 assert.equal(await draft.inputValue(),data.text)
 assert.match(data.text,/验收结论是仅引用已关联文档。/)
 assert.doesNotMatch(data.text,/linked\.txt|other\.txt|不应被引用的无关内容/)
 assert.equal(await analysis.locator('details summary').innerText(),'[1] changed.txt · 第1行 · v'+current.revision)
 assert.equal(await page.locator('.el-message--error').count(),0)
 console.log('PASS initial list error, original filter retry, summary intent, stale rename blocked and explicit reselection')
 assert.deepEqual(errors,[])
 console.log('PASS related schedule and worklog, load failure and retry, unlink, assistant scope, report IDs, explicit exit')
}finally{await browser.close()}
