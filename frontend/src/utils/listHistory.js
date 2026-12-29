import { isRef } from 'vue'
import { onBeforeRouteLeave, useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'

// 只保存在该条浏览记录中。不同页面、标签和登录人不共用搜索词。
export function useListHistory(fields) {
  const auth = useAuthStore()
  const userId = auth.userId
  const { position, current, tpList } = window.history.state || {}
  if (tpList?.userId === userId && tpList?.path === current) {
    for (const [name, target] of Object.entries(fields)) {
      if (!Object.hasOwn(tpList.values, name)) continue
      const value = tpList.values[name]
      if (isRef(target)) target.value = value
      else Object.assign(target, value)
    }
  }
  onBeforeRouteLeave(() => {
    const state = window.history.state
    // 浏览器后退时已切到目标记录，不能覆盖该记录。
    if (!state || state.position !== position || auth.userId !== userId) return
    const values = Object.fromEntries(Object.entries(fields).map(([name, target]) =>
      [name, isRef(target) ? target.value : target]))
    window.history.replaceState({
      ...state,
      tpList: { userId, path: current, values: JSON.parse(JSON.stringify(values)) },
    }, '')
  })
}

// Only return to a board when it really was the previous history entry in
// this panel. Direct links and external navigations keep the usual list.
export function scheduleBoardOrigin(userPanel) {
  const back = window.history.state?.back?.split(/[?#]/)[0]
  const board = userPanel ? /^\/u\/kanban\/\d+$/ : /^\/kanban\/\d+$/
  return board.test(back) ? back : null
}

export function useBackToList(path) {
  const router = useRouter()
  return () => {
    if (window.history.state?.back?.split('?')[0] === path) router.back()
    else router.push(path)
  }
}

export const noLongerAvailable = error => [403, 404, 40300, 40400].includes(error?.code)
export const detailError = (error, title) => noLongerAvailable(error)
  ? title + '不存在或已无法访问，请返回列表查看最新内容'
  : title + '加载失败'
