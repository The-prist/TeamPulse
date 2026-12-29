import { origin } from './local-target.mjs'
// Exercise the disagreement guard with fixed model responses and real local file writes.
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {chromium} from 'playwright'
const username='classrev'+randomUUID().slice(0,8),password='Test!'+randomUUID()
const auth=async action=>(await (await fetch(origin+'/api/v1/auth/'+action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username,password,email:username+'@example.invalid'})})).json()).data
await auth('register')
const u=await auth('login')
console.log('fixture',username,u.userId)
const browser=await chromium.launch({channel:'msedge',headless:true})
try{
 const width=({1:1420,2:390,3:320})[process.env.ROUND]||1420
 const page=await browser.newPage({viewport:{width,height:width>420?920:width===320?568:844},hasTouch:width<420})
 await page.addInitScript(theme=>{localStorage.setItem('tp_theme_manual','1');localStorage.setItem('tp_theme',theme)},process.env.UX_THEME||'light')
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 page.setDefaultTimeout(12000)
 await page.addInitScript(u=>{localStorage.setItem('tp_token',u.token);localStorage.setItem('tp_user',JSON.stringify(u));localStorage.setItem('preferredPanel','user')},u)
 const path=origin+'/api/v1/library/p'+u.userId
 const all=async()=>(await (await fetch(path,{headers:{Authorization:'Bearer '+u.token}})).json()).data
 await page.route(path+'/generate',async route=>{
  const {ids,mode}=route.request().postDataJSON()
  assert.equal(mode,'classify')
  const row=(await all()).find(f=>f.id===ids[0])
  await route.fulfill({json:{code:0,data:{sources:[row],text:'设计文档'}}})
 })
 await page.goto(origin+'/u/library',{waitUntil:'networkidle'})
 await page.getByText('上传时使用模型归类',{exact:true}).click()
 const picker=page.locator('input[type=file]:not([webkitdirectory])')
 await picker.setInputFiles(['会议纪要。周会记录。','说明一。'].map((s,i)=>({name:i+'.txt',buffer:Buffer.from(s),mimeType:'text/plain'})))
 const btn=name=>page.getByRole('button',{name,exact:true})
 await btn('核对分类建议').waitFor()
 const rows=await all()
 assert.equal(rows.find(x=>x.name==='0.txt').category,'会议纪要')
 assert.equal(rows.find(x=>x.name==='1.txt').category,'设计文档')
 await btn('核对分类建议').click()
 await page.locator('.batchrow').waitFor()
 assert(await btn('确认整理').isDisabled())
 const target=page.locator('.batchrow input[type=text]')
 await page.locator('.batchrow .el-checkbox').click()
 await target.fill('人工核对')
 await btn('逐份请求模型建议').click()
 await btn('采用建议').waitFor()
 assert.equal(await target.inputValue(),'人工核对')
 const dialog=page.locator('.el-dialog:visible')
 await dialog.locator('.el-loading-mask').waitFor({state:'hidden'})
 const box=await dialog.boundingBox()
 assert.ok(box.x>=0&&box.x+box.width<=width+1,JSON.stringify(box))
 assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'dialog overflow')
 if(process.env.TP_EVIDENCE){
  await page.locator('.el-message--success').first().waitFor({state:'hidden'})
  await page.screenshot({path:join(process.env.TP_EVIDENCE,'class-review.png')})
 }
 await btn('恢复原分类').click()
 assert.equal(await target.inputValue(),'会议纪要')
 await btn('采用建议').click()
 assert.equal(await target.inputValue(),'设计文档')
 assert.equal((await all()).find(x=>x.name==='0.txt').category,'会议纪要')
 await btn('确认整理').click()
 await page.locator('.batchrow').waitFor({state:'hidden'})
 assert.equal((await all()).find(x=>x.name==='0.txt').category,'设计文档')
 assert.deepEqual(errors,[])
 console.log('PASS controlled disagreement, fallback refinement, explicit confirmation and persistence')
}finally{await browser.close()}
