<script setup>
import SourceContext from './SourceContext.vue'
import ModelPicker from './library/ModelPicker.vue'
import {useLibraryModel} from '@/stores/libraryModel'
import { computed, nextTick, onBeforeUnmount, provide, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ArrowUp, Document, Folder, Calendar, EditPen, RefreshLeft, Clock, Minus, Download, Check, Search, List, ArrowDown, ArrowRight, Edit, Aim } from '@element-plus/icons-vue'
import { useAuthStore } from '@/stores/auth'
import http, {tokenStorage} from '@/api/http'
import { libraryScope } from '@/stores/libraryScope'
import { generationScope, isVersionConflict, LibraryScopeChanged, librarySnapshot, requireSameFiles } from '@/utils/librarySnapshot'
import { confirmedTagMatches, currentLibraryMatch, exactTagQuery, queryTags, tagIntent } from '@/utils/libraryTags'
import { cloudHeaders, libraryClient, libraryClientKey, librarySession } from '@/utils/librarySession'
import {command} from './assistantActions'
import {asksForEvidence, meetingSubject, meetingCandidates, locationEvidence} from '@/utils/assistantEvidence'

const auth = useAuthStore(), router = useRouter(), route = useRoute()
const open = ref(false), busy = ref(''), input = ref(''), messages = ref([])
const field = ref(), feed = ref(), launcher = ref(), pending = ref(null)

// Store the position as a ratio of available space so it survives rotation and resizing.
const positionKey='tp_assistant_position_v1'
const edge=10
function readPosition(){
  try{
    const p=JSON.parse(localStorage.getItem(positionKey))
    if(p && [p.x,p.y].every(n=>Number.isFinite(n)&&n>=0&&n<=1))return {x:p.x,y:p.y}
  }catch{ /* Storage may be restricted on this device. */ }
  return null
}
const position=ref(readPosition()), dragging=ref(false)
const launcherStyle=computed(()=>{
  if(!position.value)return null
  const {x,y}=position.value
  return {
    right:'auto',bottom:'auto',left:'calc('+edge+'px + (100% - '+2*edge+'px) * '+x+')',
    top:'calc('+edge+'px + (100% - '+2*edge+'px) * '+y+')',
    transform:'translate('+(-x*100)+'%, '+(-y*100)+'%)'
  }
})
function rememberPosition(){
  try{
    if(position.value)localStorage.setItem(positionKey,JSON.stringify(position.value))
    else localStorage.removeItem(positionKey)
  }catch{ /* Continue with in-memory placement. */ }
}
function resetPosition(){
  position.value=null
  rememberPosition()
}
function moveTo(left,top){
  const width=document.documentElement.clientWidth-launcher.value.offsetWidth-2*edge
  const height=document.documentElement.clientHeight-launcher.value.offsetHeight-2*edge
  const clamp=n=>Math.min(1,Math.max(0,n))
  position.value={x:clamp((left-edge)/Math.max(1,width)),y:clamp((top-edge)/Math.max(1,height))}
}
let hold=null, ignoreClick=false
function grab(e){
  if(e.button!==0 || e.isPrimary===false)return
  ignoreClick=false
  const {left,top}=launcher.value.getBoundingClientRect()
  hold={id:e.pointerId,x:e.clientX,y:e.clientY,left,top,initial:position.value}
  launcher.value.setPointerCapture(e.pointerId)
}
function drag(e){
  if(!hold || e.pointerId!==hold.id)return
  const dx=e.clientX-hold.x, dy=e.clientY-hold.y
  if(!dragging.value && Math.hypot(dx,dy)<6)return
  dragging.value=true
  moveTo(hold.left+dx,hold.top+dy)
}
function release(e){
  if(!hold || e.pointerId!==hold.id)return
  if(dragging.value){
    ignoreClick=true
    if(e.type==='pointerup')rememberPosition()
    else position.value=hold.initial
  }
  dragging.value=false
  hold=null
}
function activate(e){
  if(ignoreClick && e.detail>0){ignoreClick=false;return}
  show()
}
function moveByKey(e){
  if(e.altKey||e.ctrlKey||e.metaKey||hold)return
  if(e.key==='Home'){e.preventDefault();resetPosition();return}
  const by={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]}[e.key]
  if(!by)return
  e.preventDefault()
  const {left,top}=launcher.value.getBoundingClientRect(), step=e.shiftKey?64:16
  moveTo(left+by[0]*step,top+by[1]*step)
  rememberPosition()
}
const models=useLibraryModel(), model=computed(()=>models.selected)
const mode = ref(route.path==='/u/library'?'docs':'chat'), useModel = ref(false)
const spaces = ref([]), key = ref(''), files = ref([]), focus = ref('')
// Approval to send document excerpts applies only to the currently selected space and model.
watch([key,model],()=>{useModel.value=false},{flush:'sync'})
const space = computed(()=>spaces.value.find(s=>s.key===key.value))
const followingPage = ref(true)
const picked = ref([]), includeSubfolders=ref(true)
const selected = computed(()=>focus.value==='selection')
const target = computed(()=>files.value.find(f=>f.id===focus.value))
const filesById = computed(()=>new Map(files.value.map(f=>[f.id,f])))
function filePath(id){
  const segments=[]
  const seen=new Set()
  while(id){
    const item=filesById.value.get(id)
    if(!item||seen.has(id))return null
    seen.add(id)
    segments.push({id,name:item.name})
    id=item.parent
  }
  return segments.reverse()
}
const folder = computed(()=>{
  const id=selected.value ? (followingPage.value && pageSnapshot.value?.parent)
    : target.value && target.value.kind!=='folder' ? target.value.parent : focus.value
  if(!id)return null
  return {id,path:pathById.value.get(id),expectedPath:filePath(id),snapshot:librarySnapshot(files.value,[id])}
})
const pathById = computed(()=>{
  const paths=new Map()
  for(const file of files.value){
    const path=filePath(file.id)
    paths.set(file.id,path?path.map(p=>p.name).join(' / '):file.name)
  }
  return paths
})
const showScope=ref(false)
const dialog=ref(), planField=ref(), confirmation=ref()
const planError=ref(''), stalePlan=ref(false)
const scopeLabel=computed(()=>selected.value?(picked.value.length?'页面已选文件':'当前范围为空'):pathById.value.get(focus.value)||'全部文件')
watch([key,focus,mode],()=>{showScope.value=false})
function scopedDocs(entries){
  const map = new Map(entries.map(f=>[f.id,f]))
  const selection = new Set(picked.value)
  return entries.filter(f=>{
    if(f.kind==='folder')return false
    if(selected.value)return selection.has(f.id)
    if(!focus.value)return true
    for(let item=f;item;item=map.get(item.parent))if(item.id===focus.value)return true
    return false
  })
}
const docs = computed(()=>scopedDocs(files.value))
const currentDocs=computed(()=>new Map(docs.value.map(file=>[file.id,file])))
const intentWithTags = value => tagIntent(value, docs.value.flatMap(file=>file.tags||[]))
function usableMatch(spaceKey,match){
  return key.value===spaceKey&&currentLibraryMatch(match,currentDocs.value.get(match.id))
}
function selectMatch(spaceKey,match,question){
  if(locked.value||scopeBlocked.value||!usableMatch(spaceKey,match))return
  mode.value='docs'
  followingPage.value=false
  focus.value=match.id
  if(question&&!input.value)input.value=question
  field.value?.focus()
}

