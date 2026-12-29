<script setup>
import SourceContext from './SourceContext.vue'
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ArrowUp, Document, Folder, Calendar, EditPen, RefreshLeft, Clock, Minus, Download, Check, Search, List, ArrowDown } from '@element-plus/icons-vue'
import { useAuthStore } from '@/stores/auth'
import http, {tokenStorage} from '@/api/http'
import {command} from './assistantActions'

const auth = useAuthStore(), router = useRouter(), route = useRoute()
const open = ref(false), busy = ref(''), input = ref(''), messages = ref([])
const field = ref(), feed = ref(), launcher = ref(), pending = ref(null)
const mode = ref(route.path==='/u/library'?'docs':'chat'), model = ref(''), useModel = ref(true)
const spaces = ref([]), key = ref(''), files = ref([]), focus = ref('')
const space = computed(()=>spaces.value.find(s=>s.key===key.value))
const picked = ref([]), includeSubfolders=ref(true)
const selected = computed(()=>focus.value==='selection')
const target = computed(()=>files.value.find(f=>f.id===focus.value))
const folder = computed(()=>target.value?.kind==='folder'?target.value:null)
const pathById = computed(()=>{
  const filesById=new Map(files.value.map(f=>[f.id,f]))
  const paths=new Map()
  for(const file of files.value){
    const path=[file.name]
    for(let p=filesById.get(file.parent);p;p=filesById.get(p.parent))path.unshift(p.name)
    paths.set(file.id,path.join(' / '))
  }
  return paths
})
const showScope=ref(false)
const scopeLabel=computed(()=>selected.value?(picked.value.length?'页面已选文件':'当前范围为空'):pathById.value.get(focus.value)||'全部文件')
watch([key,focus,mode],()=>{showScope.value=false})
const docs = computed(()=>{
  const map = new Map(files.value.map(f=>[f.id,f]))
  return files.value.filter(f=>{
    if(f.kind==='folder')return false
    if(selected.value)return picked.value.includes(f.id)
    if(!focus.value)return true
    for(let item=f;item;item=map.get(item.parent))if(item.id===focus.value)return true
    return false
  })
})
const tips = computed(()=>mode.value==='docs' ? [
  [Document,'总结这些文件'],[EditPen,'生成专题报告'],[Search,'语义搜索 '],[Folder,'查找文件 '],[Folder,'新建文件夹 ']
] : [
  [Calendar,'今天的日程'],[Clock,'我的考勤'],[EditPen,'新建日程 明天 14:00 项目复盘'],
  [Document,'记录日志 '],...(auth.hasPerm('attendance:approve')?[[Check,'待审批补卡']]:[[Folder,'我的团队']])
])
let controller
const session = auth.token
const valid = ()=>session===tokenStorage.getToken()
const config = ()=>({silent:true,signal:controller.signal,timeout:140000})
function scroll(){nextTick(()=>{if(feed.value) feed.value.scrollTop=feed.value.scrollHeight})}
function push(message){
  messages.value.push(message)
  if(messages.value.length>40)messages.value.shift()
  scroll()
}
const plan=ref(null)
const preview=ref(null)
const connecting=computed(()=>['正在连接工作空间','正在更新文件列表'].includes(busy.value))
const locked=computed(()=>!!busy.value||!!plan.value||!!pending.value)
watch(()=>[plan.value?.keyword,plan.value?.related],()=>{preview.value=null})
const modelLabel=computed(()=>mode.value==='docs'&&!useModel.value?'原文检索':model.value||'未配置模型')
async function findDocs(term,related=false){
  const q=term.trim().toLowerCase()
  if(!q)return docs.value
  if(related){
    const ids=docs.value.map(f=>f.id)
    if(!ids.length||ids.length>60)throw Error('请选择 1 至 60 份文件进行语义检索。')
    const hits=await http.post('/library/'+key.value+'/semantic',{q,ids},config())
    const byId=new Map(docs.value.map(f=>[f.id,f]))
    return hits.map(hit=>({...byId.get(hit.id),hit}))
  }
  const hits=await http.get('/library/'+key.value+'/search',{...config(),params:{q}})
  const map=new Map(hits.map(h=>[h.id,h]))
  return docs.value.filter(f=>map.has(f.id)||(f.name+' '+f.category).toLowerCase().includes(q))
    .map(f=>({...f,hit:map.get(f.id)}))
}
async function preparePlan(){
  const question=input.value.trim()
  showScope.value=false
  if(!question){
    plan.value={question:'根据当前资料生成专题报告',title:'专题报告',keyword:'',mode:'report',related:false,activity:false}
    return
  }
  await run('正在规划检索步骤',async()=>{
    const r=useModel.value?await http.post('/library/plan',{question},config()):{
      title:question,keyword:question.match(/「([^」]+)」/)?.[1]||'',mode:question.includes('报告')?'report':question.includes('总结')?'summary':'ask',
      activity:/日程|日志/.test(question),modelPlanned:false
    }
    plan.value={...r,question,related:false}
    scroll()
  })
}
async function planMatches(p){
  await setFilesAfterWrite()
  if(focus.value&&!selected.value&&!target.value)throw Error('目录已改变，请重新选择。')
  if(selected.value&&docs.value.length!==picked.value.length)throw Error('选中的文件有变动，请重新选择。')
  return findDocs(p.keyword,p.related)
}
async function previewMatches(){
  const p=plan.value
  if(!p||busy.value)return
  preview.value=null
  await run('正在核对命中范围',async()=>{
    const matches=await planMatches(p)
    preview.value=matches.map(f=>({id:f.id,revision:f.revision,path:pathById.value.get(f.id),locator:f.hit?.locator}))
  })
}
async function executePlan(){
  const p=plan.value
  if(!p||busy.value)return
  const confirmed=preview.value
  plan.value=null
  input.value=''
  push({me:true,text:p.title.trim()||p.question})
  const total=p.activity?3:2
  await run('1 / '+total+'  检索资料',async()=>{
    const found=await planMatches(p)
    if(confirmed&&(confirmed.length!==found.length||found.some(f=>!confirmed.some(s=>s.id===f.id&&s.revision===f.revision&&s.path===pathById.value.get(f.id))))){
      plan.value=p
      throw Error('命中文件或版本已变化，请重新预览后执行。')
    }
    if(!found.length||found.length>60)throw Error('找到 '+found.length+' 份资料，请调整关键词或选择 1 至 60 份文件。')
    push({text:'检索到 '+found.length+' 份资料，正在'+({ask:'核对答案',summary:'整理摘要',report:'编写报告'})[p.mode]+'。'})
    const ids=found.map(f=>f.id),base='/library/'+key.value
    busy.value='2 / '+total+'  分析 '+ids.length+' 份文件'
    const r=await http.post(base+'/generate',{ids,mode:p.mode,query:p.title,graph:true,hybrid:true,useModel:useModel.value},config())
    if(p.activity){
      busy.value='3 / 3  核对关联日程与日志'
      const lines=await http.post(base+'/activity',ids,config())
      r.text+='\n\n## 本人关联的日程与日志\n'+(lines.join('\n')||'未找到本人在此空间关联的日程或日志。')
    }
    push({...r,space:key.value,location:space.value.name+' · '+ids.length+' 份资料',saveAt:space.value.name+' / '+(folder.value?.name||'根目录'),
      parent:folder.value?.id||'',report:p.mode==='report',download:true,savable:p.mode!=='ask'})
  })
}

