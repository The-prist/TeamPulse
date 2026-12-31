import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { skyApi } from '@/api'
import { BUCKET_LABEL, weatherBucket, weatherIntensity } from '@/utils/skyWeather'

const REGION_KEY = 'tp_sky_region'

/**
 * 登录页「我所在的城市 + 现在什么天气」。
 *
 * 数据来源两条：
 *   1. 默认：服务器离线估算网络出口城市，天气请求只带坐标。
 *   2. 手动：访客在登录卡上改选省/市/区，选择结果存 localStorage，下次进来沿用
 *
 * 缺数据时只绘制中性天空，卡片明确提示状态，不能当成真实预报。
 */
export const useSkyStore = defineStore('sky', () => {
  /** 后端返回的天空上下文 */
  const context = ref(null)
  /** 行政区划树（省/市/区） */
  const regions = ref([])
  /** 手动选择的地区，null 表示按 IP 自动定位 */
  const manual = ref(readManual())
  /** 调试用：强制某个天气档位，'auto' 表示跟随真实天气 */
  const override = ref('auto')
  /** 调试用：强制降水强度 1/2/3，'auto' 表示按天气码与降水量推断 */
  const intensityOverride = ref('auto')
  const loading = ref(false)
  const error = ref('')
  const locationFailed = ref(false)
  /** 上次成功取到天气的时间戳，用于「是否过期」判断 */
  const lastLoadedAt = ref(0)
  let refreshTimer = null
  let retryTimer = null
  let sequence = 0

  const city = computed(() => context.value?.city || '')
  const province = computed(() => context.value?.province || '')
  const district = computed(() => context.value?.district || '')
  const ipCity = computed(() => context.value?.ipCity || '')
  const temperature = computed(() => {
    const t = context.value?.temperature
    return typeof t === 'number' ? Math.round(t) : null
  })
  const cloudCover = computed(() => context.value?.cloudCover ?? 50)
  const weatherCode = computed(() => context.value?.weatherCode ?? null)
  const source = computed(() => context.value?.source || 'fallback')
  const isManual = computed(() => Boolean(manual.value?.city || manual.value?.district))
  const stale = computed(() => context.value?.weatherStatus === 'stale')
  const observation = computed(() => context.value?.observedAt?.slice(11, 16) || '')
  const cityOnly = computed(() => Boolean(isManual.value && manual.value?.district &&
    context.value?.scope === 'city' && city.value && city.value !== manual.value.district))

  /** 真正生效的天气档位：调试覆盖 > 真实天气 */
  const bucket = computed(() => {
    if (override.value !== 'auto') return override.value
    return weatherBucket(weatherCode.value, cloudCover.value)
  })

  const bucketLabel = computed(() => BUCKET_LABEL[bucket.value] || '多云')

  /** 降水强度 1 小 / 2 中 / 3 大：晴、阴、雾也照算（用于云量微调） */
  const intensity = computed(() => {
    const forced = Number(intensityOverride.value)
    if (forced >= 1 && forced <= 3) return forced
    return weatherIntensity(weatherCode.value, context.value?.precipitation)
  })
  /** 登录卡上展示的「城市 + 区」 */
  const placeLabel = computed(() => {
    const c = (city.value || '').replace(/市$/, '')
    const d = district.value || ''
    return d ? `${c} · ${d}` : c || '定位中'
  })

  function readManual() {
    try {
      const raw = localStorage.getItem(REGION_KEY)
      if (!raw) return null
      const v = JSON.parse(raw)
      return typeof v?.city === 'string' && v.city && typeof v?.province === 'string' &&
        (!v.district || typeof v.district === 'string') ? v : null
    } catch {
      return null
    }
  }

  function persistManual() {
    try {
      if (manual.value?.city || manual.value?.district) {
        localStorage.setItem(REGION_KEY, JSON.stringify(manual.value))
      } else {
        localStorage.removeItem(REGION_KEY)
      }
    } catch {
      /* 存储被禁用时忽略即可，只影响下次是否记住 */
    }
  }

  async function load(allowRetry = true) {
    const current = ++sequence
    clearTimeout(retryTimer)
    let retryable = false
    loading.value = true
    error.value = ''
    locationFailed.value = false
    try {
      const params = {}
      if (manual.value?.province) params.province = manual.value.province
      if (manual.value?.city) params.city = manual.value.city
      if (manual.value?.district) params.district = manual.value.district
      const result = await skyApi.context(params)
      if (current !== sequence) return
      if (!result?.city || result.source === 'fallback' || (isManual.value && result.source !== 'manual')) {
        context.value = null
        locationFailed.value = !isManual.value
        error.value = isManual.value ? '该地区暂时无法匹配，请重新选城' : '无法定位网络出口，请手动选择城市'
      } else if (!Number.isFinite(result.temperature) || !Number.isFinite(result.weatherCode) ||
        result.weatherStatus === 'unavailable') {
        context.value = { province: result.province, city: result.city, district: result.district,
          scope: result.scope, source: result.source, weatherStatus: 'unavailable' }
        error.value = '暂时无法获取天气，请稍后重试'
        retryable = true
      } else {
        context.value = result
        lastLoadedAt.value = Date.now()
        retryable = result.weatherStatus === 'stale'
      }
    } catch {
      if (current !== sequence) return
      context.value = null
      error.value = '天气服务暂时不可用，请重试'
      retryable = true
    } finally {
      if (current === sequence) {
        if (error.value) lastLoadedAt.value = 0
        loading.value = false
        // Once per refresh, after the backend's five-second failure cooldown.
        if (allowRetry && retryable) {
          retryTimer = setTimeout(() => {
            if (!document.hidden && sequence === current) load(false)
          }, 10_000)
        }
      }
    }
    // Ignore notifications for an earlier choice, or after leaving the login page.
    return current === sequence
  }

  /** 定时刷新天气：默认 10 分钟（与后端缓存 TTL 对齐） */
  function startAutoRefresh(intervalMs = 10 * 60 * 1000) {
    stopAutoRefresh()
    refreshTimer = setInterval(() => {
      if (!document.hidden && !loading.value) load()
    }, intervalMs)
  }

  function stopAutoRefresh() {
    sequence++
    clearTimeout(retryTimer)
    loading.value = false
    if (refreshTimer) {
      clearInterval(refreshTimer)
      refreshTimer = null
    }
  }

  /** 页面重新回到前台时用：数据超过 maxAgeMs 才重新取，避免频繁请求 */
  function refreshIfStale(maxAgeMs = 5 * 60 * 1000) {
    if (!loading.value && (stale.value || !lastLoadedAt.value || Date.now() - lastLoadedAt.value > maxAgeMs)) {
      return load()
    }
    return Promise.resolve()
  }

  async function loadRegions() {
    if (regions.value.length) return regions.value
    try {
      const tree = await skyApi.regions()
      regions.value = toCascader(tree)
    } catch (e) {
      regions.value = []
    }
    return regions.value
  }

  /** 后端给的是 {code,name,children}，转成 el-cascader 需要的 {value,label,children} */
  function toCascader(nodes) {
    if (!Array.isArray(nodes)) return []
    return nodes.map((n) => {
      const item = { value: n.name, label: n.name, code: n.code }
      if (Array.isArray(n.children) && n.children.length) {
        item.children = toCascader(n.children)
      }
      return item
    })
  }

  async function setManual(next) {
    context.value = null
    lastLoadedAt.value = 0
    manual.value = next && (next.city || next.district) ? next : null
    persistManual()
    return load()
  }

  async function resetManual() {
    return setManual(null)
  }

  return {
    context,
    regions,
    manual,
    override,
    intensityOverride,
    intensity,
    loading,
    error,
    locationFailed,
    city,
    province,
    district,
    ipCity,
    temperature,
    cloudCover,
    weatherCode,
    source,
    isManual,
    cityOnly,
    stale,
    observation,
    bucket,
    bucketLabel,
    placeLabel,
    lastLoadedAt,
    load,
    startAutoRefresh,
    stopAutoRefresh,
    refreshIfStale,
    loadRegions,
    setManual,
    resetManual,
  }
})
