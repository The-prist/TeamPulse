<template>
  <el-card class="team-detail" v-loading="loading">
    <template #header>
      <div class="heading">
        <span>团队详情</span>
        <el-button link @click="back">返回我的团队</el-button>
      </div>
    </template>
    <el-alert v-if="loadError" :title="loadError" type="error" :closable="false">
      <el-button link type="primary" @click="load">重新加载</el-button>
    </el-alert>
    <template v-else-if="team">
      <h2>{{ team.teamName }}</h2>
      <p v-if="team.description">{{ team.description }}</p>
      <div class="heading members">
        <span>成员 · {{ members.length }} 人</span>
        <HelpTip v-if="canManage" label="管理成员" text="团队至少需要一名负责人。如需变更唯一负责人，请先将其他成员设为负责人。"/>
      </div>
      <form v-if="canManage" class="invite" @submit.prevent="addMember">
        <el-select v-if="!optionError" v-model="newUserId" aria-label="选择成员" filterable clearable
                   :loading="optionsLoading" placeholder="搜索姓名、用户名或编号" no-data-text="暂无可添加的成员">
          <el-option v-for="person in available" :key="person.userId" :value="person.userId"
                     :label="[person.nickname, person.username, '#' + person.userId].filter(Boolean).join(' / ')" />
        </el-select>
        <el-input v-else v-model="newUserId" placeholder="列表加载失败，请输入用户编号" inputmode="numeric" />
        <el-select v-model="newRole" aria-label="新成员角色">
          <el-option label="成员" value="member" />
          <el-option label="负责人" value="leader" />
        </el-select>
        <el-button type="primary" native-type="submit" :disabled="!newUserId || saving" :loading="saving">添加成员</el-button>
      </form>
      <el-table :data="members" stripe>
        <el-table-column prop="userId" label="用户编号" width="92" />
        <el-table-column label="姓名" min-width="126">
          <template #default="{ row }">{{ row.nickname || row.username }}</template>
        </el-table-column>
        <el-table-column label="角色" width="142">
          <template #default="{ row }">
            <el-select v-if="canManage && !onlyLeader(row)" :aria-label="'修改 '+(row.nickname || row.username)+' 的角色'"
                       :model-value="row.teamRole" :disabled="saving" @change="role => updateRole(row, role)">
              <el-option label="成员" value="member" />
              <el-option label="负责人" value="leader" />
            </el-select>
            <el-tag v-else :type="teamRoleTagType(row.teamRole)">{{ teamRoleText(row.teamRole) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column v-if="canManage" label="操作" width="100">
          <template #default="{ row }">
            <el-button link type="danger" :disabled="saving || onlyLeader(row)" @click="removeMember(row)">移除</el-button>
          </template>
        </el-table-column>
      </el-table>
    </template>
  </el-card>
</template>

<script setup>
import { detailError } from '@/utils/listHistory'
import { ref, computed, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { teamApi, userApi } from '@/api'
import { teamRoleText, teamRoleTagType } from '@/utils/dict'
import { useAuthStore } from '@/stores/auth'
import { ElMessage, ElMessageBox } from 'element-plus'

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const teamId = computed(() => Number(route.params.id))
const loading = ref(false)
const saving = ref(false)
const loadError = ref('')
const team = ref(null)
const members = ref([])
const options = ref([])
const optionsLoading = ref(false)
const optionError = ref(false)
const newUserId = ref(null)
const newRole = ref('member')
const leaders = computed(() => members.value.filter(m => m.teamRole === 'leader'))
const canManage = computed(() => auth.hasPerm('team:manage') || leaders.value.some(m => m.userId === auth.userId))
const onlyLeader = row => row.teamRole === 'leader' && leaders.value.length === 1
const available = computed(() => {
  const present = new Set(members.value.map(m => m.userId))
  return options.value.filter(person => !present.has(person.userId))
})
function back() {
  if (window.history.state?.back === '/u/teams') router.back()
  else router.push('/u/teams')
}

let sequence = 0
async function load() {
  const request = ++sequence
  const id = teamId.value
  loading.value = true
  loadError.value = ''
  try {
    const [detail, people] = await Promise.all([teamApi.detail(id,{silent:true}), teamApi.members(id,{silent:true})])
    if (request !== sequence) return
    team.value = detail
    members.value = people
  } catch (error) {
    if (request === sequence) {
      team.value = null
      members.value = []
      loadError.value = detailError(error, '团队资料')
    }
    return
  } finally {
    if (request === sequence) loading.value = false
  }
  if (!canManage.value) return
  optionsLoading.value = true
  optionError.value = false
  try {
    const values = await userApi.options()
    if (request === sequence) options.value = values
  } catch {
    if (request === sequence) optionError.value = true
  } finally {
    if (request === sequence) optionsLoading.value = false
  }
}

async function change(write, message) {
  if (!canManage.value || saving.value) return
  const id = teamId.value
  saving.value = true
  try {
    await write(id)
    ElMessage.success(message)
    if (teamId.value === id) await load()
  } catch {
    // 不乐观改写表格角色，失败时保留原值。
  } finally {
    saving.value = false
  }
}

function addMember() {
  const userId = Number(newUserId.value)
  if (!Number.isSafeInteger(userId) || userId <= 0) return ElMessage.warning('请选择成员')
  change(async id => {
    await teamApi.addMember(id, { userId, teamRole: newRole.value })
    newUserId.value = null
    newRole.value = 'member'
  }, '已添加成员')
}
async function removeMember(row) {
  if (onlyLeader(row)) return
  const id = teamId.value
  const confirmed = await ElMessageBox.confirm('确认将「' + (row.nickname || row.username) + '」移出当前团队？',
    '移除成员', { confirmButtonText: '移除', cancelButtonText: '取消', type: 'warning' }).catch(() => false)
  if (confirmed && id === teamId.value) change(id => teamApi.removeMember(id, row.userId), '已移除成员')
}
function updateRole(row, role) {
  if (onlyLeader(row)) return
  change(id => teamApi.updateMemberRole(id, row.userId, role), '已更新角色')
}
watch(teamId, () => {
  team.value = null
  members.value = []
  newUserId.value = null
  newRole.value = 'member'
  load()
}, { immediate: true })
</script>

<style scoped>
.heading, .invite { display:flex; align-items:center; gap:10px; flex-wrap:wrap }
.heading { justify-content:space-between; font-weight:600 }
h2 { margin:0; font-size:20px; overflow-wrap:anywhere }
p { margin:8px 0; color:var(--tp-muted); overflow-wrap:anywhere; white-space:pre-wrap }
.members { margin:20px 0 12px; justify-content:flex-start }
.invite { margin-bottom:16px }
.invite > :first-child { flex:1 1 230px; min-width:0; max-width:410px }
.invite > :nth-child(2) { width:120px }
@media(max-width:580px) {
  .invite > :first-child { flex-basis:100%; max-width:none }
  .invite > :nth-child(2) { flex:1; min-width:100px }
}
</style>
