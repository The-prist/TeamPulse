<template>
  <div class="worklogs-container">
    <!-- 页面头部 -->
    <div class="page-header">
      <div class="header-content">
        <div class="header-left">
          <h1 class="page-title"><el-icon><Document/></el-icon>我的工作日志</h1>
          <p class="page-subtitle">点击日志查看全文和关联资料。</p>
        </div>
        <div class="header-stats">
          <div class="stat-item">
            <div class="stat-number">{{ total }}</div>
            <div class="stat-label">当前结果</div>
          </div>
          <div class="stat-item">
            <div class="stat-number">{{ thisMonthCount }}</div>
            <div class="stat-label">本页本月日志</div>
          </div>
        </div>
      </div>
    </div>

    <!-- 搜索区域 -->
    <el-card class="search-card" shadow="never">
      <div class="search-content">
        <div class="search-filters">
          <el-input v-model="q.keyword" placeholder="搜索日志标题或内容" clearable class="search-input"
            :prefix-icon="Search" aria-label="搜索日志" @keyup.enter="onSearch"/>
          <el-date-picker v-model="q.date" type="date" placeholder="日志日期" value-format="YYYY-MM-DD" aria-label="日志日期"/>
        </div>
        <div class="search-actions">
          <el-button @click="onSearch" :icon="Search">搜索</el-button>
          <el-button @click="resetSearch">重置</el-button>
          <el-button type="primary" @click="openCreate" :icon="Plus">新增日志</el-button>
        </div>
      </div>
    </el-card>

    <!-- 日志列表 -->
    <el-card class="list-card" shadow="never">
      <div v-loading="loading" class="list-content">
        <!-- 加载骨架屏 -->
        <div v-if="loading" class="loading-skeleton">
          <div v-for="i in 5" :key="i" class="skeleton-item">
            <el-skeleton animated>
              <template #template>
                <div class="skeleton-worklog">
                  <el-skeleton-item variant="h3" style="width: 60%; margin-bottom: 8px;" />
                  <el-skeleton-item variant="text" style="width: 40%; margin-bottom: 4px;" />
                  <el-skeleton-item variant="text" style="width: 80%;" />
                </div>
              </template>
            </el-skeleton>
          </div>
        </div>

        <el-alert v-else-if="loadError" title="日志加载失败" type="error" :closable="false">
          <el-button link type="primary" @click="load">重新加载</el-button>
        </el-alert>
        <!-- 空状态 -->
        <div v-else-if="list.length === 0" class="empty-state">
          <el-icon class="empty-icon"><Document /></el-icon>
          <h3>{{ q.keyword||q.date?'没有匹配的日志':'暂无工作日志' }}</h3>
          <p>{{ q.keyword||q.date?'换一个关键词或日期试试。':'点击“新增日志”，记录今天的工作。' }}</p>
          <el-button v-if="q.keyword||q.date" @click="resetSearch">清除筛选</el-button>
        </div>

        <!-- 日志列表 -->
        <div v-else class="worklogs-list">
          <div 
            v-for="worklog in list" 
            :key="worklog.worklogId" 
            class="worklog-item"
            @click="$router.push(`/u/worklogs/${worklog.worklogId}`)"
          >
            <div class="worklog-header">
              <div class="worklog-title">
                <el-icon class="title-icon"><Document /></el-icon>
                {{ worklog.title || '无标题' }}
              </div>
              <div class="worklog-actions" @click.stop>
                <el-button size="small" text aria-label="编辑日志" title="编辑日志" @click="openEdit(worklog)">
                  <el-icon><Edit /></el-icon>
                </el-button>
                <el-popconfirm title="确认删除该日志吗？" @confirm="remove(worklog)">
                  <template #reference>
                    <el-button size="small" text type="danger" aria-label="删除日志" title="删除日志">
                      <el-icon><Delete /></el-icon>
                    </el-button>
                  </template>
                </el-popconfirm>
                <el-button size="small" text type="primary" aria-label="查看日志详情" title="查看日志详情" @click="$router.push('/u/worklogs/'+worklog.worklogId)">
                  <el-icon><ArrowRight /></el-icon>
                </el-button>
              </div>
            </div>
            <div class="worklog-content">
              <p class="content-preview">{{ getContentPreview(worklog.content) }}</p>
            </div>
            <div class="worklog-meta">
              <div class="meta-item">
                <el-icon><Calendar /></el-icon>
                <span>{{ formatDate(worklog.logDate) }}</span>
              </div>
              <div class="meta-item">
                <el-icon><Clock /></el-icon>
                <span>{{ formatDateTime(worklog.createdAt) }}</span>
              </div>
              <div v-if="worklog.relatedScheduleId" class="meta-item">
                <el-icon><Link /></el-icon>
                <span>关联日程 #{{ worklog.relatedScheduleId }}</span>
              </div>
            </div>
          </div>
        </div>

        <!-- 分页 -->
        <div v-if="list.length > 0" class="pagination-wrapper">
          <el-pagination
            background
            layout="total, sizes, prev, pager, next" :pager-count="5"
            :total="total"
            v-model:current-page="currentPage"
            v-model:page-size="pageSize"
            :page-sizes="[10,20,50,100]"
            @current-change="onPageChange"
            @size-change="onSizeChange"
          />
        </div>
      </div>
    </el-card>
    <el-drawer v-model="drawer.visible" :title="drawer.title" size="min(520px, 96vw)" append-to-body>
      <el-form :model="form" label-position="top">
        <el-form-item label="标题" required><el-input v-model="form.title"/></el-form-item>
        <el-form-item label="内容" required><el-input v-model="form.content" type="textarea" rows="5"/></el-form-item>
        <el-form-item label="日期" required><el-date-picker v-model="form.logDate" type="date" value-format="YYYY-MM-DD" style="width:100%"/></el-form-item>
        <el-form-item label="关联日程"><el-input v-model.number="form.relatedScheduleId" inputmode="numeric" placeholder="关联日程编号（可选）"/></el-form-item>
        <el-form-item label="所属团队"><el-input v-model.number="form.relatedTeamId" inputmode="numeric" placeholder="所属团队编号（可选）"/></el-form-item>
      </el-form>
      <template #footer>
        <div style="text-align:right">
          <el-button @click="drawer.visible=false">取消</el-button>
          <el-button type="primary" :loading="submitting" @click="submit">保存</el-button>
        </div>
      </template>
    </el-drawer>
  </div>
