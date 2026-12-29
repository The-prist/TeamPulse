// Inspect rendered text on solid backgrounds. Gradients, images and disabled UI need manual review.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { auditJs } from './text-contrast.mjs'
import { origin } from './local-target.mjs'

const THEME = process.env.UX_THEME || 'dark'
assert.ok(['light','dark'].includes(THEME))

const ADMIN_PAGES = ['/dashboard', '/overview/company', '/attendance/dashboard', '/attendance/records',
  '/attendance/devices', '/attendance/rule', '/attendance/approvals', '/kanban', '/schedule',
  '/comments', '/worklogs', '/audit', '/users', '/teams']
const USER_PAGES = ['/u/home', '/u/overview/leader', '/u/schedules', '/u/attendance', '/u/kanban',
  '/u/worklogs', '/u/teams', '/u/profile', '/u/library']

const browser=await chromium.launch({channel:'msedge',headless:true})
const diagnostics = []
try {
  for(const [role, panel, paths] of [['ADMIN','admin',ADMIN_PAGES],['DEMO','user',USER_PAGES]]) {
    const username=process.env[role+'_USER'],password=process.env[role+'_PASS']
    assert.ok(username && password,'Provide local demo '+role+' credentials')
    const session=await fetch(origin+'/api/v1/auth/login',{method:'POST',
      headers:{'Content-Type':'application/json'},body:JSON.stringify({username,password})})
    assert.equal(session.status,200)
    const user=(await session.json()).data
    assert.equal(user.role,role==='ADMIN'?'sysadmin':'employee')
    const ctx=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce'})
    await ctx.addInitScript(([user,panel,theme])=>{
      localStorage.setItem('tp_token',user.token)
      localStorage.setItem('tp_user',JSON.stringify(user))
      localStorage.setItem('preferredPanel',panel)
      localStorage.setItem('tp_theme_manual','1')
      localStorage.setItem('tp_theme',theme)
    },[user,panel,THEME])
    const p=await ctx.newPage()
    for(const path of paths) {
      await p.goto(origin+path,{waitUntil:'networkidle'})
      assert.equal(new URL(p.url()).pathname,path)
      assert.equal(await p.evaluate(()=>document.documentElement.classList.contains('dark')),THEME==='dark')
      const result=await p.evaluate(auditJs)
      diagnostics.push({path,...result})
    }
    await ctx.close()
  }
}finally{await browser.close()}
if (process.env.TP_EVIDENCE) writeFileSync(join(process.env.TP_EVIDENCE,'contrast-'+THEME+'.json'),JSON.stringify(diagnostics,null,2))
const count=diagnostics.reduce((n,d)=>n+d.items.length,0)
console.log('INSPECT',THEME,diagnostics.length,'pages,',count,'low contrast candidates on solid backgrounds')
if (process.env.TP_STRICT_CONTRAST==='1') {
  assert.deepEqual(diagnostics.filter(d=>!d.measured).map(d=>d.path),[], 'No contrast samples on this page')
  assert.equal(count,0)
}
