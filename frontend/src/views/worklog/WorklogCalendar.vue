<!-- 按当前 42 个日期格分批加载日志。 -->
<template>
  <el-card shadow="never" class="cal-card">
    <template #header>
      <div class="cal-header">
        <div class="cal-title-wrap">
          <el-button-group>
            <el-button :icon="ArrowLeft" aria-label="上个月" @click="shiftMonth(-1)" />
            <el-button @click="goToday">今天</el-button>
            <el-button :icon="ArrowRight" aria-label="下个月" @click="shiftMonth(1)" />
          </el-button-group>
          <span class="cal-title" aria-live="polite">{{ monthTitle }}</span>
          <el-tag v-if="loading" size="small" type="info">加载中</el-tag>
        </div>
        <div class="cal-legend">
          <span class="legend-item">
            <i class="avatar demo">张</i>提交人姓氏
          </span>
          <span class="legend-tip">点日期查看当日全部日志</span>
          <span class="compact-guide">数字表示日志篇数，点日期查看提交人和正文。</span>

        </div>
      </div>
    </template>
    <el-alert v-if="loadError" title="月历数据加载失败" type="error" :closable="false">
      <el-button link type="primary" @click="load">重新加载</el-button>
    </el-alert>

    <div class="cal-weekdays">
      <div v-for="w in weekdays" :key="w" class="cal-weekday">{{ w }}</div>
    </div>

    <div class="cal-grid">
      <div
        v-for="cell in cells"
        :key="cell.date"
        class="cal-cell"
        :class="{
          'is-other-month': !cell.inMonth,
          'is-today': cell.isToday,
          'is-weekend': cell.weekday >= 5,
          'has-log': cell.total > 0,
        }"
        :title="cell.total ? cell.date + '：' + cell.total + ' 篇日志' : cell.date + '：无日志'"
        role="button" tabindex="0"
        :aria-label="cell.date+'，'+cell.total+' 篇日志'"
        @keydown.enter.prevent="openDay(cell)"
        @keydown.space.prevent="openDay(cell)"
        @click="openDay(cell)"
      >
        <div class="cell-head">
          <span class="cell-date">{{ cell.day }}</span>
          <span v-if="cell.total" class="cell-count">{{ cell.total }}</span>
        </div>

        <div class="cell-body">
          <span
            v-for="author in cell.authors.slice(0, 8)"
            :key="author.userId"
            class="avatar"
            :title="author.name + ' · ' + author.count + ' 篇'"
          >
            {{ author.surname }}
          </span>
          <span v-if="cell.authors.length > 8" class="avatar more">
            +{{ cell.authors.length - 8 }}
          </span>
        </div>
      </div>
    </div>

    <!-- 当日全部日志 -->
    <el-drawer v-model="dayDrawer.visible" :title="dayTitle" size="min(620px, 96vw)" append-to-body>
      <p v-if="loading" role="status">正在加载当天记录…</p>
      <el-alert v-else-if="loadError" title="日历加载失败，请重试。" type="error" :closable="false">
        <el-button link type="primary" @click="load">重新加载</el-button>
      </el-alert>
      <el-empty v-else-if="!dayLogs.length" description="这一天没有人提交日志" :image-size="80" />
      <div v-for="log in dayLogs" :key="log.worklogId" class="log-item">
        <div class="log-top">
          <span class="avatar sm">{{ surnameOf(log.creatorName) }}</span>
          <strong class="log-author">{{ log.creatorName || ('用户 #' + log.creatorId) }}</strong>
          <el-tag v-if="log.teamName" size="small" type="info">{{ log.teamName }}</el-tag>
          <span v-if="log.scheduleTitle" class="log-meta">关联日程：{{ log.scheduleTitle }}</span>
          <span class="log-meta push-right">{{ formatTime(log.createdAt) }}</span>
        </div>
        <div class="log-title">{{ log.title }}</div>
        <div class="log-content">{{ log.content || '（无正文）' }}</div>
        <div class="log-foot">
          <el-button link type="primary" @click="$router.push(`/worklogs/${log.worklogId}`)">查看详情</el-button>
        </div>
      </div>
    </el-drawer>
  </el-card>
</template>

<script setup>
import { collectRecords, calendarRange } from '@/utils/pageRecords'
import { computed, onMounted, reactive, ref } from 'vue'
import { ArrowLeft, ArrowRight } from '@element-plus/icons-vue'
import { worklogApi } from '@/api'

const WEEKDAY_NAMES = ['一', '二', '三', '四', '五', '六', '日']
const weekdays = WEEKDAY_NAMES.map((n) => '周' + n)


