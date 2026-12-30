<script setup>
import FileMark from '@/components/FileMark.vue'
import ModelPicker from '@/components/library/ModelPicker.vue'
import {useLibraryModel} from '@/stores/libraryModel'
import SourceContext from '@/components/SourceContext.vue'
import FileTags from '@/components/library/FileTags.vue'
import TagFilter from '@/components/library/TagFilter.vue'
import TagReview from '@/components/library/TagReview.vue'
import GuidedUpload from '@/components/library/GuidedUpload.vue'
import { ref, shallowRef, computed, onMounted, onBeforeUnmount, nextTick, watch, provide } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import client, { tokenStorage } from '@/api/http'
import { useAuthStore } from '@/stores/auth'
import { libraryClient, libraryClientKey, librarySession, LibrarySessionChanged } from '@/utils/librarySession'
import { publishLibraryScope } from '@/stores/libraryScope'
import { generationScope, isVersionConflict, LibraryScopeChanged, librarySnapshot, requireSameFiles } from '@/utils/librarySnapshot'
import { confirmedTagMatches, exactTagQuery, hasTag, matchesTags, queryTags, tagIndex } from '@/utils/libraryTags'
import { folderResolver, uploadBody, uploadParts, validLibraryName } from '@/utils/libraryUpload'
import EvidenceGraph from './EvidenceGraph.vue'

const sessionIssue=ref('')
const session=librarySession(useAuthStore(),tokenStorage,message=>{sessionIssue.value=message})
const http=libraryClient(client,session,()=>model.value)
provide(libraryClientKey,http)
const libraryRoot=ref(), fileTable=ref(), availableWidth=ref(window.innerWidth), showHelp=ref(false), progress=ref('')
const narrow=computed(()=>availableWidth.value<690)
const roomy=computed(()=>availableWidth.value>810)
let resize
onMounted(()=>{
 resize=new ResizeObserver(([entry])=>{availableWidth.value=entry.contentRect.width})
 resize.observe(libraryRoot.value)
})
onBeforeUnmount(()=>resize?.disconnect())
const analysisTools=[
 {op:'graph',label:'知识图谱',icon:'Share'},
 {op:'related',label:'语义检索',icon:'Search'},
 {op:'ask',label:'问答',icon:'ChatLineRound'},
 {op:'summary',label:'摘要',icon:'Document'},
 {op:'report',label:'专题报告',icon:'Notebook'}
]
const route=useRoute(), router=useRouter()
const spaces=ref([]), key=ref(''), files=ref([]), selected=ref([]), parent=ref(''), search=ref(''), category=ref('')
const listReady=ref(false), listIssue=ref('')
const tagFilters=ref([]), tagFilterOpen=ref(false), tagReview=ref(), guided=ref(), metadataIssue=ref(false)
const reviewDialog=ref(), uploadDialog=ref()
const models=useLibraryModel(),model=computed(()=>models.selected)
const modelPreference=ref(false), busy=ref(false), picker=ref(), replacement=ref()
const targets=ref([]), linked=ref([]), focus=ref(), pages=ref([]), panel=ref(''), destination=ref('')
const query=ref(''), result=ref(), graph=ref(true), operation=ref('ask'), scope=ref([]), graphReady=ref(false)
const url=computed(()=>'/library/'+key.value)
const folders=computed(()=>files.value.filter(f=>f.kind==='folder'))
const categories=computed(()=>[...new Set(files.value.map(f=>f.category).filter(Boolean))])
// 普通目录不限制 ID。关联入口在请求完成前、失败时都保持空范围。
const relatedRequest=computed(()=>'target' in route.query
 ? {space:key.value,kind:route.query.kind,target:route.query.target}:null)
const relation=shallowRef(null)
const included=computed(()=>!relatedRequest.value?null:
 relation.value?.request===relatedRequest.value?relation.value.ids:[])
const relatedError=ref(false)
const folderById=computed(()=>new Map(folders.value.map(f=>[f.id,f])))
const treePath=(id)=>{
  const path=[]
  while(id){
    const item=folderById.value.get(id)
    if(!item||path.includes(item))break
    path.unshift(item);id=item.parent
  }
  return path
}
const childCounts=computed(()=>{
 const counts=new Map()
 for(const item of files.value)counts.set(item.parent,(counts.get(item.parent)||0)+1)
 return counts
})
const folderSize=f=>(childCounts.value.get(f.id)||0)+' 项'
const formatSize=n=>n<1024?n+' B':n<1048576?(n/1024).toFixed(1)+' KB':(n/1048576).toFixed(1)+' MB'
const path=computed(()=>treePath(parent.value))
const directory=ref(), hits=ref(new Map()), searching=ref(false), searchError=ref('')
const deep=ref(true), layout=ref('专题报告'), withActivity=ref(false)
const batchRows=ref([]), moveBatch=ref(false), reportOutline=ref('')
const checkedRows=computed(()=>batchRows.value.filter(row=>row.take))
function invalidLabel(row){
 return !validLibraryName(row.label.trim(),60)
}
const invalidRows=computed(()=>checkedRows.value.filter(invalidLabel))
const useModel=computed({
 get:()=>Boolean(model.value)&&(operation.value==='classify'||modelPreference.value),
 set:value=>{if(operation.value!=='classify')modelPreference.value=value}
})
const generationSettings=computed(()=>({
 mode:operation.value,graph:operation.value==='ask'&&graph.value,
 layout:layout.value,query:query.value.trim(),intro:reportOutline.value.trim(),
 activity:withActivity.value,model:useModel.value
}))
const generatedSettings=ref('')
const analysisPanel=ref(), generationConflict=ref(false)
const staleResult=computed(()=>result.value&&
 (generationConflict.value||generatedSettings.value!==JSON.stringify(generationSettings.value)))
const term=computed(()=>search.value.trim())
const exact=computed(()=>exactTagQuery(term.value))
const recentTags=computed(()=>tagIndex(files.value).map(item=>item.tag))
const editableSelected=computed(()=>selected.value.filter(file=>file.editable))
const fullPath=f=>treePath(f.parent).map(p=>p.name).join(' / ')
const inScope=f=>f.parent===parent.value||
 (deep.value&&(!parent.value||treePath(f.parent).some(p=>p.id===parent.value)))
const candidates=computed(()=>!listReady.value?[]:files.value.filter(f=>{
 if(included.value&&!included.value.includes(f.id))return false
 if(!inScope(f)||category.value&&f.category!==category.value)return false
 if(!term.value)return true
 return (!exact.value&&(f.name+' '+f.category).toLowerCase().includes(term.value.toLowerCase()))||hits.value.has(f.id)
}))
const results=computed(()=>tagFilters.value.length?candidates.value.filter(f=>matchesTags(f,tagFilters.value)):candidates.value)
const documents=computed(()=>results.value.filter(f=>f.kind!=='folder'))
const count=computed(()=>documents.value.length)
// 分层浏览时只显示本层文件，分析范围可能更大。允许就地展开，核对实际会分析的文件。
const flatView=ref(false)
const filteredQuery=computed(()=>Boolean(term.value||category.value||tagFilters.value.length))
const filtering=computed(()=>filteredQuery.value||Boolean(included.value))
const nestedCount=computed(()=>documents.value.filter(f=>f.parent!==parent.value).length)
const canExpand=computed(()=>!filtering.value && deep.value && nestedCount.value>0)
const flattened=computed(()=>canExpand.value && flatView.value)
const filtered=computed(()=>flattened.value?documents.value:
 results.value.filter(f=>filtering.value||f.parent===parent.value))
const scopeCount=computed(()=>selected.value.length||count.value)
const unavailable=computed(()=>!listReady.value||metadataIssue.value||relatedError.value||Boolean(searchError.value||sessionIssue.value))
const analysisDisabled=computed(()=>searching.value||unavailable.value||!scopeCount.value||scopeCount.value>60)
const hasSubfolders=computed(()=>folders.value.some(f=>f.parent===parent.value))
const pickedIds=computed(()=>new Set(selected.value.map(f=>f.id)))
const rowStyle=({row})=>pickedIds.value.has(row.id)?'is-picked':''
function resetFilters(){
 category.value='';search.value='';tagFilters.value=[]
}
function toggleTag(tag){
 tagFilters.value=hasTag(tagFilters.value,tag)?tagFilters.value.filter(t=>!hasTag([t],tag)):[...tagFilters.value,tag]
}
watch([parent,deep,key],()=>{flatView.value=false})
watch([term,key,files,listReady],([q,space],_,cleanup)=>{
 hits.value=new Map()
 searchError.value=''
 searching.value=Boolean(listReady.value&&q&&space)
 if(!searching.value)return
 if(exactTagQuery(q)){
  // Metadata-only lookup on the same authorized snapshot as the table and assistant.
  try{
   for(const {id,hit} of confirmedTagMatches(files.value,queryTags(q)))hits.value.set(id,hit)
  }catch(e){searchError.value=e.message+'。请用 #标签名 检索。'}
  searching.value=false
  return
 }
 const ctrl=new AbortController()
 const timer=setTimeout(async()=>{
  try{
   const rows=await http.get('/library/'+space+'/search',{params:{q},signal:ctrl.signal,silent:true})
   if(!ctrl.signal.aborted)hits.value=new Map(rows.map(h=>[h.id,h]))
  }catch{
   if(!ctrl.signal.aborted)searchError.value='正文检索失败，暂时仅显示名称和分类匹配项。'
  }finally{if(!ctrl.signal.aborted)searching.value=false}
 },220)
 cleanup(()=>{clearTimeout(timer);ctrl.abort()})
})
function selectedDocs(){
 if(!selected.value.length)return documents.value
 const visible=new Set(documents.value)
 return selected.value.filter(f=>visible.has(f))
}
async function prepareBatch(){
 const list=selectedDocs().filter(f=>f.editable)
 if(!list.length||list.length>60)return ElMessage.warning('每次请选择 1 至 60 份可编辑文件')
 moveBatch.value=false
 batchRows.value=list.map(f=>({...f,label:f.category,take:true}))
 panel.value='batch'
}
async function suggestBatch(){
 let failed=0
 const checked=checkedRows.value
 await checkFiles(checked.map(f=>f.id))
 for(const [i,row] of checked.entries()){
  progress.value='正在核对分类 '+(i+1)+' / '+checked.length
  try{
   const r=await http.post(url.value+'/generate',{...generationScope([row]),mode:'classify',useModel:true},{timeout:85000,silent:true})
   const v=r.text.replace(/^分类[：: ]*/,'').replace(/[。.]$/,'').trim()
   if(!v||v.length>24||/[\n\[\]\\/]/.test(v))throw Error()
   row.suggestion=v
   row.suggestionFailed=false
   if(!row.edited)row.label=v
  }catch(e){
   if(e instanceof LibrarySessionChanged)throw e
   if(isVersionConflict(e))throw new LibraryScopeChanged(e.message)
   row.suggestionFailed=true
   row.suggestion=''
   failed++
  }
 }
 if(failed)ElMessage.warning(failed+' 份未获得有效建议，已保留现有输入')
}
async function organize(){
 if(!checkedRows.value.length||invalidRows.value.length)return ElMessage.warning('请勾选文件并核对目标分类')
 await checkFiles(checkedRows.value.map(f=>f.id))
 const changes=checkedRows.value.map(r=>({id:r.id,parent:r.parent,revision:r.revision,category:r.label.trim()}))
 await http.post(url.value+'/organize',{changes,destination:parent.value,move:moveBatch.value})
 for(const change of changes)pendingLabels.value.delete(change.id)
 panel.value=''
 await refresh()
 ElMessage.success('已整理 '+changes.length+' 份文件')
}
function referencedText(){
 const r=result.value
 const sources=r.sources.map((s,i)=>{
  const item=files.value.find(f=>f.id===s.id)
  return '['+(i+1)+'] '+(item&&fullPath(item)?fullPath(item)+'/':'')+s.name+' v'+s.revision+' · '+s.locator+'  '+s.body
 })
 return r.text+'\n\n## 引用原文\n'+sources.join('\n')
}
async function exportWord(){
 const blob=await http.post('/library/export/word',{text:referencedText()},{responseType:'blob'})
 save(blob,(operation.value==='report'?layout.value:labels[operation.value])+'.docx')
}
async function archive(){
 const name=await promptName('保存到当前目录',layout.value+'.md')
 if(!canUseList())return
 if(!name.toLowerCase().endsWith('.md'))return ElMessage.warning('请使用 .md 扩展名')
 const data=new FormData()
 data.append('file',new Blob([referencedText()]),name)
 await http.post(url.value+'/upload',data,{params:{parent:parent.value},headers:{'Content-Type':'multipart/form-data'}})
 panel.value=''
 await refresh()
 ElMessage.success('已保存 '+name)
}

