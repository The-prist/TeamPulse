<template>
  <main ref="loginPage" class="login-page">
    <LoginSky :panel="loginPanel" />
    <div class="login-scroll">
      <div ref="loginPanel" class="login-panel">
        <section class="brand" aria-label="TeamPulse 文件与知识工作台">
          <div class="brand-lockup"><PulseMark aria-hidden="true"/><span>TeamPulse</span></div>
          <div class="brand-content">
            <h2>文件与知识工作台</h2>
            <p>用知识图谱串联团队资料，<br />向 AI 提问，从回答直达原文。</p>
            <!-- 一组文件沿着图谱汇入同一个文件夹。 -->
            <svg class="paper-graph" viewBox="0 0 510 340" fill="none" aria-hidden="true">
              <defs>
                <pattern id="tp-dots" width="22" height="22" patternUnits="userSpaceOnUse">
                  <circle cx="11" cy="11" r="1" fill="#b1e8d5" opacity=".23"/>
                </pattern>
                <linearGradient id="tp-folder" x1="174" y1="166" x2="316" y2="299" gradientUnits="userSpaceOnUse">
                  <stop stop-color="#36b69d"/><stop offset="1" stop-color="#0a806e"/>
                </linearGradient>
                <linearGradient id="tp-sheet" x1="186" y1="73" x2="283" y2="212" gradientUnits="userSpaceOnUse">
                  <stop stop-color="#fbfffb"/><stop offset="1" stop-color="#b7e8d8"/>
                </linearGradient>
              </defs>
              <rect x="0" y="0" width="510" height="340" fill="url(#tp-dots)"/>
              <g stroke="#7cdcc1" stroke-width="1.6" stroke-linejoin="round">
                <path d="M56 102h43c20 0 16 42 39 42h45M48 251h21c30 0 27-41 56-41h38M341 116h27c21 0 17-53 43-53h28M331 224h42c27 0 25 47 52 47h22"/>
                <path d="M119 128V69c0-22 16-22 30-22h25M392 90v48c0 22 13 23 31 23h36M371 224v53c0 19-8 26-31 26h-30" stroke-dasharray="4 6" opacity=".7"/>
                <g fill="#103f3b">
                  <circle cx="119" cy="123" r="6"/><circle cx="393" cy="90" r="6"/>
                  <circle cx="371" cy="224" r="6"/><circle cx="92" cy="234" r="5"/>
                  <circle cx="174" cy="47" r="5"/><circle cx="459" cy="161" r="5"/>
                </g>
              </g>
              <g fill="#f6bf72"><circle cx="48" cy="251" r="7"/><circle cx="310" cy="303" r="4"/><circle cx="119" cy="123" r="3"/></g>
              <g transform="translate(29 75)" stroke="#bcf5de" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <rect width="54" height="54" rx="15" fill="#16544f" stroke="#488779" stroke-width="1.5"/>
                <path d="M17 14h14l6 6v20H17zM30 14v8h7M22 28h10M22 33h7"/>
              </g>
              <g transform="translate(413 36)" stroke="#ffe0ac" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <rect width="54" height="54" rx="15" fill="#234c42" stroke="#bfa574" stroke-width="1.5"/>
                <path d="M26 12c-1 10-4 13-13 15 9 1 12 4 13 14 2-10 5-13 14-14-9-2-12-5-14-15ZM38 12v7m-3-3h6"/>
              </g>
              <g transform="translate(420 244)" stroke="#bcf5de" stroke-width="2" stroke-linecap="round">
                <rect width="54" height="54" rx="15" fill="#16544f" stroke="#488779" stroke-width="1.5"/>
                <path d="M17 34l9-14 10 14H17"/><g fill="#16544f"><circle cx="17" cy="34" r="4"/><circle cx="37" cy="34" r="4"/><circle cx="26" cy="19" r="4"/></g>
              </g>
              <path d="M139 126q0-11 11-11h64l18 17h114q11 0 11 11v115H139z" fill="#087969" stroke="#61cfb0" stroke-width="1.6"/>
              <g transform="rotate(12 265 144)">
                <rect x="204" y="62" width="127" height="155" rx="8" fill="#eeb36e"/>
                <path d="M229 84h77m-77 13h49" stroke="#fff3d3" stroke-width="5" stroke-linecap="round"/>
              </g>
              <g transform="rotate(-9 233 143)">
                <path d="M171 61q0-9 9-9h102l27 27v142H171z" fill="url(#tp-sheet)"/>
                <path d="M282 52v22q0 5 5 5h22" fill="#73c6b3"/>
                <path d="M192 85h55" stroke="#117967" stroke-width="7" stroke-linecap="round"/>
                <path d="M192 108h94m-94 14h69m-69 14h82" stroke="#80bdb2" stroke-width="5" stroke-linecap="round"/>
              </g>
              <path d="M129 166q-2-13 12-13h70q7 0 14 7l10 10h109q10 0 13 10l15 80q2 13-12 13H160q-10 0-12-11z" fill="url(#tp-folder)" stroke="#88e7ce" stroke-width="1.7"/>
              <path d="M154 168h50" stroke="#e2fff3" stroke-width="4.5" stroke-linecap="round"/>
              <path d="M220 223h18l7-14 9 28 10-22 4 8h14" stroke="#eafff7" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          </div>
          <div class="sky-card">
            <button type="button" class="sky-change" aria-label="更换城市" aria-describedby="sky-place" :title="place + ' · 更换城市'" @click="openRegion">
              <el-icon aria-hidden="true"><Location /></el-icon>
              <span id="sky-place">{{ place }}</span>
              <el-icon aria-hidden="true"><ArrowDown /></el-icon>
            </button>
            <div class="weather-report" role="status" aria-live="polite" :title="weatherInfo">
              <svg v-if="showWeather && sky.bucket === 'snow'" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path v-for="i in 6" :key="i" :transform="'rotate(' + (i * 60) + ' 12 12)'" d="M12 12V2m-3 2 3 3 3-3"/>
              </svg>
              <el-icon v-else-if="showWeather" aria-hidden="true"><component :is="weatherIcon" /></el-icon>
              <span v-if="sky.override !== 'auto'">{{ sky.bucketLabel }} · 预览</span>
              <button v-else-if="sky.error && !sky.loading" type="button" class="sky-retry"
                aria-label="重新获取天气" @click="sky.load()">{{ sky.locationFailed ? '定位失败' : '暂无天气' }} · 重试</button>
              <span v-else-if="!showWeather">获取中</span>
              <template v-else>
                <span>{{ sky.bucketLabel }}</span>
                <strong v-if="sky.temperature !== null">{{ sky.temperature }}°C</strong>
              </template>
            </div>
            <div class="sky-meta">
              <span :class="{ 'is-stale': sky.stale }" :title="weatherInfo">{{ weatherSource }}</span>
              <span class="sky-sources">
                <a href="https://db-ip.com/" target="_blank" rel="noopener noreferrer" aria-label="IP 定位数据来自 DB-IP">DB-IP</a>
                <span aria-hidden="true">·</span>
                <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer" aria-label="天气数据来自 Open-Meteo">Open-Meteo</a>
              </span>
            </div>
          </div>
        </section>

        <section class="form-side" aria-labelledby="login-title">
          <div class="form-card">
            <div class="form-heading">
              <h1 id="login-title">欢迎回来</h1>
              <button class="theme-btn" type="button" :aria-label="themeLabel" :title="themeLabel" @click="toggleTheme">
                <el-icon aria-hidden="true"><component :is="dark ? Sunny : Moon" /></el-icon>
              </button>
            </div>
            <p class="form-subtitle">使用团队账号登录 TeamPulse</p>
            <el-form ref="formRef" :model="form" :rules="rules" label-position="top" @submit.prevent="handleLogin">
              <el-form-item label="用户名" prop="username">
                <el-input ref="usernameRef" v-model="form.username" size="large" placeholder="请输入用户名" clearable
                  :prefix-icon="User" autocomplete="username" name="username" autocapitalize="none" spellcheck="false"
                  :readonly="loading" @input="loginError = ''" />
              </el-form-item>
              <div class="password-group">
                <el-form-item label="密码" prop="password">
                  <el-input ref="passwordRef" v-model="form.password" type="password" size="large" placeholder="请输入密码"
                    show-password :prefix-icon="Lock" autocomplete="current-password" name="password" :readonly="loading"
                    @input="loginError = ''" @keydown="syncCaps" @keyup="syncCaps" @blur="capsOn = false" />
                </el-form-item>
                <button type="button" class="link-btn forgot" @click="helpOpen = true">忘记密码？</button>
              </div>
              <div class="notices" aria-live="polite">
                <p v-if="capsOn" class="notice">大写锁定已开启，请检查密码大小写。</p>
                <p v-if="isBlocked" class="notice error">登录尝试过于频繁，请在 {{ blockedMinutes }} 分钟后重试。</p>
                <template v-else>
                  <p v-if="loginError" class="notice error">{{ loginError }}</p>
                  <p v-if="guard.ipFailures > 0" class="notice">当前网络已连续失败 {{ guard.ipFailures }} 次，达到 10 次将暂停登录 10 分钟。</p>
                </template>
              </div>
              <el-button ref="loginBtnRef" type="primary" native-type="submit" size="large" class="submit-btn"
                :class="{ 'is-failed': loginFailed }" :loading="loading" :disabled="isBlocked">
                {{ loading ? '登录中…' : '登录' }}
              </el-button>
            </el-form>
            <div class="form-footer"><span>还没有账号？</span><button type="button" class="link-btn" @click="helpOpen = true">如何获取账号</button></div>
          </div>
        </section>
      </div>
    </div>

    <el-dialog v-model="helpOpen" title="账号与密码帮助" width="min(400px, 92vw)" align-center append-to-body>
      <div class="help-copy">
        <h3>获取账号</h3>
        <p>请联系团队管理员创建账号并分配权限。登录时填写管理员提供的用户名。</p>
        <h3>忘记密码</h3>
        <p>请联系主管或管理员重置密码。登录后，在用户工作台的「个人信息」中修改密码。</p>
      </div>
      <template #footer><el-button type="primary" @click="helpOpen = false">返回登录</el-button></template>
    </el-dialog>

    <el-dialog v-model="captchaOpen" title="安全验证" width="min(392px, 100vw)" align-center append-to-body
      destroy-on-close class="captcha-dialog" @open="onCaptchaOpen">
      <p class="captcha-tip">请拖动滑块完成验证，再登录。</p>
      <p class="captcha-tip">当前网络已连续失败 {{ guard.ipFailures }} 次，达到 10 次将暂停登录 10 分钟。</p>
      <div class="captcha-body"><CaptchaSlider ref="captchaRef" @verified="onCaptchaVerified" /></div>
    </el-dialog>

    <el-dialog v-model="regionOpen" title="选择城市" width="min(420px, 92vw)" align-center append-to-body class="region-dialog">
      <p v-if="!sky.error" class="captcha-tip">{{ weatherInfo }}</p>
      <p class="captcha-tip">自动定位按网络出口估算城市，可能有偏差。IP 在服务器本地查询，天气服务只接收地区坐标。手动选择只记在此浏览器。</p>
      <p v-if="regionLoading" role="status" class="captcha-tip">正在加载地区列表…</p>
      <div v-else-if="!regionOptions.length" class="region-error" role="alert">
        地区列表加载失败。
        <el-button link type="primary" @click="openRegion">重新加载</el-button>
      </div>
      <el-cascader v-else v-model="regionPath" popper-class="sky-regions" :options="regionOptions" :props="{ expandTrigger: 'click' }"
        filterable clearable separator=" / " placeholder="省 / 市 / 区" style="width: 100%" />
      <p v-if="sky.error" class="region-error">{{ sky.error }}</p>
      <template #footer>
        <el-button v-if="sky.isManual" link class="sky-reset" @click="resetRegion">恢复自动定位</el-button>
        <el-button @click="regionOpen = false">取消</el-button>
        <el-button type="primary" :disabled="regionLoading || !regionOptions.length || !regionPath?.[1]" @click="applyRegion">确定</el-button>
      </template>
    </el-dialog>
  </main>
