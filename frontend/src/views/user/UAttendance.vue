<!--
  我的考勤（用户工作台）。
  直连 /attendance/my，读取的是 attendance_daily 日汇总表，比逐条算明细快得多。
-->
<template>
  <div class="my-attendance">
    <el-row :gutter="14" class="summary-row">
      <el-col :xs="12" :sm="6">
        <el-card shadow="never" class="summary-card">
          <div class="label">统计天数<HelpTip label="统计天数" text="按所选日期范围内有考勤明细的天数统计。更改日期后，统计值和下方明细会一起更新。"/></div>
          <div class="value">{{ summary.days }}</div>
        </el-card>
      </el-col>
      <el-col :xs="12" :sm="6">
        <el-card shadow="never" class="summary-card ok">
          <div class="label">正常</div>
          <div class="value">{{ summary.normal }}</div>
        </el-card>
      </el-col>
      <el-col :xs="12" :sm="6">
        <el-card shadow="never" class="summary-card warn">
          <div class="label">迟到次数</div>
          <div class="value">{{ summary.late }}</div>
        </el-card>
      </el-col>
      <el-col :xs="12" :sm="6">
        <el-card shadow="never" class="summary-card info">
          <div class="label">累计迟到</div>
          <div class="value small">{{ formatMinutes(summary.lateMinutes) }}</div>
        </el-card>
      </el-col>
    </el-row>

    <el-card shadow="never" class="list-card">
      <template #header>
        <div class="header">
          <div class="title">我的考勤明细</div>
          <div class="actions">
            <el-date-picker
              v-model="range"
              type="daterange"
              value-format="YYYY-MM-DD"
              start-placeholder="开始"
              end-placeholder="结束"
              style="width: 250px"
              @change="load"
            />
            <el-button :loading="refreshing" @click="refreshAll">刷新</el-button>
          </div>
        </div>
      </template>

      <el-alert v-if="profileError" type="warning" :closable="false" class="no-emp-tip"
                title="工号暂时无法核实，请刷新后再申请补卡。"/>
      <el-alert
        v-else-if="!refreshing && !hasEmployeeNo"
        type="warning"
        :closable="false"
        show-icon
        class="no-emp-tip"
        title="当前账号未绑定工号，无法产生打卡记录。请联系管理员在「用户管理」中补充工号。"
      />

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
      <el-table v-loading="loading" :data="rows" size="small" :empty-text="loadError ? '未能获取考勤记录' : '暂无考勤记录'">
        <el-table-column prop="workDate" label="日期" width="120">
          <template #default="{ row }">{{ formatDate(row.workDate) }}</template>
        </el-table-column>
        <el-table-column label="上班打卡" width="170">
          <template #default="{ row }">{{ formatDateTime(row.firstCheckIn) }}</template>
        </el-table-column>
        <el-table-column label="下班打卡" width="170">
          <template #default="{ row }">{{ formatDateTime(row.lastCheckOut) }}</template>
        </el-table-column>
        <el-table-column label="在岗时长" width="130">
          <template #default="{ row }">{{ formatMinutes(row.workMinutes) }}</template>
        </el-table-column>
        <el-table-column label="判定" width="120">
          <template #default="{ row }">
            <el-tag size="small" :type="punchStatusType(row.attendanceStatus)">
              {{ punchStatusText(row.attendanceStatus) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="异常说明" min-width="180">
          <template #default="{ row }">
            <span v-if="row.lateMinutes > 0" class="warn">迟到 {{ row.lateMinutes }} 分钟</span>
            <span v-if="row.earlyLeaveMinutes > 0" class="warn">
              {{ row.lateMinutes > 0 ? '；' : '' }}早退 {{ row.earlyLeaveMinutes }} 分钟
            </span>
            <span v-if="!row.lateMinutes && !row.earlyLeaveMinutes" class="muted">—</span>
          </template>
        </el-table-column>
      </el-table>
    </el-card>

    <!-- 补卡申请：员工不能直接改考勤，只能发起申请，由主管/HR 审批 -->
    <el-card shadow="never" v-if="auth.hasPerm('makeup:submit')" class="list-card makeup-card">
      <template #header>
        <div class="card-head">
          <span>我的补卡申请<HelpTip label="补卡申请" text="提交实际打卡时间和原因后，等待审批。通过后会生成打卡记录并更新当天汇总。"/></span>
          <el-button type="primary" size="small" :disabled="!hasEmployeeNo || refreshing || profileError" @click="openMakeup">申请补卡</el-button>
        </div>
      </template>

      <el-alert v-if="makeupError" type="error" :closable="false" show-icon class="load-error"
                title="补卡申请加载失败，请重新加载查看最新状态。">
        <el-button type="primary" link :loading="makeupLoading" @click="loadMyRequests">重新加载</el-button>
      </el-alert>
      <el-table v-else :data="myRequests" size="small" v-loading="makeupLoading" empty-text="还没有提交过补卡申请">
        <el-table-column label="补卡时间" width="160">
          <template #default="{ row }">{{ formatDateTime(row.punchTime) }}</template>
        </el-table-column>
        <el-table-column prop="reason" label="原因" min-width="200" show-overflow-tooltip />
        <el-table-column label="状态" width="100">
          <template #default="{ row }">
            <el-tag size="small" :type="statusTagType(row.status)">{{ statusText(row.status) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="approverName" label="审批人" width="110" />
        <el-table-column prop="approveRemark" label="审批备注" min-width="140" show-overflow-tooltip />
        <el-table-column label="提交时间" width="160">
          <template #default="{ row }">{{ formatDateTime(row.createdAt) }}</template>
        </el-table-column>
      </el-table>
      <el-pagination v-if="!makeupError && requestTotal > requestSize" small
                     v-model:current-page="requestPage" :page-size="requestSize" :total="requestTotal"
                     layout="prev, pager, next" :pager-count="5" @current-change="loadMyRequests" />
    </el-card>

    <el-dialog v-model="makeupVisible" title="申请补卡" width="460px">
      <el-form :disabled="makeupSubmitting" label-width="90px">
        <el-form-item label="补卡时间">
          <el-date-picker
            v-model="makeupForm.punchTime"
            type="datetime"
            value-format="YYYY-MM-DD HH:mm:ss"
            placeholder="选择漏打卡的时间"
            style="width: 100%"
          />
        </el-form-item>
        <el-form-item label="打卡类型">
          <el-radio-group v-model="makeupForm.punchType">
            <el-radio-button label="AUTO">自动判定</el-radio-button>
            <el-radio-button label="CHECK_IN">上班</el-radio-button>
            <el-radio-button label="CHECK_OUT">下班</el-radio-button>
          </el-radio-group>
        </el-form-item>
        <el-form-item label="补卡原因">
          <el-input v-model="makeupForm.reason" type="textarea" :rows="3" maxlength="200" show-word-limit
                    placeholder="例如：设备故障未能打卡" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button :disabled="makeupSubmitting" @click="makeupVisible = false">取消</el-button>
        <el-button type="primary" :loading="makeupSubmitting" @click="submitMakeup">提交申请</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { attendanceApi, makeupApi } from '@/api'
import { ElMessage } from 'element-plus'
import { useAuthStore } from '@/stores/auth'
import {
  formatDate,
  formatDateTime,
  formatMinutes,
  punchStatusText,
  punchStatusType,
} from '@/utils/attendance'

const auth = useAuthStore()
const loading = ref(false)
// 加载失败与「没有数据」是两件事，用独立标志驱动告警与重试
const loadError = ref(false)
const rows = ref([])
const range = ref([])
const summary = reactive({ days: 0, normal: 0, late: 0, lateMinutes: 0 })

const hasEmployeeNo = computed(() => Boolean(auth.user?.employeeNo))

let detailRequest = 0
async function load() {
  const request = ++detailRequest
  loading.value = true
  loadError.value = false
  try {
    const params = {}
    if (Array.isArray(range.value) && range.value.length === 2) {
      params.from = range.value[0]
      params.to = range.value[1]
    }
    const data = await attendanceApi.my(params)
    if (request !== detailRequest) return
    rows.value = Array.isArray(data) ? data : []

    summary.days = rows.value.length
    summary.normal = rows.value.filter((r) => r.attendanceStatus === 'NORMAL').length
    summary.late = rows.value.filter((r) => Number(r.lateMinutes || 0) > 0).length
    summary.lateMinutes = rows.value.reduce((sum, r) => sum + Number(r.lateMinutes || 0), 0)
  } catch {
    if (request !== detailRequest) return
    loadError.value = true
  } finally {
    if (request === detailRequest) loading.value = false
  }
}

// ---------- 补卡申请 ----------
const makeupVisible = ref(false)
const makeupSubmitting = ref(false)
const makeupLoading = ref(false)
const myRequests = ref([])
const makeupForm = reactive({ punchTime: '', punchType: 'AUTO', reason: '' })

const STATUS_TEXT = { pending: '待审批', approved: '已通过', rejected: '已驳回', canceled: '已撤销' }
const STATUS_TAG = { pending: 'warning', approved: 'success', rejected: 'danger', canceled: 'info' }
function statusText(s) {
  return STATUS_TEXT[s] || s || '—'
}
function statusTagType(s) {
  return STATUS_TAG[s] || 'info'
}

function openMakeup() {
  makeupForm.punchTime = ''
  makeupForm.punchType = 'AUTO'
  makeupForm.reason = ''
  makeupVisible.value = true
}

async function submitMakeup() {
  if (makeupSubmitting.value || !hasEmployeeNo.value || profileError.value) return
  if (!makeupForm.punchTime) {
    ElMessage.warning('请选择补卡时间')
    return
  }
  if (!makeupForm.reason.trim()) {
    ElMessage.warning('请填写补卡原因')
    return
  }
  makeupSubmitting.value = true
  try {
    await makeupApi.submit({
      punchTime: makeupForm.punchTime,
      punchType: makeupForm.punchType,
      reason: makeupForm.reason.trim(),
    })
    ElMessage.success('已提交，等待审批')
    makeupVisible.value = false
    requestPage.value = 1
    await loadMyRequests()
  } catch {
    /* 错误提示由拦截器统一处理 */
  } finally {
    makeupSubmitting.value = false
  }
}

const makeupError = ref(false)
const requestPage = ref(1)
const requestTotal = ref(0)
const requestSize = 20
let requestSequence = 0

async function loadMyRequests() {
  if (!auth.hasPerm('makeup:submit')) return
  const sequence = ++requestSequence
  makeupLoading.value = true
  try {
    const data = await makeupApi.mine({ page: requestPage.value, size: requestSize })
    if (sequence !== requestSequence) return
    myRequests.value = data?.records || []
    requestTotal.value = Number(data?.total || 0)
    makeupError.value = false
  } catch {
    if (sequence === requestSequence) makeupError.value = true
  } finally {
    if (sequence === requestSequence) makeupLoading.value = false
  }
}

const refreshing = ref(false)
const profileError = ref(false)
async function refreshAll() {
  if (refreshing.value) return
  refreshing.value = true
  try {
    await auth.refreshProfile()
    profileError.value = false
  } catch {
    profileError.value = true
  } finally {
    await Promise.all([load(), loadMyRequests()])
    refreshing.value = false
  }
}
onMounted(refreshAll)
</script>

<style scoped>
.my-attendance {
  display: grid;
  gap: 14px;
}
.summary-row {
  row-gap: 12px;
}
.summary-card {
  border-radius: 10px;
  border: 1px solid var(--tp-border);
}
.summary-card :deep(.el-card__body) {
  padding: 14px 16px;
}
.summary-card .label {
  font-size: 12px;
  color: var(--tp-muted);
}
.summary-card .value {
  margin-top: 6px;
  font-size: 24px;
  font-weight: 650;
  color: var(--tp-ink);
}
.summary-card .value.small {
  font-size: 18px;
}
.summary-card.ok .value {
  color: #059669;
}
.summary-card.warn .value {
  color: var(--tp-amber);
}
.summary-card.info .value {
  color: var(--tp-accent);
}
.list-card {
  border-radius: 10px;
  border: 1px solid var(--tp-border);
}
.header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
.header .title {
  font-size: 14px;
  font-weight: 600;
  color: var(--tp-ink);
}
.header .actions {
  display: flex;
  gap: 10px;
  align-items: center;
}
.no-emp-tip {
  margin-bottom: 12px;
}
.warn {
  color: var(--tp-amber);
  font-size: 12.5px;
}
.muted {
  color: var(--tp-text-faint);
}

.load-error {
  margin-bottom: 10px;
  border-radius: 8px;
}
.my-attendance { grid-template-columns:minmax(0,1fr) }
.load-error .el-button.is-link {
  min-height: 36px;
  padding: 0 8px;
  font-weight: 600;
  text-decoration: underline;
  text-underline-offset: 3px;
}
@media (max-width: 670px) {
  .load-error .el-button.is-link, .makeup-card .card-head .el-button { min-height: 40px }
}
.card-head { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:8px }
.card-head span { display:inline-flex; align-items:center }
.makeup-card .el-pagination { margin-top:12px; justify-content:flex-end; flex-wrap:wrap }
.summary-card .label { display:flex; align-items:center; height:24px; font-size:13px }
.header .actions { min-width:0; max-width:100% }
.header .actions :deep(.el-range-editor) { min-width:0; flex:1 1 250px }
@media(max-width:550px) {
  .header .actions { width:100%; gap:6px }
  .header .actions :deep(.el-button) { padding-inline:10px }
  .header .actions :deep(.el-range-input) { font-size:12px; min-width:0 }
  .header .actions :deep(.el-range-editor) { padding:0 4px }
  .header .actions :deep(.el-range-separator) { padding:0 1px }
}
</style>
