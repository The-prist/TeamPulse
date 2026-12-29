<template>
  <div class="u-profile">
    <!-- Profile Header -->
    <div class="profile-header">
      <div class="header-content">
        <div class="avatar-section">
          <div class="avatar-preview">
            <img v-if="form.avatar" :src="form.avatar" alt="头像" class="avatar-img" />
            <div v-else class="avatar-placeholder">
              <el-icon><User /></el-icon>
            </div>
          </div>
          <div class="avatar-info">
            <h2 class="username">{{ form.nickname || form.username }}</h2>
            <p class="user-role">{{ auth.roleName || '已登录用户' }}</p>
          </div>
        </div>
      </div>
    </div>

    <el-alert v-if="notice" :title="notice" type="warning" :closable="false" show-icon>
      <el-button v-if="!loaded" text @click="load">重新加载</el-button>
    </el-alert>
    <div class="profile-content" v-loading="loading">
      <!-- Personal Information -->
      <el-card class="info-card">
        <template #header>
          <div class="card-header">
            <el-icon class="header-icon"><User /></el-icon>
            <span class="header-title">个人信息</span>
          </div>
        </template>
        <el-form :disabled="saving || !loaded" :model="form" :rules="rules" ref="formRef" label-width="100px" class="profile-form">
          <div class="form-grid">
            <el-form-item label="用户名" class="form-item">
              <el-input v-model="form.username" disabled class="disabled-input">
                <template #prefix>
                  <el-icon><User /></el-icon>
                </template>
              </el-input>
            </el-form-item>
            <el-form-item label="昵称" prop="nickname" class="form-item">
              <el-input maxlength="50" v-model="form.nickname" placeholder="请输入昵称">
                <template #prefix>
                  <el-icon><Edit /></el-icon>
                </template>
              </el-input>
            </el-form-item>
            <el-form-item label="邮箱" prop="email" class="form-item">
              <el-input v-model="form.email" placeholder="请输入邮箱">
                <template #prefix>
                  <el-icon><Message /></el-icon>
                </template>
              </el-input>
            </el-form-item>
            <el-form-item label="手机" class="form-item">
              <el-input v-model="form.phone" placeholder="请输入手机号">
                <template #prefix>
                  <el-icon><Phone /></el-icon>
                </template>
              </el-input>
            </el-form-item>
          </div>
          <el-form-item label="头像链接" class="avatar-input">
            <el-input v-model="form.avatar" placeholder="请输入头像链接">
              <template #prefix>
                <el-icon><Picture /></el-icon>
              </template>
            </el-input>
          </el-form-item>
        </el-form>
      </el-card>

      <!-- Password Change -->
      <el-card class="password-card">
        <template #header>
          <div class="card-header">
            <el-icon class="header-icon"><Lock /></el-icon>
            <span class="header-title">修改密码</span>
            <HelpTip label="修改密码" text="仅修改个人信息时，密码可以留空。修改密码时请填写旧密码，并两次输入 6 至 64 位的新密码。" />
          </div>
        </template>
        <el-form :disabled="saving || !loaded" :model="passwords" label-width="100px" class="password-form">
          <div class="form-grid">
            <el-form-item label="旧密码" class="form-item">
              <el-input autocomplete="current-password" v-model="passwords.oldPwd" type="password" show-password placeholder="修改密码时必填">
                <template #prefix>
                  <el-icon><Lock /></el-icon>
                </template>
              </el-input>
            </el-form-item>
            <el-form-item label="新密码" class="form-item">
              <el-input autocomplete="new-password" maxlength="64" v-model="passwords.newPwd" type="password" show-password placeholder="留空则不修改">
                <template #prefix>
                  <el-icon><Lock /></el-icon>
                </template>
              </el-input>
            </el-form-item>
            <el-form-item label="确认密码" class="form-item">
              <el-input autocomplete="new-password" maxlength="64" v-model="passwords.confirm" type="password" show-password placeholder="再次输入新密码">
                <template #prefix>
                  <el-icon><Lock /></el-icon>
                </template>
              </el-input>
            </el-form-item>
          </div>
        </el-form>
      </el-card>

      <!-- Action Buttons -->
      <div class="action-buttons">
        <el-button size="large" :disabled="saving || loading" @click="onReset">重置</el-button>
        <el-button type="primary" size="large" :disabled="!loaded" @click="onSave" :loading="saving">
          <el-icon><Check /></el-icon>
          保存更改
        </el-button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { User, Edit, Message, Phone, Picture, Lock, Check } from '@element-plus/icons-vue'
import { userApi } from '@/api'
import { useAuthStore } from '@/stores/auth'

const auth = useAuthStore()
const router = useRouter()
const formRef = ref(null)
const form = reactive({ userId: null, username: '', nickname: '', email: '', phone: '', avatar: '' })
const passwords = reactive({ oldPwd: '', newPwd: '', confirm: '' })
const saving = ref(false)

const rules = {
  nickname: [{ required: true, whitespace: true, message: '请输入昵称', trigger: 'blur' }],
  email: [{ type: 'email', message: '邮箱格式不正确', trigger: ['blur','change'] }],
}

