<template>
  <div class="kanban-detail-container">
    <!-- 页面头部 -->
    <div class="page-header">
      <div class="header-content">
        <div class="header-left">
          <div class="breadcrumb">
            <el-button text @click="goBack" class="breadcrumb-link">
              <el-icon><ArrowLeft /></el-icon>
              返回看板列表
            </el-button>
          </div>
          <h1 class="page-title">{{ detail.kanban?.kanbanName || '看板详情' }}</h1>
          <div class="page-meta">
            <div class="meta-item">
              <el-icon><UserFilled /></el-icon>
              <span>团队 #{{ detail.kanban?.teamId || '-' }}</span>
            </div>
            <div class="meta-item">
              <el-icon><User /></el-icon>
              <span>创建者 #{{ detail.kanban?.creatorId || '-' }}</span>
            </div>
            <div class="meta-item">
              <el-icon><Calendar /></el-icon>
              <span>{{ formatDate(detail.kanban?.createdAt) }}</span>
            </div>
          </div>
        </div>
        <div class="header-stats">
          <div class="stat-item">
            <div class="stat-number">{{ detail.items?.length || 0 }}</div>
            <div class="stat-label">总任务</div>
          </div>
          <div class="stat-item">
            <div class="stat-number">{{ getActiveTaskCount() }}</div>
            <div class="stat-label">进行中</div>
          </div>
          <div class="stat-item">
            <div class="stat-number">{{ detail.columns?.length || 0 }}</div>
            <div class="stat-label">列数</div>
          </div>
        </div>
      </div>
    </div>

    <!-- 工具栏 -->
    <el-card class="toolbar-card" shadow="never">
      <div class="toolbar-content">
        <div class="view-mode">
          <el-radio-group v-model="viewMode" size="default">
            <el-radio-button label="board">
              <el-icon><Grid /></el-icon>
              看板视图
            </el-radio-button>
            <el-radio-button label="list">
              <el-icon><List /></el-icon>
              列表视图
            </el-radio-button>
          </el-radio-group>
        </div>
        <div class="toolbar-actions">
          <el-button v-if="canContribute" :disabled="loading || loadError" type="primary" @click="openNewForList" :icon="Plus">新建任务</el-button>
        </div>
      </div>
    </el-card>

    <!-- 内容区域 -->
    <el-card class="content-card" shadow="never">
      <el-alert v-if="membersError && !loading && !loadError" type="warning" :closable="false"
        title="团队成员暂时无法加载，任务仍可查看，分配功能已暂停。">
        <el-button link type="primary" :loading="loadingMembers" @click="loadMembers">重新加载成员</el-button>
      </el-alert>
      <el-skeleton v-if="loading" :rows="3" animated />
      <el-alert v-else-if="loadError" :title="loadError" type="error" :closable="false">
        <el-button link type="primary" @click="load">重新加载</el-button>
      </el-alert>
        <!-- 列表模式 -->
        <div v-else-if="viewMode==='list'" class="list-view">
          <!-- 搜索筛选 -->
          <div class="search-filters">
            <div class="filter-row">
              <div class="filter-item">
                <el-icon class="filter-icon"><Search /></el-icon>
                <el-input 
                  v-model="q.keyword" 
                  placeholder="搜索任务标题或描述" 
                  clearable 
                  class="search-input"
                />
              </div>
              <div class="filter-item">
                <el-icon class="filter-icon"><Filter /></el-icon>
                <el-select v-model="q.columnId" clearable aria-label="按列筛选" placeholder="选择列" class="filter-select">
                  <el-option v-for="c in detail.columns" :key="c.columnId" :label="c.columnName" :value="c.columnId" />
                </el-select>
              </div>
              <div class="filter-item">
                <el-icon class="filter-icon"><UserFilled /></el-icon>
                <el-select v-model="q.assigneeId" :disabled="!canPickMember" clearable filterable aria-label="按受让人筛选" placeholder="选择受让人" class="filter-select">
                  <el-option v-for="m in members" :key="m.userId" :label="displayName(m.userId)" :value="m.userId" />
                </el-select>
              </div>
              <div class="filter-item">
                <el-icon class="filter-icon"><Flag /></el-icon>
                <el-select v-model="q.priority" clearable aria-label="按优先级筛选" placeholder="选择优先级" class="filter-select">
                  <el-option label="低" value="low" />
                  <el-option label="中" value="medium" />
                  <el-option label="高" value="high" />
                </el-select>
              </div>
            </div>
          </div>
          <!-- 任务表格 -->
          <div class="task-table">
            <el-table 
              :data="pagedItems" 
              class="modern-table" 
              row-key="itemId"
              :header-cell-style="{ background: 'var(--tp-bg-subtle)', color: 'var(--tp-ink)', fontWeight: '600' }"
              :row-style="{ cursor: 'pointer' }"
              @row-click="openSchedule"
            >
              <el-table-column prop="itemId" label="编号" width="80" align="center">
                <template #default="{row}">
                  <span class="task-id">#{{ row.itemId }}</span>
                </template>
              </el-table-column>
              
              <el-table-column label="任务标题" min-width="250">
                <template #default="{row}">
                  <div class="task-title">
                    <div class="title-text">{{ row.schedule_title || '无标题' }}</div>
                    <div v-if="row.description" class="title-desc">{{ row.description }}</div>
                  </div>
                </template>
              </el-table-column>
              
              <el-table-column label="所属列" width="160">
                <template #default="{ row }">
                  <span v-if="!canContribute">{{ row.columnName }}</span>
                  <div v-else @click.stop @keydown.stop>
                  <el-select :model-value="row.columnId" :aria-label="'移动 '+row.schedule_title+' 到其他列'" :disabled="moving" size="small" @change="(v)=>moveRow(row, v)" class="column-select">
                    <el-option v-for="c in detail.columns" :key="c.columnId" :label="c.columnName" :value="c.columnId" />
                  </el-select>
                  </div>
                </template>
              </el-table-column>
              
              <el-table-column label="状态" width="120">
                <template #default="{ row }">
                  <el-tag :type="statusType(row.schedule_status)" class="status-tag">
                    {{ scheduleStatusText(row.schedule_status) }}
                  </el-tag>
                </template>
              </el-table-column>
              
              <el-table-column prop="schedule_priority" label="优先级" width="120">
                <template #default="{row}">
                  <el-tag 
                    :type="row.schedule_priority === 'high' ? 'danger' : row.schedule_priority === 'medium' ? 'warning' : 'info'" 
                    class="priority-tag"
                  >
                    <el-icon v-if="row.schedule_priority === 'high'"><Flag /></el-icon>
                    {{ priorityText(row.schedule_priority) }}
                  </el-tag>
                </template>
              </el-table-column>
              
              <el-table-column label="受让人" width="180">
                <template #default="{ row }">
                  <div v-if="displayName(row.assigneeId)" class="assignee-info">
                    <el-avatar :size="24" class="assignee-avatar">{{ initials(displayName(row.assigneeId)) }}</el-avatar>
                    <span class="assignee-name">{{ displayName(row.assigneeId) }}</span>
                  </div>
                  <span v-else class="unassigned">未分配</span>
                </template>
              </el-table-column>
              
              <el-table-column label="操作" :width="canContribute ? 146 : 84" :fixed="narrow ? false : 'right'">
                <template #default="{ row }">
                  <div class="table-actions" @click.stop>
                    <el-button size="small" text type="primary" @click="openSchedule(row)">
                      <el-icon><View /></el-icon>
                      详情
                    </el-button>
                    <el-button v-if="canContribute" :disabled="!canPickMember" size="small" text type="primary" @click="prepAssign(row)">
                      <el-icon><UserFilled /></el-icon>
                      分配
                    </el-button>
                  </div>
                </template>
              </el-table-column>
            </el-table>
          </div>
        <div class="list-pager">
          <el-pagination
            v-model:current-page="page"
            :page-size="size"
            :total="filteredItems.length"
            layout="total, prev, pager, next, slot"
          >
            <el-select v-model="size" aria-label="每页任务数" style="width:110px">
              <el-option v-for="n in [10,20,50]" :key="n" :value="n" :label="n + ' 条/页'" />
            </el-select>
          </el-pagination>
        </div>
      </div>
      <!-- 看板模式 -->
      <div v-else class="board-view">
        <div class="kanban-board">
          <div v-for="col in detail.columns" :key="col.columnId" class="kanban-column">
            <div class="column-header">
              <div class="column-title">
                <h3>{{ col.columnName }}</h3>
                <div class="column-count">
                  {{ (col.items||[]).length }}
                </div>
              </div>
              <div class="column-actions">
                <el-button v-if="canContribute" size="small" text :aria-label="'在'+col.columnName+'新建任务'" @click="openNew(col)" class="add-task-btn">
                  <el-icon><Plus /></el-icon>
                </el-button>
              </div>
            </div>
            
            <div class="column-body">
              <div class="task-list">
                <div 
                  v-for="element in col.items" 
                  :key="element.itemId" 
                  class="task-card" role="link" tabindex="0"
                  @keydown.enter.self.prevent="openSchedule(element)" @click="openSchedule(element)"
                >
                  <div class="task-card-header">
                    <div class="task-id">#{{ element.itemId }}</div>
                    <div v-if="canContribute" class="task-actions">
                      <el-dropdown :disabled="!canPickMember" @command="(cmd) => onItemCommand(cmd, element)" trigger="click">
                        <el-button size="small" text class="action-btn" :disabled="!canPickMember" :aria-label="'分配任务 ' + (element.scheduleTitle || element.itemId)" @click.stop>
                          <el-icon><MoreFilled /></el-icon>
                        </el-button>
                        <template #dropdown>
                          <el-dropdown-menu>
                            <el-dropdown-item command="assign">
                              <el-icon><UserFilled /></el-icon>
                              分配任务
                            </el-dropdown-item>
                          </el-dropdown-menu>
                        </template>
                      </el-dropdown>
                    </div>
                  </div>
                  
                  <div class="task-card-content">
                    <div class="task-title">{{ element.schedule_title || '无标题' }}</div>
                    <div v-if="element.description" class="task-description">{{ element.description }}</div>
                  </div>
                  
                  <div class="task-card-footer">
                    <div class="task-meta">
                      <el-tag 
                        v-if="element.schedule_priority" 
                        :type="element.schedule_priority === 'high' ? 'danger' : element.schedule_priority === 'medium' ? 'warning' : 'info'" 
                        size="small" 
                        class="priority-tag"
                      >
                        <el-icon v-if="element.schedule_priority === 'high'"><Flag /></el-icon>
                        {{ element.schedule_priority === 'high' ? '高' : element.schedule_priority === 'medium' ? '中' : '低' }}
                      </el-tag>
                      <el-tag v-if="element.schedule_status" :type="statusType(element.schedule_status)" size="small" class="status-tag">
                        {{ scheduleStatusText(element.schedule_status) }}
                      </el-tag>
                    </div>
                    <div v-if="displayName(element.assigneeId)" class="assignee-info">
                      <div class="assignee-avatar">{{ initials(displayName(element.assigneeId)) }}</div>
                      <span class="assignee-name">{{ displayName(element.assigneeId) }}</span>
                    </div>
                  </div>
                </div>
              </div>
              
              <div v-if="canContribute" class="add-task-card" role="button" tabindex="0" @keydown.enter.prevent="openNew(col)" @click="openNew(col)">
                <el-icon><Plus /></el-icon>
                <span>添加新任务</span>
              </div>
              
              <div v-if="!col.items || col.items.length===0" class="empty-state">暂无任务</div>
            </div>
          </div>
        </div>
      </div>
    </el-card>

    <!-- 新建日程 -->
    <el-dialog v-model="newVisible" title="新建日程" width="min(520px,94vw)" :close-on-click-modal="false"
               :show-close="!submitting" :close-on-press-escape="!submitting">
      <el-alert v-if="createdScheduleId" title="日程已保存，卡片尚未确认添加。重试只会补上卡片。" type="warning" :closable="false"/>
      <el-form :model="form" :disabled="submitting || !!createdScheduleId" :label-position="narrow?'top':'right'" label-width="88px">
        <el-form-item label="标题"><el-input v-model="form.title" /></el-form-item>
        <el-form-item label="时间">
          <el-date-picker v-model="form.range" type="datetimerange" format="YYYY-MM-DD HH:mm" range-separator="至" start-placeholder="开始" end-placeholder="结束" />
        </el-form-item>
        <el-form-item label="优先级">
          <el-select v-model="form.priority" style="width:160px">
            <el-option label="低" value="low" />
            <el-option label="中" value="medium" />
            <el-option label="高" value="high" />
          </el-select>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button :disabled="submitting" @click="newVisible=false">{{createdScheduleId?'仅保留日程':'取消'}}</el-button>
        <el-button type="primary" :loading="submitting" @click="createSchedule">{{createdScheduleId?'重试添加卡片':'创建'}}</el-button>
      </template>
    </el-dialog>

    <!-- 分配弹窗 -->
    <el-dialog v-model="assignVisible" title="分配成员" width="420px">
      <el-select v-model="assignTargetUser" aria-label="分配给成员" filterable style="width:100%" placeholder="选择成员">
        <el-option v-for="m in members" :key="m.userId" :label="displayName(m.userId)" :value="m.userId" />
      </el-select>
      <template #footer>
        <el-button @click="assignVisible=false">取消</el-button>
        <el-button v-if="assignTargetItem?.assigneeId" :disabled="assigning" @click="doAssign(true)">取消分配</el-button>
        <el-button type="primary" :disabled="!assignTargetUser" :loading="assigning" @click="doAssign(false)">确定</el-button>
      </template>
    </el-dialog>
  </div>
  