</template>

<script setup>
import CaptchaSlider from '@/components/CaptchaSlider.vue'
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { ArrowDown, Location, Lock, User } from '@element-plus/icons-vue'
import { Cloudy, Lightning, Moon, MoonNight, MostlyCloudy, PartlyCloudy, Pouring, Sunny } from '@element-plus/icons-vue'
import { useAuthStore } from '@/stores/auth'
import { loginGuardApi } from '@/api'
import { useSkyStore } from '@/stores/sky'
import { applyTimeBasedTheme, currentTheme, markThemeManual, setTheme } from '@/utils/theme'
import { circleTransition } from '@/utils/pageTransition'

const router = useRouter()
const route = useRoute()
const auth = useAuthStore()

const dark = ref(currentTheme() === 'dark')
const themeLabel = computed(() => dark.value ? '切换到浅色模式' : '切换到深色模式')
function toggleTheme() {
  dark.value = !dark.value
  markThemeManual()
  setTheme(dark.value ? 'dark' : 'light')
}

const usernameRef = ref(null)
const passwordRef = ref(null)
const helpOpen = ref(false)
const loginPanel = ref(null)
const loginPage = ref(null)

// 部分移动浏览器弹出软键盘时只缩小可见视口，布局视口和 dvh 不变。
// 用户双指缩放时交由浏览器平移页面，避免缩放过程中反复重排表单。
function fitViewport() {
  if (!loginPage.value) return
  const viewport = window.visualViewport
  // 转屏时 100dvh 可能滞后数帧，使用本次 resize 事件的实际高度。
  const height = viewport?.scale === 1 ? viewport.height : window.innerHeight
  loginPage.value.style.setProperty('--visible-height', height + 'px')
}
const capsOn = ref(false)
const loginError = ref('')
function syncCaps(event) {
  capsOn.value = Boolean(event.getModifierState?.('CapsLock'))
}

