<template>
  <div class="dashboard">
    <section class="hero">
      <div class="hero-text">
        <h1>{{ greet }}，{{ bossName }}</h1>
        <div class="date">{{ todayText }}</div>
      </div>
      <div class="sync">
        <span aria-live="polite">{{ loading ? '正在更新数据' : failures.length ? '部分数据未更新' : '上次更新 ' + updated }}</span>
        <el-button :loading="loading" icon="Refresh" @click="load">刷新</el-button>
      </div>
    </section>

    <section v-if="kpis.length" class="kpi-grid" aria-label="管理指标" :aria-busy="loading">
      <button v-for="k in kpis" :key="k.key" type="button" class="kpi" @click="go(k.to)">
        <span class="kpi-top">
          <el-icon class="kpi-icon"><component :is="k.icon" /></el-icon>
          {{ k.label }}
          <el-icon class="next"><ArrowRight/></el-icon>
        </span>
        <span v-if="!loading && !failures.includes(k.key)" class="kpi-value">
          {{ k.value }}<small v-if="k.unit">{{ k.unit }}</small>
        </span>
        <span v-else class="kpi-value">—</span>
        <span class="kpi-detail">{{ loading ? '加载中' : failures.includes(k.key) ? '未加载，请刷新' : k.foot }}</span>
      </button>
    </section>

    <!-- 3. 主体双列 -->
    <el-row :gutter="14" class="main-row">
      <!-- 最近动态 -->
      <el-col :xs="24" :lg="15">
        <el-card class="panel" shadow="never">
          <template #header>
            <div class="panel-header">
              <h2>最近动态<HelpTip label="最近动态" text="从可见日程和工作日志各取最近 50 条，按时间合并展示最近 15 条。点开动态可以查看详情。"/></h2>
              <div class="filters" aria-label="筛选动态" v-if="feedFilters.length>1">
                <button v-for="item in feedFilters" :key="item.key" :aria-pressed="feedFilter===item.key"
                  @click="feedFilter=item.key">{{item.label}}</button>
              </div>
            </div>
          </template>

          <!-- 固定高度 + 内部滚动：动态条数再多也不会把整页拉长 -->
          <div class="timeline-scroll">
            <el-skeleton :loading="loading" animated>
              <template #template>
                <div v-for="i in 3" :key="i" class="skeleton-row">
                  <el-skeleton-item variant="circle" style="width: 28px; height: 28px" />
                  <div style="flex: 1">
                    <el-skeleton-item variant="p" style="width: 60%; margin-bottom: 8px" />
                    <el-skeleton-item variant="text" style="width: 40%" />
                  </div>
                </div>
              </template>

              <template #default>
                <el-timeline v-if="visibleActivities.length">
                  <el-timeline-item
                    v-for="activity in visibleActivities"
                    :key="activity.id"
                    :color="activity.color"
                    :timestamp="formatStamp(activity.timestamp)"
                    placement="top"
                  >
                    <button class="activity" type="button" :disabled="!activity.to" @click="go(activity.to)">
                      <span class="activity-title">
                        <el-icon class="activity-icon" :style="{ color: activity.color }">
                          <component :is="activity.icon" />
                        </el-icon>
                        <span>{{ activity.title }}</span>
                        <el-icon class="next"><ArrowRight/></el-icon>
                      </span>
                      <span class="activity-desc">{{ activity.description }}</span>
                      <span class="activity-meta">
                        <el-tag
                          v-for="t in activity.tags || []"
                          :key="t.text"
                          size="small"
                          :type="t.type || 'info'"
                          effect="plain"
                        >
                          {{ t.text }}
                        </el-tag>
                      </span>
                    </button>
                  </el-timeline-item>
                </el-timeline>
                <el-empty v-else :description="feedFailed ? '动态加载不完整，请刷新重试' : '暂无匹配的动态'" :image-size="72">
                  <el-button v-if="feedFailed" @click="load">重试</el-button>
                  <el-button v-else-if="feedFilter" @click="feedFilter=''">查看全部动态</el-button>
                </el-empty>
              </template>
            </el-skeleton>
          </div>
        </el-card>
      </el-col>

      <el-col :xs="24" :lg="9">
        <el-card v-if="alerts.length" class="panel alerts-panel" shadow="never">
          <template #header><h2>待关注<HelpTip label="待关注" text="逾期日程按当前加载的最多 50 条日程统计。缺勤人数来自今日考勤汇总，具体情况请核对打卡记录。"/></h2></template>
          <button v-for="a in alerts" :key="a.title" class="alert-item" :disabled="loading" @click="a.to ? go(a.to) : load()">
            <span><strong>{{a.title}}</strong><span class="alert-desc">{{a.desc}}</span></span>
            <span class="alert-action">{{a.to?'查看':'重试'}}<el-icon><ArrowRight/></el-icon></span>
          </button>
        </el-card>
        <el-card class="panel" shadow="never" v-if="quickLinks.length">
          <template #header><h2>快捷入口</h2></template>
          <div class="quick-grid">
            <button v-for="q in quickLinks" :key="q.to" class="quick-item" @click="go(q.to)">
              <el-icon class="quick-icon"><component :is="q.icon" /></el-icon>
              <span>
                <strong>{{ q.title }}</strong>
                <span class="quick-desc">{{ q.desc }}</span>
              </span>
            </button>
          </div>
        </el-card>
      </el-col>
    </el-row>
  </div>
