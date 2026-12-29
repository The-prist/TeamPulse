<script setup>
import { computed, onBeforeUnmount, ref } from 'vue'
import { ElMessage } from 'element-plus'
import http from '@/api/http'
import { applyTagDelta, draftTags, hasTag, tagChanges, tagDelta, tagIndex } from '@/utils/libraryTags'
import TagDialog from './TagDialog.vue'
import TagEditor from './TagEditor.vue'
import TagInsights from './TagInsights.vue'

const props = defineProps({
  documents: Array, batch: Boolean, space: String, model: String,
  suggestions: Array, reload: Function, path: Function
})
const emit = defineEmits(['close', 'uncertain'])
const ctrl = new AbortController()
const dialog = ref()
defineExpose({ confirmNavigation: () => dialog.value?.confirmNavigation() ?? true })
const editor = ref()
const busy = ref(false)
const extracting = ref(false)
const conflict = ref(false)
const reviewed = ref(false)
const notice = ref('')
const mode = ref('add')
const pending = ref('')
const rows = ref(props.batch ? props.documents.filter(f => f.editable) : props.documents)
const skipped = props.documents.length - rows.value.length
const file = computed(() => rows.value[0])
const draft = ref(props.batch ? [] : [...(file.value.tags || [])])
const removing = computed(() => props.batch && mode.value === 'remove')
const suggestions = computed(() => removing.value ? tagIndex(rows.value).map(x => x.tag) : props.suggestions)
const readonly = computed(() => !file.value?.editable)
const blocked = computed(() => busy.value || conflict.value)
const display = tags => tags.length ? tags.map(t => '#' + t).join('、') : '无标签'

// A batch removal applies only to files on which the user actually saw that tag.
// A concurrent addition on another file stays intact when we rebase the draft.
const original = new Map(rows.value.map(f => [f.id, f.tags || []]))
function preview(tags) {
  return rows.value.map(file => {
    if (!props.batch) return { file, tags }
    const initial = original.get(file.id)
    const delta = removing.value
      ? { add: [], remove: tags.filter(t => hasTag(initial, t)) }
      : { add: tags.filter(t => !hasTag(initial, t)), remove: [] }
    return { file, tags: applyTagDelta(file.tags || [], delta) }
  })
}
const pendingDraft = computed(() => draftTags(draft.value, pending.value))
const unmatched = computed(() => pendingDraft.value.tags.filter(t => !hasTag(suggestions.value, t)))
const changes = computed(() => preview(pendingDraft.value.tags))
const invalid = computed(() => changes.value.filter(row => row.tags.length > 12))
const count = computed(() => changes.value.filter(row => JSON.stringify(row.tags) !== JSON.stringify(row.file.tags || [])).length)
const dirty = computed(() => !!(pending.value.trim() || count.value || conflict.value || (props.batch && draft.value.length && !reviewed.value)))
function changeMode(next) {
  if (next === mode.value) return
  mode.value = next
  reviewed.value = false
  notice.value = ''
}
function stale() {
  conflict.value = true
  notice.value = '文件、标签或权限已变化。已保留草稿，请核对最新标签。'
  emit('uncertain')
  dialog.value?.top()
}

async function reload() {
  const fresh = await props.reload(ctrl.signal)
  if (ctrl.signal.aborted) return
  const byId = new Map(fresh.map(f => [f.id, f]))
  const current = rows.value.map(row => byId.get(row.id))
  if (current.some(f => !f || !f.editable || f.kind === 'folder')) {
    throw Error('文件已移除或无法编辑，请关闭后重新选择。')
  }
  if (!props.batch) draft.value = applyTagDelta(current[0].tags, tagDelta(file.value.tags, draft.value))
  rows.value = current
  reviewed.value = true
  conflict.value = false
  notice.value = count.value
    ? '已读入最新标签，并保留你的改动。请核对下方结果，再决定是否保存。'
    : '最新标签已符合草稿，无需重复保存。'
  dialog.value.top()
}
async function recheck() {
  if (busy.value || !conflict.value) return
  busy.value = true
  try { await reload() }
  catch (e) {
    notice.value = '核对失败，草稿已保留。' + e.message
    dialog.value?.top()
  } finally { busy.value = false }
}
async function save() {
  if (blocked.value || readonly.value || extracting.value) return
  const tags = editor.value.commit()
  if (!tags) return
  let updates
  try {
    updates = tagChanges(preview(tags))
    if (!updates.length) {
      notice.value = '没有需要保存的改动。'
      dialog.value.top()
      return
    }
  } catch (e) {
    notice.value = e.message
    dialog.value.top()
    return
  }
  busy.value = true
  let saved = false
  try {
    await http.put('/library/' + props.space + '/tags', { changes: updates }, { silent: true, signal: ctrl.signal })
    saved = true
    if (ctrl.signal.aborted) return
    await reload()
    if (ctrl.signal.aborted) return
    if (count.value) {
      notice.value = '标签已保存，但之后又有更新。请核对当前标签。'
      return
    }
    ElMessage.success('已保存 ' + updates.length + ' 份文件的标签')
    dialog.value.finish()
  } catch (e) {
    if (ctrl.signal.aborted) return
    if (!saved && [409, 40900, 403, 40300, 404, 40400].includes(e.code)) return stale()
    if (!saved && (e.code === 400 || e.code === 40000)) {
      notice.value = '标签未保存。' + e.message
      dialog.value.top()
      return
    }
    conflict.value = true
    notice.value = (saved ? '标签已保存，刷新失败。' : '暂时无法确认保存结果。') + e.message + ' 草稿已保留，请核对最新标签。'
    emit('uncertain')
    dialog.value.top()
  } finally { busy.value = false }
}
onBeforeUnmount(() => ctrl.abort())
</script>

