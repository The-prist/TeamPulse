<!--
  评论管理。

  两个页签：
    · 评论浏览：管理员视角的**全量**评论检索（不限关联对象）
    · 敏感词管理：词库增删改查

  检索维度：关键词 / 日期区间 / 时间段（每天的这个时段）/ 评论人 / 关联类型 / 关联编号。
  先显示最近的 20 条讨论，分页切换后把列表滚回顶部。
-->
<template>
  <div class="comment-page">
    <div class="page-head">
      <h2 class="page-title">评论管理</h2>
      <p class="page-subtitle">查找权限范围内的日程和工作日志评论。</p>
    </div>

    <el-tabs v-model="activeTab" class="comment-tabs">
      <el-tab-pane label="评论浏览" name="comments">
        <div class="filter-area">
          <el-card shadow="never" class="filter-card">
            <template #header>
              <div class="card-head">
                <span>检索条件 <HelpTip label="评论筛选" text="可只填写一项。设置多项时，评论须同时满足所有条件。时间段会应用到日期范围内的每一天。" /></span>
                <el-radio-group v-model="query.order" size="small" @change="reload">
                  <el-radio-button label="asc">时间正序</el-radio-button>
                  <el-radio-button label="desc">时间倒序</el-radio-button>
                </el-radio-group>
              </div>
            </template>

            <el-form label-position="top" class="filter-form" @submit.prevent="reload">
              <el-form-item label="关键词">
                <el-input
                  v-model="query.keyword"
                  :placeholder="auth.role === 'sysadmin' ? '正文或原文包含' : '搜索评论正文或自己的原文'"
                  clearable
                />
              </el-form-item>

              <el-form-item label="日期范围">
                <el-date-picker
                  v-model="query.dateRange"
                  type="daterange"
                  range-separator="至"
                  start-placeholder="开始日期"
                  end-placeholder="结束日期"
                  value-format="YYYY-MM-DD"
                />
              </el-form-item>

              <el-form-item label="时间段">
                <el-time-picker
                  v-model="query.timeRange"
                  is-range
                  range-separator="至"
                  start-placeholder="起"
                  end-placeholder="止"
                  format="HH:mm"
                  value-format="HH:mm"
                />
              </el-form-item>

              <el-form-item label="评论人">
                <el-select
                  v-model="query.creatorId"
                  placeholder="全部"
                  clearable
                  filterable

                >
                  <el-option
                    v-for="u in users"
                    :key="u.userId"
                    :label="displayName(u)"
                    :value="u.userId"
                  />
                </el-select>
              </el-form-item>

              <el-form-item label="关联类型">
                <el-select v-model="query.relatedType" placeholder="全部" clearable>
                  <el-option label="日程" value="schedule" />
                  <el-option label="工作日志" value="worklog" />
                </el-select>
              </el-form-item>

              <el-form-item>
                <template #label>关联编号 <HelpTip label="关联编号" text="填写日程或工作日志的编号，配合关联类型查找该条目下的评论。评论自己的编号显示在结果的第一列。" /></template>
                <el-input
                  v-model="query.relatedId"
                  placeholder="如 12"
                  clearable
                />
              </el-form-item>

              <el-form-item class="filter-actions">
                <el-button type="primary" native-type="submit" :loading="loading">查询</el-button>
                <el-button @click="resetQuery">重置</el-button>
              </el-form-item>
          </el-form>
          </el-card>

          <div class="result-bar">
            <span>共 <b>{{ total }}</b> 条评论</span>
            <span class="result-range" v-if="rangeText">{{ rangeText }}</span>
            <span v-if="rows.length && !loading">当前第 {{ firstRecord }}–{{ firstRecord + rows.length - 1 }} 条</span>
          </div>
          </div>

        <el-card shadow="never" class="list-card">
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
          <el-table ref="results" :data="rows" v-loading="loading" max-height="min(58vh, 680px)" size="small">
            <template #empty>
              <div class="empty-box">
                <el-empty :description="emptyText" :image-size="70" />
                <el-button v-if="hasFilter" size="small" @click="resetQuery">清空筛选条件</el-button>
              </div>
            </template>
            <el-table-column prop="commentId" label="编号" width="80" />
            <el-table-column label="时间" width="170">
              <template #default="{ row }">{{ formatTime(row.createTime) }}</template>
            </el-table-column>
            <el-table-column label="评论人" width="130">
              <template #default="{ row }">
                {{ row.creatorName || ('用户 #' + row.creatorId) }}
              </template>
            </el-table-column>
            <el-table-column label="关联" width="150">
              <template #default="{ row }">
                <el-tag size="small" :type="row.relatedType === 'schedule' ? 'primary' : 'success'">
                  {{ relatedTypeText(row.relatedType) }}
                </el-tag>
                <span class="rel-id">#{{ row.relatedId }}</span>
              </template>
            </el-table-column>
            <el-table-column label="内容" min-width="320">
              <template #default="{ row }">
                <el-tag v-if="isMasked(row)" type="warning" size="small" class="mask-tag">含敏感词</el-tag>
                <span>{{ row.content }}</span>
                <el-tooltip v-if="isMasked(row)" placement="top">
                  <template #content>
                    原文：{{ row.originalContent }}
                  </template>
                  <button type="button" class="ori-icon" aria-label="查看评论原文"><el-icon><View /></el-icon></button>
                </el-tooltip>
              </template>
            </el-table-column>
            <el-table-column label="回复" width="90">
              <template #default="{ row }">
                <span v-if="row.replyTo" class="rel-id">#{{ row.replyTo }}</span>
                <span v-else class="muted">—</span>
              </template>
            </el-table-column>
            <el-table-column label="操作" width="90" fixed="right">
              <template #default="{ row }">
                <el-button
                  v-if="canDelete(row)"
                  link
                  type="danger"
                  @click="removeComment(row)"
                >删除</el-button>
                <span v-else class="muted">—</span>
              </template>
            </el-table-column>
          </el-table>

          <div class="pager">
            <el-pagination
              v-model:current-page="query.page"
              v-model:page-size="query.size"
              :total="total"
              :page-sizes="[10, 20, 50, 100, 200]"
              layout="total, sizes, prev, pager, next, jumper"
              background
              @size-change="reload"
              @current-change="load"
            />
          </div>
        </el-card>
      </el-tab-pane>

      <!-- 敏感词管理需要 sensitive:manage；没有该权限的角色（如人事）看不到这个页签，
           避免打开就弹「无权限」 -->
      <el-tab-pane lazy v-if="auth.hasPerm('sensitive:manage')" label="敏感词管理" name="sensitive">
        <SensitiveWordPanel />
      </el-tab-pane>
    </el-tabs>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { commentApi, userApi } from '@/api'
