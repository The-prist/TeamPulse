// ONLY run against a disposable local database. Creates two ordinary test users per pass.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {chromium} from 'playwright'
const base='http://127.0.0.1:18991/api/v1'
const origin='http://127.0.0.1:18993'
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
const {call:a,userId,login}=await account('lifem')
const {call:b,userId:other}=await account('lifep')
const p='/library/p'+userId
const v1='青松归档记录 原稿版本 山川河流'
const v2='赤橙归档记录 第二版本 地理图鉴'
const id=await upload(p+'/upload','primary.txt',v1)
const file=p+'/'+id
const replace=p+'/upload?replace='+id
const copy=await upload(p+'/upload','copy.txt',v1)
check((await a(p+'/duplicates'))[0].sort(),[id,copy].sort())
await upload(replace,'new.txt',v2)
check(await a(p+'/duplicates'),[])
check((await a(file+'/versions')).map(x=>x.revision),[1])
await b(file+'/versions','GET',undefined,403)
await b(p+'/trash','GET',undefined,403)
await b(p+'/duplicates','GET',undefined,403)
await a(file+'/versions/50/restore','POST',undefined,404)
const browser=await chromium.launch({channel:'msedge',headless:true})
try{
 const page=await browser.newPage()
 const errors=[]
 page.setDefaultTimeout(6000)
 page.on('pageerror',e=>errors.push(e.message))
 page.on('response',r=>{if(r.url().includes('/api/')&&r.status()>=400)errors.push(r.status()+' '+r.url())})
 await page.addInitScript(login=>{
  localStorage.setItem('tp_token',login.token)
  localStorage.setItem('tp_user',JSON.stringify(login))
  localStorage.setItem('preferredPanel','user')
 },login)
 await page.goto(origin+'/u/library')
 const btn=(name,root=page)=>root.getByRole('button',{name,exact:true})
 const dialog=page.locator('.life:visible')
 const confirm=async name=>{
  await btn(name,page.locator('.el-message-box:visible')).click()
  await page.locator('.el-message-box:visible').waitFor({state:'hidden'})
 }
 await page.locator('tr').filter({hasText:'primary.txt'}).getByText('更多操作').click()
 await page.getByRole('menuitem',{name:'版本历史'}).click()
 await btn('恢复版本',dialog).click()
 await confirm('恢复版本')
 await dialog.waitFor({state:'hidden'})
 check((await a(file+'/download')).toString(),v1)
 check((await a(file+'/versions')).map(x=>x.revision),[2,1])
 check((await a(p+'/passages','POST',[id]))[0].revision,3)
 check((await a(p+'/search?q=赤橙')).length,0)
 await btn('文件查重').click()
 await dialog.getByText(/第 1 组/).waitFor()
 await btn('移入回收站',dialog.locator('.entry').filter({hasText:'copy.txt'})).click()
 await confirm('移入回收站')
 await dialog.getByText('未发现重复文件').waitFor()
 await page.keyboard.press('Escape')
 await dialog.waitFor({state:'hidden'})
 check((await a(p+'/search?q=青松')).length,1)
 await a(p+'/passages','POST',[copy],404)
 await a(p+'/'+copy+'/download','GET',undefined,404)
 await btn('回收站').click()
 await btn('还原',dialog).click()
 await confirm('还原')
 await dialog.getByText('回收站为空').waitFor()
 check((await a(p+'/search?q=青松')).length,2)
 check(errors,[])
}finally{await browser.close()}
await a(file,'DELETE')
const conflict=await upload(p+'/upload','primary.txt',v2)
await a(p+'/trash/'+id+'/restore','POST',undefined,400)
check((await a(p+'/'+conflict+'/download')).toString(),v2)
await a(p+'/'+conflict,'DELETE')
await a(p+'/trash/'+id+'/restore','POST')
await a(file+'/versions/2/restore','POST')
check((await a(file+'/download')).toString(),v2)
check((await a(p+'/search?q=赤橙')).length,1)
await a(p+'/trash/'+id,'DELETE',undefined,404)
const folder=await a(p+'/folder?name=temp','POST')
const nested=await upload(p+'/upload?parent='+folder,'nested.txt',v2)
await a(p+'/'+nested,'DELETE')
await a(p+'/'+folder,'DELETE')
await a(p+'/trash/'+folder,'DELETE')
await a(p+'/trash/'+nested+'/restore','POST')
check((await a(p)).find(i=>i.id===nested).parent,'')
const {teamId}=await a('/team','POST',{teamName:'life'+stamp})
const t='/library/t'+teamId
await a('/team/'+teamId+'/members','POST',{userId:other,teamRole:'member',teamId})
const shared=await a(file+'/share?target=t'+teamId,'POST')
await upload(t+'/upload?replace='+shared,'new.txt',v1)
await b(t+'/'+shared+'/versions','GET',undefined,403)
await b(t+'/'+shared+'/versions/1/restore','POST',undefined,403)
await a(t+'/'+shared,'DELETE')
check(await b(t+'/trash'),[])
await b(t+'/trash/'+shared+'/restore','POST',undefined,404)
await b(t+'/trash/'+shared,'DELETE',undefined,404)
await a(t+'/trash/'+shared,'DELETE')
await a(t+'/trash/'+shared+'/restore','POST',undefined,404)
await a('/team/'+teamId+'/members/'+other,'DELETE')
await b(t+'/duplicates','GET',undefined,403)
for(const item of await a(p))await a(p+'/'+item.id,'DELETE')
for(const item of await a(p+'/trash'))await a(p+'/trash/'+item.id,'DELETE')
check(await a(p+'/trash'),[])
console.log('PASS lifecycle',checked,'checks, Edge + API',stamp,userId,other,teamId)