const loading = ref(false)
const logs = ref([])
const loadError = ref(false)
let sequence = 0
const cursor = ref(startOfMonth(new Date()))
const dayDrawer = reactive({ visible: false, date: '' })

function startOfMonth(d) {
  return new Date(d.getFullYear(), d.getMonth(), 1)
}
function pad(n) {
  return String(n).padStart(2, '0')
}
function toDateKey(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
function formatTime(value) {
  if (!value) return ''
  return String(value).replace('T', ' ').slice(0, 16)
}

/**
 * 取姓氏：中文取第一个字，英文取首字母并大写。
 * 目的只有一个——圆圈里只放一个字，多了就挤不下。
 *
 * 特例：角色类昵称（如「系统管理员」）不是真实姓名，取首字会得到「系」，
 * 意义不明；这类统一显示「管」，一眼能认出是管理员。
 */
const NICKNAME_ALIAS = {
  系统管理员: '管',
  超级管理员: '管',
}

function surnameOf(name) {
  const n = String(name || '').trim()
  if (!n) return '?'
  if (NICKNAME_ALIAS[n]) return NICKNAME_ALIAS[n]
  if (n.includes('管理员')) return '管'
  const first = Array.from(n)[0]
  return /[a-zA-Z]/.test(first) ? first.toUpperCase() : first
}

const monthTitle = computed(() => `${cursor.value.getFullYear()} 年 ${cursor.value.getMonth() + 1} 月`)

/** 按 logDate 归集，并算出每天有哪些人提交（同一人多篇只出现一个头像） */
const byDay = computed(() => {
  const map = new Map()
  for (const log of logs.value) {
    const key = String(log.logDate || '').slice(0, 10)
    if (!key) continue
    if (!map.has(key)) map.set(key, { logs: [], authors: new Map() })
    const bucket = map.get(key)
    bucket.logs.push(log)
    const uid = log.creatorId ?? log.creatorName ?? 'unknown'
    if (!bucket.authors.has(uid)) {
      bucket.authors.set(uid, {
        userId: uid,
        name: log.creatorName || '未知',
        surname: surnameOf(log.creatorName),
        count: 0,
      })
    }
    bucket.authors.get(uid).count += 1
  }
  // 同一天内按创建时间正序，抽屉里读起来符合时间线
  for (const bucket of map.values()) {
    bucket.logs.sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')))
  }
  return map
})

const cells = computed(() => {
  const year = cursor.value.getFullYear()
  const month = cursor.value.getMonth()
  const first = new Date(year, month, 1)
  const offset = (first.getDay() + 6) % 7 // 周一=0
  const start = new Date(year, month, 1 - offset)
  const todayKey = toDateKey(new Date())
  const result = []
  for (let i = 0; i < 42; i++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i)
    const key = toDateKey(d)
    const bucket = byDay.value.get(key)
    result.push({
      date: key,
      day: d.getDate(),
      inMonth: d.getMonth() === month,
      isToday: key === todayKey,
      weekday: (d.getDay() + 6) % 7,
      authors: bucket ? [...bucket.authors.values()] : [],
      total: bucket ? bucket.logs.length : 0,
      logs: bucket ? bucket.logs : [],
    })
  }
  return result
})

async function load() {
  const request = ++sequence
  loading.value = true
  loadError.value = false
  try {
    const range = calendarRange(cursor.value)
    const rows = await collectRecords(worklogApi.page, range, () => request === sequence)
    if (request === sequence) logs.value = rows
  } catch {
    if (request !== sequence) return
    logs.value = []
    loadError.value = true
  } finally {
    if (request === sequence) loading.value = false
  }
}

function shiftMonth(delta) {
  cursor.value = new Date(cursor.value.getFullYear(), cursor.value.getMonth() + delta, 1)
  load()
}

function goToday() {
  cursor.value = startOfMonth(new Date())
  load()
}

const dayBucket = computed(() => byDay.value.get(dayDrawer.date))
const dayLogs = computed(() => loading.value || loadError.value ? [] : (dayBucket.value?.logs || []))
const dayTitle = computed(() => dayDrawer.date + ' 的日志' +
  (loading.value || loadError.value ? '' :
    '（' + dayLogs.value.length + ' 篇 / ' + (dayBucket.value?.authors.size || 0) + ' 人）'))

function openDay(cell) {
  dayDrawer.date = cell.date
  dayDrawer.visible = true
}

onMounted(load)
</script>

