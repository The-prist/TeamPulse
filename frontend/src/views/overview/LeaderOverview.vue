<!--
  我的概览（用户工作台）。

  数据全部来自 /dashboard/me，个人口径：
    · 我负责的团队数  = team_member 中 team_role=leader 的条数
    · 我参与的团队数  = team_member 中 status=active 的条数
    · 我的日程/日志   = creator_id = 当前登录人
  身份一律取自 JWT，接口不接受 userId 参数，避免越权查看他人概览。
-->
<template>
  <div class="overview-page">
    <div class="page-header">
      <h1 class="page-title">我的概览</h1>
      <el-select v-model="days" aria-label="日志趋势时段" style="width: 110px" :disabled="loading" @change="load">
        <el-option :value="7" label="近 7 天" />
        <el-option :value="14" label="近 14 天" />
        <el-option :value="30" label="近 30 天" />
      </el-select>
    </div>

    <el-alert v-if="loadError" type="error" :closable="false" show-icon title="部分数据暂时无法读取">
      <el-button type="primary" link :loading="loading" @click="load">重新加载</el-button>
    </el-alert>
    <!-- 关键指标 -->
    <el-row :gutter="14" class="kpi-row">
      <el-col :xs="12" :sm="6">
        <el-card shadow="never" class="kpi-card accent-blue">
          <div class="kpi-title">我负责的团队</div>
          <div class="kpi-num">{{ stats.ledTeamCount }}</div>
          <div class="kpi-unit">个</div>
        </el-card>
      </el-col>
      <el-col :xs="12" :sm="6">
        <el-card shadow="never" class="kpi-card">
          <div class="kpi-title">我参与的团队</div>
          <div class="kpi-num">{{ stats.myTeamCount }}</div>
          <div class="kpi-unit">个</div>
        </el-card>
      </el-col>
      <el-col :xs="12" :sm="6">
        <el-card shadow="never" class="kpi-card accent-green">
          <div class="kpi-title">我的日程</div>
          <div class="kpi-num">{{ stats.totalSchedules }}</div>
          <div class="kpi-unit">条</div>
        </el-card>
      </el-col>
      <el-col :xs="12" :sm="6">
        <el-card shadow="never" class="kpi-card accent-orange">
          <div class="kpi-title">我的日志</div>
          <div class="kpi-num">{{ stats.totalWorklogs }}</div>
          <div class="kpi-unit">篇</div>
        </el-card>
      </el-col>
    </el-row>

    <el-row :gutter="14">
      <!-- 日志趋势 -->
      <el-col :xs="24" :md="12">
        <el-card shadow="never" class="panel">
          <template #header><span class="panel-title">近 {{ days }} 天日志趋势<HelpTip label="日志趋势" text="指向或点选任意一列，可查看当天新增的日志数。时间选择只影响趋势图。"/></span></template>
          <div v-if="trend.length" class="trend">
            <div class="bars" :class="{dense:trend.length>7}">
              <button v-for="(p,i) in trend" :key="p.date" type="button" class="bar"
                :aria-label="p.date+'，新增日志 '+p.worklogs+' 篇'"
                :aria-pressed="dayIndex===i" @focus="dayIndex=i" @mouseenter="dayIndex=i" @click="dayIndex=i">
                <span class="bar-value">{{ p.worklogs }}</span>
                <span class="bar-col" :style="{height: p.worklogs ? Math.max(3,p.worklogs*scale)+'px' : '0px'}"></span>
                <span class="bar-label">{{ String(p.date || '').slice(5) }}</span>
              </button>
            </div>
            <div class="date-axis" v-if="trend.length>7">
              <span>{{ trend[0]?.date }}</span><span>{{ trend[trend.length-1]?.date }}</span>
            </div>
            <div class="reading" aria-live="polite">
              {{ trend[dayIndex]?.date }} 新增日志 {{ trend[dayIndex]?.worklogs }} 篇
            </div>
          </div>
          <el-empty v-else description="暂无日志趋势" :image-size="60" />
        </el-card>
      </el-col>

      <!-- 日程状态分布 -->
      <el-col :xs="24" :md="12">
        <el-card shadow="never" class="panel">
          <template #header><span class="panel-title">我的日程状态分布</span></template>
          <div class="status-grid">
            <div class="status-item">
              <div class="status-num">{{ scheduleStatus.todo }}</div>
              <div class="status-label">待办</div>
            </div>
            <div class="status-item warn">
              <div class="status-num">{{ scheduleStatus.doing }}</div>
              <div class="status-label">进行中</div>
            </div>
            <div class="status-item ok">
              <div class="status-num">{{ scheduleStatus.done }}</div>
              <div class="status-label">已完成</div>
            </div>
            <div class="status-item muted">
              <div class="status-num">{{ scheduleStatus.canceled }}</div>
              <div class="status-label">已取消</div>
            </div>
          </div>
        </el-card>
      </el-col>
    </el-row>

    <!-- 我负责的团队 -->
    <el-card shadow="never" class="panel">
      <template #header>
        <div class="panel-header">
          <span class="panel-title">我负责的团队（{{ ledTeams.length }}）</span>
          <el-button link @click="$router.push('/u/teams')">查看全部团队</el-button>
        </div>
      </template>
      <el-table :data="ledTeams" size="small" empty-text="我目前不是任何团队的负责人">
        <el-table-column prop="teamId" label="#" width="70" />
        <el-table-column prop="teamName" label="团队名称" min-width="160" />
        <el-table-column prop="description" label="描述" min-width="200" show-overflow-tooltip />
        <el-table-column prop="memberCount" label="成员数" width="90" />
        <el-table-column prop="leaderName" label="负责人" width="120" />
        <el-table-column label="创建时间" width="170">
          <template #default="{ row }">{{ formatTime(row.createdAt) }}</template>
        </el-table-column>
      </el-table>
    </el-card>

    <el-row :gutter="14">
      <!-- 最近工作日志 -->
      <el-col :xs="24" :md="12">
        <el-card shadow="never" class="panel">
          <template #header><span class="panel-title">最近工作日志</span></template>
          <el-table :data="recentWorklogs" size="small" empty-text="还没有写过工作日志">
            <el-table-column prop="title" label="标题" min-width="160" show-overflow-tooltip />
            <el-table-column prop="logDate" label="日志日期" width="110" />
            <el-table-column label="创建时间" width="160">
              <template #default="{ row }">{{ formatTime(row.createdAt) }}</template>
            </el-table-column>
          </el-table>
        </el-card>
      </el-col>

      <!-- 即将开始的日程 -->
      <el-col :xs="24" :md="12">
        <el-card shadow="never" class="panel">
          <template #header><span class="panel-title">即将开始的日程</span></template>
          <el-table :data="upcomingSchedules" size="small" empty-text="近期没有待开始的日程">
            <el-table-column prop="title" label="标题" min-width="160" show-overflow-tooltip />
            <el-table-column label="状态" width="90">
              <template #default="{ row }">
                <el-tag size="small" :type="statusType(row.status)">{{ statusText(row.status) }}</el-tag>
              </template>
            </el-table-column>
            <el-table-column label="优先级" width="90">
              <template #default="{ row }">{{ priorityText(row.priority) }}</template>
            </el-table-column>
            <el-table-column label="开始时间" width="160">
              <template #default="{ row }">{{ formatTime(row.startTime) }}</template>
            </el-table-column>
          </el-table>
        </el-card>
      </el-col>
    </el-row>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { dashboardApi, teamApi } from '@/api'

