<template>
  <div class="admin-page">
    <div class="page-header">
      <h1 class="page-title">团队管理</h1>
      <p class="page-subtitle">查看团队信息，按名称或描述查找团队。</p>
    </div>
    
    <el-card class="content-card" shadow="never">
      <template #header>
        <div class="card-header">
          <span class="card-title">团队列表</span>
          <form class="search-box" @submit.prevent="onSearch">
            <el-input v-model="keyword" placeholder="搜索团队名称/描述" aria-label="搜索团队" clearable @clear="onSearch" />
            <el-button native-type="submit" :loading="loading">搜索</el-button>
          </form>
          <el-button type="primary" @click="openCreate" v-if="auth.hasPerm('team:manage')">新增团队</el-button>
        </div>
      </template>
      <!-- 加载失败与「没有数据」要能区分，否则用户会误以为真的没有数据 -->
      <el-alert
        v-if="loadError"
        type="error"
        :closable="false"
        show-icon
        class="load-error"
        title="数据加载失败：网络或后端异常，当前显示的可能不是最新数据"
      >
        <el-button size="small" type="primary" link :loading="loading" @click="load">重新加载</el-button>
      </el-alert>
      <el-table :data="teams" v-loading="loading" @sort-change="onSortChange">
        <el-table-column prop="teamId" label="#" width="80" />
        <el-table-column prop="teamName" label="团队名称" min-width="156" sortable="custom" />
        <el-table-column prop="description" label="描述" min-width="180" sortable="custom" />
        <el-table-column prop="creatorId" label="创建者" width="120" sortable="custom">
          <template #default="{ row }">
            {{ getUserName(row.creatorId) }}
          </template>
        </el-table-column>
        <el-table-column prop="createdAt" label="创建时间" width="180" sortable="custom">
          <template #default="{ row }">
            {{ formatDateTime(row.createdAt) }}
          </template>
        </el-table-column>
        <el-table-column v-if="auth.hasPerm('team:manage')" label="操作" width="144">
          <template #default="{ row }">
            <el-button link type="primary" @click="openEdit(row)" v-if="auth.hasPerm('team:manage')">编辑</el-button>
            <el-popconfirm title="确认删除该团队吗？" @confirm="remove(row)" v-if="auth.hasPerm('team:manage')">
              <template #reference>
                <el-button link type="danger">删除</el-button>
              </template>
            </el-popconfirm>
          </template>
        </el-table-column>
        <template #empty>
          <el-empty :description="keyword ? '没有匹配的团队，请尝试其他关键词' : '暂无团队'">
            <el-button type="primary" @click="openCreate" v-if="auth.hasPerm('team:manage')">去创建</el-button>
          </el-empty>
        </template>
      </el-table>
      <el-pagination v-if="total > pageSize" v-model:current-page="currentPage"
        :page-size="pageSize" :total="total" :pager-count="5" layout="prev, pager, next"
        @current-change="load" />
    </el-card>

    <el-drawer v-model="drawer.visible" :title="drawer.title" size="min(820px, 100vw)" @close="invalidateMembers"
      :show-close="!saving" :close-on-click-modal="!saving" :close-on-press-escape="!saving">
      <el-tabs v-model="activeTab" type="border-card">
        <el-tab-pane label="基本信息" name="basic">
          <el-form :model="form" label-position="top">
            <el-form-item label="团队名称"><el-input v-model="form.teamName" /></el-form-item>
            <el-form-item label="描述"><el-input v-model="form.description" type="textarea" :rows="3" /></el-form-item>
          </el-form>
        </el-tab-pane>
        <el-tab-pane label="成员管理" name="members" v-if="form.teamId">
          <div class="member-management">
            <div class="member-toolbar">
              <el-button type="primary" size="small" :disabled="membersLoading" @click="openAddMember" v-if="auth.hasPerm('team:manage')">添加成员</el-button>
            </div>
            <el-alert v-if="memberError" type="error" :closable="false" title="加载成员失败，请重试" show-icon>
              <el-button link type="primary" @click="loadMembers(form.teamId)">重新加载</el-button>
            </el-alert>
            <el-table v-else :data="members" size="small" style="width: 100%; margin-top: 16px" v-loading="membersLoading">
              <template #empty>
                <el-empty description="暂无成员" />
              </template>
              <el-table-column prop="userId" label="用户编号" width="80" />
              <el-table-column label="姓名" min-width="140">
                <template #default="{ row }">
                  {{ row.nickname || row.username || ('用户 #' + row.userId) }}
                </template>
              </el-table-column>
              <el-table-column prop="teamRole" label="角色" width="120">
                <template #default="{ row }">
                  <el-tag :type="row.teamRole === 'leader' ? 'danger' : 'primary'">{{ getRoleText(row.teamRole) }}</el-tag>
                </template>
              </el-table-column>
              <el-table-column prop="joinTime" label="加入时间" width="180" />
              <el-table-column label="操作" width="186">
                <template #header>操作<HelpTip label="成员管理" text="团队须至少保留一名负责人。先将其他成员设为团队领导，再调整原负责人的角色或移除。"/></template>
                <template #default="{ row }">
                  <el-button size="small" :disabled="memberSaving || onlyLeader(row)" @click="editMemberRole(row)" v-if="auth.hasPerm('team:manage')">修改角色</el-button>
                  <el-popconfirm title="确认移除该成员吗？" @confirm="removeMember(row)" v-if="auth.hasPerm('team:manage')">
                    <template #reference>
                      <el-button size="small" type="danger" :disabled="memberSaving || onlyLeader(row)">移除</el-button>
                    </template>
                  </el-popconfirm>
                </template>
              </el-table-column>
            </el-table>
          </div>
        </el-tab-pane>
      </el-tabs>
      <template #footer>
        <div style="flex: 1; text-align: right">
          <el-button :disabled="saving" @click="drawer.visible=false">取消</el-button>
          <el-button type="primary" :loading="saving" @click="submit" v-if="activeTab === 'basic'">保存</el-button>
        </div>
      </template>
    </el-drawer>

    <!-- 添加成员对话框 -->
    <el-dialog v-model="memberDialog.visible" title="添加成员" width="400px">
      <el-form :model="memberForm" label-width="80px">
        <el-form-item label="选择成员">
          <el-select v-if="!memberOptionsFailed" v-model="memberForm.userId" filterable clearable
            placeholder="搜索用户名、姓名或编号" :loading="optionsLoading" no-data-text="没有可添加的成员">
            <el-option v-for="person in memberOptions" :key="person.userId" :value="person.userId"
              :label="[person.nickname, person.username, '#' + person.userId].filter(Boolean).join(' / ')" />
          </el-select>
          <el-input v-else v-model="memberForm.userId" placeholder="列表加载失败，请输入用户编号" inputmode="numeric" />
        </el-form-item>
        <el-form-item label="角色">
          <el-select v-model="memberForm.role" placeholder="请选择角色" style="width: 100%">
            <el-option label="普通成员" value="member" />
            <el-option label="团队领导" value="leader" />
          </el-select>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="memberDialog.visible = false">取消</el-button>
        <el-button type="primary" :loading="memberSaving" @click="addMember" :disabled="optionsLoading || !memberForm.userId">确定</el-button>
      </template>
    </el-dialog>

    <!-- 修改角色对话框 -->
    <el-dialog v-model="roleDialog.visible" title="修改角色" width="400px">
      <el-form :model="roleForm" label-width="80px">
        <el-form-item label="用户">
          <el-input v-model="roleForm.userName" disabled />
        </el-form-item>
        <el-form-item label="角色">
          <el-select v-model="roleForm.role" placeholder="请选择角色" style="width: 100%">
            <el-option label="普通成员" value="member" />
            <el-option label="团队领导" value="leader" />
          </el-select>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="roleDialog.visible = false">取消</el-button>
        <el-button type="primary" :loading="memberSaving" @click="updateMemberRole">确定</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, reactive, onMounted, onBeforeUnmount } from 'vue'
