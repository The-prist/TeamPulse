<!--
  用户工作台布局。与后台布局共用同一套视觉规范，菜单项按「个人视角」组织。
-->
<template>
  <el-container class="layout">
    <component :is="compact ? ElDrawer : ElAside" v-bind="navProps" @update:model-value="drawer=$event">
      <div class="brand">
        <svg viewBox="0 0 36 36" aria-hidden="true"><rect width="36" height="36" rx="10" fill="#08776e"/>
          <path fill="#b8f3e6" d="M7 9h8l3 3h11v13H7z"/>
          <path d="M5 19h9l3-5 4 10 3-5h7" stroke="#08776e" stroke-width="2.4" stroke-linejoin="round" fill="none"/>
        </svg>
        <span class="brand-name">TeamPulse</span>
        <button v-if="compact" aria-label="关闭导航" @click="drawer=false"><el-icon><Close/></el-icon></button>
      </div>

      <el-menu router :default-active="activeMenu" class="menu" @select="drawer=false">
        <el-menu-item index="/u/home">
          <el-icon><HomeFilled /></el-icon>
          <span>首页</span>
        </el-menu-item>
        <el-menu-item index="/u/library"><el-icon><FolderOpened /></el-icon><span>文件空间</span></el-menu-item>
        <el-menu-item index="/u/overview/leader">
          <el-icon><DataAnalysis /></el-icon>
          <span>我的概览</span>
        </el-menu-item>

        <el-menu-item-group title="我的工作">
          <el-menu-item index="/u/schedules">
            <el-icon><Calendar /></el-icon>
            <span>我的日程</span>
          </el-menu-item>
          <el-menu-item v-if="auth.hasPerm('kanban:view')" index="/u/kanban">
            <el-icon><Grid /></el-icon>
            <span>我的看板</span>
          </el-menu-item>
          <el-menu-item index="/u/worklogs">
            <el-icon><Document /></el-icon>
            <span>我的日志</span>
          </el-menu-item>
          <el-menu-item index="/u/attendance">
            <el-icon><Clock /></el-icon>
            <span>我的考勤</span>
          </el-menu-item>
        </el-menu-item-group>

        <el-menu-item-group title="协作">
          <el-menu-item index="/u/teams">
            <el-icon><UserFilled /></el-icon>
            <span>我的团队</span>
          </el-menu-item>
          <el-menu-item index="/u/profile">
            <el-icon><User /></el-icon>
            <span>个人信息</span>
          </el-menu-item>
        </el-menu-item-group>
      </el-menu>
    </component>

    <el-container class="shell-body" direction="vertical">
      <el-header class="header">
        <div class="header-left">
          <button v-if="compact" class="nav-toggle" aria-label="打开导航" :aria-expanded="drawer" @click="drawer=true"><el-icon><Expand/></el-icon></button>
          <span v-if="compact" class="mobile-name">TeamPulse</span>
          <Breadcrumb />
        </div>
        <div class="header-right">
          <el-tag size="small" type="info" effect="plain">{{ auth.roleName || auth.role }}</el-tag>
          <el-button class="profile" link @click="$router.push('/u/profile')">{{ auth.displayName }}</el-button>
          <el-button v-if="auth.canUseAdminPanel" link @click="switchPanel($event)">切换面板</el-button>
          <el-button link type="danger" @click="handleLogout">退出</el-button>
        </div>
      </el-header>

      <el-main class="main">
        <div :class="['content-container', { 'has-list': hasList }]">
          <router-view />
        </div>
      </el-main>
    </el-container>
  </el-container>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessageBox, ElDrawer, ElAside } from 'element-plus'
import Breadcrumb from '@/components/Breadcrumb.vue'
import { useAuthStore } from '@/stores/auth'
import { circleTransition } from '@/utils/pageTransition'

const auth = useAuthStore()
const route = useRoute()
const router = useRouter()

const mobile=window.matchMedia('(max-width:980px)')
const compact=ref(mobile.matches), drawer=ref(false)
const navProps=computed(()=>compact.value
  ? {modelValue:drawer.value, direction:'ltr', size:'min(278px,85vw)', withHeader:false, title:'主导航', class:'navigation-drawer', zIndex:3300}
  : {width:'202px',class:'aside'})
