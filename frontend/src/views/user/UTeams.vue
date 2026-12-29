<template>
  <div class="u-teams">
    <header class="teams-header">
      <h1>我的团队</h1>
      <el-button type="primary" :icon="Plus" @click="openCreateDialog">创建团队</el-button>
    </header>

    <!-- Teams Content -->
    <div class="teams-content">
      <div v-if="loading" class="loading-state">
        <el-skeleton v-for="i in 6" :key="i" animated>
          <template #template>
            <div class="team-card-skeleton">
              <el-skeleton-item variant="circle" style="width: 60px; height: 60px;" />
              <div class="skeleton-content">
                <el-skeleton-item variant="h3" style="width: 60%;" />
                <el-skeleton-item variant="text" style="width: 80%;" />
                <el-skeleton-item variant="text" style="width: 40%;" />
              </div>
            </div>
          </template>
        </el-skeleton>
      </div>

      <el-alert v-else-if="loadError" title="团队列表加载失败" type="error" :closable="false">
        <el-button link type="primary" @click="load">重新加载</el-button>
      </el-alert>
      <div v-else-if="managedTeams.length === 0 && joinedTeams.length === 0" class="empty-state">
        <div class="empty-icon">
          <el-icon><UserFilled /></el-icon>
        </div>
        <h3 class="empty-title">暂无团队</h3>
        <p class="empty-desc">可以创建自己的团队，或请负责人将你加入已有团队。</p>
      </div>

      <div v-else>
        <!-- 我管理的团队 -->
        <div v-if="managedTeams.length > 0" class="team-section">
          <div class="section-header">
            <h2 class="section-title">
              <el-icon><Star /></el-icon>
              我管理的团队
              <HelpTip label="团队概览" text="汇总你担任负责人的团队中可见的日程与日志。加入其他团队的资料和个人日程不会计入。"/>
            </h2>
            <div class="section-actions">
              <span class="section-count">{{ managedTeams.length }} 个</span>
              <el-button
                type="primary"
                size="small"
                @click="openAllTeamsOverview"
                class="overview-btn"
              >
                团队概览
              </el-button>
              <el-button
                type="primary" plain
                size="small"
                @click="openManagedSchedules"
                class="schedules-btn"
              >
                所有日程
              </el-button>
            </div>
          </div>
          <div class="teams-grid">
            <div
              v-for="team in managedTeams"
              :key="'managed-' + team.teamId"
              class="team-card leader-card"
              role="link" tabindex="0"
              @keyup.enter="$router.push('/u/teams/'+team.teamId)"
              @click="$router.push('/u/teams/'+team.teamId)"
            >
              <div class="team-avatar">
                <div class="avatar-bg leader-bg">
                  <span class="avatar-text">{{ getTeamInitial(team.teamName) }}</span>
                </div>
                <div class="role-badge leader-badge">管理者</div>
              </div>
              <div class="team-info">
                <h3 class="team-name">{{ team.teamName }}</h3>
                <p class="team-desc">{{ team.description || '暂无描述' }}</p>
                <div class="team-meta">
                  <span class="meta-item">
                    <el-icon><Calendar /></el-icon>
                    {{ formatDate(team.createdAt) }} 创建
                  </span>
                </div>
              </div>
              <div class="team-action">
                <el-icon class="action-icon"><ArrowRight /></el-icon>
              </div>
            </div>
          </div>
        </div>

        <!-- 我加入的团队 -->
        <div v-if="joinedTeams.length > 0" class="team-section">
          <div class="section-header">
            <h2 class="section-title">
              <el-icon><User /></el-icon>
              我加入的团队
            </h2>
            <span class="section-count">{{ joinedTeams.length }}个</span>
          </div>
          <div class="teams-grid">
            <div
              v-for="team in joinedTeams"
              :key="'joined-' + team.teamId"
              class="team-card member-card"
              role="link" tabindex="0"
              @keyup.enter="$router.push('/u/teams/'+team.teamId)"
              @click="$router.push('/u/teams/'+team.teamId)"
            >
              <div class="team-avatar">
                <div class="avatar-bg member-bg">
                  <span class="avatar-text">{{ getTeamInitial(team.teamName) }}</span>
                </div>
                <div class="role-badge member-badge">成员</div>
              </div>
              <div class="team-info">
                <h3 class="team-name">{{ team.teamName }}</h3>
                <p class="team-desc">{{ team.description || '暂无描述' }}</p>
                <div class="team-meta">
                  <span class="meta-item">
                    <el-icon><Calendar /></el-icon>
                    {{ formatDate(team.createdAt) }} 创建
                  </span>
                </div>
              </div>
              <div class="team-action">
                <el-icon class="action-icon"><ArrowRight /></el-icon>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- 创建团队对话框 -->
    <el-dialog v-model="createDialogVisible" title="创建团队" width="min(500px, 94vw)">
      <el-form :model="createForm" :rules="createRules" ref="createFormRef" label-width="80px">
        <el-form-item label="团队名称" prop="teamName">
          <el-input v-model="createForm.teamName" placeholder="请输入团队名称" />
        </el-form-item>
        <el-form-item label="团队描述" prop="description">
          <el-input
            v-model="createForm.description"
            type="textarea"
            :rows="3"
            placeholder="请输入团队描述"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <span class="dialog-footer">
          <el-button @click="createDialogVisible = false">取消</el-button>
          <el-button type="primary" @click="submitCreate" :loading="createLoading">
            创建
          </el-button>
        </span>
      </template>
    </el-dialog>

    <!-- 团队概览对话框 -->
    <el-dialog
      v-model="overviewDialogVisible"
      title="团队概况"
      width="min(1080px, 96vw)"
      @opened="initCharts"
      @closed="clearCharts"
      class="overview-dialog"
    >
      <el-alert v-if="overviewError" type="error" title="团队统计暂时无法读取" :closable="false">
        <el-button link @click="openAllTeamsOverview">重新加载</el-button>
      </el-alert>
      <div v-else class="overview-content" v-loading="overviewLoading">
        <!-- 统计卡片区域 -->
        <div class="stats-section">
          <div class="stats-grid">
            <div class="stat-card primary">
              <div class="stat-icon">
                <el-icon><UserFilled /></el-icon>
              </div>
              <div class="stat-info">
                <div class="stat-number">{{ overviewData.stats?.teamCount || 0 }}</div>
                <div class="stat-label">管理团队</div>
              </div>
            </div>
            <div class="stat-card success">
              <div class="stat-icon">
                <el-icon><Calendar /></el-icon>
              </div>
              <div class="stat-info">
                <div class="stat-number">{{ overviewData.stats?.scheduleCount || 0 }}</div>
                <div class="stat-label">总日程</div>
              </div>
            </div>
            <div class="stat-card warning">
              <div class="stat-icon">
                <el-icon><EditPen /></el-icon>
              </div>
              <div class="stat-info">
                <div class="stat-number">{{ overviewData.stats?.worklogCount ?? '—' }}</div>
                <div class="stat-label">工作日志</div>
              </div>
            </div>
            <div class="stat-card info">
              <div class="stat-icon">
                <el-icon><Star /></el-icon>
              </div>
              <div class="stat-info">
                <div class="stat-number">{{ completedRate }}%</div>
                <div class="stat-label">完成率</div>
              </div>
            </div>
          </div>
        </div>

        <!-- 内容区域 -->
        <div class="content-grid">
          <!-- 左侧：日程状态分布 -->
          <el-card class="content-card" shadow="never">
            <template #header>
              <div class="card-header">
                <span class="card-title">日程状态分布</span>
              </div>
            </template>
            <div class="status-distribution">
              <div class="status-item" v-for="(count, status) in overviewData.scheduleStatus" :key="status">
                <div class="status-info">
                  <el-tag :type="getStatusType(status)" size="small">{{ getStatusText(status) }}</el-tag>
                  <span class="status-count">{{ count }}</span>
                </div>
                <div class="status-bar">
                  <div
                    class="status-progress"
                    :class="status"
                    :style="{ width: getStatusPercentage(count) + '%' }"
                  ></div>
                </div>
              </div>
            </div>
          </el-card>

          <!-- 右侧：团队详情 -->
          <el-card class="content-card" shadow="never">
            <template #header>
              <div class="card-header">
                <span class="card-title">团队详情</span>
              </div>
            </template>
            <div class="team-details">
              <div
                v-for="team in overviewData.teamDetails"
                :key="team.teamId"
                class="team-detail-item"
              >
                <div class="team-info">
                  <div class="team-name">{{ team.teamName }}</div>
                  <div class="team-stats">
                    <span class="team-stat">
                      <el-icon><User /></el-icon>
                      {{ team.members }}人
                    </span>
                    <span class="team-stat">
                      <el-icon><Calendar /></el-icon>
                      {{ team.schedules }}个日程
                    </span>
                    <span class="team-stat">
                      <el-icon><EditPen /></el-icon>
                      {{ team.worklogs ?? '—' }} 条日志
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </el-card>
        </div>

        <!-- 底部：团队看板和图表分析 -->
        <div class="dashboard-section">
          <!-- 团队看板展示框 -->
          <el-card class="kanban-card" shadow="never">
            <template #header>
              <div class="card-header">
                <span class="card-title">团队日程汇总</span>
                <el-button link type="primary" :disabled="overviewLoading" @click="openAllTeamsOverview">
                  <el-icon><Refresh /></el-icon>
                  刷新
                </el-button>
              </div>
            </template>
            <div class="kanban-content">
              <div class="kanban-stats">
                <div class="kanban-stat-item">
                  <div class="stat-value">{{ kanbanData.totalTasks || 0 }}</div>
                  <div class="stat-label">总日程</div>
                </div>
                <div class="kanban-stat-item">
                  <div class="stat-value">{{ kanbanData.completedTasks || 0 }}</div>
                  <div class="stat-label">已完成</div>
                </div>
                <div class="kanban-stat-item">
                  <div class="stat-value">{{ kanbanData.inProgressTasks || 0 }}</div>
                  <div class="stat-label">进行中</div>
                </div>
                <div class="kanban-stat-item">
                  <div class="stat-value">{{ kanbanData.pendingTasks || 0 }}</div>
                  <div class="stat-label">待开始</div>
                </div>
              </div>
            </div>
          </el-card>
        </div>

        <!-- 图表分析区域 -->
        <div class="charts-section">
          <div class="charts-grid">
            <!-- 指派人任务分布饼状图 -->
            <el-card class="chart-card" shadow="never">
              <template #header>
                <div class="card-header">
                  <span class="card-title">各团队日程占比</span>
                </div>
              </template>
              <div class="chart-container">
                <div ref="assigneePieChart" class="pie-chart"></div>
              </div>
            </el-card>

            <!-- 团队成员完成任务折线图 -->
            <el-card class="chart-card" shadow="never">
              <template #header>
                <div class="card-header">
                  <span class="card-title">近 7 天新增日程</span>
                </div>
              </template>
              <div class="chart-container">
                <div ref="completionLineChart" class="line-chart"></div>
              </div>
            </el-card>
          </div>
        </div>

        <!-- 所有日程列表 -->
        <div class="schedules-section">
          <el-card class="schedules-card" shadow="never">
            <template #header>
              <div class="card-header">
                <span class="card-title">所有日程</span>
                <div class="header-actions">
                  <el-input
                    v-model="scheduleSearchText"
                    placeholder="搜索日程"
                    size="small"
                    style="width: 200px;"
                    clearable
                  >
                    <template #prefix>
                      <el-icon><Search /></el-icon>
                    </template>
                  </el-input>
                </div>
              </div>
            </template>
            <div class="schedules-list">
              <div
                v-for="schedule in filteredSchedules"
                :key="schedule.scheduleId"
                class="schedule-item"
              >
                <strong class="schedule-team">{{ schedule.teamName }}</strong>
            <div class="schedule-header">
                  <div class="schedule-title">{{ schedule.title }}</div>
                  <div class="schedule-tags">
                    <el-tag :type="getStatusType(schedule.status)" size="small">{{ getStatusText(schedule.status) }}</el-tag>
                    <el-tag :type="getPriorityType(schedule.priority)" size="small">{{ getPriorityText(schedule.priority) }}</el-tag>
                  </div>
                </div>
                <div class="schedule-content" v-if="schedule.content">
                  <span class="content-text">{{ schedule.content }}</span>
                </div>
                <div class="schedule-details">
                  <div class="schedule-time">
                    <el-icon><Calendar /></el-icon>
                    <span>{{ formatDateTime(schedule.startTime) }} - {{ formatDateTime(schedule.endTime) }}</span>
                  </div>
                  <div class="schedule-location" v-if="schedule.location">
                    <el-icon><LocationFilled /></el-icon>
                    <span>{{ schedule.location }}</span>
                  </div>
                  <div class="schedule-assignee" v-if="schedule.assigneeName">
                    <el-icon><Avatar /></el-icon>
                    <span>指派给：{{ schedule.assigneeName }}</span>
                  </div>
                  <div class="schedule-creator">
                     <el-icon><User /></el-icon>
                     <span>创建者：{{ schedule.creatorName }}</span>
                   </div>
                 </div>
                 <div class="schedule-meta">
                   <span class="meta-item">创建时间：{{ formatDateTime(schedule.createdAt) }}</span>
                   <span class="meta-item" v-if="schedule.updatedAt">更新时间：{{ formatDateTime(schedule.updatedAt) }}</span>
                   <span class="meta-item" v-if="schedule.remindTime">提醒时间：{{ formatDateTime(schedule.remindTime) }}</span>
                 </div>
               </div>
               <el-empty v-if="!filteredSchedules?.length" description="暂无日程数据" :image-size="60" />
             </div>
           </el-card>
         </div>

         <!-- 任务更新情况 -->
         <div class="updates-section">
           <el-card class="updates-card" shadow="never">
             <template #header>
               <div class="card-header">
                 <span class="card-title">最近创建的日程</span>
               </div>
             </template>
             <div class="updates-list">
               <div
                 v-for="update in taskUpdates"
                 :key="update.id"
                 class="update-item"
               >
                 <div class="update-avatar">
                   <el-avatar :size="32" :src="update.user?.avatar">
                     {{ update.user?.name?.charAt(0) }}
                   </el-avatar>
                 </div>
                 <div class="update-content">
                   <div class="update-header">
                     <span class="update-user">{{ update.user?.name }}</span>
                     <span class="update-action">{{ update.action }}</span>
                     <span class="update-target">{{ update.target }}</span>
                   </div>
                   <div class="update-time">{{ formatDateTime(update.time) }}</div>
                 </div>
                 <div class="update-status">
                   <el-tag :type="getStatusType(update.status)" size="small">
                     {{ getStatusText(update.status) }}
                   </el-tag>
                 </div>
               </div>
               <el-empty v-if="!taskUpdates?.length" description="暂无更新记录" :image-size="60" />
             </div>
           </el-card>
         </div>
      </div>
      <template #footer>
        <span class="dialog-footer">
          <el-button @click="overviewDialogVisible = false">关闭</el-button>
        </span>
      </template>
    </el-dialog>

    <!-- 管理团队日程对话框 -->
    <el-dialog
      v-model="managedSchedulesDialogVisible"
      title="所有管理团队日程"
      width="min(800px, 96vw)"
      :close-on-click-modal="false"
    >
      <el-alert v-if="managedError" type="error" title="团队日程暂时无法读取" :closable="false">
        <el-button link @click="openManagedSchedules">重新加载</el-button>
      </el-alert>
      <div v-else v-loading="managedSchedulesLoading" class="managed-schedules-content">
        <div v-if="!managedSchedulesLoading && managedSchedules.length === 0" class="empty-state">
          <el-empty description="暂无日程数据" :image-size="100" />
        </div>
        <div v-else class="schedules-list">
          <div
            v-for="schedule in managedSchedules"
            :key="schedule.scheduleId"
            class="schedule-item"
          >
            <strong class="schedule-team">{{ schedule.teamName }}</strong>
            <div class="schedule-header">
              <div class="schedule-title">
                <h4>{{ schedule.title }}</h4>
                <div class="schedule-tags">
                  <el-tag :type="getStatusType(schedule.status)" size="small">
                    {{ getStatusText(schedule.status) }}
                  </el-tag>
                  <el-tag :type="getPriorityType(schedule.priority)" size="small">
                    {{ getPriorityText(schedule.priority) }}
                  </el-tag>
                </div>
              </div>
            </div>
            <div class="schedule-content">
              <p v-if="schedule.content">{{ schedule.content }}</p>
              <div class="schedule-details">
                <div class="schedule-time">
                  <el-icon><Calendar /></el-icon>
                  <span>开始: {{ formatDateTime(schedule.startTime) }}</span>
                  <span v-if="schedule.endTime">结束: {{ formatDateTime(schedule.endTime) }}</span>
                </div>
                <div v-if="schedule.location" class="schedule-location">
                  <el-icon><LocationFilled /></el-icon>
                  <span>{{ schedule.location }}</span>
                </div>
                <div class="schedule-creator">
                  <el-icon><User /></el-icon>
                  <span>创建者: {{ schedule.creatorName }}</span>
                </div>
              </div>
              <div class="schedule-meta">
                <div class="meta-item">
                  <span>创建时间: {{ formatDateTime(schedule.createdAt) }}</span>
                </div>
                <div v-if="schedule.updatedAt" class="meta-item">
                  <span>更新时间: {{ formatDateTime(schedule.updatedAt) }}</span>
                </div>
                <div v-if="schedule.remindTime" class="meta-item">
                  <span>提醒时间: {{ formatDateTime(schedule.remindTime) }}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
      <template #footer>
        <span class="dialog-footer">
          <el-button @click="managedSchedulesDialogVisible = false">关闭</el-button>
        </span>
      </template>
    </el-dialog>
  </div>
