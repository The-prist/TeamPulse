import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {origin,apiBase} from './local-target.mjs'
import {roles,verifySession} from './role-contract.mjs'

const round=Number(process.env.ROUND||1)
const [width,height]=[[320,568],[390,844],[520,800]][round-1]
const theme=process.env.UX_THEME||'light'
const report=[]
const prefixes={employee:'EMP',leader:'LEAD',hr:'HR',auditor:'AUDIT',manager:'MANAGER',sysadmin:'ADMIN'}
const browser=await chromium.launch({channel:'msedge',headless:true})
try{
  for(const role of roles){
    const prefix=prefixes[role]
    const login=await fetch(apiBase+'/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({username:process.env[prefix+'_USER'],password:process.env[prefix+'_PASS']})})
    assert.equal(login.status,200)
    const session=(await login.json()).data
    const has=verifySession(role,session)
    const ctx=await browser.newContext({viewport:{width,height},hasTouch:true,reducedMotion:'reduce',locale:'zh-CN'})
    const errors=[]
    await ctx.addInitScript(([user,theme])=>{
      localStorage.setItem('tp_theme_manual','1')
      localStorage.setItem('tp_theme',theme)
      localStorage.setItem('tp_token',user.token)
      localStorage.setItem('tp_user',JSON.stringify(user))
    },[session,theme])
    const page=await ctx.newPage()
    page.setDefaultTimeout(12000)
    page.on('pageerror',e=>errors.push(e.name))
    page.on('response',r=>{if (r.url().includes('/api/') && r.status()>=400) errors.push(r.status()+' '+new URL(r.url()).pathname)})
    const nav=page.getByRole('navigation',{name:'常用页面'})
    const groups=[['/u/home','/u/library','/u/schedules','/u/teams']]
    if (role!=='employee') groups.push(['/dashboard','/attendance/records',has('attendance:approve')?'/attendance/approvals':'/worklogs','/teams'])
    for(const expected of groups){
      if(role==='employee'){
        await page.goto(origin+expected[0],{waitUntil:'networkidle'})
      }else{
        if(expected[0]==='/u/home'){
          await page.goto(origin+'/entry',{waitUntil:'networkidle'})
          await page.locator('.option.user').tap()
        }else{
          await page.getByRole('button',{name:'切换面板'}).tap()
          await page.waitForURL(origin+'/entry')
          await page.locator('.option.admin').tap()
        }
        await page.waitForURL(origin+expected[0])
      }
      await nav.waitFor()
      const links=await nav.getByRole('link').evaluateAll(rows=>rows.map(el=>el.getAttribute('href')))
      assert.deepEqual(links,expected)
      for(const index of [1,2,3,0]){
        const dest=expected[index]
        await nav.getByRole('link').nth(index).tap()
        await page.waitForURL(origin+dest)
        await page.locator('.phone-nav a.current[href="'+dest+'"]').waitFor()
        await page.waitForFunction(()=>document.querySelector('#workspace-main')?.innerText.trim().length>4)
        const fit=await page.evaluate(()=>{
          const nav=document.querySelector('.phone-nav').getBoundingClientRect()
          const main=document.querySelector('#workspace-main').getBoundingClientRect()
          const launcher=document.querySelector('.launch').getBoundingClientRect()
          const links=Array.from(document.querySelectorAll('.phone-nav a'),a=>a.getBoundingClientRect())
          return {clear:launcher.top>=main.bottom && launcher.top>=nav.top && launcher.bottom<=nav.bottom+1,
            taps:links.every(a=>a.width>=44 && a.height>=44 && a.right<launcher.left),
            fits:nav.bottom<=innerHeight+1 && nav.top>=main.bottom-1 && document.documentElement.scrollWidth<=innerWidth}
        })
        assert.deepEqual(fit,{clear:true,taps:true,fits:true},role+' '+dest)
        if(process.env.TP_EVIDENCE && (role==='employee' || role==='sysadmin'&&dest.startsWith('/attendance/'))){
          await page.waitForTimeout(350)
          await page.screenshot({path:join(process.env.TP_EVIDENCE,'phone-'+role+dest.replaceAll('/','-')+'.png')})
        }
        report.push({role,dest,width,height,theme,...fit})
      }
    }
    if(role==='employee'){
      await page.goto(origin+'/u/kanban',{waitUntil:'networkidle'})
      await nav.waitFor()
      if(process.env.TP_EVIDENCE)await page.screenshot({path:join(process.env.TP_EVIDENCE,'phone-boards.png')})
      await page.getByRole('button',{name:'打开 AI 助手'}).tap()
      await page.getByRole('button',{name:'收起助手'}).tap()
      for(const viewport of [{width:640,height:360},{width:390,height:480},{width:1366,height:820}]) {
        await page.setViewportSize(viewport)
        await nav.waitFor({state:'hidden'})
        assert.equal(await page.getByRole('button',{name:'打开 AI 助手'}).isVisible(),true)
      }
    }
    assert.deepEqual(errors,[])
    await ctx.close()
  }
  assert.equal(report.length,44)
  if(process.env.TP_EVIDENCE)writeFileSync(join(process.env.TP_EVIDENCE,'phone.json'),JSON.stringify(report,null,2))
  console.log('PASS',report.length,'role-aware touch links, launcher and scroll bounds',width,height,theme)
}finally{await browser.close()}
