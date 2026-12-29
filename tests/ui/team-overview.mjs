import { origin } from './local-target.mjs'
// Read-only checks using a verification account that leads at least one team.
import {chromium} from 'playwright'
import assert from 'node:assert/strict'
const ctx=await chromium.launchPersistentContext('',{channel:'msedge',headless:true,reducedMotion:'reduce'})
try{
 const user=(await (await ctx.request.post(origin+'/api/v1/auth/login',{data:{username:process.env.LEAD_USER,password:process.env.LEAD_PASS}})).json()).data
 assert(user?.token)
 const get=async path=>{
  const r=await ctx.request.get(origin+'/api/v1/'+path,{headers:{Authorization:'Bearer '+user.token}})
  const result=await r.json()
  assert.equal(result.code,0,path)
  return result.data
 }
 const managed=(await get('team/my')).filter(t=>t.myRole==='leader')
 assert(managed.length>0,'Expected a team lead')
 let total=0
 for(const t of managed)total+=Number((await get('schedule?teamId='+t.teamId+'&page=1&size=1')).total)
 await ctx.addInitScript(u=>{
   localStorage.setItem('tp_token',u.token)
   localStorage.setItem('tp_user',JSON.stringify(u))
   localStorage.setItem('preferredPanel','user')
 },user)
 for(const width of [1366,390,320]){
  const page=await ctx.newPage()
  page.setDefaultTimeout(9000)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('response',r=>{if(r.url().startsWith(origin+'/api/')&&r.status()>=400)errors.push([new URL(r.url()).pathname,r.status()])})
  await page.setViewportSize({width,height:850})
  await page.goto(origin+'/u/teams',{waitUntil:'networkidle'})
  await page.getByRole('button',{name:'团队概览',exact:true}).click()
  const d=page.locator('.overview-dialog:visible')
  await d.locator('canvas').first().waitFor()
  await d.locator('.el-loading-mask:visible').waitFor({state:'hidden'})
  await page.waitForTimeout(450)
  const numbers=await d.locator('.stat-number').allTextContents()
  assert.equal(Number(numbers[0]),managed.length)
  assert.equal(Number(numbers[1]),total)
  assert.equal(await d.locator('canvas').count(),2)
  assert(await d.evaluate(el=>el.scrollWidth<=el.clientWidth+3))
  await page.keyboard.press('Escape')
  await d.waitFor({state:'hidden'})
  await page.getByRole('button',{name:'所有日程',exact:true}).click()
  await page.locator('.el-dialog:visible').waitFor()
  await page.waitForTimeout(600)
  assert.deepEqual(errors,[])
  console.log('PASS',width,'team-scoped schedule count and two charts, team schedule dialog')
  await page.close()
 }
}finally{await ctx.close()}