import { ElMessage } from 'element-plus'
import { teamApi, userApi } from '@/api'
import { useAuthStore } from '@/stores/auth'

const auth = useAuthStore()
const teams = ref([])
const keyword = ref('')
const sort = reactive({ sort: 'teamId', order: 'descending' })
const currentPage = ref(1)
const pageSize = 20
const total = ref(0)
const saving = ref(false)
const memberSaving = ref(false)
const drawer = reactive({ visible: false, title: '' })
const form = reactive({ teamId: null, teamName: '', description: '' })
const loading = ref(false)
// 加载失败与「没有数据」是两件事，用独立标志驱动告警与重试
const loadError = ref(false)
const activeTab = ref('basic')

// 用户映射
const userMap = ref(new Map())

// 成员管理相关数据
const members = ref([])
const membersLoading = ref(false)
const memberError = ref(false)
let memberRequest = 0
function invalidateMembers() {
  memberRequest++
  membersLoading.value = false
  memberError.value = false
}
onBeforeUnmount(invalidateMembers)
const memberDialog = reactive({ visible: false })
const memberForm = reactive({ userId: '', role: 'member' })
const roleDialog = reactive({ visible: false })
const roleForm = reactive({ userId: '', userName: '', role: '' })

// 格式化时间显示
function formatDateTime(dateTime) {
  if (!dateTime) return '-'
  const date = new Date(dateTime)
  if (isNaN(date.getTime())) return dateTime
  return date.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  })
}

