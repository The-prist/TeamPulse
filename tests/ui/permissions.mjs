import { origin, apiBase, verificationDatabase } from './local-target.mjs'
// Disposable local verification database only. Never point this at a shared installation.
import {chromium} from 'playwright'
import {execFileSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'

import { routes } from '../../frontend/src/router/routes.js'
import { roles, permissions, verifySession } from './role-contract.mjs'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

const round = Number(process.env.ROUND || 1)
const viewport = [{width:1366,height:820},{width:390,height:844},{width:820,height:924}][round-1]
assert(viewport,'ROUND must be 1, 2 or 3')
const theme=round===2?'dark':'light'
// The route inventory comes from Vue. Allowed destinations below are
// independently specified, so a new page cannot go unnoticed.
const pages = routes.flatMap(route => {
 if (route.children) return route.children.map(child => ({
   path: child.path ? (route.path==='/'?'':route.path)+'/'+child.path : route.path,
   title: child.meta?.title || '入口跳转',
   kind: child.redirect?'redirect':'page',
 }))
 return [{path:route.name==='notFound'?'/missing-page':route.path,
   title:route.meta.title,kind:route.name==='notFound'?'notFound':'page'}]
})
assert.equal(new Set(pages.map(p=>p.path)).size,pages.length)
const checks={viewport,theme,pages,visits:[],actions:[],permissions:[]}
const normalize=path=>path.replace(/\/\d+(?=\/|$)/g,'/:id')
function saveVisit(role,path,actual,expected,errors=[]){
 checks.visits.push({role,path:normalize(path),actual:normalize(actual),expected:normalize(expected),passed:!errors.length})
}
const contextOptions={viewport,reducedMotion:'reduce',locale:'zh-CN',hasTouch:round!==1}

// Docker 用户无需将 MySQL 映射到宿主机。仅允许测试栈内与声明库名一致的专用实例。
const container=process.env.TP_TEST_DB_CONTAINER
if(container){
 assert(/^tp_(qa|accept)_[a-z0-9_]+-mysql-1$/.test(container),'Use a dedicated local QA MySQL container')
 const project=container.slice(0,-'-mysql-1'.length)
 const label=execFileSync('docker',['inspect','--type','container','--format',
   '{{index .Config.Labels "com.docker.compose.project"}}',container],{encoding:'utf8',windowsHide:true})
 assert.equal(label.trim(),project)
 const database=execFileSync('docker',['exec',container,'printenv','MYSQL_DATABASE'],{encoding:'utf8',windowsHide:true})
 assert.equal(database.trim(),verificationDatabase())
}
function db(sql){
 const client=['--no-defaults','-h127.0.0.1',container?'-P3306':'-P13397','-uroot','-D'+verificationDatabase(),'-BN']
 const args=container?['exec','-i','--env','MYSQL_PWD',container,'mysql',...client]:client
 return execFileSync(container?'docker':'mysql.exe',args,
   {input:sql,encoding:'utf8',windowsHide:true,env:{...process.env,MYSQL_PWD:process.env.TEST_DB_PASS}}).trim()
}
async function post(path,body,token){
 const res=await fetch(apiBase+'/'+path,{method:'POST',
 headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)})
 const result=await res.json()
 assert.equal(result.code,0,path+' '+result.message)
 return result.data
}
const browser=await chromium.launch({channel:'msedge',headless:true})
let failures=0
async function run(role){
 const username='test'+randomUUID().slice(0,10).replace('-','')
 const credentials={username,password:'Run#'+randomUUID()}
 const {userId}=await post('auth/register',{...credentials,email:username+'@example.invalid'})
 assert.ok(Number.isSafeInteger(userId))
 const where=" WHERE user_id="+userId+" AND username='"+username+"'"
 const ctx=await browser.newContext(contextOptions)
 try{
  if(role!=='employee')db("UPDATE user SET role='"+role+"',department_id=2,employee_no='"+username+"'"+where)
  const login=await post('auth/login',credentials)
  assert.equal(login.role,role)
  const create=(path,data)=>post(path,data,login.token)
  const {teamId}=await create('team',{teamName:username})
  const {scheduleId}=await create('schedule',{title:username,startTime:'2027-02-01T08:00:00',endTime:'2027-02-01T10:00:00'})
  const {worklogId}=await create('worklog',{title:username,content:'样例',logDate:'2026-12-20'})
  const {kanbanId}=await create('kanban',{teamId,kanbanName:username})
  assert.ok(teamId&&scheduleId&&worklogId&&kanbanId)
  const admin={'dashboard':'','overview/company':'dashboard:company','attendance/dashboard':'attendance:view',
   'attendance/records':'attendance:view','attendance/devices':'device:view','attendance/rule':'attendance:rule',
   'attendance/approvals':'attendance:approve',kanban:'kanban:view',['kanban/'+kanbanId]:'kanban:view',
   schedule:'schedule:view',['schedule/'+scheduleId]:'schedule:view',comments:'comment:view',worklogs:'worklog:view',
   ['worklogs/'+worklogId]:'worklog:view',audit:'audit:view',users:'user:view',teams:'team:view'}
  const has=verifySession(role,login)
  for(const permission of permissions)checks.permissions.push({role,permission,enabled:has(permission),passed:true})
  const paths={'/entry':role==='employee'?'/u/home':'/entry','/u':'/u/home','/':role==='employee'?'/u/home':'/dashboard'}
  for(const name of ['attendance','home','overview/leader','profile','teams','teams/'+teamId,'schedules','schedules/'+scheduleId,'kanban','kanban/'+kanbanId,'library','worklogs','worklogs/'+worklogId]){
   paths['/u/'+name]=name.startsWith('kanban')&&!has('kanban:view')?'/u/home':'/u/'+name
  }
  for(const [name,p] of Object.entries(admin))paths['/'+name]=role==='employee'?'/u/home':has(p)?'/'+name:'/dashboard'
  if(role==='employee'){
   const guest=await browser.newPage(contextOptions)
   for(const path of [...Object.keys(paths),'/login','/missing-page']){
    await guest.goto(origin+path)
    const expected=path==='/missing-page'?path:'/login'
    await guest.waitForURL(url=>url.pathname===expected,{timeout:10000})
    await guest.locator(expected==='/login'?'.submit-btn':'h2').waitFor()
    const actual = new URL(guest.url()).pathname
    assert.equal(actual,expected)
    saveVisit('guest',path,actual,expected)
    console.log('PASS guest',path,actual)
   }
   await guest.close()
  }
  paths['/login']='/login'
  paths['/missing-page']='/missing-page'
  for(const [path,perm] of [
   ['user/list','user:view'], ['team/list','team:view'], ['attendance/rule','attendance:rule'],
   ['attendance/calendar','attendance:view'], ['makeup/mine','makeup:submit'],
   ['makeup/pending','attendance:approve'], ['kanban/'+kanbanId+'/detail','kanban:view'],
   ['comment/admin/page','comment:view'], ['sensitive-word','sensitive:manage'],
   ['worklog','worklog:view'], ['audit/options','audit:view'], ['devices','device:view'],
   ['dashboard/admin','dashboard:company'],
  ]){
   const res=await fetch(apiBase+'/'+path,{headers:{Authorization:'Bearer '+login.token}})
   assert.equal(res.status,has(perm)?200:403,role+' '+path)
   if(res.status===200)assert.equal((await res.json()).code,0,role+' '+path)
   checks.actions.push({role,action:'GET /'+normalize(path),permission:perm,status:res.status,passed:true})
   console.log('API',role,path,res.status)
  }
  await ctx.addInitScript(([login,theme])=>{
   localStorage.setItem('tp_theme_manual','1')
   localStorage.setItem('tp_theme',theme)
   localStorage.setItem('tp_token',login.token)
   localStorage.setItem('tp_user',JSON.stringify(login))
   localStorage.setItem('preferredPanel','admin')
  },[login,theme])
  const page=await ctx.newPage()
  let errors=[],requests=[]
  page.on('pageerror',err=>errors.push(err.message))
  page.on('console',msg=>{
   if(msg.type()==='error'&&msg.text().includes('vue errorHandler')) errors.push('Vue render error')
  })
  const action = async (label, expected, locator) => {
   const visible = await locator.first().isVisible()
   checks.actions.push({role,action:label,visible,expected,passed:visible===expected})
   if(visible!==expected) errors.push('unexpected visibility: '+label)
  }
  page.on('response',res=>{
   if(!res.url().includes('/api/'))return
   requests.push((async()=>{
    const body=await res.json().catch(()=>null)
    if(res.status()>=400||body?.code)errors.push(new URL(res.url()).pathname+' '+res.status()+' '+body?.message)
   })())
  })
  for(const [path,expected] of Object.entries(paths)){
   errors=[];requests=[]
   await page.goto(origin+path,{waitUntil:'networkidle',timeout:30000})
   // Vite can become network-idle before Vue Router resolves a lazy route.
   // Wait for the guarded destination on the original navigation, without a retry.
   if(path!==expected){
    await page.waitForURL(url=>url.pathname===expected,{timeout:10000})
     .catch(()=>errors.push('guard did not reach '+expected+' within 10s'))
    await page.waitForLoadState('networkidle')
   }
   await page.waitForFunction(()=>Boolean(document.querySelector('#app')?.innerText.trim()),null,{timeout:10000})
    .catch(()=>errors.push('app did not render within 10s'))
   if(path===expected){
    const controls={
      '/teams':['新增团队','team:manage'], '/users':['新增用户','user:manage'],
      '/attendance/devices':['注册设备','device:manage'], '/attendance/rule':['保存规则','attendance:rule'],
      '/kanban':['新增看板','kanban:manage'], '/u/attendance':['申请补卡','makeup:submit'],
    }
    if(controls[path]){
     const [name,perm]=controls[path]
     await action(name,has(perm),page.getByRole('button',{name,exact:true}))
    }
    if(path==='/comments')await action('敏感词管理',has('sensitive:manage'),page.getByRole('tab',{name:'敏感词管理'}))
    if(path==='/u/profile'){
     await page.locator('.user-role').waitFor()
     if((await page.locator('.user-role').innerText()).trim()!==login.roleName)errors.push('profile role')
    }
    if(path==='/u/kanban')await action('创建看板',role!=='auditor',page.getByRole('button',{name:'创建看板',exact:true}))
    if(path==='/schedule'||path==='/worklogs'){
     await page.getByText('列表',{exact:true}).first().click()
     await page.waitForLoadState('networkidle')
     const label=path==='/schedule'?'新增日程':'新增日志'
     await action(label,path==='/schedule'?has('schedule:manage'):role!=='auditor',page.getByRole('button',{name:label,exact:true}))
    }
    if(path==='/u/attendance'){
     const btn=page.getByRole('button',{name:'申请补卡'})
     if(has('makeup:submit')&&await btn.isDisabled({timeout:3000})!==!login.employeeNo)errors.push('employee number gate')
     await page.getByRole('button',{name:'刷新',exact:true}).click({timeout:3000})
    }
    if(path==='/attendance/records'){
     if(Boolean(await page.locator('[title="在这一天补卡"]').count())!==has('attendance:manage'))errors.push('manual punch')
     await page.getByText('列表',{exact:true}).first().click({timeout:3000})
    }
    if(path==='/attendance/approvals')await page.getByRole('tab',{name:'已处理'}).click({timeout:3000})
    if(path==='/dashboard'||path==='/u/home'){
     if(viewport.width<=980){
      await page.getByRole('button',{name:'打开导航'}).click()
      await page.locator('.el-menu-item').first().waitFor()
     }
     const items=(await page.locator('.el-menu-item').allTextContents()).map(s=>s.trim())
     const names='仪表盘 公司概览 考勤看板 打卡记录 打卡设备 考勤规则 补卡审批 看板管理 日程管理 评论管理 日志管理 审计日志 用户管理 团队管理'.split(' ')
     const wanted=path==='/dashboard'?Object.keys(admin).filter(k=>!(/\d/.test(k))).map((k,i)=>has(admin[k])?names[i]:null).filter(Boolean):
      '首页 我的概览 我的日程 我的看板 文件空间 我的日志 我的考勤 我的团队 个人信息'.split(' ').filter(k=>k!=='我的看板'||has('kanban:view'))
     if(items.sort().join()!==wanted.sort().join())errors.push('menu '+items.join()+' expected '+wanted.join())
     if(viewport.width<=980)await page.getByRole('button',{name:'关闭导航'}).click()
    }
    if(['/u/attendance','/attendance/records','/attendance/approvals'].includes(path))await page.waitForLoadState('networkidle')
   }
   await Promise.all(requests)
   const actual=new URL(page.url()).pathname
   if(actual!==expected)errors.push('expected '+expected+' got '+actual)
   const text=(await page.locator('#app').innerText()).trim()
   if(!text)errors.push('blank')
   if(text.includes('页面出现异常'))errors.push('unhandled error')
   const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth)
   if(overflow>2)errors.push('horizontal overflow '+overflow)
   errors.push(...await page.locator('.el-message--error,.el-notification--error,.el-alert--error:visible,.net-banner:visible').allTextContents())
   if(path==='/u/attendance'&&await page.getByText('申请补卡',{exact:true}).isVisible()!==has('makeup:submit'))errors.push('makeup button')
   saveVisit(role,path,actual,expected,errors)
   if(errors.length)failures++
   console.log(errors.length?'FAIL':'PASS',role,path,actual,...errors)
  }
 }finally{
  db("UPDATE user SET status='inactive',role='employee',deleted=1"+where)
  for(const [table,col] of [['kanban','kanban_name'],['schedule','title'],['worklog','title'],['team','team_name']]){
   db("UPDATE "+table+" SET deleted=1 WHERE creator_id="+userId+" AND "+col+"='"+username+"'")
  }
  await ctx.close()
 }
}
try{
 assert.deepEqual(db('SELECT role_key FROM role ORDER BY role_key').split(/\s+/),[...roles].sort())
 for(let i=0;i<roles.length;i+=3){
  const results=await Promise.allSettled(roles.slice(i,i+3).map(run))
  for(const result of results)if(result.status==='rejected'){failures++;console.error(result.reason)}
 }
 for (const role of ['guest',...roles]) {
  const visits=checks.visits.filter(v=>v.role===role)
  assert.deepEqual(visits.map(v=>v.path).sort(),pages.map(p=>p.path).sort(),'Unverified route for '+role)
 }
 assert.equal(checks.permissions.length,roles.length*permissions.length)
}finally{
 await browser.close()
 if(process.env.TP_EVIDENCE)writeFileSync(join(process.env.TP_EVIDENCE,'permissions.json'),JSON.stringify(checks,null,2))
}
console.log('Failures:',failures)
process.exitCode=failures?1:0