</template>

<script setup>
import { reactive, ref, onMounted, computed, watch, onBeforeUnmount } from 'vue'
import { detailError, useBackToList, useListHistory } from '@/utils/listHistory'
import { scheduleStatusText, priorityText } from '@/utils/dict'
import { useRoute, useRouter } from 'vue-router'
import { kanbanApi, scheduleApi, teamApi } from '@/api'
import { useAuthStore } from '@/stores/auth'
import { ElMessage } from 'element-plus'
import { 
  ArrowLeft, User, UserFilled, Calendar, Grid, List, Plus, Search, Filter, Flag,
  View, Edit, Delete, MoreFilled
} from '@element-plus/icons-vue'
const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const loading = ref(false)
// 加载失败与「没有数据」是两件事，用独立标志驱动告警与重试
const loadError = ref('')
const goBack = useBackToList('/u/kanban')
const canContribute = computed(() => auth.role !== 'auditor')
const compact = window.matchMedia('(max-width: 760px)')
const narrow = ref(compact.matches)
const resize = e => { narrow.value = e.matches }
onMounted(() => compact.addEventListener('change', resize))
onBeforeUnmount(() => compact.removeEventListener('change', resize))
const detail = reactive({ kanban:null, columns:[], items:[] })
const members = ref([])
const membersError = ref(false), loadingMembers = ref(false)
const canPickMember = computed(() => !membersError.value && !loadingMembers.value)
const viewMode = ref('list')
const q = reactive({ keyword:'', columnId: null, assigneeId: null, priority: '' })