</template>
<script setup>
import { ref, computed, onMounted, nextTick } from 'vue'
import { useAuthStore } from '@/stores/auth'
import { worklogApi, scheduleApi, teamApi } from '@/api'
import { ElMessage } from 'element-plus'
import { UserFilled, Calendar, ArrowRight, Star, User, Plus, LocationFilled, EditPen, Avatar, Refresh, Search } from '@element-plus/icons-vue'
import { drawPie, drawLines, useOverviewCharts } from '@/utils/useOverviewCharts'

const list = ref([])
const loading = ref(true)
const loadError = ref(false)

// 创建团队相关
const createDialogVisible = ref(false)
const createLoading = ref(false)
const createFormRef = ref()
const createForm = ref({
  teamName: '',
  description: ''
})

// 表单验证规则
const createRules = {
  teamName: [
    { required: true, message: '请输入团队名称', trigger: 'blur' },
    { min: 2, max: 50, message: '团队名称长度在 2 到 50 个字符', trigger: 'blur' }
  ]
}

// 团队概览相关
const overviewDialogVisible = ref(false)
const overviewLoading = ref(false)
const auth=useAuthStore()
const overviewError=ref(false), managedError=ref(false)
const overviewData = ref({
  stats: {
    teamCount: 0,
    scheduleCount: 0,
    worklogCount: 0
  },
  scheduleStatus: {},
  teamDetails: [],
  recentWorklogs: [],
  upcomingSchedules: []
})

