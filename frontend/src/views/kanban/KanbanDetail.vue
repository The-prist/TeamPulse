<template>
  <div class="kanban-detail">
    <el-card class="header-card">
      <template #header>
         <div class="header-container">
           <div class="header-left">
             <el-button text @click="goBack" class="back-btn">
               <el-icon><ArrowLeft /></el-icon> 返回
             </el-button>
             <span class="header-title">看板详情</span>
           </div>
           <div v-if="canManage" class="header-actions">
             <el-button type="primary" size="small" @click="openAddItem">
               <el-icon><Plus /></el-icon> 添加卡片
             </el-button>
             <el-button type="danger" size="small" @click="deleteKanban">
               <el-icon><Delete /></el-icon> 删除看板
             </el-button>
           </div>
         </div>
       </template>
      <div v-if="loading">加载中...</div>
      <el-alert v-else-if="error" :title="error" type="error" :closable="false">
        <el-button link type="primary" @click="loadKanbanDetail">重新加载</el-button>
      </el-alert>
      <div v-else class="kanban-info">
        <div class="title">{{ detail.kanban?.kanbanName }}</div>
        <div class="meta">
          <span>团队ID: {{ detail.kanban?.teamId }}</span>
          <span>创建者: {{ detail.kanban?.creatorId }}</span>
          <span>创建时间: {{ formatTime(detail.kanban?.createdAt) }}</span>
        </div>
        <div class="description" v-if="detail.kanban?.description">
          {{ detail.kanban.description }}
        </div>
        <div class="stats">
          <el-tag>{{ (detail.columns||[]).length }} 个列</el-tag>
          <el-tag type="success">{{ (detail.items||[]).length }} 张卡片</el-tag>
          <el-tag type="warning">进行中 {{ wipCount }}</el-tag>
          <el-tag type="danger" v-if="overdueCount>0">逾期：{{ overdueCount }}</el-tag>
        </div>
      </div>
    </el-card>

    <!-- 看板列和卡片 -->
    <div class="kanban-board" v-if="!loading && !error">
      <div class="columns-container">
        <div 
          v-for="column in detail.columns" 
          :key="column.columnId" 
          class="column"
        >
          <div class="column-header">
            <h3>{{ column.columnName }}</h3>
            <el-tag size="small">{{ getColumnItemCount(column.columnId) }}</el-tag>
          </div>
          <div class="column-content">
            <button
              v-for="item in getColumnItems(column.columnId)"
              :key="item.itemId"
              type="button"
              class="kanban-item"
              @click="viewItemDetail(item)"
            >
              <span class="item-title">{{ filterSensitiveWords(item.title || '无标题') }}</span>
              <el-tag size="small" v-if="item.scheduleId">关联日程</el-tag>
            </button>
            <div v-if="getColumnItems(column.columnId).length === 0" class="empty-column">
              暂无卡片
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- 添加卡片对话框 -->
    <el-dialog v-model="showAddItemDialog" title="添加卡片" width="500px"
               :close-on-click-modal="!submitting" :close-on-press-escape="!submitting" :show-close="!submitting">
      <el-form :model="itemForm" label-position="top" ref="itemFormRef" :disabled="submitting">
        <p class="link-hint">卡片沿用日程标题。选择待办、进行中或已完成时，日程及其他看板中的状态会同步更新。</p>
        <el-form-item label="所属列" prop="columnId" required>
          <el-select v-model="itemForm.columnId" placeholder="请选择列">
            <el-option 
              v-for="column in detail.columns" 
              :key="column.columnId" 
              :label="column.columnName" 
              :value="column.columnId"
            ></el-option>
          </el-select>
        </el-form-item>
        <el-form-item label="关联日程" prop="scheduleId" required>
          <el-select v-model="itemForm.scheduleId" placeholder="搜索标题或地点" filterable remote
                     :remote-method="searchSchedules" :loading="searching && !schedules.length"
                     :no-data-text="searchError ? '日程加载失败' : '没有匹配的日程'">
            <el-option v-for="s in schedules" :key="s.scheduleId" :value="s.scheduleId"
                       :disabled="linkedIds.has(s.scheduleId)"
                       :label="s.title+' · #'+s.scheduleId+(linkedIds.has(s.scheduleId)?'（已添加）':'')" />
            <template #footer v-if="schedules.length && schedules.length < scheduleTotal">
              <el-button link type="primary" :loading="searching" @mousedown.prevent
                         @click="searchSchedules(searchKeyword, true)">
                {{searchError ? '重试加载' : '加载更多日程'}}（{{schedules.length}} / {{scheduleTotal}}）
              </el-button>
            </template>
          </el-select>
          <el-button v-if="searchError && !schedules.length" link type="primary"
                     @click="searchSchedules(searchKeyword)">重新加载日程</el-button>
        </el-form-item>
      </el-form>
      <template #footer>
        <div class="dialog-footer">
          <el-button :disabled="submitting" @click="showAddItemDialog = false">取消</el-button>
          <el-button type="primary" @click="submitItem" :loading="submitting">确定</el-button>
        </div>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { useAuthStore } from '@/stores/auth'