function statusType(s){ if(!s) return ''; const m={todo:'info',doing:'warning',done:'success'}; return m[s]||'info' }
function initials(name){ if(!name) return ''; return name.slice(0,2) }
function displayName(uid){
  if (!uid) return ''
  const m = members.value.find(x=>x.userId===uid)
  return m?.nickname || m?.username || `用户${uid}`
}

// 新接口卡片是拍平后的 KanbanCardVO（scheduleTitle/scheduleStatus/schedulePriority…），
// 模板沿用旧的 snake_case 字段，这里统一做一次别名映射
function normalizeCard(card) {
  return {
    ...card,
    title: card.scheduleTitle,
    description: card.scheduleContent || '',
    schedule_title: card.scheduleTitle,
    schedule_status: card.scheduleStatus,
    schedule_priority: card.schedulePriority,
    schedule_end_time: card.scheduleEndTime,
    assignee_name: card.assigneeName
  }
}

let requestId=0
async function loadMembers(){
  const teamId = detail.kanban?.teamId
  if(!teamId)return
  const request=++requestId
  loadingMembers.value=true
  try{
    const list=await teamApi.members(teamId,{silent:true})
    if(request!==requestId)return
    if(!Array.isArray(list))throw Error()
    members.value=list
    membersError.value=false
  }catch{
    if(request!==requestId)return
    members.value=[]
    membersError.value=true
    q.assigneeId=null
  }finally{
    if(request===requestId)loadingMembers.value=false
  }
}
async function load(){
  const request=++requestId
  loading.value = true
  members.value=[]
  loadingMembers.value=false
  membersError.value=false
  loadError.value = ''
  try{
    const id = route.params.id
    // 详情一次返回 kanban / columns / cards
    const data = await kanbanApi.detail(id, {silent:true})
    if(request!==requestId)return
    detail.kanban = data?.kanban || null
    detail.columns = (data?.columns || []).map(c=> ({...c, items: []}))
    detail.items = (data?.cards || []).map(normalizeCard)
    // 划归 items
    const map = new Map(detail.columns.map(c=>[c.columnId, c]))
    detail.items.forEach(it=>{ const c = map.get(it.columnId); if (c) c.items.push(it) })
    // 成员读取失败仅暂停分配，保留卡片、状态和原有搜索。
    loading.value=false
    void loadMembers()
  }catch(e){
    if(request!==requestId)return
    detail.kanban=null
    detail.columns=[]
    detail.items=[]
    loadError.value = detailError(e, '看板详情')
  } finally { if(request===requestId)loading.value=false }
}
watch(()=>route.params.id,(id)=>{if(id&&route.path.startsWith('/u/kanban/'))load()},{immediate:true})
onBeforeUnmount(()=>{requestId++})