import { useAuthStore } from '@/stores/auth'
import { relatedTypeText } from '@/utils/dict'
import SensitiveWordPanel from './SensitiveWordPanel.vue'

const auth = useAuthStore()
const activeTab = ref('comments')
const loading = ref(false)
// 加载失败与「没有数据」是两件事，用独立标志驱动告警与重试
const loadError = ref(false)
const rows = ref([])
const total = ref(0)
const users = ref([])

const query = reactive({
  keyword: '',
  /** ['YYYY-MM-DD','YYYY-MM-DD'] */
  dateRange: null,
  /** ['HH:mm','HH:mm'] */
  timeRange: null,
  creatorId: null,
  relatedType: '',
  relatedId: '',
  order: 'desc',
  page: 1,
  size: 20,
})

const results = ref(null)
const firstRecord = computed(() => (query.page - 1) * query.size + 1)
let loadSequence = 0

/** 是否有任一筛选条件生效：空结果时用来决定提示语和是否给「清空条件」按钮 */
const hasFilter = computed(
  () =>
    !!query.keyword.trim() ||
    !!query.dateRange?.length ||
    !!query.timeRange?.length ||
    !!query.creatorId ||
    !!query.relatedType ||
    !!String(query.relatedId).trim(),
)

const emptyText = computed(() => (hasFilter.value ? '没有符合条件的评论' : '还没有任何评论'))

const rangeText = computed(() => {
  const parts = []
  if (query.dateRange?.length === 2) {
    parts.push(`日期 ${query.dateRange[0]} ~ ${query.dateRange[1]}`)
  }
  if (query.timeRange?.length === 2) {
    parts.push(`时段 ${query.timeRange[0]} ~ ${query.timeRange[1]}`)
  }
  if (query.creatorId) {
    const u = users.value.find((x) => x.userId === query.creatorId)
    parts.push(`评论人 ${u ? displayName(u) : '#' + query.creatorId}`)
  }
  return parts.join(' · ')
})

function displayName(user) {
  return user.nickname || user.username || '#' + user.userId
}

function formatTime(value) {
  if (!value) return '-'
  return String(value).replace('T', ' ').slice(0, 19)
}

/** content 与 originalContent 不一致，说明入库时被敏感词替换过 */
function isMasked(row) {
  return !!row.originalContent && row.originalContent !== row.content
}