<template>
  <TagDialog ref="dialog" :title="batch ? '批量标签' : '标签与摘要'" dialog-class="tag-review"
    :dirty="dirty && !readonly" :busy="busy" @close="emit('close')">
    <div v-if="notice" class="tag-alert" role="alert">{{ notice }}</div>
    <div v-if="batch" class="tag-meta">
      <strong>已选 {{ documents.length }} 份，可编辑 {{ rows.length }} 份</strong>
      <p v-if="skipped" class="tag-warning">将跳过 {{ skipped }} 份只读文件。</p>
      <p><small>只改指定标签，保留其余标签和主分类。</small></p>
    </div>
    <div v-else class="tag-meta">
      <strong>{{ file.name }}</strong>
      <p><small>{{ path(file) || '根目录' }} · 主分类 {{ file.category }} · v{{ file.revision }}{{ readonly ? ' · 只读' : '' }}</small></p>
      <p v-if="reviewed || readonly">当前标签 {{ display(file.tags || []) }}</p>
    </div>
    <template v-if="!readonly">
      <div v-if="batch" class="tag-line modes">
        <button v-for="item in ['add', 'remove']" :key="item" :aria-pressed="mode === item"
          :disabled="blocked || (!!(draft.length || pending) && mode !== item)" @click="changeMode(item)">
          {{ item === 'add' ? '添加' : '移除' }}
        </button>
        <small v-if="draft.length || pending">清空后可切换操作</small>
      </div>
      <TagEditor ref="editor" :key="mode" v-model="draft" v-model:pending="pending" :disabled="blocked"
        :label="batch ? (removing ? '要移除的标签' : '要添加的标签') : '文件标签'"
        :suggestions="suggestions" :source="removing ? '已选文件中使用' : '本空间最近使用'"/>
      <p v-if="removing && unmatched.length"><small class="tag-warning">{{ display(unmatched) }} 未在这些文件中使用。</small></p>
      <p v-if="invalid.length" class="tag-warning" role="alert">{{ invalid.length }} 份文件将超过 12 个标签，请减少标签。</p>
      <p v-if="!batch && !draft.length && file.tags?.length && !pending"><small class="tag-warning">保存后将移除此文件的全部标签。</small></p>
      <section class="tag-section" v-if="batch">
        <strong>更改预览</strong>
        <small aria-live="polite">　将更新 {{ count }} 份</small>
        <div v-for="row in changes" :key="row.file.id" class="preview-row">
          <span>{{ row.file.name }}</span>
          <small>{{ path(row.file) || '根目录' }} · v{{ row.file.revision }}</small>
          <small>当前 {{ display(row.file.tags || []) }}</small>
          <div :class="{'tag-warning':row.tags.length > 12}">保存后 {{ display(row.tags) }}</div>
        </div>
      </section>
    </template>
    <TagInsights v-if="!batch" :key="file.id + ':' + file.revision" :file="file" :space="space" :model="model"
      :draft="draft" :disabled="blocked" @busy="extracting = $event" @stale="stale" @adopt="editor?.add([$event])"/>
    <template #actions="{ close }">
      <el-button :disabled="busy" @click="close">{{ readonly || (reviewed && !dirty) ? '完成' : '取消' }}</el-button>
      <el-button v-if="conflict && !readonly" type="primary" :loading="busy" @click="recheck">核对最新标签</el-button>
      <el-button v-else-if="!readonly" type="primary" :loading="busy" :disabled="extracting || !!invalid.length || !!pendingDraft.error || (!count && !pending.trim())"
        @click="save">保存标签</el-button>
    </template>
  </TagDialog>
</template>

<style scoped>
.modes{margin:0 0 8px}
.modes button{background:var(--tp-surface);color:var(--tp-muted);padding:6px 15px;border:1px solid var(--tp-line);border-radius:8px;cursor:pointer;font:inherit}
.modes button[aria-pressed=true]{border-color:var(--tp-accent);background:var(--tp-tint);color:var(--tp-accent);font-weight:600}
.modes button:disabled{cursor:default}
.preview-row{padding:8px 0;border-bottom:1px solid var(--tp-line);font-size:13px}
.preview-row small{display:block}
.preview-row span{font-weight:600;font-size:14px}
</style>
