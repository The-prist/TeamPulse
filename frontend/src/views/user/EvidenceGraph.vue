<script setup>
import { ref, onMounted, onBeforeUnmount } from 'vue'
import * as echarts from 'echarts'
const props=defineProps({pages:Array})
const host=ref(), hits=ref([]), label=ref(''), truncated=ref(false)
let chart, observer
onMounted(()=>{
 const nodes=new Map(), edges=new Map()
 function node(id,name,category){
  if(!nodes.has(id))nodes.set(id,{id,name,category,symbolSize:category?22:36})
 }
 function edge(a,b){
  const key=JSON.stringify([a,b])
  edges.set(key,{source:a,target:b})
 }
 const counts=new Map()
 for(const p of props.pages)for(const name of p.entities)counts.set(name,(counts.get(name)||0)+1)
 const top=new Set([...counts.keys()].sort((a,b)=>counts.get(b)-counts.get(a)).slice(0,80))
 truncated.value=counts.size>80
 for(const p of props.pages){
  node(p.id,p.name,0)
  const names=p.entities.filter(n=>top.has(n))
  for(const n of names){
   node('e:'+n,n,1);edge(p.id,'e:'+n)
  }
  for(let i=1;i<names.length;i++)edge('e:'+names[i-1],'e:'+names[i])
 }
 chart=echarts.init(host.value)
 chart.setOption({color:['#2864b7','#0c9686'],tooltip:{renderMode:'richText'},series:[{type:'graph',roam:true,layout:'circular',top:36,bottom:36,left:92,right:110,
  categories:[{name:'文件'},{name:'实体'}],data:[...nodes.values()],links:[...edges.values()],
  circular:{rotateLabel:false},emphasis:{focus:'adjacency'},label:{show:true,position:'bottom',distance:5,width:120,overflow:'truncate',color:getComputedStyle(host.value).color},
  lineStyle:{color:'source',opacity:.45,curveness:.08}}]})
 chart.on('click',({dataType,data})=>{
  const matches=(p,id)=>id.startsWith('e:')?p.entities.includes(id.slice(2)):p.id===id
  const ids=dataType==='edge'?[data.source,data.target]:[data.id]
  label.value=ids.map(id=>nodes.get(id).name).join(' · ')
  hits.value=props.pages.filter(p=>ids.every(id=>matches(p,id)))
 })
 observer=new ResizeObserver(()=>chart.resize());observer.observe(host.value)
})
onBeforeUnmount(()=>{observer?.disconnect();chart?.dispose()})
</script>
<template>
 <div>蓝色为文件，绿色为实体。连线表示提及或片段内共现，点击查看原文。{{truncated?'仅显示频次最高的 80 个实体。':''}}</div>
 <div ref="host" style="height:40vh"></div>
 <div style="max-height:20vh;overflow:auto"><b>{{label}}</b>
 <p v-for="p in hits" :key="p.id+p.seq">{{p.name}} · {{p.locator}}　{{p.body}}</p></div>
</template>
