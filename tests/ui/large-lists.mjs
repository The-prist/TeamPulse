// Real multi-page flow on a disposable database. Only rows from this run are removed.
import { chromium } from 'playwright'
import { origin, apiBase, verificationDatabase } from './local-target.mjs'
import { calendarRange, collectRecords, IncompletePageError } from '../../frontend/src/utils/pageRecords.js'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'

assert(process.env.TP_TEST_UI && /^tp_qa/.test(verificationDatabase()))
const tag='bulk'+randomUUID().slice(0,8)
const count=203
const ids={schedule:[],worklog:[]}
let token
async function request(path,data,method=data?'POST':'GET'){
  const r=await fetch(apiBase+'/'+path,{method,headers:{'Content-Type':'application/json',
    ...(token?{Authorization:'Bearer '+token}:{})},body:data?JSON.stringify(data):undefined,signal:AbortSignal.timeout(20000)})
  assert.equal(r.status,200,method+' '+path)
  const result=await r.json()
  assert.equal(result.code,0)
  return result.data
}
const session=await request('auth/login',{username:process.env.ADMIN_USER,password:process.env.ADMIN_PASS})
assert.equal(session.role,'sysadmin')
token=session.token
const round=Number(process.env.ROUND||1)
const width=[1366,390,820][round-1]
const browser=await chromium.launch({channel:'msedge',headless:true})
const previewDir=process.env.TP_EVIDENCE
const errors=[]
const csvs=[]
const date=new Date()
const day=[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),'12'].join('-')
const title=n=>tag+' 分类,资料"第'+String(n+1).padStart(3,'0')+'份"'
const tasks=['schedule','worklog']

async function calendar(page,type) {
  const isSchedule=type==='schedule'
  const path=isSchedule?'/schedule':'/worklogs'
  const calls=[]
  const listener=r=>{
    const u=new URL(r.url())
    if(u.pathname==='/api/v1/'+type && u.searchParams.has('from')) calls.push(Number(u.searchParams.get('page')))
  }
  page.on('response',listener)
  await page.goto(origin+path,{waitUntil:'networkidle'})
  await page.waitForFunction(({day,count})=>[...document.querySelectorAll('[aria-label]')].some(
    el=>el.ariaLabel?.startsWith(day+'，') && Number(el.ariaLabel.slice(11).split(' ')[0])>=count),{day,count})
  assert.ok(calls.includes(1)&&calls.includes(2))
  page.off('response',listener)
  const cell=page.locator('[aria-label^="'+day+'，"]').first()
  if(await cell.isVisible()) await cell.click()
  else await cell.locator('..').locator('.cell-more').click()
  const items=page.locator(isSchedule?'.el-drawer .drawer-item-title':'.el-drawer .log-title').filter({hasText:tag})
  await items.first().waitFor()
  assert.equal(await items.count(),count)
  assert.equal(new Set(await items.allTextContents()).size,count)
  if(previewDir) await page.screenshot({path:join(previewDir,'bulk-'+type+'.png')})
  await page.keyboard.press('Escape')
  await page.locator('.el-drawer:visible').waitFor({state:'hidden'})
  console.log('PASS',type,count,'unique rows across pages in day drawer')
}