const labels={ask:'跨文档问答',summary:'内容摘要',report:'专题报告',classify:'分类建议'}
const title=computed(()=>({related:'语义检索',batch:'批量归类',preview:focus.value?.name,graph:'知识图谱',move:'移动到',share:'发布团队副本',link:'关联日程与日志',ai:labels[operation.value]})[panel.value])
function canUseList(){
 return mounted&&listReady.value&&!queuedStart&&!sessionIssue.value
}
function run(fn){
 if(canUseList())return perform(fn)
}
// 只有入口加载、切换空间和重试可以在列表尚未就绪时执行。
async function perform(fn){
 if(!mounted||busy.value)return
 busy.value=true
 try{await fn()}catch(e){
  if(fn===generate&&panel.value==='ai'&&isVersionConflict(e)){
   generationConflict.value=true
   analysisPanel.value?.scrollTo({top:0})
  }else if(e!=='cancel'&&e!=='close'&&!e?.response&&!e?.code)ElMessage.error(e.message||'操作未完成')
 }
 finally{
  busy.value=false;progress.value=''
  if(queuedStart&&mounted){
   queuedStart=false
   void perform(start)
  }
 }
}
function clearSelection(){
 selected.value=[]
 fileTable.value?.clearSelection()
}
function navigate(id=''){
 if(tagReview.value||guided.value)return
 parent.value=id;resetFilters();clearSelection()
}
function selectRows(rows){
 const visible=new Set(filtered.value)
 selected.value=rows.filter(f=>visible.has(f)&&f.kind!=='folder')
}
async function loadRelated(){
 const request=relatedRequest.value
 relation.value=null;relatedError.value=false
 if(!request)return
 clearSelection()
 try{
  const ids=await http.get('/library/'+request.space+'/related',{
   params:{kind:request.kind,target:request.target},silent:true
  })
  if(!Array.isArray(ids))throw Error()
  if(request===relatedRequest.value)relation.value={request,ids}
 }catch{
  if(request===relatedRequest.value)relatedError.value=true
 }
}
let mounted=true, entryVersion=0, queuedStart=false, retryEntry=true, cancelToolWait
function resetList(){
 listReady.value=false
 metadataIssue.value=false
 listIssue.value=''
 clearSelection()
 files.value=[]
 relation.value=null
 relatedError.value=false
 replacement.value=null
}
// 助手保存完成时，用户可能已打开文件操作窗口。分析窗口和草稿不依赖 focus。
function rememberFileDialog(){
 const file=focus.value, mode=panel.value, maintenanceMode=maintenance.value
 if(mode ? !['preview','move','share','link'].includes(mode) : maintenanceMode!=='versions')return
 if(!listReady.value||!file||!files.value.includes(file))return
 const snapshot=librarySnapshot(files.value,[file.id])
 const target=mode==='move'&&destination.value
 const targetSnapshot=target&&librarySnapshot(files.value,[target])
 return ()=>{
  // 请求期间已关闭或切换的窗口不再处理。
  if(focus.value!==file||panel.value!==mode||maintenance.value!==maintenanceMode)return
  const current=files.value.find(f=>f.id===file.id)
  if(!current||snapshot==null||librarySnapshot(files.value,[file.id])!==snapshot){
   if(mode)panel.value=''
   else maintenance.value=''
   if(mode==='preview')pages.value=[]
   focus.value=null
   ElMessage.warning('文件已变化，请重新打开。')
   return
  }
  focus.value=current
  if(target&&destination.value===target&&(!targetSnapshot||librarySnapshot(files.value,[target])!==targetSnapshot)){
   destination.value=undefined
   ElMessage.warning('目标目录已变化，请重新选择。')
  }
 }
}
async function refresh(params={}){
 const updateDialog=rememberFileDialog()
 resetList()
 const base=url.value
 const current=()=>mounted&&base===url.value&&!queuedStart
 try{
  const entries=await http.get(base,{silent:true})
  if(!current())return
  if(!Array.isArray(entries))throw Error()
  // 先验证深链接，再一次性发布目录及文件，失效入口不能回落到根目录。
  const doc='preview' in params ? entries.find(f=>f.id===params.preview&&f.kind!=='folder') : null
  if('preview' in params&&!doc){
   listIssue.value='找不到指定的文件，请重新选择。'
   return
  }
  const directoryId='folder' in params ? params.folder : doc?.parent??parent.value
  if(('folder' in params&&!directoryId)||
     (directoryId&&!entries.some(f=>f.kind==='folder'&&f.id===directoryId))||
     (doc&&doc.parent!==directoryId)){
   listIssue.value='指定目录不可用，已暂停分析。请返回个人空间或重新选择。'
   return
  }
  if(doc){
   try{
    const contents=await http.post(base+'/passages',[doc.id],{silent:true})
    if(!current())return
    if(!Array.isArray(contents))throw Error()
    pages.value=contents
   }catch{
    if(current())listIssue.value='文件预览加载失败，请重新加载或返回个人空间。'
    return
   }
  }
  await loadRelated()
  if(!current())return
  parent.value=directoryId
  files.value=entries
  if(doc){focus.value=doc;panel.value='preview'}
  else updateDialog?.()
  listReady.value=true
 }catch{
  if(current())listIssue.value='文件列表加载失败，已暂停分析。请重新加载后核对资料。'
 }finally{
  if(!listReady.value){
   panel.value='';maintenance.value='';pages.value=[];focus.value=null
  }
 }
}
function confirmTagNavigation(){
 return (reviewDialog.value||uploadDialog.value)?.confirmNavigation()??true
}
onBeforeRouteUpdate(confirmTagNavigation)
onBeforeRouteLeave(confirmTagNavigation)
async function openLibraryEntry(){
 const version=entryVersion
 if(await confirmTagNavigation()&&mounted&&version===entryVersion)requestStart()
}
// 入口转换只重放最新的一次导航，不重放任何写操作。
function requestStart(){
 entryVersion++
 closeTagTools()
 listReady.value=false
 clearSelection()
 cancelToolWait?.()
 if(busy.value){queuedStart=true;return}
 void perform(start)
}
onBeforeUnmount(()=>{mounted=false;entryVersion++;cancelToolWait?.()})
async function start(){
 const version=entryVersion
 const params={...route.query}
 const current=()=>mounted&&version===entryVersion&&route.path==='/u/library'
 retryEntry=true
 panel.value='';maintenance.value=''
 resetList()
 navigate()
 let data
 try{data=await http.get('/library',{silent:true})}
 catch{
  listIssue.value='文件空间加载失败，已暂停分析。请重新加载。'
  return
 }
 if(!current())return
 spaces.value=data.spaces;models.configure(data)
 const desired=params.team?'t'+params.team:params.space
 const selectedSpace=desired?data.spaces.find(s=>s.key===desired):data.spaces[0]
 if(!selectedSpace){
  key.value=''
  listIssue.value='指定的文件空间不可用，请返回个人空间或重新选择。'
  return
 }
 key.value=selectedSpace.key
 await changeSpace(params)
 if(!current()||!listReady.value)return
 if(params.category)category.value=String(params.category)
 if(params.q)search.value=String(params.q).slice(0,120)
 retryEntry=false
 if(['graph','batch','report','ask','related'].includes(params.tool)){
  await nextTick()
  if(!current())return
  if(searching.value)await new Promise(resolve=>{
   const stop=watch(searching,active=>{if(!active){stop();resolve()}})
   cancelToolWait=()=>{stop();resolve()}
  })
  cancelToolWait=null
  if(!current()||unavailable.value)return
  if(params.tool==='batch')await prepareBatch()
  else await openTool(params.tool)
 }
}
async function changeSpace(params){
 listReady.value=false
 navigate();result.value=null;pages.value=[];graphReady.value=false
 await refresh(params)
}
function chooseSpace(){
 retryEntry=false
 void perform(changeSpace)
}
let confirmingRefresh=false
async function refreshList(){
 if(!listReady.value||busy.value||confirmingRefresh||panel.value||maintenance.value||tagReview.value||guided.value||tagFilterOpen.value)return
 const context=entryVersion, target=url.value
 if(selected.value.length){
  confirmingRefresh=true
  try{
   await ElMessageBox.confirm(
    '刷新会清除已勾选的 '+selected.value.length+' 份文件。请重新勾选并核对分析范围。','刷新文件列表',
    {confirmButtonText:'刷新并清除勾选',cancelButtonText:'取消'})
  }catch{return}
  finally{confirmingRefresh=false}
 }
 if(mounted&&entryVersion===context&&url.value===target&&!queuedStart&&!busy.value){
  await run(refresh)
  return listReady.value
 }
}
function retryList(){
 if(retryEntry)requestStart()
 else void perform(refresh)
}
function homeSpace(){
 if(route.fullPath==='/u/library')requestStart()
 else router.push('/u/library')
}
function closeTagTools(){
 tagReview.value=null;guided.value=null;tagFilterOpen.value=false
}
watch([key,parent],closeTagTools,{flush:'sync'})
function startGuided(){
 if(!canUseList()||busy.value)return
 const version=entryVersion, space=key.value, folder=parent.value
 guided.value={current:()=>canUseList()&&entryVersion===version&&key.value===space&&parent.value===folder}
}
function reviewTags(file){
 if(!canUseList()||metadataIssue.value)return
 if(file&&!files.value.includes(file))return
 if(!file&&(!editableSelected.value.length||editableSelected.value.length>60))return
 const docs=file?[file]:selectedDocs()
 if(file||docs.some(f=>f.editable))tagReview.value={documents:docs,batch:!file}
}
// Refresh a metadata write without clearing the user's unrelated selections or closing a preview.
async function reloadMetadata(signal){
 const version=entryVersion, base=url.value, folder=parent.value
 const current=()=>canUseList()&&!signal.aborted&&entryVersion===version&&base===url.value&&folder===parent.value
 const fresh=await http.get(base,{silent:true,signal})
 if(!current()||!Array.isArray(fresh))throw Error('文件空间已变化，请重新核对。')
 if(folder&&!fresh.some(f=>f.id===folder&&f.kind==='folder'))throw Error('当前目录已变化，请刷新列表。')
 const picks=pickedIds.value
 if(panel.value==='preview'){
  const doc=fresh.find(f=>f.id===focus.value.id)
  if(doc&&doc.revision===focus.value.revision)focus.value=doc
  else{panel.value='';focus.value=null;pages.value=[]}
 }
 metadataIssue.value=false
 files.value=fresh
 await nextTick()
 if(searching.value&&!signal.aborted)await new Promise(resolve=>{
  const stop=watch(searching,active=>{if(!active)finish()})
  function finish(){stop();signal.removeEventListener('abort',finish);resolve()}
  signal.addEventListener('abort',finish,{once:true})
 })
 if(!current())throw Error('文件空间已变化，请重新核对。')
 for(const f of filtered.value)if(picks.has(f.id))fileTable.value?.toggleRowSelection(f,true)
 return files.value
}
onMounted(requestStart)
watch(()=>route.fullPath,()=>{if(route.path==='/u/library')requestStart()})