// 管理团队日程相关
const managedSchedulesDialogVisible = ref(false)
const managedSchedulesLoading = ref(false)
const managedSchedules = ref([])

// 团队看板数据
const kanbanData = ref({
  totalTasks: 0,
  completedTasks: 0,
  inProgressTasks: 0,
  pendingTasks: 0
})

// 图表相关
const assigneePieChart = ref(null)
const completionLineChart = ref(null)
// 日程搜索
const scheduleSearchText = ref('')
const allSchedules = ref([])

// 任务更新记录
const taskUpdates = ref([])

// 计算属性：管理的团队（leader角色）
const managedTeams = computed(() => {
  return list.value.filter(team => team.role === 'leader')
})

// 计算属性：加入的团队（member角色）
const joinedTeams = computed(() => {
  return list.value.filter(team => team.role === 'member')
})

// 完成率计算
const completedRate = computed(() => {
  const statusData = overviewData.value.scheduleStatus || {}
  const total = Object.values(statusData).reduce((sum, count) => sum + (count || 0), 0)
  if (total === 0) return 0
  const completed = statusData.done || 0
  return Math.round((completed / total) * 100)
})

// 过滤后的日程列表
const filteredSchedules = computed(() => {
  if (!scheduleSearchText.value) {
    return allSchedules.value
  }
  const searchText = scheduleSearchText.value.toLowerCase()
  return allSchedules.value.filter(schedule =>
    schedule.title?.toLowerCase().includes(searchText) ||
    schedule.content?.toLowerCase().includes(searchText) ||
    schedule.teamName?.toLowerCase().includes(searchText) ||
    schedule.creatorName?.toLowerCase().includes(searchText)
  )
})

