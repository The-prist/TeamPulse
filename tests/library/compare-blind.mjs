// Build a static, network-free review packet. Keep the mapping separate until scoring.
import {createHash,randomInt,randomUUID} from 'node:crypto'
import {readFileSync,writeFileSync,existsSync} from 'node:fs'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'

const [input,form,key]=process.argv.slice(2)
assert(input&&form&&key&&!existsSync(form)&&!existsSync(key),'Use an acceptance file and two fresh output paths')
const {questions,docs}=JSON.parse(readFileSync(input))
assert(questions.length>0&&docs.length>0)
const list=[],answers={}
for(const q of questions){
  const id=randomUUID()
  const order=randomInt(2)?['on','off']:['off','on']
  answers[id]=order
  list.push({id,q:q.q,options:order.map(k=>({text:q[k].text,
    sources:q[k].sources.map(({doc,locator,body})=>({doc,locator,body}))}))})
}
for(let i=list.length-1;i>0;i--){
  const j=randomInt(i+1)
  ;[list[i],list[j]]=[list[j],list[i]]
}
const packet={list,docs:docs.map(d=>d.body)}
const ref=createHash('sha256').update(JSON.stringify(packet)).digest('hex')
const template=readFileSync(fileURLToPath(new URL('./compare-blind.html',import.meta.url)),'utf8')
writeFileSync(form,template.replace('__PACKET__',()=>JSON.stringify({...packet,ref}).replaceAll('<','\\u003c')),{flag:'wx'})
writeFileSync(key,JSON.stringify({ref,answers},null,2),{flag:'wx'})
