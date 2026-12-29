<template>
  <div class="u-home">
    <section class="desk">
      <div class="who"><span>{{greet}}，{{username}}</span><span>{{todayText}}</span></div>
      <h1>文件与知识工作台</h1>
      <form @submit.prevent="go()">
        <el-icon><Search/></el-icon>
        <input aria-label="检索个人文件" maxlength="120" placeholder="搜索个人文件名、分类或正文，包含子目录" v-model.trim="keyword">
        <button>检索</button>
      </form>
      <div class="shortcuts">
        <button v-for="entry in tools" :key="entry.id" @click="go(entry.id)">
          <el-icon><component :is="entry.icon"/></el-icon>{{entry.title}}
        </button>
      </div>
    </section>
    <section class="recent">
      <div class="section-header"><strong>最近更新</strong><el-button link type="primary" @click="go()">全部文件 ›</el-button></div>
      <button class="doc" v-for="f in recent" :key="f.id" @click="$router.push({path:'/u/library',query:{preview:f.id}})">
        <el-icon><Document/></el-icon><span>{{f.name}}</span><small>{{f.category}}</small><time>{{f.updated.slice(0,16).replace('T',' ')}}</time>
      </button>
      <p v-if="!recent.length">上传个人文件或文件夹后，可以在这里打开最近更新的资料。</p>
    </section>
    <!-- 相关日程（进行中/即将到期 优先） -->
  <el-card shadow="never" class="section-card">
      <template #header>
        <div class="section-header">
          <div class="section-title">相关日程</div>
          <div class="section-actions">
            <el-input v-model="q.keyword" placeholder="按标题搜索" clearable style="width:220px" />
            <el-select v-model="q.status" placeholder="状态" clearable style="width:140px;margin-left:8px">
              <el-option label="全部" :value="''" />
              <el-option label="待办" value="todo" />
              <el-option label="进行中" value="doing" />
              <el-option label="已完成" value="done" />
            </el-select>
            <el-button type="primary" @click="load" style="margin-left:8px">查询</el-button>
          </div>
        </div>
      </template>
      <el-skeleton :loading="loading" animated>
        <template #template>
          <div class="skeleton-row" v-for="i in 3" :key="i">
            <el-skeleton-item variant="p" style="width: 60%" />
          </div>
        </template>
        <template #default>
          <div v-if="displayTop.length" class="schedule-list">
            <div v-for="row in displayTop" :key="row.scheduleId" class="schedule-item" @click="$router.push(`/u/schedules/${row.scheduleId}`)">
              <div class="title">{{ row.title || `日程#${row.scheduleId}` }}</div>
              <div class="meta">
                <el-tag :type="statusType(row.status)" size="small">{{ statusText(row.status) }}</el-tag>
                <span class="dot">•</span>
                <span :class="['due', { overdue: isOverdue(row) }]">{{ dueLabel(row) }}</span>
              </div>
            </div>
          </div>
          <el-empty v-else description="暂无相关日程">
            <el-button type="primary" @click="$router.push('/u/schedules')">去创建</el-button>
          </el-empty>
          <div class="more" v-if="displayList.length > 6">
            <el-link type="primary" @click="$router.push('/u/schedules')">查看更多 »</el-link>
          </div>
        </template>
      </el-skeleton>
    </el-card>
  </div>
