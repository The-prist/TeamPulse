<template>
  <div class="u-schedules">
    <!-- Header Section -->
    <div class="schedules-header">
      <div class="header-content">
        <div class="header-info">
          <h1 class="page-title">
            <el-icon class="title-icon"><Calendar /></el-icon>
            我的日程
          </h1>
          <p class="page-subtitle">点击日程查看详情和关联资料。</p>
        </div>
        <div class="header-stats">
          <div class="stat-item">
            <div class="stat-number">{{ total }}</div>
            <div class="stat-label">当前结果</div>
          </div>
          <div class="stat-item">
            <div class="stat-number">{{ pendingCount }}</div>
            <div class="stat-label">{{ total > pageSize ? '本页待完成' : '待完成' }}</div>
          </div>
        </div>
      </div>
    </div>

    <!-- Search Section -->
    <el-card class="search-card" shadow="never">
      <div class="search-content">
        <div class="search-filters">
          <el-input
            v-model="q.keyword"
            placeholder="搜索标题或地点" aria-label="搜索日程"
            clearable
            class="search-input"
            @keyup.enter="onSearch"
          >
            <template #prefix>
              <el-icon><Search /></el-icon>
            </template>
          </el-input>
          <el-date-picker
            v-model="q.date"
            type="date"
            placeholder="开始日期"
            class="date-picker" value-format="YYYY-MM-DD" aria-label="开始日期"
            @change="onSearch"
          />
          <el-select v-model="q.status" placeholder="状态" clearable class="status-select" @change="onSearch">
            <el-option label="全部" value="" />
            <el-option label="待办" value="todo" />
            <el-option label="进行中" value="doing" />
            <el-option label="已完成" value="done" />
            <el-option label="已取消" value="canceled" />
          </el-select>
        </div>
        <div class="action-buttons">
          <el-button @click="onSearch" :loading="loading" class="search-btn">
            <el-icon><Search /></el-icon>
            搜索
          </el-button>
          <el-button @click="resetSearch">重置</el-button>
          <el-button type="primary" @click="showCreateDialog = true" class="create-btn">
            <el-icon><Plus /></el-icon>
            创建日程
          </el-button>
        </div>
      </div>
    </el-card>

    <!-- Schedules List -->
    <el-card class="schedules-card" shadow="never">
      <div v-if="loading" class="loading-state">
        <el-skeleton v-for="i in 5" :key="i" animated>
          <template #template>
            <div class="schedule-skeleton">
              <el-skeleton-item variant="h3" style="width: 40%;" />
              <el-skeleton-item variant="text" style="width: 60%;" />
              <el-skeleton-item variant="text" style="width: 30%;" />
            </div>
          </template>
        </el-skeleton>
      </div>

      <el-alert v-else-if="loadError" type="error" title="日程加载失败" :closable="false">
        <el-button link type="primary" @click="load">重新加载</el-button>
      </el-alert>
      <div v-else-if="list.length === 0" class="empty-state">
        <div class="empty-icon">
          <el-icon><Calendar /></el-icon>
        </div>
        <h3 class="empty-title">{{ filtered?'没有匹配的日程':'暂无日程' }}</h3>
        <p>{{ filtered?'可以换个日期，或清除筛选后查看全部日程。':'点击“创建日程”，安排第一项工作。' }}</p>
        <el-button v-if="filtered" @click="resetSearch">清除筛选</el-button>
      </div>

      <div v-else class="schedules-list">
        <div
          v-for="schedule in list"
          :key="schedule.scheduleId"
          class="schedule-item" role="link" tabindex="0"
          @keydown.enter="$router.push('/u/schedules/'+schedule.scheduleId)"
          @click="$router.push(`/u/schedules/${schedule.scheduleId}`)"
        >
          <div class="schedule-status">
            <div :class="['status-dot', getStatusClass(schedule.status)]"></div>
          </div>
          <div class="schedule-content">
            <h3 class="schedule-title">{{ schedule.title }}</h3>
            <div class="schedule-meta">
              <span class="meta-item">
                <el-icon><Clock /></el-icon>
                截止 {{ formatDate(schedule.endTime) }}
              </span>
              <span :class="['status-tag', getStatusClass(schedule.status)]">
                {{ getStatusText(schedule.status) }}
              </span>
            </div>
          </div>
          <div class="schedule-action">
            <el-icon class="action-icon"><ArrowRight /></el-icon>
          </div>
        </div>
      </div>
      <el-pagination v-if="total > pageSize && !loadError" v-model:current-page="pageNumber" small
        :page-size="pageSize" :total="total" :pager-count="5" layout="prev, pager, next" @current-change="load" />
    </el-card>

    <!-- 创建日程对话框 -->
    <el-dialog v-model="showCreateDialog" @closed="resetForm" title="创建日程" width="500px">
      <el-form :model="createForm" label-position="top">
        <el-form-item label="标题" required>
          <el-input v-model="createForm.title" placeholder="请输入日程标题" />
        </el-form-item>
        <el-form-item label="内容">
          <el-input v-model="createForm.content" type="textarea" placeholder="请输入日程内容" />
        </el-form-item>
        <el-form-item label="开始时间" required>
          <el-date-picker
            v-model="createForm.startTime"
            type="datetime"
            placeholder="选择开始时间"
            style="width: 100%"
          />
        </el-form-item>
        <el-form-item label="结束时间" required>
          <el-date-picker
            v-model="createForm.endTime"
            type="datetime"
            placeholder="选择结束时间"
            style="width: 100%"
          />
        </el-form-item>
        <el-form-item label="地点">
          <el-input v-model="createForm.location" placeholder="请输入地点" />
        </el-form-item>
        <el-form-item label="优先级">
          <el-select v-model="createForm.priority" placeholder="选择优先级" style="width: 100%">
            <el-option label="低" value="low" />
            <el-option label="中" value="medium" />
            <el-option label="高" value="high" />
          </el-select>
        </el-form-item>
      </el-form>
      <template #footer>
        <span class="dialog-footer">
          <el-button @click="showCreateDialog = false">取消</el-button>
          <el-button type="primary" @click="createSchedule" :loading="createLoading">创建</el-button>
        </span>
      </template>
    </el-dialog>
  </div>
