<script setup>
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import * as echarts from 'echarts'
import SourceContext from '@/components/SourceContext.vue'
const props=defineProps({pages:Array,space:String})
const emit=defineEmits(['report'])
const entityCount=ref(0),edgeCount=ref(0),limit=ref(12)
const hitCount=computed(()=>new Set(hits.value.map(p=>p.id)).size)
function selectDoc(id,name){
 active.value='';label.value=name;limit.value=12
 hits.value=originals.filter(p=>p.id===id)
}
function reset(){
 active.value='';label.value='';hits.value=[];term.value='';sharedOnly.value=true
 split.value.clear();render()
}
const host=ref(), hits=ref([]), label=ref(''), truncated=ref(false)
let chart, observer
const term=ref(''),sharedOnly=ref(true)
const canonical=name=>name.normalize('NFKC').toLowerCase().trim()
const split=ref(new Set()), active=ref('')
const originals=props.pages.map(p=>({...p,entities:[...new Set(p.entities.map(canonical))]}))
const sources=new Map(originals.map(p=>[p.id,p.name]))
const documents=[...sources.keys()]
function bySource(p,name){
 return split.value.has(name)?name+'〔文档 '+(documents.indexOf(p.id)+1)+'〕':name
}
function toggleSplit(){
 const name=active.value
 if(split.value.has(name))split.value.delete(name)
 else split.value.add(name)
 locate(name)
}
let normalized=[]
const entities=computed(()=>{
 const index=new Map()
 for(const p of originals)for(const name of p.entities){
  if(!index.has(name))index.set(name,new Set())
  index.get(name).add(p.id)
 }
 return [...index].map(([name,ids])=>({name,count:ids.size}))
  .filter(x=>(!sharedOnly.value||x.count>1)&&x.name.includes(canonical(term.value)))
  .sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name))
})
function locate(name){
 label.value='实体提及 · '+name
 active.value=name;limit.value=12;render()
 hits.value=originals.filter(p=>p.entities.includes(name))
 chart.dispatchAction({type:'downplay'})
 chart.dispatchAction({type:'highlight',name})
}
function render(){
 normalized=originals.map(p=>({...p,entities:p.entities.map(n=>bySource(p,n))}))
 const nodes=new Map(), edges=new Map()
 function node(id,name,category){
  if(!nodes.has(id))nodes.set(id,{id,name,category,symbol:category?'circle':'roundRect',symbolSize:category?Math.min(35,17+Math.sqrt(counts.get(name)||1)*4):36})
 }
 function edge(a,b){
  const key=JSON.stringify([a,b])
  const co=a.startsWith('e:')
  const weight=(edges.get(key)?.value||0)+1
  edges.set(key,{source:a,target:b,name:co?'同段共现':'文档提及',value:weight,
   lineStyle:{type:co?'dashed':'solid',width:Math.min(4,1+Math.log2(weight))}})
 }
 const counts=new Map()
 for(const p of normalized)for(const name of p.entities)counts.set(name,(counts.get(name)||0)+1)
 const preferred=n=>active.value&&(n===active.value||n.startsWith(active.value+'〔文档 '))?1:0
 const top=new Set([...counts.keys()].sort((a,b)=>preferred(b)-preferred(a)||counts.get(b)-counts.get(a)).slice(0,80))
 entityCount.value=counts.size
 truncated.value=counts.size>80
 for(const p of normalized){
  node(p.id,p.name,0)
  const names=p.entities.filter(n=>top.has(n))
  for(const n of names){
   node('e:'+n,n,1);edge(p.id,'e:'+n)
  }
  for(let i=0;i<names.length;i++)for(const other of names.slice(i+1)) {
   const [a,b]=[names[i],other].sort()
   edge('e:'+a,'e:'+b)
  }
 }
 edgeCount.value=edges.size
 chart.off('click')
 chart.setOption({color:['#2864b7','#0c9686'],tooltip:{renderMode:'richText'},series:[{type:'graph',roam:true,layout:'circular',top:36,bottom:36,left:58,right:58,
  categories:[{name:'文件'},{name:'实体'}],data:[...nodes.values()],links:[...edges.values()],
  circular:{rotateLabel:false},emphasis:{focus:'adjacency'},labelLayout:{hideOverlap:true},label:{show:true,position:'bottom',distance:5,width:120,overflow:'truncate',color:getComputedStyle(host.value).color},
  lineStyle:{color:'source',opacity:.45,curveness:.08}}]},true)
 chart.on('click',({dataType,data})=>{
  active.value='';limit.value=12
  const matches=(p,id)=>id.startsWith('e:')?p.entities.includes(id.slice(2)):p.id===id
  const ids=dataType==='edge'?[data.source,data.target]:[data.id]
  label.value=(dataType==='edge'?data.name+' · ':'')+ids.map(id=>nodes.get(id).name).join(' · ')
  hits.value=normalized.filter(p=>ids.every(id=>matches(p,id)))
 })
}
onMounted(()=>{
 chart=echarts.init(host.value)
 render()
 observer=new ResizeObserver(()=>chart.resize());observer.observe(host.value)
})
onBeforeUnmount(()=>{observer?.disconnect();chart?.dispose()})
</script>
<template>
 <section class="explorer">
  <div class="filters">
   <span class="legend">{{documents.length}} 份文件</span>
   <span class="legend entity">{{entityCount}} 个实体</span>
   <span>{{edgeCount}} 条连线</span>
   <el-button text @click="reset">重置视图</el-button>
  </div>
  <div class="filters">
   <el-input v-model="term" style="width:180px" placeholder="检索实体" clearable/>
   <el-checkbox v-model="sharedOnly">仅跨文档实体</el-checkbox>
   <small>找到 {{entities.length}} 个{{entities.length>40?'，显示前 40 个':''}}</small>
  </div>
  <div class="entities">
   <button v-for="x in entities.slice(0,40)" :key="x.name" :aria-pressed="active===x.name" @click="locate(x.name)">{{x.name}} · {{x.count}} 份</button>
   <small v-if="!entities.length">没有符合条件的实体，可调整检索词或取消跨文档筛选。</small>
  </div>
  <div class="workspace">
   <div class="chart">
    <div ref="host" class="canvas"></div>
    <small>拖动平移，滚轮缩放。实线表示文档提及，虚线表示同段共现。{{truncated?'图中仅展示高频及当前选中的 80 个实体。':''}}</small>
   </div>
   <aside>
    <template v-if="hits.length">
     <b>{{label}}</b>
     <div class="count">{{hitCount}} 份文件 · {{hits.length}} 个片段</div>
     <el-button v-if="active" link type="primary" @click="toggleSplit">{{split.has(active)?'合并同名项':'按来源拆分'}}（仅本次视图）</el-button>
     <div class="actions">
      <el-button type="primary" :disabled="hits.length>512" @click="emit('report',hits,label)">按证据生成报告</el-button>
     </div>
     <small v-if="hits.length>512">超过 512 个片段，请选择更具体的连线。</small>
     <article v-for="p in hits.slice(0,limit)" :key="p.id+p.seq">
      <strong>{{p.name}}</strong>
      <small>{{p.locator}} · v{{p.revision}}</small>
      <p>{{p.body}}</p>
      <SourceContext :source="p" :space="space"/>
     </article>
     <el-button v-if="hits.length>limit" text @click="limit+=12">查看更多依据</el-button>
    </template>
    <template v-else>
     <strong>从共同主题开始</strong>
     <p>选择上方实体或图中的节点、连线，核对原文后生成报告。</p>
     <small>共现仅表示两个实体出现在同一片段。</small>
     <div class="docs">
      <button v-for="[id,name] in sources" :key="id" @click="selectDoc(id,name)">{{name}}</button>
     </div>
    </template>
   </aside>
  </div>
 </section>
