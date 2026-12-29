import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fixture, origin, apiBase, round, dims, btn } from './flow-fixture.mjs'

// Navigation failures must not expose stale data. Check the target before and during a save.
const {browser,newPage,admin,make,out} = await fixture('folder-destination')
const actor=await make(1)
const {session,api,userId}=actor
const base='library/p'+userId
const url=origin+'/u/library'
const folder=(name,parent='')=>api(base+'/folder?name='+encodeURIComponent(name)+'&parent='+parent,{})
const result={round,dims,checks:[],errors:[],clean:false}
const check=(label,passed,facts={})=>{result.checks.push({label,passed:!!passed,...facts});console.log(passed?'PASS':'FAIL',label,JSON.stringify(facts))}
async function purge(api,base){
 let active=await api(base)
 while(active.length){
  const parents=new Set(active.map(f=>f.parent))
  const leaves=active.filter(f=>!parents.has(f.id))
  assert(leaves.length)
  for(const f of leaves)await api(base+'/'+f.id,null,'DELETE')
  active=await api(base)
 }
 for(const f of await api(base+'/trash'))await api(base+'/trash/'+f.id,null,'DELETE')
}
let teamSave=''
const page=await newPage(session)
const writes=[]
let simulate=false
page.on('pageerror',()=>result.errors.push('script'))
page.on('request',req=>{
 if(req.url().startsWith(apiBase+'/'+base+'/folder')&&req.method()==='POST')writes.push(req.method())
})
page.on('response',r=>{if(r.url().includes('/api/')&&r.status()>=400&&!(simulate&&r.status()===503)&&!(teamSave&&r.url().startsWith(teamSave)&&r.status()===409))result.errors.push(r.status())})
const go=async suffix=>{await page.goto(url+suffix,{waitUntil:'networkidle'});await page.locator('.paper').waitFor()}
const file='核对说明.txt'
const alive=page.locator('.paper button.file').filter({hasText:file})
try{
 const body=new FormData()
 body.append('file',new Blob(['核对文件说明，供核对目录变化使用。']),file)
 const response=await fetch(apiBase+'/'+base+'/upload',{method:'POST',redirect:'error',signal:AbortSignal.timeout(30000),headers:{Authorization:'Bearer '+session.token},body})
 assert.equal((await response.json()).code,0)
 const legacy=await api(base+'/folder?name=legacy-body',undefined,'POST')
 const missing=await folder('已移除项目')
 const oldForms=await api(base)
 check('legacy-body',oldForms.some(x=>x.id===legacy)&&oldForms.some(x=>x.id===missing))
 await api(base+'/'+legacy,null,'DELETE')
 await api(base+'/'+missing,null,'DELETE')
 const badState=async name=>{
  await btn(page,'重新加载文件列表').waitFor()
  const more=await page.locator('.paper .el-table__body-wrapper').getByRole('button',{name:'更多操作'}).count()
  const rows=await page.locator('.paper button.file').count()
  const disabled=await btn(page,'上传文件').isDisabled()
  check(name,!more&&!rows&&disabled,{rows,more,disabled})
  await page.screenshot({path:join(out,name+'.png')})
 }
 for(const param of ['folder','preview']){
  await go('?'+param+'='+missing)
  await badState(param)
  await btn(page,'返回个人空间').click()
  await alive.waitFor()
  check(param+'-return',await btn(page,'上传文件').isEnabled())
 }
 await go('')
 await alive.waitFor()
 const route=apiBase+'/'+base
 await page.route(route,async r=>{if(simulate)await r.fulfill({status:503,json:{code:503,message:'测试中断'}});else await r.continue()})
 await page.locator('.el-table__body-wrapper .el-checkbox').first().click()
 simulate=true
 await btn(page,'刷新列表').click()
 await btn(page,'刷新并清除勾选').click()
 await badState('refresh')
 simulate=false
 await btn(page,'重新加载文件列表').click()
 await btn(page,'重新加载文件列表').waitFor({state:'hidden'})
 await page.waitForLoadState('networkidle')
 await alive.waitFor()
 check('retry',await btn(page,'上传文件').isEnabled()&&await page.locator('.el-table__body-wrapper .el-checkbox.is-checked').count()===0)
 await page.unroute(route)
 for(const [i,kind] of ['rename','move','ancestor','delete','unchanged'].entries()){
  const name='归档目标'+i
  const root=await folder('项目范围'+i)
  const parent=await folder('下级材料'+i,root)
  const leaf=await folder('存放位置'+i,parent)
  const destination=await folder('另一个目录'+i)
  await go('?folder='+leaf)
  await btn(page,'打开 AI 助手').click()
  const panel=page.locator('.assistant')
  await panel.getByRole('textbox').waitFor()
  await panel.locator('[role=status]').waitFor({state:'hidden'})
  await panel.getByRole('textbox').fill('新建文件夹 '+name)
  await btn(panel,'发送消息').click()
  await btn(panel,'确认创建文件夹').waitFor()
  const text=await panel.locator('.confirm .body').innerText()
  const chain=['项目范围'+i,'下级材料'+i,'存放位置'+i].map(segment=>text.indexOf(segment))
  check(kind+'-path',chain[0]>=0&&chain[1]>chain[0]&&chain[2]>chain[1])
  const before=writes.length
  if(kind==='rename')await api(base+'/'+leaf,{name:'已改名'},'PUT')
  if(kind==='move')await api(base+'/'+leaf,{parent:destination},'PUT')
  if(kind==='ancestor')await api(base+'/'+root,{name:'上级变化'},'PUT')
  if(kind==='delete')await api(base+'/'+leaf,null,'DELETE')
  await btn(panel,'确认创建文件夹').click()
  await panel.locator('.confirm').waitFor({state:'hidden'})
  await panel.locator('[role=status]').waitFor({state:'hidden'})
  await page.waitForLoadState('networkidle')
  const sent=writes.length-before
  const matched=(await api(base)).filter(f=>f.name===name)
  const report=await panel.innerText()
  check(kind+'-apply',kind==='unchanged'?sent===1&&matched.length===1&&matched[0].parent===leaf:
    !sent&&!matched.length&&/已改变|变化|更新|重新|核对|变更|已被/.test(report),{sent,created:matched.length})
  if(i===0||kind==='unchanged')await page.screenshot({path:join(out,'after-'+kind+'.png')})
 }
 // The second user renames an ancestor only after the browser has issued
 // the POST, i.e. after the client-side list check. The real server must
 // still reject the stale proposal inside its own transaction.
 const peer=await make(2)
 let teamId
 try{
  ;({teamId}=await peer.api('team',{teamName:'目录并发复核'+actor.username}))
  await peer.api('team/'+teamId+'/members',{teamId,userId,teamRole:'member'})
  const scope='library/t'+teamId
  const create=(name,parent='')=>peer.api(scope+'/folder?name='+encodeURIComponent(name)+'&parent='+parent,{})
  const root=await create('协作原目录')
  const target=await create('待复核',root)
  const proposal='确认后新增'
  const save=apiBase+'/'+scope+'/folder'
  teamSave=save
  let changes=0
  const pause=async route=>{
   try{
    assert.equal(route.request().method(),'POST')
    assert(!new URL(route.request().url()).searchParams.has('expectedPath'))
    assert.deepEqual(route.request().postDataJSON().expectedPath,
      [{id:root,name:'协作原目录'},{id:target,name:'待复核'}])
    await peer.api(scope+'/'+root,{name:'已变更的上级'},'PUT')
    changes++
    await route.continue()
   }catch(e){result.errors.push('setup');await route.abort()}
  }
  await page.route(save+'*',pause,{times:1})
  await go('?team='+teamId+'&folder='+target)
  await btn(page,'打开 AI 助手').click()
  const panel=page.locator('.assistant')
  await panel.getByRole('textbox').waitFor()
  await panel.locator('[role=status]').waitFor({state:'hidden'})
  await panel.getByRole('textbox').fill('新建文件夹 '+proposal)
  await btn(panel,'发送消息').click()
  await btn(panel,'确认创建文件夹').waitFor()
  const onSave=page.waitForResponse(r=>r.url().startsWith(save)&&r.request().method()==='POST')
  await btn(panel,'确认创建文件夹').click()
  const response=await onSave
  await panel.locator('[role=status]').waitFor({state:'hidden'})
  const rows=await peer.api(scope)
  const count=rows.filter(f=>f.name===proposal).length
  const feedback=await panel.locator('article.error').count()
  const status=response.status()
  check('concurrent-change',changes===1&&status===409&&!count&&feedback>0,{changes,status,created:count,feedback})
  await page.screenshot({path:join(out,'server-conflict.png')})
  const reload=btn(panel.locator('article.error').last(),'刷新当前文件列表')
  await reload.click()
  await panel.locator('[role=status]').waitFor({state:'hidden'})
  await page.waitForLoadState('networkidle')
  const after=await peer.api(scope)
  check('refresh-no-repeat',!after.some(f=>f.name===proposal))
  await panel.getByRole('textbox').fill('新建文件夹 '+proposal)
  await btn(panel,'发送消息').click()
  await btn(panel,'确认创建文件夹').waitFor()
  const newPreview=await panel.locator('.confirm .body').innerText()
  assert.ok(newPreview.includes('已变更的上级')&&!newPreview.includes('协作原目录'))
  const retry=page.waitForResponse(r=>r.url().startsWith(save)&&r.request().method()==='POST')
  await btn(panel,'确认创建文件夹').click()
  assert.equal((await retry).status(),200)
  await panel.locator('[role=status]').waitFor({state:'hidden'})
  const saved=(await peer.api(scope)).filter(f=>f.name===proposal)
  check('confirm-new-place',saved.length===1&&saved[0].parent===target)
  await purge(peer.api,scope)
 }finally{
  if(teamId)await peer.api('team/'+teamId,null,'DELETE')
  await admin('user/'+peer.userId,null,'DELETE')
 }
}finally{
 await browser.close()
 await purge(api,base)
 await admin('user/'+userId,null,'DELETE')
 result.clean=(await admin('user/list?keyword='+actor.username)).total===0
 writeFileSync(join(out,'file-scope.json'),JSON.stringify(result,null,2))
}
assert.equal(result.checks.length,20)
assert(!result.errors.length&&result.clean&&result.checks.every(x=>x.passed))
