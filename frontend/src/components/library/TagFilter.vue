<script setup>
import { computed, ref } from 'vue'
import { tagIndex, matchesTags, hasTag, tagKey } from '@/utils/libraryTags'
import TagDialog from './TagDialog.vue'

const props = defineProps({ files: Array, selected: Array })
const emit = defineEmits(['apply', 'close'])
const dialog = ref()
const draft = ref([...props.selected])
const query = ref('')
const index = computed(() => tagIndex(props.files))
const matching = computed(() => props.files.filter(f => f.kind !== 'folder' && matchesTags(f, draft.value)))
const counts = computed(() => new Map(tagIndex(matching.value).map(item => [item.key, item.ids.size])))
const choices = computed(() => {
  const q = tagKey(query.value).replace(/^#/, '')
  return index.value.filter(item => !hasTag(draft.value, item.tag) && item.key.includes(q))
})
function apply() {
  emit('apply', draft.value)
  dialog.value.finish()
}
</script>

<template>
  <TagDialog ref="dialog" title="按标签筛选" dialog-class="tag-filter" @close="emit('close')">
    <div class="tag-line">
      <strong>同时包含所选标签</strong>
      <HelpTip label="标签筛选" text="先按目录、分类和搜索条件缩小范围，再选择标签。数字表示加入该标签后能找到的文件数。标签只限定范围，问答和报告以原文为依据。"/>
    </div>
    <div v-if="draft.length" class="tag-strip chosen">
      <button v-for="tag in draft" :key="tag" type="button" class="tag-chip" :aria-label="'取消选择 ' + tag"
        @click="draft = draft.filter(t => t !== tag)"><span>#{{ tag }}</span><el-icon><Close/></el-icon></button>
      <el-button link @click="draft = []">清空已选</el-button>
    </div>
    <label for="tag-search-name">可用标签</label>
    <el-input id="tag-search-name" v-model="query" prefix-icon="Search" aria-label="搜索标签" placeholder="输入标签名" clearable/>
    <div class="tag-strip choices">
      <button v-for="item in choices" :key="item.key" type="button" class="tag-chip" @click="draft.push(item.tag)">
        <span>#{{ item.tag }}</span><small>{{ counts.get(item.key) || 0 }} 份</small>
      </button>
      <small v-if="!choices.length">{{ !index.length ? '当前范围暂无已保存的标签。可在文件的“更多操作”里添加。' : query ? '没有匹配的标签，请换个关键词。' : '已选中全部可用标签。' }}</small>
    </div>
    <template #actions="{ close }">
      <span aria-live="polite">匹配 {{ matching.length }} 份</span>
      <el-button @click="close">取消</el-button>
      <el-button type="primary" @click="apply">应用筛选</el-button>
    </template>
  </TagDialog>
</template>

<style scoped>
.chosen,.choices{margin-top:10px}
label{display:block;margin:14px 0 5px;font-size:13px;color:var(--tp-muted)}
.choices .tag-chip{background:var(--tp-bg-subtle)}
.choices small{flex:none}
</style>
