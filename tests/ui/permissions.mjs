// Disposable local verification database only. Never point this at a shared installation.
import {chromium} from 'playwright'
import {execFileSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'

const origin='http://127.0.0.1:18993'
const roles=['employee','hr','leader','manager','auditor','sysadmin']
const db=sql=>execFileSync('mysql.exe',['--no-defaults','-h127.0.0.1','-P13397','-uroot','-Dtp_verify','-BN'],
 {input:sql,encoding:'utf8',env:{...process.env,MYSQL_PWD:process.env.TEST_DB_PASS}}).trim()
async function post(path,body,token){
 const res=await fetch('http://127.0.0.1:18991/api/v1/'+path,{method:'POST',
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
 const ctx=await browser.newContext()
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
  const has=p=>!p||login.permissions.includes(p)
  const paths={'/entry':role==='employee'?'/u/home':'/entry','/u':'/u/home','/':role==='employee'?'/u/home':'/dashboard'}
  for(const name of ['attendance','home','overview/leader','profile','teams','teams/'+teamId,'schedules','schedules/'+scheduleId,'kanban','kanban/'+kanbanId,'library','worklogs','worklogs/'+worklogId]){
   paths['/u/'+name]=name.startsWith('kanban')&&!has('kanban:view')?'/u/home':'/u/'+name
  }
  for(const [name,p] of Object.entries(admin))paths['/'+name]=role==='employee'?'/u/home':has(p)?'/'+name:'/dashboard'
  if(role==='employee'){
   const guest=await browser.newPage()
   for(const path of [...Object.keys(paths),'/login','/missing-page']){
    await guest.goto(origin+path)
    const expected=path==='/missing-page'?path:'/login'
    await guest.waitForURL(url=>url.pathname===expected,{timeout:10000})
    await guest.locator(expected==='/login'?'.submit-btn':'h2').waitFor()
    console.log('PASS guest',path,expected)
   }
   await guest.close()
  }
  for(const [path,perm] of [['user/list','user:view'],['attendance/rule','attendance:rule'],['makeup/mine','makeup:submit'],['kanban/'+kanbanId+'/detail','kanban:view']]){
   const res=await fetch('http://127.0.0.1:18991/api/v1/'+path,{headers:{Authorization:'Bearer '+login.token}})
   assert.equal(res.status,has(perm)?200:403,role+' '+path)
   console.log('API',role,path,res.status)
  }
  await ctx.addInitScript(login=>{
   localStorage.setItem('tp_token',login.token)
   localStorage.setItem('tp_user',JSON.stringify(login))
   localStorage.setItem('preferredPanel','admin')
  },login)
  const page=await ctx.newPage()
  let errors=[],requests=[]
  page.on('pageerror',err=>errors.push(err.message))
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
     const items=(await page.locator('.el-menu-item').allTextContents()).map(s=>s.trim())
     const names='仪表盘 公司概览 考勤看板 打卡记录 打卡设备 考勤规则 补卡审批 看板管理 日程管理 评论管理 日志管理 审计日志 用户管理 团队管理'.split(' ')
     const wanted=path==='/dashboard'?Object.keys(admin).filter(k=>!(/\d/.test(k))).map((k,i)=>has(admin[k])?names[i]:null).filter(Boolean):
      '首页 我的概览 我的日程 我的看板 文件空间 我的日志 我的考勤 我的团队 个人信息'.split(' ').filter(k=>k!=='我的看板'||has('kanban:view'))
     if(items.sort().join()!==wanted.sort().join())errors.push('menu '+items.join()+' expected '+wanted.join())
    }
    if(['/u/attendance','/attendance/records','/attendance/approvals'].includes(path))await page.waitForLoadState('networkidle')
   }
   await Promise.all(requests)
   const actual=new URL(page.url()).pathname
   if(actual!==expected)errors.push('expected '+expected+' got '+actual)
   if(!(await page.locator('#app').innerText()).trim())errors.push('blank')
   errors.push(...await page.locator('.el-message--error,.el-notification--error,.el-alert--error:visible').allTextContents())
   if(path==='/u/attendance'&&await page.getByText('申请补卡',{exact:true}).isVisible()!==has('makeup:submit'))errors.push('makeup button')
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
 const results=await Promise.allSettled(roles.map(run))
 for(const result of results)if(result.status==='rejected'){failures++;console.error(result.reason)}
}finally{await browser.close()}
console.log('Failures:',failures)
process.exitCode=failures?1:0
