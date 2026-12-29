import { join } from 'node:path'
import { origin, apiBase as base } from './local-target.mjs'
// ONLY run against a disposable local database. Creates two ordinary test users per pass.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {chromium} from 'playwright'
const runNo=Number(process.env.ROUND||1)
const stamp=randomUUID().slice(0,8)
let checked=0
function check(a,b){assert.deepEqual(a,b);checked++}
function api(token){
 return async(path,method='GET',data,status=200)=>{
  const form=data instanceof FormData
  const r=await fetch(base+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(!form?{'Content-Type':'application/json'}:{})},
   body:form?data:JSON.stringify(data)})
  if(r.status!==status)throw Error(method+' '+path+' expected '+status+' got '+r.status+' '+(await r.text()).slice(0,200))
  checked++
  if(status!==200)return
  if(path.endsWith('/download'))return Buffer.from(await r.arrayBuffer())
  const reply=await r.json();check(reply.code,0);return reply.data
 }
}
async function account(name){
 const user={username:name+stamp,password:'Run#'+randomUUID(),email:name+stamp+'@example.invalid'}
 const {userId}=await api()('/auth/register','POST',user)
 const login=await api()('/auth/login','POST',{username:user.username,password:user.password})
 return {call:api(login.token),userId,login}
}
const doc=n=>readFileSync(new URL('../library/docs/'+n,import.meta.url))
function upload(path,name,bytes,status=200){
 const form=new FormData()
 form.append('file',new Blob([bytes]),name)
 return a(path,'POST',form,status)
}
await api()('/library','GET',undefined,401)
const {call:a,userId,login}=await account('author')
const {call:b,userId:other}=await account('peer')
const p='/library/p'+userId
const spaces=await a('/library')
check(spaces.spaces[0].key,'p'+userId)
await b(p,'GET',undefined,403)
const folder=await a(p+'/folder?name=Alpha','POST')
const sub=await a(p+'/folder?name=Beta&parent='+folder,'POST')
await a(p+'/'+folder,'PUT',{parent:sub},400)
await a(p+'/'+folder,'DELETE',undefined,400)
await a(p+'/folder?name=Alpha','POST',undefined,400)
await upload(p+'/upload','broken.pdf','empty',400)
await upload(p+'/upload','broken.docx','junk',400)
await upload(p+'/upload','empty.txt','  ',400)
await upload(p+'/upload','file.xyz','hello',400)
const ids=[]
for(const n of ['01.docx','02.pdf','03.docx','04.pdf','07.docx','08.pdf','09.docx']){
 const bytes=doc(n)
 const id=await upload(p+'/upload',n,bytes)
 ids.push(id);check((await a(p+'/'+id+'/download')).equals(bytes),true)
}
let data=await a(p+'/passages','POST',ids)
check(data.some(x=>x.body.includes('流萤')&&x.locator.includes('页')),true)
check(data.some(x=>x.entities.includes('青岚')&&x.locator.includes('段落')),true)
const cats=ids.map(id=>data.find(x=>x.id===id).category)
console.log('categories',cats.join(','))
check(cats,['需求分析','交付记录','测试报告','会议纪要','学习笔记','学习笔记','实验记录'])
const id=ids[0]
await a(p+'/'+id,'PUT',{parent:folder,name:'draft.docx',category:'已校正'})
await upload(p+'/upload?parent='+folder,'draft.docx',doc('01.docx'),400)
const old=await a(p+'/passages','POST',[id])
check(old[0].category,'已校正')
await upload(p+'/upload?replace='+id,'new.docx',doc('09.docx'))
const changed=await a(p+'/passages','POST',[id])
check(changed[0].revision,2);check(changed[0].category,'已校正')
check(changed.some(r=>r.body.includes('青岚')),false)
await upload(p+'/upload?replace='+id,'01.docx',doc('01.docx'))
await a(p+'/'+id,'PUT',{parent:'',name:'01.docx',category:'需求分析'})
await a(p+'/'+sub,'DELETE');await a(p+'/'+folder,'DELETE')
console.log('documents',checked)
const schedule=await a('/schedule','POST',{title:'交付',startTime:'2027-02-01T08:00:00',endTime:'2027-02-01T10:00:00'})
const log=await a('/worklog','POST',{title:'测试',content:'样例',logDate:'2026-12-20'})
for(const [kind,target] of [['schedule',schedule.scheduleId],['worklog',log.worklogId]]){
 const q='?kind='+kind+'&target='+target
 await a(p+'/'+id+'/link'+q,'POST')
 check(await a(p+'/related'+q),[id])
 await a(p+'/'+id+'/link'+q+'&remove=true','POST')
 check(await a(p+'/related'+q),[])
}
const {teamId}=await a('/team','POST',{teamName:'test'+stamp})
const t='/library/t'+teamId
await a('/team/'+teamId+'/members','POST',{userId:other,teamRole:'member',teamId})
const copy=await a(p+'/'+id+'/share?target=t'+teamId,'POST')
check((await b(t))[0].editable,false)
check((await b(t+'/'+copy+'/download')).equals(doc('01.docx')),true)
await b(t+'/'+copy,'DELETE',undefined,403)
await b(t+'/passages','POST',[id],404)
await a('/team/'+teamId+'/members/'+other,'DELETE')
for(const [path,method,body] of [[t,'GET'],[t+'/'+copy+'/download','GET'],[t+'/passages','POST',[copy]],[t+'/generate','POST',{ids:[copy],mode:'summary'}]])
 await b(path,method,body,403)