</template>

<script setup>
import { computed, markRaw, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { attendanceApi, kanbanApi, scheduleApi, userApi, worklogApi } from '@/api'
import { useAuthStore } from '@/stores/auth'
import {
  Calendar,
  ArrowRight,
  ChatDotRound,
  Clock,
  Document,
  Grid,
  Monitor,
  TrendCharts,
  User,
} from '@element-plus/icons-vue'

// 角色与用户名统一取自 Pinia（登录时由 /auth/login 写入），不读浏览器缓存
const auth = useAuthStore()
const router = useRouter()

const bossName = ref(auth.displayName || '管理员')
const greet = ref('')
const todayText = ref('')

function computeGreeting() {
  const h = new Date().getHours()
  greet.value = h < 6 ? '凌晨好' : h < 12 ? '早上好' : h < 14 ? '中午好' : h < 18 ? '下午好' : '晚上好'
  const d = new Date()
  const w = ['日', '一', '二', '三', '四', '五', '六'][d.getDay()]
  todayText.value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} 星期${w}`
}

// ---------- 指标数据 ----------
const scheduleCount = ref(0)
const kanbanCount = ref(0)
const worklogCount = ref(0)
const usersTotal = ref(0)
const failures = ref([])
const updated = ref('')

/** 今日考勤与设备共用同一次汇总请求 */
const attendanceStats = ref({
  checkedIn: 0,
  totalEmployees: 0,
  lateCount: 0,
  absentCount: 0,
  onlineDevices: 0,
  totalDevices: 0,
})

const allSchedules = ref([])
const allWorklogs = ref([])
const allUsers = ref([])
const recentActivities = ref([])
const alerts = ref([])

const loading = ref(true)
const feedFilter = ref('')
const feedFilters = computed(()=>[
  { key: '', label:'全部' },
  { key: 'schedule', label:'日程' },
  { key: 'worklog', label:'日志' },
].filter(item=> !item.key || allowed(item.key==='schedule'?'/schedule':'/worklogs')))
const visibleActivities = computed(()=>recentActivities.value
  .filter(item=>!feedFilter.value||item.id.startsWith(feedFilter.value+'-')).slice(0,15))
const feedFailed = computed(()=>failures.value.some(key=>key==='worklogs'||key==='schedules'))

function allowed(to) {
  const need = router.resolve(to).meta.perms
  return !need || auth.hasAnyPerm(need)
}

function go(to) {
  if (to) router.push(to)
}

/** 时间戳统一显示成 MM-dd HH:mm，动态列表里不需要年份 */
function formatStamp(v) {
  if (!v) return ''
  const s = typeof v === 'string' ? (v.includes('T') ? v : v.replace(' ', 'T')) : v
  const d = new Date(s)
  if (isNaN(d.getTime())) return String(v).slice(0, 16)
  const pad = (n) => String(n).padStart(2, '0')
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** 6 个 KPI：用户 / 日程 / 日志 / 看板 / 今日打卡 / 设备在线 */
const kpis = computed(() => [
  {
    key: 'users',
    label: '用户总数',
    value: usersTotal.value,
    unit: '人',
    icon: User,
    foot: '账号与成员',
    to: '/users',
  },
  {
    key: 'schedules',
    label: '日程',
    value: scheduleCount.value,
    unit: '条',
    icon: Calendar,
    foot: '可见日程',
    to: '/schedule',
  },
  {
    key: 'worklogs',
    label: '工作日志',
    value: worklogCount.value,
    unit: '篇',
    icon: Document,
    foot: '累计提交',
    to: '/worklogs',
  },
  {
    key: 'kanbans',
    label: '看板',
    value: kanbanCount.value,
    unit: '个',
    icon: Grid,
    foot: '我可见的看板',
    to: '/kanban',
  },
  {
    key: 'punch',
    label: '今日打卡',
    value: attendanceStats.value.checkedIn,
    unit: `/ ${attendanceStats.value.totalEmployees || 0} 人`,
    icon: Clock,
    foot: `迟到 ${attendanceStats.value.lateCount} · 缺勤 ${attendanceStats.value.absentCount}`,
    to: '/attendance/records',
  },
  {
    key: 'devices',
    label: '设备在线',
    value: attendanceStats.value.onlineDevices,
    unit: `/ ${attendanceStats.value.totalDevices || 0} 台`,
    icon: Monitor,
    foot: '打卡机状态',
    to: '/attendance/devices',
  },
].filter(item => allowed(item.to)))

/** 快捷入口：右侧栏竖排两列 */
const quickLinks = computed(() => [
  { title: '公司概览', desc: '关键指标与趋势', icon: markRaw(TrendCharts), to: '/overview/company' },
  { title: '考勤看板', desc: '实时打卡与异常', icon: markRaw(Clock), to: '/attendance/dashboard' },
  { title: '团队管理', desc: '团队与成员', icon: markRaw(User), to: '/teams' },
  { title: '看板总览', desc: '项目与流程', icon: markRaw(Grid), to: '/kanban' },
  { title: '日志管理', desc: '日志与进度', icon: markRaw(Document), to: '/worklogs' },
  { title: '评论管理', desc: '评论与敏感词', icon: markRaw(ChatDotRound), to: '/comments' },
].filter(item => allowed(item.to)))

// ---------- 告警 ----------
function computeAlerts() {
  const arr = []
  if (failures.value.length) {
    const labels=kpis.value.filter(k=>failures.value.includes(k.key)).map(k=>k.label)
    arr.push({title:'部分数据加载失败',desc:labels.join('、')+'暂时无法读取。'})
  }
  let overdue = 0
  const now = Date.now()
  const titles = []
  for (const s of allSchedules.value || []) {
    const st = (s.status || '').toLowerCase()
    const et = s.endTime
    if (!et) continue
    const dt = new Date(String(et).includes('T') ? et : String(et).replace(' ', 'T'))
    const ms = dt.getTime()
    if (!isNaN(ms) && ms < now && st !== 'done' && st !== 'canceled') {
      overdue++
      if (titles.length < 3) titles.push(s.title || `日程#${s.scheduleId}`)
    }
  }
  if (overdue > 0) {
    arr.push({
      to: '/schedule',
      title: '日程已逾期',
      desc: `有 ${overdue} 个日程已超过截止时间：${titles.join('，')}${overdue > titles.length ? ' 等' : ''}`,
    })
  }
  if (allowed('/attendance/records') && !failures.value.includes('punch') && attendanceStats.value.absentCount > 0) {
    arr.push({
      to: '/attendance/records',
      title: '核对今日考勤',
      desc: `今日有 ${attendanceStats.value.absentCount} 人显示缺勤，请核对打卡记录。`,
    })
  }
  alerts.value = arr
}

