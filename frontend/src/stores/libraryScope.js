import { onBeforeUnmount, shallowReadonly, shallowRef, watchEffect } from 'vue'

// 文件空间与常驻助手分属两个组件树，页面卸载时释放文件引用。
const scope = shallowRef(null)
export const libraryScope = shallowReadonly(scope)

export function publishLibraryScope(snapshot) {
  const stop = watchEffect(() => { scope.value = snapshot() })
  onBeforeUnmount(() => {
    stop()
    scope.value = null
  })
}
