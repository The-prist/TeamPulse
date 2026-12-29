import { origin } from './local-target.mjs'
// Exercise the disagreement guard with fixed model responses and real local file writes.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {chromium} from 'playwright'
const username='classrev'+randomUUID().slice(0,8),password='Test!'+randomUUID()
const auth=async action=>(await (await fetch(origin+'/api/v1/auth/'+action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username,password,email:username+'@example.invalid'})})).json()).data
await auth('register')
const u=await auth('login')
console.log('fixture',username,u.userId)
const browser=await chromium.launch({channel:'msedge',headless:true})
try{
 const page=await browser.newPage({viewport:{width:1420,height:920}})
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
 await page.locator('.batchrow .el-checkbox').click()
 await btn('确认整理').click()
 await page.locator('.batchrow').waitFor({state:'hidden'})
 assert.equal((await all()).find(x=>x.name==='0.txt').category,'设计文档')
 assert.deepEqual(errors,[])
 console.log('PASS controlled disagreement, fallback refinement, explicit confirmation and persistence')
}finally{await browser.close()}