// 打开日程详情（用户域）
function openSchedule(element){
  if (element?.scheduleId) router.push(`/u/schedules/${element.scheduleId}`)
}

// 已移除拖拽，保留静态列展示，移动仅通过列表模式的下拉选择

// 列表模式：数据派生与分页
const columnsMap = computed(()=> Object.fromEntries((detail.columns||[]).map(c=>[Number(c.columnId), c.columnName])))
const filteredItems = computed(()=>{
  const kw = (q.keyword||'').trim().toLowerCase()
  return (detail.items||[]).filter(it=>{
    if (q.columnId && Number(it.columnId) !== Number(q.columnId)) return false
    if (q.assigneeId && Number(it.assigneeId) !== Number(q.assigneeId)) return false
    if (q.priority && (it.schedule_priority||'') !== q.priority) return false
    if (kw) {
      const title = String(it.schedule_title||'').toLowerCase()
      const t2 = it.description.toLowerCase()
      if (!title.includes(kw) && !t2.includes(kw)) return false
    }
    return true
  }).map(it=> ({ ...it, columnName: columnsMap.value[Number(it.columnId)] || '' }))
})
const page = ref(1)
const size = ref(20)
useListHistory({ q, viewMode, page, size })
watch([q, size], () => { page.value = 1 })
watch(filteredItems, rows => {
  if (!loading.value || rows.length) page.value = Math.min(page.value, Math.max(1, Math.ceil(rows.length / size.value)))
})
const pagedItems = computed(()=> {
  const start = (page.value-1)*size.value
  return filteredItems.value.slice(start, start+size.value)
})