const LoginSky = defineAsyncComponent(() => import('@/components/LoginSky.vue'))
const sky = useSkyStore()
const regionOpen = ref(false)
const regionLoading = ref(false)
const regionPath = ref([])
const regionOptions = ref([])

/** 天气图标：用 Element Plus 图标，避免 emoji 在不同系统上渲染不一致 */
const WEATHER_ICON = {
  clear: Sunny,
  'mostly-clear': PartlyCloudy,
  partly: MostlyCloudy,
  overcast: Cloudy,
  rain: Pouring,
  fog: Cloudy,
  thunder: Lightning,
}
const weatherIcon = computed(() => {
  if (sky.override === 'auto' && sky.context?.isDay === 0) {
    if (sky.bucket === 'clear') return Moon
    if (sky.bucket === 'mostly-clear') return MoonNight
  }
  return WEATHER_ICON[sky.bucket] || MostlyCloudy
})
const place = computed(() => sky.city ? sky.placeLabel : sky.loading ? (sky.isManual ? '切换中' : '定位中') : '选择城市')
const showWeather = computed(() => sky.override !== 'auto' || (sky.temperature !== null && !sky.error))
const weatherSource = computed(() => {
  if (sky.override !== 'auto') return '模拟天气'
  if (sky.error) return sky.city ? '天气暂不可用' : '可手动选城'
  if (!sky.city) return '正在获取天气'
  const label = sky.cityOnly ? '全市天气' : sky.isManual ? '手动选择' : 'IP 估算'
  const parts = [sky.stale ? '缓存' : '', label, sky.observation]
  return parts.filter(Boolean).join(' · ')
})
const weatherInfo = computed(() => {
  if (sky.override !== 'auto') return '正在预览模拟天气，点击天空预览中的“恢复实时”退出。'
  if (sky.error) return sky.error
  if (!sky.context) return sky.loading ? '正在获取天气…' : '可手动选择城市获取天气'
  const source = sky.cityOnly ? '该区暂无单独数据，显示全市天气' : sky.isManual ? '手动选择' : '按 IP 估算'
  const time = sky.context.observedAt ? '，北京时间 ' + sky.context.observedAt.slice(5, 16) : ''
  return (sky.stale ? '更新失败，显示缓存。' : '') + source + ' · ' + place.value + time + '，云量 ' + sky.cloudCover + '%'
})

