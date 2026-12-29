<!--
  应用根组件。
  除了渲染路由，这里还挂一个「网络异常提示条」：接口失败时错误提示只闪 3 秒，
  用户点完才发现表格是空的，还会误以为「真的没有数据」。
  提示条把最近一次失败留在页面上，重试由页面提供，保证请求结果可以回到组件。
-->
<script setup>
import { computed, defineAsyncComponent } from 'vue'
import { useAuthStore } from '@/stores/auth'
import { useRoute } from 'vue-router'
import { clearNetError, netState } from '@/utils/netErrors'
import ThemeToggle from '@/components/ThemeToggle.vue'

const route = useRoute()
const inWorkspace = computed(() => route.matched.length > 1)
const auth = useAuthStore()
const PulseAssistant = defineAsyncComponent(() => import('@/components/PulseAssistant.vue'))
// 登录页的天空由北京时间驱动，不再提供手动昼夜切换
const showToggle = computed(() => route.path !== '/login' && route.matched.length < 2)
</script>

<template>
  <transition name="net-fade" :css="!inWorkspace">
    <div v-if="netState.message" class="net-banner" :class="{ 'in-workspace': inWorkspace }" role="alert">
      <span class="net-dot"></span>
      <div class="net-info">
        <span class="net-text">{{ netState.message }}</span>
        <span v-if="netState.traceId" class="net-trace">编号 {{ netState.traceId }}</span>
      </div>
      <el-button link size="small" class="net-btn" aria-label="关闭网络提示" @click="clearNetError">关闭</el-button>
    </div>
  </transition>
  <router-view />
  <PulseAssistant v-if="auth.isLoggedIn && inWorkspace" :key="auth.userId" />

  <!-- 左下角弯月：切换亮/暗主题（登录页不显示，那里的天空由时间决定） -->
  <ThemeToggle v-if="showToggle" />
</template>

<style scoped>
.net-banner {
  position: fixed;
  left: 50%;
  bottom: 22px;
  transform: translateX(-50%);
  z-index: 3000;
  display: flex;
  align-items: center;
  gap: 10px;
  max-width: min(760px, calc(100vw - 40px));
  padding: 10px 14px;
  border: 1px solid #fbc4c4;
  border-left: 4px solid #e5484d;
  border-radius: 10px;
  background: #fff6f6;
  box-shadow: 0 10px 26px rgba(15, 43, 70, 0.14);
  font-size: 13px;
  color: #8a2b2f;
}

.net-info { display:contents }
.net-dot {
  flex: none;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #e5484d;
}

.net-text {
  flex: 1;
  line-height: 1.5;
  word-break: break-word;
}

.net-btn {
  flex: none;
}

.net-trace {
  flex: none;
  font-family: Consolas, Menlo, monospace;
  font-size: 11.5px;
  color: #a4464a;
  opacity: 0.8;
}

@media (max-width: 700px) {
  .net-banner {
    box-sizing: border-box;
    bottom: calc(78px + env(safe-area-inset-bottom));
    width: calc(100vw - 24px);
    max-width: none;
    max-height: 35dvh;
    overflow: auto;
    flex-wrap: wrap;
    gap: 6px;
  }
  .net-text { flex: 1 0 calc(100% - 18px); overflow-wrap: anywhere; }
  .net-trace { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  .net-btn:last-child { margin-left: auto; }
}

.net-fade-enter-active,
.net-fade-leave-active {
  transition: opacity 0.18s ease, transform 0.18s ease;
}

.net-fade-enter-from,
.net-fade-leave-to {
  opacity: 0;
  transform: translate(-50%, 8px);
}
/* 工作台在内容上方保留提示行。长提示可滚动，关闭按钮始终可见。 */
.net-banner.in-workspace {
  position: relative;
  inset: auto;
  transform: none;
  z-index: auto;
  box-sizing: border-box;
  width: 100%;
  max-width: none;
  max-height: none;
  height: var(--tp-notice-height);
  padding: 6px clamp(10px, 2vw, 22px);
  border: 0;
  border-bottom: 1px solid color-mix(in srgb, currentColor 25%, transparent);
  border-radius: 0;
  box-shadow: none;
  flex-wrap: nowrap;
  justify-content: center;
  gap: 9px;
  overflow: hidden;
  color: var(--tp-text-danger-color, #882c30);
  background: color-mix(in srgb, var(--tp-surface) 93%, currentColor);
}
.in-workspace .net-info {
  display: block;
  min-width: 0;
  max-height: 100%;
  overflow: auto;
  overflow-wrap: anywhere;
  overscroll-behavior: contain;
}
.in-workspace .net-trace { margin-left: 8px; color: inherit; opacity: 1 }
.in-workspace .net-btn {
  margin-left: 0;
  padding: 0 9px;
  min-width: 44px;
  height: 40px;
  font-size: 13px;
  font-weight: 600;
  color: inherit;
  border-radius: 8px;
  background: color-mix(in srgb, currentColor 8%, transparent);
}
</style>

<style>
/* 抽屉与对话框挂在 body 下，共用提示行留出的高度，避免遮挡表单。 */
body:has(#app > .net-banner.in-workspace) {
  --tp-notice-height: 54px;
}
@media (max-width: 700px) {
  body:has(#app > .net-banner.in-workspace) {
    --tp-notice-height: clamp(54px, 11dvh, 76px);
  }
}
body:has(#app > .net-banner.in-workspace) :is(.el-overlay-dialog, .el-overlay:has(> :is(.el-drawer, .el-overlay-dialog))) {
  top: var(--tp-notice-height);
  height: auto;
}
</style>
