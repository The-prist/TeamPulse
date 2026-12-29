<!--
  日志详情页：
  - 根据路由参数 id 加载工作日志详情
  - 展示标题、日期、创建者、内容、关联对象
  - 使用 CommentsPanel 渲染与该日志相关的评论
  - 直接展示详情接口返回的作者、日程和团队名称
-->
<template>
  <el-card class="log-detail" shadow="never">
    <template #header>
      <div class="header">
        <div class="header-left">
          <el-button type="text" @click="goBack" class="back-btn">
            <el-icon><ArrowLeft /></el-icon> 返回
          </el-button>
          <span class="header-title">日志详情</span>
        </div>
      </div>
    </template>
    <div v-if="loading">加载中...</div>
    <el-alert v-else-if="!detail" type="error" :closable="false" :title="issue">
      <el-button link type="primary" @click="load">重新加载</el-button>
    </el-alert>
    <div v-else style="overflow-wrap:anywhere">
      <h2 style="margin: 0 0 8px;">{{ detail.title }}</h2>
      <div class="meta">
        <span>日期 {{ detail.logDate }}</span>
        <span>创建者 {{ detail.creatorName || (detail.creatorId ? '用户 #' + detail.creatorId : '未知用户') }}</span>
        <span>创建时间 {{ String(detail.createdAt||'').replace('T',' ').slice(0,16) }}</span>
      </div>
      <div style="white-space:pre-wrap;line-height:1.6">{{ filterSensitiveWords(detail?.content || '') }}</div>
      <div class="meta">
        <span>关联日程 {{ detail.scheduleTitle || (detail.relatedScheduleId ? '日程 #' + detail.relatedScheduleId : '无') }}</span>
        <span>所属团队 {{ detail.teamName || (detail.relatedTeamId ? '团队 #' + detail.relatedTeamId : '无') }}</span>
      </div>
      <div style="margin-top:16px">
        <CommentsPanel :read-only="auth.role === 'auditor'" mode="worklog" :related-id="detail.worklogId" />
      </div>
    </div>
  </el-card>
</template>

<script setup>
import { useAuthStore } from '@/stores/auth'
const auth = useAuthStore()
// 组合式 API 脚本区域
import { ref, watch } from 'vue'
import { filterSensitiveWords } from '@/utils/sensitive'
import { useRoute } from 'vue-router'
import { detailError, useBackToList } from '@/utils/listHistory'
import { ArrowLeft } from '@element-plus/icons-vue'
import { worklogApi } from '@/api'
import CommentsPanel from '@/components/CommentsPanel.vue'

const route = useRoute()
const goBack = useBackToList('/worklogs')
const loading = ref(false)     // 页面加载状态
const detail = ref(null)       // 日志详情数据
const issue = ref('')
let requestId = 0
async function load() {
  const request = ++requestId
  loading.value = true
  detail.value = null
  try {
    const item = await worklogApi.detail(route.params.id, {silent:true})
    if (request === requestId) detail.value = item
  } catch (error) {
    if (request === requestId) issue.value = detailError(error,'日志详情')
  } finally {
    if (request === requestId) loading.value = false
  }
}

watch(() => route.params.id, id => { if (id) load() }, { immediate: true })
</script>

<style scoped>
.log-detail { min-width:0; overflow-wrap:anywhere; }
.log-detail h2 { font-size:20px; line-height:1.55; color:var(--tp-ink) }
.meta { display:flex; flex-wrap:wrap; gap:6px 15px; color:var(--tp-muted); margin:12px 0; font-size:13px }
.header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.header-left {
  display: flex;
  align-items: center;
  gap: 12px;
}

.back-btn {
  padding: 0;
  font-size: 14px;
}

.header-title {
  font-weight: 500;
  font-size: 16px;
}
</style>
