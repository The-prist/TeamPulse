<template>
  <div class="kanban-container">
    <!-- 页面头部 -->
    <div class="page-header">
      <div class="header-content">
        <div class="header-left">
          <h1 class="page-title">我的看板</h1>
          <p class="page-subtitle">按团队查看任务，点击看板进入列表或分栏视图。</p>
        </div>
        <div class="header-stats">
          <div class="stat-item">
            <div class="stat-number">{{ list.length }}</div>
            <div class="stat-label">看板总数</div>
          </div>
          <div class="stat-item">
            <div class="stat-number">{{ activeKanbanCount }}</div>
            <div class="stat-label">有任务的看板</div>
          </div>
        </div>
      </div>
    </div>

    <el-card class="kanban-list-card" shadow="never">
      <div class="board-controls">
        <el-radio-group v-model="activeTab" aria-label="看板分类">
          <el-radio-button value="managed">我创建的 {{ managedList.length }}</el-radio-button>
          <el-radio-button value="joined">我参与的 {{ joinedList.length }}</el-radio-button>
        </el-radio-group>
        <el-button v-if="canCreate" type="primary" :icon="Plus" @click="openCreate">创建看板</el-button>
      </div>
      <div class="list-content">
        <el-skeleton v-if="loading" :rows="4" animated />
        <el-alert v-else-if="loadError" type="error" title="看板列表加载失败" :closable="false">
          <el-button link type="primary" @click="load">重新加载</el-button>
        </el-alert>
        <el-empty v-else-if="!visibleBoards.length"
          :description="activeTab === 'managed' ? '还没有自己创建的看板' : '还没有参与其他成员创建的看板'">
          <p v-if="canCreate">选择已加入的团队即可创建看板。团队成员可以一起推进任务。</p>
          <el-button link type="primary" @click="router.push('/u/teams')">查看我的团队</el-button>
        </el-empty>
        <div v-else class="kanban-grid">
          <div v-for="kanban in visibleBoards" :key="kanban.kanbanId" class="kanban-card" role="link" tabindex="0"
               @click="goToDetail(kanban.kanbanId)" @keydown.enter.prevent="goToDetail(kanban.kanbanId)" @keydown.space.prevent="goToDetail(kanban.kanbanId)">
            <div class="kanban-header">
              <h3 class="kanban-title">{{ kanban.kanbanName }}</h3>
              <el-tag size="small" :type="activeTab === 'managed' ? 'success' : 'info'">
                {{ activeTab === 'managed' ? '创建人' : '成员' }}
              </el-tag>
            </div>
            <p class="kanban-description">{{ kanban.description || '暂无描述' }}</p>
            <div class="kanban-meta">
              <div class="meta-item"><el-icon><Calendar /></el-icon>{{ formatDate(kanban.createdAt) }}</div>
              <div class="meta-item"><el-icon><User /></el-icon>
                <span>{{ teamNames.get(kanban.teamId) || '团队 #' + kanban.teamId }}</span>
              </div>
            </div>
            <div class="kanban-stats">
              <div class="stat">
                <span class="stat-number">{{ kanban.taskCount ?? 0 }}</span>
                <span class="stat-label">任务</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </el-card>
    <el-dialog v-model="showCreateDialog" title="创建看板" width="min(460px,94vw)" :close-on-click-modal="false">
      <el-alert v-if="teamError" type="error" title="团队列表加载失败" :closable="false">
        <el-button link @click="loadTeams">重新加载</el-button>
      </el-alert>
      <el-empty v-else-if="!teams.length && !teamsLoading" description="先创建或加入一个团队，再创建看板。">
        <el-button type="primary" @click="router.push('/u/teams')">前往我的团队</el-button>
      </el-empty>
      <el-form v-else label-position="top" :disabled="creating" v-loading="teamsLoading" @submit.prevent="createBoard">
        <el-form-item label="看板名称" required>
          <el-input v-model.trim="form.kanbanName" placeholder="请输入看板名称" maxlength="100" />
        </el-form-item>
        <el-form-item label="所属团队" required>
          <el-select v-model="form.teamId" filterable placeholder="请选择所属团队">
            <el-option v-for="t in teams" :key="t.teamId" :value="t.teamId" :label="t.teamName" />
          </el-select>
        </el-form-item>
        <el-form-item label="描述">
          <el-input v-model="form.description" type="textarea" :rows="3" maxlength="2000" placeholder="说明团队如何使用这个看板（可选）" />
        </el-form-item>
        <small>创建后会自动添加待办、进行中和已完成三列。</small>
      </el-form>
      <template #footer>
        <el-button :disabled="creating" @click="showCreateDialog=false">取消</el-button>
        <el-button v-if="!teamError && teams.length" type="primary" :loading="creating" @click="createBoard">确定</el-button>
      </template>
    </el-dialog>
  </div>
