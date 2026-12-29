<template>
  <div class="u-home">
    <section class="desk">
      <KnowledgeIllustration class="art"/>
      <div class="who"><span>{{greet}}，{{username}}</span><span>{{todayText}}</span></div>
      <h1>文件与知识工作台</h1>
      <form @submit.prevent="go()">
        <el-icon><Search/></el-icon>
        <input aria-label="检索个人文件" maxlength="120" placeholder="搜索文件名、分类或正文" v-model.trim="keyword">
        <button>检索</button>
      </form>
      <div class="shortcuts">
        <button v-for="entry in tools" :key="entry.id" @click="go(entry.id)">
          <el-icon><component :is="entry.icon"/></el-icon>{{entry.title}}
        </button>
      </div>
    </section>
    <section class="recent" v-loading="recentLoading">
      <div class="section-header"><strong>最近更新</strong><el-button link type="primary" @click="go()">全部文件 ›</el-button></div>
      <button class="doc" v-for="f in recent" :key="f.id" @click="$router.push({path:'/u/library',query:{preview:f.id}})">
        <FileMark :kind="f.kind"/><span :title="f.name">{{f.name}}</span><small>{{f.category}}</small><time>{{f.updated.slice(0,16).replace('T',' ')}}</time>
      </button>
      <div class="category-links" v-if="categories.length">
        <span>按分类浏览</span>
        <button v-for="[label,total] in categories" :key="label" @click="$router.push({path:'/u/library',query:{category:label}})">{{label}} · {{total}}</button>
      </div>
      <p v-if="recentError">个人资料暂时无法读取。<el-button link @click="loadRecent">重新加载</el-button></p>
      <p v-else-if="!recent.length&&!recentLoading">上传个人文件或文件夹后，可以在这里打开最近更新的资料。</p>
    </section>
    <!-- 相关日程（进行中/即将到期 优先） -->
  <section class="section-card">
        <div class="section-header">
          <strong>相关日程</strong>
          <el-button link @click="$router.push('/u/schedules')">全部日程 ›</el-button>
        </div>
          <div class="section-actions">
            <el-input v-model="q.keyword" placeholder="按标题搜索" aria-label="搜索日程" clearable @keyup.enter="load" />
            <el-select v-model="q.status" placeholder="状态" aria-label="日程状态" clearable>
              <el-option label="全部" :value="''" />
              <el-option label="待办" value="todo" />
              <el-option label="进行中" value="doing" />
              <el-option label="已完成" value="done" />
            </el-select>
            <el-button type="primary" @click="load">查询</el-button>
          </div>
      <el-skeleton :loading="loading" animated>
        <template #template>
          <div class="skeleton-row" v-for="i in 3" :key="i">
            <el-skeleton-item variant="p" style="width: 60%" />
          </div>
        </template>
        <template #default>
          <div v-if="displayTop.length" class="schedule-list">
            <button v-for="row in displayTop" :key="row.scheduleId" class="schedule-item" @click="$router.push(`/u/schedules/${row.scheduleId}`)">
              <span class="title">{{ row.title || `日程#${row.scheduleId}` }}</span>
              <span class="meta">
                <span class="state" :class="statusType(row.status)">{{ statusText(row.status) }}</span>
                <span class="dot">•</span>
                <span :class="['due', { overdue: isOverdue(row) }]">{{ dueLabel(row) }}</span>
              </span>
            </button>
          </div>
          <el-empty v-else description="暂无相关日程">
            <el-button type="primary" @click="$router.push('/u/schedules')">去创建</el-button>
          </el-empty>
          <div class="more" v-if="displayList.length > 6">
            <el-link type="primary" @click="$router.push('/u/schedules')">查看更多 »</el-link>
          </div>
        </template>
      </el-skeleton>
    </section>
  </div>
</template>
<script setup>
import FileMark from '@/components/FileMark.vue'
import KnowledgeIllustration from '@/components/KnowledgeIllustration.vue'
import { reactive, ref, computed, onMounted } from 'vue'
import { scheduleApi } from '@/api'
import { useAuthStore } from '@/stores/auth'
import { ElMessage } from 'element-plus'
import { Search, FolderOpened, Collection, Share, ChatLineRound, Notebook } from '@element-plus/icons-vue'
import {useRouter} from 'vue-router'
import http from '@/api/http'
const router=useRouter()
const keyword=ref(''),recent=ref([])
const tools=[
 {id:'',title:'文件空间',icon:FolderOpened},{id:'batch',title:'批量归类',icon:Collection},
 {id:'graph',title:'知识图谱',icon:Share},{id:'ask',title:'资料问答',icon:ChatLineRound},
 {id:'report',title:'专题报告',icon:Notebook},{id:'related',title:'语义检索',icon:Search}
]
function go(tool=''){
 router.push({path:'/u/library',query:tool?{tool}:{q:keyword.value||undefined}})
}
const categories=ref([]),recentError=ref(false),recentLoading=ref(true)
async function loadRecent(){
 recentLoading.value=true
 try{
  const data=await http.get('/library/p'+auth.userId)
  const docs=data.filter(f=>f.kind!=='folder')
  const totals=new Map()
  for(const file of docs)totals.set(file.category,(totals.get(file.category)||0)+1)
  categories.value=[...totals].sort((a,b)=>b[1]-a[1]).slice(0,5)
  recent.value=docs.slice(0,5)
  recentError.value=false
 }catch{recentError.value=true}
 finally{recentLoading.value=false}
}
onMounted(loadRecent)

