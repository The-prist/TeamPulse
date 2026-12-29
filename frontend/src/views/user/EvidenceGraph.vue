<script setup>
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import * as echarts from 'echarts'
const props=defineProps({pages:Array})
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
 render()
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
 active.value=name
 hits.value=originals.filter(p=>p.entities.includes(name))
 chart.dispatchAction({type:'downplay'})
 chart.dispatchAction({type:'highlight',name})
}
function render(){
 normalized=originals.map(p=>({...p,entities:p.entities.map(n=>bySource(p,n))}))
 const nodes=new Map(), edges=new Map()
 function node(id,name,category){
  if(!nodes.has(id))nodes.set(id,{id,name,category,symbolSize:category?22:36})
 }
 function edge(a,b){
  const key=JSON.stringify([a,b])
  edges.set(key,{source:a,target:b,name:a.startsWith('e:')?'同段共现':'文档提及'})
 }
 const counts=new Map()
 for(const p of normalized)for(const name of p.entities)counts.set(name,(counts.get(name)||0)+1)
 const top=new Set([...counts.keys()].sort((a,b)=>counts.get(b)-counts.get(a)).slice(0,80))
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
 chart.off('click')
 chart.setOption({color:['#2864b7','#0c9686'],tooltip:{renderMode:'richText'},series:[{type:'graph',roam:true,layout:'circular',top:36,bottom:36,left:92,right:110,
  categories:[{name:'文件'},{name:'实体'}],data:[...nodes.values()],links:[...edges.values()],
  circular:{rotateLabel:false},emphasis:{focus:'adjacency'},label:{show:true,position:'bottom',distance:5,width:120,overflow:'truncate',color:getComputedStyle(host.value).color},
  lineStyle:{color:'source',opacity:.45,curveness:.08}}]})
 chart.on('click',({dataType,data})=>{
  active.value=''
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
 <div>蓝色为文件，绿色为实体。连线表示提及或片段内共现，点击查看原文。{{truncated?'仅显示频次最高的 80 个实体。':''}}</div>
 <div class="filters"><el-input v-model="term" style="width:180px" placeholder="检索实体" clearable/><el-checkbox v-model="sharedOnly">仅跨文档实体</el-checkbox>
 <small>共 {{entities.length}} 个 · 选择下方实体可按文档区分同名项</small></div>
 <div class="entities"><el-button v-for="x in entities.slice(0,40)" :key="x.name" link type="primary" @click="locate(x.name)">{{x.name}} · {{x.count}} 份</el-button></div>
 <div ref="host" style="height:40vh"></div>
 <div style="max-height:20vh;overflow:auto"><b>{{label}}</b>
 <el-button v-if="active" link type="primary" @click="toggleSplit">{{split.has(active)?'合并同名项':'按来源拆分'}}（仅本次视图）</el-button>
 <p v-for="p in hits" :key="p.id+p.seq">文档 {{documents.indexOf(p.id)+1}} · {{p.name}} · {{p.locator}}　{{p.body}}</p></div>
</template>
<style scoped>
.filters,.entities{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin-top:10px}
.entities{max-height:64px;overflow:auto}
</style>
