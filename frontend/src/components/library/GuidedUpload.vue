<script setup>
import { computed, inject, onBeforeUnmount, ref, shallowRef } from 'vue'
import { libraryClientKey } from '@/utils/librarySession'
import { librarySnapshot, requireSameFiles } from '@/utils/librarySnapshot'
import { draftTags } from '@/utils/libraryTags'
import { folderResolver, uploadPlan, uploadGuidedFile, validLibraryName } from '@/utils/libraryUpload'
import TagDialog from './TagDialog.vue'
import TagEditor from './TagEditor.vue'

const props = defineProps({
  space: String, spaceName: String, model: String, suggestions: Array,
  files: Array, path: Array, reload: Function, current: Function, unavailable: Boolean, sessionIssue: String
})
const http = inject(libraryClientKey)
const emit = defineEmits(['close', 'review', 'uncertain'])
const target = props.path.map(({ id, name }) => ({ id, name }))
const targetIds = target.length ? [target.at(-1).id] : []
const expected = librarySnapshot(props.files, targetIds)
const destination = [props.spaceName, ...target.map(f => f.name)].join(' / ')
const base = '/library/' + props.space
const ctrl = new AbortController()
const config = { silent: true, signal: ctrl.signal, timeout: 90000 }
const dialog = ref()
defineExpose({ confirmNavigation: () => dialog.value?.confirmNavigation() ?? true })
const picker = ref()
const directory = ref()
const editor = ref()
const files = shallowRef([])
const folder = ref(false)
const directoryTag = ref(false)
const category = ref('')
const tags = ref([])
const pending = ref('')
const local = ref(false)
const useModel = ref(false)
const busy = ref(false)
const progress = ref('')
const issue = ref('')
const results = ref([])
const done = ref(false)
const saved = computed(() => results.value.filter(row => row.id))
const uncertain = computed(() => results.value.filter(row => row.unknown))
const dirty = computed(() => !done.value && !!(files.value.length || tags.value.length || pending.value || category.value))
const currentById = computed(() => new Map(props.files.map(f => [f.id, f])))
const preview = computed(() => {
  const draft = draftTags(tags.value, pending.value)
  return { rows: uploadPlan(files.value, draft.tags, directoryTag.value), error: draft.error }
})
const accepted = computed(() => preview.value.rows.filter(row => !row.problem))
const conflict = computed(() => preview.value.rows.some(row => row.tagProblem))
const badCategory = computed(() => category.value.trim() && !validLibraryName(category.value.trim(), 60))
const canUpload = computed(() => !props.sessionIssue && accepted.value.length && !conflict.value && !badCategory.value && !preview.value.error)
const name = file => file.webkitRelativePath || file.name
const label = row => row.tags.length ? row.tags.map(tag => '#' + tag).join('、') : '无标签'

function choose(event, isFolder) {
  if (busy.value || !event.target.files.length) return
  if (files.value.length) useModel.value = false
  files.value = Array.from(event.target.files)
  event.target.value = ''
  folder.value = isFolder
  directoryTag.value = false
  issue.value = ''
}
function guard() {
  http.checkSession()
  if (ctrl.signal.aborted || !props.current()) throw Error('目录或空间已变化，请重新选择。')
}
async function refresh() {
  busy.value = true
  progress.value = '正在核对文件清单…'
  try {
    guard()
    await props.reload(ctrl.signal)
    issue.value = ''
  } catch (e) {
    issue.value = '文件列表刷新失败。' + e.message + ' 请重新加载，勿重复上传。'
    emit('uncertain')
  } finally { busy.value = false; progress.value = '' }
}
async function upload() {
  if (busy.value || done.value || !canUpload.value) return
  const confirmed = editor.value.commit()
  if (!confirmed) return
  const plan = uploadPlan(files.value, confirmed, directoryTag.value)
  const primary = category.value.trim()
  const analyze = local.value || useModel.value
  const ai = useModel.value
  busy.value = true
  issue.value = ''
  progress.value = '正在核对目标目录…'
  try {
    guard()
    const latest = await http.get(base, config)
    guard()
    requireSameFiles(expected, latest, targetIds)
    const parentFor = folderResolver(latest, target, (parent, name, expectedPath) => {
      guard()
      return http.post(base + '/folder', { expectedPath }, { ...config, params: { parent, name } })
    })
    const send = (parent, body) => http.post(base + '/upload', body, {
      ...config, params: { parent }, headers: { 'Content-Type': 'multipart/form-data' }
    })
    for (const [index, row] of plan.entries()) {
      guard()
      const status = { name: name(row.file), problem: row.problem }
      progress.value = '上传 ' + (index + 1) + ' / ' + plan.length
      if (!row.problem) Object.assign(status, await uploadGuidedFile(row, primary, parentFor, guard, send))
      results.value.push(status)
      if (status.id && analyze) {
        guard()
        progress.value = '提取建议与摘要 ' + (index + 1) + ' / ' + plan.length
        try {
          await http.post(base + '/' + status.id + '/insights', { revision: 1, useModel: ai }, config)
          status.analyzed = true
        } catch (e) { status.analysisIssue = e.message || '提取失败' }
      }
    }
    guard()
    done.value = true
    await refresh()
    dialog.value?.top()
  } catch (e) {
    if (ctrl.signal.aborted) return
    done.value = !!results.value.length
    issue.value = e.message || '导入未完成，请核对目录和文件。'
    dialog.value?.top()
  } finally {
    busy.value = false
    progress.value = ''
  }
}
onBeforeUnmount(() => ctrl.abort())
</script>