function openNewForList(){
  const col = detail.columns.find(c=>c.columnId===q.columnId) || detail.columns[0]
  if (!col) return ElMessage.warning('暂无可用列')
  openNew(col)
}

const moving = ref(false)
async function moveRow(row, columnId){
  if (!canContribute.value || moving.value || row.columnId === columnId) return
  moving.value = true
  try {
    await kanbanApi.moveItem(row.itemId, { columnId, sortOrder: 1 })
    await load()
    ElMessage.success('已移动至「' + columnsMap.value[columnId] + '」')
  } catch {
    // 使用服务端的列值，移动失败时选择器自动回到原列。
  } finally {
    moving.value = false
  }
}

const newVisible = ref(false)
const currentColumn = ref(null)
const submitting = ref(false)
const createdScheduleId = ref(null)
const form = reactive({ title:'', range:[], priority:'medium' })

function openNew(col) {
  if (!canContribute.value || submitting.value) return
  Object.assign(form, { title:'', range:[], priority:'medium' })
  createdScheduleId.value = null
  currentColumn.value = col
  newVisible.value = true
}
async function createSchedule() {
  if (!canContribute.value || submitting.value) return
  if (!form.title.trim()) return ElMessage.warning('请输入标题')
  if (form.range?.length !== 2) return ElMessage.warning('请选择时间范围')
  const [start, end] = form.range
  if (formatDT(start) >= formatDT(end)) return ElMessage.warning('结束时间必须晚于开始时间')
  const kanbanId = detail.kanban.kanbanId
  submitting.value = true
  try {
    let linked = false
    if (!createdScheduleId.value) {
      const created = await scheduleApi.create({
        title: form.title.trim(), content: '', startTime: formatDT(start), endTime: formatDT(end),
        priority: form.priority, teamId: detail.kanban.teamId,
      })
      createdScheduleId.value = created.scheduleId
    } else {
      // 上次请求也可能已写入而响应丢失。先回读，再补尚未创建的卡片。
      const board = await kanbanApi.detail(kanbanId)
      linked = board.cards.some(card => card.scheduleId === createdScheduleId.value)
    }
    if (!linked) await kanbanApi.addItem(kanbanId, {
      scheduleId: createdScheduleId.value, columnId: currentColumn.value.columnId,
    })
    ElMessage.success('已创建日程并添加卡片')
    newVisible.value = false
    createdScheduleId.value = null
    await load()
  } catch {
    // 创建日程成功后，重试保留编号和原始输入。
  } finally {
    submitting.value = false
  }
}