</template>
<script setup>
import { useListHistory } from '@/utils/listHistory'
import { worklogPayload } from '@/utils/worklogForm'
import { reactive, ref, onMounted, onBeforeUnmount, computed } from 'vue'
import { worklogApi } from '@/api'
import { useAuthStore } from '@/stores/auth'
import { ElMessage } from 'element-plus'
import { Search, Calendar, Document, Edit, Delete, ArrowRight, Plus, Clock, Link } from '@element-plus/icons-vue'

const auth = useAuthStore()
const list = ref([])
const total = ref(0)
const loading = ref(false)
const currentPage = ref(1)
const pageSize = ref(10)
const q = reactive({ keyword: '', date: null })
useListHistory({ q, currentPage, pageSize })
const loadError = ref(false)
const drawer = reactive({ visible: false, title: '' })
const form = reactive({ worklogId: null, title: '', content: '', logDate: '', relatedScheduleId: null, relatedTeamId: null })

// 计算本月新增日志数量
const thisMonthCount = computed(() => {
  const now = new Date()
  const currentMonth = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0')
  return list.value.filter(item => {
    if (!item.logDate) return false
    const itemMonth = item.logDate.slice(0, 7)
    return itemMonth === currentMonth
  }).length
})

// 辅助函数
function getContentPreview(content) {
  if (!content) return '暂无内容'
  return content.length > 100 ? content.slice(0, 100) + '...' : content
}

