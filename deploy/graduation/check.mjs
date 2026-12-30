import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
const base='http://127.0.0.1:18086',pwd=process.env.STAGE_ADMIN_PASSWORD
assert(pwd?.trim(),'Missing STAGE_ADMIN_PASSWORD')
let token,step='start'
async function api(url,data){
 step=url.split('?')[0]
 const headers=token?{Authorization:'Bearer '+token}:{}
 const form=data instanceof FormData
 if(data&&!form)headers['Content-Type']='application/json'
 const res=await fetch(base+'/api/v1'+url,{method:data?'POST':'GET',headers,body:form?data:JSON.stringify(data),redirect:'error',signal:AbortSignal.timeout(45000)})
 if(!res.ok)throw Error('HTTP '+res.status)
 if(url.endsWith('/download'))return res.text()
 const json=await res.json()
 if(json.code!==0)throw Error('code '+json.code)
 return json.data
}
try{
 const page=await fetch(base+'/u/library',{redirect:'error',signal:AbortSignal.timeout(45000)})
 assert((await page.text()).match(/\/assets\/index-[\w-]+\.js/))
 assert.equal((await fetch(base+'/api/v1/library',{redirect:'error',signal:AbortSignal.timeout(45000)})).status,401)
 const u=await api('/auth/login',{username:'stageadmin',password:pwd})
 token=u.token
 assert(token&&u.userId)
 const info=await api('/library')
 const root='/library/p'+u.userId
 assert(info.spaces.some(s=>root.endsWith('/'+s.key)))
 const before=(await api(root)).filter(d=>d.name.startsWith('云端演练-')&&d.kind!=='folder')
 for(const f of before)assert((await api(root+'/'+f.id+'/download')).includes('行政楼三层第二会议室'))
 const key=randomUUID().slice(0,8)
 const first=await api(root+'/folder?name='+encodeURIComponent('演练资料-'+key),{})
 const parent=await api(root+'/folder?parent='+first+'&name='+encodeURIComponent('附件'),{})
 const text='云端演练记录 '+key+'\n会议地点为行政楼三层第二会议室。'
 const body=new FormData()
 body.set('file',new Blob([text],{type:'text/plain'}),'云端演练-'+key+'.txt')
 body.set('tag','演练'+key)
 const id=await api(root+'/upload?parent='+parent,body)
 const file=(await api(root)).find(f=>f.id===id)
 assert(file&&file.parent===parent)
 for(const term of ['#演练'+key,'行政楼三层第二会议室']) assert((await api(root+'/search?q='+encodeURIComponent(term))).some(f=>f.id===id))
 const sources=await api(root+'/passages',[id])
 assert(sources.some(s=>s.body.includes('行政楼三层第二会议室')))
 const report=await api(root+'/generate',{ids:[id],expected:[{id,revision:file.revision,tagVersion:file.tagVersion}],mode:'report',query:'云端演练',graph:false,useModel:false,hybrid:false})
 assert(report.sources.length>0&&report.text.includes('行政楼三层第二会议室'))
 assert.equal(await api(root+'/'+id+'/download'),text)
 const upload=(bytes,ext)=>{
   const form=new FormData()
   form.set('file',new Blob([bytes]),key+'.'+ext)
   return api(root+'/upload?parent='+parent,form)
 }
 for (const ext of ['png','jpg','pdf']){
   const bytes=readFileSync(new URL('./samples/scan.'+ext,import.meta.url))
   const scan=await upload(bytes,ext)
   const parts=await api(root+'/passages',[scan])
   assert(parts.some(p=>p.body.includes('知识图谱')&&p.entities.includes('人工智能')))
   const loc=ext==='pdf'?'第1页 OCR':'图片 OCR'
   assert(parts.every(p=>p.locator.includes(loc)))
   const hits=await api(root+'/search?q='+encodeURIComponent('知识图谱'))
   assert(hits.some(p=>p.id===scan&&p.locator.includes(loc)))
   const r=await api(root+'/generate',{ids:[scan],mode:'ask',query:'知识图谱',useModel:false,graph:true})
   assert(r.sources[0]?.id===scan&&r.sources[0].locator.includes(loc))
   assert(r.text.includes('知识图谱')&&r.text.includes('[1]'))
   console.log('PASS',ext,loc,'search and citation')
 }
 await assert.rejects(upload(Buffer.from([0,1,2]),'png'),/HTTP 400/)
 await assert.rejects(upload(readFileSync(new URL('./samples/scan.png',import.meta.url)),'jpg'),/HTTP 400/)
 console.log('PASS SPA, 401, login, folder upload, tags, text, passages, local report, download, invalid scans; prior intact:',before.length)
}catch(e){console.log('FAILED',step,e.name,/^(HTTP |code )\d+$/.test(e.message)?e.message:'',e.stack?.match(/check.mjs:\d+/)?.[0]??'');process.exitCode=1}