const auth = useAuthStore()
import { onMounted, reactive, ref, computed } from 'vue'
import { filterSensitiveWords } from '@/utils/sensitive'
import { useRoute, useRouter } from 'vue-router'
import { kanbanApi, scheduleApi } from '@/api'
import { detailError, useBackToList } from '@/utils/listHistory'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Plus, ArrowLeft, Delete } from '@element-plus/icons-vue'

const route = useRoute()
const goBack = useBackToList('/kanban')
const router = useRouter()
const loading = ref(false)
const error = ref('')
const detail = reactive({ kanban: null, columns: [], items: [] })
const showAddItemDialog = ref(false)
const submitting = ref(false)
const itemFormRef = ref()
const schedules = ref([])
const searching = ref(false)
const searchError = ref(false)
const linkedIds = computed(() => new Set(detail.items.map(item => item.scheduleId)))
let searchRequest = 0
const searchKeyword = ref('')
const scheduleTotal = ref(0)
const schedulePage = ref(0)
async function searchSchedules(keyword = '', append = false) {
  if (append && searching.value) return
  const request = ++searchRequest
  searchKeyword.value = keyword.trim()
  if (!append) {
    schedules.value = []
    schedulePage.value = 0
    scheduleTotal.value = 0
  }
  searching.value = true
  searchError.value = false
  try {
    const page = schedulePage.value + 1
    const result = await scheduleApi.page({ keyword: searchKeyword.value, page, size: 100 })
    if (request !== searchRequest) return
    const rows = result.records || []
    const combined = schedules.value.concat(rows)
    if (append && (!rows.length || Number(result.total) !== scheduleTotal.value ||
        new Set(combined.map(s => s.scheduleId)).size !== combined.length)) {
      ElMessage.warning('日程列表已变更，已从第一页重新加载。')
      return searchSchedules(searchKeyword.value)
    }
    schedules.value = combined
    scheduleTotal.value = Number(result.total)
    schedulePage.value = page
  } catch {
    if (request === searchRequest) searchError.value = true
  } finally {
    if (request === searchRequest) searching.value = false
  }
}
function openAddItem() {
  Object.assign(itemForm, { columnId: null, scheduleId: null })
  showAddItemDialog.value = true
  searchSchedules()
}

const itemForm = reactive({
  columnId: null,
  scheduleId: null
})

// 格式化时间
const formatTime = (timeStr) => {
  if (!timeStr) return ''
  return new Date(timeStr).toLocaleString('zh-CN')
}

// 简单度量
const wipCount = computed(() => detail.items.filter(item => item.scheduleStatus === 'doing').length)
const overdueCount = computed(() => {
  const now = Date.now()
  let c = 0
  for (const it of (detail.items||[])) {
    const s = it.schedule || {}
    const end = s && (s.endTime || s.dueDate)
    const status = (s && s.status || '').toLowerCase()
    if (!end) continue
    const d = new Date(String(end).includes('T') ? end : String(end).replace(' ','T'))
    if (!isNaN(d) && d.getTime() < now && status !== 'done' && status !== 'canceled') c++
  }
  return c
})

// 获取指定列的卡片数量
const getColumnItemCount = (columnId) => {
  return detail.items.filter(item => item.columnId === columnId).length
}

// 获取指定列的卡片
const getColumnItems = (columnId) => {
  return detail.items.filter(item => item.columnId === columnId)
}

// 查看卡片详情
const viewItemDetail = (item) => {
  if (item.scheduleId) {
    router.push(`/schedule/${item.scheduleId}`)
  } else {
    ElMessage.info('该卡片未关联日程')
  }
}

// 提交新卡片
const submitItem = async () => {
  if (submitting.value || !canManage.value) return
  if (!itemForm.columnId || !itemForm.scheduleId) {
    ElMessage.warning('请先选择所属列和要关联的日程')
    return
  }
  
  submitting.value = true
  try {
    const kanbanId = parseInt(route.params.id)
    // 新接口的 ItemCreateRequest 只有 scheduleId/columnId/assigneeId：
    // 卡片标题来自关联日程，创建人由后端从 JWT 取
    await kanbanApi.addItem(kanbanId, {
      columnId: itemForm.columnId,
      scheduleId: itemForm.scheduleId
    })
    ElMessage.success('添加卡片成功')
    showAddItemDialog.value = false
    
    // 重置表单
    Object.assign(itemForm, {
      columnId: null,
      scheduleId: null
    })
    
    // 重新加载数据
    await loadKanbanDetail()
  } catch (e) {
    console.error('添加卡片失败:', e)
    // 保留选择以便修正或重试。
  } finally {
    submitting.value = false
  }
}

// 删除看板
const deleteKanban = async () => {
  try {
    await ElMessageBox.confirm(
      '确定要删除这个看板吗？删除后无法恢复。',
      '确认删除',
      {
        confirmButtonText: '确定',
        cancelButtonText: '取消',
        type: 'warning',
      }
    )
    
    const id = route.params.id
    await kanbanApi.remove(id)
    ElMessage.success('删除看板成功')
    router.push('/kanban')
  } catch (error) {
    if (error !== 'cancel') {
      ElMessage.error('删除看板失败: ' + String(error))
    }
  }
}

