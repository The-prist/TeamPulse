// The five extra end-to-end cases run in separate processes. Use disposable
// accounts, never save session data, and keep evidence grouped by scenario.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { origin, apiBase, verificationDatabase } from './local-target.mjs'

export { origin, apiBase }
export const btn = (scope, name) => scope.getByRole('button', {name, exact:true}).first()
export const round = Number(process.env.ROUND || 1)
export const dims = [{width:1280,height:800}, {width:390,height:844}, {width:320,height:568}][round-1]
assert.ok(dims, 'ROUND must be 1, 2 or 3')

export const client = token => async (path, body, method = body ? 'POST' : 'GET', status = 200) => {
  const res = await fetch(apiBase+'/'+path, {
    method, redirect:'error', signal:AbortSignal.timeout(30000),
    headers:{'Content-Type':'application/json', Origin:origin, ...(token ? {Authorization:'Bearer '+token} : {})},
    body:body ? JSON.stringify(body) : null
  })
  const value = await res.json()
  assert.equal(res.status,status,method+' '+path.split('?')[0]+' HTTP '+res.status)
  if (status===200) assert.equal(value.code,0)
  else assert.notEqual(value.code,0)
  return value.data
}
export const login = (username,password) => client()('auth/login',{username,password})

export async function fixture(name,{withBrowser=true}={}) {
  const env = process.env
  assert.ok(verificationDatabase() && env.TP_EVIDENCE, 'Run with verify-build.mjs on disposable QA data')
  assert.match(name,/^[a-z-]+$/)
  const out = join(env.TP_EVIDENCE,name)
  mkdirSync(out)
  const tag = 'thr'+randomUUID().slice(0,8)
  const adminLogin = await login(env.ADMIN_USER,env.ADMIN_PASS)
  const managerLogin = await login(env.MANAGER_USER,env.MANAGER_PASS)
  assert.equal(adminLogin.role,'sysadmin')
  assert.equal(managerLogin.role,'manager')
  const admin = client(adminLogin.token), manager = client(managerLogin.token)
  const managerDepartment = (await manager('auth/me')).departmentId
  const departments = await admin('department/options')
  const otherDepartment = departments.find(d=>d.departmentId!==managerDepartment)?.departmentId
  assert.ok(managerDepartment && otherDepartment, 'Two departments required for collaboration tests')

  async function make(i,departmentId=managerDepartment,nickname='专项核验'+i) {
    const username=tag+i, password='Test!9'+randomUUID(), employeeNo=username.toUpperCase()
    const {userId} = await admin('user',{username,employeeNo,password,email:username+'@example.invalid',nickname})
    assert.ok(Number.isSafeInteger(userId))
    await admin('user/'+userId,{departmentId,nickname},'PUT')
    const session=await login(username,password)
    assert.equal(session.userId,userId)
    return {session,api:client(session.token),userId,employeeNo,username}
  }
  const browser = withBrowser ? await chromium.launch({channel:'msedge',headless:true}) : null
  async function newPage(user,theme=round===2?'dark':'light') {
    const page = await browser.newPage({viewport:dims,hasTouch:round!==1,reducedMotion:'reduce',locale:'zh-CN'})
    page.setDefaultTimeout(12000)
    await page.addInitScript(([u,t])=>{
      localStorage.setItem('tp_user',JSON.stringify(u))
      localStorage.setItem('tp_token',u.token)
      localStorage.setItem('preferredPanel','admin')
      localStorage.setItem('tp_theme_manual','1')
      localStorage.setItem('tp_theme',t)
    },[user,theme])
    return page
  }
  return {out,tag,adminLogin,admin,managerLogin,manager,managerDepartment,departments,otherDepartment,make,browser,newPage}
}
