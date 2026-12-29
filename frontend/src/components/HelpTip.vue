<script setup>
import { onBeforeUnmount, ref, watch } from 'vue'

defineProps({
  label: { type: String, required: true },
  text: { type: String, required: true },
})
const trigger = ref()
const shown = ref(false)
let pinned = false
let timer

function show() {
  clearTimeout(timer)
  shown.value = true
}
function close() {
  clearTimeout(timer)
  shown.value = false
  pinned = false
}
function leave() {
  if (!pinned) timer = setTimeout(close, 170)
}
function toggle() {
  if (pinned) close()
  else { pinned = true; show() }
}
function outside(event) {
  if (!trigger.value?.contains(event.target) && !event.target.closest?.('.tp-help-pop')) close()
}
function dismiss(event) {
  if (event.key !== 'Escape') return
  // Close just this hint, keeping the form or dialog underneath open.
  event.stopPropagation()
  close()
}
function detach() {
  document.removeEventListener('pointerdown', outside, true)
  document.removeEventListener('keydown', dismiss, true)
}
watch(shown, open => {
  if (!open) return detach()
  document.addEventListener('pointerdown', outside, true)
  document.addEventListener('keydown', dismiss, true)
})
onBeforeUnmount(() => { clearTimeout(timer); detach() })
</script>

<template>
  <el-tooltip :visible="shown" popper-class="tp-help-pop" placement="top" :offset="7"
    :persistent="false" :show-arrow="false" :popper-options="{ modifiers: [{ name: 'preventOverflow', options: { padding: 12 } }] }">
    <template #content>
      <div class="tp-help-text" @mouseenter="show" @mouseleave="leave">
        <strong>{{ label }}</strong>{{ text }}
      </div>
    </template>
    <button ref="trigger" type="button" class="tp-help" :aria-label="label+'说明'" :aria-expanded="shown"
      :aria-description="text" @click.stop.prevent="toggle" @focus="show" @blur="close"
      @pointerenter="!($event.pointerType === 'touch') && show()" @pointerleave="leave">
      <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.55" aria-hidden="true">
        <circle cx="10" cy="10" r="8"/>
        <path d="M7.7 7.6a2.3 2.3 0 1 1 3.4 2c-.7.4-1.1.8-1.1 1.8" stroke-linecap="round"/>
        <circle cx="10" cy="14" r=".95" fill="currentColor" stroke="none"/>
      </svg>
    </button>
  </el-tooltip>
</template>

<style>
button.tp-help {
  appearance:none; display:inline-grid; vertical-align:middle; place-items:center;
  flex:none; width:26px; height:26px; margin:0; padding:0; border:0; border-radius:50%;
  cursor:help; background:transparent; color:var(--tp-muted); font:inherit; line-height:1;
}
button.tp-help:is(:hover,:focus-visible,[aria-expanded="true"]) { color:var(--tp-accent); background:var(--tp-tint) }
.el-popper.tp-help-pop.is-dark {
  background:#123936; color:#ecfffa; border:1px solid #375d58; border-radius:10px; padding:0;
  box-shadow:0 10px 34px #051e2233; max-width:min(285px,calc(100vw - 32px)); white-space:normal;
}
.tp-help-text { padding:12px 15px; font:13px/1.65 var(--tp-font); overflow-wrap:anywhere }
.tp-help-text strong { display:block; margin-bottom:3px; font-size:14px; font-weight:650; color:#98efd7 }
@media (pointer:coarse) { button.tp-help { width:32px; height:32px; cursor:pointer } }
</style>