async function checkFiles(ids,expected=librarySnapshot(files.value,ids)){
 if(unavailable.value||searching.value||queuedStart)throw Error('请等待资料范围加载完成后再操作。')
 const base=url.value
 const current=await http.get(base)
 if(!mounted||base!==url.value||queuedStart)throw Error('文件空间已切换，请重新核对资料。')
 requireSameFiles(expected,current,ids)
}
async function promptName(title,initial='',isCategory=false){
 const answer=await ElMessageBox.prompt('',title,{inputValue:initial,
  inputValidator:isCategory ? label=>!invalidLabel({label:label||''})||'分类请用 1 至 60 个字符，不能只用点或包含斜杠等文件名禁用字符' : undefined,
  inputPattern:/\S/,inputErrorMessage:'请填写内容',confirmButtonText:'保存',cancelButtonText:'取消'})
 return answer.value.trim()
}
async function create(){
 const name=await promptName('新建文件夹')
 if(!canUseList())return
 await http.post(url.value+'/folder',null,{params:{name,parent:parent.value}})
 flatView.value=false;await refresh()
 ElMessage.success('已在当前目录新建「'+name+'」')
}
const semantic=ref(false)
const pendingLabels=ref(new Map())
const reviewFiles=computed(()=>documents.value.filter(file=>{
 const suggestion=pendingLabels.value.get(file.id)
 return file.editable&&suggestion?.revision===file.revision&&suggestion.category===file.category
}))
watch(key,()=>{pendingLabels.value.clear();semantic.value=false;modelPreference.value=false})
watch(model,()=>{semantic.value=false;modelPreference.value=false},{flush:'sync'})
watch(()=>Boolean(busy.value||guided.value||tagReview.value||panel.value),locked=>{models.libraryBusy=locked},{flush:'sync'})
onBeforeUnmount(()=>{models.libraryBusy=false})
function reviewClassification(){
 moveBatch.value=false
 batchRows.value=reviewFiles.value.slice(0,60).map(f=>({...f,label:pendingLabels.value.get(f.id).label,suggestion:pendingLabels.value.get(f.id).label,take:false}))
 panel.value='batch'
}
async function upload(event){
 const list=Array.from(event.target.files);event.target.value=''
 if(!list.length)return
 const failed=[]
 const importParent=folderResolver(files.value,path.value,(parent,name)=>{
  if(!canUseList())throw Error('文件空间已变化')
  return http.post(url.value+'/folder',null,{params:{parent,name}})
 })
 const replacing=event.target===picker.value?replacement.value:null
 for(const [index,file] of list.entries()){
  if(!canUseList())return
  progress.value='正在处理 '+(index+1)+' / '+list.length+'  ·  '+file.name.slice(0,45)
  try{
   const {parent:parentId}=await importParent(uploadParts(file))
   if(!canUseList())return
   const body=uploadBody(file)
   const id=await http.post(url.value+'/upload',body,{params:{parent:parentId,replace:replacing?.id},headers:{'Content-Type':'multipart/form-data'},timeout:90000})
   if(canUseList()&&semantic.value&&!replacing){
    try{
     // The upload endpoint creates a new file at v1 with no prior tag edits.
     const initial=generationScope([{id,revision:1,tagVersion:0}])
     const suggestion=await http.post(url.value+'/generate',{...initial,mode:'classify',useModel:true},{timeout:85000})
     const label=suggestion.text.trim().replace(/^分类[：: ]*/,'').replace(/[。.]$/,'')
     if(!label||label.length>24||/[\n\[\]]/.test(label))throw Error('分类建议过长')
     const source=suggestion.sources[0]
     if(label!==source.category){
      if(source.category==='其他资料'){
       const changes=[{id,parent:parentId,revision:source.revision,category:label}]
       await http.post(url.value+'/organize',{changes,move:false})
      }else pendingLabels.value.set(id,{revision:source.revision,category:source.category,label})
     }
    }catch(e){
     if(e instanceof LibrarySessionChanged)throw e
     ElMessage.warning(file.name+' 已上传，保留本地规则分类')
    }
   }
  }catch(e){
   if(e instanceof LibrarySessionChanged)throw e
   failed.push((file.webkitRelativePath||file.name)+' '+(e.response?.data?.message||e.message))
  }
 }
 await refresh()
 progress.value=''
 if(failed.length)await ElMessageBox.alert(failed.join('；'),'部分文件未导入')
 else ElMessage.success('已处理 '+list.length+' 份文件')
}
async function choose(f){
 if(!canUseList())return
 replacement.value=f;await nextTick()
 if(canUseList())picker.value.click()
}
function save(blob,name){
 const a=document.createElement('a');a.download=name;a.href=URL.createObjectURL(blob);a.click()
 setTimeout(()=>URL.revokeObjectURL(a.href),3000)
}
const maintenance=ref(''), records=ref([])
const maintenanceLabels={trash:'回收站',duplicates:'重复文件',versions:'版本历史'}
watch(key,()=>{maintenance.value='';records.value=[]})
async function inspect(mode,file){
 const endpoint=mode==='versions'?file.id+'/versions':mode
 const rows=await http.get(url.value+'/'+endpoint)
 if(mode==='duplicates'){
  const byId=new Map(files.value.map(f=>[f.id,f]))
  records.value=rows.map(ids=>ids.map(id=>byId.get(id)).filter(Boolean)).filter(group=>group.length>1)
 }else records.value=rows
 maintenance.value=mode
}
async function maintain(op,row){
 const mode=maintenance.value
 const target=mode==='versions'?focus.value:row
 const base=url.value
 const [label,message]={
  revert:['恢复版本','将正文、分类和标签恢复到 v'+row.revision+'，保留当前名称和目录。现有内容会存为历史版本，建议和摘要需重新提取。'],
  restore:['还原','原目录不存在时，将还原到根目录。'],
  purge:['永久删除','原件、所有历史版本、索引和关联将永久删除，此操作无法撤销。'],
  remove:['移入回收站','此文件可在回收站还原，其他副本保持不变。']
 }[op]
 await ElMessageBox.confirm(message,label+'「'+target.name+'」',{type:'warning',confirmButtonText:label,cancelButtonText:'取消'})
 if(!canUseList()||base!==url.value||mode!==maintenance.value)return
 if(op==='revert')await http.post(base+'/'+target.id+'/versions/'+row.revision+'/restore',null,{timeout:90000})
 else if(op==='restore')await http.post(base+'/trash/'+row.id+'/restore')
 else await http.delete(base+(op==='purge'?'/trash/':'/')+row.id)
 maintenance.value=''
 await refresh()
 ElMessage.success(label+'成功')
 if(mode!=='versions'&&canUseList())await inspect(mode)
}
async function action(op,f){
 if(!canUseList()||!files.value.includes(f))return
 if(op==='tags')return reviewTags(f)
 focus.value=f;destination.value=op==='move'?undefined:''
 const base=url.value+'/'+f.id
 if(op==='versions')return inspect(op,f)
 if(op==='preview'){
  if(f.kind==='folder'){navigate(f.id);return}
  pages.value=await http.post(url.value+'/passages',[f.id]);panel.value=op;return
 }
 if(op==='download'){
  const blob=await http.get(base+'/download',{responseType:'blob'})
  save(blob,f.name);return
 }
 if(op==='replace'){await choose(f);return}
 if(op==='delete'){
  await ElMessageBox.confirm('将「'+f.name+'」移入回收站后，检索和 AI 分析将不再使用它。','移入回收站',{type:'warning',confirmButtonText:'移入回收站',cancelButtonText:'取消'})
  if(!canUseList())return
  await http.delete(base)
 }else if(op==='rename'||op==='category'){
  const prop=op==='rename'?'name':'category'
  const value=await promptName(prop==='name'?'重命名':'校正分类',f[prop],prop==='category')
  if(!canUseList())return
  await http.put(base,{[prop]:value})
 }else{
  if(op==='link'){
   targets.value=await http.get(url.value+'/targets');linked.value=await http.get(base+'/links')
  }
  panel.value=op;return
 }
 await refresh()
 if(op==='delete')ElMessage.success('已移入回收站，可在回收站还原')
 if(op==='category')ElMessage.success('已更新分类')
 if(op==='rename')ElMessage.success('已重命名')
}
const moveDestinations=computed(()=>folders.value.filter(f=>
 !treePath(f.id).some(p=>p.id===focus.value?.id)))