const loaded = ref(false)
const loading = ref(false)
const notice = ref('')
const original = ref({})
const editable = ['nickname', 'email', 'phone', 'avatar']

async function load() {
  if (loading.value || saving.value) return
  if (!auth.userId) return router.push('/login')
  loading.value = true
  loaded.value = false
  notice.value = ''
  try {
    const user = await userApi.self()
    if (!user?.userId) throw new Error('缺少用户资料')
    Object.assign(form, user)
    original.value = { ...user }
    loaded.value = true
    formRef.value?.clearValidate()
  } catch {
    notice.value = '未能读取个人信息，请重新加载后再编辑。'
  } finally {
    loading.value = false
  }
}

function clearPasswords() {
  Object.assign(passwords, { oldPwd: '', newPwd: '', confirm: '' })
}

async function onSave() {
  if (saving.value || !loaded.value) return
  saving.value = true
  notice.value = ''
  let savedInfo = false
  try {
    if (!await formRef.value.validate().catch(() => false)) return
    const { oldPwd, newPwd, confirm } = passwords
    const changingPassword = Boolean(oldPwd || newPwd || confirm)
    if (changingPassword) {
      if (!oldPwd.trim()) return ElMessage.warning('请填写旧密码')
      if (!newPwd.trim() || newPwd.length < 6 || newPwd.length > 64) {
        return ElMessage.warning('新密码长度需在 6 至 64 位之间')
      }
      if (newPwd !== confirm) return ElMessage.warning('两次输入的密码不一致')
    }
    if (original.value.email && !form.email?.trim()) return ElMessage.warning('请填写邮箱')
    const changed = editable.filter(k => (form[k] ?? '') !== (original.value[k] ?? ''))
    if (changed.length) {
      await userApi.updateSelf(Object.fromEntries(changed.map(k => [k, form[k]])))
      savedInfo = true
      original.value = { ...form }
    }
    if (changingPassword) {
      await userApi.changePassword({ oldPassword: oldPwd, newPassword: newPwd })
      clearPasswords()
    }
    if (savedInfo || changingPassword) ElMessage.success('保存成功')
    else ElMessage.info('个人信息没有变化')
  } catch {
    // 接口错误由 HTTP 拦截器提示，页面保留分步写入的实际结果。
    if (savedInfo) notice.value = '个人信息已保存，密码修改未完成。请核对密码后再试。'
  } finally {
    if (savedInfo) {
      try { await auth.refreshProfile() }
      catch { notice.value += '个人信息已保存，页头信息暂未同步。' }
    }
    saving.value = false
  }
}

function onReset() {
  clearPasswords()
  load()
}

onMounted(load)
</script>

<style scoped>
.u-profile {
  max-width: 1000px;
  margin: 0 auto;
  padding: 20px;
}

.profile-header {
  background: linear-gradient(115deg, #10483f, #087869);
  border-radius: 12px;
  padding: 30px;
  margin-bottom: 24px;
  color: white;
}

.header-content {
  display: flex;
  align-items: center;
}

.avatar-section {
  display: flex;
  align-items: center;
  min-width: 0;
  gap: 20px;
}

.avatar-info { min-width: 0; max-width: 100%; }

.avatar-preview {
  flex-shrink: 0;
  width: 80px;
  height: 80px;
  border-radius: 50%;
  overflow: hidden;
  border: 3px solid rgba(255, 255, 255, 0.3);
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(255, 255, 255, 0.1);
}

.avatar-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.avatar-placeholder {
  font-size: 32px;
  color: rgba(255, 255, 255, 0.8);
}

.username {
  overflow-wrap: anywhere;
  margin: 0 0 8px 0;
  font-size: 24px;
  font-weight: 600;
}

.user-role {
  margin: 0;
  opacity: 0.8;
  font-size: 14px;
}

.profile-content {
  display: flex;
  flex-direction: column;
  gap: 24px;
}

.info-card, .password-card {
  border-radius: 12px;
  box-shadow: 0 2px 12px rgba(0, 0, 0, 0.1);
  border: none;
}

.card-header {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 600;
  color: #303133;
}

.header-icon {
  font-size: 18px;
  color: #409eff;
}

.profile-form, .password-form {
  padding: 20px 0;
}

.form-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 20px;
  margin-bottom: 20px;
}

.form-item {
  margin-bottom: 6px;
}

.avatar-input {
  grid-column: 1 / -1;
}

.disabled-input :deep(.el-input__inner) {
  background-color: var(--tp-bg-subtle);
  color: #909399;
}

.action-buttons {
  display: flex;
  justify-content: center;
  gap: 16px;
  padding: 20px 0;
}

.action-buttons .el-button {
  min-width: 120px;
}

@media (max-width: 768px) {
  .u-profile {
    padding: 16px;
  }
  
  .profile-header {
    padding: 20px;
  }
  
  .avatar-section {
    flex-direction: column;
    text-align: center;
    gap: 16px;
  }
  
  .form-grid {
    grid-template-columns: 1fr;
    gap: 16px;
  }
  
  .action-buttons {
    flex-direction: column;
    align-items: center;
  }
  .action-buttons .el-button { margin: 0; width: 100%; }
  .u-profile { padding: 0; }
}
</style>