// 获取用户信息
async function loadUserInfo(userIds) {
  if (!auth.hasPerm('user:view')) return
  if (!userIds || userIds.length === 0) return
  
  try {
    // 过滤掉已经获取过的用户ID
    const newUserIds = userIds.filter(id => !userMap.value.has(id))
    if (newUserIds.length === 0) return
    
    // 批量只读取下拉选项中的公开展示字段
    const allUsers = await userApi.options()
    // 过滤出需要的用户
    const userList = allUsers.filter(user => newUserIds.includes(user.userId))
    
    // 更新用户映射
    userList.forEach(user => {
      if (user.userId) {
        userMap.value.set(user.userId, {
          username: user.username,
          nickname: user.nickname
        })
      }
    })
  } catch (e) {
    console.warn('获取用户信息失败:', e)
  }
}

// 根据用户ID获取用户名
function getUserName(creatorId) {
  if (!creatorId) return '-'
  const user = userMap.value.get(creatorId)
  return user ? (user.nickname || user.username || creatorId) : creatorId
}

let sequence = 0
async function load() {
  const request = ++sequence
  loading.value = true
  loadError.value = false
  try {
    if (!auth.user?.userId) {
      ElMessage.error('请先登录')
      teams.value = []
      return
    }

    // 有 team:view 权限走分页接口（后端按数据范围过滤）；否则退回「我参与的团队」
    let records = []
    if (auth.hasPerm('team:view')) {
      const page = await teamApi.page({ keyword: keyword.value.trim(), page: currentPage.value, size: pageSize, ...sort })
      if (request !== sequence) return
      total.value = Number(page?.total || 0)
      records = page?.records || []
      if (!records.length && currentPage.value > 1) {
        currentPage.value = Math.max(1, Math.ceil(total.value / pageSize))
        return load()
      }
    } else {
      records = (await teamApi.my()) || []
    }
    teams.value = Array.isArray(records) ? records : []

    // 获取所有创建者的用户信息
    const creatorIds = [...new Set(teams.value.map(team => team.creatorId).filter(Boolean))]
    if (creatorIds.length > 0) {
      await loadUserInfo(creatorIds)
    }
  } catch {
    if (request !== sequence) return
    loadError.value = true
    teams.value = []
    total.value = 0
  } finally {
    if (request === sequence) loading.value = false
  }
}

function onSearch() {
  currentPage.value = 1
  load()
}

function onSortChange({ prop, order }) {
  sort.sort = order ? prop : 'teamId'
  sort.order = order || 'descending'
  onSearch()
}

function openCreate() {
  invalidateMembers()
  Object.assign(form, { teamId: null, teamName: '', description: '' })
  drawer.title = '新增团队'
  activeTab.value = 'basic'
  members.value = []
  drawer.visible = true
}

function openEdit(row) {
  invalidateMembers()
  Object.assign(form, row)
  members.value = []
  drawer.title = '编辑团队'
  activeTab.value = 'basic'
  drawer.visible = true
  // 如果是编辑现有团队，加载成员数据
  if (row.teamId) {
    loadMembers(row.teamId)
  }
}

async function submit() {
  if (saving.value) return
  if (!form.teamName.trim()) return ElMessage.warning('请输入团队名称')
  form.teamName = form.teamName.trim()
  saving.value = true
  try {
    if (!auth.user?.userId) {
      ElMessage.error('请先登录')
      return
    }
    
    if (form.teamId) {
      // PUT /team/{teamId}
      await teamApi.update(form.teamId, {
        teamName: form.teamName,
        description: form.description
      })
      ElMessage.success('更新成功')
    } else {
      // POST /team，返回 { teamId }；创建人由后端从 JWT 取并自动成为 leader
      const response = await teamApi.create({
        teamName: form.teamName,
        description: form.description
      })
      if (response?.teamId) {
        form.teamId = response.teamId
      }
      ElMessage.success('创建成功')
    }
    drawer.visible = false
    await load()
  } catch (e) {
    // 服务已提示错误，保留抽屉。
  } finally {
    saving.value = false
  }
}