const assignVisible = ref(false)
const assigning = ref(false)
const assignTargetItem = ref(null)
const assignTargetUser = ref()
function prepAssign(row) {
  if (!canContribute.value || !canPickMember.value) return
  assignTargetItem.value = row
  assignTargetUser.value = undefined
  assignVisible.value = true
}
function onItemCommand(cmd, element){
  if (cmd === 'assign') prepAssign(element)
}
async function doAssign(clear) {
  if (assigning.value || !canContribute.value || !assignTargetItem.value || (!clear && !assignTargetUser.value)) return
  assigning.value = true
  try {
    await kanbanApi.assignItem(assignTargetItem.value.itemId, clear ? undefined : assignTargetUser.value)
    ElMessage.success(clear ? '已取消分配' : '已分配')
    assignVisible.value = false
    await load()
  } catch {
    // 失败时对话框保留当前选择。
  } finally {
    assigning.value = false
  }
}

function pad(n){ return String(n).padStart(2,'0') }
// 后端 LocalDateTime 按 ISO-8601 解析（2024-05-01T09:00:00）
function formatDT(d){ const dt = new Date(d); return `${dt.getFullYear()}-${pad(dt.getMonth()+1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}:00` }

function formatDate(dateStr) {
  if (!dateStr) return '-'
  const date = new Date(dateStr)
  return date.toLocaleDateString('zh-CN')
}

function getActiveTaskCount() {
  return (detail.items || []).filter(item => 
    item.schedule_status === 'doing'
  ).length
}
</script>

<style scoped>
.kanban-detail-container {
  min-width: 0;
  padding-bottom: 16px;
}

.page-header {
  color: var(--tp-ink);
  padding: 20px 24px;
  border-radius: 14px;
  background: linear-gradient(112deg, var(--tp-surface) 20%, var(--tp-tint));
  border: 1px solid var(--tp-line);
  margin-bottom: 16px;
}

.header-content {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 24px;
}

.header-left {
  flex: 1;
  min-width: 0;
}

.breadcrumb-link {
  color: var(--tp-accent) !important;
  padding: 0 !important;
  font-size: 14px;
}

.page-title {
  font-size: clamp(22px, 2.1vw, 30px);
  line-height: 1.35;
  font-weight: 700;
  margin: 6px 0 12px;
  overflow-wrap: anywhere;
}

.page-meta {
  display: flex;
  gap: 8px 18px;
  flex-wrap: wrap;
}

.meta-item {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--tp-muted);
  font-size: 13px;
  min-width: 0;
  overflow-wrap: anywhere;
}

.header-stats {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
}

.stat-item {
  text-align: center;
  background: var(--tp-surface);
  border: 1px solid var(--tp-line);
  padding: 12px 16px;
  border-radius: 10px;
  min-width: 72px;
}

