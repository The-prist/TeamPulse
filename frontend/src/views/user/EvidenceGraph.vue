<script setup>
import { ref, computed, onMounted, onBeforeUnmount, watch, nextTick } from 'vue'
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
 active.value='';label.value='';hits.value=[];term.value='';sharedOnly.value=documents.length>1
 split.value.clear();render()
}
const host=ref(), hits=ref([]), label=ref(''), truncated=ref(false)
let chart, observer
const term=ref(''),evidence=ref()
const canonical=name=>name.normalize('NFKC').toLowerCase().trim()
const split=ref(new Set()), active=ref('')
// 兼容仍返回旧索引的服务。
const genericPrefixes=new Set(['以上为','以下为','以上是','以下是','这是','这个','该项','当前','本次','本套','我们的'])
const originals=props.pages.map(p=>({...p,entities:[...new Set(p.entities.map(canonical).filter(name=>name&&!genericPrefixes.has(name)))]}))
const sources=new Map(originals.map(p=>[p.id,p.name]))
const documents=[...sources.keys()]
const sharedOnly=ref(documents.length>1)
watch(hits,async selected=>{
 if(!selected.length)return
 await nextTick()
 if(!evidence.value)return
 evidence.value.scrollTop=0
 if(window.matchMedia('(max-width:800px)').matches)evidence.value.scrollIntoView({block:'nearest'})
})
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
const entityList=computed(()=>{
 const index=new Map()
 for(const p of originals)for(const name of p.entities){
  if(!index.has(name))index.set(name,new Set())
  index.get(name).add(p.id)
 }
 return [...index].map(([name,ids])=>({name,count:ids.size})).sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name))
})
const entities=computed(()=>{
 const q=canonical(term.value)
 return entityList.value.filter(x=>(!sharedOnly.value||x.count>1)&&x.name.includes(q))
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
 const styles=getComputedStyle(host.value)
 chart.setOption({color:['--file-node','--entity-node'].map(token=>styles.getPropertyValue(token).trim()),
  animation:!window.matchMedia('(prefers-reduced-motion:reduce)').matches,
  tooltip:{renderMode:'richText'},series:[{type:'graph',roam:true,layout:'circular',top:36,bottom:36,left:58,right:58,
  categories:[{name:'文件'},{name:'实体'}],data:[...nodes.values()],links:[...edges.values()],
  circular:{rotateLabel:false},emphasis:{focus:'adjacency'},labelLayout:{hideOverlap:true},label:{show:true,position:'bottom',distance:5,width:120,overflow:'truncate',color:styles.color},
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
   <div class="inline">{{edgeCount}} 条连线
    <HelpTip label="图中连线" text="方形代表文件，圆形代表从正文提取的名称或主题。实线连接提及这个名称的文件，虚线表示两个名称出现在同一片段。点连线可核对出处。"/>
   </div>
   <el-button text icon="RefreshLeft" @click="reset">重置视图</el-button>
  </div>
  <div class="filters">
   <el-input v-model="term" class="entity-search" placeholder="检索实体" prefix-icon="Search" aria-label="检索实体" clearable/>
   <div v-if="documents.length>1" class="inline"><el-checkbox v-model="sharedOnly">仅跨文档实体</el-checkbox>
    <HelpTip label="跨文档实体" text="只在下方列出至少两份文件都提到的名称。取消勾选，可查看只在一份文件里出现的名称。图中仍保留其他节点。"/>
   </div>
   <small>找到 {{entities.length}} 个{{entities.length>40?'，显示前 40 个':''}}</small>
  </div>
  <div class="entities">
   <button v-for="x in entities.slice(0,40)" :key="x.name" :aria-pressed="active===x.name" @click="locate(x.name)">{{x.name}} · {{x.count}} 份</button>
   <template v-if="!entities.length">
    <small v-if="!entityList.length">未提取到实体，仍可按文件查看原文。</small>
    <template v-else><small>{{term?'没有符合条件的实体。':'没有多份文件都提到的实体。'}}</small>
     <el-button link type="primary" @click="term='';sharedOnly=false">查看全部实体</el-button>
    </template>
   </template>
  </div>
  <div class="workspace">
   <div class="chart">
    <div ref="host" class="canvas"></div>
    <div class="chart-guide"><span>文件提及</span><span>同段共现</span><small>拖动平移，滚轮缩放</small></div>
    <small v-if="truncated">图中仅展示高频及当前选中的 80 个实体。</small>
   </div>
   <aside ref="evidence" aria-label="原文依据">
    <template v-if="hits.length">
     <div class="selection">
      <b>{{label}}</b>
      <div class="count" aria-live="polite">{{hitCount}} 份文件 · {{hits.length}} 个片段</div>
      <div class="inline" v-if="active&&hitCount>1">
       <el-button link type="primary" @click="toggleSplit">{{split.has(active)?'合并同名项':'按来源拆分'}}（仅本次视图）</el-button>
       <HelpTip label="同名项" text="不同文件里的同一名称可能指代不同对象。按来源拆分后，点图中某份文件对应的节点，可只看该文件的依据。不会修改原文。"/>
      </div>
     </div>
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
     <p>选择实体、节点或连线，这里会列出对应的原文。核对后可以按这些片段生成报告。</p>
     <small>也可以直接选择一份文件</small>
     <div class="docs">
      <button v-for="[id,name] in sources" :key="id" @click="selectDoc(id,name)">{{name}}</button>
     </div>
    </template>
   </aside>
  </div>
 </section>
</template>
<style scoped>
.explorer{max-height:72vh;overflow:auto;overflow-wrap:anywhere;--file-node:#39749a;--entity-node:#087869}
html.dark .explorer{--file-node:#8ebee7;--entity-node:#62cfb8}
.filters,.entities{display:flex;flex-wrap:wrap;align-items:center;gap:8px 15px;margin-bottom:12px}
.filters .el-button{margin-left:auto}
.filters .entity-search{width:190px}
.inline{display:flex;align-items:center;gap:4px;flex-wrap:wrap}
.inline .el-checkbox{margin-right:0}
.legend{display:flex;align-items:center;gap:6px;font-weight:600}
.legend:before{content:"";width:10px;height:10px;background:var(--file-node);border-radius:3px}
.legend.entity:before{background:var(--entity-node);border-radius:50%}
.entities{max-height:72px;overflow:auto;gap:6px}
.entities button:not(.el-button),.docs button{border:0;font:inherit;cursor:pointer;padding:6px 10px;border-radius:6px;color:var(--tp-accent);background:var(--tp-tint);text-align:left;overflow-wrap:anywhere}
.entities button[aria-pressed=true]:not(.el-button),.entities button:not(.el-button):hover,.docs button:hover{color:white;background:#07695e}
.workspace{display:grid;grid-template-columns:minmax(0,1fr) minmax(280px,34%);gap:16px}
.chart,aside{border:1px solid var(--tp-line);border-radius:12px;padding:12px;min-width:0}
.chart{background:var(--tp-canvas);color:var(--tp-ink)}
.chart-guide,.chart-guide span{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.chart-guide{font-size:12px;color:var(--tp-muted);gap:6px 14px;margin-top:6px}
.chart-guide span:before{content:"";width:22px;border-top:2px solid var(--file-node)}
.chart-guide span+span:before{border-top:2px dashed var(--entity-node)}
.chart-guide small{margin-left:auto}
.canvas{height:clamp(290px,42vh,490px)}
aside{max-height:clamp(330px,47vh,540px);overflow:auto;line-height:1.55}
.selection{background:var(--tp-tint);border-radius:8px;padding:10px 12px}
.selection b{font-size:15px;color:var(--tp-ink)}
small,.count{font-size:13px;color:var(--tp-muted)}
.count{margin:4px 0}
.actions .el-button{width:100%}
article{padding:12px 0;border-top:1px solid var(--el-border-color-lighter)}
article small{display:block}
p{margin:6px 0;white-space:pre-wrap}
.actions,.docs{margin:12px 0}
.docs{display:grid;gap:6px;grid-template-columns:minmax(0,1fr)}
@media(max-width:800px){
 .workspace{grid-template-columns:minmax(0,1fr);gap:10px}
 .canvas{height:265px}
 .filters{gap:4px 10px}
 .filters .entity-search{width:100%}
 .chart-guide small{margin-left:0}
 aside{max-height:52vh}
}
</style>