// 状态百分比计算
const getStatusPercentage = (count) => {
  const total = Object.values(overviewData.value.scheduleStatus).reduce((sum, c) => sum + (c || 0), 0)
  return total > 0 ? Math.round((count / total) * 100) : 0
}

// 获取团队名称首字母
function getTeamInitial(teamName) {
  if (!teamName) return 'T'
  return teamName.charAt(0).toUpperCase()
}

// 格式化日期
function formatDate(dateStr) {
  if (!dateStr) return '未知'
  const date = new Date(dateStr)
  return date.toLocaleDateString('zh-CN')
}

async function load() {
  try {
    loading.value = true
    loadError.value = false
    // GET /team/my 返回当前登录人参与的团队数组，并自带 myRole（leader/member），
    // 因此不需要再为每个团队查询一次成员角色
    const teams = await teamApi.my()
    list.value = (Array.isArray(teams) ? teams : []).map((team) => ({
      ...team,
      role: team.myRole === 'leader' ? 'leader' : 'member'
    }))
  } catch (e) {
    loadError.value = true
  } finally {
    loading.value = false
  }
}

// 打开创建团队对话框
function openCreateDialog() {
  createFormRef.value?.clearValidate()
  createDialogVisible.value = true
  // 重置表单
  createForm.value = {
    teamName: '',
    description: ''
  }
}

