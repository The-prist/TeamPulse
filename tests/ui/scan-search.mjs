import { chromium } from 'playwright'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import assert from 'node:assert/strict'

const origin='http://127.0.0.1:18993'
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
 for(const ext of ['png','jpg','pdf']){
  const name='scan.'+ext
  fs.copyFileSync(path.join(process.env.SCAN_DIR||'backend/target',name),path.join(dir,name))
 }
 fs.writeFileSync(path.join(dir,'guide.txt'),'账户口令遗忘后可通过邮箱重新设置。')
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
 assert.equal(ids.length,5)
 const scans=await call('/search?q=知识图谱')
 assert.equal(scans.length,3)
 assert(scans.every(r=>r.locator.includes('OCR')))
 const passages=await call('/passages',scans.map(x=>x.id))
 assert(passages.every(p=>p.entities.includes('人工智能')))
 const q='如何找回登录密码'
 const related=await call('/semantic',{q,ids})
 assert.equal(related[0].id,items.find(x=>x.name==='guide.txt').id)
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
 await page.locator('.ranked article').first().getByText(/附件.*guide.txt/).waitFor()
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
