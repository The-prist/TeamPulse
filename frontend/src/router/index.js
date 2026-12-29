import { createRouter, createWebHistory } from 'vue-router'
import { tokenStorage } from '@/api/http'
import { routes } from './routes'

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes,
})

function isUserDomain(path) {
  return path === '/u' || path.startsWith('/u/')
}

router.afterEach((to) => {
  if (to.meta?.title) {
    const prefix = isUserDomain(to.path) ? 'User' : 'Admin'
    document.title = `${to.meta.title} - TeamPulse ${prefix}`
  }
})

/**
 * 访问控制。
 *
 * 这里刻意直接读 tokenStorage 而不是 useAuthStore()：
 * 守卫在组件树之外执行，避免「Pinia 尚未激活」造成的初始化顺序问题。
 */
router.beforeEach(async (to) => {
  if (to.meta?.public) return true

  const token = tokenStorage.getToken()
  if (!token) {
    return to.path === '/login' ? true : { path: '/login', query: { redirect: to.fullPath } }
  }

  let user = tokenStorage.getUser() || {}
  // 权限缺失时不要立刻登出：先用 token 换一次 /auth/me（它现在会返回 permissions），
  // 能自愈就继续，真的拿不到才清登录态。否则用户在详情页刷新一下就被踢回登录页，
  // 表现为「页面点不开」。
  if (!Array.isArray(user.permissions)) {
    try {
      // 直接调接口而不是用 Pinia：守卫执行时 Pinia 可能还没装好
      const { authApi } = await import('@/api')
      const me = await authApi.me()
      user = {
        ...user,
        userId: me?.userId ?? user.userId,
        username: me?.username ?? user.username,
        nickname: me?.nickname ?? user.nickname,
        role: me?.role ?? user.role,
        roleName: me?.roleName ?? user.roleName,
        departmentId: me?.departmentId ?? user.departmentId,
        dataScope: me?.dataScope ?? user.dataScope,
        permissions: Array.isArray(me?.permissions) ? me.permissions : [],
      }
      tokenStorage.setUser(user)
    } catch (e) {
      // 拿不到就按未登录处理
    }
  }
  if (!Array.isArray(user.permissions)) {
    tokenStorage.clear()
    return { path: '/login', query: { redirect: to.fullPath } }
  }
  const perms = user.permissions
  const preferred = localStorage.getItem('preferredPanel')
  // 能不能进管理后台不再看角色名，而是看是否拥有任一管理类权限（与 auth store 保持一致）
  const ADMIN_PANEL_PERMS = [
    'dashboard:company', 'user:manage', 'team:manage', 'schedule:manage', 'kanban:manage',
    'worklog:manage', 'comment:manage', 'sensitive:manage', 'attendance:rule',
    'attendance:approve', 'device:manage',
  ]
  const canAdmin = perms.some((p) => ADMIN_PANEL_PERMS.includes(p))

  if (isUserDomain(to.path) && to.meta.perms && !to.meta.perms.some(p => perms.includes(p))) {
    return { path: '/u/home', query: { denied: to.path } }
  }

  if (canAdmin) {
    // 管理员首次登录必须先选择进入哪套面板
    if (!preferred && to.path !== '/entry') {
      return { path: '/entry' }
    }
    if (to.path === '/login') {
      return { path: preferred === 'user' ? '/u/home' : '/dashboard' }
    }
    // 逐页权限校验：没有该页所需权限时，不进页面（否则页面会刷出一堆 403）
    const need = to.meta?.perms
    if (Array.isArray(need) && need.length && !need.some((p) => perms.includes(p))) {
      return { path: preferred === 'user' ? '/u/home' : '/dashboard', query: { denied: to.path } }
    }
    return true
  }

  // 非管理员只能待在 /u 域
  if (!isUserDomain(to.path)) {
    return { path: '/u/home' }
  }
  return true
})

export default router