async function remove(row) {
  try {
    await teamApi.remove(row.teamId)
    ElMessage.success('删除成功')
    await load()
  } catch (e) {
    ElMessage.error('删除失败：' + (e.message || ''))
  }
}

// 成员管理相关方法
async function loadMembers(teamId) {
  const request = ++memberRequest
  membersLoading.value = true
  memberError.value = false
  try {
    const list = await teamApi.members(teamId, { silent: true })
    if (request === memberRequest) members.value = Array.isArray(list) ? list : []
  } catch {
    if (request === memberRequest) memberError.value = true
  } finally {
    if (request === memberRequest) membersLoading.value = false
  }
}

const optionsLoading = ref(false)
const memberOptionsFailed = ref(false)
const memberOptions = ref([])
async function openAddMember() {
  Object.assign(memberForm, { userId: '', role: 'member' })
  memberDialog.visible = true
  memberOptions.value = []
  memberOptionsFailed.value = false
  optionsLoading.value = true
  try {
    const people = await userApi.options()
    const present = new Set(members.value.map(member => member.userId))
    memberOptions.value = people.filter(person => !present.has(person.userId))
  } catch {
    memberOptionsFailed.value = true
  } finally {
    optionsLoading.value = false
  }
}

function onlyLeader(row) {
  return row.teamRole === 'leader' && members.value.filter(m => m.teamRole === 'leader').length === 1
}

async function addMember() {
  if (!memberForm.userId || !Number.isSafeInteger(Number(memberForm.userId))) {
    ElMessage.warning('请选择要添加的成员')
    return
  }
  if (memberSaving.value) return
  memberSaving.value = true
  try {
    // POST /team/{teamId}/members
    await teamApi.addMember(form.teamId, {
      userId: Number(memberForm.userId),
      teamRole: memberForm.role
    })
    ElMessage.success('添加成员成功')
    memberDialog.visible = false
    await loadMembers(form.teamId)
  } catch {
    // 由拦截器显示具体业务提示。
  } finally {
    memberSaving.value = false
  }
}

function editMemberRole(row) {
  Object.assign(roleForm, {
    userId: row.userId,
    userName: row.nickname || row.username || row.userId,
    role: row.teamRole
  })
  roleDialog.visible = true
}

async function updateMemberRole() {
  if (memberSaving.value) return
  memberSaving.value = true
  try {
    // PUT /team/{teamId}/members/{userId}/role，请求体只有 teamRole
    await teamApi.updateMemberRole(form.teamId, roleForm.userId, roleForm.role)
    ElMessage.success('修改角色成功')
    roleDialog.visible = false
    await loadMembers(form.teamId)
  } catch {
    // 由拦截器显示具体业务提示。
  } finally {
    memberSaving.value = false
  }
}

async function removeMember(row) {
  if (memberSaving.value) return
  memberSaving.value = true
  try {
    // DELETE /team/{teamId}/members/{userId}
    await teamApi.removeMember(form.teamId, row.userId)
    ElMessage.success('移除成员成功')
    await loadMembers(form.teamId)
  } catch {
    // 由拦截器显示具体业务提示。
  } finally {
    memberSaving.value = false
  }
}

function getRoleText(role) {
  return role === 'leader' ? '团队领导' : '普通成员'
}

onMounted(load)
</script>

<style scoped>
.admin-page { min-width: 0; }
.page-header { margin: 0 0 18px; }
.page-title { color: var(--tp-ink); font-size: 22px; font-weight: 650; margin: 0; }
.page-subtitle { color: var(--tp-muted); font-size: 14px; margin: 6px 0 0; line-height: 1.6; }
.content-card { container: directory / inline-size; }
.card-header {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 12px;
}
.card-title { font-size: 16px; font-weight: 600; color: var(--tp-ink); white-space: nowrap; }
.search-box { width: min(100%, 360px); justify-self: end; min-width: 0; display: flex; gap: 8px; }
.search-box .el-input { flex: 1; min-width: 0; }
.card-header .el-button { margin: 0; }
.load-error { margin-bottom: 10px; }
@container directory (max-width: 600px) {
  .card-header { grid-template-columns: minmax(0, 1fr) auto; }
  .search-box { grid-column: 1 / -1; grid-row: 2; width: 100%; }
  .card-header .el-button { min-height: 36px; }
}
@media (max-width: 600px) {
  .page-header { margin-bottom: 12px; }
  .page-title { font-size: 19px; }
  .page-subtitle { font-size: 13px; }
}
.member-management { min-width: 0; }
.member-toolbar { display: flex; flex-wrap: wrap; gap: 8px; }
.member-toolbar .el-button { min-height: 32px; }
</style>
