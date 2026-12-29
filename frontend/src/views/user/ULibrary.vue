<script setup>
import FileMark from '@/components/FileMark.vue'
import SourceContext from '@/components/SourceContext.vue'
import { ref, shallowRef, computed, onMounted, onBeforeUnmount, nextTick, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import http from '@/api/http'
import EvidenceGraph from './EvidenceGraph.vue'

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
const model=ref(''), useModel=ref(false), busy=ref(false), picker=ref(), replacement=ref()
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
const reportSettings=computed(()=>({
 layout:layout.value,query:query.value.trim(),intro:reportOutline.value.trim(),
 activity:withActivity.value,model:useModel.value
}))
const generatedSettings=ref('')
const staleReport=computed(()=>operation.value==='report'&&result.value&&
 generatedSettings.value!==JSON.stringify(reportSettings.value))
const term=computed(()=>search.value.trim().toLowerCase())
const fullPath=f=>treePath(f.parent).map(p=>p.name).join(' / ')
const inScope=f=>f.parent===parent.value||
 (deep.value&&(!parent.value||treePath(f.parent).some(p=>p.id===parent.value)))
const results=computed(()=>files.value.filter(f=>{
 if(included.value&&!included.value.includes(f.id))return false
 if(!inScope(f)||category.value&&f.category!==category.value)return false
 if(!term.value)return true
 return (f.name+' '+f.category).toLowerCase().includes(term.value)||hits.value.has(f.id)
}))
const filtered=computed(()=>results.value.filter(f=>term.value||category.value||included.value||f.parent===parent.value))
const documents=computed(()=>results.value.filter(f=>f.kind!=='folder'))
const count=computed(()=>documents.value.length)
watch([term,key,files],([q,space],_,cleanup)=>{
 hits.value=new Map()
 searchError.value=''
 searching.value=Boolean(q&&space)
 if(!searching.value)return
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
async function importParent(parts,cache){
 let parentId=parent.value
 for(const name of parts){
  if(!name||name==='.'||name==='..')throw Error('目录名称无效')
  const id=parentId+'/'+name
  if(!cache.has(id)){
   const folder=files.value.find(f=>f.parent===parentId&&f.name===name)
   if(folder&&folder.kind!=='folder')throw Error('已有同名文件')
   cache.set(id,folder?.id||await http.post(url.value+'/folder',null,{params:{parent:parentId,name}}))
  }
  parentId=cache.get(id)
 }
 return parentId
}
function selectedDocs(){
 return selected.value.length?selected.value:documents.value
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
 for(const row of batchRows.value.filter(r=>r.take)){
  try{
   const r=await http.post(url.value+'/generate',{ids:[row.id],mode:'classify',useModel:true},{timeout:85000,silent:true})
   const v=r.text.replace(/^分类[：: ]*/,'').replace(/[。.]$/,'').trim()
   if(!v||v.length>24||/[\n\[\]\\/]/.test(v))throw Error()
   row.label=v
  }catch{failed++}
 }
 if(failed)ElMessage.warning(failed+' 份未获得有效建议，保留原分类')
}
async function organize(){
 const changes=batchRows.value.filter(r=>r.take).map(r=>({id:r.id,parent:r.parent,revision:r.revision,category:r.label.trim()}))
 if(!changes.length||changes.some(r=>!r.category))return ElMessage.warning('请勾选文件并补全分类')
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
async function run(fn){
 if(busy.value)return
 busy.value=true
 try{await fn()}catch(e){if(e!=='cancel'&&e!=='close'&&!e?.response&&!e?.code)ElMessage.error(e.message||'操作未完成')}
 finally{busy.value=false;progress.value=''}
}
function navigate(id=''){
 parent.value=id;category.value='';search.value='';selected.value=[]
}
async function loadRelated(){
 const request=relatedRequest.value
 relation.value=null;relatedError.value=false
 if(!request)return
 selected.value=[];fileTable.value?.clearSelection()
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
async function refresh(){
 selected.value=[]
 files.value=await http.get(url.value)
 await loadRelated()
}
async function start(){
 const data=await http.get('/library')
 spaces.value=data.spaces;model.value=data.model||''
 const team=route.query.team
 key.value=data.spaces.find(s=>s.key===(team?'t'+team:key.value))?.key||data.spaces[0].key
 await changeSpace()
 if(route.query.preview){
  const doc=files.value.find(f=>f.id===route.query.preview)
  if(doc){navigate(doc.parent);await action('preview',doc)}
 }
 if(route.query.category)category.value=String(route.query.category)
 if(route.query.q)search.value=String(route.query.q).slice(0,120)
 if(route.query.folder&&folders.value.some(f=>f.id===route.query.folder))navigate(route.query.folder)
 if(['graph','batch','report','ask','related'].includes(route.query.tool)){
  if(route.query.tool==='batch')await prepareBatch()
  else await openTool(route.query.tool)
 }
}
async function changeSpace(){
 navigate();files.value=[];result.value=null;pages.value=[];graphReady.value=false
 await refresh()
}
onMounted(()=>run(start))
watch(()=>route.fullPath,()=>{if(route.path==='/u/library')run(start)})
async function promptName(title,initial=''){
 const answer=await ElMessageBox.prompt('',title,{inputValue:initial,inputPattern:/\S/,inputErrorMessage:'请填写内容',confirmButtonText:'保存',cancelButtonText:'取消'})
 return answer.value.trim()
}
async function create(){
 const name=await promptName('新建文件夹')
 await http.post(url.value+'/folder',null,{params:{name,parent:parent.value}});await refresh()
}
const semantic=ref(false)
const pendingLabels=ref(new Map())
const reviewFiles=computed(()=>documents.value.filter(file=>{
 const suggestion=pendingLabels.value.get(file.id)
 return file.editable&&suggestion?.revision===file.revision&&suggestion.category===file.category
}))
watch(key,()=>pendingLabels.value.clear())
function reviewClassification(){
 moveBatch.value=false
 batchRows.value=reviewFiles.value.slice(0,60).map(f=>({...f,label:pendingLabels.value.get(f.id).label,take:false}))
 panel.value='batch'
}
async function upload(event){
 const list=Array.from(event.target.files);event.target.value=''
 const failed=[], cache=new Map()
 const replacing=event.target===picker.value?replacement.value:null
 for(const [index,file] of list.entries()){
  progress.value='正在处理 '+(index+1)+' / '+list.length+'  ·  '+file.name.slice(0,45)
  try{
   if(file.size>8388608)throw Error('超过 8 MB')
   if(!/\.(docx|pdf|txt|md|png|jpe?g)$/i.test(file.name))throw Error('不支持的格式')
   const parts=file.webkitRelativePath?file.webkitRelativePath.split('/').slice(0,-1):[]
   const parentId=await importParent(parts,cache)
   const body=new FormData();body.append('file',file,file.name)
   const id=await http.post(url.value+'/upload',body,{params:{parent:parentId,replace:replacing?.id},headers:{'Content-Type':'multipart/form-data'},timeout:90000})
   if(semantic.value&&!replacing){
    try{
     const suggestion=await http.post(url.value+'/generate',{ids:[id],mode:'classify',useModel:true},{timeout:85000})
     const label=suggestion.text.trim().replace(/^分类[：: ]*/,'').replace(/[。.]$/,'')
     if(!label||label.length>24||/[\n\[\]]/.test(label))throw Error('分类建议过长')
     const source=suggestion.sources[0]
     if(label!==source.category){
      if(source.category==='其他资料'){
       const changes=[{id,parent:parentId,revision:source.revision,category:label}]
       await http.post(url.value+'/organize',{changes,move:false})
      }else pendingLabels.value.set(id,{revision:source.revision,category:source.category,label})
     }
    }catch{ElMessage.warning(file.name+' 已上传，保留本地规则分类')}
   }
  }catch(e){failed.push((file.webkitRelativePath||file.name)+' '+(e.response?.data?.message||e.message))}
 }
 await refresh()
 progress.value=''
 if(failed.length)await ElMessageBox.alert(failed.join('；'),'部分文件未导入')
 else ElMessage.success('已处理 '+list.length+' 份文件')
}
async function choose(f){
 replacement.value=f;await nextTick();picker.value.click()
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
  revert:['恢复版本','将正文和分类恢复到 v'+row.revision+'，保留当前名称和目录。现有内容会存为历史版本。'],
  restore:['还原','原目录不存在时，将还原到根目录。'],
  purge:['永久删除','原件、所有历史版本、索引和关联将永久删除，此操作无法撤销。'],
  remove:['移入回收站','此文件可在回收站还原，其他副本保持不变。']
 }[op]
 await ElMessageBox.confirm(message,label+'「'+target.name+'」',{type:'warning',confirmButtonText:label,cancelButtonText:'取消'})
 if(base!==url.value||mode!==maintenance.value)return
 if(op==='revert')await http.post(base+'/'+target.id+'/versions/'+row.revision+'/restore',null,{timeout:90000})
 else if(op==='restore')await http.post(base+'/trash/'+row.id+'/restore')
 else await http.delete(base+(op==='purge'?'/trash/':'/')+row.id)
 maintenance.value=''
 await refresh()
 ElMessage.success(label+'成功')
 if(mode!=='versions')await inspect(mode)
}
async function action(op,f){
 focus.value=f;destination.value=''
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
  await http.delete(base)
 }else if(op==='rename'||op==='category'){
  const prop=op==='rename'?'name':'category'
  await http.put(base,{[prop]:await promptName(prop==='name'?'重命名':'校正分类',f[prop])})
 }else{
  if(op==='link'){
   targets.value=await http.get(url.value+'/targets');linked.value=await http.get(base+'/links')
  }
  panel.value=op;return
 }
 await refresh()
}
async function confirmAction(){
 const base=url.value+'/'+focus.value.id
 if(panel.value==='move')await http.put(base,{parent:destination.value})
 else await http.post(base+'/share',null,{params:{target:destination.value}})
 panel.value='';await refresh();ElMessage.success('操作完成')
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
 const rows=await http.post(url.value+'/semantic',{ids:scope.value,q},{timeout:60000})
 if(panel.value!=='related'||phrase.value.trim()!==q)return
 matches.value=rows.map(hit=>{
  const file=files.value.find(f=>f.id===hit.id)
  return {...hit,file,path:[fullPath(file),file.name].filter(Boolean).join(' / ')}
 })
}
const anchors=ref(null)
function reportFromGraph(hits,label){
 if(!hits.length||hits.length>512)return
 scope.value=[...new Set(hits.map(p=>p.id))]
 anchors.value=hits.map(({id,revision,seq})=>({id,revision,seq}))
 result.value=null;operation.value='report';panel.value='ai'
 reportOutline.value='';withActivity.value=false
 query.value=(label.replace(/^实体提及 · /,'')+'专题报告').slice(0,300)
}
async function openTool(op,batch=selectedDocs()){
 anchors.value=null
 if(op==='report'){reportOutline.value='';withActivity.value=false}
 if(!batch.length||batch.length>60)return ElMessage.warning('请选择 1 至 60 份文件')
 scope.value=batch.map(f=>f.id)
 graphReady.value=panel.value==='related';result.value=null;query.value=''
 if(op==='related'){
  phrase.value=search.value;matches.value=null;panel.value='related';return
 }
 if(op==='graph'){pages.value=await http.post(url.value+'/passages',scope.value)
 const paths=new Map(files.value.map(f=>[f.id,[fullPath(f),f.name].filter(Boolean).join('/')]))
 pages.value=pages.value.map(p=>({...p,name:paths.get(p.id)||p.name}))
 panel.value='graph'}
 else{operation.value=op;panel.value='ai'}
}
async function generate(){
 const report=operation.value==='report'
 if(!report)result.value=null
 const settings=reportSettings.value
 const heading=settings.query||settings.layout
 progress.value=report?'正在整理报告与引用…':'正在分析所选资料…'
 const r=await http.post(url.value+'/generate',{ids:scope.value,mode:operation.value,layout:report?settings.layout:undefined,anchors:report?anchors.value:undefined,query:report?heading:query.value,graph:graph.value,hybrid:true,useModel:settings.model},{timeout:140000})
 if(report){
  const headers={'专题报告':'资料范围','项目验收报告':'验收材料与交付范围','课程结课报告':'课程学习范围'}
  const filesUsed=[...new Map(r.sources.map(s=>[s.id,s])).values()]
  const groups=[...new Set(filesUsed.map(f=>f.category))]
  const summary=groups.map(c=>c+' '+filesUsed.filter(f=>f.category===c).length+' 份').join('、')
  const custom=settings.intro
  const intro='## '+headers[settings.layout]+'\n共 '+filesUsed.length+' 份资料，涵盖 '+summary+'。'
  const coverage='\n本次引用 '+r.sources.length+' 个片段'+(anchors.value?'，从图谱选中的 '+anchors.value.length+' 个片段中提取。':'。')
  r.text='# '+heading+'\n\n'+intro+coverage+(custom?'\n\n'+custom:'')+'\n\n'+r.text.replace(/^# .*\n/,'')
  if(settings.activity){
   const lines=await http.post(url.value+'/activity',scope.value)
   r.text+='\n\n## 关联日程与工作日志\n'+(lines.join('\n')||'所选文件未关联本人的日程或工作日志。')
  }
  generatedSettings.value=JSON.stringify(settings)
 }
 result.value=r
}
function exportText(){
 save(new Blob([referencedText()],{type:'text/markdown;charset=utf-8'}),(operation.value==='report'?layout.value:labels[operation.value])+'.md')
}
async function applyLabel(){
 const category=await promptName('确认分类',result.value.text.slice(0,60))
 await http.put(url.value+'/'+scope.value[0],{category});panel.value='';await refresh()
}
function assistantContext({detail}) {
  const restricted=Boolean(term.value||category.value||included.value||!deep.value)
  Object.assign(detail,{
    key:key.value,parent:parent.value,deep:deep.value,restricted,
    pending:searching.value||busy.value,
    ids:(selected.value.length||restricted)?selectedDocs().map(f=>f.id):[]
  })
}
onMounted(() => window.addEventListener('tp:assistant-context', assistantContext))
onBeforeUnmount(() => window.removeEventListener('tp:assistant-context', assistantContext))
function assistantSaved({detail}) {
  if (detail.path === '/u/library' && detail.key === key.value) run(refresh)
}
onMounted(() => window.addEventListener('tp:assistant-saved', assistantSaved))
onBeforeUnmount(() => window.removeEventListener('tp:assistant-saved', assistantSaved))
</script>

<template>
<section class="library" ref="libraryRoot" v-loading="busy" :element-loading-text="progress">
 <header class="library-head">
  <div class="heading">
   <h2>文件空间</h2>
   <el-select class="space-picker" aria-label="当前文件空间" v-model="key" @change="()=>run(changeSpace)" :disabled="busy">
    <template #prefix><el-icon><UserFilled v-if="key.startsWith('t')"/><User v-else/></el-icon></template>
    <el-option v-for="s in spaces" :key="s.key" :label="s.name" :value="s.key"/>
   </el-select>
  </div>
  <div class="imports">
   <el-button @click="run(create)" icon="FolderAdd">新建文件夹</el-button>
   <el-button icon="FolderOpened" @click="directory.click()">上传文件夹</el-button>
   <el-button type="primary" icon="Upload" @click="choose(null)">上传文件</el-button>
  </div>
  <input ref="directory" type="file" hidden webkitdirectory multiple @change="e=>run(()=>upload(e))">
  <input ref="picker" hidden type="file" :multiple="!replacement" accept=".docx,.pdf,.txt,.md,.png,.jpg,.jpeg" @change="e=>run(()=>upload(e))">
 </header>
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
 <el-alert v-if="reviewFiles.length" :title="'当前范围有 '+reviewFiles.length+' 份文件的模型建议与当前分类不同，已保留原分类。'" type="warning" :closable="false">
  <el-button link type="primary" @click="reviewClassification">核对分类建议</el-button>
  <el-button link @click="reviewFiles.forEach(f=>pendingLabels.delete(f.id))">保留原分类</el-button>
 </el-alert>
 <div class="search-line">
  <el-input class="file-search" maxlength="120" prefix-icon="Search" aria-label="搜索文件" placeholder="查找文件名、分类或正文" clearable v-model="search"/>
  <el-select v-model="category" aria-label="按分类筛选" placeholder="全部分类" clearable class="category-filter">
   <el-option v-for="c in categories" :key="c" :label="c" :value="c"/>
  </el-select>
  <div class="maintenance">
   <el-button text icon="CopyDocument" @click="run(()=>inspect('duplicates'))">文件查重</el-button>
   <el-button text icon="Delete" @click="run(()=>inspect('trash'))">回收站</el-button>
  </div>
 </div>
 <el-alert v-if="searchError" type="warning" :title="searchError"/>
 <el-alert v-if="relatedError" type="warning" title="关联资料加载失败，已暂停分析" :closable="false">
  <el-button link type="primary" @click="run(loadRelated)">重新加载关联资料</el-button>
 </el-alert>
 <nav class="path" aria-label="文件夹路径">
  <el-button v-if="parent" link icon="Back" aria-label="上一级目录" @click="navigate(path.at(-2)?.id)"/>
  <el-button link @click="included?router.push('/u/library'):navigate()">全部文件</el-button>
  <span v-if="included">/ 已关联资料</span>
  <template v-for="p in path" :key="p.id"><span>/</span><el-button link @click="navigate(p.id)">{{p.name}}</el-button></template>
  <el-checkbox v-model="deep">包含子目录</el-checkbox>
 </nav>
 <div class="tools">
  <div class="scope" aria-live="polite">
   <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M10 3q0 9 9 9-9 0-9 9 0-9-9-9 9 0 9-9Z"/><path d="M19 1v7M15.5 4.5h7"/></svg>
   <strong>资料分析</strong>
   <span v-if="searching">检索中…</span><span v-else>{{selected.length?'已选 '+selected.length+' 份':'当前 '+count+' 份'}}</span>
   <el-button v-if="selected.length" link @click="fileTable.clearSelection()">清空选择</el-button>
  </div>
  <div class="analysis-actions">
   <el-button v-for="tool in analysisTools" :key="tool.op" :icon="tool.icon" :disabled="searching||relatedError" text @click="run(()=>openTool(tool.op))">{{tool.label}}</el-button>
   <el-button text icon="Collection" :disabled="searching||relatedError" @click="run(prepareBatch)">批量归类</el-button>
   <el-button v-if="model && selected.length===1 && selected[0].editable" text icon="PriceTag" @click="useModel=true;run(()=>openTool('classify'))">模型归类</el-button>
  </div>
 </div>
 <div class="scope-warning" v-if="!searching && !selected.length && (count>60||(!count&&folders.length&&!deep))">
  {{count>60?'当前范围超过 60 份，请勾选文件或缩小检索范围。':'本级没有匹配的文件，可开启“包含子目录”扩大范围。'}}
 </div>
 <el-table class="file-list" ref="fileTable" :data="filtered" @selection-change="v=>selected=v" row-key="id">
 <el-table-column type="selection" width="44" :selectable="f=>f.kind!=='folder'"/>
 <el-table-column label="名称" min-width="126"><template #default="{row:f}">
 <button class="file" @click="run(()=>action('preview',f))"><FileMark :kind="f.kind"/><span>{{f.name}}</span></button>
 <small v-if="narrow" class="compact-meta">{{f.kind==='folder'?folderSize(f):[f.category,formatSize(f.size),f.updated.slice(5,10)].join(' · ')}}</small>
 <small v-if="(term||category||included)&&fullPath(f)" class="file-path">{{fullPath(f)}}</small>
 <div v-if="hits.has(f.id)" class="excerpt">{{hits.get(f.id).locator}} · {{hits.get(f.id).excerpt}}</div>
 </template></el-table-column>
 <el-table-column v-if="!narrow" label="分类" width="134"><template #default="{row:f}"><span class="tag" v-if="f.category" :title="f.category">{{f.category}}</span><small v-else>文件夹</small></template></el-table-column>
 <el-table-column v-if="roomy" label="大小" width="110"><template #default="{row:f}">{{f.kind==='folder'?folderSize(f):formatSize(f.size)}}</template></el-table-column>
 <el-table-column v-if="!narrow" label="修改时间" width="166"><template #default="{row:f}">{{f.updated.slice(0,16).replace('T',' ')}}</template></el-table-column>
 <el-table-column label="操作" :width="narrow?92:112" fixed="right"><template #default="{row:f}">
 <el-dropdown trigger="click" @command="op=>run(()=>action(op,f))">
 <el-button link type="primary">更多操作⌄</el-button>
 <template #dropdown><el-dropdown-menu>
 <el-dropdown-item command="preview">{{f.kind==='folder'?'打开':'预览原文'}}</el-dropdown-item>
 <template v-if="f.kind!=='folder'">
 <el-dropdown-item command="download">下载</el-dropdown-item>
 <el-dropdown-item v-if="key.startsWith('p')" command="share">共享到团队</el-dropdown-item>
 <template v-if="f.editable"><el-dropdown-item command="category">校正分类</el-dropdown-item><el-dropdown-item command="versions">版本历史</el-dropdown-item><el-dropdown-item command="replace">替换内容</el-dropdown-item>
 <el-dropdown-item command="link">关联日程与日志</el-dropdown-item></template></template>
 <template v-if="f.editable"><el-dropdown-item command="rename">重命名</el-dropdown-item><el-dropdown-item command="move">移动</el-dropdown-item><el-dropdown-item command="delete" divided>移入回收站</el-dropdown-item></template>
 </el-dropdown-menu></template></el-dropdown></template></el-table-column>
 <template #empty><el-empty :description="search||category||included?'没有匹配的资料':'上传文件后，将根据正文自动归类'" :image-size="84"/></template>
 </el-table>
 <footer>
  <div class="setting" v-if="model">
   <el-checkbox v-model="semantic">上传时使用模型归类</el-checkbox>
   <small>{{semantic?'正文片段将发送给 '+model+'，仅自动细分“其他资料”，不同建议请核对。':'默认按正文关键词归类，可手动校正。'}}</small>
  </div>
  <el-button link @click="showHelp=!showHelp" :aria-expanded="showHelp">上传与分析说明</el-button>
  <div class="help" v-if="showHelp">
   <p>支持 DOCX、PDF、TXT、Markdown、PNG、JPEG。单份不超过 8 MB，本机 OCR 每份 PDF 最多识别 5 个扫描页。上传文件夹会保留子目录结构，空目录除外。</p>
   <p>勾选文件后只分析所选内容。未勾选时分析当前目录和筛选范围内的文件，开启“包含子目录”后也会分析下级目录。每次最多 60 份。</p>
  </div>
 </footer>
 </section>
 <el-dialog :model-value="!!panel" :title="title" :width="panel==='graph'?'min(1120px,96vw)':['ai','preview','batch','related'].includes(panel)?'min(860px,95vw)':'min(500px,95vw)'" destroy-on-close @opened="graphReady=true" @close="panel=''" :close-on-click-modal="false">
 <div v-loading="busy" :element-loading-text="progress">
 <div v-if="panel==='preview'" class="scroll"><article v-for="p in pages" :key="p.seq"><small>{{p.locator}} · v{{p.revision}}</small><p>{{p.body}}</p></article></div>
 <template v-if="panel==='move'||panel==='share'">
 <p v-if="panel==='share'">团队成员将获得独立副本。个人原件之后的修改和删除不会同步。</p>
 <el-select v-model="destination" placeholder="选择目标">
 <template v-if="panel==='move'"><el-option label="根目录" value=""/><el-option v-for="f in folders.filter(i=>i.id!==focus.id)" :key="f.id" :value="f.id" :label="treePath(f.id).map(p=>p.name).join(' / ')"/></template>
 <template v-else><el-option v-for="s in spaces.filter(s=>s.key.startsWith('t'))" :key="s.key" :value="s.key" :label="s.name"/></template>
 </el-select><p/><el-button type="primary" :disabled="panel==='share'&&!destination" @click="run(confirmAction)">确认{{panel==='move'?'移动':'共享'}}</el-button>
 </template>
 <div class="scroll" v-if="panel==='link'"><small>仅列出本空间内你创建的日程和日志</small><p v-for="t in targets" :key="t.kind+t.target"><el-button link type="primary" @click="run(()=>toggle(t))">{{hasLink(t)?'解除':'关联'}}</el-button> {{t.kind==='schedule'?'日程':'日志'}} · {{t.title}}</p><el-empty v-if="!targets.length" description="没有可关联的记录"/></div>
 <template v-if="panel==='batch'">
 <p>只更新已勾选的文件。核对右侧建议后可编辑分类，勾选移动会在当前目录按分类建文件夹。</p>
 <nav><el-checkbox v-model="moveBatch">按分类移动文件</el-checkbox>
 <el-button v-if="model" @click="run(suggestBatch)">逐份请求模型建议</el-button>
 <el-button type="primary" :disabled="!batchRows.some(r=>r.take)" @click="run(organize)">确认整理</el-button></nav>
 <div class="scroll"><div class="batchrow" v-for="r in batchRows" :key="r.id">
 <el-checkbox v-model="r.take"/><div>{{r.name}}<br><small>{{fullPath(r)||'根目录'}} · {{r.category}}</small></div>
 <el-input v-model="r.label" maxlength="60" aria-label="目标分类"/></div></div>
 </template>
 <section v-if="panel==='related'" v-loading="busy" class="ranked">
  <p>在当前 {{scope.length}} 份资料中按含义查找。相似度用于排序，请核对原文。</p>
  <el-input v-model="phrase" maxlength="120" clearable placeholder="例如，忘记登录密码怎么办" @input="matches=null" @keyup.enter="run(rankFiles)">
   <template #append><el-button @click="run(rankFiles)">查找相关段落</el-button></template>
  </el-input>
  <el-empty v-if="matches && !matches.length" description="没有达到相似度阈值的段落，请换个说法"/>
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
 <EvidenceGraph v-if="panel==='graph' && graphReady" :pages="pages" :space="key" @report="reportFromGraph"/>
 <div v-if="panel==='ai'" class="scroll">
 <nav><span>{{scope.length}} 份资料</span><el-checkbox v-if="operation==='ask'" v-model="graph">图谱辅助</el-checkbox>
 <el-checkbox v-if="model" :disabled="operation==='classify'" v-model="useModel">使用 {{model}}</el-checkbox><small v-else>未配置模型，仅摘录原文</small></nav>
 <small v-if="useModel">生成时会将相关原文发送给已配置的模型服务，请核对资料授权和引用。</small>
 <template v-if="operation==='report'">
 <el-alert v-if="anchors" type="info" :closable="false" :title="'图谱限定范围 · '+anchors.length+' 个片段，仅从这些片段提取报告正文'"/>
 <nav><el-select style="width:170px" v-model="layout"><el-option v-for="v in ['专题报告','课程结课报告','项目验收报告']" :value="v" :key="v"/></el-select>
 <el-checkbox v-model="withActivity">附上本人关联的日程和日志</el-checkbox></nav>
 <el-input v-model="reportOutline" type="textarea" :rows="2" maxlength="1800" placeholder="自定义章节或前言（可选，直接写入报告）"/>
 </template>
 <el-input v-if="['ask','report'].includes(operation)" v-model="query" :placeholder="operation==='ask'?'输入问题，例如 交付批次的测试结果如何？':'报告主题（可选）'" maxlength="300" @keyup.enter="run(generate)"/>
 <p><el-button type="primary" @click="run(generate)">{{useModel?'生成':'提取原文'}}</el-button>
 <el-button v-if="result" :disabled="staleReport||busy" @click="run(exportWord)">导出 Word</el-button>
 <el-button v-if="result&&operation==='report'" :disabled="staleReport||busy" @click="run(archive)">保存到当前目录</el-button>
 <el-button v-if="result" :disabled="staleReport||busy" @click="exportText">导出 Markdown</el-button>
 <el-button v-if="result&&operation==='classify'" @click="run(applyLabel)">校正并应用分类</el-button></p>
 <el-alert v-if="staleReport" type="warning" :closable="false" title="报告设置已变更。请重新生成或还原设置后再导出，当前草稿仍保留。"/>
 <template v-if="result"><small>{{result.retrieval}} {{result.engine}} · 内容可直接编辑</small>
 <div v-if="operation==='report'" class="report-status">
  <span>{{new Set(result.sources.map(s=>s.id)).size}} 份来源文件</span>
  <span>{{result.sources.length}} 条原文依据</span>
  <span>{{result.text.length}} 字符</span>
 </div>
 <el-input type="textarea" :rows="9" v-model="result.text"/>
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
.batchrow{display:grid;grid-template-columns:28px minmax(0,1fr) 32%;gap:8px;align-items:center;border-bottom:1px solid var(--tp-border);padding:9px 0;overflow-wrap:anywhere}

.library{max-width:1320px;margin:auto;padding:4px;color:var(--tp-text);--el-border-radius-base:8px}
.library-head,.heading,.imports,.maintenance,.scope,.analysis-actions,.setting,.search-line,nav,.tools,footer{display:flex;align-items:center;gap:10px;flex-wrap:wrap;min-width:0}
.library-head{margin:0 0 20px;justify-content:space-between;gap:14px}
.heading{gap:16px}
h2{margin:0;font-size:25px;letter-spacing:.3px;color:var(--tp-text-strong)}
.space-picker{width:180px}
.imports :deep(.el-button){height:37px}
.imports :deep(.el-button--primary){background:#08776e;border-color:#08776e;color:white}
.imports :deep(.el-button--primary:hover){background:#045e58}
.paper{background:var(--tp-surface);border:1px solid var(--tp-border);border-radius:15px;box-shadow:0 3px 12px #17344b05;overflow:hidden}
.search-line{padding:20px 20px 0}
.file-search{flex:1;max-width:480px;min-width:140px}
.category-filter{width:148px}
.search-line :deep(.el-input__wrapper),.search-line :deep(.el-select__wrapper){min-height:38px;box-sizing:border-box}
.library :deep(.el-input__wrapper:focus-within),.library :deep(.el-select__wrapper:focus-within){outline:2px solid var(--workspace-teal)}
.maintenance{margin-left:auto;gap:0}
.maintenance :deep(.el-button){color:var(--tp-text-muted);padding:8px 10px}
.path{padding:10px 20px;color:var(--tp-text-muted);font-size:14px}
.path :deep(.el-button){max-width:100%;height:auto;white-space:normal;text-align:left;overflow-wrap:anywhere}
.path :deep(.el-button:last-of-type){font-weight:600;color:var(--tp-text-strong)}
.path :deep(.el-checkbox){margin-left:auto}
.tools{background:color-mix(in srgb,var(--workspace-soft) 64%,var(--tp-surface));margin:0 18px 16px;padding:10px 12px 10px 16px;border-radius:10px;color:var(--workspace-teal);font-size:14px;gap:6px 14px}
.scope{gap:7px}
.scope span{font-size:12px;color:var(--tp-text-muted);margin-left:3px}
.analysis-actions{gap:2px;margin-left:auto}
.analysis-actions :deep(.el-button){color:var(--tp-text);font-weight:500;padding:8px 10px}
.analysis-actions :deep(.el-button:hover){color:var(--workspace-teal);background:var(--tp-surface)}
.analysis-actions :deep(.el-icon){color:var(--workspace-teal);font-size:16px}
.scope-warning{margin:0 20px 12px;font-size:13px;color:var(--tp-text-muted)}
small,footer{color:var(--tp-text-muted);font-size:13px}
footer{border-top:1px solid var(--tp-border);padding:10px 20px;justify-content:space-between;gap:6px}
.setting{gap:4px 14px}
.help{width:100%;line-height:1.7}
.help p{margin:3px 0}
.file-list{--tp-divider:var(--tp-border);--tp-border-strong:var(--tp-border);--tp-bg-card-head:var(--el-fill-color-lighter);--el-table-row-hover-bg-color:var(--el-fill-color-light);--el-table-text-color:var(--tp-text);font-variant-numeric:tabular-nums}
.library .paper :deep(.el-table){border:0;border-radius:0}
.paper :deep(.el-table__inner-wrapper:before){display:none}
.library .paper :deep(.el-table .el-table__cell){padding:9px 0}
.paper :deep(.el-table .cell){padding:0 8px}
.paper :deep(.el-table .el-table-column--selection .cell){text-align:center}
.paper :deep(.el-table th .cell){color:var(--tp-text-muted);font-weight:500;font-size:13px}
.paper :deep(.el-table td:nth-child(n+3)){color:var(--tp-text-muted);font-size:13px}
.paper :deep(.el-table .el-dropdown button){color:var(--tp-text-muted);font-size:13px}
.paper :deep(.el-table .el-dropdown button:hover){color:var(--workspace-teal)}
.file{display:flex;align-items:center;gap:12px;background:none;border:0;cursor:pointer;font:inherit;font-weight:500;color:var(--tp-text-strong);text-align:left;overflow-wrap:anywhere;padding:5px 0;max-width:100%}
.file span{white-space:normal;min-width:0;line-height:1.5}
.file-path,.compact-meta{display:block;overflow-wrap:anywhere;white-space:normal;line-height:1.5;padding:1px 0 4px 42px}
.excerpt{background:var(--el-fill-color-light);border-left:3px solid var(--workspace-teal);padding:6px 10px;white-space:normal}
.tag{display:inline-block;max-width:106px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:1px 9px;border-radius:6px;color:var(--workspace-teal);background:var(--workspace-soft);font-size:12px;vertical-align:middle}
.file:hover{color:var(--workspace-teal)}
.library :deep(.el-button+.el-button){margin-left:0}
.library :deep(button:focus-visible){outline:2px solid var(--workspace-teal);outline-offset:1px}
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
 .imports :deep(.el-button){font-size:13px;flex:1;min-width:0;padding:6px 0}
 .search-line{padding:12px 12px 0;gap:8px}
 .file-search{min-width:0}
 .category-filter{width:105px}
 .maintenance{margin:0;width:100%;justify-content:flex-end}
 .maintenance :deep(.el-button){height:28px;font-size:13px;padding:4px 6px}
 .path{padding:3px 12px 8px;gap:5px}
 .tools{margin:0 9px 10px;padding:10px;gap:6px}
 .analysis-actions{width:100%;display:grid;grid-template-columns:repeat(3,minmax(0,1fr))}
 .analysis-actions :deep(.el-button){padding:5px 0;font-size:13px;justify-content:start}
 .analysis-actions :deep(.el-icon){font-size:14px}
 .scope strong{font-size:13px}
 .scope{gap:5px}
 .setting{gap:0}
 .file{gap:8px;font-size:14px}
 .file :deep(.mark){width:23px;height:25px}
 .file-path,.compact-meta{font-size:11.5px;padding-left:31px}
 footer{padding:8px 13px}
 .scroll{padding:0!important}
 .library :deep(.el-dialog){margin:5vh auto}
 .library :deep(.el-dialog__body){overflow-wrap:anywhere}
 .scroll p{display:flex;gap:6px;flex-wrap:wrap}
}
@media(max-width:360px){
 .imports :deep(.el-icon){display:none}
 .analysis-actions :deep(.el-button){font-size:12px}
}
.scroll{max-height:60vh;overflow:auto;line-height:1.75;padding:0 12px}.scroll nav{padding:0 0 12px}
article,details{padding:10px 0;border-bottom:1px solid var(--el-border-color-lighter)}
p{white-space:pre-wrap;overflow-wrap:anywhere}summary{cursor:pointer}
</style>
