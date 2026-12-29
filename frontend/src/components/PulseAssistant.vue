<script setup>
import { computed, nextTick, onBeforeUnmount, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ArrowUp, Document, Folder, Calendar, EditPen, RefreshLeft, Clock, Minus, Download, Check } from '@element-plus/icons-vue'
import { useAuthStore } from '@/stores/auth'
import http, {tokenStorage} from '@/api/http'
import {command} from './assistantActions'

const auth = useAuthStore(), router = useRouter(), route = useRoute()
const open = ref(false), busy = ref(''), input = ref(''), messages = ref([])
const field = ref(), feed = ref(), launcher = ref(), pending = ref(null)
const mode = ref(route.path==='/u/library'?'docs':'chat'), model = ref(''), useModel = ref(true)
const spaces = ref([]), key = ref(''), files = ref([]), focus = ref('')
const space = computed(()=>spaces.value.find(s=>s.key===key.value))
const picked = ref([])
const selected = computed(()=>focus.value==='selection')
const target = computed(()=>files.value.find(f=>f.id===focus.value))
const folder = computed(()=>target.value?.kind==='folder'?target.value:null)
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
  [Document,'总结这些文件'],[EditPen,'生成专题报告'],[Folder,'查找文件 '],[Folder,'新建文件夹 ']
] : [
  [Calendar,'今天的日程'],[Clock,'我的考勤'],[EditPen,'新建日程 明天 14:00 项目复盘'],
  [Document,'记录日志 '],...(auth.hasPerm('attendance:approve')?[[Check,'待审批补卡']]:[[Folder,'我的团队']])
])
let controller
const session = auth.token
const valid = ()=>session===tokenStorage.getToken()
const config = ()=>({silent:true,signal:controller.signal,timeout:85000})
function scroll(){nextTick(()=>{if(feed.value) feed.value.scrollTop=feed.value.scrollHeight})}
function push(message){
  messages.value.push(message)
  if(messages.value.length>40)messages.value.shift()
  scroll()
}
function reset(){messages.value=[];pending.value=null;input.value=''}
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
  picked.value=[]
  focus.value=''
  files.value=await http.get('/library/'+key.value,config())
}
async function show(){
  open.value=true
  if(!pending.value&&!busy.value)await run('正在连接工作空间',async()=>{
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
    if(context.key===key.value){
      mode.value='docs'
      picked.value=context.ids
      focus.value=picked.value.length?'selection':context.parent
    }else if(key.value===desired&&files.value.some(f=>f.id===prior))focus.value=prior
  })
  nextTick(()=>field.value?.focus())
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
function saveResult(m){
  const name=(m.report?'专题报告':'文件摘要')+'-'+Date.now()+'.md'
  const data=new FormData()
  data.append('file',new Blob([m.text],{type:'text/markdown'}),name)
  suggest({label:'保存到文件空间',text:m.saveAt+' / '+name,path:'/library/'+m.space+'/upload',
    params:{parent:m.parent},payload:data,route:'/u/library'})
}
function download(m){
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([m.text],{type:'text/markdown;charset=utf-8'}))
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
  if(!q||busy.value||pending.value)return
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
    const search=q.match(/^(?:帮我)?(?:查找|搜索|找一下|找)(?:文件)?[：:\s]*(.*)$/)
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
    const previous=target.value
    await setFilesAfterWrite()
    if(focus.value&&!selected.value&&!target.value){focus.value='';throw Error('所选资料已变更，请重新选择。')}
    const location=space.value.name+' / '+(selected.value?'页面已选文件':previous?.name||'全部文件')
    if(search){
      const term=search[1].trim().toLowerCase()
      const matches=docs.value.filter(f=>(f.name+' '+f.category).toLowerCase().includes(term))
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
    const req={ids:chosen.map(f=>f.id),mode:op,query:q.slice(0,300),graph:true,useModel:useModel.value}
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
    <nav>
      <button v-for="item in [['chat','对话'],['docs','问文件']]" :key="item[0]" :aria-pressed="mode===item[0]" :disabled="!!busy||!!pending" @click="setMode(item[0])">{{item[1]}}</button>
      <small :title="model">{{model||'原文检索'}}</small>
    </nav>
    <div v-if="mode==='docs'" class="scope">
      <select v-model="key" aria-label="选择空间" :disabled="!!busy||!!pending" @change="run('正在更新文件列表',loadFiles)">
        <option v-for="s in spaces" :key="s.key" :value="s.key">{{s.name}}</option>
      </select>
      <select v-model="focus" aria-label="选择资料" :disabled="!!busy||!!pending">
        <option value="">全部文件</option>
        <option v-if="picked.length" value="selection">页面已选文件</option>
        <option v-for="f in files" :key="f.id" :value="f.id">{{f.kind==='folder'?'目录 · ':''}}{{f.name}}</option>
      </select>
      <small>{{docs.length}} 份文件，含子目录</small>
      <label><input v-model="useModel" type="checkbox" :disabled="!model||!!busy||!!pending">使用模型</label>
    </div>
    <div ref="feed" class="feed" role="log" aria-live="polite">
      <div v-if="!messages.length" class="intro">
        <h2>{{mode==='docs'?'想从资料里了解什么？':'今天想处理什么？'}}</h2>
        <p>{{mode==='docs'?'选定范围后直接提问，或选择一份文档发送「分类建议」。':'可以问问题、查工作安排，也可以让我帮你创建日程或写日志。'}}</p>
        <button v-for="[icon,label] in tips" :key="label" :disabled="!!busy" @click="choose(label)">
          <el-icon><component :is="icon"/></el-icon>{{label}}
        </button>
      </div>
      <article v-for="(m,i) in messages" :key="i" :class="{me:m.me,error:m.error}">
        <small v-if="m.location">{{m.location}}</small>
        <div class="body">{{m.text}}</div>
        <details v-if="m.sources?.length">
          <summary>查看 {{m.sources.length}} 条原文依据</summary>
          <p v-for="(s,j) in m.sources" :key="j"><b>[{{j+1}}] {{s.name}} · {{s.locator}}</b><br>{{s.body}}</p>
        </details>
        <button v-for="f in m.matches" :key="f.id" class="link" :disabled="!!busy||!!pending||key!==m.space" @click="mode='docs';focus=f.id;field.focus()">{{f.name}} · 选用</button>
        <div v-if="m.engine||m.route||m.download" class="tools">
          <small>{{m.engine}}</small>
          <button v-if="m.route" @click="router.push(m.route);close()">前往查看</button>
          <button v-if="m.savable" :disabled="!!pending||!!busy||m.space!==key" @click="saveResult(m)">存到文件空间</button>
          <button v-if="m.download" title="下载 Markdown" aria-label="下载回复" @click="download(m)"><el-icon><Download/></el-icon></button>
        </div>
      </article>
      <p v-if="busy" role="status">{{busy}}…</p>
    </div>
    <div v-if="pending" class="confirm">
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
      <small>Enter 发送 · Shift + Enter 换行</small>
    </footer>
  </section>
</template>
<style scoped>
.launch,.assistant{position:fixed;right:22px;bottom:calc(22px + env(safe-area-inset-bottom));z-index:1990;font:14px/1.6 "Microsoft YaHei",sans-serif;box-sizing:border-box}
.launch,.assistant button{cursor:pointer;border:0;display:inline-flex;align-items:center;justify-content:center;gap:8px;font:inherit}
.launch{height:46px;padding:0 18px 0 12px;border-radius:24px;background:#123d69;color:white;box-shadow:0 4px 16px #0b356337;font-weight:600}
.launch:hover{background:#185286}
svg{width:27px;height:27px;fill:none;stroke:#76f1cf;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round}
.assistant{display:flex;flex-direction:column;width:min(410px,calc(100vw - 32px));height:min(634px,calc(100dvh - 48px));background:var(--tp-surface);color:var(--tp-text);border:1px solid var(--tp-border);border-radius:20px;box-shadow:0 14px 54px #092a5338;overflow:hidden}
.assistant button{background:none;color:var(--tp-primary);padding:5px 8px;border-radius:8px}
.assistant button:hover:not(:disabled){background:var(--tp-bg-subtle)}
.assistant button:disabled{opacity:.5;cursor:default}
.assistant :focus-visible,.launch:focus-visible{outline:2px solid #38a9ee;outline-offset:-2px}
.assistant .el-icon{font-size:18px;flex:none}
header,nav,.tools,.composer,.quick{display:flex;align-items:center;gap:6px}
header{background:#123d69;color:#fff;padding:13px 14px 13px 18px}
header strong{font-size:16px;flex:1;margin-left:4px}
.assistant header button{color:white}
.assistant header button:hover:not(:disabled){background:#ffffff20}
nav{padding:10px 16px;border-bottom:1px solid var(--tp-border)}
.assistant nav button{color:var(--tp-text-muted);padding:4px 13px}
.assistant nav [aria-pressed=true]{color:var(--tp-primary);background:var(--tp-bg-subtle);font-weight:bold}
small,label{font-size:12px;color:var(--tp-text-muted)}
nav small,.tools small{overflow:hidden;white-space:nowrap;text-overflow:ellipsis;flex:1;min-width:0}
nav small{text-align:right}
.scope{display:grid;grid-template-columns:44% 1fr;gap:6px 8px;padding:10px 16px 6px;border-bottom:1px solid var(--tp-border)}
select{min-width:0;font-size:13px;background:var(--tp-surface);color:inherit;border:1px solid var(--tp-border);padding:7px;border-radius:7px}
label{display:flex;align-items:center;justify-content:end;gap:4px}
.feed{overflow:auto;overscroll-behavior:contain;flex:1;min-height:0;padding:16px 18px;overflow-wrap:anywhere}
.intro{padding:12px 3px}
h2{font-size:21px;line-height:1.5;margin:0}
p{margin:8px 0 16px;color:var(--tp-text-muted)}
.assistant .intro button{display:flex;text-align:left;justify-content:start;width:100%;padding:10px 2px;border-bottom:1px solid var(--tp-border);border-radius:0;color:var(--tp-text);gap:12px}
.intro .el-icon{color:var(--tp-primary)}
article{margin:0 0 18px}
.body{white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.75}
.me{margin-left:auto;border-radius:14px 14px 3px 14px;background:var(--tp-bg-subtle);padding:8px 13px;width:fit-content;max-width:85%}
.error{color:var(--el-color-danger)}
details,.tools,.link{font-size:12px;margin-top:8px}
summary{color:var(--tp-primary);cursor:pointer}
.tools{justify-content:flex-end}
.confirm,footer{padding:10px 16px 12px;border-top:1px solid var(--tp-border)}
.confirm{max-height:55%;overflow:auto}
.confirm .body{margin-top:6px}
.quick{overflow-x:auto;white-space:nowrap;font-size:12px;padding-bottom:5px}
.composer{padding:8px;border:1px solid var(--tp-border-strong);border-radius:13px;align-items:flex-end}
.composer:focus-within{border-color:var(--tp-primary)}
textarea{background:transparent;resize:none;flex:1;min-width:0;border:0;color:inherit;font:inherit;padding:2px 6px}
.assistant textarea:focus-visible{outline:none}
.assistant .primary{color:white;background:#205da7;padding:7px 12px}
.assistant .primary:hover:not(:disabled){background:#174c8d}
.composer .primary{height:34px;width:34px;border-radius:10px}
footer small{display:block;margin-top:5px;text-align:center;font-size:11px}
@media(max-width:520px){.assistant,.launch{right:12px;bottom:calc(12px + env(safe-area-inset-bottom))}.assistant{width:calc(100vw - 24px)}}
</style>
