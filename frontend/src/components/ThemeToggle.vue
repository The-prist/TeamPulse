<script setup>
import { ref } from 'vue'
import { currentTheme, markThemeManual, setTheme, THEMES, runThemeTransition } from '@/utils/theme'
defineProps({ inline:Boolean })
const dark = ref(currentTheme() === THEMES.DARK)
async function toggle() {
  const next = dark.value ? THEMES.LIGHT : THEMES.DARK
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || !await runThemeTransition(next)) setTheme(next)
  markThemeManual()
  dark.value = currentTheme() === THEMES.DARK
}
</script>
<template>
  <button type="button" class="theme-toggle" :class="{floating:!inline}" @click="toggle"
    :aria-label="dark ? '切换到亮色模式' : '切换到暗色模式'" :title="dark ? '切换到亮色模式' : '切换到暗色模式'">
    <el-icon><Sunny v-if="dark"/><Moon v-else/></el-icon>
  </button>
</template>
<style scoped>
.theme-toggle { width:36px; height:36px; display:grid; place-items:center; font-size:18px; border-radius:8px; background:transparent; color:var(--tp-muted); border:none; cursor:pointer; padding:0 }
.theme-toggle.floating { position:fixed; bottom:20px; left:20px; border:1px solid var(--tp-border); background:var(--tp-surface); border-radius:50%; width:42px; height:42px; box-shadow:var(--tp-shadow-card); z-index:1800 }
.theme-toggle:hover { color:var(--tp-accent); background:var(--tp-tint) }
</style>