async function openRegion() {
  regionOpen.value = true
  if (regionLoading.value) return
  regionLoading.value = true
  try {
    // Mount the searchable input only once both options and the initial path
    // are ready. A late path update would replace text typed on slow networks.
    regionOptions.value = await sky.loadRegions()
    const initial = sky.manual
    regionPath.value = initial ? [initial.province, initial.city, initial.district].filter(Boolean) : []
  } finally {
    regionLoading.value = false
  }
}

async function applyRegion() {
  const [province, city, district] = regionPath.value || []
  regionOpen.value = false
  if (!city || !await sky.setManual({ province, city, district })) return
  if (sky.error) return ElMessage.warning(sky.error)
  if (sky.cityOnly) return ElMessage.info(`该区暂无单独数据，已显示${sky.city}全市天气`)
  ElMessage.success(`已切换到 ${sky.placeLabel}`)
}

async function resetRegion() {
  regionPath.value = []
  regionOpen.value = false
  if (!await sky.resetManual()) return
  if (sky.error) return ElMessage.warning(sky.error)
  ElMessage.success('已恢复自动定位')
}

const formRef = ref(null)
const loginBtnRef = ref(null)
/** 登录失败时按钮短暂变红 */
const loginFailed = ref(false)

/** 连续失败次数（存在 sessionStorage，刷新页面不会清零） */
const FAIL_KEY = 'tp_login_fail_count'
const CAPTCHA_THRESHOLD = 5
const failCount = ref(Number(sessionStorage.getItem(FAIL_KEY) || 0))
const captchaOpen = ref(false)
/** 服务端发放的一次性票据（一次性，用掉就要重新验） */
const captchaTicket = ref('')
/** 服务端返回的防护状态（失败计数 / 是否拉黑 / 剩余秒数） */
const guard = ref({ userFailures: 0, ipFailures: 0, captchaRequired: false, blocked: false, blockedRemainingSeconds: 0 })

/** 按服务端数据同步本地状态；拿不到就保留原值 */
async function refreshGuard() {
  try {
    const data = await loginGuardApi.status(form.username.trim() || '')
    guard.value = data
    if (data?.blocked) {
      blockedUntil.value = Date.now() + (data.blockedRemainingSeconds || 600) * 1000
    }
  } catch {
    /* 拿不到就静默，不影响登录 */
  }
}

/** IP 被拉黑时的解封时间戳（0 表示未拉黑） */
const blockedUntil = ref(0)
const nowTick = ref(Date.now())

/** 拉黑剩余秒数 */
const blockedSeconds = computed(() => Math.max(0, Math.ceil((blockedUntil.value - nowTick.value) / 1000)))
/** 展示用分钟数：四舍五入，避免 600.4s 被算成 11 分钟 */
const blockedMinutes = computed(() => Math.max(1, Math.round(blockedSeconds.value / 60)))
const isBlocked = computed(() => blockedSeconds.value > 0)
const captchaRef = ref(null)

let tickTimer
let flashTimer
onMounted(() => {
  fitViewport()
  window.addEventListener('resize', fitViewport)
  window.visualViewport?.addEventListener('resize', fitViewport)
  refreshGuard()
  tickTimer = window.setInterval(() => { nowTick.value = Date.now() }, 1000)
})
onBeforeUnmount(() => {
  window.removeEventListener('resize', fitViewport)
  window.visualViewport?.removeEventListener('resize', fitViewport)
  window.clearInterval(tickTimer)
  window.clearTimeout(flashTimer)
})

