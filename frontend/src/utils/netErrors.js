import { reactive } from 'vue'

// 只展示错误信息。由具体页面重新加载并回填，避免在此重放上传和写入。
export const netState = reactive({ message: null, traceId: null })
let hideTimer
let source = null

// 只记请求类型与路径。其他页面请求成功时，不清掉用户仍需处理的错误。
function resource(config) {
  return config ? config.method + ' ' + String(config.url || '').split('?')[0] : null
}

export function clearRecovered(config) {
  if (source && resource(config) === source) clearNetError()
}

export function reportNetError(message, traceId, config) {
  source = resource(config)
  clearTimeout(hideTimer)
  netState.message = message || '请求失败'
  netState.traceId = traceId || null
  hideTimer = setTimeout(clearNetError, 12000)
}

export function clearNetError() {
  source = null
  clearTimeout(hideTimer)
  netState.message = null
  netState.traceId = null
}
