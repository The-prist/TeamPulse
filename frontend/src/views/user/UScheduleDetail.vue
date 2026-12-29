<template>
  <el-card>
    <template #header><div class="heading">日程详情<el-button link @click="goBack">{{ boardOrigin ? '返回看板' : '返回我的日程' }}</el-button></div></template>
    <div v-if="loading">加载中...</div>
    <el-alert v-else-if="!detail" type="error" :title="issue" :closable="false">
      <el-button type="primary" link @click="load">重新加载</el-button>
    </el-alert>
    <div v-else>
      <el-descriptions :column="narrow ? 1 : 2" border>
        <el-descriptions-item label="标题">{{ detail.title }}</el-descriptions-item>
        <el-descriptions-item label="状态">{{ scheduleStatusText(detail.status) }}</el-descriptions-item>
        <el-descriptions-item label="优先级">{{ priorityText(detail.priority) }}</el-descriptions-item>
        <el-descriptions-item label="开始时间">{{ formatDateTime(detail.startTime) }}</el-descriptions-item>
        <el-descriptions-item label="结束时间">{{ formatDateTime(detail.endTime) }}</el-descriptions-item>
        <el-descriptions-item label="地点">{{ detail.location || '未设置' }}</el-descriptions-item>
        <el-descriptions-item label="日程内容" :span="2"><div class="body">{{ detail.content || '未填写' }}</div></el-descriptions-item>
      </el-descriptions>
      <div v-if="detail.canChangeStatus" class="actions">
        <span class="actions-label">操作：</span>
        <el-button size="small" :loading="updating" @click="setStatus('todo')" :type="detail.status==='todo' ? 'primary' : 'default'">待办</el-button>
        <el-button size="small" :loading="updating" @click="setStatus('doing')" :type="detail.status==='doing' ? 'primary' : 'default'">进行中</el-button>
        <el-button size="small" :loading="updating" @click="setStatus('done')" :type="detail.status==='done' ? 'success' : 'default'">已完成</el-button>
        <el-button size="small" :loading="updating" @click="setStatus('canceled')" :type="detail.status==='canceled' ? 'warning' : 'default'">作废</el-button>
        <el-popconfirm v-if="canDelete" title="确认删除该日程吗？" @confirm="deleteSchedule">
          <template #reference>
            <el-button size="small" type="danger" :loading="deleting">删除</el-button>
          </template>
        </el-popconfirm>
      </div>
      <div style="margin-top:16px">
        <el-button style="margin-bottom:12px" @click="$router.push({path:'/u/library',query:{kind:'schedule',target:detail.scheduleId,team:detail.teamId}})">查看关联文件</el-button>
        <CommentsPanel mode="schedule" :related-id="detail.scheduleId" />
      </div>
    </div>
  </el-card>
</template>
<script setup>
import { ref, onMounted, onBeforeUnmount, computed, watch } from 'vue'
import { detailError, scheduleBoardOrigin, useBackToList } from '@/utils/listHistory'
import { formatDateTime } from '@/utils/attendance'
import { useRoute } from 'vue-router'
import { scheduleApi } from '@/api'
import { scheduleStatusText, priorityText } from '@/utils/dict'
import CommentsPanel from '@/components/CommentsPanel.vue'
const route = useRoute()
const boardOrigin = scheduleBoardOrigin(true)
const goBack = useBackToList(boardOrigin || '/u/schedules')
const screen = window.matchMedia('(max-width:760px)')
const narrow = ref(screen.matches)
function resize(event) { narrow.value = event.matches }
onMounted(() => screen.addEventListener('change', resize))
onBeforeUnmount(() => screen.removeEventListener('change', resize))
const loading = ref(false)
const detail = ref(null)
const canDelete = computed(() => detail.value?.canEdit)
const issue = ref('')
let sequence = 0
const updating = ref(false)
const deleting = ref(false)
async function load(){
  const request = ++sequence
  loading.value = true
  detail.value = null
  try{
    const { id } = route.params
    // 详情直接返回 ScheduleVO
    const data = await scheduleApi.detail(id, {silent:true})
    if (request === sequence) detail.value = data
  } catch (error) {
    if (request === sequence) issue.value = detailError(error, "日程详情")
  } finally { if (request === sequence) loading.value = false }
}
async function setStatus(status){
  if (!detail.value) return
  if (!detail.value.canChangeStatus || updating.value || deleting.value || detail.value.status === status) return
  updating.value = true
  try{
    const id = detail.value.scheduleId
    // POST /schedule/{id}/status，返回 { scheduleId, status }
    const res = await scheduleApi.updateStatus(id, status)
    detail.value.status = res?.status || status
  } catch(err){
    console.error('更新状态失败', err)
  } finally { updating.value = false }
}
async function deleteSchedule(){
  if (!detail.value) return
  if (!canDelete.value || updating.value || deleting.value) return
  deleting.value = true
  try{
    const id = detail.value.scheduleId
    // DELETE /schedule/{id}
    await scheduleApi.remove(id)
    goBack()
  } catch(err){
    console.error('删除失败', err)
  } finally { deleting.value = false }
}
watch(() => route.params.id, id => { if(id) load() }, { immediate:true })
</script>
<style scoped>
.heading { display:flex; align-items:center; justify-content:space-between; gap:8px }
.body { white-space:pre-wrap; line-height:1.7 }
:deep(.el-descriptions__table) { table-layout:fixed }
:deep(.el-descriptions__label) { width:88px }
:deep(.el-descriptions__content) { overflow-wrap:anywhere }
.actions { margin-top:16px; display:flex; flex-wrap:wrap; align-items:center; gap:8px }
.actions :deep(.el-button) { margin:0 }
.actions-label { color:var(--tp-muted) }
@media(max-width:480px) {
  .actions { display:grid; grid-template-columns: repeat(3,minmax(0,1fr)) }
  .actions-label { grid-column:1/-1 }
  .actions :deep(.el-button) { padding:0 5px; min-height:34px }
  :deep(.el-descriptions__label) { width:76px; padding-inline:6px!important }
}
</style>