const loading = ref(false)
// 加载失败与「没有数据」是两件事，用独立标志驱动告警与重试
const loadError = ref(false)
const days = ref(7)

const stats = reactive({
  ledTeamCount: 0,
  myTeamCount: 0,
  totalSchedules: 0,
  totalWorklogs: 0,
})
const scheduleStatus = reactive({ todo: 0, doing: 0, done: 0, canceled: 0 })
const trend = ref([])
const dayIndex = ref(0)
const teams = ref([])
const recentWorklogs = ref([])
const upcomingSchedules = ref([])

/** 我负责的团队：优先用 myRole 过滤；接口没给 myRole 时退化为「我参与的团队」 */
const ledTeams = computed(() => {
  const list = teams.value || []
  const hasRole = list.some((t) => t && t.myRole)
  return hasRole ? list.filter((t) => t.myRole === 'leader') : list
})

// 柱状图高度基准：最高柱 90px
const maxVal = computed(() => Math.max(1, ...trend.value.map((t) => Number(t.worklogs || 0))))
const scale = computed(() => 90 / maxVal.value)

function formatTime(value) {
  if (!value) return '-'
  return String(value).replace('T', ' ').slice(0, 16)
}

function statusText(status) {
  return { todo: '待办', doing: '进行中', done: '已完成', canceled: '已取消' }[status] || status || '-'
}

