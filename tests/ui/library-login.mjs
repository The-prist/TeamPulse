import { origin } from './local-target.mjs'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { join } from 'node:path'
const browser=await chromium.launch({channel:'msedge',headless:true})
try{
 for(let n=0;n<3;n++){
  const page=await browser.newPage({viewport:{width:1440,height:960}})
  const errors=[]
  page.on('response',res=>{if(res.url().includes('/api/')&&res.status()>=400)errors.push(new URL(res.url()).pathname)})
  page.on('pageerror',e=>errors.push(e.message))
  await page.goto(origin+'/login',{waitUntil:'domcontentloaded'})
  await page.getByPlaceholder('请输入用户名').fill(process.env.DEMO_USER)
  await page.getByPlaceholder('请输入密码').fill(process.env.DEMO_PASS)
  await page.locator('.submit-btn').click()
  await page.waitForURL('**/u/home',{timeout:20000})
  await page.locator('.el-menu-item').filter({hasText:'我的考勤'}).click()
  await page.getByText('我的考勤明细',{exact:true}).waitFor()
  await page.getByText('我的补卡申请',{exact:true}).waitFor()
  const apply=page.getByRole('button',{name:'申请补卡'})
  const ready=()=>page.waitForFunction(()=>[...document.querySelectorAll('button')].some(
    el=>el.textContent.trim()==='申请补卡' && !el.disabled),null,{timeout:8000})
  await ready()
  const refreshed=['auth/me','attendance/my','makeup/mine'].map(suffix=>page.waitForResponse(
    r=>new URL(r.url()).pathname.endsWith('/'+suffix) && r.status()===200,{timeout:8000}))
  await page.getByRole('button',{name:'刷新',exact:true}).click()
  await Promise.all(refreshed)
  await ready()
  assert.equal(await page.locator('.el-message--error,.el-alert--error').count(),0)
  assert.equal(await apply.isDisabled(),false)
  assert.deepEqual(errors,[])
  await page.screenshot({path:join(process.env.TP_EVIDENCE||'..','attendance.png')})
  console.log('Demo attendance and refresh',n+1,'PASS')
  await page.getByText('文件空间',{exact:true}).first().click()
  await page.getByText('交付清单.pdf',{exact:true}).first().waitFor()
  await page.waitForTimeout(600)
  assert.ok(await page.locator('button.file').count()>=11)
  for (const topic of ['青岚','星桥','云帆']) await page.getByText(topic+'阶段报告.md',{exact:true}).waitFor()
  await page.screenshot({path:join(process.env.TP_EVIDENCE||'..','demo.png')})
  await page.getByText('数据库课程',{exact:true}).first().click()
  await page.getByText('实验记录.docx',{exact:true}).first().waitFor()
  assert.equal(await page.locator('button.file').count(),3)
  console.log('Login and seeded directory',n+1,'PASS')
  await page.close()
 }
}finally{await browser.close()}
