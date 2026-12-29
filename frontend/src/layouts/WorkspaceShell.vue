<script setup>
import { computed, onBeforeUnmount, ref, watch, nextTick } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessageBox, ElDrawer, ElAside } from 'element-plus'
import { useAuthStore } from '@/stores/auth'
import { circleTransition } from '@/utils/pageTransition'
import Breadcrumb from '@/components/Breadcrumb.vue'
import ThemeToggle from '@/components/ThemeToggle.vue'
import QuickJump from './QuickJump.vue'
import { management, personal, guidance } from './navigation'

const props = defineProps({ admin: Boolean })
const auth = useAuthStore()
const route = useRoute()
const router = useRouter()
const main = ref()
const drawer = ref(false)
const mobile = window.matchMedia('(max-width: 980px)')
const compact = ref(mobile.matches)
function resize() {
  drawer.value = false
  compact.value = mobile.matches
}
mobile.addEventListener('change',resize)
onBeforeUnmount(()=>mobile.removeEventListener('change',resize))
watch(()=>route.fullPath,()=>{drawer.value=false})
watch(()=>route.path,async()=>{ await nextTick(); main.value?.scrollTo(0,0) })

const navProps = computed(()=>compact.value
  ? { modelValue:drawer.value, direction:'ltr', size:'min(286px,85vw)', withHeader:false,
      title:'主导航', class:'navigation-drawer', zIndex:3300, destroyOnClose:true }
  : { width:'210px', class:'aside' })
const groups = computed(()=>(props.admin ? management : personal)
  .map(group=>({...group,links:group.links.filter(link=>auth.hasPerm(link[3]))}))
  .filter(group=>group.links.length))
// Narrow phones keep common destinations and the default assistant launcher clear of the scroll area.
const shortcuts = computed(() => {
  const items = props.admin
    ? [['/dashboard','概览'],['/attendance/records','考勤'],
        auth.hasPerm('attendance:approve') ? ['/attendance/approvals','审批'] : ['/worklogs','日志'],
        ['/teams','团队']]
    : [['/u/home','主页'],['/u/library','文件'],['/u/schedules','日程'],['/u/teams','团队']]
  const visible = groups.value.flatMap(group => group.links)
  return items.flatMap(([path, label]) => {
    const entry = visible.find(link => link[0] === path)
    return entry ? [{path, label, icon:entry[2], title:entry[1]}] : []
  })
})
const activeMenu = computed(()=>route.meta.parent || route.path)
const home = computed(()=>props.admin ? '/dashboard' : '/u/home')
const zone = computed(()=>props.admin ? '管理后台' : '用户工作台')
const isWide = computed(()=>['/dashboard','/overview/company','/attendance/dashboard'].includes(route.path))
const role = computed(()=>({
  sysadmin:'系统管理员', employee:'员工', manager:'部门经理', leader:'团队负责人', auditor:'审计员', hr:'人事', member:'成员'
})[auth.roleName?.toLowerCase()] || auth.roleName || auth.role)
async function logout() {
  try {
    await ElMessageBox.confirm('确定退出当前账号？', '退出登录', { confirmButtonText:'退出登录',cancelButtonText:'取消' })
  } catch { return }
  auth.logout()
  router.replace('/login')
}
function switchPanel(event) {
  circleTransition({ origin:event.currentTarget, navigate:()=>router.push('/entry') })
}
</script>