</template>
<script setup>
import { useListHistory } from '@/utils/listHistory'
import { reactive, ref, onMounted, onBeforeUnmount, computed } from 'vue'
import { scheduleApi } from '@/api'
import { useAuthStore } from '@/stores/auth'
import { ElMessage } from 'element-plus'
import { Calendar, Search, Clock, ArrowRight, Plus } from '@element-plus/icons-vue'

const auth = useAuthStore()
const list = ref([])
const loading = ref(false)
const q = reactive({ keyword: '', date: null, status: '' })
const loadError = ref(false)
const total = ref(0)
const pageSize = 30
const pageNumber = ref(1)
useListHistory({ q, pageNumber })
const filtered = computed(() => Boolean(q.keyword || q.date || q.status))
function resetSearch() {
  Object.assign(q, { keyword: '', date: null, status: '' })
  onSearch()
}

// 创建日程相关
const showCreateDialog = ref(false)
const createLoading = ref(false)
const initialForm = {
  title: '',
  content: '',
  startTime: null,
  endTime: null,
  location: '',
  priority: 'medium'
}
const createForm = reactive({ ...initialForm })
function resetForm() { Object.assign(createForm, initialForm) }

// 计算待完成数量（todo / doing）
const pendingCount = computed(() => {
  return list.value.filter(item =>
    item.status === 'todo' || item.status === 'doing'
  ).length
})

// 获取状态样式类（状态枚举：todo / doing / done / canceled）
function getStatusClass(status) {
  const statusMap = {
    'todo': 'status-pending',
    'doing': 'status-progress',
    'done': 'status-completed',
    'canceled': 'status-overdue'
  }
  return statusMap[status] || 'status-pending'
}

// 获取状态文本
function getStatusText(status) {
  const statusMap = {
    'todo': '待办',
    'doing': '进行中',
    'done': '已完成',
    'canceled': '已取消'
  }
  return statusMap[status] || '待办'
}

// 格式化日期
function formatDate(dateStr) {
  if (!dateStr) return '未设置'
  const date = new Date(dateStr)
  return date.toLocaleDateString('zh-CN')
}

let sequence = 0
async function load() {
  const request = ++sequence
  loadError.value = false
  loading.value = true
  try {
    const uid = auth.user?.userId
    // /schedule 返回分页对象 { records, total, page, size }；本页一次性取足够展示的条数
    const params = { page: pageNumber.value, size: pageSize }
    if (uid) params.creatorId = uid
    if (q.keyword) params.keyword = q.keyword
    if (q.status) params.status = q.status
    if (q.date) params.from = params.to = q.date
    const page = await scheduleApi.page(params)
    if (request !== sequence) return
    list.value = page?.records || []
    total.value = Number(page?.total || 0)
    if (!list.value.length && pageNumber.value > 1) {
      pageNumber.value = Math.max(1, Math.ceil(total.value / pageSize))
      return load()
    }
  } catch {
    if (request === sequence) loadError.value = true
  } finally {
    if (request === sequence) loading.value = false
  }
}

function onSearch() {
  pageNumber.value = 1
  load()
}

