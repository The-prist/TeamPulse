import { join } from 'node:path'
import { origin, apiBase as base } from './local-target.mjs'
import {readFileSync} from 'node:fs'
// ONLY run against a disposable local database. Creates two ordinary test users per pass.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {chromium} from 'playwright'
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
function upload(path,name,bytes,status=200){
 const form=new FormData()
 form.append('file',new Blob([bytes]),name)
 return a(path,'POST',form,status)
}
const {call:a,userId,login}=await account('showowner')
const {call:b,userId:other}=await account('showpeer')
console.log('fixture',stamp,userId,other)
const p='/library/p'+userId
const one=await upload(p+'/upload','chapter.txt','内部无关段落 7213\n知识图谱的核心概念是实体和关系。')
const two=await upload(p+'/upload','lab.txt','知识图谱实验测试已完成。\n额外内容 9371')
const ids=[one,two],anchors=[{id:one,seq:2,revision:1},{id:two,seq:1,revision:1}]
const req={mode:'report',query:'知识图谱',layout:'项目验收报告',ids,anchors}
const result=await a(p+'/generate','POST',req)
assert.match(result.text,/测试与复核/)
assert.doesNotMatch(result.text,/7213|9371/)
check(result.sources.length,2)
await b(p+'/generate','POST',req,403)
await a(p+'/generate','POST',{...req,anchors:anchors.slice(0,1)},400)
const browser=await chromium.launch({channel:'msedge',headless:true})
try{
 const page=await browser.newPage({viewport:{width:1440,height:960}})
 page.setDefaultTimeout(10000)
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 await page.addInitScript(u=>{localStorage.setItem('tp_token',u.token);localStorage.setItem('tp_user',JSON.stringify(u));localStorage.setItem('preferredPanel','user')},login)
 await page.goto(origin+'/u/library',{waitUntil:'networkidle'})
 const btn=name=>page.getByRole('button',{name,exact:true}).first()
 await btn('知识图谱').click()
 await page.locator('.canvas canvas').waitFor()
 await page.locator('.entities button').filter({hasText:'知识图谱'}).click()
 await page.locator('.workspace aside').getByText('2 份文件 · 2 个片段').waitFor()
 await btn('定位原文').click()
 await page.locator('.context .cited').waitFor()
 await page.keyboard.press('Escape')
 await page.waitForTimeout(450)
 await btn('重置视图').click()
 await page.locator('.entities button').filter({hasText:'知识图谱'}).click()
 await page.waitForTimeout(800)
 await page.screenshot({path:join(process.env.TP_EVIDENCE||'..','show-graph.png')})
 await btn('按证据生成报告').click()
 await page.getByText(/图谱限定范围/).waitFor()
 await page.locator('.el-dialog .el-select').click()
 await page.getByRole('option',{name:'课程结课报告'}).click()
 await btn('提取原文').click()
 await page.locator('.report-status').waitFor()
 const text=await page.locator('.el-dialog textarea').last().inputValue()
 assert.match(text,/跨文档共同主题/)
 assert.match(text,/核心知识/)
 assert.match(text,/实践与应用/)
 assert.doesNotMatch(text,/7213|9371/)
 const draft=page.locator('.el-dialog textarea').last()
 const edits=text+'\n手工复核完成'
 await draft.fill(edits)
 const topic=page.getByPlaceholder('报告主题（可选）')
 const initial=await topic.inputValue()
 const changed=async expected=>{
  await page.getByText(/报告设置已变更/).waitFor({state:expected?'visible':'hidden'})
  for(const label of ['导出 Word','导出 Markdown','保存到当前目录'])check(await btn(label).isDisabled(),expected)
  check(await draft.inputValue(),edits)
 }
 await topic.fill('另一主题')
 await changed(true)
 await topic.fill(initial)
 await changed(false)
 await page.locator('.el-dialog .el-select').click()
 await page.getByRole('option',{name:'项目验收报告'}).click()
 await changed(true)
 await page.locator('.el-dialog .el-select').click()
 await page.getByRole('option',{name:'课程结课报告'}).click()
 await changed(false)
 const activity=page.getByText('附上本人关联的日程和日志',{exact:true})
 await activity.click()
 await changed(true)
 await activity.click()
 await changed(false)
 const download=page.waitForEvent('download')
 await btn('导出 Word').click()
 const file=await download
 const doc=await upload(p+'/upload','evidence.docx',readFileSync(await file.path()))
 const lines=await a(p+'/passages','POST',[doc])
 const content=lines.map(p=>p.body).join('\n')
 assert.match(content,/引用原文/)
 assert.match(content,/手工复核完成/)
 assert.match(content,/chapter.txt v1/)
 assert.match(content,/lab.txt v1/)
 assert.doesNotMatch(content,/7213|9371/)
 await upload(p+'/upload?replace='+one,'chapter.txt','更新内容')
 await a(p+'/generate','POST',req,400)
 check(errors,[])
 console.log('PASS graph focus, context, reset, scoped report, templates, reference isolation, Word roundtrip, revision rejection',checked)
}finally{await browser.close()}