function reset(){plan.value=null;messages.value=[];pending.value=null;input.value='';showScope.value=false}
function close(){open.value=false;nextTick(()=>launcher.value?.focus())}
onBeforeUnmount(()=>controller?.abort())
async function run(label,fn){
  if(busy.value)return
  if(!valid()){reset();push({text:'登录账号已变更，请刷新页面。'});return}
  busy.value=label
  controller=new AbortController()
  scroll()
  try{await fn()}catch(e){
    if(!controller.signal.aborted)push({text:e.response?.data?.message||e.message||'操作未完成，请稍后再试。',error:true})
  }finally{busy.value='';scroll()}
}
async function loadFiles(){
  files.value=[]
  picked.value=[];includeSubfolders.value=true
  focus.value=''
  files.value=await http.get('/library/'+key.value,config())
}
async function show(){
  open.value=true
  showScope.value=false
  if(!plan.value&&!pending.value&&!busy.value)await run('正在连接工作空间',async()=>{
    const data=await http.get('/library',config())
    spaces.value=data.spaces
    model.value=data.model
    if(!model.value)useModel.value=false
    const context={}
    window.dispatchEvent(new CustomEvent('tp:assistant-context',{detail:context}))
    const desired=context.key||key.value
    const prior=focus.value
    key.value=data.spaces.find(s=>s.key===desired)?.key||data.spaces[0].key
    await loadFiles()
    if(context.pending){
      mode.value='docs';focus.value='selection';picked.value=[]
      throw Error('文件列表还在加载，请等检索完成后重新打开助手。')
    }
    if(context.key===key.value){
      mode.value='docs'
      includeSubfolders.value=context.deep!==false
      picked.value=context.ids
      focus.value=picked.value.length||context.restricted?'selection':context.parent
    }else if(key.value===desired&&files.value.some(f=>f.id===prior))focus.value=prior
  })
  nextTick(()=>field.value?.focus({preventScroll:true}))
  scroll()
}
function setMode(next){
  if(next===mode.value)return
  mode.value=next
  if(next==='chat'){key.value=spaces.value[0]?.key||'';focus.value='';picked.value=[]}
  if(next==='docs')run('正在更新文件列表',async()=>{
    const prev=focus.value
    await loadFiles()
    if(files.value.some(f=>f.id===prev))focus.value=prev
  })
}
function choose(text){
  input.value=text
  if(text.endsWith(' ')||text.startsWith('新建日程'))field.value?.focus()
  else send()
}
function suggest(action){
  pending.value=action
  scroll()
}
function cancel(){
  pending.value=null
  push({text:'已取消，未写入数据。'})
}
async function commit(){
  if(!pending.value||busy.value)return
  const a=pending.value
  pending.value=null
  await run('正在保存',async()=>{
    const opts={...config(),params:a.params}
    if(a.payload instanceof FormData)opts.headers={'Content-Type':'multipart/form-data'}
    if(a.method==='put')await http.put(a.path,a.payload,opts)
    else await http.post(a.path,a.payload,opts)
    if(!valid())return
    const library=a.route==='/u/library'
    const dest=library?{path:a.route,query:{team:key.value.startsWith('t')?key.value.slice(1):undefined}}:a.route
    push({text:a.label+'成功。',route:dest})
    window.dispatchEvent(new CustomEvent('tp:assistant-saved',{detail:{path:a.route,key:key.value}}))
    if(library)await setFilesAfterWrite()
  })
}
async function setFilesAfterWrite(){
  files.value=await http.get('/library/'+key.value,config())
}
function citedText(m){
  if(!m.sources?.length)return m.text
  const lines=m.sources.map((s,i)=>'['+(i+1)+'] '+s.name+' v'+s.revision+' · '+s.locator+'  '+s.body)
  return m.text+'\n\n## 引用原文\n'+lines.join('\n')
}
function saveResult(m){
  const name=(m.report?'专题报告':'文件摘要')+'-'+Date.now()+'.md'
  const data=new FormData()
  data.append('file',new Blob([citedText(m)],{type:'text/markdown'}),name)
  suggest({label:'保存到文件空间',text:m.saveAt+' / '+name,path:'/library/'+m.space+'/upload',
    params:{parent:m.parent},payload:data,route:'/u/library'})
}
function download(m){
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([citedText(m)],{type:'text/markdown;charset=utf-8'}))
  a.download=m.report?'专题报告.md':'助手回复.md'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}