console.log('isolation',checked)
const generate=(mode,query,graph=true,useModel=false,scope=ids)=>a(p+'/generate','POST',{ids:scope,mode,query,graph,useModel})
for(const [question,expected] of [['星桥交付批次及已实现的功能',[0,1]],['青岚的测试关联编号及遗留问题',[1,2]],['原子性要求是什么',[4]],['不可重复读的定义和实验',[5,6]]]){
 const results=[]
 for(const graph of [false,true]){
  const r=await generate('ask',question,graph)
  const got=[...new Set(r.sources.map(s=>ids.indexOf(s.id)))].slice(0,2)
  results.push(got)
  check(got.length>0,true)
 }
 check(expected.every(i=>results[1].includes(i)),true)
 console.log('retrieval',question,JSON.stringify({expected,results}))
}
check((await generate('ask','海洋珊瑚')).sources.length,0)
const report=await generate('report','阶段总结')
check(new Set(report.sources.map(s=>s.id)).size,7)
check(report.text.includes('## 实验记录'),true)
check((await generate('summary','')).sources.length>0,true)
if(spaces.model&&!process.env.UI_ONLY){
 for(const mode of ['classify','ask','summary','report']){
  const r=await generate(mode,mode==='ask'?'青岚的测试关联编号是什么':mode==='report'?'星桥交付报告':'',true,true,mode==='classify'?[ids[1]]:ids.slice(0,3))
  check(r.engine,spaces.model);check(r.text.length>0,true);check(r.sources.length>0,true)
  if(mode==='ask')check(r.text.includes('流萤'),true)
  if(mode==='summary')check(r.text.includes('青岚')||r.text.includes('流萤')||r.text.includes('星桥'),true)
  if(mode==='report'||mode==='summary'){
   check(r.text.includes('2023'),false)
   const abstract=mode==='report'?r.text.split('## 综合概述（模型选摘）\n')[1].split('\n\n##')[0]:r.text
   for(const sentence of abstract.split('\n').filter(Boolean)){
    const m=sentence.match(/^(.+) \[(\d+)\]$/)
    assert.ok(m,'应含来源编号')
    check(r.sources[Number(m[2])-1].body.includes(m[1]),true)
   }
  }
  if(mode==='report')for(const group of ['需求分析','交付记录','测试报告'])check(r.text.includes('## '+group),true)
  if(mode==='classify')check(r.text.length<=24,true)
  console.log('model',mode,r.text.slice(0,130).replaceAll('\n',' '))
 }
}else if(process.env.REQUIRE_MODEL&&!process.env.UI_ONLY)throw Error('model not configured')
await a(p+'/'+ids.pop(),'DELETE')
check((await a(p)).length,6)
await a(t+'/'+copy,'DELETE')
check((await a(t)).length,0)
console.log('api',checked)
if(!process.env.API_ONLY){
 const browser=await chromium.launch({channel:'msedge',headless:true})
 try{
  const page=await browser.newPage({viewport:{width:1440,height:960},acceptDownloads:true})
  page.setDefaultTimeout(12000)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.addInitScript(login=>{
   localStorage.setItem('tp_token',login.token)
   localStorage.setItem('tp_user',JSON.stringify(login))
   localStorage.setItem('preferredPanel','user')
  },login)
  page.on('console',msg=>{if(msg.type()==='error')errors.push('browser: '+msg.text().slice(0,130))})
  page.on('response',r=>{
    if(r.url().includes('/api/')&&r.status()>=400)errors.push('HTTP '+r.status()+' '+new URL(r.url()).pathname)
  })
  await page.goto(origin+'/u/library')
  await page.getByText('需求分析',{exact:true}).first().waitFor()
  await page.getByText('01.docx',{exact:true}).first().click()

  await page.getByText(/青岚/).first().waitFor()
  await page.keyboard.press('Escape')
  await page.getByRole('button',{name:'知识图谱'}).click()
  await page.locator('canvas').first().waitFor()
  await page.waitForTimeout(900)
  await page.screenshot({path:join(process.env.TP_EVIDENCE||'..','graph-preview.png')})
  const canvas=page.locator('canvas').first()
  const box=await canvas.boundingBox()
  await canvas.click({position:{x:box.width/2+box.height/2-48,y:box.height/2+30}})
  await page.locator('.el-dialog b').filter({hasText:/docx|pdf|青岚|流萤|星桥/}).first().waitFor()
  await page.keyboard.press('Escape')
  await page.getByRole('button',{name:'专题报告'}).click()
  await page.getByRole('button',{name:'提取原文'}).click()
  // The outline already exists while generation is in flight. Wait for the
  // named draft, and verify that editing settings cannot export an old draft.
  const draft=page.getByRole('textbox',{name:'可编辑的分析结果',exact:true})
  const intro=page.getByRole('textbox',{name:'自定义章节或前言',exact:true})
  const markdown=page.getByRole('button',{name:'导出 Markdown',exact:true})
  await draft.fill('本地编辑测试')
  await intro.fill('新的前言')
  await page.getByText(/报告设置已变更/).waitFor()
  for(const name of ['导出 Word','保存到当前目录','导出 Markdown']){
    check(await page.getByRole('button',{name,exact:true}).isDisabled(),true)
  }
  await intro.fill('')
  check(await draft.inputValue(),'本地编辑测试')
  const [file]=await Promise.all([page.waitForEvent('download'),markdown.click()])
  check(readFileSync(await file.path(),'utf8').includes('本地编辑测试'),true)
  await page.keyboard.press('Escape')
  await page.getByRole('button',{name:'问答',exact:true}).click()
  await page.locator('input[placeholder*=输入问题]').fill('交付批次')
  await page.getByRole('button',{name:'提取原文'}).click()
  await page.locator('details').first().waitFor()
  await page.locator('details summary').first().click()
  await page.locator('details[open]').first().waitFor()
  await page.keyboard.press('Escape')
  if(spaces.model)await page.getByText('上传时使用模型归类').click()
  const suggestion=spaces.model?page.waitForResponse(r=>r.url().endsWith(p+'/generate')&&
    r.request().postDataJSON()?.mode==='classify',{timeout:85000}):null
  await page.locator('input[type=file]:not([webkitdirectory])').setInputFiles({name:'UI.txt',mimeType:'text/plain',buffer:Buffer.from('会议纪要与会议记录')})
  if(suggestion){
    const response=await suggestion
    check(response.status(),200)
    const answer=await response.json()
    check(answer.code,0)
    check(answer.data.text,'会议纪要')
    check(answer.data.sources[0].body,'会议纪要与会议记录')
    check(answer.data.engine,spaces.model)
  }
  await page.getByText('UI.txt',{exact:true}).first().waitFor()
  check((await a(p)).find(f=>f.name==='UI.txt').category,'会议纪要')
  check(await page.locator('.el-message--error, .el-message--warning').count(),0)
  await page.locator('input[placeholder*=查找]').fill('UI.txt')
  check(await page.locator('button.file').count(),1)
  await page.locator('input[placeholder*=查找]').fill('')
  await page.locator('.el-loading-mask').first().waitFor({state:'hidden'})
  await page.waitForTimeout(420)
  await page.screenshot({path:join(process.env.TP_EVIDENCE||'..','library-preview.png')})
  check(errors,[])
  check(await page.locator('.file').count(),7)
  console.log('round',runNo)
  console.log('PASS',checked)
 }finally{await browser.close()}
}