</template>
<script setup>
import { reactive, ref, computed, onMounted } from 'vue'
import { scheduleApi } from '@/api'
import { useAuthStore } from '@/stores/auth'
import { ElMessage } from 'element-plus'
import { Search, Document, FolderOpened, Collection, Share, ChatLineRound, Notebook } from '@element-plus/icons-vue'
import {useRouter} from 'vue-router'
import http from '@/api/http'
const router=useRouter()
const keyword=ref(''),recent=ref([])
const tools=[
 {id:'',title:'文件空间',icon:FolderOpened},{id:'batch',title:'批量归类',icon:Collection},
 {id:'graph',title:'知识图谱',icon:Share},{id:'ask',title:'资料问答',icon:ChatLineRound},
 {id:'report',title:'专题报告',icon:Notebook}
]
function go(tool=''){
 router.push({path:'/u/library',query:tool?{tool}:{q:keyword.value||undefined}})
}
async function loadRecent(){
 const data=await http.get('/library/p'+auth.userId)
 recent.value=data.filter(f=>f.kind!=='folder').slice(0,5)
}
onMounted(()=>loadRecent().catch(()=>{}))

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
  const days = Math.ceil((d.getTime() - Date.now())/(1000*60*60*24))
  if (days < 0) return `已逾期 ${Math.abs(days)} 天`
  if (days === 0) return '今天截止'
  if (days === 1) return '明天截止'
  return `${days} 天后截止`
}

onMounted(load)
</script>
<style scoped>
.u-home{display:grid;grid-template-columns:minmax(0,1fr);gap:18px;padding:12px;color:var(--tp-text)}
.desk{padding:26px 32px 22px;background:linear-gradient(118deg,#102f53,#134665 65%,#14615e);color:white;border-radius:16px}
.who,.section-header,.shortcuts,form,.doc{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.who,.section-header{justify-content:space-between}
.who{color:#d5ecef;font-size:13px}
h1{font-size:26px;margin:12px 0 18px;letter-spacing:1px}
form{background:var(--tp-surface);color:var(--tp-text);padding:6px 6px 6px 16px;border-radius:10px;flex-wrap:nowrap}
form input{min-width:0;flex:1;color:inherit;background:transparent;border:0;font:inherit;font-size:14px}
button{border:0;cursor:pointer;font:inherit;color:inherit;background:none}
form button{background:#165b9c;border-radius:7px;color:white;padding:10px 22px}
.shortcuts{margin-top:17px;gap:12px 24px}
.shortcuts button{display:flex;gap:7px;align-items:center;padding:4px 0;font-size:14px}
.shortcuts .el-icon{color:#83ead8;font-size:18px}
.shortcuts button:hover{text-decoration:underline}
.recent{background:var(--tp-surface);border:1px solid var(--tp-border);border-radius:14px;padding:16px 22px}
.section-header{font-size:16px;margin-bottom:8px}
.section-actions{display:flex;gap:6px;flex-wrap:wrap}
.doc{width:100%;flex-wrap:nowrap;padding:13px 0;text-align:left;font-size:14px;border-top:1px solid var(--tp-border)}
.doc:hover,.doc .el-icon{color:var(--tp-primary)}
.doc span{flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.doc small,.doc time,.recent p{color:var(--tp-text-muted);font-size:13px}
.doc small{width:21%}
@media(max-width:900px){.desk{padding:16px}.doc time{display:none}}
/* Schedule List */
.schedule-list {
  display: grid;
  gap: 12px;
}

.schedule-item {
  border: 1px solid #e4e7ed;
  border-radius: 12px;
  padding: 16px;
  background: var(--tp-bg-card);
  transition: all 0.3s ease;
  cursor: pointer;
}

.schedule-item:hover {
  border-color: #409eff;
  box-shadow: 0 4px 20px rgba(64, 158, 255, 0.12);
  transform: translateY(-2px);
}

.schedule-item .title {
  font-weight: 600;
  margin-bottom: 8px;
  color: #1f2d3d;
  font-size: 15px;
}

.schedule-item .meta {
  color: #606266;
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
}

.schedule-item .meta .dot {
  opacity: 0.5;
}

.due.overdue {
  color: #f56c6c;
  font-weight: 500;
}

.more {
  text-align: right;
  margin-top: 12px;
}

.skeleton-row {
  padding: 12px 0;
}

.u-home :deep(.el-card) {
  margin-bottom: 24px;
}

.section-card :deep(.el-card__header) {
  font-weight: 600;
  border-bottom: 1px solid #f0f2f5;
  padding: 20px 24px;
}

.section-card :deep(.el-card__body) {
  padding: 24px;
}

</style>
