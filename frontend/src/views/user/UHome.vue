<template>
  <div class="u-home">
    <section class="desk" aria-label="个人文件工作台">
      <div class="search-area">
        <KnowledgeIllustration class="art" />
        <div class="who"><span>{{greet}}，{{username}}</span><time>{{todayText}}</time></div>
        <h1>文件与知识工作台</h1>
        <form role="search" @submit.prevent="go('', keyword)">
          <el-icon><Search/></el-icon>
          <input type="search" aria-label="检索个人文件" maxlength="120" placeholder="文件名、正文或 #标签" v-model.trim="keyword">
          <button type="submit">检索</button>
        </form>
      </div>
      <nav class="shortcuts" aria-label="文件工具">
        <button v-for="entry in tools" :key="entry.id" :aria-label="entry.title"
          :aria-describedby="'tool-'+entry.id" @click="go(entry.id)">
          <el-icon><component :is="entry.icon"/></el-icon>
          <span>{{entry.title}}<small :id="'tool-'+entry.id">{{entry.hint}}</small></span>
        </button>
      </nav>
      <div class="guide" v-if="!recentError && !recentLoading && fileCount>60">
        当前有 {{fileCount}} 份个人文件，请先在文件空间勾选最多 60 份再使用分析工具。
        <el-button type="primary" link @click="go()">选择文件</el-button>
      </div>
    </section>
    <section class="recent" v-loading="recentLoading">
      <div class="section-header">
        <h2>最近更新</h2>
        <el-button link type="primary" @click="go()">全部文件<el-icon><ArrowRight/></el-icon></el-button>
      </div>
      <button class="doc" v-for="f in recent" :key="f.id" @click="$router.push({path:'/u/library',query:{preview:f.id}})">
        <FileMark :kind="f.kind"/><span :title="f.name">{{f.name}}</span><small>{{f.category}}</small><time>{{f.updated.slice(0,16).replace('T',' ')}}</time>
      </button>
      <div class="category-links" v-if="categories.length">
        <span>按分类浏览</span>
        <button v-for="[label,total] in categories" :key="label" @click="$router.push({path:'/u/library',query:{category:label}})">{{label}} · {{total}}</button>
      </div>
      <div class="empty" v-if="recentError">个人文件暂时无法读取。<el-button type="primary" link @click="loadRecent">重新加载</el-button></div>
      <div class="empty" v-else-if="!recent.length&&!recentLoading">
        <el-icon><FolderOpened/></el-icon>
        <strong>上传第一份资料</strong>
        <span>在文件空间上传文件或文件夹，就能在这里检索、归类和提问。</span>
        <el-button type="primary" @click="go()">前往文件空间</el-button>
      </div>
    </section>
    <section class="section-card">
      <div class="section-header">
        <h2>相关日程<HelpTip label="日程排序" text="从你创建的最近 50 条日程中筛选。优先显示进行中和待办事项，再按照截止时间与现在的间隔排序，最多显示 6 条。"/></h2>
        <el-button link type="primary" @click="$router.push('/u/schedules')">全部日程<el-icon><ArrowRight/></el-icon></el-button>
      </div>
      <div class="section-actions">
        <el-input v-model="q.keyword" placeholder="按标题搜索" aria-label="搜索日程" :prefix-icon="Search" clearable />
        <el-select v-model="q.status" placeholder="全部状态" aria-label="日程状态" clearable>
          <el-option label="全部" value="" />
          <el-option label="待办" value="todo" />
          <el-option label="进行中" value="doing" />
          <el-option label="已完成" value="done" />
          <el-option label="已取消" value="canceled" />
        </el-select>
      </div>
      <el-skeleton :loading="loading" animated>
        <template #template>
          <div class="skeleton-row" v-for="i in 3" :key="i">
            <el-skeleton-item variant="p" style="width: 60%" />
          </div>
        </template>
        <template #default>
          <div v-if="scheduleError" class="empty">日程暂时无法读取。<el-button type="primary" link @click="load">重新加载</el-button></div>
          <div v-else-if="displayTop.length" class="schedule-list">
            <button v-for="row in displayTop" :key="row.scheduleId" class="schedule-item" @click="$router.push(`/u/schedules/${row.scheduleId}`)">
              <span class="title">{{ row.title || `日程#${row.scheduleId}` }}</span>
              <span class="meta">
                <span class="state" :class="statusType(row.status)">{{ statusText(row.status) }}</span>
                <span class="dot">•</span>
                <span :class="['due', { overdue: isOverdue(row) }]">{{ dueLabel(row) }}</span>
              </span>
            </button>
          </div>
          <div class="empty" v-else-if="q.keyword || q.status">没有匹配的日程。<el-button type="primary" link @click="q.keyword='';q.status=''">清除筛选</el-button></div>
          <el-empty v-else description="暂无相关日程" :image-size="72">
            <el-button type="primary" @click="$router.push('/u/schedules')">去创建</el-button>
          </el-empty>
          <div class="more" v-if="displayList.length > 6">
            <el-link type="primary" @click="$router.push('/u/schedules')">查看更多</el-link>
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
import { Search, FolderOpened, Collection, Share, ChatLineRound, Notebook, ArrowRight, MagicStick } from '@element-plus/icons-vue'
import {useRouter} from 'vue-router'
import http from '@/api/http'
const router=useRouter()
const keyword=ref(''),recent=ref([])
const fileCount=ref(0)
const tools=[
 {id:'',title:'文件空间',icon:FolderOpened,hint:'上传和管理'},
 {id:'batch',title:'批量归类',icon:Collection,hint:'按类别整理'},
 {id:'related',title:'语义检索',icon:MagicStick,hint:'按含义找资料'},
 {id:'graph',title:'知识图谱',icon:Share,hint:'查看资料关联'},
 {id:'ask',title:'资料问答',icon:ChatLineRound,hint:'追溯答案原文'},
 {id:'report',title:'专题报告',icon:Notebook,hint:'按分类汇总'}
]
function go(tool='',q=''){
  const canAnalyze=fileCount.value>0 && fileCount.value<=60
  router.push({path:'/u/library',query:tool&&canAnalyze?{tool}:{q:q||undefined}})
}
const categories=ref([]),recentError=ref(false),recentLoading=ref(true)
async function loadRecent(){
 recentLoading.value=true
 try{
  const data=await http.get('/library/p'+auth.userId)
  const docs=data.filter(f=>f.kind!=='folder')
  fileCount.value=docs.length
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
const scheduleError = ref(false)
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
  return `${d.getMonth()+1}月${d.getDate()}日 星期${w}`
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
    scheduleError.value=false
  }catch{ scheduleError.value=true } finally { loading.value=false }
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
.u-home {
  display:grid;grid-template-columns:minmax(0,1.55fr) minmax(300px,1fr);
  align-items:start;gap:18px;color:var(--tp-ink);container-type:inline-size
}
.desk,.recent,.section-card{border:1px solid var(--tp-line);background:var(--tp-surface);min-width:0;border-radius:14px}
.desk{grid-column:1/-1;overflow:hidden}
.search-area{position:relative;isolation:isolate;overflow:hidden;padding:26px 32px 30px;background:#133e3a;color:#fff}
.art{position:absolute;right:3%;top:50%;width:29%;max-height:100%;transform:translateY(-50%);z-index:-1}
.who,.section-header,h2,form,.doc,.section-actions,.category-links,.meta{display:flex;align-items:center;gap:12px}
.who{color:#d2e9e3;font-size:13px;width:70%}
.who span{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.who time{flex:none;padding-left:12px;border-left:1px solid #ffffff45}
h1{font-size:clamp(23px,2vw,31px);font-weight:650;line-height:1.4;margin:9px 0 18px;color:white}
form{width:65%;max-width:710px;box-sizing:border-box;background:white;color:#173334;padding:5px 5px 5px 15px;border-radius:10px}
form:focus-within{outline:3px solid #77d9c3;outline-offset:3px}
form input{min-width:0;flex:1;color:inherit;background:transparent;border:0;font:inherit;font-size:14px;outline:none;color-scheme:light}
form input::placeholder{color:#60736f}
form .el-icon{font-size:18px}
:where(button:not(.el-button)){border:0;cursor:pointer;font:inherit;color:inherit;background:none;padding:0}
button:focus-visible{outline:2px solid var(--tp-accent);outline-offset:-2px}
form button[type=submit]{background:#087869;border-radius:7px;color:white;padding:10px 22px;font-size:14px}
form button[type=submit]:hover{background:#065f54}
form button[type=submit]:focus-visible{outline-color:#fff}
.shortcuts{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));padding:10px}
.shortcuts button{display:flex;justify-content:center;align-items:center;gap:12px;padding:9px 4px;font-size:14px;font-weight:600;line-height:1.45;text-align:left;border-radius:8px}
.shortcuts small{display:block;font-weight:400;font-size:12px;margin-top:3px;color:var(--tp-muted)}
.shortcuts .el-icon{font-size:21px;color:var(--tp-accent)}
.shortcuts button:hover,.doc:hover,.schedule-item:hover{color:var(--tp-accent);background:var(--tp-tint)}
.guide{color:var(--tp-muted);font-size:13px;padding:2px 20px 14px;line-height:1.6}
.recent,.section-card{padding:18px 20px}
.section-header{justify-content:space-between;gap:8px;flex-wrap:wrap;min-height:28px;margin-bottom:12px}
h2{font-size:17px;font-weight:650;gap:4px;margin:0}
.section-header :deep(.el-button){color:var(--tp-accent);font-size:13px}
.section-header :deep(.el-icon){margin-left:4px;font-size:12px}
.doc,.schedule-item{border-top:1px solid var(--tp-line);text-align:left}
.doc{width:100%;padding:13px 4px;font-size:14px}
.doc span{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.doc small,.doc time,.meta,.skeleton-row{color:var(--tp-muted);font-size:12px}
.doc small{max-width:22%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.doc time{font-variant-numeric:tabular-nums}
.category-links{border-top:1px solid var(--tp-line);padding-top:16px;gap:8px;flex-wrap:wrap;font-size:13px;color:var(--tp-muted)}
.category-links button{border-radius:6px;background:var(--tp-tint);color:var(--tp-accent);max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:7px 10px}
.category-links button:hover{text-decoration:underline}
.empty{display:flex;flex-direction:column;align-items:center;gap:10px;padding:26px 0;text-align:center;color:var(--tp-muted);font-size:14px;line-height:1.65}
.empty>.el-icon{font-size:30px;color:var(--tp-accent)}
.empty strong{color:var(--tp-ink);font-size:16px}
.section-actions{display:grid;grid-template-columns:minmax(0,1fr) 110px;gap:7px;margin-bottom:12px}
.section-actions :deep(.el-input),.section-actions :deep(.el-select){min-width:0}
.schedule-list{display:grid;grid-template-columns:minmax(0,1fr)}
.schedule-item{padding:12px 4px}
.title{font-weight:500;font-size:14px;display:block;overflow-wrap:anywhere;line-height:1.5}
.meta{margin-top:6px;gap:9px}
.state{border-radius:4px;padding:2px 6px;background:var(--el-fill-color);color:var(--tp-muted)}
.state.warning{color:var(--tp-accent);background:var(--tp-tint)}
.due.overdue{color:#b44a25}
html.dark .due.overdue{color:#ffab82}
.more{text-align:right;margin-top:12px}
.skeleton-row{padding:12px 0}
@container (max-width:880px) {
  .shortcuts button{gap:7px}
  .recent,.section-card{padding:16px}
  .search-area{padding:22px}
  .doc time{display:none}
}
@container (max-width:740px) {
  .shortcuts{grid-template-columns:repeat(3,minmax(0,1fr))}
  .desk,.recent,.section-card{grid-column:1/-1}
  .doc time{display:block}
}
@container (max-width:545px) {
  .search-area{padding:18px 16px}
  .art{width:23%;right:2%;top:28%}
  .who{font-size:12px;width:74%;gap:6px}
  .who time{padding-left:6px}
  h1{font-size:20px;margin:9px 0 15px}
  form{width:100%;gap:7px;padding-left:10px}
  form input{font-size:13px}
  form button[type=submit]{padding:8px 14px}
  .shortcuts{padding:6px}
  .shortcuts button{font-weight:500;font-size:13px;gap:5px;padding:12px 1px}
  .shortcuts small,.doc time{display:none}
  .shortcuts .el-icon{font-size:16px}
  .doc{gap:8px}
  .recent,.section-card{padding:14px}
  .section-actions{grid-template-columns:minmax(0,1fr) 105px}
}
@media(max-width:790px){.u-home{grid-template-columns:minmax(0,1fr);gap:12px}}
@container (max-width:310px) {
  .shortcuts button{flex-direction:column;gap:4px}
  .art{display:none}
  .who{width:auto}
}
</style>