<template>
  <TagDialog ref="dialog" title="带标签上传" dialog-class="guided-upload" :dirty="dirty" :busy="busy" @close="emit('close')">
    <div v-if="sessionIssue || issue" class="tag-alert" role="alert">{{ sessionIssue || issue }}</div>
    <div v-else-if="done && unavailable" class="tag-alert" role="alert">标签保存结果尚未核对，请重新加载后再编辑。</div>
    <div class="tag-meta">
      <small>上传到</small> <strong>{{ destination }}</strong>
      <p v-if="space.startsWith('t')"><small>此处的文件、标签和摘要对团队成员可见。</small></p>
    </div>
    <template v-if="!done">
      <div class="tag-line choose">
        <el-button icon="Document" :disabled="busy" @click="picker.click()">选择文件</el-button>
        <el-button icon="FolderOpened" :disabled="busy" @click="directory.click()">选择文件夹</el-button>
        <HelpTip label="选择文件" text="支持 DOCX、PDF、TXT、Markdown、PNG 和 JPEG，单份不超过 8 MB。重新选择会替换待上传清单。文件夹保留子目录结构，空目录除外。"/>
      </div>
      <input ref="picker" type="file" hidden multiple accept=".docx,.pdf,.txt,.md,.png,.jpg,.jpeg" @change="choose($event, false)">
      <input ref="directory" type="file" hidden multiple webkitdirectory @change="choose($event, true)">
      <p v-if="files.length" class="selection" aria-live="polite">
        <strong>已选 {{ files.length }} 份</strong>
        <span>{{ name(files[0]) }}{{ files.length > 1 ? ' 等' : '' }}</span>
      </p>
      <small v-else>每份不超过 8 MB。标签和主分类均可留空。</small>
      <div class="tag-section classification">
        <label for="guided-category">主分类</label>
        <HelpTip label="主分类" text="整批使用同一个主分类。留空时按正文规则逐份归类。快速上传的模型归类选项不适用于这里。"/>
        <el-input id="guided-category" v-model="category" clearable aria-label="主分类" :disabled="busy" placeholder="留空按正文自动归类"/>
      </div>
      <p v-if="badCategory" role="alert" class="tag-warning">主分类限 60 字，不能只用点或包含斜杠等文件名禁用字符。</p>
      <TagEditor ref="editor" v-model="tags" v-model:pending="pending" :suggestions="suggestions" :disabled="busy" label="共同标签"/>
      <div v-if="folder" class="tag-line">
        <el-checkbox v-model="directoryTag" :disabled="busy">使用上级文件夹名作标签</el-checkbox>
        <HelpTip label="目录标签" text="每份文件再加一个标签，取自它所在的直接上级文件夹。相同标签只保留一次。请在清单中核对后再上传。"/>
      </div>
      <div class="tag-section">
        <div class="tag-line">
          <strong>上传后提取</strong>
          <HelpTip label="标签建议" text="两种方式都从已识别的原文摘录摘要。模型仅根据正文样本推荐标签。建议需要逐份核对并保存，不会更改主分类。"/>
        </div>
        <div class="tag-line">
          <el-checkbox v-model="local" :disabled="busy" @change="value => { if(value) useModel = false }">本地提取标签和摘要</el-checkbox>
          <el-checkbox v-if="model" v-model="useModel" :disabled="busy" @change="value => { if(value) local = false }">使用模型推荐标签</el-checkbox>
        </div>
        <small v-if="model">仅勾选模型推荐时，会将每份文件的部分正文发送给 {{ model }}。摘要在本地提取。</small>
        <small v-else>未配置模型，本地提取不会发送正文。</small>
      </div>
      <div v-if="files.length" class="tag-section summary">
        <strong>上传清单</strong>
        <p v-if="preview.error" class="tag-warning">请先修正上方标签。</p>
        <template v-else>
          <p><small>主分类 {{ category.trim() || '按正文自动归类' }}，{{ useModel ? '请求模型推荐' : local ? '本地提取' : '不提取建议或摘要' }}</small></p>
          <p v-if="conflict" class="tag-warning" role="alert">目录标签无效或数量超限。请减少共同标签，或取消使用文件夹名。</p>
          <p v-else-if="files.length > accepted.length" class="tag-warning">将跳过 {{ files.length - accepted.length }} 份不符合要求的文件。</p>
          <div class="upload-row" v-for="(row,index) in preview.rows" :key="index">
            {{ name(row.file) }}
            <small :class="{'tag-warning': row.problem}">{{ row.problem || label(row) }}</small>
          </div>
        </template>
      </div>
    </template>
    <template v-else>
      <strong role="status">已保存 {{ saved.length }} 份，未保存 {{ results.length - saved.length - uncertain.length }} 份</strong>
      <p v-if="uncertain.length" class="tag-warning">另有 {{ uncertain.length }} 份保存结果不明，请先核对文件列表。</p>
      <p v-if="saved.length"><small>可逐份核对建议并保存标签，也可稍后在“更多操作”中查看。</small></p>
      <div v-for="(row,index) in results" :key="index" class="upload-row">
        <strong>{{ row.name }}</strong>
        <small v-if="!row.id" class="tag-warning">{{ row.unknown ? '结果不明' : '未保存' }} · {{ row.problem }}</small>
        <template v-else>
          <small>已保存{{ row.analyzed ? '，可核对建议与摘要' : '' }}</small>
          <p v-if="row.analysisIssue" class="tag-warning">提取未完成，可单独重试。{{ row.analysisIssue }}</p>
          <small v-if="currentById.has(row.id)">{{ currentById.get(row.id).category }} · {{ label(currentById.get(row.id)) }}</small>
          <el-button v-if="currentById.has(row.id)" link type="primary" :disabled="busy || unavailable" :aria-label="'核对标签与摘要 ' + row.name"
            @click="emit('review', currentById.get(row.id))">核对标签与摘要</el-button>
          <small v-else class="tag-warning">暂时无法读取，请刷新文件列表。</small>
        </template>
      </div>
    </template>
    <template #actions="{close}">
      <span v-if="busy" role="status">{{ progress }}</span>
      <span v-else-if="!done && files.length">待上传 {{ accepted.length }} 份</span>
      <el-button v-if="done && !sessionIssue && (issue || unavailable)" :disabled="busy" @click="refresh">重新加载</el-button>
      <el-button v-if="!busy" :type="done ? 'primary' : 'default'" @click="close">{{ done ? '完成' : '取消' }}</el-button>
      <el-button v-if="!done" type="primary" :disabled="!canUpload" :loading="busy" @click="upload">确认上传</el-button>
    </template>
  </TagDialog>
</template>

<style scoped>
.choose{margin-bottom:6px}
.choose .el-button{padding:8px 11px;height:36px}
.selection{display:flex;align-items:baseline;gap:9px}
.selection strong{flex:none;color:var(--tp-accent)}
.selection span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--tp-muted);font-size:13px}
.classification{display:grid;align-items:center;grid-template-columns:auto auto 1fr;gap:6px;margin-bottom:10px;font-weight:600}
.classification :deep(.el-input__wrapper){min-height:36px}
.tag-line .el-checkbox{margin-right:10px;white-space:normal;height:auto;min-height:32px}
.upload-row{border-top:1px solid var(--tp-line);padding:7px 0}
.upload-row small{display:block}
@media(max-width:380px){
  .choose .el-button{padding:8px;font-size:13px}
  .classification{grid-template-columns:auto 1fr;gap:4px}
  .classification .el-input{grid-column:1/-1}
}
</style>