function onEnter(e){
  if(e.isComposing||e.keyCode===229)return
  e.preventDefault()
  send()
}
function send(){
  const q=input.value.trim()
  if(!q||busy.value||pending.value||plan.value)return
  showScope.value=false
  const history=messages.value.filter(m=>m.chat).slice(-4).map(m=>m.chat).join('\n').slice(-1600)
  input.value=''
  push({me:true,text:q})
  run('正在处理',async()=>{
    if(!space.value&&/文件夹/.test(q))throw Error('请重新连接文件空间。')
    const response=await command(q,auth,space.value,mode.value==='docs'?folder.value:null,config())
    if(response){
      if(response.action)suggest({...response.action,text:response.text})
      else push(response)
      return
    }
    const search=q.match(/^(?:帮我)?(?:语义搜索|语义检索|查找|搜索|找一下|找(?!回))(?:文件)?[：:\s]*(.*)$/)
    const fileIntent=/^(?:帮我|请)?(?:总结|概括|生成.*报告|分类建议|给出分类|归类|文件摘要)/.test(q)
    if(mode.value==='chat'&&fileIntent){
      mode.value='docs'
      await loadFiles()
      input.value=q
      push({text:'请核对上方资料范围，再发送一次。'})
      return
    }
    if(mode.value==='chat'&&!search&&!fileIntent){
      if(!model.value)throw Error('未配置对话模型，可使用业务指令或切换到问文件。')
      busy.value='正在思考'
      const r=await http.post('/library/chat',{question:q,context:history},config())
      push({...r,chat:'用户：'+q+'\n助手：'+r.text,download:true})
      return
    }
    if(!space.value)throw Error('未连接文件空间，请收起后重新打开。')
    mode.value='docs'
    await setFilesAfterWrite()
    if(focus.value&&!selected.value&&!target.value){focus.value='selection';picked.value=[];throw Error('所选资料已变更，请重新选择。')}
    const location=space.value.name+' / '+scopeLabel.value
    if(search){
      const term=search[1].trim().toLowerCase()
      const matches=await findDocs(term,/^(?:帮我)?语义/.test(q))
      push({text:location+'\n找到 '+matches.length+' 份文件'+(matches.length>20?'，仅显示前 20 份':''),
        matches:matches.slice(0,20),space:key.value})
      return
    }
    const op=/分类建议|给出分类|归类/.test(q)?'classify':/生成.*报告/.test(q)?'report':/^(帮我|请)?(总结|概括|文件摘要)/.test(q)?'summary':'ask'
    const chosen=docs.value
    if(selected.value&&chosen.length!==picked.value.length)throw Error('选中的文件有变动，请重新选择。')
    if(!chosen.length||chosen.length>60)throw Error('请在「问文件」中选择含 1 至 60 份文档的范围。')
    if(op==='classify'&&(chosen.length!==1||!useModel.value))throw Error('请在「问文件」中选择一份文件并启用模型，再发送「分类建议」。')
    busy.value='正在阅读 '+chosen.length+' 份文件'
    const req={ids:chosen.map(f=>f.id),mode:op,query:q.slice(0,300),graph:true,hybrid:true,useModel:useModel.value}
    const r=await http.post('/library/'+key.value+'/generate',req,config())
    push({...r,location,space:key.value,saveAt:space.value.name+' / '+(folder.value?.name||'根目录'),parent:folder.value?.id||'',download:true,report:op==='report',
      savable:op==='summary'||op==='report'})
    if(op==='classify'&&chosen[0].editable&&r.text.length<=24){
      suggest({label:'应用分类',text:chosen[0].name+' → '+r.text,method:'put',
        path:'/library/'+key.value+'/'+chosen[0].id,payload:{category:r.text},route:'/u/library'})
    }
  })
}
</script>
<template>
  <button v-if="!open" ref="launcher" class="launch" aria-label="打开 AI 助手" @click="show">
    <svg viewBox="0 0 32 32" aria-hidden="true"><path d="M2 17h6l4-11 6 20 4-12 2 3h6"/><path d="M25 3v6m-3-3h6"/></svg>
    AI 助手
  </button>
  <section v-else class="assistant" role="dialog" aria-label="TeamPulse 智能助手" @keydown.esc="close">
    <header>
      <svg viewBox="0 0 32 32" aria-hidden="true"><path d="M2 17h6l4-11 6 20 4-12 2 3h6"/><path d="M25 3v6m-3-3h6"/></svg>
      <strong>TeamPulse 助手</strong>
      <button aria-label="清空对话" title="清空对话" :disabled="!!busy" @click="reset"><el-icon><RefreshLeft/></el-icon></button>
      <button aria-label="收起助手" title="收起" @click="close"><el-icon><Minus/></el-icon></button>
    </header>
    <nav aria-label="助手模式">
      <button v-for="item in [['chat','对话'],['docs','问文件']]" :key="item[0]" :aria-pressed="mode===item[0]" :disabled="locked" @click="setMode(item[0])">{{item[1]}}</button>
      <small :title="modelLabel">{{modelLabel}}</small>
    </nav>
    <div v-if="mode==='docs'&&!plan&&!connecting" class="scope">
      <select v-model="key" aria-label="选择空间" :title="space?.name" :disabled="locked" @change="run('正在更新文件列表',loadFiles)">
        <option v-for="s in spaces" :key="s.key" :value="s.key">{{s.name}}</option>
      </select>
      <select v-model="focus" aria-label="选择资料" :disabled="locked" :title="scopeLabel">
        <option value="">全部文件</option>
        <option v-if="picked.length||selected" value="selection">{{picked.length?'页面已选文件':'当前范围为空'}}</option>
        <option v-for="f in files" :key="f.id" :value="f.id">{{f.kind==='folder'?'目录 · ':''}}{{pathById.get(f.id)}}</option>
      </select>
      <div class="scope-info">
        <button class="scope-toggle" :aria-expanded="showScope" :disabled="locked" @click="showScope=!showScope">
          <el-icon><List/></el-icon><span>{{docs.length}} 份文件{{selected&&!includeSubfolders?'，仅本级':target&&target.kind!=='folder'?'':'，含子目录'}}</span><el-icon><ArrowDown/></el-icon>
        </button>
        <label><input v-model="useModel" type="checkbox" :disabled="!model||locked">使用模型</label>
      </div>
      <div v-if="showScope" class="paths" aria-label="当前范围内的资料">
        <small v-if="!docs.length">当前范围没有可读文件，可换个目录或先上传资料。</small>
        <button v-for="f in docs" :key="f.id" :disabled="locked" @click="focus=f.id;showScope=false;field?.focus()">
          <el-icon><Document/></el-icon>{{pathById.get(f.id)}}
        </button>
      </div>
    </div>
    <div ref="feed" class="feed" role="log" aria-live="polite">
      <div v-if="!messages.length&&!plan&&!connecting" class="intro">
        <h2>{{mode==='docs'?'想从资料里了解什么？':'今天想处理什么？'}}</h2>
        <p>{{mode==='docs'?'点开文件数量可核对范围。提问后可以查看引用原文。':'查询工作安排，或者起草日程和日志。写入前会请你确认。'}}</p>
        <button v-for="[icon,label] in tips" :key="label" :disabled="locked" @click="choose(label)">
          <el-icon><component :is="icon"/></el-icon>{{label}}
        </button>
      </div>
      <article v-for="(m,i) in messages" :key="i" :class="{me:m.me,error:m.error}">
        <small v-if="m.location">{{m.location}}</small>
        <div class="body">{{m.text}}</div>
        <details v-if="m.sources?.length">
          <summary>查看 {{m.sources.length}} 条原文依据</summary>
          <p v-for="(s,j) in m.sources" :key="j"><b>[{{j+1}}] {{s.name}} · {{s.locator}} · v{{s.revision}}</b><br>
          <small>{{m.reasons?.[j]}}</small><br>{{s.body}}<br>
          <SourceContext :source="s" :space="m.space"/></p>
        </details>
        <button v-for="f in m.matches" :key="f.id" class="link" :disabled="locked||key!==m.space" @click="mode='docs';focus=f.id;field.focus()">{{(key===m.space&&pathById.get(f.id))||f.name}} · {{f.hit?.locator||f.category}} · 选用</button>
        <div v-if="m.engine||m.route||m.download" class="tools">
          <small>{{m.retrieval}} {{m.engine}}</small>
          <button v-if="m.route" @click="router.push(m.route);close()">前往查看</button>
          <button v-if="m.savable" :disabled="!!pending||!!plan||!!busy||m.space!==key" @click="saveResult(m)">存到文件空间</button>
          <button v-if="m.download" title="下载 Markdown" aria-label="下载回复" @click="download(m)"><el-icon><Download/></el-icon></button>
        </div>
      </article>
      <p v-if="busy" role="status">{{busy}}…</p>
    </div>
    <div v-if="plan" class="confirm steps">
      <b>{{plan.modelPlanned?'模型规划':'任务预览'}}</b>
      <div class="scope-name">{{space?.name}} / {{scopeLabel}}（{{docs.length}} 份）</div>
      <fieldset :disabled="!!busy">
        <legend>1　检索资料</legend>
        <label>关键词<input v-model="plan.keyword" maxlength="120" placeholder="留空使用全部所选资料"></label>
        <label><input type="checkbox" v-model="plan.related" :disabled="!plan.keyword.trim()">按含义检索关键词</label>
        <div v-if="preview" class="paths">
          <strong>命中 {{preview.length}} 份文件</strong>
          <div v-for="f in preview" :key="f.id">{{f.path}} {{f.locator}}</div>
          <small v-if="!preview.length||preview.length>60">调整关键词，使结果在 1 至 60 份之间。</small>
        </div>
      </fieldset>
      <fieldset :disabled="!!busy">
        <legend>2　分析与输出</legend>
        <label>方式<select v-model="plan.mode"><option value="ask">问答</option><option value="summary">摘要</option><option value="report">报告</option></select></label>
        <label>主题<input v-model="plan.title" maxlength="300"></label>
        <label><input type="checkbox" v-model="plan.activity">附上本人关联日程与日志</label>
      </fieldset>
      <div class="tools">
        <button :disabled="!!busy" @click="plan=null">取消</button>
        <button :disabled="!!busy" @click="previewMatches">预览命中</button>
        <button class="primary" :disabled="!!busy" @click="executePlan">执行计划</button>
      </div>
    </div>
    <div v-else-if="pending" class="confirm">
      <b>确认{{pending.label}}？</b>
      <div class="body">{{pending.text}}</div>
      <div class="tools"><button @click="cancel">取消</button><button class="primary" @click="commit">确认{{pending.label}}</button></div>
    </div>
    <footer v-else>
      <div v-if="messages.length" class="quick">
        <button v-for="[,label] in tips" :key="label" :disabled="!!busy" @click="choose(label)">{{label}}</button>
      </div>
      <div class="composer">
        <textarea v-model="input" ref="field" aria-label="输入消息" :maxlength="mode==='docs'?300:1000" rows="2"
          :placeholder="mode==='docs'?'输入资料问题或指令…':'问问题，或输入「新建日程」…'"
          @keydown.enter.exact="onEnter"></textarea>
        <button class="primary" :disabled="!input.trim()||!!busy" aria-label="发送消息" @click="send"><el-icon><ArrowUp/></el-icon></button>
      </div>
      <div class="composer-hint">
        <button v-if="mode==='docs'" class="plan" :disabled="!!busy" @click="preparePlan"><el-icon><List/></el-icon>规划多步任务</button>
        <small>Enter 发送 · Shift + Enter 换行</small>
      </div>
    </footer>
  </section>
