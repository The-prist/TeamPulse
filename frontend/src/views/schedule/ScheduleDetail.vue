<template>
  <div class="schedule-detail-page">
    <el-card class="detail-card" shadow="never">
      <template #header>
        <div class="header">
          <div class="header-left">
            <el-button type="text" @click="goBack" class="back-btn">
              <el-icon><ArrowLeft /></el-icon> 返回
            </el-button>
            <span class="header-title">日程详情</span>
          </div>
        </div>
      </template>
      <div v-if="loading">加载中...</div>
      <el-alert v-else-if="error" type="error" :closable="false" :title="error">
        <el-button link type="primary" @click="loadScheduleDetail">重新加载</el-button>
      </el-alert>
      <div v-else>
        <el-descriptions :column="narrow?1:2" border>
          <el-descriptions-item label="标题">{{ d.title }}</el-descriptions-item>
          <el-descriptions-item label="状态">{{ scheduleStatusText(d.status) }}</el-descriptions-item>
          <el-descriptions-item label="优先级">{{ priorityText(d.priority) }}</el-descriptions-item>
          <el-descriptions-item label="开始时间">{{ format(d.startTime) }}</el-descriptions-item>
          <el-descriptions-item label="结束时间">{{ format(d.endTime) }}</el-descriptions-item>
          <el-descriptions-item label="地点">{{ d.location }}</el-descriptions-item>
          <el-descriptions-item label="团队">{{ d.teamId ?? '个人' }}</el-descriptions-item>
          <el-descriptions-item label="创建人">{{ creatorName || d.creatorId }}</el-descriptions-item>
          <el-descriptions-item label="日程内容" :span="2"><div style="white-space:pre-wrap">{{ d.content || '未填写' }}</div></el-descriptions-item>
        </el-descriptions>
        <div v-if="canChangeStatus || canDelete" class="actions">
          <span v-if="canChangeStatus" class="actions-label">状态：</span>
          <div v-if="canChangeStatus" class="status-buttons">
            <el-button size="small" plain :loading="updatingStatus" @click="setStatus('todo')" :type="d.status==='todo' ? 'primary' : 'info'">待办</el-button>
            <el-button size="small" plain :loading="updatingStatus" @click="setStatus('doing')" :type="d.status==='doing' ? 'primary' : 'info'">进行中</el-button>
            <el-button size="small" plain :loading="updatingStatus" @click="setStatus('done')" :type="d.status==='done' ? 'success' : 'info'">已完成</el-button>
            <el-button size="small" plain :loading="updatingStatus" @click="setStatus('canceled')" :type="d.status==='canceled' ? 'warning' : 'info'">作废</el-button>
          </div>
          <el-popconfirm v-if="canDelete" title="确认删除该日程吗？" @confirm="deleteSchedule">
            <template #reference>
              <el-button size="small" type="danger" plain :loading="deleting" :disabled="updatingStatus">删除</el-button>
            </template>
          </el-popconfirm>
        </div>
      </div>
    </el-card>
    <!-- 日程相关评论 -->
    <el-card v-if="d.scheduleId && !error" class="comments-card" shadow="never">
      <template #header>
        <span>相关评论</span>
      </template>
      <CommentsPanel :read-only="auth.role === 'auditor'" mode="schedule" :related-id="route.params.id" />
    </el-card>
  </div>
</template>

<script setup>
import { detailError, scheduleBoardOrigin, useBackToList } from '@/utils/listHistory'
import { useAuthStore } from '@/stores/auth'
const auth = useAuthStore()
import { computed, reactive, ref, onMounted, onBeforeUnmount } from 'vue'
import { useRoute } from 'vue-router'
import { scheduleApi } from '@/api'
import { scheduleStatusText, priorityText } from '@/utils/dict'
import { ArrowLeft } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import CommentsPanel from '@/components/CommentsPanel.vue'

const route = useRoute()
const goBack = useBackToList(scheduleBoardOrigin(false) || '/schedule')
const screen = window.matchMedia('(max-width:760px)')
const narrow = ref(screen.matches)
function resize(event) { narrow.value=event.matches }
onMounted(() => screen.addEventListener('change',resize))
onBeforeUnmount(() => screen.removeEventListener('change',resize))
const loading = ref(false)
const error = ref('')
const d = reactive({})
const creatorName = ref('加载中...')
const updatingStatus = ref(false)
const deleting = ref(false)

// 评论相关代码已移至CommentsPanel组件

function format(val) {
  if (!val) return ''
  const s = String(val).replace('T', ' ').replace(/Z$/, '')
  return s
}

// 加载日程详情
async function loadScheduleDetail() {
  const id = route.params.id
  error.value = ''
  loading.value = true
  try {
    // 详情直接返回 ScheduleVO（creatorName 已由后端补齐）
    const data = await scheduleApi.detail(id, {silent:true})
    Object.assign(d, data || {})
    creatorName.value = data?.creatorName || '未知用户'
  } catch (err) {
    error.value = detailError(err, '日程详情')
  } finally {
    loading.value = false
  }
}

// 设置状态
async function setStatus(status) {
  if (!d.scheduleId || updatingStatus.value || deleting.value || !canChangeStatus.value) return
  if (d.status === status) return
  updatingStatus.value = true
  const id = d.scheduleId
  try {
    // POST /schedule/{id}/status
    const res = await scheduleApi.updateStatus(id, status)
    d.status = res?.status || status
    ElMessage.success('状态已更新')
  } catch (err) {
    console.error('更新状态失败:', err)
    ElMessage.error('更新状态失败: ' + String(err))
  } finally {
    updatingStatus.value = false
  }
}

// 删除日程
async function deleteSchedule() {
  if (!d.scheduleId || updatingStatus.value || deleting.value || !canDelete.value) return
  deleting.value = true
  const id = d.scheduleId
  try {
    await scheduleApi.remove(id)
    ElMessage.success('删除成功')
    goBack()
  } catch (err) {
    console.error('删除日程失败:', err)
    ElMessage.error('删除失败: ' + String(err))
  } finally {
    deleting.value = false
  }
}

// 评论功能已移至CommentsPanel组件

onMounted(async () => {
  await loadScheduleDetail()
})
const canChangeStatus = computed(() => auth.role !== 'auditor' && d.canChangeStatus)
const canDelete = computed(() => auth.role !== 'auditor' && d.canEdit)
</script>

<style scoped>
.schedule-detail-page { padding: 0; display: flex; min-width:0; flex-direction: column; gap: 16px; overflow-wrap:anywhere; }
.detail-card :deep(.el-descriptions__label) { min-width:78px; white-space:nowrap }
.detail-card :deep(.el-descriptions__content) { overflow-wrap:anywhere }
.detail-card, .comments-card { border-radius: 12px; }
.err { color: #f56c6c; }
.header { display: flex; justify-content: space-between; align-items: center; }
.header-left { display: flex; align-items: center; gap: 12px; }
.back-btn { color: var(--tp-muted); font-size: 14px; padding: 8px 12px; }
.back-btn:hover { color: var(--tp-accent); background-color: var(--tp-tint); }
.header-title { font-weight: 600; font-size: 16px; }
.actions { margin-top: 20px; display: flex; align-items: center; flex-wrap:wrap; gap: 12px; }
.actions-label { color: var(--tp-muted); font-size: 13px; }
.status-buttons { display: flex; gap: 8px; flex-wrap: wrap; }
.status-buttons .el-button+.el-button{margin-left:0}
@media(max-width:520px){.actions .el-button{min-height:32px}}
</style>
