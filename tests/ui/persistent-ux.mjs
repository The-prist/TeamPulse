// Run against a seeded local verification installation. No business records are written.
// ADMIN_USER / ADMIN_PASS and DEMO_USER / DEMO_PASS are read from the environment.
import { chromium } from 'playwright'
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, dirname, basename } from 'node:path'
import assert from 'node:assert/strict'

const origin = process.env.BASE || 'http://127.0.0.1:18993'
assert.equal(new URL(origin).hostname, '127.0.0.1', 'Only run with local demo accounts on loopback')
const [admin, password, member, secret] = ['ADMIN_USER','ADMIN_PASS','DEMO_USER','DEMO_PASS'].map(k=>process.env[k])
assert(admin && password && member && secret,'Missing local demo account variables')
const output=resolve(process.argv[2] || 'ux-results')
mkdirSync(output,{recursive:true})
const root=resolve(tmpdir())
const profile=mkdtempSync(join(root,'teampulse-ux-'))
const start = options => chromium.launchPersistentContext(profile,{
  channel:'msedge',headless:true,locale:'zh-CN',reducedMotion:'reduce',...options
})
const setup = async (round,width,touch) => {
  const ctx=await start({viewport:{width,height:width===320?724:860},hasTouch:touch})
  try {
    const page=ctx.pages()[0] || await ctx.newPage()
    const errors=[]
    page.setDefaultTimeout(12000)
    page.on('pageerror',e=>errors.push(e.message))
    page.on('response',r=>{if(r.url().startsWith(origin+'/api/') && r.status()>=400) errors.push(new URL(r.url()).pathname+' '+r.status())})
    page.on('console',m=>{if(m.type()==='error' && m.text().includes('vue errorHandler'))errors.push('render exception')})
    const button=(name,base=page)=>base.getByRole('button',{name,exact:true})
    const to=path=>page.goto(origin+path,{waitUntil:'networkidle'})
    const snap=async name=>{
      await page.waitForTimeout(220)
      const oversize=await page.evaluate(()=>['body','.main','.tp-shell','.file-list .el-scrollbar__wrap','.paper','.assistant','.tp-help-pop'].filter(s=>{
        const e=document.querySelector(s)
        return e && e.clientWidth && e.scrollWidth>e.clientWidth+3
      }))
      assert.deepEqual(oversize,[],name)
      await page.screenshot({path:join(output,round+'-'+name+'.png'),animations:'disabled'})
    }
    const tip=async (label,mode)=>{
      const help=button(label+'说明')
      const tip=page.locator('.tp-help-pop:visible').filter({hasText:label})
      if(mode==='hover')await help.hover()
      if(mode==='touch')await help.tap()
      if(mode==='keyboard')await help.focus()
      await tip.waitFor()
      await page.waitForTimeout(210)
      const rect=await tip.boundingBox()
      assert(rect && rect.x>=0 && rect.x+rect.width<=width+1 && rect.y>=0 && rect.y+rect.height<=page.viewportSize().height)
      assert((await tip.innerText()).length>12)
      if(label==='分析范围')await snap('hint')
      if(mode==='hover')await page.mouse.move(0,0)
      if(mode==='touch')await help.tap()
      if(mode==='keyboard')await page.keyboard.press('Escape')
      await tip.waitFor({state:'hidden'})
    }
    const route=path=>page.waitForURL(url=>url.pathname===path)
    await to(round===1?'/login':'/u/home')
    if(round===1){
      await snap('login')
      await button('忘记密码？').click()
      await button('返回登录').click()
      await page.locator('.login-sky').waitFor()
      assert.equal(await page.locator('.login-panel').count(), 1)
      await button('展开天空预览').click()
      await page.getByLabel('模拟天气').selectOption('snow')
      await button('恢复实时').click()
      await button('收起天空预览').click()
      assert(await page.locator('.login-sky').isVisible())
      await page.getByPlaceholder('请输入用户名',{exact:true}).fill(admin)
      await page.getByPlaceholder('请输入密码',{exact:true}).fill(password)
      await page.locator('.submit-btn').click()
      await route('/entry')
      await snap('entry')
      await page.locator('.option.admin').click()
    }else{
      await route('/u/home')
      assert.equal(await page.evaluate(()=>localStorage.getItem('tp_theme')),round===2?'dark':'light')
      assert.equal(await page.locator('html.dark').count(),round===2?1:0)
      assert(await page.evaluate(()=>!!localStorage.getItem('tp_assistant_position_v1')))
      console.log('PASS',round,'session, theme and launcher position survived browser restart')
      // Replace the seeded personal session with the verification admin in this temporary profile.
      const login=await ctx.request.post(origin+'/api/v1/auth/login',{data:{username:admin,password}})
      const u=(await login.json()).data
      assert(u?.token)
      await page.evaluate(u=>{
        localStorage.setItem('tp_token',u.token);localStorage.setItem('tp_user',JSON.stringify(u));localStorage.setItem('preferredPanel','admin')
      },u)
      await to('/dashboard')
    }
    await route('/dashboard')
    await snap('dashboard')
    if(width<980){
      await button('打开导航').click()
      await page.locator('.navigation-drawer .el-menu-item').getByText('补卡审批',{exact:true}).click()
      await page.locator('.navigation-drawer').waitFor({state:'hidden'})
    }else await page.locator('.menu .el-menu-item').filter({hasText:'补卡审批'}).click()
    await route('/attendance/approvals')
    await page.getByRole('tab',{name:'待审批'}).waitFor()
    await snap('approval')
    await page.getByRole('tab',{name:'已处理'}).click()
    await page.waitForTimeout(550)
    const h=()=>page.locator('.approval-page').evaluate(e=>e.clientHeight)
    const first=await h()
    await page.waitForTimeout(450)
    assert(Math.abs(first-await h())<4,'unstable list height')
    await to('/attendance/rule')
    await tip('迟到宽限',touch?'touch':'keyboard')
    await to('/attendance/records')
    if(width<980){
      await page.locator('.compact-day').first().click()
      await page.getByText(/考勤名单（/).first().waitFor()
      await page.keyboard.press('Escape')
    }
    await snap('calendar')
    await to('/users')
    await button('新增用户').click()
    await tip('工号与考勤',touch?'touch':'keyboard')
    await button('取消',page.locator('.el-drawer:visible')).click()
    await page.locator('.el-drawer:visible').waitFor({state:'hidden'})
    await snap('users')
    const resp=await ctx.request.post(origin+'/api/v1/auth/login',{data:{username:member,password:secret}})
    const user=(await resp.json()).data
    assert(user?.token)
    await page.evaluate(u=>{
      localStorage.setItem('tp_token',u.token);localStorage.setItem('tp_user',JSON.stringify(u));localStorage.setItem('preferredPanel','user')
    },user)
    await to('/u/home')
    await snap('home')
    if(touch)await button('查找页面').tap()
    else await page.keyboard.press('Control+k')
    const q=page.getByRole('combobox',{name:'查找当前面板的页面'})
    await q.waitFor()
    await q.fill('用户管理')
    assert.equal(await page.locator('#jump-options [role=option]').count(),0)
    await q.fill('知识图谱')
    await page.locator('#jump-options [role=option]').waitFor()
    await q.press('Enter')
    await route('/u/library')
    await page.locator('button.file').first().waitFor()
    await snap('library')
    await tip('分析范围',touch?'touch':'hover')
    await tip('子目录范围','keyboard')
    await button('展开子目录文件').click()
    await page.locator('.file-path').first().waitFor()
    await button('恢复分层').click()
    const ai=button('打开 AI 助手')
    await ai.focus()
    await ai.press('Home')
    await page.waitForTimeout(250)
    const rect=await ai.boundingBox()
    if(!touch){
      await page.mouse.move(rect.x+18,rect.y+18)
      await page.mouse.down()
      await page.mouse.move(rect.x-168,rect.y-132,{steps:14})
      await page.mouse.up()
    }else await ai.press('Shift+ArrowUp')
    await page.waitForTimeout(220)
    const moved=await ai.boundingBox()
    assert(moved && moved.y<rect.y-24,'launcher did not move')
    await ai.click()
    await button('恢复悬浮按钮位置').click()
    await button('收起助手').click()
    await ai.waitFor()
    await ai.press('Shift+ArrowUp')
    assert(await page.evaluate(()=>!!localStorage.getItem('tp_assistant_position_v1')))
    await page.locator('.header-right .theme-toggle').click()
    const next=round===2?'light':'dark'
    if(await page.evaluate(()=>localStorage.getItem('tp_theme'))!==next)await page.locator('.header-right .theme-toggle').click()
    assert.equal(await page.evaluate(()=>localStorage.getItem('tp_theme')),next)
    await page.reload({waitUntil:'networkidle'})
    await page.locator('button.file').first().waitFor()
    await snap('theme')
    assert.deepEqual(errors,[])
    console.log('PASS',round,width,'login, role navigation, approvals, calendar, form hints, page search, recursive view, assistant and theme')
  }catch(e){
    await ctx.pages()[0]?.screenshot({path:join(output,'failure-'+round+'.png')}).catch(()=>{})
    throw e
  }finally{await ctx.close()}
}
try{
  await setup(1,1366,false)
  await setup(2,390,true)
  await setup(3,320,true)
}finally{
  // Only the isolated profile created above. Never touch a regular browser profile.
  if(dirname(profile)===root && basename(profile).startsWith('teampulse-ux-'))
    rmSync(profile,{recursive:true,force:true,maxRetries:5,retryDelay:300})
}