</template>
<style scoped>
.launch,.assistant{
  --ink:#14344a;--action:#0b716c;--line:#d8e4ed;--paper:#fff;--wash:#f5f9fc;--tint:#e6f5f1;
  position:fixed;right:22px;bottom:calc(22px + env(safe-area-inset-bottom));z-index:1990;
  font:14px/1.6 "Microsoft YaHei UI","PingFang SC",sans-serif;box-sizing:border-box
}
html.dark .assistant{
  --ink:#e2edf6;--action:#78dfcf;--line:#344555;--paper:#17212c;--wash:#111a24;--tint:#163a3f
}
.launch,.assistant button{
  cursor:pointer;border:0;display:inline-flex;align-items:center;justify-content:center;gap:7px;font:inherit
}
.launch{
  height:46px;padding:0 18px 0 12px;border-radius:24px;background:var(--ink);color:white;
  box-shadow:0 5px 16px #0b356337;font-weight:600
}
.launch:hover{background:#174867}
svg{width:27px;height:27px;fill:none;stroke:#76f1cf;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round}
.assistant{
  display:flex;flex-direction:column;width:min(428px,calc(100vw - 38px));height:min(704px,calc(100dvh - 44px - env(safe-area-inset-bottom)));
  background:var(--paper);color:var(--ink);border:1px solid var(--line);border-radius:18px;
  box-shadow:0 16px 54px #092a5338;overflow:hidden
}
.assistant button{background:none;color:var(--action);padding:6px 8px;border-radius:7px}
.assistant button:hover:not(:disabled){background:var(--tint)}
.assistant button:disabled{opacity:.57;cursor:default}
.assistant :focus-visible,.launch:focus-visible{outline:2px solid #298ad1;outline-offset:-2px}
.assistant .el-icon{font-size:17px;flex:none}
header,nav,.tools,.composer,.quick,.scope-info,.composer-hint{display:flex;align-items:center;gap:6px}
header,nav,.scope,footer{flex:none}
header{background:#14344a;color:#fff;padding:11px 14px 11px 18px}
header strong{font-size:16px;flex:1;margin-left:4px}
.assistant header button{color:white}
.assistant header button:hover:not(:disabled){background:#ffffff20}
nav{padding:0 16px;border-bottom:1px solid var(--line)}
.assistant nav button{color:var(--tp-text-muted);padding:9px 12px;border-bottom:2px solid transparent;border-radius:0}
.assistant nav [aria-pressed=true]{color:var(--action);border-bottom-color:currentColor;font-weight:600}
small,label{font-size:12px;color:var(--tp-text-muted)}
nav small,.tools small{overflow:hidden;white-space:nowrap;text-overflow:ellipsis;flex:1;min-width:0}
nav small{text-align:right}
.scope{display:grid;grid-template-columns:minmax(0,40%) minmax(0,1fr);gap:6px 8px;padding:12px 16px 6px;border-bottom:1px solid var(--line)}
select,.confirm input:not([type=checkbox]){
  min-width:0;font:inherit;font-size:13px;background:var(--paper);color:var(--ink);
  border:1px solid var(--line);padding:7px;border-radius:7px;text-overflow:ellipsis
}
.scope-info,.scope .paths{grid-column:1/-1}
.scope-info,.composer-hint{justify-content:space-between}
.assistant .scope-toggle{font-size:12px;padding:4px 0;gap:5px}
.scope-toggle .el-icon:last-child{font-size:12px}
.scope-toggle[aria-expanded=true] .el-icon:last-child{transform:rotate(180deg)}
.paths{overflow:auto;overscroll-behavior:contain;max-height:min(17dvh,122px);font-size:13px;overflow-wrap:anywhere;background:var(--wash);padding:6px 8px;border-radius:6px}
.paths strong{color:var(--action)}
.assistant .paths button{width:100%;justify-content:flex-start;text-align:left;color:var(--ink)}
.paths button .el-icon{color:var(--action)}
label{display:flex;align-items:center;gap:5px;cursor:pointer}
input[type=checkbox]{margin:0;width:15px;height:15px;accent-color:#0b716c}
.feed{overflow:auto;overscroll-behavior:contain;flex:1;min-height:0;padding:14px 18px;overflow-wrap:anywhere;background:var(--wash)}
.intro{padding:5px 3px}
h2{font-size:19px;line-height:1.5;margin:0}
p{margin:8px 0 12px;color:var(--tp-text-muted)}
.assistant .intro button{display:flex;text-align:left;justify-content:start;width:100%;padding:8px 2px;border-bottom:1px solid var(--line);border-radius:0;color:var(--ink);gap:12px}
.intro .el-icon{color:var(--action)}
article{margin:0 0 16px}
.body{white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.75}
.me{margin-left:auto;border-radius:14px 14px 3px 14px;background:var(--tint);padding:8px 13px;width:fit-content;max-width:85%}
.error{color:var(--el-color-danger)}
details,.tools,.link{font-size:12px;margin-top:8px}
details{background:var(--paper);border-left:3px solid var(--action);padding:8px 12px}
details p{font-size:13px;border-top:1px solid var(--line);padding-top:8px}
summary{color:var(--action);cursor:pointer;font-weight:600}
.assistant .link{display:flex;font-size:13px;text-align:left}
.tools{justify-content:flex-end}
.confirm,footer{padding:10px 16px 12px;border-top:1px solid var(--line)}
.confirm{max-height:65%;overflow:auto;overscroll-behavior:contain;overflow-wrap:anywhere}
.steps{max-height:calc(100% - 155px);flex:none}
.scope-name{font-size:13px;color:var(--tp-text-muted);margin-bottom:8px}
fieldset{border:0;padding:0;margin:0 0 10px;min-width:0}
legend{padding:0;font-weight:600;color:var(--action);font-size:13px}
.confirm label{margin:8px 0;gap:8px;font-size:13px}
.confirm label>input:not([type=checkbox]),.confirm select{flex:1}
.confirm .body{margin-top:6px}
.confirm .tools{position:sticky;bottom:-12px;background:var(--paper);padding:10px 0;border-top:1px solid var(--line);font-size:14px}
.assistant .plan{font-size:12px;padding:5px 2px;gap:5px}
.quick{overflow-x:auto;white-space:nowrap;font-size:12px;margin-bottom:6px}
.quick button{flex-shrink:0}
.composer{padding:7px;border:1px solid var(--tp-border-strong);border-radius:12px;align-items:flex-end}
.composer:focus-within{border-color:var(--action);box-shadow:0 0 0 2px var(--tint)}
textarea{background:transparent;resize:none;flex:1;min-width:0;border:0;color:inherit;font:inherit;padding:2px 6px}
textarea::placeholder{color:var(--tp-text-muted)}
.assistant textarea:focus-visible{outline:none}
.assistant .primary{color:white;background:#0b716c;padding:7px 12px}
.assistant .primary:hover:not(:disabled){background:#075853}
.composer .primary{height:34px;width:34px;border-radius:10px}
footer small{margin-left:auto;font-size:11px}
.composer-hint{margin-top:4px}
@media(max-width:520px){
  .assistant,.launch{right:10px;bottom:calc(10px + env(safe-area-inset-bottom))}
  .assistant{width:calc(100vw - 20px);height:min(704px,calc(100dvh - 20px - env(safe-area-inset-bottom) - env(safe-area-inset-top)))}
  footer small{display:none}
  .scope,footer,.confirm{padding-inline:12px}
}
@media(max-height:595px){
  .assistant{overflow-y:auto;overscroll-behavior:contain}
  header{padding-block:5px}
  .assistant nav button{padding-block:4px}
  .scope,footer{padding-block:4px}
  .feed{flex:1 0 90px;min-height:90px}
  .confirm{flex:none;max-height:none}
  .quick,footer small{display:none}
  textarea{max-height:42px}
}
</style>
