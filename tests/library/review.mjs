// Run from TeamPulse with node tests/library/review.mjs [results.json] [review.html].
// The raw evaluation results stay outside the distributable HTML.
import {createHash,randomInt} from 'node:crypto'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'

const root=fileURLToPath(new URL('../../',import.meta.url))
const source=resolve(root,process.argv[2] || 'acceptance-result-1.json')
const dest=resolve(root,process.argv[3] || 'TeamPulse-人工标注.html')
const {docs}=JSON.parse(readFileSync(source,'utf8').replace(/^\uFEFF/,''))
if(!Array.isArray(docs)||!docs.length)throw Error('缺少 docs 样本')
const labels=[...new Set(docs.map(d=>d.expected))].sort((a,b)=>a.localeCompare(b,'zh-CN'))
if(labels.length!==8||!labels.includes('其他资料')||labels.some(x=>typeof x!=='string'||!x.trim()))throw Error('需要含“其他资料”的八个有效类别')
const records=docs.map(d=>{
 if(typeof d.body!=='string'||!d.body.trim())throw Error('样本正文不能为空')
 const body=d.body.replace(/\r\n?/g,'\n')
 const fingerprint=createHash('sha256').update(body,'utf8').digest('hex')
 return {body,fingerprint,predictions:[labels.indexOf(d.rule),labels.indexOf(d.suggested)]}
})
for(let n=records.length-1;n>0;n--){
 const i=randomInt(n+1)
 ;[records[i],records[n]]=[records[n],records[i]]
}
// Separate the evaluation data from the UI to prevent accidental disclosure.
// A standalone file cannot hide predictions from a reader inspecting its source.
const scores=Buffer.from(JSON.stringify(records.map(r=>r.predictions))).toString('base64')
const data={labels,items:records.map(({body,fingerprint})=>({body,fingerprint})),scores}
const safe=JSON.stringify(data).replaceAll('<','\\u003c').replaceAll('>','\\u003e').replaceAll('&','\\u0026')
const template=readFileSync(new URL('./review.template.html',import.meta.url),'utf8')
mkdirSync(dirname(dest),{recursive:true})
writeFileSync(dest,template.replace('/*EMBED_DATA*/',()=>safe),'utf8')
console.log('Generated',dest,'from',source,records.length,'samples',labels.length,'labels')