</template>
<script setup>
import { ref, reactive, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { kanbanApi, teamApi } from '@/api'
import { useAuthStore } from '@/stores/auth'
import { useListHistory } from '@/utils/listHistory'
import { Calendar, Plus, User } from '@element-plus/icons-vue'

const auth = useAuthStore()
const router = useRouter()
const canCreate = computed(() => auth.role !== 'auditor' && auth.hasPerm('kanban:view'))
const activeTab = ref('managed')
useListHistory({ activeTab })
const list = ref([])
const managedList = computed(() => list.value.filter(b => b.creatorId === auth.userId))
const joinedList = computed(() => list.value.filter(b => b.creatorId !== auth.userId))
const visibleBoards = computed(() => activeTab.value === 'managed' ? managedList.value : joinedList.value)
const activeKanbanCount = computed(() => list.value.filter(board => board.taskCount > 0).length)
const loading = ref(false)
const loadError = ref(false)
const teams = ref([])
const teamNames = computed(() => new Map(teams.value.map(t => [t.teamId, t.teamName])))
const teamsLoading = ref(false)
const teamError = ref(false)
const showCreateDialog = ref(false)
const creating = ref(false)
const form = reactive({ kanbanName: '', teamId: null, description: '' })

async function loadTeams() {
  teamsLoading.value = true
  teamError.value = false
  try {
    teams.value = await teamApi.my()
  } catch {
    teamError.value = true
  } finally {
    teamsLoading.value = false
  }
}

function openCreate() {
  Object.assign(form, { kanbanName: '', teamId: null, description: '' })
  showCreateDialog.value = true
  if (teamError.value || !teams.value.length) loadTeams()
}

async function createBoard() {
  if (creating.value || !canCreate.value || teamsLoading.value) return
  if (!form.kanbanName.trim()) return ElMessage.warning('请输入看板名称')
  if (!form.teamId) return ElMessage.warning('请选择所属团队')
  creating.value = true
  try {
    const { kanbanId } = await kanbanApi.create({ ...form })
    showCreateDialog.value = false
    activeTab.value = 'managed'
    ElMessage.success('已创建看板')
    goToDetail(kanbanId)
  } catch {
    // 保留表单以便修改或重试。
  } finally {
    creating.value = false
  }
}

// 跳转到看板详情
function goToDetail(kanbanId) {
  router.push(`/u/kanban/${kanbanId}`)
}

// 格式化日期
function formatDate(dateStr) {
  if (!dateStr) return '未知时间'
  const date = new Date(dateStr)
  const now = new Date()
  const diff = now - date
  const days = Math.floor(diff / (1000 * 60 * 60 * 24))
  
  if (days === 0) return '今天'
  if (days === 1) return '昨天'
  if (days < 7) return `${days}天前`
  if (days < 30) return `${Math.floor(days / 7)}周前`
  if (days < 365) return `${Math.floor(days / 30)}个月前`
  return `${Math.floor(days / 365)}年前`
}

async function load() {
  loading.value = true
  loadError.value = false
  try {
    list.value = await kanbanApi.my()
    if (!managedList.value.length && joinedList.value.length) activeTab.value = 'joined'
  } catch {
    loadError.value = true
  } finally {
    loading.value = false
  }
}
onMounted(() => { load(); loadTeams() })
</script>
<style scoped>
.board-controls { display:flex; flex-wrap:wrap; gap:12px; justify-content:space-between; align-items:center; margin-bottom:18px }
.board-controls .el-radio-group { display:flex; flex-wrap:nowrap }
.kanban-card:focus-visible { outline:3px solid var(--tp-accent); outline-offset:3px }
.kanban-title, .meta-item { overflow-wrap:anywhere }
@media (max-width:550px) {
  .board-controls :deep(.el-radio-button__inner) { padding:8px 9px; font-size:13px }
  .board-controls > .el-button { width:100% }
}
.kanban-container { min-width:0; padding-bottom:24px }
.page-header {
  padding:20px 24px; margin-bottom:16px; border:1px solid var(--tp-line);
  border-radius:14px; background:linear-gradient(112deg,var(--tp-surface) 20%,var(--tp-tint));
}
.header-content, .kanban-header, .kanban-meta, .meta-item, .stat { display:flex; align-items:center }
.header-content, .kanban-header { justify-content:space-between; gap:16px }
.header-left { min-width:0 }
.page-title { font-size:clamp(22px,2.1vw,30px); margin:0 0 8px; color:var(--tp-ink) }
.page-subtitle { text-wrap:pretty; font-size:14px; line-height:1.6; color:var(--tp-muted); margin:0 }
.header-stats { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:10px }
.stat-item {
  background:var(--tp-surface); border:1px solid var(--tp-line); padding:12px 16px;
  text-align:center; border-radius:10px
}
.stat-number { font-variant-numeric:tabular-nums; font-size:24px; font-weight:700; color:var(--tp-accent) }
.stat-label { font-size:13px; color:var(--tp-muted) }
.stat-item .stat-label { margin-top:4px }
.kanban-grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(min(100%,310px),1fr)); gap:14px }
.kanban-card {
  min-width:0; display:flex; flex-direction:column; gap:14px; padding:18px;
  background:var(--tp-surface); border:1px solid var(--tp-line);
  border-radius:12px; cursor:pointer; transition:border-color .15s, box-shadow .15s;
}
.kanban-card:hover, .kanban-card:focus-visible {
  border-color:var(--tp-accent); box-shadow:var(--tp-shadow-hover)
}
.kanban-title { text-wrap:balance; margin:0; font-size:17px; line-height:1.4; color:var(--tp-ink) }
.kanban-header { align-items:flex-start; gap:8px }
.kanban-header .el-tag { flex-shrink:0 }
.kanban-description {
  color:var(--tp-muted); font-size:14px; line-height:1.6; margin:0;
  overflow-wrap:anywhere; white-space:pre-line;
}
.kanban-meta { margin-top:auto; flex-wrap:wrap; gap:8px 14px; color:var(--tp-muted); font-size:13px }
.meta-item { min-width:0; gap:6px; line-height:1.4 }
.meta-item .el-icon { flex-shrink:0 }
.kanban-stats { padding-top:10px; border-top:1px solid var(--tp-line) }
.stat { gap:6px }
.stat .stat-number { font-size:18px }
@media (max-width:760px) {
  .page-header,.kanban-card { padding:14px }
  .header-content { flex-direction:column; align-items:stretch; gap:12px }
  .stat-item { padding:8px }
  .header-stats .stat-number { font-size:20px }
}
</style>