try {
  assert.deepEqual(calendarRange(new Date(2028,1,29)),{from:'2028-01-31',to:'2028-03-12'})
  for (const end of [{total:3,records:[]},{total:2,records:[{scheduleId:1}]},{total:3,records:[{scheduleId:1}]}]){
    await assert.rejects(()=>collectRecords(async({page})=>page===1?{total:3,records:[{scheduleId:1}]}:end,{}),IncompletePageError)
  }
  let valid=true
  assert.deepEqual(await collectRecords(async()=>{valid=false;return {total:2,records:[{}]}},{},()=>valid),[])
  for(const kind of tasks) {
    for(let n=0;n<count;n++){
      const row=await request(kind,kind==='schedule'
        ? {title:title(n),startTime:day+'T10:00:00',endTime:day+'T11:00:00',priority:'medium'}
        : {title:title(n),content:'跨页统计验证',logDate:day})
      const id=row[kind+'Id']
      assert.ok(Number.isSafeInteger(id))
      ids[kind].push(id)
    }
  }
  const context=await browser.newContext({viewport:{width,height:844},acceptDownloads:true,reducedMotion:'reduce'})
  await context.addInitScript(([user,theme])=>{
    localStorage.setItem('tp_token',user.token)
    localStorage.setItem('tp_user',JSON.stringify(user))
    localStorage.setItem('preferredPanel','admin')
    localStorage.setItem('tp_theme_manual','1')
    localStorage.setItem('tp_theme',theme)
  },[session,process.env.UX_THEME||'light'])
  const page=await context.newPage()
  page.setDefaultTimeout(12000)
  page.on('pageerror',e=>errors.push(e.message))
  page.on('download',d=>csvs.push(d.suggestedFilename()))
  await calendar(page,'worklog')
  await calendar(page,'schedule')
  await page.getByText('列表',{exact:true}).first().click()
  const input=page.getByPlaceholder('标题或地点')
  await input.fill(tag)
  await input.press('Enter')
  await page.waitForFunction(n=>document.querySelector('.result-bar b')?.textContent===String(n),count)
  const row=page.locator('.el-table__row').first()
  assert.ok((await row.innerText()).includes(tag))
  const first=await row.textContent()
  await page.locator('.el-pagination .btn-next').click()
  await page.waitForFunction(before=>document.querySelector('.el-table__row')?.textContent!==before,first)
  await page.getByText('开始时间正序（老在上）',{exact:true}).click()
  await page.waitForFunction(t=>document.querySelector('.el-table__row')?.textContent.includes(t),title(0))
  assert.equal(await page.locator('.el-pager .is-active').innerText(),'1')
  const csv=page.getByRole('button',{name:'导出CSV'})
  await input.fill(tag+'暂未查询')
  await page.getByText('筛选已更改，请先查询再导出。').waitFor()
  assert.equal(await csv.isDisabled(),true)
  assert.ok(!(await page.locator('.result-bar').innerText()).includes('暂未查询'))
  await input.fill(tag)
  assert.equal(await csv.isEnabled(),true)
  let simulated=0
  await page.route('**/api/v1/schedule?**',async route=>{
    const qp=new URL(route.request().url()).searchParams
    if(qp.get('size')==='200' && qp.get('page')==='2' && !simulated++){
      await route.fulfill({status:503,json:{code:50300,message:'验收时模拟第二页暂时不可用'}})
    }else await route.continue()
  })
  await csv.click()
  await page.locator('.net-banner').waitFor()
  assert.equal(simulated,1)
  assert.equal(csvs.length,0)
  const pending=page.waitForEvent('download')
  await csv.click()
  const download=await pending
  const lines=readFileSync(await download.path(),'utf8').replace(/^\uFEFF/,'').split('\r\n')
  assert.equal(lines.length,count+1)
  assert.equal(lines[0],'scheduleId,title,status,priority')
  for(const [n,id] of ids.schedule.entries()){
    assert.equal(lines[n+1],'"'+id+'","'+title(n).replaceAll('"','""')+'","todo","medium"')
  }
  assert.deepEqual(csvs,['schedules.csv'])
  assert.deepEqual(errors,[])
  assert.equal(await page.locator('.net-banner:visible').count(),0)
  console.log('PASS pagination, sort reset, partial export prevented, retry, CSV escaping and exact order',count)
}finally{
  await browser.close()
  for (const kind of tasks) {
    for(const id of ids[kind]) await request(kind+'/'+id,undefined,'DELETE')
    assert.equal((await request(kind+'?keyword='+tag)).total,0)
  }
  console.log('PASS cleaned up own schedule and worklog fixtures')
}
