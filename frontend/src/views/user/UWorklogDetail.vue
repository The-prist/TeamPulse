<template>
  <el-card>
    <template #header>
      <div style="display:flex;align-items:center;justify-content:space-between">
        日志详情<el-button link @click="goBack">返回我的日志</el-button>
      </div>
    </template>
    <div v-if="loading">加载中...</div>
    <el-alert v-else-if="!detail" title="日志详情加载失败" type="error" :closable="false">
      <el-button type="primary" link @click="load">重新加载</el-button>
    </el-alert>
    <div v-else style="overflow-wrap:anywhere">
      <h2 style="margin:0 0 8px">{{ detail.title }}</h2>
      <div style="color:var(--tp-muted);margin-bottom:8px">
        日期：{{ detail.logDate }} · 创建时间：{{ formatDateTime(detail.createdAt) }}
      </div>
      <div style="white-space:pre-wrap;line-height:1.6">{{ detail.content }}</div>
      <div style="margin-top:16px">
        <el-button style="margin-bottom:12px" @click="$router.push({path:'/u/library',query:{kind:'worklog',target:detail.worklogId,team:detail.relatedTeamId}})">查看关联文件</el-button>
        <CommentsPanel mode="worklog" :related-id="detail.worklogId" />
      </div>
    </div>
  </el-card>
</template>
<script setup>
import { ref, onMounted } from 'vue'
import { useRoute } from 'vue-router'
import { worklogApi } from '@/api'
import CommentsPanel from '@/components/CommentsPanel.vue'
import { formatDateTime } from '@/utils/attendance'
import { useBackToList } from '@/utils/listHistory'
const goBack = useBackToList('/u/worklogs')
const route = useRoute()
const loading = ref(false)
const detail = ref(null)
async function load(){
  loading.value = true
  try{
    const { id } = route.params
    // GET /worklog/{id} 直接返回 WorklogVO
    detail.value = await worklogApi.detail(id)
  } catch { detail.value = null } finally { loading.value = false }
}
onMounted(load)
</script>