// 票据只供下一次登录使用，每次重开验证都换新题。
function onCaptchaOpen() {
  captchaTicket.value = ''
  nextTick(() => captchaRef.value?.reload?.())
}

function bumpFail() {
  failCount.value += 1
  try {
    sessionStorage.setItem(FAIL_KEY, String(failCount.value))
  } catch {
    /* ignore */
  }
}

function resetFail() {
  failCount.value = 0
  try {
    sessionStorage.removeItem(FAIL_KEY)
  } catch {
    /* ignore */
  }
}

function onCaptchaVerified(ticket) {
  captchaTicket.value = ticket || ''
  captchaOpen.value = false
  loginError.value = ''
  // 刻意不重置失败计数：票据一次性，验证只对紧接着这一次登录有效，
  // 再错一次就要重新验（符合「触发之后每错一次验一次」的要求）
  ElMessage.success('验证通过，请重新登录')
}
const loading = ref(false)
const form = reactive({ username: '', password: '' })

const rules = {
  username: [{ required: true, whitespace: true, message: '请输入用户名', trigger: 'blur' }],
  password: [{ required: true, message: '请输入密码', trigger: 'blur' }],
}

/** 登录成功后要去哪 */
function targetAfterLogin() {
  const back = route.query.redirect
  const redirect = typeof back === 'string' && back.startsWith('/u/') ? back : ''
  if (!auth.canUseAdminPanel) return redirect || '/u/home'
  const preferred = localStorage.getItem('preferredPanel')
  if (!preferred) return '/entry'
  return preferred === 'user' ? '/u/home' : '/dashboard'
}

/** 失败反馈：按钮变红（560ms 后复原）。没有抖动。 */
function flashLoginError() {
  loginFailed.value = false
  nextTick(() => {
    loginFailed.value = true
    window.clearTimeout(flashTimer)
    flashTimer = window.setTimeout(() => {
      loginFailed.value = false
    }, 560)
  })
}

/**
 * 登录成功转场：从登录按钮升起一个顶层圆 → 扩张铺满 → 切路由 → 再缩回。
 * 用的是 Web Animations 的 clip-path 动画，等价于「圆形揭开」。
 */
async function playLoginTransition(target) {
  const btn = loginBtnRef.value?.$el ?? loginBtnRef.value
  const navigate = () => router.replace(target)
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return navigate()
  await circleTransition({ origin: btn, navigate, expandMs: 230, shrinkMs: 180 })
}

let submitting = false
async function handleLogin() {
  if (submitting) return
  submitting = true
  try {
    await login()
  } finally {
    submitting = false
  }
}

async function login() {
  loginError.value = ''

  // ① IP 被拉黑中：直接提示，不发请求
  if (isBlocked.value) {
    flashLoginError()
    ElMessage.error(`登录尝试过于频繁，请 ${blockedMinutes.value} 分钟后再试`)
    return
  }

  // ② 已触发过验证码时不再本地拦截：照常发请求（可能没有 ticket），
  //    让后端把这次失败计入 IP 计数，否则 10 次拉黑永远触发不到。
  //    没有 ticket 时后端会返回 40101，前端收到后再弹新题。

  // ③ 表单没填/格式不对：同样算一次"点了没进去"，变红并计数
  const valid = await formRef.value?.validate().catch(() => false)
  if (!valid) {
    flashLoginError()
    if (!form.username.trim()) usernameRef.value?.focus()
    else passwordRef.value?.focus()
    bumpFail()
    // 表单没填/格式不对时请求不会到认证接口，服务端统计不到，
    // 这里显式登记一次，保证「N/10」与服务端一致
    try {
      guard.value = await loginGuardApi.attempt(form.username.trim() || '')
      if (guard.value?.blocked) {
        blockedUntil.value = Date.now() + (guard.value.blockedRemainingSeconds || 600) * 1000
      }
    } catch {
      /* 登记失败不影响登录流程 */
    }
    if (failCount.value >= CAPTCHA_THRESHOLD) {
      captchaOpen.value = true
    }
    return
  }

  loading.value = true
  try {
    await auth.login(form.username.trim(), form.password, captchaTicket.value || undefined)
    resetFail()
    // 登录进来按当前时间决定白天/夜间（用户手动切过则以手动为准）
    applyTimeBasedTheme()
    await playLoginTransition(targetAfterLogin())
    ElMessage.success('登录成功')
  } catch (error) {
    flashLoginError()
    if (error?.code === 40100) {
      loginError.value = '登录失败，请核对用户名和密码。'
      passwordRef.value?.focus()
    }
    bumpFail()
    captchaTicket.value = ''
    // 40103 / HTTP 429：IP 被拉黑，设置倒计时
    if (error?.code === 40103 || error?.code === 429) {
      const minutes = Number((error?.message || '').match(/(\d+)\s*分钟/)?.[1] || 10)
      blockedUntil.value = Date.now() + minutes * 60 * 1000
      ElMessage.error(`登录尝试过于频繁，请 ${minutes} 分钟后再试`)
    } else if (error?.code === 40101 || error?.code === 423) {
      // 40101：只弹验证码，不额外提示（避免和拦截器重复）
      // 服务端要求验证码：被动弹出新题（说明这次请求已被计入失败次数）
      captchaOpen.value = true
    } else if (failCount.value >= CAPTCHA_THRESHOLD) {
      captchaOpen.value = true
      ElMessage.warning('连续输错 5 次，请完成安全验证')
    }
    refreshGuard()
    // 具体错误文案由 http 拦截器统一提示，这里只兜住未登录的边界情况
    if (!error?.code) ElMessage.error(error?.message || '登录失败，请稍后重试')
  } finally {
    loading.value = false
  }
}
</script>