<template>
  <el-container class="layout tp-shell" :class="{ 'tp-admin':admin }">
    <a class="skip-nav" href="#workspace-main" @click.prevent="main?.focus()">跳到主要内容</a>
    <component :is="compact ? ElDrawer : ElAside" v-bind="navProps" @update:model-value="drawer=$event">
      <div class="brand">
        <router-link :to="home" :aria-label="'TeamPulse '+zone">
          <PulseMark/><span>TeamPulse</span>
        </router-link>
        <button v-if="compact" class="icon-control" aria-label="关闭导航" @click="drawer=false"><el-icon><Close/></el-icon></button>
      </div>
      <nav :aria-label="zone">
        <el-menu router :default-active="activeMenu" class="menu" @select="drawer=false">
          <template v-for="group in groups" :key="group.title || 'landing'">
            <el-menu-item-group v-if="group.title" :title="group.title">
              <el-menu-item v-for="[path,title,icon] in group.links" :key="path" :index="path" :aria-current="path===activeMenu?'page':undefined">
                <el-icon><component :is="icon" /></el-icon><span>{{title}}</span>
              </el-menu-item>
            </el-menu-item-group>
            <template v-else>
              <el-menu-item v-for="[path,title,icon] in group.links" :key="path" :index="path" :aria-current="path===activeMenu?'page':undefined">
                <el-icon><component :is="icon" /></el-icon><span>{{title}}</span>
              </el-menu-item>
            </template>
          </template>
        </el-menu>
      </nav>
      <div class="nav-footer">
        <el-icon><User v-if="!admin"/><Setting v-else/></el-icon>{{ zone }}
        <button v-if="auth.canUseAdminPanel" class="icon-control" aria-label="选择工作面板" @click="switchPanel"><el-icon><Switch/></el-icon></button>
      </div>
    </component>
    <el-container class="shell-body" direction="vertical">
      <el-header class="header">
        <div class="header-left">
          <button v-if="compact" class="nav-toggle icon-control" aria-label="打开导航" :aria-expanded="drawer" @click="drawer=true"><el-icon><Expand/></el-icon></button>
          <span v-if="compact || route.path===home" class="location">{{ route.path===home ? zone : route.meta.title }}</span>
          <Breadcrumb v-else/>
          <HelpTip v-if="guidance[route.path]" :key="route.path" :label="route.meta.title" :text="guidance[route.path]"/>
        </div>
        <div class="header-right">
          <QuickJump :groups="groups"/>
          <ThemeToggle inline/>
          <button v-if="auth.canUseAdminPanel" class="switch" aria-label="切换面板" title="切换面板" @click="switchPanel">
            <el-icon><Switch/></el-icon><span>切换面板</span>
          </button>
          <span class="divider"></span>
          <component :is="admin ? 'span' : 'router-link'" v-bind="admin ? {} : {to:'/u/profile'}"
            class="profile" :title="auth.displayName+' · '+role">
            <span class="initial" aria-hidden="true">{{ [...auth.displayName.trim()][0] || '我' }}</span>
            <span class="identity"><b>{{ auth.displayName }}</b><small>{{role}}</small></span>
          </component>
          <button class="icon-control leave" aria-label="退出" title="退出登录" @click="logout"><el-icon><SwitchButton/></el-icon></button>
        </div>
      </el-header>
      <main id="workspace-main" ref="main" tabindex="-1" class="el-main main">
        <div :class="['content-container', { 'has-list':route.meta.hasList,'is-wide':isWide }]">
          <router-view />
        </div>
      </main>
      <nav v-if="compact" class="phone-nav" aria-label="常用页面">
        <router-link v-for="item in shortcuts" :key="item.path" :to="item.path"
                     :aria-label="item.title" :aria-current="activeMenu===item.path?'page':undefined"
                     :class="{current:activeMenu===item.path}"
                     @click="route.path===item.path && main?.scrollTo(0,0)">
          <el-icon><component :is="item.icon"/></el-icon>
          <span>{{ item.label }}</span>
        </router-link>
      </nav>
    </el-container>
  </el-container>
</template>