function toArray(x) {
  if (Array.isArray(x)) return x
  if (x && typeof x === 'string') {
    try {
      const j = JSON.parse(x)
      if (Array.isArray(j)) return j
    } catch {
      /* 非数组结构直接忽略 */
    }
  }
  return []
}

// ---------- 加载 ----------
async function load() {
  loading.value = true
  const failed = []
  const jobs = []
  const request = (keys, fetch, apply) => {
    if (!kpis.value.some(k => keys.includes(k.key))) return
    jobs.push(fetch().then(apply).catch(() => { failed.push(...keys) }))
  }

  // 只请求当前角色可以查看的指标，单个请求失败时不将缺失数据展示成 0。
  allSchedules.value = []
  allUsers.value = []
  allWorklogs.value = []
  request(['schedules'], () => scheduleApi.page({page:1,size:50}), page => {
    allSchedules.value = page?.records || []
    scheduleCount.value = Number(page?.total || 0)
  })
  request(['worklogs'], () => worklogApi.page({page:1,size:50}), page => {
    allWorklogs.value = page?.records || []
    worklogCount.value = Number(page?.total || 0)
  })
  request(['kanbans'], () => kanbanApi.my(), items => {
    kanbanCount.value = Array.isArray(items) ? items.length : 0
  })
  request(['users'], () => userApi.page({page:1,size:200}), page => {
    allUsers.value = page?.records || []
    usersTotal.value = Number(page?.total || allUsers.value.length)
  })
  request(['punch','devices'], () => attendanceApi.overview(), ov => {
    for (const key of Object.keys(attendanceStats.value)) attendanceStats.value[key] = Number(ov?.[key] || 0)
  })
  try {
    await Promise.all(jobs)
    failures.value = failed
    updated.value = new Date().toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false})
    buildRecentActivities()
    computeAlerts()
  } finally {
    loading.value = false
  }
}