.stat-number {
  font-size: 24px;
  font-weight: 700;
  color: var(--tp-accent);
  font-variant-numeric: tabular-nums;
  margin-bottom: 4px;
}

.stat-label {
  font-size: 13px;
  color: var(--tp-muted);
}

/* 工具栏 */
.toolbar-card {
  margin: 0 0 16px;
  border-radius: 12px;
  border: none;
  box-shadow: 0 4px 6px rgba(0, 0, 0, 0.05);
}

.toolbar-content {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 0.5rem 0;
}

.view-mode :deep(.el-radio-button__inner) {
  border-radius: 8px;
  margin-right: 8px;
  padding: 8px 16px;
  display: flex;
  align-items: center;
  gap: 6px;
}

/* 内容区域 */
.content-card {
  margin: 0;
  border-radius: 12px;
  border: none;
  box-shadow: 0 4px 6px rgba(0, 0, 0, 0.05);
  min-height: 600px;
}

/* 列表视图样式 */
.list-view {
  padding: 1rem 0;
}

.search-filters {
  margin-bottom: 2rem;
  padding: 1.5rem;
  background: var(--tp-bg-subtle);
  border-radius: 12px;
}

.filter-row {
  display: flex;
  gap: 1rem;
  flex-wrap: wrap;
  align-items: center;
}

.filter-item {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  min-width: 200px;
}

.filter-icon {
  color: var(--tp-muted);
  font-size: 16px;
}

.search-input {
  flex: 1;
}

.filter-select {
  flex: 1;
}

.task-table {
  margin-top: 1rem;
}

.modern-table {
  border-radius: 12px;
  overflow: hidden;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.1);
}

.modern-table :deep(.el-table__header) {
  background: var(--tp-bg-subtle);
}

.modern-table :deep(.el-table__row) {
  transition: background-color 0.2s;
}

.modern-table :deep(.el-table__row:hover) {
  background-color: var(--tp-bg-subtle);
}

.task-id {
  font-weight: 600;
  color: var(--tp-accent);
  font-size: 12px;
}

.task-title {
  margin-bottom: 0.25rem;
}

.title-text {
  font-weight: 500;
  color: var(--tp-ink);
  margin-bottom: 0.25rem;
}

.title-desc {
  font-size: 12px;
  color: var(--tp-muted);
  line-height: 1.4;
}

.column-tag, .status-tag, .priority-tag {
  border-radius: 6px;
  font-weight: 500;
}

.priority-tag {
  display: flex;
  align-items: center;
  gap: 4px;
}

.assignee-info {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.assignee-avatar {
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background: var(--tp-action);
  color: white;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 10px;
  font-weight: 600;
}

.assignee-name {
  font-size: 13px;
  color: var(--tp-ink);
}

.unassigned {
  color: var(--tp-text-faint);
  font-size: 13px;
}

.table-actions {
  display: flex;
  gap: 0.5rem;
  align-items: center;
}

.column-select {
  width: 100%;
}

.list-pager {
  display: flex;
  justify-content: center;
  margin-top: 2rem;
  padding-top: 1rem;
  border-top: 1px solid var(--tp-line);
}

/* 看板视图样式 */
.board-view {
  padding: 1rem 0;
}

.kanban-board {
  display: flex;
  gap: 1.5rem;
  overflow-x: auto;
  padding: 1rem;
  min-height: 600px;
}

.kanban-column {
  min-width: 320px;
  background: var(--tp-bg-subtle);
  border-radius: 12px;
  padding: 1rem;
  display: flex;
  flex-direction: column;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.1);
}

.column-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 1rem;
  padding-bottom: 0.75rem;
  border-bottom: 2px solid var(--tp-line);
}

.column-title {
  display: flex;
  align-items: center;
  gap: 0.75rem;
}

.column-title h3 {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
  color: var(--tp-ink);
}

.column-count {
  background: var(--tp-action);
  color: white;
  font-size: 12px;
  font-weight: 600;
  padding: 0.25rem 0.5rem;
  border-radius: 12px;
  min-width: 20px;
  text-align: center;
}

.add-task-btn {
  color: var(--tp-muted) !important;
  padding: 4px !important;
  border-radius: 6px;
  transition: all 0.2s;
}