<style scoped>
/* 全局减少动效规则只缩短了时长，默认 transition-property: all 仍会让高度晚两帧生效。 */
@media (prefers-reduced-motion: reduce) {
  .login-page, .login-page :deep(*) { transition-property: none !important; }
}
.login-page {
  --headroom: 64px;
  --ground: 0px;
  position: relative;
  isolation: isolate;
  height: 100vh;
  height: var(--visible-height, 100dvh);
  container: login / size;
  overflow: hidden;
  background: #244658;
  color: var(--tp-ink);
  font-size: 14px;
}
/* 天空固定在可见区域，表单单独滚动，短屏时仍能看到预览入口和登录按钮。 */
.login-scroll {
  position: absolute;
  inset: calc(var(--headroom) + env(safe-area-inset-top)) 0 var(--ground);
  z-index: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  overflow: auto;
  padding: 0 max(20px, env(safe-area-inset-right)) max(calc(var(--headroom) - var(--ground)), env(safe-area-inset-bottom)) max(20px, env(safe-area-inset-left));
  overscroll-behavior: contain;
}
.login-panel {
  flex: none;
  display: grid;
  grid-template-columns: minmax(0, 45fr) minmax(0, 55fr);
  width: min(846px, 100%);
  margin: auto;
  overflow: hidden;
  border-radius: 24px;
  box-shadow: 0 35px 88px -26px #061b3254, 0 6px 22px #0b2b431a, 0 0 0 1px #ffffff42;
}
.brand-lockup, .sky-card, .sky-change, .weather-report, .form-heading, .theme-btn, .form-footer {
  display: flex;
  align-items: center;
}
.theme-btn, .link-btn, .sky-change, .sky-retry {
  padding: 0;
  font: inherit;
  color: inherit;
  border: 0;
  background: none;
  cursor: pointer;
}
.login-page button:focus-visible { outline: 2px solid currentColor; outline-offset: 3px; }
.brand {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  min-width: 0;
  padding: 34px clamp(26px, 3vw, 38px) 22px;
  color: #f4fffb;
  background: linear-gradient(145deg, #0f544ff7, #093c3bf5 64%, #0e4845f5);
}
.brand-lockup { gap: 10px; font: 650 21px/1.2 'Segoe UI', sans-serif; letter-spacing: -.65px; }
.brand-lockup :deep(svg) { border-radius: 10px; outline: 1px solid #80d9be70; }
.brand-content { margin-block: 26px 16px; }
.brand h2 { font-size: clamp(22px, 2.4vw, 28px); line-height: 1.35; font-weight: 650; margin: 0; }
.brand p { font-size: 14px; line-height: 1.8; color: #c0e3d9; margin: 10px 0 0; }
.paper-graph { display: block; width: 100%; height: clamp(134px, 22vh, 178px); margin: 15px auto 0; }
.sky-card {
  border-top: 1px solid #b1fbe035;
  padding-top: 12px;
  min-width: 0;
  flex-wrap: wrap;
  gap: 0 10px;
  justify-content: space-between;
  font-size: 13px;
}
.sky-change { flex: 1 1 0; gap: 6px; min-height: 36px; border-radius: 5px; min-width: 0; }
.sky-meta, .sky-sources { display: flex; align-items: center; gap: 5px; }
.sky-meta {
  flex: 1 0 100%; min-width: 0; justify-content: space-between; white-space: nowrap;
  flex-wrap: wrap; row-gap: 0;
  color: #b6dbd2; font-size: 11px; line-height: 18px; font-variant-numeric: tabular-nums;
}
.sky-meta > span:first-child { overflow: hidden; text-overflow: ellipsis; }
.sky-meta .is-stale { color: #ffdb9f; }
.sky-sources { margin-inline-start: auto; }
.sky-sources a { color: inherit; text-decoration: none; }
.sky-sources a:hover, .sky-sources a:focus-visible { color: white; text-decoration: underline; }
.sky-change:hover, .sky-retry:hover { color: #9df4d8; }
.sky-retry { min-height: 32px; }
.sky-change span { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.sky-change .el-icon:first-child { font-size: 16px; }
.sky-change .el-icon:last-child { font-size: 12px; color: #b2dbd1; }
.weather-report { gap: 6px; flex-shrink: 0; }
.weather-report svg, .weather-report .el-icon { font-size: 20px; width: 1em; height: 1em; color: #aaeedc; }
.weather-report strong { font-size: 16px; font-variant-numeric: tabular-nums; font-weight: 550; }
.form-side {
  display: grid;
  align-items: center;
  padding: 40px clamp(32px, 4vw, 54px) 32px;
  background: var(--tp-surface);
  min-width: 0;
}
.form-card { min-width: 0; }
.form-heading { justify-content: space-between; }
.form-card h1 { font-size: 28px; font-weight: 650; margin: 0; line-height: 1.4; }
.theme-btn {
  width: 38px;
  height: 38px;
  justify-content: center;
  border-radius: 50%;
  color: var(--tp-muted);
  background: var(--tp-bg-subtle);
  font-size: 18px;
}
.theme-btn:hover { background: var(--tp-tint); color: var(--tp-accent); }
.form-subtitle { color: var(--tp-muted); margin: 6px 0 27px; line-height: 1.6; }
.form-card :deep(.el-form-item) { margin-bottom: 25px; }
.form-card :deep(.el-form-item__label) { font-size: 14px; color: var(--tp-ink); font-weight: 550; }
.form-card :deep(.el-form-item__error) { padding-top: 5px; }
.form-card :deep(.el-input__wrapper) { min-height: 45px; border-radius: 9px; }
.form-card :deep(.el-input__prefix) { color: var(--tp-muted); font-size: 17px; }
.form-card :deep(.el-input__inner) { font-size: 15px; }
.password-group { position: relative; }
.link-btn { color: var(--tp-accent); font-weight: 550; min-height: 32px; }
.link-btn:hover { text-decoration: underline; text-underline-offset: 4px; }
.forgot { position: absolute; top: -5px; right: 0; font-size: 13px; }
.notices { color: var(--el-color-warning); font-size: 13px; line-height: 1.6; }
.notice { margin: 0 0 8px; }
.notice.error { color: var(--el-color-danger); }
.form-card .submit-btn { width: 100%; min-height: 46px; font-size: 16px; font-weight: 600; border-radius: 9px; margin-top: 4px; }
.form-card .submit-btn.is-failed { background: var(--el-color-danger); border-color: var(--el-color-danger); color: white; }
.form-footer { margin-top: 24px; justify-content: center; gap: 4px; color: var(--tp-muted); }
.help-copy h3 { margin: 0 0 6px; font-size: 15px; color: var(--tp-ink); }
.help-copy p, .captcha-tip { line-height: 1.75; color: var(--tp-muted); margin: 0 0 14px; }
.captcha-body { display: grid; justify-content: center; }
.captcha-body :deep(.cap-track) { border-color: var(--tp-line); background: var(--tp-canvas); }
.captcha-body :deep(.cap-handle:not(.ok,.bad)) { background: var(--tp-action); }
.captcha-body :deep(.cap-fill:not(.ok,.bad)) { background: var(--tp-tint); }
.captcha-body :deep(.cap-hint), .captcha-body :deep(.cap-foot) { color: var(--tp-muted); }
.captcha-body :deep(.cap-refresh) { color: var(--tp-accent); min-height: 28px; }

.region-error { color: var(--el-color-warning); margin-bottom: 0; }
:global(.sky-regions.el-popper) { max-width: calc(100vw - 24px); }
:global(.sky-regions .el-cascader-panel) { overflow-x: auto; }
:global(.sky-regions .el-cascader-menu) { min-width: min(140px, 38vw); }
@media (max-width: 739px) {
  .login-panel { grid-template-columns: minmax(0, 1fr); max-width: 418px; border-radius: 20px; }
  .brand { padding: 20px 26px 10px; }
  .brand-content { display: none; }
  .brand-lockup { font-size: 19px; }
  .brand-lockup :deep(svg) { width: 29px; height: 29px; border-radius: 8px; }
  .sky-card { padding-top: 4px; border: none; }
  .form-side { padding: 25px 26px 22px; }
  .form-card h1 { font-size: 24px; }
  .form-subtitle { margin-bottom: 22px; }
  .form-card :deep(.el-input__inner) { font-size: 16px; }
  .form-footer { margin-top: 17px; }
}
@media (max-width: 380px) {
  .login-scroll { padding-inline: 12px; }
  .brand, .form-side { padding-inline: 20px; }
  .sky-card { gap: 0 6px; }
  .sky-change { gap: 4px; }
  :global(.region-dialog .el-dialog__footer) { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 8px; }
  :global(.region-dialog .el-dialog__footer .el-button) { margin-left: 0; }
  :global(.captcha-dialog.el-dialog) { max-width: calc(100vw - 8px); }
}
@media (max-width: 360px) {
  :global(.captcha-dialog.el-dialog) { max-width: 100vw; }
}
@container login (max-height: 650px) {
  .login-scroll { --headroom: 54px; }
  .form-side { padding-block: 20px 14px; }
  .brand { padding-block: 16px 10px; }
  .brand-content { margin-block: 14px; }
  .paper-graph { height: clamp(85px, 20vh, 134px); margin-top: 6px; }
  .form-subtitle { margin-bottom: 16px; }
  .form-card :deep(.el-form-item) { margin-bottom: 21px; }
  .form-footer { margin-top: 10px; }
}
@container login (max-height: 555px) or ((max-height: 600px) and (max-width: 739px)) {
  .form-subtitle, .paper-graph { display: none; }
  .form-heading { margin-bottom: 10px; }
  .form-card h1 { font-size: 22px; }
  .form-card :deep(.el-input__wrapper) { min-height: 40px; }
  .form-card :deep(.el-form-item__label) { margin-bottom: 5px; }
  .form-card .submit-btn { min-height: 42px; margin-top: 0; }
}
/* 手机横屏和高度很小的窗口。标签与输入框并排，保留两种账号帮助。 */
@container login (max-height: 540px) {
  .login-scroll { --headroom: 50px; }
  .login-scroll { padding-bottom: min(8cqh, 38px); }
  .login-panel { border-radius: 18px; }
  .form-side { padding: 10px clamp(14px, 3.5vw, 32px) 6px; }
  .form-heading { margin-bottom: 6px; }
  .theme-btn { width: 32px; height: 32px; }
  .form-card { position: relative; }
  .form-card :deep(.el-form-item) {
    display: grid;
    grid-template-columns: 58px minmax(0, 1fr);
    align-items: center;
    margin-bottom: 18px;
  }
  .form-card :deep(.el-form-item__label) { white-space: nowrap; padding: 0; margin: 0; }
  .form-card :deep(.el-form-item__error) { padding-top: 3px; }
  .form-card :deep(.el-input__wrapper) { padding-inline: 10px; }
  .form-card .submit-btn { min-height: 40px; }
  .password-group { position: static; }
  .forgot { inset: auto auto 0 0; }
  .form-footer { justify-content: flex-end; font-size: 13px; margin-top: 3px; }
  .form-footer span { display: none; }
}
@container login (max-width: 551px) and (max-height: 540px) {
  .brand { flex-direction: row; align-items: center; gap: 12px; padding: 7px 14px; }
  .brand-lockup { font-size: 16px; gap: 6px; }
  .sky-card { flex: 1; min-width: 0; padding-top: 0; }
}
@container login (max-width: 410px) and (max-height: 540px) {
  .brand-lockup span { display: none; }
}
@container login (min-width: 552px) and (max-height: 540px) {
  .login-panel { grid-template-columns: minmax(0, 42fr) minmax(0, 58fr); max-width: 780px; border-radius: 18px; }
  .brand { padding: 16px clamp(14px, 3vw, 28px) 10px; }
  .brand-content { display: block; margin-block: 12px; }
  .brand h2 { font-size: clamp(17px, 2.8vw, 22px); }
  .brand p { font-size: 13px; margin-top: 6px; }
  .sky-card { display: flex; flex-wrap: wrap; gap: 0 8px; padding-top: 4px; border-top: 1px solid #b1fbe035; }
  .sky-change { min-height: 28px; }
  .weather-report { min-height: 24px; }
}
@container login (max-width: 710px) and (max-height: 540px) {
  .sky-card { column-gap: 5px; font-size: 12px; }
  .sky-change { gap: 3px; }
  .sky-change .el-icon:first-child { display: none; }
  .sky-change span {
    text-align: left; white-space: normal; overflow-wrap: anywhere; line-height: 1.3;
    display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical;
  }
  .sky-meta { font-size: 10px; line-height: 14px; }
  .sky-sources, .weather-report { gap: 3px; }
  .weather-report svg, .weather-report .el-icon { font-size: 17px; }
  .weather-report strong { font-size: 14px; }
}
@container login (max-height: 340px) {
  .login-scroll { padding-bottom: 18px; }
  .form-side { padding-block: 6px 4px; }
  .form-heading { margin-bottom: 4px; }
  .form-footer { margin-top: 0; }
}
@container login (max-height: 380px) and (max-width: 551px) {
  .login-scroll { padding-bottom: 18px; }
  .brand { padding: 4px 56px 4px 14px; }
  .brand-lockup span { display: none; }
  .form-heading { height: 0; margin: 0; }
  .form-heading h1 { position: absolute; clip-path: inset(100%); }
  .theme-btn { position: absolute; bottom: calc(100% + 16px); right: 0; }
}
/* 极小窗口保留可滚动的表单和一条刻意留出的雨雪底边。 */
@container login (max-height: 310px) {
  .login-scroll { --ground: min(7cqh, 28px); }
  .login-panel { box-shadow: 0 0 0 1px #ffffff42; }
}
</style>
