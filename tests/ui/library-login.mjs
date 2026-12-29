import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const browser=await chromium.launch({channel:'msedge',headless:true})
try{
 for(let n=0;n<3;n++){
  const page=await browser.newPage({viewport:{width:1440,height:960}})
  await page.goto('http://127.0.0.1:18993/login',{waitUntil:'domcontentloaded'})
  await page.getByPlaceholder('请输入用户名').fill(process.env.DEMO_USER)
  await page.getByPlaceholder('请输入密码').fill(process.env.DEMO_PASS)
  await page.locator('.submit-btn').click()
  await page.waitForURL('**/u/home',{timeout:20000})
  await page.getByText('文件空间',{exact:true}).first().click()
  await page.getByText('交付清单.pdf',{exact:true}).first().waitFor()
  await page.waitForTimeout(600)
  assert.equal(await page.locator('button.file').count(),5)
  await page.screenshot({path:'../demo.png'})
  await page.getByText('数据库课程',{exact:true}).first().click()
  await page.getByText('实验记录.docx',{exact:true}).first().waitFor()
  assert.equal(await page.locator('button.file').count(),3)
  console.log('Login and seeded directory',n+1,'PASS')
  await page.close()
 }
}finally{await browser.close()}
