import { origin } from './local-target.mjs'
// Read-only smoke test for a local seeded employee. Never writes to demo accounts.
import {chromium} from 'playwright'
import assert from 'node:assert/strict'
const login=await fetch(origin+'/api/v1/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},
 body:JSON.stringify({username:process.env.DEMO_USER,password:process.env.DEMO_PASS})})
const user=(await login.json()).data
assert(user?.token)
const browser=await chromium.launch({channel:'msedge',headless:true})
const errors=[]
const page=await browser.newPage()
page.setDefaultTimeout(11000)
page.on('pageerror',e=>errors.push(e.message))
page.on('response',r=>{if(r.url().includes('/api/')&&r.status()>=400)errors.push(new URL(r.url()).pathname+' '+r.status())})
await page.addInitScript(u=>{
 localStorage.setItem('tp_token',u.token)
 localStorage.setItem('tp_user',JSON.stringify(u))
 localStorage.setItem('preferredPanel','user')
 localStorage.setItem('tp_theme_manual','1')
 localStorage.setItem('tp_theme',innerWidth===768?'dark':'light')
},user)
const btn=(name,parent=page)=>parent.getByRole('button',{name,exact:true})
async function bounds(){
 const overflow=await page.evaluate(()=>['body','.main','.paper','.assistant','.u-home','.file-list .el-scrollbar__wrap'].filter(s=>{
  const el=document.querySelector(s)
  return el&&el.scrollWidth>el.clientWidth+2
 }))
 assert.deepEqual(overflow,[])
}
const panel=page.locator('.assistant')
const close=async()=>{await btn('收起助手',panel).click();await panel.waitFor({state:'hidden'})}
async function open(total){
 await btn('打开 AI 助手').click()
 await panel.locator('[role=status]').waitFor({state:'hidden'})
 await panel.locator('.scope-toggle:enabled').filter({hasText:new RegExp('^'+total+' 份文件')}).waitFor()
 await bounds()
}
try{
 for(const width of [390,768,1366,320]){
  await page.setViewportSize({width,height:width===320?620:850})
  await page.goto(origin+'/u/home',{waitUntil:'networkidle'})
  await page.locator('.recent .doc').first().waitFor()
  await bounds()
  if(width===768)assert(await page.locator('html.dark').count())
  if(width<980){
   await btn('打开导航').click()
   await page.locator('.navigation-drawer .el-menu-item').getByText('文件空间',{exact:true}).click()
   await page.locator('.navigation-drawer').waitFor({state:'hidden'})
  }else await page.locator('.menu .el-menu-item').filter({hasText:'文件空间'}).click()
  await page.locator('button.file').first().waitFor()
  await page.waitForTimeout(350)
  await bounds()
  const docs=page.locator('.file-list tr').filter({has:page.locator('button.file svg text')})
  const top=await docs.count()
  assert(top>0)
  const total=parseInt((await page.locator('.tools .scope span').first().innerText()).match(/\d+/)[0])
  assert(total>top)
  await page.getByText('包含子目录',{exact:true}).click()
  await page.getByText('当前 '+top+' 份',{exact:true}).waitFor()
  await open(top)
  await panel.locator('.scope-toggle').click()
  assert.equal(await panel.locator('.paths button').count(),top)
  await close()
  await docs.first().locator('.el-checkbox').click()
  await open(1)
  await panel.getByRole('checkbox').uncheck()
  await btn('规划多步任务',panel).click()
  await btn('预览命中',panel).click()
  await panel.getByText('命中 1 份文件',{exact:true}).waitFor()
  await panel.getByPlaceholder('留空使用全部所选资料').fill('不存在的资料-773303')
  await panel.getByText('命中 1 份文件',{exact:true}).waitFor({state:'hidden'})
  await btn('预览命中',panel).click()
  await panel.getByText('命中 0 份文件',{exact:true}).waitFor()
  await panel.getByPlaceholder('留空使用全部所选资料').fill('')
  await btn('预览命中',panel).click()
  await panel.getByText('命中 1 份文件',{exact:true}).waitFor()
  await bounds()
  await btn('执行计划',panel).click()
  await panel.locator('details').first().waitFor()
  await close()
  await btn('清空选择').click()
  await page.getByText('当前 '+top+' 份',{exact:true}).waitFor()
  await page.getByLabel('搜索文件',{exact:true}).fill('不存在的资料-773303')
  await page.getByText('当前 0 份',{exact:true}).waitFor()
  await open(0)
  assert.equal(await panel.getByLabel('选择资料').inputValue(),'selection')
  await close()
  await page.goto(origin+'/u/home',{waitUntil:'networkidle'})
  const category=page.locator('.category-links button').first()
  const count=Number((await category.innerText()).split('·').at(-1))
  await category.click()
  await page.getByText('当前 '+count+' 份',{exact:true}).waitFor()
  await bounds()
  console.log('PASS',width,'navigation, category, bounds, scope',total,top,'selection, preview, generation, empty filter')
 }
 assert.deepEqual(errors,[])
}finally{await browser.close()}
