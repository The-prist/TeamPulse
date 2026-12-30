import {strict as assert} from 'node:assert'
const base='http://127.0.0.1:18086/api/v1'
let token,model,step
async function api(path,body){
 step=path.split('/').at(-1)
 const headers={'Content-Type':'application/json'}
 if(token)headers.Authorization='Bearer '+token
 if(model)headers['X-TeamPulse-Model']=model
 const response=await fetch(base+path,{headers,method:body?'POST':'GET',body:body?JSON.stringify(body):undefined,redirect:'error',signal:AbortSignal.timeout(130000)})
 if(!response.ok)throw Error('HTTP '+response.status)
 const data=await response.json()
 assert(data.code===0)
 return data.data
}
try{
 const user=await api('/auth/login',{username:'stageadmin',password:process.env.STAGE_ADMIN_PASSWORD})
 token=user.token
 const info=await api('/library')
 assert(info.model==='deepseek-flash'&&info.localModel==='qwen2.5-0.5b-instruct')
 const root='/library/p'+user.userId
 const ids=(await api(root)).filter(r=>r.kind!=='folder'&&r.name.startsWith('云端演练-')).map(r=>r.id)
 assert(ids.length>=3)
 for(const i of [0,1,2,3,4,5]){
   model=i%2===1?info.localModel:info.model
   const chat=await api('/library/chat',{question:'请只回复 OK。',context:''})
   assert(chat.engine===info.localModel&&chat.text.trim().length>0)
   const ans=await api(root+'/generate',{ids:[ids[i%3]],mode:'ask',query:'会议地点',useModel:false,hybrid:true,graph:true})
   console.log(i+1,model,'->',chat.engine,ans.retrieval)
   assert(ans.retrieval.includes('联合检索')&&ans.sources.length>0&&ans.text.includes('行政楼'))
 }
}catch(e){console.log('FAIL at',step,e.name,/^HTTP \d+$/.test(e.message)?e.message:'');process.exitCode=1}
