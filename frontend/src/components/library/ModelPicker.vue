<script setup>
import { useLibraryModel } from '@/stores/libraryModel'
const models = useLibraryModel()
</script>

<template>
  <select v-if="models.local" class="model-picker" aria-label="选择 AI 模型"
    :value="models.selected" :disabled="models.assistantBusy || models.libraryBusy"
    :title="models.selected===models.local ? '仅使用本机模型，不调用云端' : '优先使用 DeepSeek，服务不可用时自动改用本地 Qwen'"
    @change="models.choose($event.target.value)">
    <option :value="models.primary">DeepSeek · 自动</option>
    <option :value="models.local">Qwen · 仅本地</option>
  </select>
  <small v-else>{{models.selected || '未配置模型'}}</small>
</template>

<style scoped>
select.model-picker {
  flex: 0 1 auto; max-width: 100%; min-width: 0; color: var(--tp-accent);
  background: var(--tp-tint); border: 1px solid var(--tp-line); border-radius: 8px;
  font: inherit; font-size: 12px; font-weight: 600; padding: 6px 4px 6px 8px;
}
select:disabled { opacity: .65 }
</style>