// 旧页面可能仍显示已移动或已替换的文档。核对前后不改动用户看到的选择。
async function checkScope(){
  requireCurrentScope()
  const spaceKey=key.value
  const destination=folder.value
  const ids=docs.value.map(f=>f.id)
  const expected=librarySnapshot(files.value,ids)
  const current=await http.get('/library/'+spaceKey,config())
  requireCurrentScope()
  if(spaceKey!==key.value)throw Error('空间已切换，请核对资料。')
  if(destination)requireSameFiles(destination.snapshot,current,[destination.id])
  requireSameFiles(expected,current,scopedDocs(current).map(f=>f.id))
}
function resultTarget(){
  const parent=folder.value?.id||''
  return {
    space:key.value, parent,
    saveAt:space.value.name+' / '+(folder.value?.path||'根目录'),
    parentSnapshot:folder.value?.snapshot
  }
}
const tips = computed(()=>mode.value==='docs' ? [
  ...(docs.value.length>0 && docs.value.length<=60
    ? [[Document,'总结这些文件'],[EditPen,'生成专题报告'],[Search,'语义搜索 ']] : []),
  ...(docs.value.length?[[Search,'查找文件 ']]:[]),
  [Folder,'新建文件夹 ']
] : [
  [Calendar,'今天的日程'],[Clock,'我的考勤'],[EditPen,'新建日程 明天 14:00 项目复盘'],
  [Document,'记录日志 '],...(auth.hasPerm('attendance:approve')?[[Check,'待审批补卡']]:[[Folder,'我的团队']])
])
const draftTip = text => text.endsWith(' ') || text.startsWith('新建日程')
const guidance=computed(()=>{
  if(mode.value==='chat')return '可以查工作安排、起草日程或日志。询问会议地点会切换到本地原文检索。'
  if(!docs.value.length)return '当前范围没有可读文件，请换一个目录或在文件空间上传资料。'
  if(docs.value.length>60)return '一次可分析 1 至 60 份文件。请切换目录，或用「查找文件」缩小范围。'
  return '输入问题，回答会标出原文出处。试试“查找文件 #星桥”或“总结 #星桥 的资料”。'
})
const mustPreview=ref(false)
const previewInvalid=computed(()=>mustPreview.value||preview.value!==null&&(!preview.value.length||preview.value.length>60))
const focusEditor = ()=>nextTick(()=>{
  if(!open.value)return
  const target=planField.value || confirmation.value || field.value || dialog.value
  target?.focus({preventScroll:true})
})
let controller
const guardSession = librarySession(auth,tokenStorage)
provide(libraryClientKey,libraryClient(http,guardSession))
function valid(){
  try{guardSession();return true}catch{return false}
}
const config = ()=>({silent:true,signal:controller.signal,timeout:140000,guardSession,headers:cloudHeaders(model.value)})
function scroll(){nextTick(()=>{if(feed.value) feed.value.scrollTop=feed.value.scrollHeight})}
function push(message){
  // 引用记录生成时的路径，确保不同目录的同名文件在导出和归档后仍可区分。
  if(message.sources?.length&&message.space===key.value){
    message.sourceSnapshot=librarySnapshot(files.value,message.sources.map(s=>s.id))
    message.sources=message.sources.map(s=>({...s,name:pathById.value.get(s.id)||s.name}))
  }
  messages.value.push(message)
  if(messages.value.length>40)messages.value.shift()
  scroll()
}
const plan=ref(null)
const tagPlan=computed(()=>exactTagQuery(plan.value?.keyword || ''))
watch(tagPlan, exact=>{ if(exact)plan.value.related=false })
const preview=ref(null)
const connecting=computed(()=>['正在连接工作空间','正在更新文件列表'].includes(busy.value))
const locked=computed(()=>!!busy.value||!!plan.value||!!pending.value)
watch(plan,()=>{stalePlan.value=false;mustPreview.value=false;preview.value=null;planError.value=''})
watch([()=>plan.value?.keyword,()=>plan.value?.related],()=>{
  if(preview.value)mustPreview.value=true
  preview.value=null
  planError.value=mustPreview.value?'检索条件已变更，请重新预览命中资料。':''
})
watch([plan,pending],()=>{if(!busy.value)focusEditor()})
watch(locked,value=>{models.assistantBusy=value},{flush:'sync'})
onBeforeUnmount(()=>{models.assistantBusy=false})
function taggedDocs(tags){
  return confirmedTagMatches(docs.value,tags)
}
const noTagMatches='当前范围没有同时包含这些标签的文件，请核对标签名和资料范围。'
async function findDocs(term,related=false){
  if(exactTagQuery(term))return taggedDocs(queryTags(term))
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
    const {tags,query}=intentWithTags(question)
    // Plan a tag lookup locally. The model must never reinterpret it as a broader text search.
    const r=useModel.value&&!tags.length?await http.post('/library/plan',{question},config()):{
      title:query||'总结这些资料',
      keyword:tags.length?tags.map(t=>'#'+t).join(' '):question.match(/「([^」]+)」/)?.[1]||'',
      mode:query.includes('报告')?'report':!query||/总结|概括|摘要/.test(query)?'summary':'ask',
      activity:/日程|日志/.test(query),modelPlanned:false
    }
    plan.value={...r,question,related:false}
    scroll()
  })
}
async function planMatches(p){
  requireCurrentScope()
  await checkScope()
  requireCurrentScope()
  if(focus.value&&!selected.value&&!target.value)throw Error('目录已改变，请重新选择。')
  if(selected.value&&docs.value.length!==picked.value.length)throw Error('选中的文件有变动，请重新选择。')
  const matches=await findDocs(p.keyword,p.related)
  requireCurrentScope()
  return matches
}
async function previewMatches(){
  const p=plan.value
  if(!p||busy.value)return
  preview.value=null
  mustPreview.value=true
  planError.value=''
  await run('正在核对命中范围',async()=>{
    const matches=await planMatches(p)
    mustPreview.value=!matches.length||matches.length>60
    preview.value=matches.map(f=>({id:f.id,revision:f.revision,tagVersion:f.tagVersion,path:pathById.value.get(f.id),
      locator:f.hit?.locator==='标签'?'标签 '+f.hit.excerpt:f.hit?.locator}))
  })
}
async function executePlan(){
  const p=plan.value
  if(!p||busy.value||previewInvalid.value)return
  planError.value=''
  const confirmed=preview.value
  const total=p.activity?3:2
  await run('1 / '+total+'  检索资料',async()=>{
    const found=await planMatches(p)
    if(confirmed&&(confirmed.length!==found.length||found.some(f=>!confirmed.some(s=>s.id===f.id&&
        s.revision===f.revision&&s.tagVersion===f.tagVersion&&s.path===pathById.value.get(f.id))))){
      preview.value=null
      mustPreview.value=true
      throw Error('命中文件或版本已变化，请重新预览后执行。')
    }
    if(!found.length&&tagPlan.value)throw Error(noTagMatches)
    if(!found.length||found.length>60)throw Error('找到 '+found.length+' 份资料，请调整关键词或选择 1 至 60 份文件。')
    const {ids,expected}=generationScope(found),base='/library/'+key.value
    busy.value='2 / '+total+'  分析 '+ids.length+' 份文件'
    const r=await http.post(base+'/generate',{ids,expected,mode:p.mode,query:p.title,graph:true,hybrid:true,useModel:useModel.value},config())
    if(p.activity){
      busy.value='3 / 3  核对关联日程与日志'
      const lines=await http.post(base+'/activity',ids,config())
      r.text+='\n\n## 本人关联的日程与日志\n'+(lines.join('\n')||'未找到本人在此空间关联的日程或日志。')
    }
    plan.value=null
    input.value=''
    push({me:true,text:p.title.trim()||p.question})
    push({...r,...resultTarget(),location:space.value.name+' · '+ids.length+' 份资料',
      report:p.mode==='report',download:true,savable:p.mode!=='ask'})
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
    if(!controller.signal.aborted){
      const text=e.response?.data?.message||e.message||'操作未完成，请稍后再试。'
      if(plan.value){
        if(isVersionConflict(e)){
          stalePlan.value=true
          mustPreview.value=true
          preview.value=null
        }
        planError.value=text
      }
      else {
        const stale=mode.value==='docs'&&isVersionConflict(e)
        const previous=messages.value.at(-1)
        if(stale&&!input.value&&previous?.me)input.value=previous.text
        push({text,error:true,stale,space:key.value})
      }
    }
  }finally{
    busy.value=''
    scroll()
    if(open.value && (plan.value||pending.value||document.activeElement===document.body))focusEditor()
  }
}
async function loadFiles(){
  files.value=[]
  picked.value=[]
  includeSubfolders.value=true
  // Loading failures keep an empty selection instead of silently widening to all documents.
  focus.value='selection'
  files.value=await http.get('/library/'+key.value,config())
  focus.value=''
}
// 手动选择固定到指定空间/文件。跟随页面时使用同一份可见文件快照，
// 新搜索完成前不允许把旧范围或没有筛选的整个目录发给模型。
const pageSnapshot=shallowRef(null)
const scopeBlocked=computed(()=>mode.value==='docs'&&followingPage.value&&
  (libraryScope.value
   ? libraryScope.value.pending||libraryScope.value.unavailable||!space.value||space.value.key!==libraryScope.value.key
   : Boolean(pageSnapshot.value)))
function followScope(){
  const context=libraryScope.value
  if(!context||!followingPage.value||mode.value!=='docs')return
  const changed=pageSnapshot.value!==context
  pageSnapshot.value=context
  key.value=context.key
  files.value=context.files
  includeSubfolders.value=context.deep!==false
  picked.value=scopeBlocked.value?[]:context.ids
  focus.value=scopeBlocked.value||context.ids.length||context.restricted?'selection':context.parent
  if(!changed)return
  showScope.value=false
  if(plan.value){
    mustPreview.value=true
    preview.value=null
    stalePlan.value=false
    planError.value=scopeBlocked.value?'正在检查页面资料。若加载失败，请在文件空间重新加载。':'页面资料已变化，请重新预览命中资料。'
  }
}
// Updating a stale plan never executes it. Keep explicit folder/file
// selections and require a new preview before submission.
async function refreshScope(message){
  if(busy.value||scopeBlocked.value)return
  if(message ? !message.stale||message.space!==key.value : !stalePlan.value)return
  if(followingPage.value&&libraryScope.value){
    if(!await libraryScope.value.refreshList())return
  }else{
    let updated=false
    await run('正在更新文件列表',async()=>{
      files.value=await http.get('/library/'+key.value,config())
      if(focus.value&&!selected.value&&!target.value){
        picked.value=[]
        focus.value='selection'
      }
      if(selected.value)picked.value=docs.value.map(f=>f.id)
      updated=true
    })
    if(!updated)return
  }
  if(message){
    message.stale=false
    push({text:'列表已刷新。请核对上方资料范围，确认后再发送。'})
  }else if(plan.value){
    stalePlan.value=false
    preview.value=null
    mustPreview.value=true
    planError.value='资料已刷新，请重新预览命中资料。'
  }
}
function requireCurrentScope(){
  if(scopeBlocked.value)throw Error('页面资料暂不可用，请等页面加载完成后重试。')
  if(followingPage.value&&pageSnapshot.value!==libraryScope.value){
    throw Error('页面资料已变化，请核对范围后重试。')
  }
}
function changeFocus(){
  followingPage.value=focus.value==='page'
  if(followingPage.value)followScope()
}
watch([libraryScope,busy,open],()=>{
  if(open.value&&!busy.value&&pageSnapshot.value!==libraryScope.value)followScope()
})
async function syncScope(){
  const context=libraryScope.value||{}
  followingPage.value=true
  if(libraryScope.value&&mode.value==='docs'){
    followScope()
    return
  }
  pageSnapshot.value=null
  const desired=context.key||key.value
  const prior=focus.value
  const priorKey=key.value
  const priorPicked=picked.value
  const priorDeep=includeSubfolders.value
  key.value=spaces.value.find(s=>s.key===desired)?.key||spaces.value[0]?.key||''
  if(!key.value)throw Error('未连接文件空间，请收起后重新打开。')
  await loadFiles()
  if(priorKey===key.value && prior){
    if(prior==='selection'){
      picked.value=priorPicked
      includeSubfolders.value=priorDeep
      focus.value='selection'
    }else{
      focus.value=files.value.some(f=>f.id===prior)?prior:'selection'
    }
  }
}
async function show(){
  open.value=true
  showScope.value=false
  if(!plan.value&&!pending.value&&!busy.value)await run('正在连接工作空间',async()=>{
    const data=await http.get('/library',config())
    spaces.value=data.spaces
    models.configure(data)
    if(route.path==='/u/library')mode.value='docs'
    await syncScope()
  })
  focusEditor()
  scroll()
}
function setMode(next){
  if(next===mode.value||locked.value)return
  mode.value=next
  if(next==='docs')run('正在更新文件列表',syncScope)
  else focusEditor()
}
function choose(text){
  input.value=text
  if(draftTip(text))focusEditor()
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
    const library=a.route==='/u/library'
    if(library&&mode.value==='docs')requireCurrentScope()
    if(library&&a.checkIds?.length){
      const current=await http.get('/library/'+a.space,config())
      if(mode.value==='docs')requireCurrentScope()
      requireSameFiles(a.snapshot,current,a.checkIds)
    }
    const opts={...config(),params:a.params}
    if(a.payload instanceof FormData)opts.headers={'Content-Type':'multipart/form-data'}
    try{
      if(a.method==='put')await http.put(a.path,a.payload,opts)
      else await http.post(a.path,a.payload,opts)
    }catch(e){
      if(library&&a.payload?.expectedPath&&e.code===409)throw new LibraryScopeChanged(e.message)
      throw e
    }
    if(!valid())return
    const savedKey=a.space||key.value
    const parent=a.parent||a.params?.parent
    const dest=library?{path:a.route,query:{
      ...(savedKey.startsWith('t')?{team:savedKey.slice(1)}:{space:savedKey}),
      ...(parent?{folder:parent}:{})
    }}:a.route
    push({text:a.label+'成功。',route:dest})
    window.dispatchEvent(new CustomEvent('tp:assistant-saved',{detail:{path:a.route,key:savedKey}}))
    if(library&&savedKey===key.value&&!(followingPage.value&&libraryScope.value))await setFilesAfterWrite()
  })
}
async function setFilesAfterWrite(){
  files.value=await http.get('/library/'+key.value,config())
}
function openResult(destination){
  // 手动切换空间不会改变浏览器地址，同地址的回跳也需要重新定位。
  if(destination?.path==='/u/library' && router.resolve(destination).fullPath===route.fullPath){
    window.dispatchEvent(new CustomEvent('tp:library-open'))
  }else router.push(destination)
  close()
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
    space:m.space,parent:m.parent,checkIds:m.parent?[m.parent]:[],snapshot:m.parentSnapshot,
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
async function showEvidence(previous){
  if(!previous?.sources?.length){
    push({text:'上一条回复没有引用文件，无法提供原文依据。请在「问文件」中选好资料，再提出具体问题。'})
    return
  }
  if(mode.value!=='docs'||previous.space!==key.value){
    push({text:'请切回「问文件」并选择原来的文件空间后再核对。'})
    return
  }
  await checkScope()
  const ids=previous.sources.map(s=>s.id)
  if(ids.some(id=>!currentDocs.value.has(id)))throw Error('原引用已不在当前资料范围内，请重新提问。')
  requireSameFiles(previous.sourceSnapshot,files.value,ids)
  const cited=new Set(Array.from(previous.text.matchAll(/\[(\d+)\]/g),m=>Number(m[1])))
  const sources=previous.sources.filter((s,i)=>!cited.size||cited.has(i+1))
  if(!sources.length)throw Error('未找到可核对的引用，请重新提问。')
  push({space:key.value,sources,engine:'引用核对',text:sources.map((s,i)=>
    '['+(i+1)+'] '+s.name+' · '+s.locator+' · v'+s.revision+'\n'+s.body).join('\n\n')})
}
function send(){
  const q=input.value.trim()
  if(!q||busy.value||pending.value||plan.value||scopeBlocked.value)return
  showScope.value=false
  const history=messages.value.filter(m=>m.chat&&m.engine===model.value).slice(-4).map(m=>m.chat).join('\n').slice(-1600)
  const previous=messages.value.at(-1)
  input.value=''
  push({me:true,text:q})
  run('正在处理',async()=>{
    if(mode.value==='docs')requireCurrentScope()
    if(asksForEvidence(q))return showEvidence(previous)
    const targetSpace=mode.value==='docs'?space.value:spaces.value[0]
    if(!targetSpace&&/文件夹/.test(q))throw Error('请重新连接文件空间。')
    const response=await command(q,auth,targetSpace,mode.value==='docs'?folder.value:null,config())
    if(response){
      if(response.action)suggest({...response.action,text:response.text,space:targetSpace?.key})
      else push(response)
      return
    }
    const intent=q.replace(/^(请帮我|帮我|请|给我)/,'').trim()
    const {tags,query}=intentWithTags(intent)
    const search=intent.match(/^(?:语义搜索|语义检索|查找|搜索|找一下|找(?!回))(?:文件)?[：:\s]*(.*)$/)
    const lookup=search||tags.length&&!query
    const meeting=lookup?null:meetingSubject(query)
    if(meeting!==null&&mode.value==='chat'){
      mode.value='docs'
      useModel.value=false
      await syncScope()
    }
    const fileIntent=tags.length||/^(?:总结|概括|生成.*报告|分类建议|给出分类|归类|文件摘要)/.test(intent)
    if(mode.value==='chat'&&fileIntent&&!lookup){
      mode.value='docs'
      input.value=q
      await syncScope()
      push({text:'请核对上方资料范围，再发送一次。'})
      return
    }
    if(mode.value==='chat'&&!lookup&&!fileIntent){
      if(!model.value)throw Error('未配置对话模型，可使用业务指令或切换到问文件。')
      busy.value='正在思考'
      const r=await http.post('/library/chat',{question:q,context:history},config())
      push({...r,location:'普通对话 · 未检索文件',chat:'用户：'+q+'\n助手：'+r.text,download:true})
      return
    }
    if(!space.value)throw Error('未连接文件空间，请收起后重新打开。')
    if(mode.value==='chat'){
      mode.value='docs'
      await syncScope()
    }
    await checkScope()
    requireCurrentScope()
    if(focus.value&&!selected.value&&!target.value){focus.value='selection';picked.value=[];throw Error('所选资料已变更，请重新选择。')}
    let location=space.value.name+' / '+scopeLabel.value+(tags.length?' · '+tags.map(t=>'#'+t).join(' '):'')
    if(lookup){
      const matches=tags.length?taggedDocs(tags):await findDocs(search[1],/^语义/.test(intent))
      requireCurrentScope()
      push({text:location+'\n找到 '+matches.length+' 份文件'+(matches.length>20?'，仅显示前 20 份':'')+
        (!matches.length&&tags.length?'。'+noTagMatches:''),
        matches:matches.slice(0,20),space:key.value})
      return
    }
    const op=/^(?:分类建议|给出分类|归类)/.test(query)?'classify':/生成.*报告/.test(query)?'report':/^(总结|概括|文件摘要)/.test(query)?'summary':'ask'
    if(selected.value&&docs.value.length!==picked.value.length)throw Error('选中的文件有变动，请重新选择。')
    let chosen=tags.length?taggedDocs(tags):docs.value
    if(!chosen.length&&tags.length)throw Error(noTagMatches)
    if(meeting!==null){
      chosen=meetingCandidates(chosen,meeting)
      if(!chosen.length){
        push({text:'当前范围没有匹配的会议资料。请核对项目名称、文件范围或使用 #标签。'})
        return
      }
      if(chosen.length>1){
        push({space:key.value,text:'有 '+chosen.length+' 份候选资料，无法确定是哪场会议。请选择一份再发送，或补充项目名和 #标签。'+(chosen.length>10?' 仅显示前 10 份。':''),
          matches:chosen.slice(0,10).map(f=>({...f,hit:{locator:'标签',excerpt:(f.tags||[]).join(' · ')||'无标签'}})),
          question:'会议地点在哪里？'})
        return
      }
    }
    if(!chosen.length||chosen.length>60)throw Error('请在「问文件」中选择含 1 至 60 份文档的范围。')
    if(op==='classify'&&(chosen.length!==1||!useModel.value))throw Error('请在「问文件」中选择一份文件并启用模型，再发送「分类建议」。')
    busy.value='正在阅读 '+chosen.length+' 份文件'
    const req={...generationScope(chosen),mode:op,query:(tags.length?query:q).slice(0,300),graph:true,hybrid:true,useModel:useModel.value}
    if(meeting!==null){
      location=space.value.name+' / '+chosen[0].name+' · 本地原文'
      Object.assign(req,{query:'会议地点在哪里开会，会场地址是哪里',useModel:false,hybrid:false,graph:false})
    }
    let r=await http.post('/library/'+key.value+'/generate',req,config())
    requireCurrentScope()
    if(meeting!==null){
      r=locationEvidence(r)
      if(!r.sources.length){
        push({text:'没有找到可以核实会议地点的原文。请核对选择的文件或查看日程。'})
        return
      }
    }
    push({...r,location,...resultTarget(),download:true,report:op==='report',
      savable:op==='summary'||op==='report'})
    if(op==='classify'&&chosen[0].editable&&r.text.length<=24){
      const doc=chosen[0]
      suggest({label:'应用分类',text:space.value.name+' / '+pathById.value.get(doc.id)+' · v'+doc.revision+' → '+r.text,method:'put',
        space:key.value,parent:doc.parent,checkIds:[doc.id],snapshot:librarySnapshot(files.value,[doc.id]),
        path:'/library/'+key.value+'/'+doc.id,payload:{category:r.text},route:'/u/library'})
    }
  })
}
</script>
<template>
  <button v-if="!open" ref="launcher" type="button" class="launch" :class="{dragging}" :style="launcherStyle"
    aria-label="打开 AI 助手" aria-haspopup="dialog" aria-description="可拖动或按方向键移动，按 Home 键复位"
    title="点击打开助手，拖动或按方向键移动，按 Home 键复位"
    @pointerdown="grab" @pointermove="drag" @pointerup="release" @pointercancel="release"
    @lostpointercapture="release" @keydown="moveByKey" @click="activate">
    <svg viewBox="0 0 32 32" aria-hidden="true"><path d="M2 17h6l4-11 6 20 4-12 2 3h6"/><path d="M25 3v6m-3-3h6"/></svg>
    <span>AI 助手</span>
  </button>
  <section v-else ref="dialog" class="assistant" tabindex="-1" role="dialog" aria-label="TeamPulse 智能助手" @keydown.esc="close">
    <header>
      <svg viewBox="0 0 32 32" aria-hidden="true"><path d="M2 17h6l4-11 6 20 4-12 2 3h6"/><path d="M25 3v6m-3-3h6"/></svg>
      <strong>TeamPulse 助手</strong>
      <button v-if="position" aria-label="恢复悬浮按钮位置" title="恢复悬浮按钮位置" @click="resetPosition();focusEditor()"><el-icon><Aim/></el-icon></button>
      <button aria-label="清空对话" title="清空对话" :disabled="!!busy" @click="reset"><el-icon><RefreshLeft/></el-icon></button>
      <button aria-label="收起助手" title="收起" @click="close"><el-icon><Minus/></el-icon></button>
    </header>
    <nav aria-label="助手模式">
      <button v-for="item in [['chat','对话'],['docs','问文件']]" :key="item[0]" :aria-pressed="mode===item[0]" :disabled="locked" @click="setMode(item[0])">{{item[1]}}</button>
      <ModelPicker/>
    </nav>
    <small v-if="model==='deepseek-flash' && (mode==='chat'||useModel)" class="cloud-note">
      {{mode==='chat'?'普通对话会将问题和近期对话发给 DeepSeek 云端。':'模型请求会把问题及相关资料片段发给 DeepSeek 云端。'}}{{models.local?'云端不可用时自动使用本地 Qwen。':''}}
    </small>
    <div v-if="mode==='docs'&&!plan&&!connecting" class="scope">
      <select v-model="key" aria-label="选择空间" :title="space?.name" :disabled="locked" @change="followingPage=false;run('正在更新文件列表',loadFiles)">
        <option v-for="s in spaces" :key="s.key" :value="s.key">{{s.name}}</option>
      </select>
      <select v-model="focus" @change="changeFocus" aria-label="选择资料" :disabled="locked" :title="scopeLabel">
        <option v-if="libraryScope&&!followingPage" value="page">跟随文件空间</option>
        <option value="">全部文件</option>
        <option v-if="selected" value="selection">{{picked.length?'页面已选文件':'当前范围为空'}}</option>
        <option v-for="f in files" :key="f.id" :value="f.id">{{f.kind==='folder'?'目录 · ':''}}{{pathById.get(f.id)}}</option>
      </select>
      <div class="scope-info">
        <button class="scope-toggle" :aria-expanded="showScope" :disabled="locked" @click="showScope=!showScope">
          <el-icon><List/></el-icon><span v-if="scopeBlocked">{{libraryScope?.pending?'正在匹配页面资料…':'页面资料暂不可用'}}</span><span v-else>{{docs.length}} 份文件{{selected&&!includeSubfolders?'，仅本级':target&&target.kind!=='folder'?'':'，含子目录'}}</span><el-icon><ArrowDown/></el-icon>
        </button>
        <span class="model-choice">
          <label><input v-model="useModel" type="checkbox" :disabled="!model||locked">使用模型</label>
          <HelpTip label="使用模型" text="开启后，发送问题或执行计划时会把相关原文片段交给上方模型。关闭后，问答和摘要使用原文摘录。查找 #标签 在本地完成。问句可写“会议地点在哪里？ #星桥 #联调会”，含空格的标签可写「#测试 A」。"/>
        </span>
      </div>
      <div v-if="showScope" class="paths" aria-label="当前范围内的资料">
        <small v-if="!docs.length">当前范围没有可读文件，可换个目录或先上传资料。</small>
        <button v-for="f in docs" :key="f.id" :disabled="locked" @click="followingPage=false;focus=f.id;showScope=false;field?.focus()">
          <el-icon><Document/></el-icon>{{pathById.get(f.id)}}
        </button>
      </div>
    </div>
    <div v-show="!plan" ref="feed" class="feed" role="log" aria-live="polite">
      <div v-if="!messages.length&&!plan&&!connecting" class="intro">
        <h2>{{mode==='docs'?'想从资料里了解什么？':'今天想处理什么？'}}</h2>
        <p>{{guidance}}</p>
        <button v-for="[icon,label] in tips" :key="label" :disabled="locked" @click="choose(label)">
          <el-icon><component :is="icon"/></el-icon>{{label}}
          <el-icon class="tip-action" aria-hidden="true"><Edit v-if="draftTip(label)"/><ArrowRight v-else/></el-icon>
        </button>
      </div>
      <article v-for="(m,i) in messages" :key="i" :class="{me:m.me,error:m.error}">
        <small v-if="m.location">{{m.location}}</small>
        <div class="body">{{m.text}}</div>
        <button v-if="m.stale&&mode==='docs'&&m.space===key" class="link" :disabled="locked||scopeBlocked" @click="refreshScope(m)">刷新当前文件列表</button>
        <details v-if="m.sources?.length">
          <summary>查看 {{m.sources.length}} 条原文依据</summary>
          <p v-for="(s,j) in m.sources" :key="j"><b>[{{j+1}}] {{s.name}} · {{s.locator}} · v{{s.revision}}</b><br>
          <small>{{m.reasons?.[j]}}</small><br>{{s.body}}<br>
          <SourceContext :source="s" :space="m.space"/></p>
        </details>
        <button v-for="f in m.matches" :key="f.id" class="link" :disabled="locked||scopeBlocked||!usableMatch(m.space,f)"
          @click="selectMatch(m.space,f,m.question)">
          <template v-if="usableMatch(m.space,f)">{{pathById.get(f.id)||f.name}} · {{f.hit?.locator||f.category}}{{f.hit?.locator==='标签'?' '+f.hit.excerpt:''}} · 选用</template>
          <template v-else-if="key===m.space&&filesById.has(f.id)">{{f.name}} · 文件或标签已变化，请重新查找</template>
          <template v-else>{{f.name}} · 不在当前范围，请重新查找</template>
        </button>
        <div v-if="m.engine||m.route||m.download" class="tools">
          <small>{{m.fallback?'云端不可用 · 已转本地':m.retrieval}} {{m.engine}}</small>
          <button v-if="m.route" @click="openResult(m.route)">前往查看</button>
          <button v-if="m.savable" :disabled="!!pending||!!plan||!!busy||m.space!==key" @click="saveResult(m)">存到文件空间</button>
          <button v-if="m.download" title="下载 Markdown" aria-label="下载回复" @click="download(m)"><el-icon><Download/></el-icon></button>
        </div>
      </article>
      <p v-if="busy && !plan" role="status">{{busy}}…</p>
    </div>
    <div v-if="plan" class="confirm steps">
      <div class="plan-heading"><b>{{plan.modelPlanned?'模型规划':'任务预览'}}</b>
        <small v-if="plan.engine">{{plan.fallback?'已转本地 · ':''}}{{plan.engine}}</small>
        <HelpTip label="检索范围" text="只在下方范围内检索。留空使用全部所选文件，输入 #标签 精确筛选，多个标签用空格隔开。标签只限定范围，回复依据原文，不会自动保存。"/>
      </div>
      <div class="scope-name">{{space?.name}} / {{selected && folder?.path ? folder.path + ' / ' : ''}}{{scopeLabel}}（{{docs.length}} 份）</div>
      <fieldset :disabled="!!busy">
        <legend>1　检索资料</legend>
        <label>关键词<input ref="planField" v-model="plan.keyword" maxlength="120" placeholder="留空使用全部所选资料"></label>
        <label><input type="checkbox" v-model="plan.related" :disabled="tagPlan||!plan.keyword.trim()">按含义检索关键词</label>
        <small v-if="tagPlan">仅匹配已确认的标签。多个标签需同时满足。</small>
        <div v-if="preview" class="paths">
          <strong>命中 {{preview.length}} 份文件</strong>
          <div v-for="f in preview" :key="f.id">{{f.path}} {{f.locator}}</div>
          <small v-if="!preview.length&&tagPlan">{{ noTagMatches }}</small>
          <small v-else-if="!preview.length||preview.length>60">调整关键词，使结果在 1 至 60 份之间。</small>
        </div>
      </fieldset>
      <fieldset :disabled="!!busy">
        <legend>2　分析与输出</legend>
        <label>方式<select v-model="plan.mode"><option value="ask">问答</option><option value="summary">摘要</option><option value="report">报告</option></select></label>
        <label>主题<input v-model="plan.title" maxlength="300"></label>
        <label v-if="model"><input type="checkbox" v-model="useModel">执行时将相关原文发送给 {{model}}</label>
        <label><input type="checkbox" v-model="plan.activity">附上本人关联日程与日志</label>
      </fieldset>
      <p v-if="planError" class="error" role="alert">{{planError}}</p>
      <button v-if="stalePlan" :disabled="!!busy||scopeBlocked" @click="refreshScope()">刷新列表，重新核对</button>
      <p v-if="busy" role="status">{{busy}}…</p>
      <div class="tools">
        <button :disabled="!!busy" @click="plan=null">取消</button>
        <button :disabled="!!busy||scopeBlocked" @click="previewMatches">预览命中</button>
        <button class="primary" :disabled="!!busy||previewInvalid||scopeBlocked" @click="executePlan">执行计划</button>
      </div>
    </div>
    <div v-else-if="pending" class="confirm">
      <div class="plan-heading">
        <b>确认{{pending.label}}？</b>
        <HelpTip label="确认操作" text="请核对内容与保存位置。点击确认后才会写入，取消不会修改任何数据。"/>
      </div>
      <div class="body">{{pending.text}}</div>
      <div class="tools"><button ref="confirmation" @click="cancel">取消</button><button class="primary" @click="commit">确认{{pending.label}}</button></div>
    </div>
    <footer v-else>
      <div v-if="messages.length" class="quick">
        <button v-for="[,label] in tips" :key="label" :disabled="!!busy" @click="choose(label)">{{label}}</button>
      </div>
      <div class="composer">
        <textarea v-model="input" ref="field" aria-label="输入消息" :maxlength="mode==='docs'?300:1000" rows="2"
          :placeholder="mode==='docs'?'输入资料问题或指令…':'问问题，或输入「新建日程」…'"
          @keydown.enter.exact="onEnter"></textarea>
        <button class="primary" :disabled="!input.trim()||!!busy||scopeBlocked" aria-label="发送消息" @click="send"><el-icon><ArrowUp/></el-icon></button>
      </div>
      <div class="composer-hint">
        <span v-if="mode==='docs'" class="plan-action">
          <button class="plan" :disabled="!!busy||scopeBlocked" @click="preparePlan"><el-icon><List/></el-icon>规划多步任务</button>
          <HelpTip label="规划多步任务" text="先输入你的目标，再点击此处。你可以调整检索词、预览命中的资料，再选择问答、摘要或报告。"/>
        </span>
        <small>Enter 发送 · Shift + Enter 换行</small>
      </div>
    </footer>
  </section>
</template>
<style scoped>
.launch,.assistant{
  --ink:var(--tp-ink);--action:var(--tp-accent);--line:var(--tp-line);
  --paper:var(--tp-surface);--wash:var(--tp-canvas);--tint:var(--tp-tint);
  position:fixed;right:22px;bottom:calc(22px + env(safe-area-inset-bottom));z-index:1990;
  font:14px/1.6 var(--tp-font,"Microsoft YaHei UI","PingFang SC",sans-serif);box-sizing:border-box
}
.launch,.assistant button:not(.tp-help){
  cursor:pointer;border:0;display:inline-flex;align-items:center;justify-content:center;gap:7px
}
.launch{
  user-select:none;touch-action:none;width:max-content;
  height:46px;padding:0 18px 0 12px;border-radius:24px;background:#10483f;color:white;
  box-shadow:0 6px 18px #082f2c36;border:1px solid #ffffff42;font-weight:600
}
.launch:hover{background:#08695d}
.launch.dragging{cursor:grabbing;box-shadow:0 10px 28px #062f2960}
.launch>*{pointer-events:none}
.launch>svg,header>svg{width:27px;height:27px;fill:none;stroke:#76f1cf;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round}
.assistant{
  display:flex;flex-direction:column;width:min(428px,calc(100vw - 38px));height:min(704px,calc(100dvh - 44px - env(safe-area-inset-bottom) - var(--tp-notice-height, 0px)));
  background:var(--paper);color:var(--ink);border:1px solid var(--line);border-radius:18px;
  box-shadow:0 16px 54px #082e2938;overflow:hidden
}
.assistant button:where(:not(.tp-help)){background:none;color:var(--action);padding:6px 8px;border-radius:7px;font:inherit}
.assistant button:hover:not(:disabled){background:var(--tint)}
.assistant button:disabled{opacity:.57;cursor:default}
.assistant :focus-visible,.launch:focus-visible{outline:2px solid var(--action);outline-offset:-2px}
.assistant .el-icon{font-size:17px;flex:none}
header,nav,.tools,.composer,.quick,.scope-info,.composer-hint,.model-choice,.plan-action,.plan-heading{display:flex;align-items:center;gap:6px}
header,nav,.scope,footer{flex:none}
header{background:#133e3a;color:#fff;padding:11px 14px 11px 18px}
header strong{font-size:16px;flex:1;margin-left:4px}
.assistant header button:focus-visible,.assistant .primary:focus-visible,.launch:focus-visible{outline-color:white;outline-offset:-4px}
.assistant .el-icon{flex-shrink:0}
.assistant header button{color:white}
.assistant header button:hover:not(:disabled){background:#ffffff20}
nav{padding:0 14px;border-bottom:1px solid var(--line)}
.assistant nav button{color:var(--tp-text-muted);padding:9px 12px;border-bottom:2px solid transparent;border-radius:0}
.assistant nav [aria-pressed=true]{color:var(--action);border-bottom-color:currentColor;font-weight:600}
small,label{font-size:12px;color:var(--tp-muted)}
nav small,.tools small{overflow:hidden;white-space:nowrap;text-overflow:ellipsis;flex:1;min-width:0}
nav small{text-align:right}
nav :deep(.model-picker){margin-left:auto}
.scope{display:grid;grid-template-columns:minmax(0,40%) minmax(0,1fr);gap:6px 8px;padding:12px 16px 6px;border-bottom:1px solid var(--line)}
select,.confirm input:not([type=checkbox]){
  min-width:0;font:inherit;font-size:13px;background:var(--paper);color:var(--ink);
  border:1px solid var(--line);padding:7px;border-radius:7px;text-overflow:ellipsis
}
.scope-info,.scope .paths{grid-column:1/-1}
.scope-info,.composer-hint{justify-content:space-between}
.scope-info,.model-choice,.plan-action{gap:3px}
.model-choice{flex-shrink:0}
.assistant .scope-toggle span{overflow-wrap:anywhere}
.assistant .scope-toggle{text-align:left}
.assistant .scope-toggle{font-size:12px;padding:4px 0;gap:5px}
.scope-toggle .el-icon:last-child{font-size:12px}
.scope-toggle[aria-expanded=true] .el-icon:last-child{transform:rotate(180deg)}
.paths{overflow:auto;overscroll-behavior:contain;max-height:min(17dvh,122px);font-size:13px;overflow-wrap:anywhere;background:var(--wash);padding:6px 8px;border-radius:6px}
.paths strong{color:var(--action)}
.assistant .paths button{width:100%;justify-content:flex-start;text-align:left;color:var(--ink)}
.paths button .el-icon{color:var(--action)}
label{display:flex;align-items:center;gap:5px;cursor:pointer}
input[type=checkbox]{margin:0;width:15px;height:15px;accent-color:#087869}
.feed{overflow:auto;overscroll-behavior:contain;flex:1;min-height:0;padding:14px 18px;overflow-wrap:anywhere;background:var(--wash)}
.cloud-note{padding:6px 14px;color:var(--ink);background:var(--tint);line-height:1.55}
.intro{padding:5px 3px}
h2{font-size:18px;line-height:1.5;margin:0;color:var(--ink)}
p{margin:8px 0 12px;color:var(--tp-text-muted)}
.assistant .intro button{display:flex;text-align:left;justify-content:start;width:100%;padding:10px 6px;color:var(--ink);gap:11px}
.intro .el-icon{color:var(--action)}
.intro .tip-action{margin-left:auto;font-size:14px;color:var(--tp-muted)}
article{margin:0 0 16px}
.body{white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.75}
.me{margin-left:auto;border-radius:14px 14px 3px 14px;background:var(--tint);padding:8px 13px;width:fit-content;max-width:85%}
.error{color:var(--tp-text-danger-color,var(--el-color-danger))}
details,.tools,.link{font-size:12px;margin-top:8px}
details{background:var(--paper);border-left:3px solid var(--action);padding:8px 12px}
details p{font-size:13px;border-top:1px solid var(--line);padding-top:8px}
summary{color:var(--action);cursor:pointer;font-weight:600}
.assistant .link{display:flex;font-size:13px;text-align:left}
.tools{justify-content:flex-end}
.confirm,footer{padding:10px 16px 12px;border-top:1px solid var(--line)}
.confirm{max-height:65%;overflow:auto;overscroll-behavior:contain;overflow-wrap:anywhere}
.steps{max-height:none;flex:1;scroll-padding-bottom:68px}
.steps .paths{border-left:2px solid var(--action)}
.steps .paths div{padding-top:4px}
.plan-heading{font-size:16px;gap:4px;margin-bottom:4px}
.scope-name{font-size:13px;color:var(--tp-text-muted);margin-bottom:8px}
fieldset{border:0;padding:0;margin:12px 0 18px;min-width:0}
legend{padding:0;font-weight:600;color:var(--action);font-size:13px}
.confirm label{margin:8px 0;gap:8px;font-size:13px}
.confirm label>input:not([type=checkbox]),.confirm select{flex:1}
.confirm .body{margin-top:6px}
.confirm .tools{position:sticky;bottom:-12px;background:var(--paper);padding:10px 0;border-top:1px solid var(--line);font-size:14px;flex-wrap:wrap}
.confirm .tools button:first-child{margin-right:auto}
.confirm .tools button:not(.primary){font-size:13px}
.assistant .plan{font-size:12px;padding:5px 2px;gap:5px}
.quick{overflow-x:auto;white-space:nowrap;font-size:12px;margin-bottom:6px}
.quick button{flex-shrink:0}
.assistant .quick button{background:var(--wash);font-size:12px}
.assistant .quick button:hover:not(:disabled){background:var(--tint)}
.composer{padding:7px;border:1px solid var(--tp-border-strong);border-radius:12px;align-items:flex-end}
.composer:focus-within{border-color:var(--action);box-shadow:0 0 0 2px var(--tint)}
textarea{background:transparent;resize:none;flex:1;min-width:0;border:0;color:inherit;font:inherit;padding:2px 6px}
textarea::placeholder{color:var(--tp-text-muted)}
.assistant textarea:focus-visible{outline:none}
.assistant .primary{color:white;background:#087869;padding:7px 12px}
.assistant .primary:hover:not(:disabled){background:#075853}
.composer .primary{height:34px;width:34px;border-radius:10px}
footer small{margin-left:auto;font-size:11px}
.composer-hint{margin-top:4px}
@media(max-width:520px){
  .assistant,.launch{right:10px;bottom:calc(10px + env(safe-area-inset-bottom))}
  .assistant{width:calc(100vw - 20px);height:min(704px,calc(100dvh - 20px - env(safe-area-inset-bottom) - env(safe-area-inset-top) - var(--tp-notice-height, 0px)))}
  .launch{height:46px;width:46px;padding:0}
  .launch span,footer small{display:none}
  .assistant .scope-toggle{gap:3px}
  .confirm .tools{gap:4px;font-size:13px}
  .assistant .confirm .tools button{padding:8px 7px}
  .assistant .quick button{min-height:34px}
  .scope,footer,.confirm{padding-inline:12px}
}
@media(max-height:595px){
  .assistant{overflow-y:auto;overscroll-behavior:contain}
  header{padding-block:5px}
  .assistant nav button{padding-block:4px}
  .scope,footer{padding-block:4px}
  .feed{flex:1 1 auto;min-height:50px;padding:6px 12px}
  .confirm{flex:none;max-height:none}
  .steps{flex:1 0 165px}
  .quick,footer small{display:none}
  textarea{max-height:42px}
}
@media(max-height:430px){
  .assistant{
    right:calc(6px + env(safe-area-inset-right));bottom:calc(6px + env(safe-area-inset-bottom));
    width:min(560px,calc(100vw - 12px - env(safe-area-inset-left) - env(safe-area-inset-right)));
    height:calc(100dvh - 12px - env(safe-area-inset-top) - env(safe-area-inset-bottom) - var(--tp-notice-height, 0px));
    border-radius:12px
  }
  .assistant header{padding:2px 10px}
  .assistant header button,.assistant nav button,.assistant .scope-toggle{padding-block:3px}
  .assistant .scope{row-gap:1px}
  .scope select{padding:4px}
  .composer{padding:3px 5px;align-items:center}
  textarea{height:28px;line-height:22px}
  .composer-hint{margin:0}
  .assistant .plan{padding-block:2px}
  .assistant .feed{min-height:32px}
  .assistant .steps{flex:1;min-height:0}
  .assistant .paths{max-height:25dvh}
  .assistant .confirm:not(.steps){flex:1;min-height:0}
}
</style>
