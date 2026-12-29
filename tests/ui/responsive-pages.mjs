import { origin } from './local-target.mjs'
// Local verification data only. Every pass scans all top-level navigation destinations.
import {chromium} from 'playwright'
import assert from 'node:assert/strict'
const [username,password]=[process.env.ADMIN_USER,process.env.ADMIN_PASS]
assert(username && password,'Set ADMIN_USER and ADMIN_PASS')
const r=await fetch(origin+'/api/v1/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username,password})})
const user=(await r.json()).data
assert.equal(user?.role,'sysadmin')
const paths='dashboard overview/company attendance/dashboard attendance/records attendance/devices attendance/rule attendance/approvals kanban schedule comments worklogs audit users teams u/home u/library u/overview/leader u/schedules u/kanban u/attendance u/worklogs u/teams u/profile'.split(' ')
const containers=['body','.main','.el-card','.el-card__header','.el-card__body','.content-container','.el-form','.el-tabs','.el-tab-pane','.el-space','.el-form-item__content','.header','.el-pagination','.el-container','.el-alert','.page-head','.tools','.paper','.u-home','.summary-row']
const ctx=await chromium.launchPersistentContext('',{channel:'msedge',headless:true,reducedMotion:'reduce'})
const errors=[]
const mode=process.env.UX_THEME==='dark'?'dark':'light'
try {
  await ctx.addInitScript(([u,mode])=>{
    localStorage.setItem('tp_token',u.token)
    localStorage.setItem('tp_user',JSON.stringify(u))
    localStorage.setItem('preferredPanel','admin')
    localStorage.setItem('tp_theme_manual','1')
    localStorage.setItem('tp_theme',mode)
  },[user,mode])
  await Promise.all([0,1,2].map(async i=>{
    const p=await ctx.newPage()
    p.on('pageerror',e=>errors.push([new URL(p.url()).pathname,e.message]))
    p.on('response',r=>{if(r.url().startsWith(origin+'/api/')&&r.status()>=400)errors.push([new URL(r.url()).pathname,r.status()])})
    for(let ix=i;ix<paths.length;ix+=3){
      const path=paths[ix]
      await p.setViewportSize({width:390,height:844})
      await p.goto(origin+'/'+path,{waitUntil:'networkidle'})
      await p.locator('main>.content-container').waitFor()
      assert.equal(new URL(p.url()).pathname,'/'+path)
      for(const width of [390,320,780,1280]){
        await p.setViewportSize({width,height:830})
        await p.waitForTimeout(300)
        const bad=await p.evaluate(list=>{
          const elements=[...document.querySelectorAll(list.join(','))]
          return elements.filter(el=>el.clientWidth&&el.scrollWidth>el.clientWidth+3&&!el.closest('.el-table'))
            .map(el=>[el.closest('.el-card')?.className,el.classList[0],el.scrollWidth-el.clientWidth])
        },containers)
        if(bad.length)errors.push([path,width,bad])
        if(await p.locator('.el-message--error:visible,.el-notification--error:visible,.el-alert--error:visible').count())
          errors.push([path,width,'visible error'])
      }
      console.log('CHECK',path,mode,'390 320 780 1280')
    }
  }))
  if(errors.length)console.log('FAIL',JSON.stringify(errors))
  assert.equal(errors.length,0)
  console.log('PASS',paths.length,'pages',paths.length*4,'layouts',mode)
}finally{await ctx.close()}