.add-task-btn:hover {
  background: var(--tp-line) !important;
  color: var(--tp-ink) !important;
}

.column-body {
  flex: 1;
  display: flex;
  flex-direction: column;
}

.task-list {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  margin-bottom: 1rem;
}

.task-card {
  background: var(--tp-bg-card);
  border-radius: 8px;
  padding: 1rem;
  border: 1px solid var(--tp-line);
  cursor: pointer;
  transition: all 0.2s;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.05);
}

.task-card:hover {
  border-color: var(--tp-accent);
  box-shadow: 0 4px 12px rgba(99, 102, 241, 0.15);
  transform: translateY(-1px);
}

.task-card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 0.75rem;
}

.task-card .task-id {
  font-size: 11px;
  color: var(--tp-muted);
  font-weight: 500;
}

.action-btn {
  color: var(--tp-text-faint) !important;
  padding: 2px !important;
  border-radius: 4px;
  opacity: 0;
  transition: all 0.2s;
}

.task-card:hover .action-btn,
.task-card:focus-within .action-btn {
  opacity: 1;
}
@media (any-pointer: coarse), (hover: none), (max-width: 740px) {
  .action-btn {
    opacity: 1;
    min-width: 36px;
    min-height: 36px;
    color: var(--tp-ink) !important;
  }
}

.action-btn:hover {
  background: var(--tp-border) !important;
  color: var(--tp-ink) !important;
}

.task-card-content {
  margin-bottom: 0.75rem;
}

.task-card .task-title {
  font-weight: 500;
  color: var(--tp-ink);
  margin-bottom: 0.5rem;
  line-height: 1.4;
}

.task-description {
  font-size: 12px;
  color: var(--tp-muted);
  line-height: 1.4;
}

.task-card-footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.task-meta {
  display: flex;
  gap: 0.5rem;
  align-items: center;
}

.task-card .assignee-info {
  font-size: 12px;
}

.task-card .assignee-avatar {
  width: 20px;
  height: 20px;
  font-size: 9px;
}

.task-card .assignee-name {
  font-size: 12px;
}

.add-task-card {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  padding: 1rem;
  border: 2px dashed var(--tp-border-strong);
  border-radius: 8px;
  color: var(--tp-muted);
  cursor: pointer;
  transition: all 0.2s;
  font-size: 14px;
  margin-top: auto;
}

.add-task-card:hover {
  border-color: var(--tp-accent);
  color: var(--tp-accent);
  background: var(--tp-tint);
}

.empty-state {
  text-align: center;
  color: var(--tp-text-faint);
  font-size: 14px;
  padding: 2rem 1rem;
  font-style: italic;
}

.err {
  color: #ef4444;
  text-align: center;
  padding: 3rem;
  font-size: 16px;
}

/* 响应式设计 */
@media (max-width: 768px) {
  .page-header { padding: 12px 16px 16px }
  .header-content { flex-direction: column; gap: 16px }
  .header-left, .header-stats { width: 100% }
  .header-stats { gap: 8px }
  .stat-item { padding: 8px 4px; min-width: 0 }
  .stat-number { font-size: 20px }
  .toolbar-card :deep(.el-card__body), .content-card :deep(.el-card__body) { padding: 12px }

  .toolbar-content {
    flex-direction: column;
    gap: 1rem;
    align-items: stretch;
  }
  
  .filter-row {
    display: grid;
    grid-template-columns: repeat(3, minmax(0,1fr));
    gap: 10px;
  }
  .filter-item { min-width:0; width:100% }
  .filter-item:first-child { grid-column:1 / -1 }
  @media (max-width:480px) {
    .filter-row { grid-template-columns: minmax(0, 1fr) }
  }
  .filter-icon { display:none }
  .filter-item :deep(.el-select), .search-input { min-width:0; width:100% }
  .list-pager :deep(.el-pagination) { flex-wrap:wrap; gap:6px }
  .task-card { overflow-wrap:anywhere }
  
  .kanban-board {
    flex-direction: column;
    gap: 1rem;
  }
  
  .kanban-column {
    min-width: auto;
  }
}

.load-error {
  margin-bottom: 10px;
  border-radius: 8px;
}
</style>
