<script setup>
import { computed, inject, onBeforeUnmount, onMounted, ref } from 'vue'
import SourceContext from '@/components/SourceContext.vue'
import { hasTag, staleTagError } from '@/utils/libraryTags'
import { libraryClientKey, LibrarySessionChanged } from '@/utils/librarySession'

const http = inject(libraryClientKey)
const props = defineProps({
  file: Object, space: String, model: String, draft: Array, disabled: Boolean
})
const emit = defineEmits(['adopt', 'busy', 'stale'])
const result = ref()
const loading = ref('')
const issue = ref('')
const ctrl = new AbortController()
const url = '/library/' + props.space + '/' + props.file.id + '/insights'
const groups = computed(() => {
  if (!result.value?.generated) return []
  const { tags, modelTags } = result.value
  return [
    { label: '模型建议', tags: tags.filter(t => modelTags.includes(t)) },
    { label: '本地提取', tags: tags.filter(t => !modelTags.includes(t)) }
  ].filter(group => group.tags.length)
})

async function request(useModel) {
  if (loading.value || (useModel !== undefined && (props.disabled || !props.file.editable))) return
  loading.value = useModel === undefined ? '正在读取摘要…' : useModel ? '正在请求模型建议…' : '正在提取原文…'
  issue.value = ''
  if (useModel !== undefined) emit('busy', true)
  const config = { silent: true, signal: ctrl.signal, timeout: 90000 }
  try {
    const next = useModel === undefined
      ? await http.get(url, config)
      : await http.post(url, { revision: props.file.revision, useModel }, config)
    if (ctrl.signal.aborted) return
    if (next.revision !== props.file.revision) {
      emit('stale')
      return
    }
    result.value = next
  } catch (e) {
    if (ctrl.signal.aborted) return
    if (e instanceof LibrarySessionChanged) return
    if (staleTagError(e)) emit('stale')
    issue.value = (e.message || '摘要与建议暂不可用') + '。文件仍可使用。'
  } finally {
    loading.value = ''
    if (useModel !== undefined && !ctrl.signal.aborted) emit('busy', false)
  }
}
onMounted(() => request())
onBeforeUnmount(() => { ctrl.abort(); emit('busy', false) })
</script>

<template>
  <section class="tag-section insights">
    <div class="tag-line">
      <strong>建议与摘要</strong>
      <HelpTip label="提取方式" text="摘要始终从已识别的原文摘录。模型仅根据抽取的正文样本推荐标签。重新提取会更新建议与摘要，不会改动标签草稿。"/>
      <small v-if="result?.generated">{{ result.modelUsed ? '模型 ' + result.engine : '本地提取' }} · v{{ result.revision }}</small>
    </div>
    <div v-if="file.editable" class="tag-line insight-actions">
      <el-button :disabled="disabled || !!loading" @click="request(false)">提取本地摘要</el-button>
      <el-button v-if="model" :disabled="disabled || !!loading" @click="request(true)">使用模型推荐</el-button>
    </div>
    <small v-if="model && file.editable">使用模型时，会将部分正文发送给 {{ model }}。采用建议后还需保存标签。</small>
    <small v-else-if="file.editable">未配置模型，可在本地提取标签和原文摘要。</small>
    <p v-if="loading" role="status">{{ loading }}</p>
    <p v-if="issue" class="tag-warning" role="alert">
      {{ issue }}
      <el-button link :disabled="!!loading" @click="request()">重新读取</el-button>
    </p>
    <template v-if="result?.generated">
      <div class="tag-strip" v-for="group in groups" :key="group.label">
        <small>{{ group.label }}</small>
        <template v-for="tag in group.tags" :key="tag">
          <button v-if="file.editable && !hasTag(draft, tag)" type="button" class="tag-chip"
            :disabled="disabled || !!loading" :aria-label="'采用标签 ' + tag" @click="emit('adopt', tag)">
            <el-icon><Plus/></el-icon><span>#{{ tag }}</span>
          </button>
          <span v-else class="adopted">#{{ tag }}{{ file.editable ? '（已加入）' : '' }}</span>
        </template>
      </div>
      <p v-if="!groups.length"><small>未提取到合适的标签。</small></p>
      <h4>原文摘录</h4>
      <article v-for="(part, i) in result.summary" :key="i">
        <p>{{ part.text }}</p>
        <div class="tag-line">
          <small>{{ part.locator }} · v{{ result.revision }}</small>
          <SourceContext :space="space" :source="{ ...part, id: file.id, revision: result.revision }" excerpt/>
        </div>
      </article>
      <small v-if="!result.summary.length">没有可摘录的正文。</small>
    </template>
    <small v-else-if="!loading && !issue && !file.editable">暂无已保存的建议或摘要。</small>
  </section>
</template>

<style scoped>
.insight-actions,.insights .tag-strip{margin:8px 0}
.insight-actions .el-button{padding:8px 11px}
.adopted{font-size:13px;color:var(--tp-muted)}
h4{margin:15px 0 6px;font-size:14px}
article{margin:8px 0;padding:4px 0 4px 12px;border-left:3px solid var(--tp-line)}
article p{white-space:pre-wrap;line-height:1.7}
</style>