// 提交创建团队
async function submitCreate() {
  if (!createFormRef.value || createLoading.value) return
  createLoading.value = true
  try {
    createForm.value.teamName = createForm.value.teamName.trim()
    if (!await createFormRef.value.validate().catch(() => false)) return

    // POST /team，返回 { teamId }；创建人由后端从 JWT 取并自动成为 leader
    await teamApi.create({
      teamName: createForm.value.teamName,
      description: createForm.value.description
    })

    ElMessage.success('团队创建成功')
    createDialogVisible.value = false
    // 重新加载团队列表
    await load()
  } catch {
    // 请求错误已由拦截器提示，保留表单以便修正。
  } finally {
    createLoading.value = false
  }
}

// 仅按当前用户管理的团队取可见数据，避免个人日程混入。最多并行三个团队。
async function readManagedTeams(includeLogs=false) {
  const result=[]
  const readTeam=async team=>{
    const {teamId}=team
    const schedules=[]
    let page=1
    while(true){
      const response=await scheduleApi.page({teamId,page,size:200})
      const rows=response?.records||[]
      schedules.push(...rows.filter(row=>String(row.teamId)===String(teamId)))
      if(!rows.length || page*200>=Number(response.total||0))break
      page++
    }
    const worklogs=includeLogs&&auth.hasPerm('worklog:view')
      ? Number((await worklogApi.page({teamId,page:1,size:1})).total) : null
    return {...team,members:team.memberCount??'—',schedules:schedules.length,rows:schedules,worklogs}
  }
  const teams=managedTeams.value
  for(let i=0;i<teams.length;i+=3)result.push(...await Promise.all(teams.slice(i,i+3).map(readTeam)))
  return result
}
const orderSchedules=teams=>teams.flatMap(team=>team.rows).sort((a,b)=>String(b.startTime).localeCompare(String(a.startTime)))

