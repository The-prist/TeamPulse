<template>
  <main class="entry-page">
    <section class="entry-card" aria-labelledby="entry-heading">
      <header class="entry-top">
        <div class="brand"><PulseMark />TeamPulse</div>
        <button type="button" class="logout" :disabled="navigating" @click="changeAccount">切换账号</button>
      </header>
      <h1 id="entry-heading">选择工作空间</h1>
      <p class="entry-sub">
        <span>登录为 <b>{{ auth.displayName }}</b>（{{ auth.roleName }}）</span>
        <HelpTip label="工作空间与权限" text="两个入口使用同一个账号。切换工作空间不会改变你的权限，也不会移动或共享文件。" />
      </p>
      <div class="options">
        <button class="option user" type="button" :disabled="navigating" @click="choose($event, 'user')">
          <el-icon class="option-icon" aria-hidden="true"><FolderOpened /></el-icon>
          <span class="option-body">
            <span class="option-title">用户工作台</span>
            <span class="option-desc">整理文件、查阅知识图谱、使用 AI 助手，处理个人日程和日志。</span>
          </span>
          <el-icon class="option-arrow" aria-hidden="true"><ArrowRight /></el-icon>
        </button>
        <button class="option admin" type="button" :disabled="navigating" @click="choose($event, 'admin')">
          <el-icon class="option-icon" aria-hidden="true"><DataAnalysis /></el-icon>
          <span class="option-body">
            <span class="option-title">管理后台</span>
            <span class="option-desc">{{ adminDescription }}</span>
          </span>
          <el-icon class="option-arrow" aria-hidden="true"><ArrowRight /></el-icon>
        </button>
      </div>
      <p class="footer-tip">本次选择会保存在当前浏览器。进入后可在顶栏切换工作空间。</p>
    </section>
  </main>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ArrowRight, DataAnalysis, FolderOpened } from '@element-plus/icons-vue'
import { useAuthStore } from '@/stores/auth'
import { circleTransition } from '@/utils/pageTransition'

const router = useRouter()
const auth = useAuthStore()
const navigating = ref(false)

const adminDescription = computed(() => {
  const areas = [
    ['user:view', '用户管理'], ['team:view', '团队管理'], ['attendance:approve', '补卡审批'],
    ['attendance:view', '考勤看板'], ['audit:view', '审计日志'], ['dashboard:company', '公司概览'],
    ['comment:view', '评论管理'], ['schedule:view', '日程管理'], ['kanban:view', '看板管理'],
  ].filter(([permission]) => auth.hasPerm(permission)).map(([, name]) => name)
  if (!areas.length) return '查看管理仪表盘和当前角色可用的业务工具。'
  return '查看管理仪表盘，进入' + areas.slice(0, 3).join('、') + (areas.length > 3 ? '等页面。' : '。')
})

onMounted(() => {
  if (!auth.canUseAdminPanel) router.replace('/u/home')
})

function changeAccount() {
  auth.logout()
  router.replace('/login')
}

async function choose(event, panel) {
  if (navigating.value) return
  navigating.value = true
  try {
    auth.setPreferredPanel(panel)
    const navigate = () => router.replace(panel === 'admin' ? '/dashboard' : '/u/home')
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) await navigate()
    else await circleTransition({ origin: event.currentTarget, navigate, expandMs: 230, shrinkMs: 180 })
  } finally {
    navigating.value = false
  }
}
</script>

<style scoped>
.entry-page {
  box-sizing: border-box;
  min-height: 100vh;
  min-height: 100svh;
  display: grid;
  place-items: center;
  background: var(--tp-canvas);
  padding: 38px 22px 76px;
  color: var(--tp-ink);
}
.entry-card { width: min(100%, 610px); min-width: 0; }
.entry-top, .brand, .option, .entry-sub { display: flex; align-items: center; }
.entry-top { justify-content: space-between; margin-bottom: clamp(32px, 6vh, 68px); }
.brand { gap: 10px; font: 650 22px/1.2 'Segoe UI', sans-serif; letter-spacing: -.6px; }
.logout {
  background: transparent;
  border: 0;
  min-height: 40px;
  cursor: pointer;
  color: var(--tp-accent);
  font-size: 14px;
  font-weight: 550;
}
.logout:hover { text-decoration: underline; text-underline-offset: 4px; }
.entry-card h1 { font-size: clamp(25px, 3vw, 32px); margin: 0 0 10px; line-height: 1.4; }
.entry-sub, .footer-tip { margin: 0; gap: 4px; color: var(--tp-muted); font-size: 14px; line-height: 1.65; }
.entry-sub span { overflow-wrap: anywhere; }
.entry-sub b { color: var(--tp-ink); }
.options { display: grid; gap: 12px; margin: 30px 0 20px; }
.option {
  gap: 18px;
  width: 100%;
  padding: 22px 24px;
  border-radius: 14px;
  border: 1px solid var(--tp-line);
  background: var(--tp-surface);
  cursor: pointer;
  text-align: left;
  color: var(--tp-ink);
  font: inherit;
  transition: border-color .16s, background .16s;
}
.option:not(:disabled):hover, .option:focus-visible { border-color: var(--tp-accent); background: var(--tp-tint); }
.entry-card button:focus-visible { outline: 2px solid var(--tp-accent); outline-offset: 3px; }
.option-icon {
  width: 50px;
  height: 50px;
  border-radius: 13px;
  font-size: 23px;
  flex: none;
  color: var(--tp-accent);
  background: var(--tp-tint);
}
.admin .option-icon { background: #fdf1dd; color: #9d5b16; }
html.dark .admin .option-icon { background: #412f1b; color: #ffcb8a; }
.option-body { flex: 1; }
.option-title { font-size: 17px; font-weight: 600; }
.option-desc { display: block; margin-top: 5px; font-size: 14px; color: var(--tp-muted); line-height: 1.7; }
.option-arrow { color: var(--tp-muted); font-size: 16px; }
.option:hover .option-arrow { color: var(--tp-accent); }
.footer-tip { font-size: 13px; }
@media (max-width: 520px) {
  .entry-page { align-items: start; padding: 24px 18px 84px; }
  .option { padding: 18px 15px; gap: 12px; }
  .option-icon { width: 40px; height: 40px; font-size: 20px; }
  .option-desc { font-size: 13px; }
}
</style>
