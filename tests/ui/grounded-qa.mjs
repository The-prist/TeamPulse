import { origin, apiBase as base } from './local-target.mjs'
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
const {call:a,userId,login}=await account('ragowner')
const {call:b,userId:other}=await account('ragpeer')
console.log('fixture',stamp,userId,other)
const p='/library/p'+userId
const body='账户口令遗忘后可通过邮箱重新设置。'
const id=await upload(p+'/upload','guide.txt','资料目录\n'+body+'\n附录')
const bridge=await upload(p+'/upload','notes.txt','青岚项目使用知识图谱。')
const link=await upload(p+'/upload','record.txt','知识图谱发布于周一。')
const query='如何找回登录密码'
const req={mode:'ask',query,hybrid:true,graph:true,ids:[id]}
const ask=(opt={})=>a(p+'/generate','POST',{...req,...opt})
const result=await ask()
check(result.text,body+' [1]')
check(result.sources[0].seq,2)
assert.match(result.reasons[0],/语义相似度/)
const model=await ask({useModel:true})
check(model.text,result.text)
assert.match(model.engine,/qwen/i)
check((await ask({query:'海洋珊瑚繁殖周期'})).sources,[])
const graph=await ask({ids:[bridge,link],query:'青岚项目'})
check(graph.sources[0].id,bridge)
check(graph.sources[1].id,link)
assert.match(graph.reasons[1],/知识图谱/)
assert(!graph.text.includes('周一'))
await b(p+'/generate','POST',req,403)
await b('/library/p'+other+'/generate','POST',req,404)
const browser=await chromium.launch({channel:'msedge',headless:true})
try{
 const page=await browser.newPage({viewport:{width:1440,height:960}})
 page.setDefaultTimeout(12000)
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 await page.addInitScript(u=>{localStorage.setItem('tp_token',u.token);localStorage.setItem('tp_user',JSON.stringify(u));localStorage.setItem('preferredPanel','user')},login)
 await page.goto(origin+'/u/library',{waitUntil:'networkidle'})
 const btn=(name,root=page)=>root.getByRole('button',{name,exact:true})
 await btn('问答').click()
 await page.locator('input[placeholder*=输入问题]').fill(query)
 await btn('提取原文').click()
 await page.locator('details summary').first().click()
 await btn('定位原文').first().click()
 await page.locator('.context .cited').getByText(body).waitFor()
 check(await page.locator('.context article').count(),3)
 for(let n=0;n<2;n++){await page.keyboard.press('Escape');await page.waitForTimeout(480)}
 await btn('打开 AI 助手').click()
 const panel=page.locator('.assistant')
 await panel.getByRole('checkbox').uncheck()
 const input=panel.getByRole('textbox')
 await input.fill(query)
 await btn('发送消息',panel).click()
 await panel.locator('details summary').first().click()
 await panel.getByText(/语义相似度/).first().waitFor()
 await upload(p+'/upload?replace='+id,'guide.txt','新正文已完成修订。')
 await btn('定位原文',panel).first().click()
 await page.getByText(/文件版本已变化/).waitFor()
 await page.keyboard.press('Escape')
 await page.waitForTimeout(450)
 await input.fill('查找「青岚项目」生成报告')
 await btn('规划多步任务',panel).click()
 await panel.getByLabel('按含义检索关键词').check()
 const generated=[]
 page.on('request',r=>{if(r.url().endsWith(p+'/generate'))generated.push(r.postDataJSON())})
 await btn('执行计划',panel).click()
 await panel.getByRole('alert').filter({hasText:'资料范围、版本或目录已变化'}).waitFor()
 check(generated,[])
 check(await btn('执行计划',panel).isDisabled(),true)
 await btn('刷新列表，重新核对',panel).click()
 await panel.getByText(/请重新预览命中资料/).waitFor()
 check(await btn('执行计划',panel).isDisabled(),true)
 await btn('预览命中',panel).click()
 await panel.locator('.paths').getByText(/notes.txt/).waitFor()
 check(generated,[])
 await btn('执行计划',panel).click()
 await panel.locator('details').nth(1).waitFor()
 check(generated.length,1)
 check(generated[0].mode,'report')
 assert(generated[0].ids.includes(bridge))
 check(errors,[])
 await a(p+'/'+id,'DELETE')
 await a(p+'/generate','POST',req,404)
 console.log('PASS',checked,'checks, hybrid retrieval, local model, citation navigation, stale version, graph, assistant plan, isolation')
}finally{await browser.close()}