async function openAllTeamsOverview() {
  if(overviewLoading.value)return
  if(!overviewDialogVisible.value)scheduleSearchText.value=''
  overviewDialogVisible.value=true
  overviewLoading.value=true
  overviewError.value=false
  try {
    const details=await readManagedTeams(true)
    const schedules=orderSchedules(details)
    const scheduleStatus={todo:0,doing:0,done:0,canceled:0}
    for(const s of schedules)if(Object.hasOwn(scheduleStatus,s.status))scheduleStatus[s.status]++
    overviewData.value={
      stats:{
        teamCount:details.length,
        scheduleCount:schedules.length,
        worklogCount:auth.hasPerm('worklog:view')?details.reduce((n,t)=>n+t.worklogs,0):null
      },
      scheduleStatus,teamDetails:details
    }
    allSchedules.value=schedules
    kanbanData.value={
      totalTasks:schedules.length,completedTasks:scheduleStatus.done,
      inProgressTasks:scheduleStatus.doing,pendingTasks:scheduleStatus.todo
    }
    taskUpdates.value=schedules.filter(s=>s.createdAt)
      .sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt))).slice(0,5)
      .map(s=>({id:s.scheduleId,user:{name:s.creatorName||'未知用户'},action:'创建了日程',target:s.title,time:s.createdAt,status:s.status}))
    await nextTick()
    if(overviewDialogVisible.value)initCharts()
  } catch {
    clearCharts()
    overviewError.value=true
  } finally {
    overviewLoading.value=false
  }
}
async function openManagedSchedules(){
  if(managedSchedulesLoading.value)return
  managedSchedulesDialogVisible.value=true
  managedSchedulesLoading.value=true
  managedError.value=false
  try{
    managedSchedules.value=orderSchedules(await readManagedTeams())
  }catch{
    managedError.value=true
  }finally{
    managedSchedulesLoading.value=false
  }
}

