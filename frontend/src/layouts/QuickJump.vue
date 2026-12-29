<script setup>
import { ref, computed, onMounted, onBeforeUnmount, watch, nextTick } from 'vue'
import { useRouter } from 'vue-router'

const props = defineProps({ groups: Array })
const router = useRouter()
const open = ref(false)
const query = ref('')
const current = ref(0)
const input = ref()
const choices = computed(() => {
  const q = query.value.trim().toLowerCase()
  return props.groups.flatMap(g => g.links).filter(([, name,,, words='']) =>
    !q || (name + ' ' + words).toLowerCase().includes(q))
})
watch(query, () => { current.value = 0 })
function launch() {
  if (document.querySelector('.el-overlay:not([style*="display: none"])') || open.value) return
  query.value = ''
  current.value = 0
  open.value = true
}
function shortcut(e) {
  if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'k' || e.isComposing) return
  if (e.target.closest?.('input,textarea,[contenteditable=true]')) return
  e.preventDefault()
  launch()
}
function focusInput() { input.value?.focus() }
async function move(step) {
  const length = choices.value.length
  if (!length) return
  current.value = (current.value + step + length) % length
  await nextTick()
  document.getElementById('jump-option-' + current.value)?.scrollIntoView({ block:'nearest' })
}
function go(index) {
  const choice = choices.value[index]
  if (!choice) return
  open.value = false
  router.push(choice[0])
}
onMounted(() => window.addEventListener('keydown', shortcut))
onBeforeUnmount(() => window.removeEventListener('keydown', shortcut))
</script>
<template>
  <button type="button" class="jump-launch" aria-label="查找页面" title="查找页面 (Ctrl+K)" @click="launch">
    <el-icon><Search /></el-icon><span>查找页面</span><kbd>Ctrl K</kbd>
  </button>
  <el-dialog v-model="open" append-to-body title="查找页面" width="min(490px, 94vw)" top="10vh"
    class="tp-jump-dialog" destroy-on-close @opened="focusInput" @open-auto-focus="focusInput">
    <input ref="input" v-model="query" role="combobox" class="jump-query" placeholder="输入页面或功能，如补卡"
      aria-label="查找当前面板的页面" aria-expanded="true" aria-controls="jump-options" autocomplete="off"
      :aria-activedescendant="choices.length ? 'jump-option-'+current : undefined"
      @keydown.up.prevent="move(-1)" @keydown.down.prevent="move(1)" @keydown.enter.prevent="!$event.isComposing && go(current)" />
    <div id="jump-options" role="listbox" class="jump-list" aria-label="当前面板">
      <button v-for="([path, title, icon, , terms],i) in choices" :key="path" :id="'jump-option-'+i" type="button" role="option"
        tabindex="-1" :aria-selected="i===current" @click="go(i)" @mousemove="current=i">
        <el-icon><component :is="icon" /></el-icon>{{title}}
        <small v-if="query.trim() && !title.includes(query.trim())">{{terms}}</small>
        <el-icon v-if="i===current" class="jump-enter"><Right/></el-icon>
      </button>
    </div>
    <p v-if="!choices.length" role="status">当前面板没有匹配的页面。请换个关键词，或清空搜索。</p>
    <p v-else>只显示当前面板可访问的页面。用 ↑ ↓ 选择，回车打开。</p>
  </el-dialog>
</template>
<style scoped>
.jump-launch,.jump-list button { display:flex; align-items:center; gap:9px; cursor:pointer; border:0; color:var(--tp-muted); background:transparent; font:inherit }
.jump-launch { font-size:13px; height:34px; padding:0 8px 0 10px; background:var(--tp-bg-subtle); border-radius:8px }
.jump-launch i { font-size:17px }
.jump-launch:hover,.jump-list [aria-selected=true] { background:var(--tp-tint); color:var(--tp-accent) }
kbd { border:1px solid var(--tp-line); padding:1px 4px; border-radius:4px; color:var(--tp-muted); background:var(--tp-surface); font:11px var(--tp-font) }
.jump-query { padding:12px; border:1px solid var(--tp-border-strong); border-radius:8px; background:var(--tp-bg-subtle); color:var(--tp-ink); font:15px var(--tp-font); box-sizing:border-box; width:100% }
.jump-list { margin-top:10px; max-height:min(46dvh,400px); overflow:auto; overscroll-behavior:contain }
.jump-list button { padding:12px; color:var(--tp-ink); width:100%; text-align:left; border-radius:8px; white-space:nowrap }
.jump-list small { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; color:var(--tp-muted) }
.jump-enter { margin-left:auto }
p { margin:14px 4px 2px; color:var(--tp-muted); font-size:13px; line-height:1.6 }
@media(max-width:1100px) {
 .jump-launch { background:transparent; width:34px; padding:0; justify-content:center }
 .jump-launch span,.jump-launch kbd { display:none }
}
</style>