function resize(){drawer.value=false;compact.value=mobile.matches}
mobile.addEventListener('change',resize)
onBeforeUnmount(()=>mobile.removeEventListener('change',resize))
watch(()=>route.fullPath,()=>{drawer.value=false})

const hasList = computed(() => Boolean(route.meta?.hasList))
const activeMenu = computed(() => route.meta?.parent || route.path)

async function handleLogout() {
  try {
    await ElMessageBox.confirm('确定退出登录？', '退出', { type: 'warning' })
  } catch {
    return
  }
  auth.logout()
  router.replace('/login')
}

/** 顶栏「切换面板」：用圆形转场去选择页 */
function switchPanel(event) {
  const origin = event?.currentTarget ?? event?.target
  circleTransition({ origin, navigate: () => router.push('/entry') })
}
</script>

<style scoped>
.layout {
  height:100vh;height:100dvh;
  --workspace-teal:#08766c;--workspace-soft:#e3f4f0;
  font-family:"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif
}
html:not(.dark) .layout {
  --tp-bg-page:#f3f6fa;--tp-surface:#fff;--tp-text:#23364b;--tp-text-strong:#132b43;
  --tp-border:#dde5ed;--tp-text-faint:#687b90;--tp-text-muted:#53687c
}
html.dark .layout{--workspace-teal:#65d9c7;--workspace-soft:#163c3b}
.aside{border-right:1px solid var(--tp-border);background:var(--tp-surface);display:flex;flex-direction:column}
.brand,.header,.header-left,.header-right{display:flex;align-items:center}
.brand{gap:11px;padding:0 21px;min-height:66px;color:var(--tp-text-strong)}
.brand svg{width:33px;height:33px;flex:none}
.brand-name{font-size:19px;font-weight:700;letter-spacing:-.6px}
.brand button,.nav-toggle{display:grid;place-items:center;width:36px;height:36px;font-size:21px;color:inherit;border:none;background:none;cursor:pointer}
.brand button{margin-left:auto}
.menu{--el-menu-bg-color:transparent;--el-menu-text-color:var(--tp-text-muted);--el-menu-hover-bg-color:var(--el-fill-color-light);border:0;padding:12px 0 80px}
.menu :deep(.el-menu-item-group__title){padding:24px 0 8px 26px!important;font-size:12px;letter-spacing:1px;color:var(--tp-text-faint)}
.menu :deep(.el-menu-item){height:42px;line-height:42px;margin:3px 12px;border-radius:8px;font-size:14px;padding-left:14px!important}
.menu :deep(.el-menu-item .el-icon){font-size:17px;width:20px;margin-right:12px}
.menu :deep(.el-menu-item.is-active){background:var(--workspace-soft);color:var(--workspace-teal);font-weight:600}
.shell-body,.main,.header-left,.header-right{min-width:0}
.header{justify-content:space-between;height:60px;padding:0 28px;gap:8px;border-bottom:1px solid var(--tp-border);background:var(--tp-surface)}
.header-right{gap:12px}
.header-right :deep(.el-button+.el-button){margin-left:0}
.header-left{gap:8px}
.header-left :deep(.breadcrumb){margin:0;padding:0}
.header-left :deep(.el-breadcrumb){white-space:nowrap}
.header-left :deep(.el-breadcrumb__inner){color:var(--tp-text-muted)}
.profile{max-width:190px;min-width:0}
.profile :deep(span){display:block;overflow:hidden;text-overflow:ellipsis}
.main{padding:0;background:var(--tp-bg-page);overflow:auto}
.main>.content-container{min-height:auto;padding:20px 22px 104px}
:global(.navigation-drawer .el-drawer__body){padding:0}
@media(max-width:980px){
 .header{height:54px;padding:0 14px 0 6px}
 .main>.content-container{padding:14px 14px 96px}
 .header-right{gap:8px}
 .header-left{gap:3px}
 .header-left .breadcrumb{display:none}
 .mobile-name{font-weight:650;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:16px;color:var(--tp-text-strong)}
 .header-right :deep(.el-tag){display:none}
 .profile{max-width:26vw}
}
@media(max-width:520px){
 .main>.content-container{padding:10px 10px 96px}
 .header-right :deep(.el-button){font-size:13px}
 .header-right{gap:4px}
}
@media(max-width:360px){.profile{display:none}}
</style>
