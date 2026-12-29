// Browser + independent account actions against a disposable QA installation.
import {apiBase, origin, verificationDatabase} from './local-target.mjs'
import {chromium} from 'playwright'
import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {writeFileSync} from 'node:fs'

verificationDatabase()
const name='continuity'+randomUUID().slice(0,8)
function client(token){
  return async(path,data,method=data===undefined?'GET':'POST')=>{
    const reply=await fetch(apiBase+'/'+path,{method,
      headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},
      body:data===undefined?undefined:JSON.stringify(data)})
    assert.equal(reply.status,200,method+' '+path)
    const result=await reply.json()
    assert.equal(result.code,0)
    return result.data
  }
}
const login=(username,password)=>client()('auth/login',{username,password})
const admin=client((await login(process.env.ADMIN_USER,process.env.ADMIN_PASS)).token)
const fixtures=[]
async function person(suffix){
  const username=name+suffix,password='QA!3'+randomUUID()
  const {userId}=await admin('user',{username,password,email:username+'@example.invalid',nickname:'测试成员'+suffix})
  fixtures.push({userId,username})
  const auth=await login(username,password)
  assert.equal(auth.userId,userId)
  return {auth,call:client(auth.token)}
}
const browser=await chromium.launch({channel:'msedge',headless:true})
const cleanup=[]
const round=Number(process.env.ROUND||1)
const viewport=[{width:1280,height:800},{width:390,height:844},{width:820,height:924}][round-1]
const facts=[]
function passed(s){facts.push(s);console.log('PASS',s)}
try{
  const {call}=await person('A'), peer=await person('B')
  const {teamId}=await call('team',{teamName:name})
  cleanup.push('team/'+teamId)
  await call('team/'+teamId+'/members',{teamId,userId:peer.auth.userId,teamRole:'member'})
  const title='协作任务 '+name
  const {scheduleId}=await call('schedule',{title,teamId,startTime:'2027-02-03T09:00:00',endTime:'2027-02-03T10:00:00'})
  cleanup.push('schedule/'+scheduleId)
  const {kanbanId}=await call('kanban',{teamId,kanbanName:name})
  const board='kanban/'+kanbanId
  cleanup.push(board)
  await call(board+'/items',{scheduleId})
  const target={relatedId:scheduleId,relatedType:'schedule'}
  await call('comment',{...target,content:'请确认本次安排'})
  const tree='comment/tree?relatedType=schedule&relatedId='+scheduleId
  const [initial]=await call(tree)
  const page=await browser.newPage({viewport,hasTouch:round!==1,reducedMotion:'reduce'})
  page.setDefaultTimeout(14000)
  const errors=[],sends=[]
  let rosterReads=0,boardReads=0
  const roster=apiBase+'/team/'+teamId+'/members'
  page.on('pageerror',e=>errors.push(e.message))
  page.on('request',r=>{
    if(r.url()===apiBase+'/comment'&&r.method()==='POST')sends.push(r.postDataJSON())
    if(r.url()===roster)rosterReads++
    if(r.url()===apiBase+'/'+board+'/detail')boardReads++
  })
  await page.addInitScript(auth=>{
    localStorage.setItem('tp_token',auth.token)
    localStorage.setItem('tp_user',JSON.stringify(auth))
    localStorage.setItem('preferredPanel','user')
  },peer.auth)
  const btn=(name,root=page)=>root.getByRole('button',{name,exact:true})
  await page.route(roster,r=>r.fulfill({status:503,json:{code:503,message:'成员加载暂时失败'}}),{times:1})
  await page.goto(origin+'/u/'+board,{waitUntil:'networkidle'})
  const row=page.locator('.task-table .el-table__body tr').filter({hasText:title}).first()
  await row.waitFor()
  assert(await btn('分配',row).isDisabled())
  assert(await btn('详情',row).isEnabled())
  await btn('重新加载成员').click()
  await page.waitForFunction(()=>!document.body.innerText.includes('重新加载成员'))
  assert(await btn('分配',row).isEnabled())
  assert.equal(rosterReads,2)
  assert.equal(boardReads,1)
  passed('成员失败时继续查看卡片，只重试成员')
  const search=page.getByPlaceholder('搜索任务标题或描述')
  await search.fill('协作任务')
  const open=async()=>{
    await btn('详情',row).click()
    await page.waitForURL(origin+'/u/schedules/'+scheduleId)
    await page.locator('.comment-content').first().waitFor()
    assert.equal(await btn('删除').count(),0)
    assert(await btn('进行中').isVisible())
  }
  await open()
  await btn('返回看板').click()
  await row.waitFor()
  assert.equal(await search.inputValue(),'协作任务')
  passed('团队成员可打开日程并返回筛选后的看板')
  await open()
  await btn('回复',page.locator('.comment-actions')).click()
  const draft='一份仍需核对的草稿'
  await page.locator('.reply-form textarea').fill(draft)
  await call('comment/'+initial.commentId,undefined,'DELETE')
  const reply=page.waitForResponse(r=>r.url()===apiBase+'/comment'&&r.request().method()==='POST')
  await btn('回复',page.locator('.reply-form')).click()
  assert.equal((await reply).status(),404)
  const copy=page.getByLabel('未提交的回复草稿')
  await copy.waitFor()
  assert.equal(await copy.inputValue(),draft)
  await btn('重新加载',page.locator('.comments')).click()
  await btn('转为新评论草稿').click()
  const input=page.locator('.composer textarea')
  assert.equal(await input.inputValue(),draft)
  assert.equal(sends.length,1)
  assert.deepEqual(await call(tree),[])
  await btn('发表评论').click()
  await page.locator('.comment-content').filter({hasText:draft}).waitFor()
  assert.equal(sends.length,2)
  assert(!sends[1].replyTo)
  const [own]=await call(tree)
  assert.equal(own.creatorId,peer.auth.userId)
  await peer.call('comment/'+own.commentId,undefined,'DELETE')
  passed('原评论被移除后保留草稿，自主转入并手动发送')
  const note='未提交的个人草稿'
  await input.fill(note)
  await call('team/'+teamId+'/members/'+peer.auth.userId,undefined,'DELETE')
  await btn('发表评论').click()
  await page.locator('.comments .el-alert').filter({hasText:'评论对象已失效'}).waitFor()
  assert(await btn('发表评论').isDisabled())
  assert.equal(await input.inputValue(),note)
  assert.equal(await input.isEditable(),false)
  assert.deepEqual(await call(tree),[])
  await page.reload({waitUntil:'networkidle'})
  await page.getByText(/日程详情不存在或已无法访问/).waitFor()
  assert.equal(await page.locator('.comments').count(),0)
  assert.equal(await page.getByText(title,{exact:true}).count(),0)
  assert.equal(sends.length,3)
  assert.deepEqual(errors,[])
  passed('退出团队时保留未发草稿，刷新旧链接后隐藏内容')
  if(process.env.TP_EVIDENCE)writeFileSync(join(process.env.TP_EVIDENCE,'shared-history.json'),
    JSON.stringify({viewport,facts,errors},null,2))
}finally{
  await browser.close()
  for(const path of cleanup.reverse())await admin(path,undefined,'DELETE')
  for(const {userId,username} of fixtures.reverse()){
    assert.equal((await admin('user/'+userId)).username,username)
    await admin('user/'+userId,undefined,'DELETE')
  }
}