// 加载看板详情
const loadKanbanDetail = async () => {
  loading.value = true
  error.value = ''
  try {
    const id = route.params.id
    // 详情一次返回 kanban / columns / cards 三段数据；cards 是拍平后的卡片（字段是 scheduleTitle 等）
    const data = await kanbanApi.detail(id,{silent:true})
    detail.kanban = data?.kanban || null
    detail.columns = data?.columns || []
    detail.items = (data?.cards || []).map((card) => ({
      ...card,
      // 模板沿用 item.title / item.schedule 两个旧字段，这里做一次映射
      title: card.scheduleTitle,
      schedule: {
        title: card.scheduleTitle,
        status: card.scheduleStatus,
        priority: card.schedulePriority,
        endTime: card.scheduleEndTime
      }
    }))
  } catch (e) {
    detail.kanban = null
    detail.columns = []
    detail.items = []
    error.value = detailError(e,'看板详情')
  } finally {
    loading.value = false
  }
}

onMounted(() => {
  loadKanbanDetail()
})
const canManage = computed(() => !loading.value && !error.value && !!detail.kanban &&
  auth.role !== 'auditor' && (auth.hasPerm('kanban:manage') || detail.kanban.creatorId === auth.userId))

</script>

<style scoped>
.link-hint { margin:0 0 16px; color:var(--tp-muted); line-height:1.65 }
.kanban-info,.kanban-item { overflow-wrap:anywhere }
.kanban-detail {
  min-width: 0;
}

.header-card {
  margin-bottom: 20px;
}

.header-container {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  justify-content: space-between;
  align-items: center;
}

.header-left {
  display: flex;
  flex-shrink: 0;
  white-space: nowrap;
  align-items: center;
  gap: 12px;
}

.back-btn {
  color: var(--tp-muted);
  font-size: 14px;
  padding: 8px 12px;
}

.back-btn:hover {
  color: var(--tp-accent);
  background-color: var(--tp-tint);
}

.header-title {
  font-weight: 600;
  font-size: 16px;
}

.header-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.header-actions .el-button + .el-button { margin-left: 0; }
.header-actions .el-button { min-height: 32px; }

.kanban-info {
  padding: 10px 0;
}

.title {
  font-weight: 600;
  font-size: 24px;
  margin-bottom: 12px;
  color: var(--tp-ink);
}

.meta {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 20px;
  margin-bottom: 12px;
  color: var(--tp-muted);
  font-size: 14px;
}

.description {
  margin-bottom: 12px;
  color: var(--tp-ink);
  line-height: 1.5;
}

.stats {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

/* 看板样式 */
.kanban-board {
  background: var(--tp-bg-subtle);
  border-radius: 8px;
  padding: 20px;
  min-height: 500px;
}

.columns-container {
  display: flex;
  gap: 20px;
  overflow-x: auto;
  padding-bottom: 10px;
}

.column {
  flex: 0 0 300px;
  min-width: 0;
  background: var(--tp-surface);
  border-radius: 8px;
  box-shadow: var(--tp-shadow-card);
  display: flex;
  flex-direction: column;
  max-height: 600px;
}

.column-header {
  padding: 16px;
  border-bottom: 1px solid var(--tp-border);
  display: flex;
  justify-content: space-between;
  align-items: center;
  background: var(--tp-surface);
  gap: 8px;
  border-radius: 8px 8px 0 0;
}

.column-header h3 {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
  color: var(--tp-ink);
  overflow-wrap: anywhere;
}

.column-content {
  flex: 1;
  padding: 16px;
  overflow-y: auto;
}

.kanban-item {
  display: block;
  width: 100%;
  text-align: left;
  font: inherit;
  background: var(--tp-surface);
  border: 1px solid var(--tp-border);
  border-radius: 6px;
  padding: 12px;
  margin-bottom: 12px;
  cursor: pointer;
  transition: border-color 0.2s, box-shadow 0.2s;
  box-shadow: var(--tp-shadow-card);
}

.kanban-item:hover {
  border-color: var(--tp-accent);
  box-shadow: var(--tp-shadow-hover);
}

.kanban-item:focus-visible {
  outline: 2px solid var(--tp-accent);
  outline-offset: 2px;
}

.item-title {
  display: block;
  font-weight: 500;
  color: var(--tp-ink);
  margin-bottom: 8px;
  line-height: 1.4;
}

.empty-column {
  text-align: center;
  color: var(--tp-muted);
  padding: 40px 20px;
  font-style: italic;
}

.dialog-footer {
  text-align: right;
}

/* 响应式设计 */
@media (max-width: 768px) {
  .kanban-board {
    padding: 10px;
    min-height: 0;
  }

  .header-actions {
    flex: 1 1 auto;
    justify-content: flex-end;
  }

  .header-actions .el-button {
    min-height: 36px;
    flex: 1 1 auto;
  }
  
  .columns-container {
    gap: 10px;
  }
  
  .column {
    flex: 0 0 min(100%, 280px);
  }
  
  .meta {
    flex-direction: column;
    gap: 8px;
  }
}
</style>