// 创建日程
async function createSchedule() {
  if (createLoading.value) return
  if (!createForm.title.trim()) {
    ElMessage.warning('请输入日程标题')
    return
  }
  if (!createForm.startTime) {
    ElMessage.warning('请选择开始时间')
    return
  }
  if (!createForm.endTime) {
    ElMessage.warning('请选择结束时间')
    return
  }
  if (new Date(createForm.endTime) <= new Date(createForm.startTime)) {
    ElMessage.warning('结束时间必须晚于开始时间')
    return
  }

  createLoading.value = true
  try {
    // 后端 LocalDateTime 按 ISO-8601 解析（如 2024-05-01T09:00:00）
    const toIsoLocal = (date) => {
      const d = new Date(date)
      const pad = (n) => String(n).padStart(2, '0')
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:00`
    }

    const scheduleData = {
      title: createForm.title.trim(),
      content: createForm.content,
      startTime: toIsoLocal(createForm.startTime),
      endTime: toIsoLocal(createForm.endTime),
      location: createForm.location,
      priority: createForm.priority
    }

    // POST /schedule，创建人由后端从 JWT 取
    await scheduleApi.create(scheduleData)
    ElMessage.success('日程创建成功')

    showCreateDialog.value = false
    load() // 重新加载列表
  } catch (e) {
    // 失败时保留当前填写的日程。
  } finally {
    createLoading.value = false
  }
}

onMounted(load)
function assistantSaved({detail}) {
  if (detail.path !== '/u/schedules') return
  load()
}
onMounted(() => window.addEventListener('tp:assistant-saved', assistantSaved))
onBeforeUnmount(() => window.removeEventListener('tp:assistant-saved', assistantSaved))
</script>

<style scoped>
.u-schedules{max-width:1200px;min-width:0;margin:0 auto}
.page-title{margin:0;color:var(--tp-ink);font-size:25px;line-height:1.35;display:flex;align-items:center;gap:10px}
.page-title .el-icon{color:var(--tp-accent)}
.page-subtitle{margin:6px 0 0;color:var(--tp-muted);font-size:14px;line-height:1.55}
.header-content,.header-stats,.stat-item,.search-content,.search-filters,.action-buttons,.search-actions{
  display:flex;align-items:center;gap:10px;flex-wrap:wrap;min-width:0
}
.header-content{justify-content:space-between;margin-bottom:18px}
.header-stats{gap:20px}
.stat-item{gap:7px;flex-direction:row-reverse}
.stat-number{color:var(--tp-accent);font-size:21px;font-variant-numeric:tabular-nums;font-weight:650}
.stat-label{font-size:13px;color:var(--tp-muted)}
.search-card{margin-bottom:16px}
.search-filters{flex:1 1 400px}
.search-input{flex:1 1 150px;min-width:120px}
.search-filters :deep(.el-date-editor.el-input){flex:1 1 155px;width:auto;min-width:0;max-width:210px}
.search-content :deep(.el-button+.el-button){margin-left:0}
.search-content :deep(.el-button){gap:5px}
.empty-state{text-align:center;color:var(--tp-muted);padding:54px 10px}
.empty-state h3{font-size:17px;color:var(--tp-ink);margin:8px 0}
.empty-icon{color:var(--tp-accent);font-size:36px}
.empty-state p{line-height:1.65;margin:0 0 12px}
.meta-item{display:flex;align-items:center;gap:4px;font-size:13px;color:var(--tp-muted)}
@media(max-width:860px){
 .search-filters{flex-basis:100%;width:100%}
 .search-filters :deep(.el-date-editor.el-input){max-width:none}
}
@media(max-width:570px){
 .header-content{flex-direction:column;align-items:flex-start;gap:6px;margin-bottom:12px}
 .page-title{font-size:21px}
 .stat-number{font-size:18px}
 .search-filters{gap:8px}
 .search-input{flex-basis:100%}
 .action-buttons,.search-actions{width:100%;gap:8px}
 .search-content :deep(.el-button){padding:8px;flex:1 1 auto}
 .search-content :deep(.el-button span){gap:4px}
}
@media(max-width:360px){
 .search-content :deep(.el-button){font-size:13px;padding-inline:6px}
 .search-content :deep(.el-button .el-icon){display:none}
}
.status-select{flex:1 1 96px;max-width:140px}
.schedule-skeleton{padding:16px 0;display:grid;gap:8px;border-bottom:1px solid var(--tp-line)}
.schedule-item{display:flex;align-items:center;gap:14px;padding:15px 10px;cursor:pointer}
.schedule-item+.schedule-item{border-top:1px solid var(--tp-line)}
.schedule-item:hover,.schedule-item:focus-visible{background:var(--tp-bg-subtle)}
.schedule-content{flex:1;min-width:0}
.schedule-title{font-size:16px;line-height:1.55;color:var(--tp-ink);margin:0 0 5px;overflow-wrap:anywhere}
.schedule-meta{display:flex;align-items:center;flex-wrap:wrap;gap:6px 12px}
.status-tag{padding:3px 8px;font-size:12px;border-radius:5px;font-weight:550;background:color-mix(in srgb,currentColor 10%,var(--tp-surface))}
.status-dot{display:block;width:9px;height:9px;border-radius:50%;background:currentColor}
.status-pending{color:#925518}
.status-progress{color:#35699d}
.status-completed{color:var(--tp-accent)}
.status-overdue,.action-icon{color:var(--tp-muted)}
html.dark .status-pending{color:#f3c177}
html.dark .status-progress{color:#89c6f4}
.schedule-item:hover .action-icon{color:var(--tp-accent)}
@media(max-width:570px){
 .schedule-item{padding:12px 0;gap:9px}
 .schedule-title{font-size:15px}
 .status-select{min-width:0;flex:1 1 78px}
 .search-filters :deep(.el-date-editor.el-input){flex:1 1 118px}
}
</style>
