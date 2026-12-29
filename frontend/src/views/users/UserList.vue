<template>
  <div class="admin-page">
    <div class="page-header">
      <h1 class="page-title">用户管理</h1>
      <p class="page-subtitle">查看成员的部门、角色和账号状态。</p>
    </div>
    
    <el-card class="content-card" shadow="never">
      <template #header>
        <div class="card-header">
          <span class="card-title">用户列表</span>
          <form class="search-box" @submit.prevent="onSearch">
            <el-input v-model="keyword" placeholder="搜索用户名/邮箱/昵称" aria-label="搜索用户" clearable @clear="onSearch" />
            <el-button native-type="submit" :loading="loading">搜索</el-button>
          </form>
          <el-button type="primary" @click="openCreate" v-if="auth.hasPerm('user:manage')">新增用户</el-button>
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
  <el-table :data="users" size="small" style="width: 100%" :row-key="row => row.userId" v-loading="loading">
        <template #empty>
          <el-empty :description="keyword ? '没有匹配的用户，请尝试其他关键词' : '暂无用户'" />
        </template>
        <el-table-column prop="username" label="账号" width="120" />
        <el-table-column prop="nickname" label="姓名" width="110" />
        <el-table-column prop="employeeNo" label="工号" width="104" show-overflow-tooltip>
          <template #default="{ row }">{{ row.employeeNo || '—' }}</template>
        </el-table-column>
        <el-table-column label="部门" width="120">
          <template #default="{ row }">{{ deptName(row.departmentId) }}</template>
        </el-table-column>
        <el-table-column label="角色" width="120">
          <template #default="{ row }">
            <el-tag :type="roleTagType(row.role)" effect="plain">{{ roleName(row.role) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="email" label="邮箱" min-width="180" show-overflow-tooltip />
        <el-table-column prop="phone" label="电话" width="130" />
        <el-table-column label="状态" width="120">
          <template #default="{ row }">
            <el-tag :type="row.status==='active' ? 'success' : 'warning'">{{ userStatusText(row.status) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="200" v-if="auth.hasPerm('user:manage')">
          <template #default="{ row }">
      <el-button size="small" @click="openEdit(row)" :disabled="loading" v-if="auth.hasPerm('user:manage')">编辑</el-button>
      <el-popconfirm title="确认删除该用户吗？" @confirm="remove(row)" v-if="auth.hasPerm('user:manage')">
              <template #reference>
        <el-button size="small" type="danger" :disabled="loading">删除</el-button>
              </template>
            </el-popconfirm>
          </template>
        </el-table-column>
      </el-table>
    <div style="margin-top:12px; display:flex; justify-content:flex-end">
        <el-pagination
          background
      layout="total, sizes, prev, pager, next, jumper"
      :total="total"
      v-model:current-page="currentPage"
      v-model:page-size="pageSize"
      :page-sizes="[10,20,50,100]"
      @current-change="load"
      @size-change="onSizeChange"
        />
      </div>
    </el-card>
  </div>

  <el-drawer v-model="drawer.visible" :title="drawer.title" size="min(490px, 100vw)" destroy-on-close :close-on-click-modal="false" :show-close="!saving" :close-on-press-escape="!saving" @close="cancelEditRequest" @closed="form.password = ''">
      <el-form ref="accountForm" :model="form" :rules="validation" :disabled="saving" label-position="top" scroll-to-error @submit.prevent>
        <el-form-item label="用户名" prop="username"><el-input v-model.trim="form.username" maxlength="50" :disabled="!!form.userId"/></el-form-item>
        <el-form-item v-if="!form.userId" label="密码" prop="password">
          <el-input v-model="form.password" type="password" autocomplete="new-password" show-password placeholder="请输入 6 至 64 位初始密码" />
        </el-form-item>
        <el-form-item prop="employeeNo">
          <template #label>工号 <HelpTip label="工号与考勤" text="工号用于匹配打卡记录。仅使用文件空间时可以不填。填写后如需更正，输入新的唯一工号即可。" /></template>
          <el-input v-model.trim="form.employeeNo" placeholder="选填，可使用字母、数字、短横线和下划线" maxlength="32" />
        </el-form-item>
        <el-form-item label="昵称"><el-input v-model="form.nickname"/></el-form-item>
        <el-form-item label="邮箱" prop="email"><el-input v-model.trim="form.email"/></el-form-item>
        <el-form-item label="电话"><el-input v-model="form.phone"/></el-form-item>
        <el-form-item label="部门">
          <el-select v-model="form.departmentId" placeholder="请选择部门" :clearable="!original.departmentId" style="width: 100%">
            <el-option v-for="d in departments" :key="d.departmentId" :label="d.deptName" :value="d.departmentId" />
          </el-select>
        </el-form-item>
        <el-form-item>
          <template #label>角色 <HelpTip label="角色与数据范围" text="角色决定可用的业务功能。括号内标明业务数据范围，个人文件始终保存在账号自己的空间中。" /></template>
          <el-select v-model="form.role" style="width: 100%">
            <el-option v-for="r in roles" :key="r.roleKey" :label="r.roleName + '（' + scopeText(r.dataScope) + '）'" :value="r.roleKey" />
          </el-select>
        </el-form-item>
        <el-form-item label="状态">
          <el-select v-model="form.status" style="width: 100%">
      <el-option label="启用" value="active" />
      <el-option label="停用" value="inactive" />
          </el-select>
        </el-form-item>
        <p v-if="form.userId" class="account-note">用户可在自己的工作台打开「个人信息」修改密码。</p>
      </el-form>
      <template #footer>
        <el-alert v-if="saveError" class="save-error" :closable="false" show-icon
          :type="departmentPending ? 'warning' : 'error'" :title="saveError" />
        <div style="flex: 1; text-align: right">
          <el-button :disabled="saving" @click="drawer.visible=false">取消</el-button>
          <el-button type="primary" :loading="saving" @click="submit">保存</el-button>
        </div>
      </template>
    </el-drawer>
</template>

<script setup>
import { useAuthStore } from '@/stores/auth'
const auth = useAuthStore()
import { ref, reactive, onMounted, onBeforeUnmount } from 'vue'
import { ElMessage } from 'element-plus'
import { departmentApi, roleApi, userApi } from '@/api'
import { userStatusText } from '@/utils/dict'

const users = ref([])
const total = ref(0)
const currentPage = ref(1)
const pageSize = ref(10)
const keyword = ref('')
const drawer = reactive({ visible: false, title: '' })
const form = reactive({ userId: null, username: '', password: '', employeeNo: '', nickname: '', email: '', phone: '', role: 'employee', departmentId: null, status: 'active' })

const accountForm = ref()
const saving = ref(false)
const departmentPending = ref(false)
const saveError = ref('')
function resetSaveState() {
  saveError.value = ''
  departmentPending.value = false
}
const original = reactive({employeeNo:'', departmentId:null})
const validation = {
  username: [{required:true, min:3, max:50, message:'用户名需为 3 至 50 个字符', trigger:'blur'}],
  email: [{required:true, type:'email', message:'请输入有效的邮箱地址', trigger:'blur'}],
  password: [{required:true, min:6, max:64, whitespace:true, message:'请输入 6 至 64 位初始密码', trigger:'blur'}],
  employeeNo: [
    {pattern:/^[A-Za-z0-9_-]{0,32}$/, message:'工号只能包含字母、数字、短横线和下划线', trigger:'blur'},
    {validator:(_,value,done)=>done(original.employeeNo && !value ? new Error('已有工号只能更换，不能留空') : undefined),trigger:'blur'}
  ],
}

// 部门与角色字典（下拉选项）
const departments = ref([])
const roles = ref([])

function deptName(id) {
  if (!id) return '—'
  const d = departments.value.find((x) => x.departmentId === id)
  return d ? d.deptName : '部门#' + id
}

function roleName(key) {
  const r = roles.value.find((x) => x.roleKey === key)
  return r ? r.roleName : key || '—'
}

function roleTagType(key) {
  return { sysadmin: 'danger', hr: 'warning', manager: 'primary', leader: 'warning', employee: 'info', auditor: 'success' }[key] || 'info'
}

function scopeText(scope) {
  return { ALL: '全公司', DEPT: '本部门', SELF: '仅本人' }[scope] || scope
}

async function loadDictionaries() {
  try {
    departments.value = (await departmentApi.options()) || []
  } catch {
    departments.value = []
  }
  try {
    roles.value = (await roleApi.options()) || []
  } catch {
    roles.value = []
  }
}
const loading = ref(false)
// 加载失败与「没有数据」是两件事，用独立标志驱动告警与重试
const loadError = ref(false)

async function load() {
  loading.value = true
  loadError.value = false
  try {
    // /user/list 返回分页对象 { records, total, page, size }
    const resp = await userApi.page({ keyword: keyword.value, page: currentPage.value, size: pageSize.value })
    users.value = resp?.records || []
    total.value = Number(resp?.total || 0)
  } catch (e) {
    loadError.value = true
    if (String(e.message || '').startsWith('403')) {
      ElMessage.error('没有权限，请使用管理员账号登录');
    } else {
      ElMessage.error('加载失败：' + (e.message || ''))
    }
  } finally {
    loading.value = false
  }
}

let timer = null
function onSearch() {
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => {
    currentPage.value = 1
    load()
  }, 250)
}

function onSizeChange(val) {
  pageSize.value = val
  currentPage.value = 1
  load()
}

let formRequest = 0
function cancelEditRequest() { formRequest++ }
onBeforeUnmount(() => {
  formRequest++
  clearTimeout(timer)
})

function openCreate() {
  formRequest++
  resetSaveState()
  Object.assign(original, {employeeNo:'', departmentId:null})
  Object.assign(form, { userId: null, username: '', password: '', employeeNo: '', nickname: '', email: '', phone: '', role: 'employee', departmentId: null, status: 'active' })
  drawer.title = '新增用户'
  drawer.visible = true
}

async function openEdit(row) {
  const request = ++formRequest
  try {
    const userDetail = await userApi.detail(row.userId, { silent: true })
    if (formRequest !== request) return
    resetSaveState()
    Object.assign(original, {employeeNo:userDetail.employeeNo, departmentId:userDetail.departmentId})
    Object.assign(form, userDetail, { password: '', employeeNo: userDetail.employeeNo || '' })
    drawer.title = '编辑用户'
    drawer.visible = true
  } catch (e) {
    if (request === formRequest) ElMessage.error('获取用户详情失败：' + (e.message || ''))
  }
}

async function submit() {
  if (saving.value) return
  saving.value = true
  try {
    if (!await accountForm.value?.validate().catch(()=>false)) return
    const { nickname, email, phone, employeeNo, role, departmentId, status } = form
    const details = { nickname, email, phone, employeeNo, role, status }
    if (form.userId) {
      await userApi.update(form.userId, { ...details, departmentId }, { silent: true })
      ElMessage.success('更新成功')
    } else {
      const created = await userApi.create({ ...details, username:form.username, password:form.password }, { silent: true })
      form.userId = created.userId
      form.password = ''
      original.employeeNo = employeeNo
      // Department assignment belongs to the update endpoint. On partial success
      // stay in edit mode so retrying cannot create another account.
      if (departmentId != null) {
        departmentPending.value = true
        drawer.title = '编辑用户'
        await userApi.update(created.userId, { departmentId }, { silent: true })
      }
      ElMessage.success('创建成功')
    }
    resetSaveState()
    drawer.visible = false
    await load()
  } catch (err) {
    if (departmentPending.value) {
      saveError.value = '账号已创建，部门未保存。请确认部门后再点保存，无需重新创建账号。'
      // 关闭抽屉后仍能查看已创建的账号，刷新失败不影响继续编辑。
      void load()
    } else {
      saveError.value = err?.message || '无法确认保存结果，请检查网络后核对用户列表。'
    }
  } finally {
    saving.value = false
  }
}

async function remove(row) {
  try {
    await userApi.remove(row.userId)
    ElMessage.success('删除成功')
    await load()
  } catch (e) {
    ElMessage.error('删除失败：' + (e.message || ''))
  }
}

onMounted(async () => {
  await loadDictionaries()
  await load()
})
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
.save-error { margin-bottom: 10px; text-align: left; max-height: 24dvh; overflow: auto; }
.account-note { line-height: 1.65; color: var(--tp-muted); font-size: 13px; }
</style>
