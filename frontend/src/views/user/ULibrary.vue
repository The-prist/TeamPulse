<script setup>
import { ref, computed, onMounted, onBeforeUnmount, nextTick, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import http from '@/api/http'
import EvidenceGraph from './EvidenceGraph.vue'

const route=useRoute(), router=useRouter()
const spaces=ref([]), key=ref(''), files=ref([]), selected=ref([]), parent=ref(''), search=ref(''), category=ref('')
const model=ref(''), useModel=ref(false), busy=ref(false), picker=ref(), replacement=ref()
const targets=ref([]), linked=ref([]), focus=ref(), pages=ref([]), panel=ref(''), destination=ref('')
const query=ref(''), result=ref(), graph=ref(true), operation=ref('ask'), scope=ref([]), graphReady=ref(false)
const url=computed(()=>'/library/'+key.value)
const folders=computed(()=>files.value.filter(f=>f.kind==='folder'))
const categories=computed(()=>[...new Set(files.value.map(f=>f.category).filter(Boolean))])
const included=ref(null)
const treePath=(id)=>{
  const path=[]
  while(id){
    const item=folders.value.find(f=>f.id===id)
    if(!item||path.includes(item))break
    path.unshift(item);id=item.parent
  }
  return path
}
const path=computed(()=>treePath(parent.value))
const filtered=computed(()=>files.value.filter(f=>{
  if(included.value&&!included.value.includes(f.id))return false
  if(!included.value&&!category.value&&!search.value&&f.parent!==parent.value)return false
  return (!category.value||category.value===f.category)&&
    (f.name+' '+f.category).toLowerCase().includes(search.value.trim().toLowerCase())
}))
const count=computed(()=>filtered.value.filter(f=>f.kind!=='folder').length)
const labels={ask:'跨文档问答',summary:'内容摘要',report:'专题报告',classify:'分类建议'}
const title=computed(()=>({preview:focus.value?.name,graph:'知识图谱',move:'移动到',share:'发布团队副本',link:'关联日程与日志',ai:labels[operation.value]})[panel.value])
async function run(fn){
 if(busy.value)return
 busy.value=true
 try{await fn()}catch(e){if(e!=='cancel'&&e!=='close'&&!e?.response&&!e?.code)ElMessage.error(e.message||'操作未完成')}
 finally{busy.value=false}
}
function navigate(id=''){
 parent.value=id;category.value='';search.value='';included.value=null;selected.value=[]
}
async function refresh(){
 selected.value=[]
 files.value=await http.get(url.value)
}
async function start(){
 const data=await http.get('/library')
 spaces.value=data.spaces;model.value=data.model||''
 const team=route.query.team
 key.value=data.spaces.find(s=>s.key===(team?'t'+team:key.value))?.key||data.spaces[0].key
 await changeSpace()
}
async function changeSpace(){
 navigate();files.value=[];result.value=null;pages.value=[];graphReady.value=false
 await refresh()
 if(route.query.target){
  included.value=await http.get(url.value+'/related',{params:{kind:route.query.kind,target:route.query.target}})
 }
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
async function upload(event){
 const list=Array.from(event.target.files);event.target.value=''
 const failed=[]
 for(const file of list){
  try{
   if(file.size>8388608)throw Error('超过 8 MB')
   const body=new FormData();body.append('file',file)
   const id=await http.post(url.value+'/upload',body,{params:{parent:parent.value,replace:replacement.value?.id},headers:{'Content-Type':'multipart/form-data'},timeout:90000})
   if(semantic.value&&!replacement.value){
    try{
     const suggestion=await http.post(url.value+'/generate',{ids:[id],mode:'classify',useModel:true},{timeout:85000})
     const label=suggestion.text.trim().replace(/^分类[：: ]*/,'').replace(/[。.]$/,'')
     if(!label||label.length>24||/[\n\[\]]/.test(label))throw Error('分类建议过长')
     await http.put(url.value+'/'+id,{category:label})
    }catch{ElMessage.warning(file.name+' 已上传，保留本地规则分类')}
   }
  }catch(e){failed.push(file.name+' '+(e.response?.data?.message||e.message))}
 }
 await refresh()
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
async function action(op,f){
 focus.value=f;destination.value=''
 const base=url.value+'/'+f.id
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
  await ElMessageBox.confirm('将永久删除「'+f.name+'」及其关联索引。','删除确认',{type:'warning',confirmButtonText:'删除',cancelButtonText:'取消'})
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
 linked.value=await http.get(base+'/links')
}
async function openTool(op){
 const batch=selected.value.length?selected.value:filtered.value.filter(f=>f.kind!=='folder')
 if(!batch.length||batch.length>60)return ElMessage.warning('请选择 1 至 60 份文件')
 scope.value=batch.map(f=>f.id)
 graphReady.value=false;result.value=null;query.value=''
 if(op==='graph'){pages.value=await http.post(url.value+'/passages',scope.value);panel.value='graph'}
 else{operation.value=op;panel.value='ai'}
}
async function generate(){
 result.value=null
 result.value=await http.post(url.value+'/generate',{ids:scope.value,mode:operation.value,query:query.value,graph:graph.value,useModel:useModel.value},{timeout:85000})
}
function exportText(){
 const r=result.value
 const refs=r.sources.map((s,i)=>'['+(i+1)+'] '+s.name+' v'+s.revision+' · '+s.locator+'  '+s.body)
 save(new Blob([r.text+'\n\n## 引用原文\n'+refs.join('\n')],{type:'text/markdown;charset=utf-8'}),labels[operation.value]+'.md')
}
async function applyLabel(){
 const category=await promptName('确认分类',result.value.text.slice(0,60))
 await http.put(url.value+'/'+scope.value[0],{category});panel.value='';await refresh()
}
function assistantContext({detail}) {
  Object.assign(detail, {key:key.value, parent:parent.value, ids:selected.value.map(f=>f.id)})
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
<section class="library" v-loading="busy">
 <header><div><h2>文件空间</h2><small>个人与团队资料 · 文档分析</small></div>
 <el-select v-model="key" style="width:200px" @change="()=>run(changeSpace)" :disabled="busy">
 <el-option v-for="s in spaces" :key="s.key" :label="s.name" :value="s.key"/>
 </el-select>
 <el-button @click="run(create)" icon="FolderAdd">新建文件夹</el-button>
 <el-button type="primary" icon="Upload" @click="choose(null)">上传文件</el-button>
 <input ref="picker" hidden type="file" :multiple="!replacement" accept=".docx,.pdf,.txt,.md" @change="e=>run(()=>upload(e))">
 </header>
 <section class="paper">
 <div class="setting" v-if="model"><el-checkbox v-model="semantic">上传时使用模型归类</el-checkbox><small>{{semantic?'新文件的正文片段将发送给 '+model+'，仅上传获授权资料':'默认按正文关键词归类，可手动校正'}}</small></div>
 <nav>
 <el-button link @click="included?router.push('/u/library'):navigate()">全部文件</el-button>
 <span v-if="included">/ 已关联资料</span>
 <template v-for="p in path" :key="p.id"><span>/</span><el-button link @click="navigate(p.id)">{{p.name}}</el-button></template>
 <div class="spacer"/>
 <el-select v-model="category" placeholder="全部分类" clearable style="width:144px"><el-option v-for="c in categories" :key="c" :label="c" :value="c"/></el-select>
 <el-input style="width:230px" prefix-icon="Search" placeholder="在空间中查找文件名或分类" clearable v-model="search"/>
 </nav>
 <div class="tools"><b>{{selected.length?'已选 '+selected.length+' 份':'当前 '+count+' 份'}}</b>
 <el-button v-for="(text,op) in {graph:'知识图谱',ask:'问答',summary:'摘要',report:'专题报告'}" :key="op" text @click="run(()=>openTool(op))">{{text}}</el-button>
 <el-button v-if="model && selected.length===1 && selected[0].editable" text @click="useModel=true;run(()=>openTool('classify'))">模型归类</el-button>
 </div>
 <el-table :data="filtered" @selection-change="v=>selected=v" row-key="id">
 <el-table-column type="selection" width="44" :selectable="f=>f.kind!=='folder'"/>
 <el-table-column label="名称" min-width="210"><template #default="{row:f}">
 <button class="file" @click="run(()=>action('preview',f))"><el-icon :color="f.kind==='folder'?'#d99b33':'#3678ac'" size="20"><FolderOpened v-if="f.kind==='folder'"/><Document v-else/></el-icon>{{f.name}}</button></template></el-table-column>
 <el-table-column label="分类" width="132"><template #default="{row:f}"><span class="tag" v-if="f.category" :title="f.category">{{f.category}}</span></template></el-table-column>
 <el-table-column label="大小" width="105"><template #default="{row:f}">{{f.size?(f.size<1024?f.size+' B':(f.size/1024).toFixed(1)+' KB'):'—'}}</template></el-table-column>
 <el-table-column label="修改时间" width="180"><template #default="{row:f}">{{f.updated.slice(0,16)}}</template></el-table-column>
 <el-table-column label="操作" width="125" fixed="right"><template #default="{row:f}">
 <el-dropdown trigger="click" @command="op=>run(()=>action(op,f))">
 <el-button link type="primary">更多操作⌄</el-button>
 <template #dropdown><el-dropdown-menu>
 <el-dropdown-item command="preview">{{f.kind==='folder'?'打开':'预览原文'}}</el-dropdown-item>
 <template v-if="f.kind!=='folder'">
 <el-dropdown-item command="download">下载</el-dropdown-item>
 <el-dropdown-item v-if="key.startsWith('p')" command="share">共享到团队</el-dropdown-item>
 <template v-if="f.editable"><el-dropdown-item command="category">校正分类</el-dropdown-item><el-dropdown-item command="replace">替换内容</el-dropdown-item>
 <el-dropdown-item command="link">关联日程与日志</el-dropdown-item></template></template>
 <template v-if="f.editable"><el-dropdown-item command="rename">重命名</el-dropdown-item><el-dropdown-item command="move">移动</el-dropdown-item><el-dropdown-item command="delete" divided>删除</el-dropdown-item></template>
 </el-dropdown-menu></template></el-dropdown></template></el-table-column>
 <template #empty><el-empty :description="search||category||included?'没有匹配的资料':'上传文件后，将根据正文自动归类'" :image-size="84"/></template>
 </el-table>
 <footer>DOCX、文本 PDF、TXT、Markdown · 单份最大 8 MB · 未勾选时分析当前列表内的文件</footer>
 </section>
 <el-dialog :model-value="!!panel" :title="title" :width="['graph','ai','preview'].includes(panel)?'min(860px,95vw)':'min(500px,95vw)'" destroy-on-close @opened="graphReady=true" @close="panel=''" :close-on-click-modal="false">
 <div v-loading="busy">
 <div v-if="panel==='preview'" class="scroll"><article v-for="p in pages" :key="p.seq"><small>{{p.locator}} · v{{p.revision}}</small><p>{{p.body}}</p></article></div>
 <template v-if="panel==='move'||panel==='share'">
 <p v-if="panel==='share'">团队成员将获得独立副本。个人原件之后的修改和删除不会同步。</p>
 <el-select v-model="destination" placeholder="选择目标">
 <template v-if="panel==='move'"><el-option label="根目录" value=""/><el-option v-for="f in folders.filter(i=>i.id!==focus.id)" :key="f.id" :value="f.id" :label="treePath(f.id).map(p=>p.name).join(' / ')"/></template>
 <template v-else><el-option v-for="s in spaces.filter(s=>s.key.startsWith('t'))" :key="s.key" :value="s.key" :label="s.name"/></template>
 </el-select><p/><el-button type="primary" :disabled="panel==='share'&&!destination" @click="run(confirmAction)">确认{{panel==='move'?'移动':'共享'}}</el-button>
 </template>
 <div class="scroll" v-if="panel==='link'"><small>仅列出本空间内你创建的日程和日志</small><p v-for="t in targets" :key="t.kind+t.target"><el-button link type="primary" @click="run(()=>toggle(t))">{{hasLink(t)?'解除':'关联'}}</el-button> {{t.kind==='schedule'?'日程':'日志'}} · {{t.title}}</p><el-empty v-if="!targets.length" description="没有可关联的记录"/></div>
 <EvidenceGraph v-if="panel==='graph' && graphReady" :pages="pages"/>
 <div v-if="panel==='ai'" class="scroll">
 <nav><span>{{scope.length}} 份资料</span><el-checkbox v-if="operation==='ask'" v-model="graph">图谱辅助</el-checkbox>
 <el-checkbox v-if="model" :disabled="operation==='classify'" v-model="useModel">使用 {{model}}</el-checkbox><small v-else>未配置模型，仅摘录原文</small></nav>
 <small v-if="useModel">生成时会将相关原文发送给已配置的模型服务，请核对资料授权和引用。</small>
 <el-input v-if="['ask','report'].includes(operation)" v-model="query" :placeholder="operation==='ask'?'输入问题，例如 交付批次的测试结果如何？':'报告主题（可选）'" maxlength="300" @keyup.enter="run(generate)"/>
 <p><el-button type="primary" @click="run(generate)">{{useModel?'生成':'提取原文'}}</el-button>
 <el-button v-if="result" @click="exportText">导出 Markdown</el-button>
 <el-button v-if="result&&operation==='classify'" @click="run(applyLabel)">校正并应用分类</el-button></p>
 <template v-if="result"><small>{{result.engine}} · 内容可直接编辑</small>
 <el-input type="textarea" :rows="9" v-model="result.text"/>
 <details v-for="(p,i) in result.sources" :key="i"><summary>[{{i+1}}] {{p.name}} · {{p.locator}} · v{{p.revision}}</summary><p>{{p.body}}</p></details></template>
 </div>
 </div></el-dialog>
</section>
</template>
<style scoped>
.library{max-width:1320px;margin:auto;padding:8px;color:var(--el-text-color-primary)}
.setting{display:flex;gap:18px;align-items:center;flex-wrap:wrap;padding:10px 20px 0}
header,nav,.tools{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
header{margin:4px 0 24px}header>div:first-child,.spacer{flex:1}h2{margin:0 0 5px;font-size:25px;white-space:nowrap}
small,footer{color:var(--el-text-color-secondary);font-size:13px}
.paper{background:var(--el-bg-color);border:1px solid var(--el-border-color-lighter);border-radius:12px;overflow:hidden}
nav,footer{padding:16px 20px}.tools{padding:6px 18px;background:var(--el-fill-color-light);font-size:13px;gap:4px}
.tools b{margin-right:16px;color:var(--el-color-primary)}
.file{display:flex;align-items:center;gap:10px;background:none;border:0;cursor:pointer;font:inherit;color:inherit;text-align:left;overflow-wrap:anywhere;padding:8px 0}
.tag{display:inline-block;max-width:110px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:2px 9px;border-radius:5px;color:var(--el-color-primary);background:var(--el-color-primary-light-9);font-size:13px;vertical-align:middle}
.file:hover{color:var(--el-color-primary)}.library :deep(.el-button+.el-button){margin-left:0}
.scroll{max-height:60vh;overflow:auto;line-height:1.75;padding:0 12px}.scroll nav{padding:0 0 12px}
article,details{padding:10px 0;border-bottom:1px solid var(--el-border-color-lighter)}
p{white-space:pre-wrap;overflow-wrap:anywhere}summary{cursor:pointer}
</style>
