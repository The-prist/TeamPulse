import { origin } from './local-target.mjs'
import { chromium } from 'playwright'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import assert from 'node:assert/strict'

const api=origin+'/api/v1/'
const browser=await chromium.launch({channel:'msedge',headless:true})
const tag=randomUUID().slice(0,8)
const username='scantest'+tag,password='Verify!'+randomUUID()
async function request(url,body,token,status=200){
 const form=body instanceof FormData
 const res=await fetch(api+url,{method:body?'POST':'GET',headers:{...(form?{}:{'Content-Type':'application/json'}),...(token?{Authorization:'Bearer '+token}:{})},body:body?(form?body:JSON.stringify(body)):undefined})
 assert.equal(res.status,status,url)
 return (await res.json()).data
}
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'tp-'+tag))
const root=path.join(tmp,'三层资料')
try{
 await request('auth/register',{username,password,email:username+'@example.invalid'})
 const u=await request('auth/login',{username,password})
 console.log('fixture',u.userId)
 const base='library/p'+u.userId
 const call=(url,body,status)=>request(base+url,body,u.token,status)
 const dir=path.join(root,'验收','附件')
 fs.mkdirSync(dir,{recursive:true})
 if(process.env.SCAN_DIR){
  for(const ext of ['png','jpg','pdf']){
   const name='scan.'+ext
   fs.copyFileSync(path.join(process.env.SCAN_DIR,name),path.join(dir,name))
  }
 }else{
  // Build actual image-only inputs, including the PDF. No previous Maven target required.
  const fixture=await browser.newPage({viewport:{width:1280,height:480}})
  await fixture.setContent('<body style="margin:0;padding:60px;font:54px/2 Microsoft YaHei, sans-serif">人工智能与知识图谱<br>人工智能辅助的在线文件管理系统<br>文件分类和知识图谱构建</body>')
  const raster=await fixture.screenshot({path:path.join(dir,'scan.png')})
  await fixture.screenshot({path:path.join(dir,'scan.jpg'),quality:94})
  await fixture.setContent('<body style="margin:0"><img style="display:block;width:100%" src="data:image/png;base64,'+raster.toString('base64')+'"></body>')
  await fixture.pdf({path:path.join(dir,'scan.pdf'),width:'1280px',height:'480px'})
  await fixture.close()
 }
 const phrase='账户口令遗忘后可通过邮箱重新设置。'
 const meeting='会议纪要。周一研发周会参会人员是李明、王欣。会议议程为交付验收。'
 const code='青岚项目验收编号为 QAF607。'
 fs.writeFileSync(path.join(dir,'guide.txt'),phrase)
 fs.writeFileSync(path.join(dir,'mixed.txt'),meeting+phrase+code)
 fs.writeFileSync(path.join(dir,'lines.txt'),[meeting,phrase,code].join('\n'))
 fs.writeFileSync(path.join(dir,'manual.txt'),'墨池项目需要编写培训课程，内部追踪码为 QAF881。')
 fs.writeFileSync(path.join(dir,'weather.txt'),'明天的天气很好。')
 const page=await browser.newPage({viewport:{width:1440,height:960}})
 page.setDefaultTimeout(20000)
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 page.on('response',r=>{if(r.url().includes('/api/')&&r.status()>=400)errors.push(r.status()+' '+r.url())})
 await page.addInitScript(u=>{localStorage.setItem('tp_token',u.token);localStorage.setItem('tp_user',JSON.stringify(u));localStorage.setItem('preferredPanel','user')},u)
 await page.goto(origin+'/u/library',{waitUntil:'networkidle'})
 await page.locator('[webkitdirectory]').setInputFiles(root)
 await page.getByText('三层资料',{exact:true}).first().waitFor()
 const items=await call('')
 const ids=items.filter(f=>f.kind!=='folder').map(f=>f.id)
 assert.equal(ids.length,8)
 const scans=await call('/search?q=知识图谱')
 assert.equal(scans.length,3)
 assert(scans.every(r=>r.locator.includes('OCR')))
 const passages=await call('/passages',scans.map(x=>x.id))
 assert(passages.every(p=>p.entities.includes('人工智能')))
 const q='如何找回登录密码'
 const byName=name=>items.find(f=>f.name===name).id
 const related=await call('/semantic',{q,ids:[byName('guide.txt'),byName('weather.txt'),...scans.map(s=>s.id)]})
 assert.equal(related[0].id,byName('guide.txt'))
 const hits=['guide.txt','mixed.txt','lines.txt'].map(byName)
 for(const probe of [q,phrase.slice(0,-1)]){
  const result=await call('/semantic',{q:probe,ids})
  assert.deepEqual(result.map(r=>r.id).sort(),[...hits].sort())
  assert(result.every(r=>r.excerpt.includes(phrase)))
 }
 const summary=await call('/generate',{mode:'summary',ids:[byName('lines.txt')],useModel:false})
 assert(summary.text.includes(phrase))
 assert(summary.text.includes('[2]'))
 assert.equal(summary.sources[1].body,phrase)
 const response=await call('/generate',{mode:'ask',ids:[byName('mixed.txt')],query:q,hybrid:true,useModel:false})
 assert(response.text.includes(phrase))
 assert.equal(response.sources[0].id,byName('mixed.txt'))
 assert.equal((await call('/search?q='+q)).length,0)
 const other='scanout'+tag
 await request('auth/register',{username:other,password,email:other+'@example.invalid'})
 const stranger=await request('auth/login',{username:other,password})
 console.log('isolated',stranger.userId,tag)
 await request(base+'/semantic',{q,ids},stranger.token,403)
 await request('library/p'+stranger.userId+'/semantic',{q,ids},stranger.token,404)
 const button=name=>page.getByRole('button',{name,exact:true})
 await button('语义检索').click()
 const input=page.getByPlaceholder('例如，忘记登录密码怎么办')
 await input.fill(q)
 await button('查找相关段落').click()
 for(const name of ['guide.txt','mixed.txt','lines.txt']){
  await page.locator('.ranked article').filter({hasText:name}).getByText(/附件/).first().waitFor()
 }
 assert.equal(await page.locator('.ranked article').count(),3)
 await input.fill('人工智能与知识图谱')
 await button('查找相关段落').click()
 await page.locator('.ranked article').filter({hasText:'scan.pdf'}).waitFor()
 await button('查看关联图谱').click()
 await page.locator('canvas').first().waitFor()
 await page.keyboard.press('Escape')
 const id=scans[0].id
 const del=await fetch(api+base+'/'+id,{method:'DELETE',headers:{Authorization:'Bearer '+u.token}})
 assert.equal(del.status,200)
 await call('/semantic',{q,ids},404)
 assert.equal((await call('/search?q=知识图谱')).length,2)
 assert.deepEqual(errors,[])
 console.log('PASS nested PNG JPG scanned PDF, OCR entities and search, BGE paraphrase, graph, account isolation and trash')
}finally{
 await browser.close()
 fs.rmSync(tmp,{recursive:true,force:true})
}