/** 把日程与日志合成一条按时间倒序的动态流，筛选后取 15 条 */
function buildRecentActivities() {
  const usersArr = toArray(allUsers.value)
  const schedulesArr = toArray(allSchedules.value)
  const worklogsArr = toArray(allWorklogs.value)

  const userById = new Map(usersArr.map((u) => [u.userId, u]))
  const uname = (id) => {
    const u = userById.get(id)
    return u ? u.nickname || u.username || `用户#${id}` : id ? `用户#${id}` : '用户'
  }
  const scheduleById = new Map(schedulesArr.map((s) => [s.scheduleId, s]))
  const stamp = (v) => {
    if (!v) return ''
    const s = typeof v === 'string' ? (v.includes('T') ? v : v.replace(' ', 'T')) : v
    const d = new Date(s)
    if (isNaN(d.getTime())) return ''
    const pad = (n) => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
  }
  const STATUS_TEXT = { todo: '待办', doing: '进行中', done: '已完成', canceled: '已取消' }
  const PRIORITY_TEXT = { low: '低', medium: '中', high: '高' }

  const activities = []

  schedulesArr.slice(-50).forEach((s) => {
    const tags = [
      s.status ? { text: STATUS_TEXT[s.status] || s.status, type: s.status === 'done' ? 'success' : s.status === 'doing' ? 'warning' : 'info' } : null,
      s.priority ? { text: `优先级 ${PRIORITY_TEXT[s.priority] || s.priority}`, type: s.priority === 'high' ? 'danger' : 'info' } : null,
      s.endTime ? { text: `截止 ${stamp(s.endTime).slice(0, 16)}`, type: 'info' } : null,
    ].filter(Boolean)
    activities.push({
      id: `schedule-${s.scheduleId}`,
      title: `${uname(s.creatorId)} 创建了日程`,
      description: `“${s.title}”`,
      timestamp: s.createdAt || s.startTime,
      icon: markRaw(Calendar),
      color: 'var(--tp-accent)',
      tags,
      to: s?.scheduleId ? `/schedule/${s.scheduleId}` : undefined,
    })
  })

  worklogsArr.slice(-50).forEach((w) => {
    const rel = w.relatedScheduleId ? scheduleById.get(w.relatedScheduleId) : null
    const tags = [
      w.logDate ? { text: `日志日期 ${String(w.logDate)}`, type: 'info' } : null,
      rel ? { text: `关联 ${rel.title || '日程#' + rel.scheduleId}`, type: 'primary' } : null,
    ].filter(Boolean)
    const snippet = (w.title && w.title.trim().length > 0 ? w.title : w.content || '').toString().slice(0, 40)
    activities.push({
      id: `worklog-${w.worklogId}`,
      title: `${uname(w.creatorId)} 提交了工作日志`,
      description: snippet || '提交了日志',
      timestamp: w.createdAt || w.logDate,
      icon: markRaw(Document),
      color: 'var(--tp-muted)',
      tags,
      to: w?.worklogId ? `/worklogs/${w.worklogId}` : undefined,
    })
  })

  activities.sort((a, b) => {
    const ta = Date.parse(a.timestamp)
    const tb = Date.parse(b.timestamp)
    if (!isNaN(tb) && !isNaN(ta)) return tb - ta
    return (Number(String(b.id).split('-').pop()) || 0) - (Number(String(a.id).split('-').pop()) || 0)
  })

  recentActivities.value = activities
}

onMounted(() => {
  computeGreeting()
  load()
})
</script>