// 格式化日期时间
function formatDateTime(dateStr) {
  if (!dateStr) return '未知'
  const date = new Date(dateStr)
  return date.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  })
}

// 获取状态类型
function getStatusType(status) {
  switch (status) {
    case 'done': return 'success'
    case 'doing': return 'warning'
    case 'todo': return 'info'
    case 'canceled': return 'danger'
    default: return 'info'
  }
}

// 获取状态文本
function getStatusText(status) {
  switch (status) {
    case 'done': return '已完成'
    case 'doing': return '进行中'
    case 'todo': return '待开始'
    case 'canceled': return '已取消'
    default: return '未知'
  }
}

// 获取优先级类型
function getPriorityType(priority) {
  switch (priority) {
    case 'high': return 'danger'
    case 'medium': return 'warning'
    case 'low': return 'success'
    default: return 'info'
  }
}

// 获取优先级文本
function getPriorityText(priority) {
  switch (priority) {
    case 'high': return '高优先级'
    case 'medium': return '中优先级'
    case 'low': return '低优先级'
    default: return '普通'
  }
}

// 初始化图表
const {observeCharts,clearCharts}=useOverviewCharts(assigneePieChart,completionLineChart,initCharts)

function initCharts(){
  if(!assigneePieChart.value?.clientWidth||!completionLineChart.value)return
  const data=overviewData.value.teamDetails.filter(t=>t.schedules>0)
    .map(t=>({name:t.teamName,value:t.schedules}))
  drawPie(assigneePieChart.value,'日程数量',data)
  const dates=[], counts=[]
  for(let i=6;i>=0;i--){
    const date=new Date()
    date.setDate(date.getDate()-i)
    dates.push((date.getMonth()+1)+'/'+date.getDate())
    counts.push(allSchedules.value.filter(s=>s.createdAt && new Date(s.createdAt).toDateString()===date.toDateString()).length)
  }
  drawLines(completionLineChart.value,dates,[{name:'新增日程',data:counts}])
  observeCharts()
}

