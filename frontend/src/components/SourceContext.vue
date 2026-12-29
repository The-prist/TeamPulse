<script setup>
import { inject, ref } from 'vue'
import client from '@/api/http'
import { libraryClientKey, LibrarySessionChanged } from '@/utils/librarySession'
const http=inject(libraryClientKey,client)
const props=defineProps({space:String,source:Object,excerpt:Boolean})
const open=ref(false), loading=ref(false), warning=ref(''), rows=ref([]), path=ref('')
async function locate(){
 if(loading.value)return
 const s=props.source, base='/library/'+props.space
 loading.value=true;rows.value=[];warning.value='';path.value='';open.value=true
 try{
  const files=await http.get(base,{silent:true})
  const byId=new Map(files.map(f=>[f.id,f]))
  const f=byId.get(s.id)
  if(!f)throw Error()
  const parts=[f.name]
  for(let p=byId.get(f.parent);p;p=byId.get(p.parent))parts.unshift(p.name)
  path.value=parts.join(' / ')
  const data=await http.post(base+'/passages',[s.id],{silent:true})
  const index=data.findIndex(p=>p.seq===s.seq)
  const row=data[index]
  const matches=props.excerpt
    ? s.text&&row?.locator===s.locator&&row.body.includes(s.text)
    : row?.body===s.body
  if(!row||row.revision!==s.revision||!matches){
   warning.value=props.excerpt?'文件版本已变化，请重新提取摘要。':'文件版本已变化，请重新提问以获取最新依据。'
   return
  }
  rows.value=data.slice(Math.max(0,index-1),index+2)
 }catch(e){warning.value=e instanceof LibrarySessionChanged?e.message:'原文暂不可用，请检查文件状态和访问权限。'}
 finally{loading.value=false}
}
</script>
<template>
 <el-button link type="primary" :disabled="loading" @click="locate">定位原文</el-button>
 <el-dialog v-model="open" title="引用上下文" append-to-body destroy-on-close width="min(680px,92vw)">
  <div class="context" v-loading="loading">
   <strong>{{path}}</strong>
   <el-alert v-if="warning" :closable="false" type="warning" :title="warning"/>
   <article v-for="r in rows" :key="r.seq" :class="{cited:r.seq===source.seq}">
    <small>{{r.seq===source.seq?'引用段落 · ':''}}{{r.locator}} · v{{r.revision}}</small>
    <div>{{r.body}}</div>
   </article>
  </div>
 </el-dialog>
</template>
<style scoped>
.context{overflow:auto;max-height:62vh;min-height:100px;overflow-wrap:anywhere}
.context article{margin:12px 0;padding:12px 16px;line-height:1.75;white-space:pre-wrap}
.context small{color:var(--el-text-color-secondary)}
.context .cited{border-left:3px solid var(--el-color-primary);background:var(--el-color-primary-light-9)}
</style>