function statusType(status) {
  return { todo: 'info', doing: 'warning', done: 'success', canceled: 'danger' }[status] || 'info'
}

function priorityText(priority) {
  return { low: '低', medium: '中', high: '高' }[priority] || priority || '-'
}

async function load() {
  loading.value = true
  loadError.value = false
  try {
    const data = await dashboardApi.me({ days: days.value })

    stats.ledTeamCount = Number(data?.ledTeamCount || 0)
    stats.myTeamCount = Number(data?.myTeamCount || 0)
    stats.totalSchedules = Number(data?.totalSchedules || 0)
    stats.totalWorklogs = Number(data?.totalWorklogs || 0)

    scheduleStatus.todo = Number(data?.todoCount || 0)
    scheduleStatus.doing = Number(data?.doingCount || 0)
    scheduleStatus.done = Number(data?.doneCount || 0)
    scheduleStatus.canceled = Number(data?.canceledCount || 0)

    trend.value = (data?.recentDays || []).map((p) => ({
      date: p.date,
      worklogs: Number(p.worklogCreated || 0),
    }))
    dayIndex.value = Math.max(0,trend.value.length-1)
    recentWorklogs.value = data?.recentWorklogs || []
    upcomingSchedules.value = data?.upcomingSchedules || []

    // 团队列表走 /team/my（不分页数组），用于「我负责的团队」表格
    try {
      teams.value = (await teamApi.my()) || []
    } catch {
      loadError.value = true
      teams.value = []
    }
  } catch {
    loadError.value=true
  } finally {
    loading.value = false
  }
}

onMounted(load)
</script>

<style scoped>
.overview-page {display:grid;grid-template-columns:minmax(0,1fr);gap:16px;min-width:0;color:var(--tp-ink)}
.page-header,.panel-header{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px}
.page-title{margin:0;font-size:24px;line-height:1.5;font-weight:650}
.overview-page :deep(.el-row){row-gap:14px}
.overview-page :deep(.el-col){min-width:0}
.kpi-card :deep(.el-card__body){display:grid;grid-template-columns:auto 1fr;gap:6px;align-items:baseline}
.kpi-title{grid-column:1/-1;font-size:13px;color:var(--tp-muted)}
.kpi-num{font-weight:650;font-size:26px;line-height:1.3;font-variant-numeric:tabular-nums;color:var(--tp-ink)}
.kpi-unit{font-size:12px;color:var(--tp-muted)}
.panel-title{display:inline-flex;gap:4px;align-items:center;font-size:16px;font-weight:600;color:var(--tp-ink)}
.trend { min-width:0; font-variant-numeric:tabular-nums }
.bars { display:flex;align-items:flex-end;min-height:138px;gap:0 }
.bar {
  display:flex;flex-direction:column;align-items:center;justify-content:flex-end;gap:5px;
  flex:1;min-width:0;height:138px;cursor:pointer;font:inherit;color:var(--tp-muted);
  background:none;border:0;border-radius:5px;padding:0
}
.bar[aria-pressed=true],.bar:focus-visible { background:var(--tp-tint);color:var(--tp-ink) }
.bar-value,.bar-label { font-size:11px;line-height:15px;white-space:nowrap }
.bar-col { width:60%;max-width:26px;background:var(--tp-accent);border-radius:4px 4px 0 0 }
.dense { border-bottom:1px solid var(--tp-line) }
.dense .bar-label,.dense .bar-value { display:none }
.dense .bar { border-bottom:2px solid var(--tp-line) }
.dense .bar[aria-pressed=true] { border-color:var(--tp-accent) }
.date-axis { display:flex;justify-content:space-between;margin-top:5px;font-size:12px;color:var(--tp-muted) }
.reading { margin-top:10px;font-size:13px;line-height:1.5;color:var(--tp-ink);text-align:center }

.status-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.status-item{background:var(--tp-bg-subtle);border-radius:8px;padding:9px 12px;text-align:center}
.status-num{font-size:22px;font-weight:650;color:var(--tp-ink)}
.status-label{margin-top:4px;font-size:13px;color:var(--tp-muted)}
.warn .status-num{color:var(--tp-amber)}
.ok .status-num{color:var(--tp-accent)}
.muted .status-num{color:var(--tp-muted)}
@media(max-width:540px){.page-title{font-size:21px}.panel-title{font-size:15px}.kpi-num{font-size:23px}}
</style>