function formatDate(date) {
  if (!date) return ''
  return new Date(date).toLocaleDateString('zh-CN')
}

function formatDateTime(datetime) {
  if (!datetime) return ''
  return new Date(datetime).toLocaleString('zh-CN')
}

function resetSearch() {
  q.keyword = ''
  q.date = null
  onSearch()
}

let sequence = 0
async function load() {
  const request = ++sequence
  loading.value = true
  loadError.value = false
  try {
    const uid = auth.user?.userId
    const params = { page: currentPage.value, size: pageSize.value }
    if (uid) params.creatorId = uid
    if (q.keyword) params.keyword = q.keyword
    if (q.date) {
      // /worklog 的日期区间参数是 from / to（yyyy-MM-dd），不再是 date
      const ymd = q.date
      params.from = ymd
      params.to = ymd
    }
    // /worklog 返回分页对象 { records, total, page, size }
    const page = await worklogApi.page(params)
    if (request !== sequence) return
    list.value = page?.records || []
    total.value = Number(page?.total || 0)
    if (!list.value.length && currentPage.value > 1) {
      currentPage.value = Math.max(1, Math.ceil(total.value / pageSize.value))
      return load()
    }
  } catch (e) {
    if (request === sequence) loadError.value = true
  } finally {
    if (request === sequence) loading.value = false
  }
}

function onPageChange(p) { currentPage.value = p; load() }
function onSizeChange(s) { pageSize.value = s; currentPage.value = 1; load() }
function onSearch() { currentPage.value = 1; load() }

onMounted(load)

function openCreate() {
  Object.assign(form, { worklogId: null, title: '', content: '', logDate: '', relatedScheduleId: null, relatedTeamId: null })
  drawer.title = '新增日志'
  drawer.visible = true
}

function openEdit(row) {
  Object.assign(form, { relatedTeamId: null, relatedScheduleId: null }, row)
  drawer.title = '编辑日志'
  drawer.visible = true
}

const submitting = ref(false)
async function submit() {
  if (submitting.value) return
  if (!form.title?.trim() || !form.content?.trim() || !form.logDate) return ElMessage.warning('请填写标题、内容和日志日期')
  const payload = worklogPayload(form)
  if (!payload) return ElMessage.warning('关联日程和团队请填写有效的正整数编号，或留空解除关联')
  submitting.value = true
  try {
    if (form.worklogId) {
      await worklogApi.update(form.worklogId, payload)
      ElMessage.success('更新成功')
    } else {
      await worklogApi.create(payload)
      ElMessage.success('创建成功')
    }
    drawer.visible = false
    await load()
  } catch {
    // 请求失败保留草稿，错误信息由拦截器统一显示。
  } finally {
    submitting.value = false
  }
}

async function remove(row) {
  try {
    // DELETE /worklog/{id}
    await worklogApi.remove(row.worklogId)
    ElMessage.success('删除成功')
    await load()
  } catch (e) {
    ElMessage.error('删除失败：' + (e.message||''))
  }
}
function assistantSaved({detail}) {
  if (detail.path !== '/u/worklogs') return
  load()
}
onMounted(() => window.addEventListener('tp:assistant-saved', assistantSaved))
onBeforeUnmount(() => window.removeEventListener('tp:assistant-saved', assistantSaved))
</script>