const auth = useAuthStore()
const username = ref(auth.displayName || '用户')
const list = ref([])
const loading = ref(false)
const q = reactive({ keyword: '', status: '' })

const greet = computed(() => {
  const h = new Date().getHours()
  if (h < 6) return '凌晨好'
  if (h < 12) return '早上好'
  if (h < 14) return '中午好'
  if (h < 18) return '下午好'
  return '晚上好'
})
const todayText = computed(() => {
  const d = new Date()
  const w = ['日','一','二','三','四','五','六'][d.getDay()]
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')} 星期${w}`
})

function toArray(x){ return Array.isArray(x) ? x : [] }

async function load(){
  loading.value = true
  try{
    const uid = auth.user?.userId
    const params = { page: 1, size: 50 }
    if (uid) params.creatorId = uid
    // /schedule 返回分页对象 { records, total, page, size }
    const page = await scheduleApi.page(params)
    list.value = toArray(page?.records)
  }catch(e){ ElMessage.error('加载失败：' + (e.message||'')) } finally { loading.value=false }
}

const displayList = computed(()=>{
  const kw = (q.keyword||'').trim().toLowerCase()
  const st = (q.status||'').trim().toLowerCase()
  const now = new Date()
  const getDue = (r) => r.endTime || r.dueDate || r.remindTime
  const score = (row)=>{
    const s = String(row.status||'').toLowerCase()
    let base = s==='doing' ? 0 : s==='todo' ? 1 : 2
    let delta = 0
    const due = getDue(row)
    if (due) {
      const d = new Date(String(due).includes('T') ? due : String(due).replace(' ','T'))
      if (!isNaN(d)) delta = Math.abs(d - now) / (1000*60*60)
    }
    return base * 1e6 + delta
  }
  return toArray(list.value)
    .filter(r=> !st || String(r.status||'').toLowerCase()===st)
    .filter(r=> !kw || String(r.title||'').toLowerCase().includes(kw))
    .slice()
    .sort((a,b)=> score(a) - score(b))
})

const displayTop = computed(()=> displayList.value.slice(0, 6))

function statusText(s){
  const v = String(s||'').toLowerCase()
  if (v==='doing') return '进行中'
  if (v==='done') return '已完成'
  if (v==='todo') return '待办'
  if (v==='canceled') return '已取消'
  return v || '未知'
}
function statusType(s){
  const v = String(s||'').toLowerCase()
  if (v==='doing') return 'warning'
  if (v==='done') return 'success'
  if (v==='todo') return 'info'
  if (v==='canceled') return 'default'
  return 'info'
}
function isOverdue(r){
  const v = r.endTime || r.dueDate
  if (!v) return false
  const d = new Date(String(v).includes('T') ? v : String(v).replace(' ','T'))
  const st = String(r.status||'').toLowerCase()
  return !isNaN(d) && d.getTime() < Date.now() && st !== 'done' && st !== 'canceled'
}
function dueLabel(r){
  const v = r.endTime || r.dueDate
  if (!v) return '未设置截止'
  const d = new Date(String(v).includes('T') ? v : String(v).replace(' ','T'))
  if (isNaN(d)) return '日期异常'
  const now = new Date()
  const day = value => Date.UTC(value.getFullYear(),value.getMonth(),value.getDate())
  const days = (day(d)-day(now))/86400000
  if (days<0 && !isOverdue(r)) return (d.getMonth()+1)+'月'+d.getDate()+'日截止'
  if (days===0 && isOverdue(r)) return '今天已逾期'
  if (days < 0) return `已逾期 ${Math.abs(days)} 天`
  if (days === 0) return '今天截止'
  if (days === 1) return '明天截止'
  return `${days} 天后截止`
}