<style scoped>
.cal-card {
  container-type: inline-size;
  min-width: 0;
  border-radius: 10px;
  border: 1px solid var(--tp-border);
}
.cal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
.cal-title-wrap {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
}
.cal-title {
  font-size: 16px;
  font-weight: 650;
  color: var(--tp-text);
}
.cal-legend {
  display: flex;
  align-items: center;
  gap: 12px;
  font-size: 12px;
  color: var(--tp-text-muted);
  flex-wrap: wrap;
}
.legend-item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.legend-tip {
  color: var(--tp-text-faint);
}

.cal-weekdays {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  border: 1px solid var(--tp-border);
  border-bottom: none;
  background: var(--tp-bg-card-head);
}
.cal-weekday {
  padding: 8px 0;
  text-align: center;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--tp-muted);
}

.cal-grid {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  border-left: 1px solid var(--tp-border);
  border-top: 1px solid var(--tp-border);
}
.cal-cell {
  min-width: 0;
  min-height: 96px;
  padding: 6px;
  border-right: 1px solid var(--tp-border);
  border-bottom: 1px solid var(--tp-border);
  background: var(--tp-bg-card);
  display: flex;
  flex-direction: column;
  gap: 6px;
  cursor: pointer;
  transition: background-color 0.15s ease;
}
.cal-cell:hover {
  background: var(--tp-bg-subtle);
}
.cal-cell.is-weekend {
  background: var(--tp-bg-subtle);
}
.cal-cell.is-other-month {
  background: var(--tp-canvas);
  opacity: 0.55;
}
.cal-cell.is-today {
  background: var(--tp-tint);
  box-shadow: inset 0 0 0 2px var(--tp-accent);
}

.cell-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.cell-date {
  font-size: 13px;
  font-weight: 600;
  color: var(--tp-ink);
}
.is-today .cell-date {
  color: var(--tp-accent);
}
.cell-count {
  font-size: 11px;
  color: var(--tp-text-faint);
  font-variant-numeric: tabular-nums;
}

.cell-body {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

/* 姓氏头像只在宽屏月历及日志抽屉中显示 */
.avatar {
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background: var(--tp-action);
  color: #fff;
  font-size: 12px;
  line-height: 24px;
  text-align: center;
  display: inline-block;
  user-select: none;
}
.avatar.sm {
  width: 22px;
  height: 22px;
  line-height: 22px;
  font-size: 11.5px;
  margin-right: 6px;
}
.avatar.demo {
  width: 18px;
  height: 18px;
  line-height: 18px;
  font-size: 10.5px;
}
.avatar.more {
  background: var(--tp-tint);
  color: var(--tp-accent);
  font-size: 11px;
}

/* 抽屉里的日志条目 */
.log-item {
  overflow-wrap: anywhere;
  padding: 12px 14px;
  border-radius: 9px;
  border: 1px solid var(--tp-border);
  background: var(--tp-bg-card);
  margin-bottom: 12px;
}
.log-top {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.log-author {
  font-size: 14px;
  color: var(--tp-text);
}
.log-meta {
  font-size: 12px;
  color: var(--tp-text-muted);
}
.push-right {
  margin-left: auto;
}
.log-title {
  margin-top: 8px;
  font-size: 14px;
  font-weight: 600;
  color: var(--tp-text);
}
.log-content {
  margin-top: 6px;
  font-size: 13px;
  line-height: 1.7;
  color: var(--tp-ink);
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 220px;
  overflow-y: auto;
}
.log-foot {
  margin-top: 6px;
  text-align: right;
}
.cal-cell:focus-visible{outline-offset:-2px}
.compact-guide{display:none}
@container (max-width: 840px){
  .cal-title-wrap{justify-content:space-between;gap:8px;width:100%}
  .cal-title{font-size:15px}
  .cal-title-wrap .el-button{padding-inline:10px}
  .legend-item,.legend-tip,.cell-body{display:none}
  .compact-guide{display:block;line-height:1.5}
  .cal-cell{min-height:61px;padding:8px 0;box-sizing:border-box}
  .cell-head{flex-direction:column;gap:5px}
  .cell-count{min-width:22px;text-align:center;box-sizing:border-box;padding:1px 3px;
    border-radius:6px;font-size:12px;line-height:18px;background:var(--tp-action);color:white}
  .cal-cell:hover,.cal-cell:focus-visible{background:var(--tp-tint)}
}
@container (max-width: 360px){
  .cal-title-wrap .el-button{padding-inline:8px}
  .cal-title{font-size:14px}
}
</style>
