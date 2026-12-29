import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fixture, origin, round, dims } from './flow-fixture.mjs'

// A department moderator may remove the local root while an external reply stays visible.
const {admin,managerLogin,manager,managerDepartment,otherDepartment,browser,newPage,make,out,tag} = await fixture('comment-thread')
const result={round,dims,errors:[],buttons:[],cleanup:0}
const ids=[]
let a,b,teamId,scheduleId
try{
 const local=await make(1,managerDepartment,'同部门作者')
 a=local.api
 ids.push(local.userId)
 const external=await make(2,otherDepartment,'外部门作者')
 b=external.api
 ids.push(external.userId)
 ;({teamId}=await a('team',{teamName:'核对组'+tag}))
 await a('team/'+teamId+'/members',{teamId,userId:ids[1],teamRole:'member'})
 ;({scheduleId}=await a('schedule',{title:'跨部门复核',startTime:'2027-03-30T20:00:00',endTime:'2027-04-01T10:00:00',teamId}))
 const payload={relatedType:'schedule',relatedId:scheduleId}
 const tree='comment/tree?relatedType=schedule&relatedId='+scheduleId
 await a('comment',{...payload,content:'本部门讨论'})
 const parent=(await a(tree))[0]
 await b('comment',{...payload,replyTo:parent.commentId,content:'外部门反馈'+(round===3?' 参考资料编号 '+'PulseSample'.repeat(7):'')})
 const note=(await manager(tree))[0].children[0]
 await manager('comment/'+note.commentId,null,'DELETE',403)
 result.denialVerified=(await manager(tree))[0].children[0].commentId===note.commentId
 const page=await newPage(managerLogin)
 page.on('pageerror',()=>result.errors.push('script'))
 page.on('response',r=>{if(r.url().includes('/api/')&&r.status()>=400)result.errors.push(r.status())})
 const check=async(stage)=>{
  await page.goto(origin+'/schedule/'+scheduleId,{waitUntil:'networkidle'})
  const card=page.locator('.comment-card').filter({hasText:'外部门反馈'})
  await card.waitFor()
  await card.scrollIntoViewIfNeeded()
  const buttons=card.getByRole('button',{name:'删除',exact:true})
  const count=await buttons.count()
  const childCount=await card.locator('.reply-item').getByRole('button',{name:'删除',exact:true}).count()
  const metrics=await card.evaluate(e=>{
   const blocks=[e,...e.querySelectorAll('.el-card__body,.comment-header,.reply-header,.comment-content,.reply-content,.comment-meta,.reply-meta')]
   const overflow=blocks.filter(x=>x.scrollWidth>x.clientWidth+1).map(x=>[x.className,x.scrollWidth-x.clientWidth])
   const items=[...e.querySelectorAll('button,.comment-author,.comment-time,.reply-author,.reply-time,.comment-content,.reply-content')]
   return {overflow,content:[...new Set(items.map(x=>getComputedStyle(x).color))],bg:getComputedStyle(e).backgroundColor}
  })
  result.buttons.push({stage,count,childCount,...metrics})
  await card.screenshot({path:join(out,stage+'.png')})
 }
 await check('child')
 await manager('comment/'+parent.commentId,null,'DELETE')
 let roots=await manager(tree)
 result.retained=roots.length===1&&roots[0].commentId===note.commentId
 await check('promoted')
 await page.locator('.comment-actions').getByRole('button',{name:'回复'}).click()
 await page.locator('.reply-form textarea').fill('收到，已核对。')
 await page.locator('.reply-form').getByRole('button',{name:'回复'}).click()
 await page.getByText('收到，已核对。',{exact:true}).first().waitFor()
 roots=await manager(tree)
 result.nested=roots.length===1&&roots[0].children.length===1&&roots[0].children[0].replyTo===note.commentId
 await check('replied')
 result.correctParent=await page.locator('.comment-card').filter({hasText:'外部门反馈'}).locator('.reply-item').filter({hasText:'收到，已核对。'}).count()===1
 for(const n of roots.flatMap(r=>[...(r.children||[]),r]))await admin('comment/'+n.commentId,null,'DELETE')
 result.cleaned=(await manager(tree)).length===0
}finally{
 if(browser)await browser.close()
 if(scheduleId)await a('schedule/'+scheduleId,null,'DELETE')
 if(teamId)await a('team/'+teamId,null,'DELETE')
 for(const id of ids){await admin('user/'+id,null,'DELETE');result.cleanup++}
 result.pass=result.cleanup===2&&result.errors.length===0&&result.nested&&result.retained&&result.correctParent&&result.denialVerified&&result.cleaned&&result.buttons.every(({count,childCount,overflow},i)=>!overflow.length&&count===[1,0,1][i]&&childCount===[0,0,1][i])
 writeFileSync(join(out,'thread.json'),JSON.stringify(result,null,2))
 console.log(result.pass?'PASS':'FAIL','comment promotion, delete permissions, reply links and recovery',round)
}
assert.equal(result.pass,true)
