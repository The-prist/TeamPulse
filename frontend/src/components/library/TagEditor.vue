<script setup>
import { computed, nextTick, ref, useId } from 'vue'
import { addTags, draftTags, hasTag, MAX_TAGS, tagKey } from '@/utils/libraryTags'

const props = defineProps({
  label: { type: String, default: '标签' },
  suggestions: { type: Array, default: () => [] },
  source: { type: String, default: '本空间最近使用' },
  disabled: Boolean
})
const tags = defineModel({ type: Array, required: true })
const pending = defineModel('pending', { type: String, required: true })
const id = useId()
const field = ref()
const error = ref('')
const note = ref('')
const more = ref(false)
const preview = computed(() => draftTags(tags.value, pending.value))
const candidates = computed(() => {
  const term = tagKey(pending.value).replace(/^#/, '').trim()
  return props.suggestions.filter(tag => !hasTag(tags.value, tag) && tagKey(tag).includes(term))
})

function add(values, typed = false) {
  if (props.disabled) return false
  error.value = note.value = ''
  try {
    const next = addTags(tags.value, values)
    if (next.length < tags.value.length + values.length) note.value = '相同标签只保留一次'
    tags.value = next
    if (typed) pending.value = ''
    return next
  } catch (e) {
    error.value = e.message
    return false
  }
}
function commit(value = pending.value) {
  if (props.disabled) return false
  const result = draftTags(tags.value, value)
  error.value = result.error || ''
  if (error.value) {
    field.value?.focus()
    return false
  }
  note.value = result.duplicate ? '相同标签只保留一次' : ''
  tags.value = result.tags
  pending.value = ''
  return result.tags
}
function keydown(event) {
  if (event.isComposing || event.keyCode === 229) return
  if (['Enter', ',', '，'].includes(event.key)) {
    event.preventDefault()
    commit()
  }
}
function onInput(event) {
  pending.value = event.target.value
  error.value = note.value = ''
  if (!event.isComposing && /[,，]$/.test(event.target.value)) commit(event.target.value)
}
function onPaste(event) {
  // Single-line inputs otherwise concatenate newline-separated labels silently.
  if (/[\p{Cc}\p{Cs}\p{Zl}\p{Zp}]/u.test(event.clipboardData?.getData('text/plain') || '')) {
    event.preventDefault()
    error.value = '粘贴内容含换行或控制字符，请用逗号分隔标签'
  }
}
function remove(tag) {
  tags.value = tag ? tags.value.filter(t => t !== tag) : []
  if (!tag) pending.value = ''
  error.value = note.value = ''
  nextTick(() => field.value?.focus())
}
defineExpose({ commit, add })
</script>

<template>
  <section class="tag-editor">
    <div class="tag-line">
      <label :for="id">{{ label }}</label>
      <HelpTip label="标签用法" text="每份文件只有一个主分类，可加多个标签。输入后按回车或逗号，也可直接保存最后一个标签。每个标签限 24 字。标签只用于筛选，不能作为原文依据。"/>
      <small :class="{'tag-warning': preview.tags.length > MAX_TAGS}">{{ preview.tags.length }} / {{ MAX_TAGS }}</small>
      <el-button v-if="tags.length || pending" class="clear" link :disabled="disabled" @click="remove()">清空标签</el-button>
    </div>
    <div v-if="tags.length" class="tag-strip">
      <button type="button" class="tag-chip" v-for="tag in tags" :key="tag"
        :aria-label="'移除标签 ' + tag" :disabled="disabled" @click="remove(tag)">
        <span>#{{ tag }}</span><el-icon><Close/></el-icon>
      </button>
    </div>
    <div class="entry-line">
      <input :id="id" ref="field" type="text" :value="pending" autocomplete="off" aria-label="标签输入"
        placeholder="回车或逗号分隔" :disabled="disabled" :aria-invalid="!!(error || preview.error)" :aria-describedby="id+'-note'"
        @keydown="keydown" @input="onInput" @compositionend="onInput" @paste="onPaste">
      <el-button :disabled="disabled || !pending.trim()" aria-label="添加标签" @click="commit();field?.focus()">添加</el-button>
    </div>
    <div :id="id+'-note'" aria-live="polite">
      <small v-if="error || preview.error" class="tag-warning" role="alert">{{ error || preview.error }}</small>
      <small v-else-if="note">{{ note }}</small>
    </div>
    <div v-if="candidates.length" class="tag-strip suggestions">
      <small>{{ source }}</small>
      <button v-for="tag in candidates.slice(0, more ? 40 : 5)" :key="tag" type="button" class="tag-chip"
        :aria-label="'选用标签 ' + tag" :disabled="disabled" @click="add([tag], true);field?.focus()">#{{ tag }}</button>
      <el-button v-if="candidates.length > 5" link :aria-expanded="more" :disabled="disabled" @click="more = !more">
        {{ more ? '收起' : '更多' }}
      </el-button>
      <small v-if="more && candidates.length > 40">输入标签名可查找更多</small>
    </div>
  </section>
</template>

<style scoped>
.tag-editor label{font-weight:600}
.clear{margin-left:auto}
.tag-editor .tag-strip{margin:6px 0}
.entry-line{display:flex;gap:8px;margin:5px 0 0}
.entry-line input{flex:1;min-width:0;border-radius:8px;padding:6px 10px;border:1px solid var(--tp-field-border);font:inherit;background:var(--tp-surface);color:var(--tp-ink)}
.entry-line input::placeholder{color:var(--tp-muted)}
.entry-line .el-button{height:38px}
.tag-editor .suggestions{margin:9px 0 0}
.suggestions .tag-chip{background:transparent;box-shadow:inset 0 0 0 1px var(--tp-line)}
.suggestions .tag-chip:hover{background:var(--tp-tint)}
</style>
