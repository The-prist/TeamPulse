import axios from 'axios'
import { ElMessage } from 'element-plus'
import { clearRecovered, reportNetError } from '@/utils/netErrors'
import { annotateModelReply, LibrarySessionChanged } from '@/utils/librarySession'

/**
 * 统一 HTTP 层。
 *
 * 约定：后端所有接口返回 { code, message, data, timestamp }。
 * 本层在响应拦截器里完成三件事：
 *   1. 自动注入 Authorization: Bearer <token>
 *   2. code === 0 时把 data 直接抛给调用方（页面里拿到的就是业务数据，不用层层 .data.data）
 *   3. 401 时清理登录态并跳登录页；其他错误统一提示，避免每个页面重复写 try/catch 提示
 */

const TOKEN_KEY = 'tp_token'
const USER_KEY = 'tp_user'

export const tokenStorage = {
  getToken: () => localStorage.getItem(TOKEN_KEY) || '',
  setToken: (token) => localStorage.setItem(TOKEN_KEY, token),
  getUser: () => {
    try {
      return JSON.parse(localStorage.getItem(USER_KEY) || 'null')
    } catch {
      return null
    }
  },
  setUser: (user) => localStorage.setItem(USER_KEY, JSON.stringify(user || null)),
  clear: () => {
    localStorage.removeItem(TOKEN_KEY)
    localStorage.removeItem(USER_KEY)
  },
}

/** 业务异常：页面可据此判断 code 做差异化处理 */
export class BizError extends Error {
  constructor(message, code) {
    super(message)
    this.name = 'BizError'
    this.code = code
  }
}

/** 从响应头取 traceId；取不到返回 undefined，提示条就不显示编号 */
function traceOf(responseOrError) {
  const headers = responseOrError?.headers
  if (!headers) return undefined
  return headers['x-trace-id'] || headers['X-Trace-Id'] || undefined
}

/** 是否是登录请求（用于区分「密码错误」与「会话过期」） */
function isLoginRequest(config) {
  const url = String(config?.url || '')
  return url.includes('/auth/login')
}

function handlesErrorInline(config, code) {
  return config?.silent || (config?.inlineConflict && (code === 409 || code === 40900))
}

const http = axios.create({
  baseURL: import.meta.env.VITE_API_BASE || '/api/v1',
  timeout: 20000,
  headers: { 'Content-Type': 'application/json' },
})

http.interceptors.request.use((config) => {
  // Scoped requests use the checked token itself, with no second storage read.
  const token = config.guardSession ? config.guardSession() : tokenStorage.getToken()
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

// 并发请求同时 401 时只跳一次：首屏常常 Promise.all 发 4~6 个请求，
// 每个都会拿到 401，若不加标志会连续触发多次 location.assign。
let redirectingToLogin = false

function redirectToLogin() {
  tokenStorage.clear()
  if (redirectingToLogin) return
  if (!window.location.pathname.startsWith('/login')) {
    redirectingToLogin = true
    // 用整页跳转而不是 router.push：确保内存中的旧状态与定时器（如轮询）一并销毁。
    // 关键：把当前地址塞进 redirect，登录后能回到原来那一页（否则点详情被踢回登录页，
    // 登录完落到 /u/home，用户会以为「详情打不开」）。
    const back = window.location.pathname + window.location.search
    const target = back.startsWith('/login') ? '/login' : `/login?redirect=${encodeURIComponent(back)}`
    window.location.assign(target)
  }
}

http.interceptors.response.use(
  (response) => {
    response.config?.guardSession?.()
    const body = response.data
    // 非统一包装（例如未来接入的文件流）原样返回
    if (!body || typeof body !== 'object' || !('code' in body)) {
      return body
    }
    if (body.code === 0) {
      clearRecovered(response.config)
      if (/\/library\/.*(?:chat|plan|generate|insights)$/.test(response.config.url) && response.config.method==='post') {
        const result = annotateModelReply(body.data, response.config.headers.get('X-TeamPulse-Model'))
        if (result?.fallback) ElMessage.warning({message:'DeepSeek 暂不可用，本次已使用本地模型',grouping:true})
        return result
      }
      return body.data
    }
    const message = body.message || '请求失败'
    if (!handlesErrorInline(response.config, body.code)) {
      if (body.code >= 50000) reportNetError(message, traceOf(response), response.config)
      else ElMessage.error(message)
    }
    return Promise.reject(new BizError(message, body.code))
  },
  (error) => {
    if (error instanceof LibrarySessionChanged) return Promise.reject(error)
    // A late 401 from the previous session must not log the new account out.
    error.config?.guardSession?.()
    const status = error?.response?.status
    const payload = error?.response?.data

    // 请求超时：axios 抛 ECONNABORTED，同样没有 response，但与「后端没启动」完全是两回事。
    // 不单独识别的话，后端只是慢一点，用户会看到「无法连接后端服务，请启动后端」这种误导提示。
    if (error?.code === 'ECONNABORTED' || /timeout/i.test(error?.message || '')) {
      const seconds = Math.round((error?.config?.timeout || 20000) / 1000)
      const hint = `请求超时（${seconds} 秒），后端可能繁忙，请稍后重试`
      if (!error.config?.silent) {
        reportNetError(hint, traceOf(error.response), error.config)
      }
      return Promise.reject(new BizError(hint, 40800))
    }

    // 后端没启动 / 挂了时，开发服务器的代理会返回 5xx，且响应体不是统一 JSON 结构。
    // 这时给一句能直接照做的提示，比 "Request failed with status code 500" 有用得多。
    const looksLikeProxyFailure =
      !error.response ||
      (status >= 500 && (payload == null || typeof payload !== 'object' || payload.code == null))

    if (looksLikeProxyFailure) {
      const hint = '暂时无法连接服务，请检查网络。若刚提交过更改，请先核对保存结果。'
      if (!error.config?.silent) {
        reportNetError(hint, traceOf(error.response), error.config)
      }
      return Promise.reject(new BizError(hint, status || 0))
    }

    const message = (payload && (payload.message || payload.error)) || error.message || '网络异常'

    if (status === 401) {
      // 登录接口返回 401 表示「用户名或密码错误」，不是会话过期：不提示过期、也不跳转
      if (isLoginRequest(error.config)) {
        const loginMessage = (payload && payload.message) || '用户名或密码错误'
        if (!error.config?.silent) {
          ElMessage.error(loginMessage)
        }
        return Promise.reject(new BizError(loginMessage, 40100))
      }
      if (!error.config?.silent) {
        ElMessage.warning('登录已过期，请重新登录')
      }
      redirectToLogin()
      return Promise.reject(new BizError('未登录或登录已过期', 40100))
    }
    if (status === 403) {
      if (!error.config?.silent) {
        ElMessage.error('没有该操作的权限')
      }
      return Promise.reject(new BizError('没有该操作的权限', 40300))
    }
    // 423（需要验证码）/ 429（限流拉黑）是预期业务分支：
    // 登录页自己会给出针对性提示，这里不再弹 toast、也不弹「网络错误」横幅
    const isExpectedGuard = (status === 423 || status === 429) && isLoginRequest(error.config)
    if (!handlesErrorInline(error.config, status) && !isExpectedGuard) {
      if (status >= 500) reportNetError(message, traceOf(error.response), error.config)
      else ElMessage.error(message)
    }
    return Promise.reject(new BizError(message, status || 0))
  },
)

export default http
