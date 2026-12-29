// Score paired, fixed-fixture runs. These are synthetic targets, not human annotations.
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'

const mean=xs=>xs.reduce((a,b)=>a+b,0)/xs.length
const sample=JSON.parse(readFileSync(new URL('./acceptance.json',import.meta.url)))
function score(file){
 const {docs,questions,model}=JSON.parse(readFileSync(file))
 assert.deepEqual(docs.map(d=>[d.name,d.expected]),sample.documents.map(d=>d.slice(0,2)))
 assert.deepEqual(questions.map(q=>[q.type,q.q,q.facts]),sample.questions)
 const classes=new Set(docs.map(d=>d.expected))
 const policy=d=>d.rule==='其他资料'&&classes.has(d.suggested)?d.suggested:d.rule
 function classify(pred){
  const hit=docs.filter(d=>pred(d)===d.expected).length
  const f1=mean([...classes].map(c=>{
   const tp=docs.filter(d=>pred(d)===c&&d.expected===c).length
   return 2*tp/(docs.filter(d=>pred(d)===c).length+docs.filter(d=>d.expected===c).length)
  }))
  return {hit,n:docs.length,accuracy:hit/docs.length,f1}
 }
 function paired(key){
  const positive=questions.filter(q=>q.facts.length)
  const negative=questions.filter(q=>!q.facts.length)
  const recall=k=>mean(positive.map(q=>q.facts.filter(([id])=>q[key].top.slice(0,k).includes(id)).length/q.facts.length))
  let citations=0
  for(const q of questions){
   const r=q[key]
   assert.deepEqual(r.top,[...new Set(r.sources.map(s=>s.doc))].slice(0,3))
   const quotes=r.sources.length?r.text.split('\n').map(line=>{
    const m=line.match(/^(.+) \[(\d+)\]$/)
    assert(m)
    const source=r.sources[m[2]-1]
    assert(source?.body.includes(m[1])&&docs[source.doc-1]?.body.includes(source.body))
    return [source.doc,m[1]]
   }):[]
   assert.equal(quotes.length,r.citations)
   citations+=quotes.length
   if(!q.facts.length)continue
   const rel=new Set(q.facts.map(([id])=>id))
   const hits=r.top.filter(id=>rel.has(id)).length
   assert.equal(r.precision,hits/Math.max(1,r.top.length))
   assert.equal(r.recall,hits/rel.size)
   assert.equal(r.coverage,q.facts.filter(([id,fact])=>quotes.some(([d,s])=>id===d&&s.includes(fact))).length/q.facts.length)
  }
  return {
   recall3:recall(3),recall2:recall(2),precisionReturned:mean(positive.map(q=>q[key].precision)),
   coverage:mean(positive.map(q=>q[key].coverage)),
   full:positive.filter(q=>q[key].coverage===1).length,
   abstain:negative.filter(q=>!q[key].sources.length&&q[key].text.includes('未找到相关原文')).length,
   citations,meanMs:mean(questions.map(q=>q[key].ms))
  }
 }
 return {model,rule:classify(d=>d.rule),modelOnly:classify(d=>d.suggested),policy:classify(policy),off:paired('off'),on:paired('on')}
}
const inputs=process.argv.slice(2)
assert(inputs.length,'Pass one or more result JSON paths')
console.log(JSON.stringify(inputs.map(score),null,2))
