<script setup>
import { nextTick, ref } from 'vue'

const props = defineProps({ title: String, dirty: Boolean, busy: Boolean, dialogClass: String })
const emit = defineEmits(['close'])
const visible = ref(true)
const discard = ref(false)
const resume = ref()
const body = ref()

function close() {
  if (props.busy) return
  if (props.dirty) {
    discard.value = !discard.value
    if (discard.value) nextTick(() => resume.value?.$el.focus())
  } else finish()
}
function finish() { visible.value = false }
function top() { nextTick(() => body.value?.scrollIntoView({ block: 'start' })) }
defineExpose({ finish, top })
</script>

<template>
  <el-dialog v-model="visible" :title="title" :class="['file-tag-dialog', dialogClass]" width="min(620px, 95vw)"
    append-to-body destroy-on-close align-center :close-on-click-modal="false" :show-close="!busy"
    :before-close="close" @closed="emit('close')">
    <div ref="body" class="tag-body"><slot/></div>
    <template #footer>
      <template v-if="discard">
        <span role="alert">放弃未保存的内容？</span>
        <el-button ref="resume" @click="discard = false">继续编辑</el-button>
        <el-button type="danger" plain @click="finish">放弃更改</el-button>
      </template>
      <slot v-else name="actions" :close="close"/>
    </template>
  </el-dialog>
</template>

<style>
/* Teleported dialogs share a fixed action row and one scrollable reading area. */
.el-dialog.file-tag-dialog {
  display:flex;flex-direction:column;max-height:calc(100dvh - 28px - env(safe-area-inset-bottom));
  margin:auto;align-self:center;line-height:1.6;overflow-wrap:anywhere;
  --tag-warning:#94500a;--tag-hint:var(--el-color-warning-light-9);
}
html.dark .el-dialog.file-tag-dialog{--tag-warning:var(--tp-amber)}
.file-tag-dialog .el-dialog__body{overflow:auto;overscroll-behavior:contain;min-height:0;color:var(--tp-ink)}
.file-tag-dialog .tag-body{padding:3px}
.file-tag-dialog .el-dialog__header{padding-bottom:12px}
.file-tag-dialog .el-dialog__footer{align-items:center;gap:8px;border-top:1px solid var(--tp-line);padding-top:12px;margin-top:12px;font-size:13px}
.file-tag-dialog .el-dialog__footer>span{margin-right:auto;color:var(--tp-muted)}
.file-tag-dialog .el-dialog__footer button{min-height:36px}
.file-tag-dialog .el-button+.el-button{margin-left:0}
.file-tag-dialog .el-button.is-link{min-height:30px;font-size:13px}
.file-tag-dialog .tag-line,.file-tag-dialog .tag-strip{display:flex;align-items:center;flex-wrap:wrap;gap:5px 7px;min-width:0}
.file-tag-dialog .tag-chip{
  display:inline-flex;align-items:center;gap:5px;min-width:0;max-width:100%;border:0;
  border-radius:6px;min-height:30px;font:inherit;font-size:13px;line-height:1.55;overflow-wrap:anywhere;
  background:var(--tp-tint);color:var(--tp-accent);padding:4px 9px;cursor:pointer;text-align:left
}
.file-tag-dialog .tag-chip .el-icon{flex:none}
.file-tag-dialog .tag-chip:hover:not(:disabled){box-shadow:inset 0 0 0 1px currentColor}
.file-tag-dialog .tag-chip:disabled{cursor:default}
.file-tag-dialog :is(button,input,summary):focus-visible{outline:2px solid var(--tp-accent);outline-offset:1px}
.file-tag-dialog p{margin:4px 0}
.file-tag-dialog small{color:var(--tp-muted);font-size:13px}
.file-tag-dialog .tag-warning{color:var(--tag-warning)}
.file-tag-dialog .tag-alert{background:var(--tag-hint);color:var(--tag-warning);padding:9px 12px;border-radius:8px;margin:0 0 10px}
.file-tag-dialog .tag-section{margin-top:14px;padding-top:12px;border-top:1px solid var(--tp-line)}
.file-tag-dialog .tag-meta{background:var(--tp-bg-subtle);border-radius:8px;padding:9px 12px;margin-bottom:12px}
.file-tag-dialog summary{cursor:pointer;color:var(--tp-accent)}
@media (pointer:coarse){.file-tag-dialog .tag-chip{min-height:34px}}
@media (max-width:440px),(max-height:480px){
  .el-dialog.file-tag-dialog{--el-dialog-padding-primary:13px;max-height:calc(100dvh - 16px - env(safe-area-inset-bottom))}
  .file-tag-dialog .el-dialog__header{padding-bottom:6px}
  .file-tag-dialog .el-dialog__footer{margin-top:6px;padding-top:8px;gap:4px 6px}
  .file-tag-dialog .el-dialog__footer button{padding:6px 10px}
  .file-tag-dialog .tag-section{margin-top:9px;padding-top:8px}
  .file-tag-dialog .tag-meta{margin-bottom:8px}
}
</style>
