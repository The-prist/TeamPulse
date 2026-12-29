import { origin as base } from './local-target.mjs'
// Disposable verification installation only. A fresh account is created and retired per pass.
import {chromium} from 'playwright'
import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
const ctx=await chromium.launchPersistentContext('',{channel:'msedge',headless:true,reducedMotion:'reduce'})
const api=base+'/api/v1'
const button=(p,name)=>p.getByRole('button',{name,exact:true})
try{
  const user=(await (await ctx.request.post(api+'/auth/login',{data:{
    username:process.env.ADMIN_USER,password:process.env.ADMIN_PASS
  }})).json()).data
  assert.equal(user?.role,'sysadmin')
  const headers={Authorization:'Bearer '+user.token}
  await ctx.addInitScript(u=>{
    localStorage.setItem('tp_token',u.token)
    localStorage.setItem('tp_user',JSON.stringify(u))
    localStorage.setItem('preferredPanel','admin')
  },user)
  for(const width of [1366,390,320]){
    const p=await ctx.newPage()
    const username='uxform'+randomUUID().slice(0,8)
    const errors=[]
    p.setDefaultTimeout(10000)
    p.on('pageerror',e=>errors.push(e.message))
    let createdId,posts=0
    p.on('response',async r=>{
      if(r.url()===api+'/user'&&r.request().method()==='POST'){
        posts++
        createdId=(await r.json()).data?.userId
      }
    })
    try{
      await p.setViewportSize({width,height:815})
      await p.goto(base+'/users',{waitUntil:'networkidle'})
      await button(p,'新增用户').click()
      const drawer=p.locator('.el-drawer:visible')
      const input=name=>drawer.locator('.el-form-item').filter({has: p.locator('.el-form-item__label',{hasText:name})}).locator('input').first()
      await button(drawer,'保存').click()
      await drawer.getByText('请输入有效的邮箱地址').waitFor()
      assert.equal(posts,0)
      await input('用户名').fill(username)
      await input('密码').fill('Temporary!'+randomUUID())
      await input('邮箱').fill(username+'@example.invalid')
      await input('工号').fill(username)
      await drawer.locator('.el-select').first().click()
      await p.locator('.el-select-dropdown__item:visible').first().click()
      if(width!==1366){
        await p.route(/\/api\/v1\/user\/\d+$/,async route=>{
          if(route.request().method()==='PUT')await route.fulfill({status:503,json:{code:503,message:'模拟部门暂不可用'}})
          else await route.continue()
        },{times:2})
      }
      await button(drawer,'保存').click()
      if(width!==1366){
        const feedback=drawer.getByRole('alert').filter({hasText:'账号已创建，部门未保存'})
        await feedback.waitFor()
        for(let retry=0;retry<2;retry++){
          assert.equal(posts,1)
          assert.equal(await p.locator('.net-banner:visible').count(),0)
          assert.equal(await input('工号').inputValue(),username)
          assert.equal(await drawer.locator('input[type=password]').count(),0)
          assert.ok(await drawer.locator('.el-select').first().innerText())
          const response=p.waitForResponse(r=>r.request().method()==='PUT'&&r.url()===api+'/user/'+createdId)
          await button(drawer,'保存').click({timeout:3500})
          assert.equal((await response).status(),retry===0?503:200)
        }
      }
      await drawer.waitFor({state:'hidden'})
      assert.equal(posts,1)
      assert(Number.isSafeInteger(createdId))
      const detail=async()=> (await (await ctx.request.get(api+'/user/'+createdId,{headers})).json()).data
      const saved=await detail()
      assert.equal(saved.username,username)
      assert(saved.departmentId)
      assert.equal(saved.employeeNo,username)
      await p.getByPlaceholder('搜索用户名/邮箱/昵称').fill(username)
      await button(p,'搜索').click()
      const row=p.locator('.el-table__row').filter({hasText:username})
      await button(row,'编辑').click()
      assert.equal(await input('工号').inputValue(),username)
      assert.equal(await drawer.locator('input[type=password]').count(),0)
      await input('工号').fill(username+'E')
      await button(drawer,'保存').click()
      await drawer.waitFor({state:'hidden'})
      assert.equal((await detail()).employeeNo,username+'E')
      await p.goto(base+'/teams',{waitUntil:'networkidle'})
      await button(p,'编辑').first().click()
      await p.getByRole('tab',{name:'成员管理'}).click()
      await button(p,'添加成员').click()
      const prompt=p.locator('.el-dialog:visible')
      await prompt.locator('.el-select').first().click()
      await p.locator('.el-select-dropdown__item:visible').filter({hasText:username}).first().waitFor()
      assert.deepEqual(errors,[])
      console.log('PASS',width,'required fields, department, employee number, edit and team member lookup',width!==1366?'including retry after interrupted department update':'')
    }finally{
      await p.close()
      if(Number.isSafeInteger(createdId)){
        const verify=(await (await ctx.request.get(api+'/user/'+createdId,{headers})).json()).data
        assert.equal(verify.username,username)
        const removed=await ctx.request.delete(api+'/user/'+createdId,{headers})
        assert.equal((await removed.json()).code,0)
      }
    }
  }
}finally{await ctx.close()}