const shareDestinations=computed(()=>spaces.value.filter(s=>s.key.startsWith('t')))
async function confirmAction(){
 const base=url.value+'/'+focus.value.id
 const moving=panel.value==='move'
 if(moving)await http.put(base,{parent:destination.value})
 else await http.post(base+'/share',null,{params:{target:destination.value}})
 panel.value='';await refresh();ElMessage.success(moving?'已移动到目标目录':'团队副本已创建')
}
const hasLink=t=>linked.value.some(v=>v.kind===t.kind&&v.target===t.target)
async function toggle(t){
 const base=url.value+'/'+focus.value.id
 await http.post(base+'/link',null,{params:{kind:t.kind,target:t.target,remove:hasLink(t)}})
 await loadRelated()
 linked.value=await http.get(base+'/links')
}
const matches=ref(null), phrase=ref('')
async function rankFiles(){
 const q=phrase.value.trim()
 if(q.length<2)return ElMessage.warning('请至少输入两个字')
 await checkFiles(scope.value,toolSnapshot)
 const rows=await http.post(url.value+'/semantic',{ids:scope.value,q},{timeout:60000})
 if(panel.value!=='related'||phrase.value.trim()!==q)return
 matches.value=rows.map(hit=>{
  const file=files.value.find(f=>f.id===hit.id)
  return {...hit,file,path:[fullPath(file),file.name].filter(Boolean).join(' / ')}
 })
}
const anchors=ref(null)
const graphFiles=ref([])
let toolSnapshot
function reportFromGraph(hits,label){
 if(!hits.length||hits.length>512)return
 if(librarySnapshot(files.value,scope.value)!==toolSnapshot)return ElMessage.warning('资料范围已变化，请重新打开图谱。')
 scope.value=[...new Set(hits.map(p=>p.id))]
 toolSnapshot=librarySnapshot(files.value,scope.value)
 anchors.value=hits.map(({id,revision,seq})=>({id,revision,seq}))
 generationConflict.value=false
 result.value=null;operation.value='report';panel.value='ai'
 reportOutline.value='';withActivity.value=false
 query.value=(label.replace(/^实体提及 · /,'')+'专题报告').slice(0,300)
}
async function openTool(op,batch=selectedDocs()){
 anchors.value=null
 if(op==='report'){reportOutline.value='';withActivity.value=false}
 if(!batch.length||batch.length>60)return ElMessage.warning('请选择 1 至 60 份文件')
 generationConflict.value=false
 scope.value=batch.map(f=>f.id)
 toolSnapshot=librarySnapshot(files.value,scope.value)
 graphReady.value=panel.value==='related';result.value=null;query.value=''
 if(op==='related'){
  phrase.value=search.value;matches.value=null;panel.value='related';return
 }
 if(op==='graph'){
 await checkFiles(scope.value,toolSnapshot)
 graphFiles.value=batch.map(({id,tags})=>({id,tags}))
 pages.value=await http.post(url.value+'/passages',scope.value)
 const paths=new Map(files.value.map(f=>[f.id,[fullPath(f),f.name].filter(Boolean).join('/')]))
 pages.value=pages.value.map(p=>({...p,name:paths.get(p.id)||p.name}))
 panel.value='graph'}
 else{operation.value=op;panel.value='ai'}
}
async function generate(){
 if(generationConflict.value)return
 if(operation.value==='ask'&&query.value.trim().length<2)return ElMessage.warning('请输入至少两个字的问题')
 requireSameFiles(toolSnapshot,files.value,scope.value)
 const reviewed=generationScope(files.value,scope.value)
 const draft=result.value, previousText=draft?.text
 await checkFiles(reviewed.ids,toolSnapshot)
 const report=operation.value==='report'
 const settings=generationSettings.value
 const heading=settings.query||settings.layout
 progress.value=report?'正在整理报告与引用…':'正在分析所选资料…'
 const r=await http.post(url.value+'/generate',{
  ...reviewed,mode:operation.value,layout:report?settings.layout:undefined,anchors:report?anchors.value:undefined,
  query:report?heading:query.value,graph:graph.value,hybrid:true,useModel:settings.model
 },{timeout:140000,inlineConflict:true})
 if(report){
  const headers={'专题报告':'资料范围','项目验收报告':'验收材料与交付范围','课程结课报告':'课程学习范围'}
  const filesUsed=[...new Map(r.sources.map(s=>[s.id,s])).values()]
  const groups=[...new Set(filesUsed.map(f=>f.category))]
  const summary=groups.map(c=>c+' '+filesUsed.filter(f=>f.category===c).length+' 份').join('、')
  const custom=settings.intro
  const intro='## '+headers[settings.layout]+'\n共 '+filesUsed.length+' 份资料，涵盖 '+summary+'。'
  const coverage='\n附录列出 '+r.sources.length+' 个原文片段'+(anchors.value?'，从图谱选中的 '+anchors.value.length+' 个片段中提取。':'。')
  r.text='# '+heading+'\n\n'+intro+coverage+(custom?'\n\n'+custom:'')+'\n\n'+r.text.replace(/^# .*\n/,'')
  if(settings.activity){
   const lines=await http.post(url.value+'/activity',scope.value)
   r.text+='\n\n## 关联日程与工作日志\n'+(lines.join('\n')||'所选文件未关联本人的日程或工作日志。')
  }
 }
 if(result.value!==draft||draft?.text!==previousText)return ElMessage.warning('生成期间检测到编辑，已保留当前草稿。')
 generatedSettings.value=JSON.stringify(settings)
 result.value=r
}
function exportText(){
 save(new Blob([referencedText()],{type:'text/markdown;charset=utf-8'}),(operation.value==='report'?layout.value:labels[operation.value])+'.md')
}
async function applyLabel(){
 const category=await promptName('确认分类',result.value.text.slice(0,60),true)
 await checkFiles(scope.value,toolSnapshot)
 await http.put(url.value+'/'+scope.value[0],{category});panel.value='';await refresh()
}
publishLibraryScope(()=>{
 const restricted=filtering.value||!deep.value
 return {
   key:key.value,parent:parent.value,deep:deep.value,restricted,refreshList,
   pending:searching.value||busy.value||!!tagReview.value||!!guided.value,unavailable:unavailable.value,
   files:listReady.value?files.value:[],
   ids:listReady.value&&(selected.value.length||restricted)?selectedDocs().map(f=>f.id):[]
 }
})
function assistantSaved({detail}) {
  if (detail.path === '/u/library' && detail.key === key.value && listReady.value) run(refresh)
}
onMounted(() => window.addEventListener('tp:assistant-saved', assistantSaved))
onMounted(() => window.addEventListener('tp:library-open', openLibraryEntry))
onBeforeUnmount(() => window.removeEventListener('tp:library-open', openLibraryEntry))
onBeforeUnmount(() => window.removeEventListener('tp:assistant-saved', assistantSaved))
</script>

<template>
<section class="library" ref="libraryRoot" v-loading="busy" :element-loading-text="progress">
 <el-alert v-if="sessionIssue&&!guided&&!tagReview" type="warning" :closable="false" :title="sessionIssue"/>
 <header class="library-head">
  <div class="heading">
   <h2>文件空间</h2>
   <el-select class="space-picker" aria-label="当前文件空间" v-model="key" @change="chooseSpace" :disabled="busy||!!tagReview||!!guided">
    <template #prefix><el-icon><UserFilled v-if="key.startsWith('t')"/><User v-else/></el-icon></template>
    <el-option v-for="s in spaces" :key="s.key" :label="s.name" :value="s.key"/>
   </el-select>
  </div>
  <div class="imports">
   <el-button :disabled="!listReady" @click="run(create)" icon="FolderAdd">新建文件夹</el-button>
   <el-button :disabled="!listReady" icon="FolderOpened" @click="directory.click()">上传文件夹</el-button>
   <el-button :disabled="!listReady || metadataIssue" class="with-tags" icon="PriceTag" @click="startGuided">带标签上传</el-button>
   <el-button :disabled="!listReady" type="primary" icon="Upload" @click="choose(null)">上传文件</el-button>
  </div>
  <input ref="directory" type="file" hidden webkitdirectory multiple @change="e=>run(()=>upload(e))">
  <input ref="picker" hidden type="file" :multiple="!replacement" accept=".docx,.pdf,.txt,.md,.png,.jpg,.jpeg" @change="e=>run(()=>upload(e))">
 </header>
 <GuidedUpload v-if="guided" ref="uploadDialog" :space="key" :space-name="spaces.find(s=>s.key===key)?.name" :path="path" :files="files"
   :model="model" :suggestions="recentTags" :reload="reloadMetadata" :current="guided.current" :unavailable="metadataIssue" :session-issue="sessionIssue"
   @close="guided=null" @review="reviewTags" @uncertain="metadataIssue=true"/>
 <TagReview v-if="tagReview" ref="reviewDialog" v-bind="tagReview" :space="key" :model="model" :path="fullPath" :suggestions="recentTags"
   :reload="reloadMetadata" :session-issue="sessionIssue" @close="tagReview=null" @uncertain="metadataIssue=true"/>
 <TagFilter v-if="tagFilterOpen" :files="candidates" :selected="tagFilters" @close="tagFilterOpen=false" @apply="tagFilters=$event"/>
 <el-dialog :model-value="!!maintenance" @close="maintenance=''" :title="maintenanceLabels[maintenance]" width="min(660px,94vw)" append-to-body destroy-on-close>
  <div class="life" v-loading="busy">
   <template v-if="maintenance==='duplicates'">
    <p>当前空间内内容完全相同的文件共 {{records.length}} 组。移除前请核对目录、版本及关联。</p>
    <section v-for="(group,i) in records" :key="group[0].id">
     <strong>第 {{i+1}} 组 · 每份 {{group[0].size}} 字节</strong>
     <div class="entry" v-for="f in group" :key="f.id">
      <div>{{f.name}} · v{{f.revision}}<small>{{fullPath(f)||'根目录'}} · {{f.updated}}</small></div>
      <el-button v-if="f.editable" text type="danger" @click="run(()=>maintain('remove',f))">移入回收站</el-button>
     </div>
    </section>
   </template>
   <template v-else-if="maintenance==='trash'">
    <p>仅显示你可以管理的项目。原目录已移除的项目将还原到根目录。</p>
    <div class="entry" v-for="f in records" :key="f.id">
     <div>{{f.name}}<small>{{fullPath(f)||'根目录'}} · {{f.removed}} 移入</small></div>
     <el-button text type="primary" @click="run(()=>maintain('restore',f))">还原</el-button>
     <el-button text type="danger" @click="run(()=>maintain('purge',f))">永久删除</el-button>
    </div>
   </template>
   <template v-else-if="maintenance==='versions'">
    <p>{{focus.name}} · 当前版本 v{{focus.revision}}</p>
    <div class="entry" v-for="v in records" :key="v.revision">
     <div>v{{v.revision}} · {{v.name}}<small>{{v.category}} · {{v.size}} 字节 · {{v.saved}} 归档</small></div>
     <el-button text type="primary" @click="run(()=>maintain('revert',v))">恢复版本</el-button>
    </div>
   </template>
   <el-empty v-if="!records.length" :image-size="72" :description="maintenance==='versions'?'替换内容时将保留旧版本':maintenance==='trash'?'回收站为空':'未发现重复文件'"/>
  </div>
 </el-dialog>

 <section class="paper">
 <el-alert v-if="metadataIssue&&!tagReview&&!guided" type="warning" title="尚未核对最新标签，已暂停分析。请刷新列表后再操作。" :closable="false"/>
 <el-alert v-if="listIssue" type="error" :title="listIssue" :closable="false" show-icon>
  <el-button type="primary" link @click="retryList">重新加载文件列表</el-button>
  <el-button link @click="homeSpace">返回个人空间</el-button>
 </el-alert>
 <el-alert v-if="listReady&&reviewFiles.length" :title="'当前范围有 '+reviewFiles.length+' 份文件的模型建议与当前分类不同，已保留原分类。'" type="warning" :closable="false">
  <el-button link type="primary" @click="reviewClassification">核对分类建议</el-button>
  <el-button link @click="reviewFiles.forEach(f=>pendingLabels.delete(f.id))">保留原分类</el-button>
 </el-alert>
 <div class="search-line">
  <el-input :disabled="!listReady" class="file-search" maxlength="120" prefix-icon="Search" aria-label="搜索文件" :placeholder="narrow?'查找或输 #标签':'查找文件名、分类、正文或 #标签'" clearable v-model="search"/>
  <el-select :disabled="!listReady" v-model="category" aria-label="按分类筛选" placeholder="全部分类" clearable class="category-filter">
   <el-option v-for="c in categories" :key="c" :label="c" :value="c"/>
  </el-select>
  <div class="maintenance">
   <el-button text icon="PriceTag" class="tag-filter-toggle" aria-label="按标签筛选" :disabled="unavailable||searching" @click="tagFilterOpen=true">{{narrow?'标签筛选':'按标签筛选'}}</el-button>
   <el-button text icon="Refresh" :disabled="!listReady||busy" @click="refreshList">刷新列表</el-button>
   <el-button text :disabled="!listReady" icon="CopyDocument" @click="run(()=>inspect('duplicates'))">文件查重</el-button>
   <el-button text :disabled="!listReady" icon="Delete" @click="run(()=>inspect('trash'))">回收站</el-button>
  </div>
 </div>
 <div class="active-tags" v-if="tagFilters.length">
  <small>同时包含</small>
  <button type="button" v-for="tag in tagFilters" :key="tag" :aria-label="'取消筛选 '+tag" @click="toggleTag(tag)">
   <span>#{{tag}}</span><el-icon><Close/></el-icon>
  </button>
  <el-button link @click="tagFilters=[]">清空标签筛选</el-button>
 </div>
 <el-alert v-if="searchError" type="warning" :title="searchError"/>
 <el-alert v-if="relatedError" type="warning" title="关联资料加载失败，已暂停分析" :closable="false">
  <el-button link type="primary" @click="run(loadRelated)">重新加载关联资料</el-button>
 </el-alert>
 <nav v-if="listReady" class="path" aria-label="文件夹路径">
  <el-button v-if="parent" link icon="Back" aria-label="上一级目录" @click="navigate(path.at(-2)?.id)"/>
  <el-button link icon="FolderOpened" @click="included?router.push('/u/library'):navigate()">全部文件</el-button>
  <span v-if="included">/ 已关联资料</span>
  <template v-for="p in path" :key="p.id"><span>/</span><el-button link @click="navigate(p.id)">{{p.name}}</el-button></template>
  <div class="folder-view">
   <el-button v-if="canExpand" class="expand" link type="primary" :aria-pressed="flattened" @click="flatView=!flatView">
    {{flattened?'恢复分层':'展开子目录文件'}}
   </el-button>
   <el-checkbox v-model="deep">包含子目录</el-checkbox>
   <HelpTip label="子目录范围" text="开启后，搜索和分析会包含下级文件夹里的资料。平时列表只显示本层，展开后可以直接查看和勾选下级文件。"/>
  </div>
 </nav>
 <div class="tools" :class="{'has-picks':selected.length}">
  <div class="scope" aria-live="polite">
   <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M10 3q0 9 9 9-9 0-9 9 0-9-9-9 9 0 9-9Z"/><path d="M19 1v7M15.5 4.5h7"/></svg>
   <strong>资料分析</strong>
   <span v-if="searching">检索中…</span><span v-else class="amount">{{selected.length?'已选 '+selected.length+' 份':'当前 '+count+' 份'}}</span>
   <HelpTip label="分析范围" text="勾选后只分析已选文件。未勾选时，分析当前目录内符合筛选条件的资料，最多 60 份。输入 #标签 可精确查找，多个标签需同时满足。标签只限定范围，回答和报告以原文为依据。"/>
   <el-button v-if="selected.length" link @click="fileTable.clearSelection()">清空选择</el-button>
   <small v-else-if="nestedCount&&!searching" class="nested-note">含子目录 {{nestedCount}} 份</small>
  </div>
  <div class="analysis-actions">
   <el-button v-for="tool in analysisTools" :key="tool.op" :icon="tool.icon" :disabled="analysisDisabled" text @click="run(()=>openTool(tool.op))">{{tool.label}}</el-button>
   <el-button text icon="Collection" :disabled="analysisDisabled" @click="run(prepareBatch)">批量归类</el-button>
   <el-button v-if="selected.length" text icon="PriceTag" :disabled="unavailable||searching||!editableSelected.length||editableSelected.length>60" @click="reviewTags()">批量标签</el-button>
   <el-button v-if="model && selected.length===1 && selected[0].editable" :disabled="analysisDisabled" text icon="PriceTag" @click="run(()=>openTool('classify'))">模型归类</el-button>
  </div>
 </div>
 <div class="scope-warning" v-if="!searching && !relatedError && (scopeCount>60||(!count&&hasSubfolders&&!deep))">
  <el-icon><InfoFilled/></el-icon>
  {{scopeCount>60?'当前范围超过 60 份，请减少勾选的文件或缩小检索范围。':'本层没有匹配的文件，可开启“包含子目录”扩大范围。'}}
  <el-button v-if="!count" link type="primary" @click="deep=true">查找下级文件</el-button>
 </div>
 <el-table class="file-list" ref="fileTable" :data="filtered" :row-class-name="rowStyle" @selection-change="selectRows" row-key="id">
 <el-table-column type="selection" width="44" :selectable="f=>f.kind!=='folder'"/>
 <el-table-column label="名称" prop="name" sortable min-width="116"><template #default="{row:f}">
 <button class="file" @click="run(()=>action('preview',f))"><FileMark :kind="f.kind"/><span>{{f.name}}</span></button>
 <small v-if="narrow" class="compact-meta" :class="{'has-tags':f.tags?.length}">{{f.kind==='folder'?folderSize(f):[f.category,formatSize(f.size),f.updated.slice(5,10)].join(' · ')}}</small>
 <FileTags v-if="f.tags?.length" :tags="f.tags" :compact="narrow" :selected="tagFilters" @filter="toggleTag"/>
 <small v-if="(filtering||flattened)&&fullPath(f)" class="file-path">{{fullPath(f)}}</small>
 <div v-if="hits.has(f.id)" class="excerpt">{{hits.get(f.id).locator}} · {{hits.get(f.id).excerpt}}</div>
 </template></el-table-column>
 <el-table-column v-if="!narrow" label="分类" width="134"><template #default="{row:f}"><span class="tag" v-if="f.category" :title="f.category">{{f.category}}</span><small v-else>文件夹</small></template></el-table-column>
 <el-table-column v-if="roomy" label="大小" width="110"><template #default="{row:f}">{{f.kind==='folder'?folderSize(f):formatSize(f.size)}}</template></el-table-column>
 <el-table-column v-if="!narrow" label="修改时间" prop="updated" sortable width="166"><template #default="{row:f}">{{f.updated.slice(0,16).replace('T',' ')}}</template></el-table-column>
 <el-table-column label="操作" :width="narrow?92:112" fixed="right"><template #default="{row:f}">
 <el-dropdown trigger="click" @command="op=>run(()=>action(op,f))">
 <el-button link type="primary">更多操作<el-icon><ArrowDown/></el-icon></el-button>
 <template #dropdown><el-dropdown-menu>
 <el-dropdown-item command="preview">{{f.kind==='folder'?'打开':'预览原文'}}</el-dropdown-item>
 <template v-if="f.kind!=='folder'">
 <el-dropdown-item command="tags" :disabled="metadataIssue">标签与摘要</el-dropdown-item>
 <el-dropdown-item command="download">下载</el-dropdown-item>
 <el-dropdown-item v-if="key.startsWith('p')" command="share">共享到团队</el-dropdown-item>
 <template v-if="f.editable"><el-dropdown-item command="category">校正分类</el-dropdown-item><el-dropdown-item command="versions">版本历史</el-dropdown-item><el-dropdown-item command="replace">替换内容</el-dropdown-item>
 <el-dropdown-item command="link">关联日程与日志</el-dropdown-item></template></template>
 <template v-if="f.editable"><el-dropdown-item command="rename">重命名</el-dropdown-item><el-dropdown-item command="move">移动</el-dropdown-item><el-dropdown-item command="delete" divided>移入回收站</el-dropdown-item></template>
 </el-dropdown-menu></template></el-dropdown></template></el-table-column>
 <template #empty>
  <div v-if="!listReady" role="status">{{listIssue?'文件列表暂不可用':'正在加载文件列表…'}}</div>
  <div v-else-if="searching" role="status">正在查找正文…</div>
  <div v-else-if="relatedError">请先重新加载关联资料</div>
  <div v-else class="empty">
   <el-icon aria-hidden="true"><Search v-if="filteredQuery"/><FolderOpened v-else/></el-icon>
   <strong>{{filteredQuery?'没有匹配的资料':included?'暂时没有关联资料':'这里还没有文件'}}</strong>
   <template v-if="filteredQuery">
    <small>{{exact||tagFilters.length?'当前范围没有同时包含这些标签的文件。请核对标签名或调整筛选。':'可以换一个关键词，或清除筛选后查看当前目录。'}}</small>
    <el-button type="primary" plain @click="resetFilters">清除筛选</el-button>
   </template>
   <small v-else-if="included">从文件的“更多操作”中关联日程或日志，再回到这里查看。</small>
   <template v-else>
    <small>上传文件或整个文件夹，系统会按正文自动归类。</small>
    <el-button type="primary" icon="Upload" plain @click="choose(null)">选择本地文件</el-button>
   </template>
  </div>
 </template>
 </el-table>
 <footer>
  <div class="setting" v-if="model">
   <ModelPicker v-if="models.local"/>
   <el-checkbox v-model="semantic">上传时使用模型归类</el-checkbox>
   <small v-if="model==='deepseek-flash'">勾选后将发送文件片段至 DeepSeek 云端</small>
   <HelpTip label="自动归类" text="仅用于快速上传。开启后仅自动细分“其他资料”。若模型与已有分类意见不同，先核对建议，再决定是否更新。带标签上传会单独询问是否使用模型推荐标签。"/>
   <small>{{semantic?'正文片段将发送给 '+model+'，仅自动细分“其他资料”。':'默认按正文关键词归类，可手动校正。'}}</small>
  </div>
  <el-button link @click="showHelp=!showHelp" :aria-expanded="showHelp">上传与分析说明</el-button>
  <div class="help" v-if="showHelp">
   <p>支持 DOCX、PDF、TXT、Markdown、PNG、JPEG。单份不超过 8 MB，本机 OCR 每份 PDF 最多识别 5 个扫描页。上传文件夹会保留子目录结构，空目录除外。</p>
   <p>用“带标签上传”可指定主分类和共同标签。点文件标签即可筛选，搜索框输入 #标签 可精确查找。标签只缩小检索范围，引用以原文为准。</p>
   <p>勾选文件后只分析所选内容。未勾选时分析当前目录和筛选范围内的文件，开启“包含子目录”后也会分析下级目录。每次最多 60 份。</p>
  </div>
 </footer>
 </section>
 <el-dialog :model-value="!!panel" :title="title" :width="panel==='graph'?'min(1120px,96vw)':['ai','preview','batch','related'].includes(panel)?'min(860px,95vw)':'min(500px,95vw)'" destroy-on-close @opened="graphReady=true" @close="panel=''" :close-on-click-modal="false">
 <div v-loading="busy" :element-loading-text="progress">
 <div v-if="panel==='preview'" class="scroll preview">
  <div class="preview-meta"><span>{{focus.category}} · {{pages.length}} 个片段</span><el-button link type="primary" icon="Download" @click="run(()=>action('download',focus))">下载原件</el-button></div>
  <FileTags :tags="focus.tags" preview/>
  <el-button link type="primary" icon="PriceTag" :disabled="metadataIssue" @click="reviewTags(focus)">标签与摘要</el-button>
  <article v-for="p in pages" :key="p.seq"><small>{{p.locator}} · v{{p.revision}}</small><p>{{p.body}}</p></article>
  <el-empty v-if="!pages.length" :image-size="58" description="没有可预览的正文，请下载原件查看"/>
 </div>
 <template v-if="panel==='move'||panel==='share'">
 <div class="source-file"><FileMark :kind="focus.kind"/>{{focus.name}}</div>
 <p v-if="panel==='share'">团队成员将获得独立副本。个人标签、建议与摘要不会带入团队，个人原件之后的修改和删除不会同步。</p>
 <p v-else>当前目录为 {{fullPath(focus)||'根目录'}}。</p>
 <p v-if="panel==='share'&&!shareDestinations.length">还没有可共享的团队，请先到“我的团队”加入或创建团队。</p>
 <template v-else>
 <el-select v-model="destination" filterable :empty-values="[null,undefined]" :placeholder="panel==='move'?'选择目标目录':'选择目标团队'" aria-label="选择目标">
 <template v-if="panel==='move'"><el-option label="根目录" value=""/><el-option v-for="f in moveDestinations" :key="f.id" :value="f.id" :label="treePath(f.id).map(p=>p.name).join(' / ')"/></template>
 <template v-else><el-option v-for="s in shareDestinations" :key="s.key" :value="s.key" :label="s.name"/></template>
 </el-select>
 <div class="dialog-actions"><el-button @click="panel=''">取消</el-button>
 <el-button type="primary" :disabled="panel==='share'?!destination:destination==null||focus.parent===destination" @click="run(confirmAction)">确认{{panel==='move'?'移动':'共享'}}</el-button></div>
 </template>
 </template>
 <div class="scroll" v-if="panel==='link'"><small>仅列出本空间内你创建的日程和日志</small><p v-for="t in targets" :key="t.kind+t.target"><el-button link type="primary" @click="run(()=>toggle(t))">{{hasLink(t)?'解除':'关联'}}</el-button> {{t.kind==='schedule'?'日程':'日志'}} · {{t.title}}</p><el-empty v-if="!targets.length" description="没有可关联的记录"/></div>
 <template v-if="panel==='batch'">
 <small v-if="model==='deepseek-flash'">请求模型建议会把勾选文件的正文片段逐份发送至 DeepSeek 云端。</small>
 <p>只更新勾选的文件。{{model?'手动填写的分类会保留，可逐项查看和采用模型建议。':'可直接修改目标分类。'}}</p>
 <nav class="batch-options"><el-checkbox v-model="moveBatch">按分类移动文件</el-checkbox>
 <HelpTip label="整理位置" text="默认只改分类，文件仍在原位置。开启后，会在当前目录按目标分类创建文件夹，并将勾选的文件移进去。"/>
 <el-button v-if="model" :disabled="!checkedRows.length" @click="run(suggestBatch)">逐份请求模型建议</el-button>
 <el-button type="primary" :disabled="!checkedRows.length||invalidRows.length>0" @click="run(organize)">确认整理</el-button></nav>
 <div v-if="moveBatch&&checkedRows.length" class="move-preview">将把 {{checkedRows.length}} 份文件移动到「{{path.at(-1)?.name||'根目录'}}」下对应的分类文件夹。</div>
 <div class="batch-head"><span>已选 {{checkedRows.length}} / {{batchRows.length}} 份</span><span>目标分类</span></div>
 <div class="invalid-note" role="alert" v-if="invalidRows.length">{{invalidRows.length}} 个分类需要修改。请输入 1 至 60 个字，不能全是句点或含有 \ / : * ? " &lt; &gt; | 等符号。</div>
 <div class="scroll"><div class="batchrow" v-for="r in batchRows" :key="r.id">
 <el-checkbox v-model="r.take" :aria-label="'整理 '+r.name"/>
 <div>{{r.name}}<br><small>{{fullPath(r)||'根目录'}} · {{r.category}}</small>
  <small v-if="r.suggestionFailed" class="batch-failure">未获得建议，已保留当前输入</small>
  <small v-else-if="r.suggestion" class="batch-suggestion">模型建议「{{r.suggestion}}」
   <el-button v-if="r.suggestion!==r.label" link type="primary" @click="r.label=r.suggestion;r.edited=false">采用建议</el-button>
  </small>
  <el-button v-if="r.category!==r.label" link type="primary" @click="r.label=r.category;r.edited=true">恢复原分类</el-button>
 </div>
 <el-input v-model="r.label" @input="r.edited=true" maxlength="60" aria-label="目标分类" :class="{'invalid-label':r.take&&invalidLabel(r)}" :aria-invalid="r.take&&invalidLabel(r)"/></div></div>
 </template>
 <section v-if="panel==='related'" v-loading="busy" class="ranked">
  <p>在当前 {{scope.length}} 份资料中按含义查找。即使不记得原词，也可以描述想找的内容。<HelpTip label="相关度" text="相似度表示问题与该段文字的含义有多接近，只用于排序。点文件名核对原文，或按命中的资料生成摘要。"/></p>
  <el-input v-model="phrase" maxlength="120" clearable placeholder="例如，忘记登录密码怎么办" @input="matches=null" @keyup.enter="run(rankFiles)">
   <template #append><el-button @click="run(rankFiles)">查找相关段落</el-button></template>
  </el-input>
  <el-empty v-if="matches && !matches.length" description="没有找到含义相近的段落，请换个说法"/>
  <div v-if="matches?.length" class="entry">
   <div>命中 {{matches.length}} 份资料 · 每份显示最相关的段落</div>
   <el-button @click="run(()=>openTool('graph',matches.map(h=>h.file)))">查看关联图谱</el-button>
   <el-button type="primary" @click="run(()=>openTool('summary',matches.map(h=>h.file)))">汇总命中文档</el-button>
  </div>
  <article v-for="hit in matches" :key="hit.id">
   <el-button link type="primary" @click="run(()=>action('preview',hit.file))">{{hit.path}}</el-button>
   <small>{{hit.locator}} · 相似度 {{hit.similarity}}%</small>
   <p>{{hit.excerpt}}</p>
   <el-tag v-for="entity in hit.entities" :key="entity" size="small">{{entity}}</el-tag>
  </article>
 </section>
 <EvidenceGraph v-if="panel==='graph' && graphReady" :pages="pages" :files="graphFiles" :space="key" @report="reportFromGraph"/>
 <div v-if="panel==='ai'" ref="analysisPanel" class="scroll analysis-panel">
 <el-alert v-if="generationConflict" type="warning" :closable="false" show-icon title="文件或标签已变化，请重新核对资料范围。">
  <span v-if="result">当前草稿已保留，请先复制需要保留的内容。</span>
  关闭此窗口后，点「刷新列表」，重新选择资料再打开分析。
 </el-alert>
 <nav class="analysis-options"><span class="analysis-count">{{scope.length}} 份资料</span>
 <div class="option" v-if="operation==='ask'"><el-checkbox v-model="graph">图谱辅助</el-checkbox>
 <HelpTip label="共同主题" text="根据不同资料提到的同一名称，优先展示相关的原文。只有图谱关联、没有命中问题的段落仅供参考。"/></div>
 <el-checkbox v-if="model" :disabled="operation==='classify'" v-model="useModel">使用 {{model}}</el-checkbox><small v-else>未配置模型，仅摘录原文</small></nav>
 <small v-if="useModel">生成时会将相关原文发送给已配置的模型服务，请核对资料授权和引用。</small>
 <template v-if="operation==='report'">
 <el-alert v-if="anchors" type="info" :closable="false" :title="'图谱限定范围 · '+anchors.length+' 个片段，仅从这些片段提取报告正文'"/>
 <nav class="report-settings"><div class="option"><span>报告模板</span><el-select style="width:152px" aria-label="报告模板" v-model="layout"><el-option v-for="v in ['专题报告','课程结课报告','项目验收报告']" :value="v" :key="v"/></el-select>
 <HelpTip label="模板" text="模板决定章节结构。正文从资料中整理并附出处，前言会原样写入。生成后可编辑正文，检查引用后再导出。"/></div>
 <el-checkbox v-model="withActivity">附上本人关联的日程和日志</el-checkbox></nav>
 <el-input v-model="reportOutline" type="textarea" :rows="2" maxlength="1800" aria-label="自定义章节或前言" placeholder="自定义章节或前言（可选，直接写入报告）"/>
 </template>
 <el-input v-if="['ask','report'].includes(operation)" class="question" v-model="query" :aria-label="operation==='ask'?'输入问题':'报告主题'" :placeholder="operation==='ask'?'输入问题，例如 交付批次的测试结果如何？':'报告主题（可选）'" maxlength="300" @keyup.enter="!$event.isComposing && run(generate)"/>
 <div class="dialog-actions"><el-button type="primary" :disabled="busy||generationConflict||operation==='ask'&&query.trim().length<2" @click="run(generate)">{{useModel?'生成':'提取原文'}}</el-button>
 <el-button v-if="result" :disabled="staleResult||busy" @click="run(exportWord)">导出 Word</el-button>
 <el-button v-if="result&&operation==='report'" :disabled="staleResult||busy" @click="run(archive)">保存到当前目录</el-button>
 <el-button v-if="result" :disabled="staleResult||busy" @click="exportText">导出 Markdown</el-button>
 <el-button v-if="result&&operation==='classify'" :disabled="generationConflict" @click="run(applyLabel)">校正并应用分类</el-button></div>
 <el-alert v-if="staleResult&&!generationConflict" type="warning" :closable="false" :title="(operation==='report'?'报告设置':operation==='ask'?'问题或问答设置':'生成设置')+'已变更。请重新生成或还原设置后再导出，当前草稿仍保留。'"/>
 <template v-if="result"><small>{{result.fallback?'已转本地 · ':''}}{{result.retrieval}} {{result.engine}} · 内容可直接编辑</small>
 <div v-if="operation==='report'" class="report-status">
  <span>{{new Set(result.sources.map(s=>s.id)).size}} 份来源文件</span>
  <span>{{result.sources.length}} 条原文依据</span>
  <span>{{result.text.length}} 字符</span>
 </div>
 <el-input type="textarea" :rows="operation==='classify'?2:9" aria-label="可编辑的分析结果" v-model="result.text"/>
 <h4 v-if="result.sources.length">引用原文 <small>展开编号核对出处</small></h4>
 <details v-for="(p,i) in result.sources" :key="i"><summary>[{{i+1}}] {{p.name}} · {{p.locator}} · v{{p.revision}}</summary>
 <small>{{result.reasons?.[i]}}</small><p>{{p.body}}</p>
 <SourceContext :space="key" :source="p"/></details></template>
 </div>
 </div></el-dialog>
</section>
</template>
<style scoped>
.report-status{display:flex;gap:16px;font-size:13px;color:var(--el-text-color-secondary);margin:8px 0;flex-wrap:wrap}
.ranked{max-height:62vh;overflow:auto;overflow-wrap:anywhere}
.ranked article{border-bottom:1px solid var(--el-border-color-lighter);padding:16px 4px}
.ranked article button{white-space:normal;height:auto;text-align:left}
.ranked small{display:block;color:var(--el-text-color-secondary);margin-top:6px}
.ranked p{line-height:1.65}
.ranked .el-tag{margin:2px 5px 2px 0}
.life{max-height:60vh;overflow:auto;overflow-wrap:anywhere}
.life p,.entry small{display:block;color:var(--el-text-color-secondary);margin:4px 0 12px}
.life section{padding:12px 0}
.entry{display:flex;align-items:center;border-bottom:1px solid var(--el-border-color-lighter);padding:12px 0;flex-wrap:wrap}
.entry>div{flex:1;min-width:120px}
.entry small{margin-bottom:0}
.excerpt{line-height:1.6;font-size:13px;overflow-wrap:anywhere;margin-top:4px}
.source-file,.preview-meta,.batch-head,.dialog-actions,.option,.folder-view{display:flex;align-items:center;gap:8px;min-width:0}
.source-file,.preview-meta,.batch-head{padding:10px 12px;background:var(--el-fill-color-light);border-radius:8px;overflow-wrap:anywhere}
.preview-meta,.batch-head{justify-content:space-between;font-size:13px;color:var(--tp-muted,var(--el-text-color-secondary))}
.preview-meta{position:sticky;top:0;z-index:1}
.preview p{margin:6px 0;font-size:15px;line-height:1.85}
.dialog-actions{margin:14px 0 8px;flex-wrap:wrap}
.batch-head span:last-child{width:32%}
.invalid-note{color:var(--el-color-danger);padding:8px 0 0;line-height:1.65}
.invalid-label :deep(.el-input__wrapper){box-shadow:inset 0 0 0 1px var(--el-color-danger)}
.batchrow{display:grid;grid-template-columns:24px minmax(0,1fr) minmax(88px,32%);gap:8px;align-items:center;border-bottom:1px solid var(--tp-line);padding:9px 0;overflow-wrap:anywhere}
.batch-options,.move-preview{margin:0 0 10px}
.batchrow .batch-suggestion,.batchrow .batch-failure{display:block;margin-top:4px;line-height:1.6}
.batchrow .batch-suggestion{color:var(--tp-ink)}
.batchrow .batch-failure{color:var(--tp-muted)}
.batchrow :deep(.el-button.is-link){min-height:28px;font-size:13px}
.batch-options :deep(.el-checkbox),.analysis-options :deep(.el-checkbox){margin-right:0}
.move-preview{background:var(--el-color-warning-light-9);padding:9px 12px;border-radius:8px;line-height:1.6;overflow-wrap:anywhere}
.analysis-options{gap:6px 16px;overflow-wrap:anywhere}
.analysis-options :deep(.el-checkbox){height:auto;min-height:32px;max-width:100%}
.analysis-options :deep(.el-checkbox__label){white-space:normal;overflow-wrap:anywhere}
.analysis-count{background:var(--tp-tint);color:var(--tp-accent);padding:3px 10px;border-radius:6px;font-weight:600}
.analysis-panel h4{margin:14px 0 0;color:var(--tp-ink)}
.analysis-panel h4 small{font-weight:400;margin-left:6px}
.analysis-panel :deep(.el-textarea__inner){line-height:1.75;padding:10px 12px}
.analysis-panel .question,.analysis-panel .report-settings{margin-top:10px}
.analysis-panel :deep(.question .el-input__wrapper){min-height:38px}
.analysis-panel details{overflow-wrap:anywhere}
.analysis-panel details[open] summary{color:var(--tp-accent);font-weight:600}

.library{max-width:1320px;margin:auto;padding:4px;color:var(--tp-text);--el-border-radius-base:8px}
.library-head,.heading,.imports,.maintenance,.scope,.analysis-actions,.setting,.search-line,nav,.tools,footer{display:flex;align-items:center;gap:10px;flex-wrap:wrap;min-width:0}
.library-head{margin:0 0 20px;justify-content:space-between;gap:14px}
.heading{gap:16px}
h2{margin:0;font-size:25px;letter-spacing:.3px;color:var(--tp-ink)}
.space-picker{width:180px}
.imports :deep(.el-button){height:37px}
.imports .with-tags{color:var(--tp-accent);background:var(--tp-tint);border-color:var(--tp-line);font-weight:600}
.imports .with-tags:hover:not(:disabled){border-color:var(--tp-accent)}
.paper{background:var(--tp-surface);border:1px solid var(--tp-line);border-radius:15px;box-shadow:0 3px 12px #163f3705;overflow:hidden}
.search-line{padding:20px 20px 0}
.file-search{flex:1;max-width:480px;min-width:140px}
.category-filter{width:148px}
.search-line :deep(.el-input__wrapper),.search-line :deep(.el-select__wrapper){min-height:38px;box-sizing:border-box}
.library :deep(.el-input__wrapper:focus-within),.library :deep(.el-select__wrapper:focus-within){outline:2px solid var(--tp-accent)}
.maintenance{margin-left:auto;gap:0}
.maintenance :deep(.el-button){color:var(--tp-muted);padding:8px 10px}
.maintenance .tag-filter-toggle{color:var(--tp-accent)}
.active-tags{display:flex;align-items:center;flex-wrap:wrap;gap:5px 7px;padding:10px 20px 0}
.active-tags button:not(.el-button){display:inline-flex;align-items:center;gap:5px;max-width:100%;border:0;border-radius:6px;background:var(--tp-tint);color:var(--tp-accent);padding:6px 9px;font:13px/1.6 var(--tp-font);overflow-wrap:anywhere;cursor:pointer;text-align:left}
.active-tags .el-icon{flex:none}
.path{padding:10px 20px;color:var(--tp-muted);font-size:14px}
.path>.el-button{max-width:100%;height:auto;white-space:normal;text-align:left;overflow-wrap:anywhere}
.path>.el-button:last-of-type{font-weight:600;color:var(--tp-ink)}
.folder-view{margin-left:auto;flex-wrap:wrap;gap:4px}
.folder-view .expand{font-size:13px;margin-right:10px}
.folder-view :deep(.el-checkbox){margin-right:0}
.tools{background:color-mix(in srgb,var(--tp-tint) 68%,var(--tp-surface));margin:0 18px 16px;padding:10px 12px 10px 16px;border-radius:10px;color:var(--tp-accent);font-size:14px;gap:6px 12px}
.scope{gap:7px}
.scope .amount{color:var(--tp-ink);font-size:13px;font-weight:600;font-variant-numeric:tabular-nums;line-height:24px}
.scope .nested-note{font-size:12px}
.tools.has-picks{background:var(--tp-tint);box-shadow:inset 3px 0 0 var(--tp-accent)}
.analysis-actions{gap:2px;margin-left:auto}
.analysis-actions :deep(.el-button){color:var(--tp-text);font-weight:500;padding:8px}
.analysis-actions :deep(.el-button:hover:not(:disabled)){color:var(--tp-accent);background:var(--tp-surface)}
.analysis-actions :deep(.el-button:disabled){opacity:.55}
.analysis-actions :deep(.el-icon){color:var(--tp-accent);font-size:16px}
.scope-warning{display:flex;align-items:center;flex-wrap:wrap;gap:6px;margin:0 20px 12px;font-size:13px;color:var(--tp-muted)}
.scope-warning .el-icon{color:var(--el-color-warning)}
.empty{display:flex;flex-direction:column;align-items:center;gap:8px;line-height:1.65;padding:32px 0}
.empty .el-icon{font-size:30px;color:var(--tp-accent)}
.empty strong{color:var(--tp-ink);font-size:16px}
.empty .el-button{margin-top:6px}
small,footer{color:var(--tp-muted);font-size:13px}
footer{border-top:1px solid var(--tp-line);padding:10px 20px;justify-content:space-between;gap:6px}
.setting{gap:4px 8px;overflow-wrap:anywhere}
.setting :deep(.el-checkbox){margin-right:0}
.help{width:100%;line-height:1.7}
.help p{margin:3px 0}
.file-list{--tp-divider:var(--tp-line);--tp-border-strong:var(--tp-line);--tp-bg-card-head:var(--el-fill-color-lighter);--el-table-row-hover-bg-color:var(--el-fill-color-light);--el-table-text-color:var(--tp-text);font-variant-numeric:tabular-nums}
.library .paper :deep(.el-table){border:0;border-radius:0}
.paper :deep(.el-table__inner-wrapper:before){display:none}
.library .paper :deep(.el-table .el-table__cell){padding:9px 0}
.library .paper :deep(.el-table .is-picked>td.el-table__cell){background:color-mix(in srgb,var(--tp-tint) 56%,var(--tp-surface))}
.paper :deep(.el-table .cell){padding:0 8px}
.paper :deep(.el-table .el-table-column--selection .cell){text-align:center}
.paper :deep(.el-table th .cell){color:var(--tp-muted);font-weight:500;font-size:13px}
.paper :deep(.el-table td:nth-child(n+3)){color:var(--tp-muted);font-size:13px}
.paper :deep(.el-table .el-dropdown button){color:var(--tp-muted);font-size:13px;min-height:32px}
.paper :deep(.el-dropdown .el-icon){margin-left:3px;font-size:12px}
.paper :deep(.el-table .el-dropdown button:hover){color:var(--tp-accent)}
.file{display:flex;align-items:center;gap:12px;background:none;border:0;cursor:pointer;font:inherit;font-weight:500;color:var(--tp-ink);text-align:left;overflow-wrap:anywhere;padding:5px 0;max-width:100%}
.file span{white-space:normal;min-width:0;line-height:1.5}
.file-path,.compact-meta{display:block;overflow-wrap:anywhere;white-space:normal;line-height:1.5;padding:1px 0 4px 42px}
.excerpt{background:var(--el-fill-color-light);border-left:3px solid var(--tp-accent);padding:6px 10px;white-space:normal}
.tag{display:inline-block;max-width:106px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:1px 9px;border-radius:6px;color:var(--tp-accent);background:var(--tp-tint);font-size:12px;vertical-align:middle}
.file:hover{color:var(--tp-accent)}
.library :deep(.el-button+.el-button){margin-left:0}
.library :deep(button:focus-visible){outline:2px solid var(--tp-accent);outline-offset:1px}
@media(max-width:1100px){
 .analysis-actions{margin-left:0}
 .library{padding:0}
 .analysis-actions :deep(.el-button){padding:7px 8px}
}
@media(max-width:720px){
 .library-head{margin:4px 2px 12px;gap:12px}
 .heading,.imports{width:100%;justify-content:space-between;gap:6px}
 h2{font-size:21px}
 .space-picker{max-width:56%}
 .imports{display:grid;grid-template-columns:repeat(3,minmax(0,1fr)) minmax(0,.88fr);gap:5px}
 .imports :deep(.el-button){font-size:13px;min-width:0;padding:6px 0}
 .search-line{padding:12px 12px 0;gap:8px}
 .file-search{min-width:0}
 .category-filter{width:105px}
 .maintenance{margin:0;width:100%;justify-content:flex-end}
 .maintenance :deep(.el-button){height:32px;font-size:13px;padding:4px 6px}
 .maintenance{justify-content:space-between;gap:2px}
 .active-tags{padding:8px 12px 0}
 .path{padding:3px 12px 8px;gap:5px}
 .folder-view{gap:3px;justify-content:flex-end}
 .folder-view .expand{margin-right:4px}
 .folder-view :deep(.el-checkbox__label){font-size:13px;padding-left:5px}
 .tools{margin:0 9px 10px;padding:10px;gap:6px}
 .analysis-actions{width:100%;display:grid;grid-template-columns:repeat(3,minmax(0,1fr))}
 .analysis-actions :deep(.el-button){padding:5px 0;font-size:13px;justify-content:start}
 .analysis-actions :deep(.el-icon){font-size:14px}
 .scope strong{font-size:13px}
 .scope{gap:5px}
 .setting{gap:0 6px}
 .setting small{width:100%}
 .file{gap:8px;font-size:14px}
 .file :deep(.mark){width:23px;height:25px}
 .file-path,.compact-meta{font-size:11.5px;padding-left:31px}
 footer{padding:8px 13px}
 .scroll{padding:0!important}
 .library :deep(.el-dialog){margin:5vh auto}
 .library :deep(.el-dialog__body){overflow-wrap:anywhere}
 .batchrow{grid-template-columns:22px minmax(0,1fr) minmax(80px,34%);gap:5px}
 .batch-options{gap:4px 8px}
 .batch-options :deep(.el-button){padding:7px}
 .analysis-panel .dialog-actions :deep(.el-button){padding:8px 10px}
 .analysis-panel .report-settings,.analysis-panel .analysis-options{gap:4px 12px}
 .scope .nested-note{margin-left:auto;white-space:nowrap}
 .paper :deep(.el-table__empty-text){width:86%}
}
@media(max-width:430px){
 .imports :deep(.el-icon),.maintenance :deep(.el-icon){display:none}
}
@media(max-width:360px){
 .imports{gap:4px}
 .imports :deep(.el-button){font-size:12px}
 .maintenance :deep(.el-button){padding:4px}
 .tools{padding:8px;gap:4px}
 .library-head{margin-bottom:10px}
 .library .paper :deep(.el-table .el-table__cell){padding:6px 0}
 .file{padding:3px 0}
 .compact-meta.has-tags{padding:1px 0 2px}
 .analysis-actions :deep(.el-button){font-size:12px}
 .analysis-actions :deep(.el-button .el-icon+span){margin-left:3px}
 .scope .nested-note{font-size:11px}
 .scope{gap:3px}
 .folder-view{width:100%;justify-content:space-between}
 .folder-view .expand{margin-right:auto}
 .folder-view .el-checkbox{margin-left:auto}
}
.scroll{max-height:60vh;overflow:auto;line-height:1.75;padding:0 12px}.scroll nav{padding:0 0 12px}
article,details{padding:10px 0;border-bottom:1px solid var(--el-border-color-lighter)}
p{white-space:pre-wrap;overflow-wrap:anywhere}summary{cursor:pointer}
</style>