<style scoped>
.worklogs-container{min-width:0;max-width:1200px;margin:0 auto}
.page-title{margin:0;color:var(--tp-ink);font-size:25px;line-height:1.35;display:flex;align-items:center;gap:10px}
.page-title .el-icon{color:var(--tp-accent)}
.page-subtitle{margin:6px 0 0;color:var(--tp-muted);font-size:14px;line-height:1.55}
.header-content,.header-stats,.stat-item,.search-content,.search-filters,.action-buttons,.search-actions{
  display:flex;align-items:center;gap:10px;flex-wrap:wrap;min-width:0
}
.header-content{justify-content:space-between;margin-bottom:18px}
.header-stats{gap:20px}
.stat-item{gap:7px;flex-direction:row-reverse}
.stat-number{color:var(--tp-accent);font-size:21px;font-variant-numeric:tabular-nums;font-weight:650}
.stat-label{font-size:13px;color:var(--tp-muted)}
.search-card{margin-bottom:16px}
.search-filters{flex:1 1 400px}
.search-input{flex:1 1 150px;min-width:120px}
.search-filters :deep(.el-date-editor.el-input){flex:1 1 155px;width:auto;min-width:0;max-width:210px}
.search-content :deep(.el-button+.el-button){margin-left:0}
.search-content :deep(.el-button){gap:5px}
.empty-state{text-align:center;color:var(--tp-muted);padding:54px 10px}
.empty-state h3{font-size:17px;color:var(--tp-ink);margin:8px 0}
.empty-icon{color:var(--tp-accent);font-size:36px}
.empty-state p{line-height:1.65;margin:0 0 12px}
.meta-item{display:flex;align-items:center;gap:4px;font-size:13px;color:var(--tp-muted)}
@media(max-width:860px){
 .search-filters{flex-basis:100%;width:100%}
 .search-filters :deep(.el-date-editor.el-input){max-width:none}
}
@media(max-width:570px){
 .header-content{flex-direction:column;align-items:flex-start;gap:6px;margin-bottom:12px}
 .page-title{font-size:21px}
 .stat-number{font-size:18px}
 .search-filters{gap:8px}
 .search-input{flex-basis:100%}
 .action-buttons,.search-actions{width:100%;gap:8px}
 .search-content :deep(.el-button){padding:8px;flex:1 1 auto}
 .search-content :deep(.el-button span){gap:4px}
}
@media(max-width:360px){
 .search-content :deep(.el-button){font-size:13px;padding-inline:6px}
 .search-content :deep(.el-button .el-icon){display:none}
}
.skeleton-worklog{padding:16px 0;border-bottom:1px solid var(--tp-line)}
.worklog-item{padding:16px 10px;cursor:pointer;overflow-wrap:anywhere}
.worklog-item+.worklog-item{border-top:1px solid var(--tp-line)}
.worklog-item:hover,.worklog-item:focus-within{background:var(--tp-bg-subtle)}
.worklog-header,.worklog-title,.worklog-actions,.worklog-meta{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.worklog-header{justify-content:space-between}
.worklog-title{min-width:0;flex:1 1 200px;flex-wrap:nowrap;font-weight:600;font-size:16px;line-height:1.55;color:var(--tp-ink)}
.title-icon{font-size:18px;color:var(--tp-accent)}
.worklog-actions{gap:2px;flex-wrap:nowrap}
.worklog-actions :deep(.el-button){margin:0;padding:5px;min-width:32px;min-height:32px;font-size:16px}
.content-preview{font-size:14px;line-height:1.75;margin:7px 0 10px;color:var(--tp-ink)}
.worklog-meta{gap:7px 16px}
.pagination-wrapper{display:flex;justify-content:flex-end;margin-top:14px;padding-top:14px;border-top:1px solid var(--tp-line)}
.pagination-wrapper :deep(.el-pagination){flex-wrap:wrap;justify-content:center;max-width:100%;row-gap:8px}
@media(max-width:570px){
 .worklog-item{padding:12px 0}
 .worklog-title{font-size:15px}
 .worklog-header{gap:4px}
 .worklog-actions{margin-left:auto}
 .pagination-wrapper :deep(.el-pagination__sizes){margin:0}
 .pagination-wrapper :deep(.el-pager li),.pagination-wrapper :deep(.el-pagination button){margin:0 1px;min-width:28px}
}
</style>
