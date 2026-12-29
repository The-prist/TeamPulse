<script setup>
import { computed, ref } from 'vue'
import { hasTag } from '@/utils/libraryTags'

const props = defineProps({ tags: Array, selected: Array, compact: Boolean, preview: Boolean })
const emit = defineEmits(['filter'])
const expanded = ref(false)
const limit = computed(() => props.compact ? 1 : 3)
const shown = computed(() => props.preview || expanded.value ? props.tags : props.tags.slice(0, limit.value))
</script>

<template>
  <div v-if="tags?.length" class="file-tags" :class="{ compact, expanded, preview }">
    <template v-for="tag in shown" :key="tag">
      <span v-if="preview" class="confirmed">#{{ tag }}</span>
      <button v-else type="button" :title="'#' + tag" :aria-label="'筛选标签 ' + tag" :aria-pressed="hasTag(selected, tag)"
        @click="emit('filter', tag)"><span>#{{ tag }}</span></button>
    </template>
    <button v-if="!preview && tags.length > limit" class="more-tags" :aria-expanded="expanded"
      :aria-label="expanded ? '收起文件标签' : '显示全部 ' + tags.length + ' 个标签'" @click="expanded = !expanded">
      {{ expanded ? '收起' : '+' + (tags.length - limit) }}
    </button>
  </div>
</template>

<style scoped>
.file-tags{display:flex;align-items:center;flex-wrap:wrap;gap:4px;margin:0 0 4px 42px;min-width:0}
.file-tags button,.confirmed{
  border:0;border-radius:5px;max-width:100%;box-sizing:border-box;font:inherit;font-size:12px;line-height:1.5;
  color:var(--tp-accent);background:color-mix(in srgb,var(--tp-tint) 65%,var(--tp-surface));padding:3px 7px;
  text-align:left;overflow-wrap:anywhere;white-space:normal
}
.file-tags button{cursor:pointer;min-height:26px}
.file-tags button:hover{box-shadow:inset 0 0 0 1px currentColor}
.file-tags button[aria-pressed=true]{color:white;background:var(--tp-highlight)}
.file-tags .more-tags{background:var(--tp-canvas);color:var(--tp-muted);min-width:28px;text-align:center}
.file-tags.compact{margin-left:0}
.file-tags.compact:not(.expanded) button:first-child:not(:last-child){max-width:calc(100% - 43px)}
.file-tags.compact:not(.expanded) span{display:block;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.file-tags.preview{margin:9px 0 0}
@media(pointer:coarse){.file-tags button{min-height:33px}}
</style>
