import {chromium} from 'playwright'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {pathToFileURL} from 'node:url'
const url=pathToFileURL(process.argv[3]||'TeamPulse-人工标注.html')
const html=readFileSync(url,'utf8')
const {docs}=JSON.parse(readFileSync(process.argv[2]||'acceptance-result-1.json','utf8').replace(/^\uFEFF/,''))
const labels=[...new Set(docs.map(d=>d.expected))]
const hash=s=>createHash('sha256').update(s.replace(/\r\n?/g,'\n')).digest('hex')
const byHash=new Map(docs.map(d=>[hash(d.body),d]))
assert.equal(labels.length,8)
assert(!html.includes('"expected"'))
assert(docs.every(d=>!html.includes(d.name)))
const browser=await chromium.launch({channel:'msedge',headless:true})
const orders=new Set()
try{
 for(const [round,width] of [[1,1366],[2,390],[3,768]]){
  const ctx=await browser.newContext({offline:true,viewport:{width,height:845},acceptDownloads:true})
  const page=await ctx.newPage()
  page.setDefaultTimeout(5000)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('request',r=>{if(r.url().startsWith('http'))errors.push('external request')})
  await page.goto(url.href)
  const at=id=>page.locator('#'+id)
  assert(await at('submit').isDisabled())
  assert(!(await at('report').isVisible()))
  assert.equal(await page.locator('#choices label').count(),8)
  assert(!/模型|预测|建议|命中数|规则分类/.test(await page.locator('body').innerText()))
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  await at('flag').click()
  const inputs=[]
  for(let i=0;i<docs.length;i++){
   const s=await at('passage').textContent()
   const d=byHash.get(hash(s))
   assert(d)
   const human=round===1?d.rule:round===2?labels[0]:labels[(i+1)%labels.length]
   inputs.push({doc:d,human})
   await page.getByRole('radio',{name:human,exact:true}).check()
   if(i<docs.length-1)await at('next').click()
  }
  orders.add(inputs.map(x=>hash(x.doc.body)).join(','))
  assert(await at('submit').isDisabled())
  await at('pending').click()
  assert.equal(await at('current').innerText(),'资料 D01')
  assert(await page.getByRole('radio',{name:inputs[0].human,exact:true}).isChecked())
  await at('flag').click()
  await at('submit').click()
  await at('cancel').click()
  assert(!await at('report').isVisible())
  await at('submit').click()
  await at('finish').click()
  assert.equal(await page.locator('#summary tr').count(),3)
  assert.equal(await page.locator('#comparison tr').count(),docs.length)
  await page.locator('#comparison button').first().click()
  assert((await at('reviewBody').textContent()).includes(inputs[0].doc.body.replace(/\r\n?/g,'\n')))
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  const event=page.waitForEvent('download')
  await at('download').click()
  const download=await event
  const raw=readFileSync(await download.path(),'utf8')
  await download.delete()
  const json=JSON.parse(raw)
  assert.equal(json.samples.length,docs.length)
  for(let i=0;i<inputs.length;i++){
   const {doc,human}=inputs[i]
   const s=json.samples[i]
   assert.equal(s.human,human)
   assert.equal(s.bodySha256,hash(doc.body))
   assert(!raw.includes(doc.name))
   assert(!('expected' in s))
   assert.equal(s.rule,doc.rule)
   assert.equal(s.model,labels.includes(doc.suggested)?doc.suggested:'无有效建议')
   assert.equal(s.fallback,doc.rule==='其他资料'&&labels.includes(doc.suggested)?doc.suggested:doc.rule)
  }
  for(const method of ['rule','model','fallback']){
   const stats=json.metrics[method]
   const samples=json.samples
   const correct=samples.filter(s=>s.human===s[method]).length
   const f1=labels.map(k=>{
    const tp=samples.filter(s=>s.human===k&&s[method]===k).length
    const fp=samples.filter(s=>s.human!==k&&s[method]===k).length
    const fn=samples.filter(s=>s.human===k&&s[method]!==k).length
    const p=tp?tp/(tp+fp):0,r=tp?tp/(tp+fn):0
    return p+r?2*p*r/(p+r):0
   }).reduce((x,y)=>x+y,0)/8
   assert.equal(stats.accuracy,correct/samples.length)
   assert(Math.abs(stats.macroF1-f1)<1e-12)
  }
  assert.deepEqual(errors,[])
  console.log('PASS simulation only',round,width,docs.length,'offline, anonymization, review, submission, JSON, three metrics, export discarded')
  await ctx.close()
 }
 assert.equal(orders.size,3)
}finally{await browser.close()}
