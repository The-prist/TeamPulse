import { onBeforeUnmount } from 'vue'
import * as echarts from 'echarts'

function chartTheme(){
  const theme=getComputedStyle(document.documentElement)
  const muted=theme.getPropertyValue('--tp-muted').trim()
  const line=theme.getPropertyValue('--tp-line').trim()
  const color=[theme.getPropertyValue('--tp-accent').trim(),theme.getPropertyValue('--tp-amber').trim(),'#508bc6','#849895','#9679bf']
  const legend={type:'scroll',bottom:0,itemWidth:11,itemHeight:9,textStyle:{color:muted,fontSize:12},pageTextStyle:{color:muted},pageIconColor:muted}
  return {muted,line,color,legend}
}
export function drawPie(element,seriesName,data){
  if(!element)return
  const {muted,color,legend}=chartTheme()
  const chart=echarts.getInstanceByDom(element)||echarts.init(element)
  chart.setOption({
    animation:false,color,aria:{enabled:true},
    tooltip:{trigger:'item',renderMode:'richText',confine:true},
    legend:{...legend,formatter:name=>name.length>10?name.slice(0,9)+'…':name},
    title:data.length?undefined:{text:'暂无数据',left:'center',top:'42%',textStyle:{color:muted,fontSize:14,fontWeight:'normal'}},
    series:[{type:'pie',name:seriesName,data,radius:['40%','65%'],center:['50%','43%'],label:{show:false},showEmptyCircle:false}]
  },true)
}
export function drawLines(element,dates,series){
  if(!element)return
  const {muted,line,color,legend}=chartTheme()
  const chart=echarts.getInstanceByDom(element)||echarts.init(element)
  chart.setOption({
    animation:false,color,aria:{enabled:true},legend,
    tooltip:{trigger:'axis',renderMode:'richText',confine:true},
    grid:{top:16,left:5,right:18,bottom:46,containLabel:true},
    xAxis:{type:'category',data:dates,axisLabel:{color:muted,hideOverlap:true},axisLine:{lineStyle:{color:line}}},
    yAxis:{type:'value',minInterval:1,axisLabel:{color:muted},splitLine:{lineStyle:{color:line}}},
    series:series.map(s=>({...s,type:'line',symbolSize:6}))
  },true)
}

export function useOverviewCharts(assigneePieChart,completionLineChart,initCharts){
  let resizeObserver, themeObserver
  const chartElements=()=>[assigneePieChart.value,completionLineChart.value].filter(Boolean)
  function observeCharts(){
    if(resizeObserver)return
    resizeObserver=new ResizeObserver(()=>{
      for(const el of chartElements())if(el.clientWidth)echarts.getInstanceByDom(el)?.resize()
    })
    for(const el of chartElements())resizeObserver.observe(el)
    themeObserver=new MutationObserver(initCharts)
    themeObserver.observe(document.documentElement,{attributes:true,attributeFilter:['class']})
  }
  function clearCharts(){
    resizeObserver?.disconnect()
    themeObserver?.disconnect()
    resizeObserver=null
    for(const el of chartElements())echarts.getInstanceByDom(el)?.dispose()
  }
  onBeforeUnmount(clearCharts)
  return {observeCharts,clearCharts}
}