<style scoped>
.tp-shell { height:calc(100vh - var(--tp-notice-height, 0px)); height:calc(100dvh - var(--tp-notice-height, 0px)); --workspace-teal:var(--tp-accent); --workspace-soft:var(--tp-tint) }
.aside { border-right:1px solid var(--tp-line); background:var(--tp-surface); display:flex; flex-direction:column }
:global(.navigation-drawer .el-drawer__body) { display:flex; flex-direction:column; padding:0; background:var(--tp-surface) }
.brand,.brand a,.header,.header-left,.header-right,.profile,.nav-footer,.switch { display:flex; align-items:center }
.brand { justify-content:space-between; min-height:69px; padding:0 17px 0 21px }
.brand a { gap:10px; font-size:20px; font-weight:700; letter-spacing:-.65px; text-decoration:none; color:var(--tp-ink) }
nav { flex:1; padding-bottom:16px }
.menu { --el-menu-bg-color:transparent; --el-menu-text-color:var(--tp-muted); --el-menu-hover-bg-color:var(--tp-bg-subtle); border:0; padding-top:9px }
.menu :deep(.el-menu-item-group__title) { padding:22px 0 6px 26px!important; font-size:12px; color:var(--tp-text-faint); line-height:1.5 }
.menu :deep(.el-menu-item) { height:42px; line-height:42px; margin:3px 12px; border-radius:9px; font-size:14px; padding-left:14px!important }
.menu :deep(.el-menu-item .el-icon) { font-size:18px; width:20px; margin-right:12px }
.menu :deep(.el-menu-item.is-active) { background:var(--tp-tint); color:var(--tp-accent); font-weight:650 }
.menu :deep(.el-menu-item.is-active::after) { content:""; width:4px; height:17px; background:currentColor; border-radius:3px; margin-left:auto }
.nav-footer { margin:0 16px; border-top:1px solid var(--tp-line); min-height:60px; font-size:13px; padding-left:9px; color:var(--tp-muted); gap:10px }
.nav-footer .icon-control { margin-left:auto }
.header { justify-content:space-between; height:64px; padding:0 22px 0 26px; gap:8px; border-bottom:1px solid var(--tp-line); background:var(--tp-surface) }
.shell-body,.main,.header-left,.profile,.identity { min-width:0 }
.header-right { gap:8px }
.header-left { gap:5px }
.header-left :deep(.breadcrumb) { margin:0; padding:0 }
.header-left :deep(.el-breadcrumb) { white-space:nowrap }
.location,.identity b { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; font-weight:600; color:var(--tp-ink) }
.location { font-size:15px }
.icon-control,.switch { border:none; color:var(--tp-muted); background:transparent; border-radius:8px; font:inherit; padding:0; cursor:pointer; height:36px }
.icon-control { width:36px; display:grid; place-items:center; font-size:18px; flex:none }
.switch { gap:6px; font-size:13px; padding:0 6px }
.switch i,.nav-footer i { font-size:17px }
.icon-control:hover,.switch:hover { background:var(--tp-bg-subtle); color:var(--tp-accent) }
.leave:hover { background:var(--el-color-danger-light-9); color:var(--el-color-danger) }
.profile { max-width:184px; gap:9px; text-decoration:none }
.initial { display:grid; place-items:center; border-radius:50%; background:var(--tp-tint); font-size:14px; color:var(--tp-accent); font-weight:650; width:34px; height:34px; flex:none }
.identity { display:grid; gap:2px; font-size:13px }
.identity small { color:var(--tp-muted); font-size:12px }
.divider { height:23px; border-left:1px solid var(--tp-line); margin:0 8px 0 3px }
.main { padding:0; overflow:auto; background:var(--tp-canvas); outline:0; scroll-padding-bottom:84px }
.main>.content-container { min-height:auto; padding:22px 24px 102px; min-width:0 }
.skip-nav { position:fixed; left:8px; top:8px; transform:translateY(-150%); background:var(--tp-surface); color:var(--tp-accent); padding:8px; z-index:3000 }
.skip-nav:focus { transform:none }
.tp-admin .menu :deep(.el-menu-item) { height:38px; line-height:38px }
.tp-admin .menu :deep(.el-menu-item-group__title) { padding-top:14px!important }
@media (max-width:980px) {
 .header { height:56px; padding:0 10px 0 6px }
 .header-right { gap:5px }
 .header-left { gap:3px }
 .nav-toggle { font-size:21px }
 .main>.content-container { padding:14px 14px 96px }
}
@media (max-width:670px) {
 .header { padding:0 5px 0 4px; gap:2px }
 .header-right { gap:1px }
 .identity,.divider,.switch span { display:none }
 .switch { width:34px; justify-content:center }
 .initial { width:29px; height:29px; margin:0 4px }
 .main>.content-container { padding:12px 10px 90px }
 .location { font-size:14px }
}
@media(max-width:400px) { .profile { display:none } .header-right { gap:0 } }
.phone-nav { display:none }
@media (max-width:520px) and (min-height:520px) {
  .phone-nav {
    flex:none; display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); align-items:center;
    border-top:1px solid var(--tp-line); background:var(--tp-surface);
    padding:5px 66px calc(5px + env(safe-area-inset-bottom)) 4px;
  }
  .phone-nav a {
    display:flex; flex-direction:column; align-items:center; justify-content:center; gap:4px;
    height:54px; font-size:12px; line-height:1.2; color:var(--tp-muted); text-decoration:none
  }
  .phone-nav .el-icon { padding:3px 13px; font-size:18px; border-radius:14px; box-sizing:content-box }
  .phone-nav .current { color:var(--tp-accent); font-weight:650 }
  .phone-nav .current .el-icon { background:var(--tp-tint) }
  .phone-nav a:focus-visible { border-radius:8px; outline:2px solid var(--tp-accent) }
  .main>.content-container { padding-bottom:24px }
}
</style>