</template>
<style scoped>
.explorer{max-height:72vh;overflow:auto;overflow-wrap:anywhere}
.filters,.entities{display:flex;flex-wrap:wrap;align-items:center;gap:8px 15px;margin-bottom:12px}
.filters .el-button{margin-left:auto}
.legend{display:flex;align-items:center;gap:6px;font-weight:600}
.legend:before{content:"";width:10px;height:10px;background:#2864b7;border-radius:3px}
.legend.entity:before{background:#0c9686;border-radius:50%}
.entities{max-height:72px;overflow:auto;gap:6px}
.entities button,.docs button{border:0;font:inherit;cursor:pointer;padding:6px 10px;border-radius:6px;color:var(--el-color-primary);background:var(--el-color-primary-light-9);text-align:left;overflow-wrap:anywhere}
.entities button[aria-pressed=true],.entities button:hover,.docs button:hover{color:white;background:#176a87}
.workspace{display:grid;grid-template-columns:minmax(0,1fr) minmax(280px,34%);gap:16px}
.chart,aside{border:1px solid var(--el-border-color-lighter);border-radius:12px;padding:12px;min-width:0}
.chart{background:var(--el-fill-color-extra-light)}
.canvas{height:clamp(290px,42vh,490px)}
aside{max-height:clamp(330px,47vh,540px);overflow:auto;line-height:1.55}
small,.count{font-size:12px;color:var(--el-text-color-secondary)}
article{padding:12px 0;border-top:1px solid var(--el-border-color-lighter)}
article small{display:block}
p{margin:6px 0;white-space:pre-wrap}
.actions,.docs{margin:12px 0}
.docs{display:grid;gap:6px;grid-template-columns:minmax(0,1fr)}
@media(max-width:800px){.workspace{grid-template-columns:minmax(0,1fr)}.canvas{height:280px}aside{max-height:none}}
</style>