onMounted(load)
</script>
<style scoped>
.u-teams{max-width:1240px;margin:0 auto;color:var(--tp-ink);min-width:0}
.teams-header,.section-header,.section-title,.section-actions,.team-card,.team-card-skeleton,.team-meta,.meta-item,.card-header,
.stat-card,.status-item,.status-info,.team-stats,.team-stat,.schedule-header,.schedule-tags,.schedule-details>div,
.schedule-meta,.schedule-title,.update-item,.update-header{display:flex;align-items:center;gap:8px}
.teams-header,.section-header,.card-header,.schedule-header,.schedule-title{justify-content:space-between;flex-wrap:wrap}
.teams-header h1{font-size:24px;line-height:1.5;font-weight:650;margin:0}
.team-section{margin-top:24px}
.section-header{margin-bottom:12px}
.section-title{font-size:17px;margin:0;line-height:1.5;color:var(--tp-ink)}
.section-actions{flex-wrap:wrap}
.section-actions .el-button{margin:0;min-height:30px}
.section-title>.el-icon{color:var(--tp-accent)}
.section-count,.role-badge{font-size:12px;color:var(--tp-muted)}
.loading-state,.teams-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(320px,100%),1fr));gap:14px}
.team-card,.team-card-skeleton{min-width:0;gap:15px;border-radius:12px;padding:18px;border:1px solid var(--tp-line);background:var(--tp-surface)}
.team-card{cursor:pointer}
.team-card:hover,.team-card:focus-visible{border-color:var(--tp-accent);box-shadow:var(--tp-shadow-hover)}
.team-avatar{text-align:center;flex:none}
.avatar-bg{width:46px;height:46px;border-radius:14px;background:var(--tp-tint);color:var(--tp-accent);display:grid;place-items:center;font-size:20px;font-weight:650}
.leader-bg{background:#125b50;color:white}
.role-badge{margin-top:5px}
.skeleton-content,.team-info,.update-content{flex:1;min-width:0;overflow-wrap:anywhere}
.team-name{font-weight:600;font-size:15px;margin:0 0 6px}
.team-desc{margin:0 0 8px;line-height:1.55;color:var(--tp-muted);font-size:13px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.team-meta,.team-stats,.schedule-meta,.update-time{font-size:12px;color:var(--tp-muted)}
.team-action{color:var(--tp-accent)}
.meta-item,.team-stat{gap:5px}
.empty-state{max-width:360px;padding:50px 18px;margin:auto;text-align:center;font-size:14px;color:var(--tp-muted)}
.empty-title{color:var(--tp-ink)}
.empty-icon{font-size:32px;color:var(--tp-accent)}
.overview-content,.managed-schedules-content{overflow-wrap:anywhere;min-width:0;color:var(--tp-ink)}
.overview-content{display:grid;gap:14px;grid-template-columns:minmax(0,1fr)}
.stats-grid,.kanban-stats,.content-grid,.charts-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}
.content-grid,.charts-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
.content-grid>*,.charts-grid>*,.schedule-content,.stat-info,.header-actions{min-width:0}
.stat-card,.kanban-stat-item{background:var(--tp-bg-subtle);padding:12px;border-radius:8px}
.stat-icon{font-size:22px;color:var(--tp-accent)}
.stat-number,.stat-value{font-size:22px;font-weight:650;line-height:1.35}
.stat-label{font-size:13px;color:var(--tp-muted);margin-top:3px}
.card-title{font-size:15px;font-weight:600}
.status-distribution,.team-details,.schedules-list,.updates-list{display:grid;grid-template-columns:minmax(0,1fr);gap:10px}
.status-info{justify-content:space-between;gap:12px;min-width:95px}
.status-bar{flex:1;height:8px;background:var(--tp-bg-subtle);border-radius:6px;overflow:hidden}
.status-progress{height:100%;background:var(--tp-muted)}
.status-progress.doing{background:var(--tp-amber)}
.status-progress.done{background:var(--tp-accent)}
.status-progress.canceled{background:var(--el-color-danger)}
.team-stats,.schedule-meta,.schedule-details>div,.update-header{flex-wrap:wrap}
.team-details{max-height:240px;overflow:auto}
.team-detail-item+.team-detail-item{border-top:1px solid var(--tp-line);padding-top:10px}
.pie-chart,.line-chart{height:245px;width:100%;min-width:0}
.schedules-list{max-height:min(62dvh,490px);overflow:auto}
.schedule-item,.update-item{padding:12px;background:var(--tp-bg-subtle);border-radius:8px}
.schedule-team{display:block;font-size:13px;color:var(--tp-accent);margin-bottom:4px}
.schedule-title,.schedule-title h4{font-size:15px;font-weight:600;margin:0;line-height:1.5}
.schedule-content,.schedule-details{font-size:13px;line-height:1.5;margin-top:6px}
.schedule-content>p{margin:0}
.schedule-details{display:grid;gap:5px;color:var(--tp-muted)}
.schedule-meta{border-top:1px solid var(--tp-line);margin-top:10px;padding-top:8px}
.update-item{font-size:14px;line-height:1.6}
.update-header{gap:3px 5px}
.update-action{color:var(--tp-accent)}
.update-user{font-weight:600}
@media(max-width:880px){
  .content-grid,.charts-grid{grid-template-columns:minmax(0,1fr)}
  .stats-grid,.kanban-stats{grid-template-columns:repeat(2,minmax(0,1fr))}
}
@media(max-width:540px){
  .teams-header h1{font-size:21px}
  .section-title{font-size:16px}
  .section-actions{width:100%}
  .section-count{margin-right:auto}
  .team-card{padding:14px;gap:12px}
  .stat-icon{display:none}
  .stat-number,.stat-value{font-size:21px}
  .schedule-tags{flex-wrap:wrap}
  .header-actions{width:100%}
  .header-actions :deep(.el-input){width:100%!important}
  .update-avatar{display:none}
  .update-item{align-items:flex-start}
  .role-badge{font-size:12px}
}
</style>
