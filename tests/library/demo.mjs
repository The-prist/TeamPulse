// Generate an ordinary demo account only on the dedicated local test instance.
import {readFileSync} from 'node:fs'
import {randomBytes} from 'node:crypto'
const username='study_'+randomBytes(4).toString('hex')
const password=randomBytes(10).toString('hex')+'A!'
import {apiBase as base} from '../ui/local-target.mjs'
let token=''
async function post(url,data){
 const form=data instanceof FormData
 const response=await fetch(base+url,{method:'POST',headers:{...(token?{Authorization:'Bearer '+token}:{}),...(!form?{'Content-Type':'application/json'}:{})},body:form?data:JSON.stringify(data)})
 const result=await response.json()
 if(result.code!==0)throw Error(result.message)
 return result.data
}
const {userId}=await post('/auth/register',{username,password,nickname:'文件空间演示',email:username+'@example.invalid'})
token=(await post('/auth/login',{username,password})).token
const home='/library/p'+userId
const {teamId}=await post('/team',{teamName:'项目组 '+username.slice(-4)})
const plan=await post('/schedule',{title:'核对交付资料',startTime:'2027-03-10T09:00:00',endTime:'2027-03-10T11:00:00'})
const log=await post('/worklog',{title:'交付核查',logDate:'2026-12-20',content:'对照交付批次和测试记录，整理本次遗留问题。'})
const folder=await post(home+'/folder?name='+encodeURIComponent('数据库课程'))
for(const name of ['01.docx','02.pdf','03.docx','04.pdf','07.docx','08.pdf','09.docx']){
 const form=new FormData()
 const labels=['','项目需求','交付清单','回归记录','周会纪要','','','课堂笔记一','课堂笔记二','实验记录']
 form.append('file',new Blob([readFileSync(new URL('./docs/'+name,import.meta.url))]),labels[Number(name.slice(0,2))]+name.slice(2))
 const id=await post(home+'/upload'+(name>'06'?('?parent='+folder):''),form)
 if(name.startsWith('02')){
  await post(home+'/'+id+'/link?kind=schedule&target='+plan.scheduleId)
  await post(home+'/'+id+'/link?kind=worklog&target='+log.worklogId)
  await post(home+'/'+id+'/share?target=t'+teamId)
 }
}
console.log('TeamPulse 本机普通演示账号\nhttp://127.0.0.1:18993/u/library\n用户名 '+username+'\n密码 '+password+'\n仅适用于本机隔离演示库，禁止用于生产。')