async function load() {
  const sequence = ++loadSequence
  loading.value = true
  loadError.value = false
  try {
    const params = {
      order: query.order,
      page: query.page,
      size: query.size,
    }
    if (query.keyword.trim()) params.keyword = query.keyword.trim()
    if (query.dateRange?.length === 2) {
      params.from = query.dateRange[0]
      params.to = query.dateRange[1]
    }
    if (query.timeRange?.length === 2) {
      params.timeFrom = query.timeRange[0]
      params.timeTo = query.timeRange[1]
    }
    if (query.creatorId) params.creatorId = query.creatorId
    if (query.relatedType) params.relatedType = query.relatedType
    if (String(query.relatedId).trim()) params.relatedId = String(query.relatedId).trim()

    const data = await commentApi.adminPage(params)
    if (sequence !== loadSequence) return
    results.value?.setScrollTop(0)
    rows.value = data?.records || []
    total.value = Number(data?.total || 0)
  } catch {
    if (sequence !== loadSequence) return
    loadError.value = true
    rows.value = []
    total.value = 0
  } finally {
    if (sequence === loadSequence) loading.value = false
  }
}

/** 改筛选条件要回到第 1 页，否则会停在越界页码上看到空列表 */
function reload() {
  query.page = 1
  load()
}

function resetQuery() {
  query.keyword = ''
  query.dateRange = null
  query.timeRange = null
  query.creatorId = null
  query.relatedType = ''
  query.relatedId = ''
  query.order = 'desc'
  query.page = 1
  query.size = 20
  load()
}

/** 与后端一致：本人可删自己的，comment:manage 可删任意 */
function canDelete(row) {
  if (auth.role === 'auditor') return false
  if (auth.hasPerm('comment:manage')) return true
  const me = auth.user?.userId
  return row && row.creatorId != null && me != null && row.creatorId === me
}

async function removeComment(row) {
  try {
    await ElMessageBox.confirm(`确定删除这条评论（#${row.commentId}）？删除后无法恢复。`, '删除评论', {
      type: 'warning',
      confirmButtonText: '确定删除',
      cancelButtonText: '取消',
    })
  } catch {
    return
  }
  try {
    await commentApi.remove(row.commentId)
    ElMessage.success('已删除')
    // 删掉当前页最后一条时往前退一页，避免停在空页
    if (rows.value.length === 1 && query.page > 1) query.page -= 1
    load()
  } catch {
    /* 错误提示由 http 拦截器统一处理 */
  }
}

async function loadUsers() {
  if (!auth.hasPerm('user:view')) return
  try {
    users.value = (await userApi.options()) || []
  } catch {
    users.value = []
  }
}

onMounted(async () => {
  await loadUsers()
  await load()
})
</script>

<style scoped>
.comment-page {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 14px;
}
.page-title {
  margin: 0;
  font-size: 18px;
  font-weight: 650;
  color: var(--tp-text);
}
.page-subtitle {
  margin: 5px 0 0;
  font-size: 12.5px;
  color: var(--tp-text-muted);
}
.filter-area {
  width: 100%;
}
.comment-tabs, .filter-card, .list-card { min-width: 0; }
.list-card { margin-top: 14px; }
.card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}
.filter-form {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 236px), 1fr));
  gap: 12px 16px;
  align-items: end;
}
.filter-form :deep(.el-form-item) { min-width: 0; margin: 0; }
.filter-form :deep(.el-form-item__label) { font-size: 13px; margin-bottom: 5px; }
.filter-form :deep(.el-range-editor) { min-width: 0; width: 100%; }
.filter-actions :deep(.el-form-item__content) { gap: 8px; }
.filter-actions .el-button { margin: 0; }
@media (max-width: 600px) {
  .filter-actions .el-button { flex: 1; min-height: 36px; }
}
.result-bar {
  display: flex;
  align-items: center;
  gap: 14px;
  margin-top: 8px;
  padding: 0 2px;
  font-size: 12.5px;
  color: var(--tp-text-muted);
  flex-wrap: wrap;
}
.result-bar b {
  color: var(--tp-text);
}
.empty-box {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 10px 0;
}
.rel-id {
  margin-left: 6px;
  color: var(--tp-text-muted);
  font-variant-numeric: tabular-nums;
}
.mask-tag {
  margin-right: 6px;
}
.ori-icon {
  margin-left: 6px;
  color: var(--tp-muted);
  cursor: help;
  border: 0;
  padding: 4px;
  background: transparent;
  vertical-align: middle;
}
.muted {
  color: var(--tp-muted);
}
.pager {
  display: flex;
  justify-content: flex-end;
  margin-top: 12px;
}
.comment-tabs :deep(.el-tabs__header) {
  margin-bottom: 14px;
}

.load-error {
  margin-bottom: 10px;
  border-radius: 8px;
}
</style>
