import assert from 'node:assert/strict'
import { readFileSync,writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fixture, origin, apiBase, round, dims, btn } from './flow-fixture.mjs'

// Complete a real save behind an open document. The same version must still
// download, but a different path, version or identity invalidates the preview.
const {browser,newPage,admin,make,out}=await fixture('preview-refresh')
const actor=await make(1)
const {session,api,userId}=actor
const base='library/p'+userId
const page=await newPage(session)
const result={round,dims,cases:[],errors:[],clean:false}
page.on('pageerror',()=>result.errors.push('script'))
page.on('response',r=>{if(r.url().includes('/api/')&&r.status()>=400)result.errors.push(r.status())})
const upload=async(name,body,replace)=>{
 const data=new FormData()
 data.append('file',new Blob([body]),name)
 const response=await fetch(apiBase+'/'+base+'/upload'+(replace?'?replace='+replace:''),{
  method:'POST',redirect:'error',signal:AbortSignal.timeout(30000),headers:{Authorization:'Bearer '+session.token},body:data
 })
 assert.equal(response.status,200)
 return (await response.json()).data
}
const next=()=>{let unlock;const waited=new Promise(resolve=>{unlock=resolve});return {unlock,waited}}
try{
 for(const [i,kind] of ['unchanged','renamed','revision','moved','removed','same-name'].entries()){
  const content='临时样本文档第'+(i+1)+'份，预览和下载应一致。'
  const name='资料核对'+i+'.txt'
  const id=await upload(name,content)
  await page.goto(origin+'/u/library',{waitUntil:'networkidle'})
  const tile=page.locator('.paper button.file').filter({hasText:name})
  await tile.waitFor()
  const received=next(),proceed=next()
  const save=apiBase+'/'+base+'/folder'
  await page.route(save+'*',async route=>{
   try{
    const response=await route.fetch()
    assert.equal(response.status(),200)
    received.unlock(true)
    await proceed.waited
    await route.fulfill({response})
   }catch{received.unlock(false);await route.abort().catch(()=>{})}
  },{times:1})
  try{
   await btn(page,'打开 AI 助手').click()
   const panel=page.locator('.assistant')
   await panel.getByRole('textbox').waitFor()
   await panel.locator('[role=status]').waitFor({state:'hidden'})
   await panel.getByRole('textbox').fill('新建文件夹 复测'+i)
   await btn(panel,'发送消息').click()
   await btn(panel,'确认创建文件夹').click()
   const ready=await Promise.race([received.waited,new Promise(resolve=>setTimeout(()=>resolve(false),10000).unref())])
   assert.equal(ready,true)
   await btn(panel,'收起助手').click()
   await tile.click()
   const dialog=page.locator('.el-dialog:visible').filter({hasText:content}).first()
   await dialog.waitFor()
   if(kind==='renamed')await api(base+'/'+id,{name:'二次改名.txt'},'PUT')
   if(kind==='revision')await upload(name,'新版本已替换',id)
   if(kind==='moved'){
    const parent=await api(base+'/folder?name=relocated',{})
    await api(base+'/'+id,{parent},'PUT')
   }
   if(kind==='removed'||kind==='same-name')await api(base+'/'+id,null,'DELETE')
   if(kind==='same-name')assert.notEqual(await upload(name,'同名但不是原文件'),id)
   const refresh=page.waitForResponse(r=>r.url()===apiBase+'/'+base&&r.request().method()==='GET')
   proceed.unlock()
   await refresh
   await page.waitForLoadState('networkidle')
   await page.waitForTimeout(400)
   const shown=await dialog.isVisible()
   const text=await page.locator('body').innerText()
   let downloaded=false
   if(kind==='unchanged'&&shown){
    const download=page.waitForEvent('download',{timeout:3500}).catch(()=>null)
    await btn(dialog,'下载原件').click()
    const file=await download
    downloaded=!!file&&file.suggestedFilename()===name&&readFileSync(await file.path(),'utf8')===content
   }
   const alerted=/重新(打开|预览|核对|选择)|已(有变化|变更|更新|删除|变化)|文件[^\n]{0,18}变化/.test(text)
   const ok=kind==='unchanged'?shown&&downloaded:!shown&&alerted
   result.cases.push({kind,shown,downloaded,alerted,ok})
   console.log(ok?'PASS':'FAIL',kind,shown,downloaded,alerted)
   if(kind==='unchanged'||kind==='revision')await page.screenshot({path:join(out,kind+'.png')})
  }finally{proceed.unlock()}
 }
}finally{
 await browser.close()
 for(const f of (await api(base)).sort((a,b)=>Number(a.kind==='folder')-Number(b.kind==='folder')))await api(base+'/'+f.id,null,'DELETE')
 for(const f of await api(base+'/trash'))await api(base+'/trash/'+f.id,null,'DELETE')
 await admin('user/'+userId,null,'DELETE')
 result.clean=(await admin('user/list?keyword='+actor.username)).total===0
 writeFileSync(join(out,'preview.json'),JSON.stringify(result,null,2))
}
assert(result.clean&&!result.errors.length&&result.cases.length===6&&result.cases.every(r=>r.ok))
