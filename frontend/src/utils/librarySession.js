export const libraryClientKey = Symbol('library client')

export class LibrarySessionChanged extends Error {
  constructor() {
    super('登录账号已变化或登录信息不可用，已停止后续操作。请刷新页面并核对已提交的结果。')
  }
}

// Capture the session that supplied the file list. A failed check permanently retires
// this view, even if another tab switches back while a batch is still running.
export function librarySession(auth, storage, onChange) {
  const { token, userId } = auth
  let changed = false
  return () => {
    try {
      if (!changed && token && userId != null && auth.token === token && auth.userId === userId &&
          storage.getToken() === token && storage.getUser()?.userId === userId) return token
    } catch { /* Storage can be unavailable. Never substitute another session. */ }
    const error = new LibrarySessionChanged()
    if (!changed) {
      changed = true
      onChange?.(error.message)
    }
    throw error
  }
}

// Only a function is attached to Axios config. No session data in params or bodies.
export function cloudHeaders(model) {
  return model ? { 'X-TeamPulse-Model': model } : {}
}

export function annotateModelReply(data, requested) {
  if (requested === 'deepseek-flash' && data?.engine && data.engine !== requested &&
      !['无匹配','原文摘录','本地规则'].includes(data.engine)) {
    return { ...data, fallback: true }
  }
  return data
}

export function libraryClient(client, guardSession, displayedModel = () => '') {
  const options = config => {
    guardSession()
    return { ...config, guardSession }
  }
  return {
    checkSession() { guardSession() },
    get: (url, config) => client.get(url, options(config)),
    delete: (url, config) => client.delete(url, options(config)),
    put: (url, data, config) => client.put(url, data, options(config)),
    post: (url, data, config) => {
      const opts = options(config)
      if (data?.useModel) opts.headers = { ...opts.headers, ...cloudHeaders(displayedModel()) }
      if (data?.useModel && displayedModel() === 'deepseek-flash') opts.timeout = Math.max(opts.timeout || 0, 125000)
      return client.post(url, data, opts)
    }
  }
}