<style scoped>
.dashboard { display:grid;grid-template-columns:minmax(0,1fr);gap:18px;color:var(--tp-ink);container-type:inline-size }
.hero,.sync,.panel-header,.filters,.kpi-top,.activity-title,.activity-meta,.quick-item,.alert-item,.alert-action,h2 {
  display:flex;align-items:center;gap:8px
}
.hero,.panel-header,.alert-item { justify-content:space-between;flex-wrap:wrap }
.hero { padding:4px 0 0;gap:14px }
h1,h2 { margin:0;color:var(--tp-ink);line-height:1.5;font-weight:650 }
h1 { font-size:24px;overflow-wrap:anywhere }
h2 { font-size:16px;gap:4px }
.sync,.date,.kpi-detail,.kpi-value small,.quick-desc,.alert-desc { color:var(--tp-muted);font-size:13px;font-weight:400 }
.sync { gap:12px }
.date { margin-top:4px }
:where(button:not(.el-button)) { color:inherit;font:inherit;border:0;background:none;cursor:pointer;text-align:left;padding:0;min-width:0 }
button:focus-visible { outline:2px solid var(--tp-accent);outline-offset:-2px }
.kpi-grid { display:grid;grid-template-columns:repeat(auto-fit,minmax(142px,1fr));gap:1px;overflow:hidden;
  border:1px solid var(--tp-line);border-radius:12px;background:var(--tp-line) }
.kpi { padding:16px;background:var(--tp-surface) }
.kpi:hover,.activity:hover,.quick-item:hover,.alert-item:hover { background:var(--tp-tint) }
.kpi-top { font-size:13px;color:var(--tp-muted) }
.kpi-icon,.quick-icon { font-size:17px;color:var(--tp-accent) }
.next { margin-left:auto;font-size:12px;color:var(--tp-muted) }
.kpi-value { margin:9px 0 6px;display:block;font-size:26px;font-weight:650;line-height:1.3;font-variant-numeric:tabular-nums }
.kpi-value small { margin-left:4px }
.kpi-detail { display:block;font-size:12px;line-height:1.5 }
.main-row { row-gap:14px;min-width:0 }
.panel { border-radius:12px }
.panel-header { min-height:28px }
.filters { gap:4px;font-size:13px;color:var(--tp-muted) }
.filters button { border-radius:6px;padding:6px 10px }
.filters button[aria-pressed=true],.filters button:hover { color:var(--tp-accent);background:var(--tp-tint) }
.filters button[aria-pressed=true] { font-weight:600 }
.alerts-panel { margin-bottom:14px }
.alert-item { width:100%;padding:8px;flex-wrap:nowrap;font-size:14px;line-height:1.6;overflow-wrap:anywhere }
.alert-item strong { color:#995411 }
html.dark .alert-item strong { color:#fac27e }
.alert-item+.alert-item { border-top:1px solid var(--tp-line) }
.alert-action { margin-left:auto;flex:none;gap:2px;color:var(--tp-accent);font-size:13px }
.alert-desc,.quick-desc { display:block;margin-top:3px }
.timeline-scroll { max-height:430px;overflow:auto;padding-right:6px;scrollbar-gutter:stable;overscroll-behavior:contain }
.dashboard :deep(.el-timeline) { padding-left:2px;margin:4px 0 }
.dashboard :deep(.el-timeline-item__timestamp) { font-size:12px;color:var(--tp-muted);font-variant-numeric:tabular-nums }
.dashboard :deep(.el-timeline-item) { padding-bottom:16px }
.activity { display:block;padding:8px;border-radius:8px;width:100%;color:var(--tp-ink);overflow-wrap:anywhere }
.activity-title { font-size:14px;font-weight:600 }
.activity-icon { font-size:16px;flex:none }
.activity-desc { display:block;margin-top:5px;font-size:14px;line-height:1.6 }
.activity-meta { margin-top:7px;gap:6px;flex-wrap:wrap }
.activity-meta :deep(.el-tag) { max-width:100% }
.activity-meta :deep(.el-tag__content) { text-overflow:ellipsis;overflow:hidden }
.skeleton-row { display:flex;gap:12px;align-items:flex-start;margin-bottom:12px }
.quick-grid { display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,135px),1fr));gap:8px }
.quick-item { align-items:flex-start;padding:10px 6px;border-radius:8px;font-size:14px;line-height:1.5 }
.quick-icon { flex:none;font-size:19px;margin-top:1px }
.quick-desc { font-size:12px }
@container (max-width:875px) { .kpi-grid { grid-template-columns:repeat(3,minmax(0,1fr)) } }
@container (max-width:525px) {
  .hero { gap:10px }
  h1 { font-size:21px }
  .kpi-grid,.quick-grid { grid-template-columns:repeat(2,minmax(0,1fr)) }
  .kpi { padding:12px }
  .kpi-value { font-size:22px }
  .kpi-top { gap:5px }
  .quick-item { flex-direction:column }
  .sync { width:100%;justify-content:space-between }
  .timeline-scroll { max-height:350px }
}
</style>