onMounted(load)
</script>
<style scoped>
.u-home{display:grid;grid-template-columns:minmax(0,1.55fr) minmax(325px,1fr);align-items:start;gap:18px;padding:4px;color:var(--tp-text);--el-border-radius-base:8px}
.desk{grid-column:1/-1;position:relative;isolation:isolate;overflow:hidden;padding:28px 34px 26px;background:linear-gradient(110deg,#102e49 18%,#124259 75%,#11515c);color:white;border-radius:16px}
.art{position:absolute;right:2%;top:50%;width:29%;max-height:100%;transform:translateY(-50%);z-index:-1}
.who,.section-header,.shortcuts,form,.doc,.section-actions,.category-links,.meta{display:flex;align-items:center;gap:12px}
.who{color:#daecef;font-size:13px;flex-wrap:wrap}
.who span+span{padding-left:12px;border-left:1px solid #ffffff55}
h1{font-size:28px;line-height:1.35;margin:11px 0 20px;letter-spacing:1px}
form{width:66%;max-width:730px;box-sizing:border-box;background:#fff;color:#213950;padding:6px 6px 6px 16px;border-radius:10px}
form:focus-within{outline:3px solid #65d9c7}
form input{min-width:0;flex:1;color:inherit;background:transparent;border:0;font:inherit;font-size:14px;outline:none}
:where(button:not(.el-button)){border:0;cursor:pointer;font:inherit;color:inherit;background:none;padding:0}
button:focus-visible{outline:2px solid var(--workspace-teal);outline-offset:2px}
.desk button:focus-visible{outline-color:#62e2cc}
form button{background:#08766c;border-radius:7px;color:white;padding:10px 22px;font-size:14px}
.shortcuts{margin-top:17px;gap:10px 22px;flex-wrap:wrap;width:72%}
.shortcuts button{display:flex;gap:7px;align-items:center;padding:4px 0;font-size:14px}
.shortcuts .el-icon{color:#83ead8;font-size:18px}
.shortcuts button:hover{text-decoration:underline}
.recent,.section-card{border-radius:14px;border:1px solid var(--tp-border);background:var(--tp-surface);padding:19px 21px;min-width:0}
.section-header{justify-content:space-between;gap:8px;flex-wrap:wrap;font-size:16px;min-height:26px;color:var(--tp-text-strong);margin-bottom:12px}
.section-header :deep(.el-button){color:var(--workspace-teal)}
.doc{width:100%;padding:13px 0;text-align:left;font-size:14px;border-top:1px solid var(--tp-border)}
.doc:hover{color:var(--workspace-teal)}
.doc span{flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.doc small,.doc time,.recent p,.meta,.skeleton-row{color:var(--tp-text-muted);font-size:12px}
.doc small{max-width:22%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.doc time{font-variant-numeric:tabular-nums}
.category-links{border-top:1px solid var(--tp-border);padding-top:16px;gap:8px;flex-wrap:wrap;font-size:13px;color:var(--tp-text-muted)}
.category-links button{border-radius:6px;background:var(--workspace-soft);color:var(--workspace-teal);max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:6px 9px}
.category-links button:hover{text-decoration:underline}
.section-actions{display:grid;grid-template-columns:minmax(0,1fr) 95px auto;gap:7px;margin:0 0 12px}
.section-actions :deep(.el-button){margin:0}
.section-actions :deep(.el-input),.section-actions :deep(.el-select){min-width:0}
.schedule-list{display:grid;grid-template-columns:minmax(0,1fr)}
.schedule-item{text-align:left;padding:13px 0;border-top:1px solid var(--tp-border)}
.title{font-weight:500;color:var(--tp-text-strong);font-size:14px;display:block;overflow-wrap:anywhere;line-height:1.5}
.schedule-item:hover .title{color:var(--workspace-teal)}
.meta{margin-top:7px;gap:9px}
.state{border-radius:4px;padding:2px 6px;background:var(--el-fill-color);color:var(--tp-text-muted)}
.state.success{color:var(--workspace-teal);background:var(--workspace-soft)}
.state.warning{color:var(--el-color-primary);background:var(--el-color-primary-light-9)}
.due.overdue{color:var(--el-color-danger)}
.more{text-align:right;margin-top:12px}
.skeleton-row{padding:12px 0}
@media(max-width:1200px){.u-home{padding:0;gap:14px}.doc time{display:none}.shortcuts{gap:10px 15px;width:78%}.art{width:25%}.desk{padding:24px}.recent,.section-card{padding:17px}}
@media(max-width:810px){.u-home{grid-template-columns:minmax(0,1fr)}.shortcuts{width:auto}.doc time{display:inline}.art{width:28%;top:40%}}
@media(max-width:610px){
 .desk{padding:19px 16px 16px}
 .art{top:17%;width:24%;right:1%}
 .who{font-size:12px;max-width:72%;gap:4px}
 .who span+span{border:0;padding-left:0}
 .who span:first-child{max-width:100%;text-overflow:ellipsis;white-space:nowrap;overflow:hidden}
 h1{font-size:22px;margin:9px 0 14px}
 form{width:100%;gap:7px;padding-left:10px}
 form input{font-size:13px}
 form button{padding:7px 13px}
 .shortcuts{display:grid;grid-template-columns:repeat(3,1fr);gap:8px 4px;margin-top:14px}
 .shortcuts button{font-size:13px;gap:5px}
 .shortcuts .el-icon{font-size:15px}
 .doc time{display:none}.doc{gap:8px}.recent,.section-card{padding:15px}
 .section-actions{grid-template-columns:minmax(0,1fr) 85px auto}
}
@media(max-width:360px){.shortcuts{grid-template-columns:repeat(2,1fr)}.art{display:none}.who{max-width:100%}}
</style>
